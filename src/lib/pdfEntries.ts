// A document of many entries in one format (a character sheet after another): where
// each entry begins, and its fields (「歲數:14 性別:男」, 「簡介:」 and the text under it).
import type { PdfLine } from './pdfText';

export interface Field {
  label: string;
  /** On the label's own line. */
  inline: string;
  /** The paragraphs under it. */
  body: string[];
}
export interface Entry {
  title: string;
  /** Before the first label: what is there, by its shape (the same key means the same thing in each entry). */
  head: { key: HeadKey; text: string }[];
  fields: Field[];
}
/** `quote`: 「…」, `paren`: (…), else the first, second… line. */
export type HeadKey = 'quote' | 'paren' | `line${number}`;
export type SplitBy = 'heading' | 'page' | 'label';
export interface Document {
  by: SplitBy;
  /** The ways it can be split, and into how many. */
  ways: { by: SplitBy; count: number }[];
  entries: Entry[];
  /** In the order they come. */
  labels: string[];
}

/** For comparing names: no emoji, brackets, spaces or colon. */
export const norm = (s: string): string =>
  s
    .normalize('NFKC')
    .replace(/[\p{Extended_Pictographic}\ufe0f\s]/gu, '')
    .replace(/[【】[\]「」『』()<>《》〈〉:：.。,，、·・*#\-—_|]/g, '')
    .toLowerCase();

const NAME = "[^\\s:：，。,;；、「」『』“”\"!?！？()（）\\[\\]【】]{1,12}";
/** A label anywhere in a line, and one at its start, which may have spaces (Date of birth:). */
const ANY_LABEL = new RegExp(`(?<=^|\\s)(${NAME})\\s?[:：](?!//)`, 'g');
const FIRST_LABEL = /^([A-Za-z][A-Za-z '/&-]{1,30}?)\s?[:：](?!\/\/)/;

interface Hit {
  label: string;
  /** Where it starts in the line, and where its value does. */
  at: number;
  end: number;
}
function labelsIn(text: string): Hit[] {
  const hits: Hit[] = [...text.matchAll(ANY_LABEL)].filter((m) => !/^[\d./-]+$/.test(m[1])).map((m) => ({ label: m[1], at: m.index, end: m.index + m[0].length }));
  const first = text.match(FIRST_LABEL);
  if (first && first[1].includes(' ')) return [{ label: first[1].trim(), at: 0, end: first[0].length }, ...hits.filter((h) => h.at >= first[0].length)];
  return hits;
}

/** Running headers and footers, and page numbers. */
function withoutRunning(lines: PdfLine[]): PdfLine[] {
  const pages = new Set(lines.map((l) => l.page)).size;
  const edge = (l: PdfLine) => l.y < l.pageH * 0.08 || l.y > l.pageH * 0.92;
  const sameText = (l: PdfLine) => l.text.replace(/\d+/g, '#');
  const seen = new Map<string, number>();
  for (const l of lines) if (edge(l)) seen.set(sameText(l), (seen.get(sameText(l)) ?? 0) + 1);
  return lines.filter((l, i) => {
    // What an app signs its exports with.
    if (i === lines.length - 1 && /^created (?:using|with|by|in) /i.test(l.text)) return false;
    if (!edge(l)) return true;
    if (/^[-–—\s]*(?:第|page)?\s*\d+\s*(?:頁|(?:\/|of)\s*\d+)?[-–—\s]*$/i.test(l.text)) return false;
    return pages < 3 || (seen.get(sameText(l)) ?? 0) < pages * 0.6;
  });
}

function bodySize(lines: PdfLine[]): number {
  const chars = new Map<number, number>();
  for (const l of lines) chars.set(l.size, (chars.get(l.size) ?? 0) + l.text.length);
  return [...chars].sort((a, b) => b[1] - a[1])[0]?.[0] ?? 10;
}

const centred = (l: PdfLine, left: number) => Math.abs((l.x0 + l.x1) / 2 - l.pageW / 2) < l.pageW * 0.03 && l.x0 > left + l.pageW * 0.08;

/** The lines each way of splitting begins an entry at. */
function startsBy(lines: PdfLine[], counts: Map<string, number>): Map<SplitBy, { starts: number[]; title: boolean }> {
  const out = new Map<SplitBy, { starts: number[]; title: boolean }>();
  const most = Math.max(0, ...counts.values());

  // Headings: lines of one look, unlike the text's; the look whose number is nearest that of the labels.
  const body = bodySize(lines);
  const left = Math.min(...lines.map((l) => l.x0));
  const looks = new Map<string, number[]>();
  lines.forEach((l, i) => {
    const mid = centred(l, left);
    if ((l.size < body * 1.08 && !mid) || l.size < body * 0.95 || l.text.length > 60 || labelsIn(l.text).length) return;
    const look = `${l.size}|${mid}`;
    const list = looks.get(look);
    // Two lines of it in a row are one heading.
    if (list?.length && list[list.length - 1] === i - 1 && lines[i - 1].page === l.page) return;
    if (list) list.push(i);
    else looks.set(look, [i]);
  });
  const size = (look: string) => Number(look.split('|')[0]);
  const best = [...looks].filter(([, at]) => at.length > 1).sort((a, b) => (most > 1 ? Math.abs(a[1].length - most) - Math.abs(b[1].length - most) : 0) || size(b[0]) - size(a[0]))[0];
  if (best) out.set('heading', { starts: best[1], title: true });

  const pages = lines.flatMap((l, i) => (i === 0 || lines[i - 1].page !== l.page ? [i] : []));
  if (pages.length > 1 || !best) out.set('page', { starts: pages, title: false });

  if (most > 1) {
    const common = [...counts].filter(([, n]) => n >= most * 0.8).map(([l]) => l);
    const first = common.find((c) => lines.some((l) => labelsIn(l.text)[0]?.at === 0 && labelsIn(l.text)[0].label === c));
    if (first) out.set('label', { starts: lines.flatMap((l, i) => (labelsIn(l.text)[0]?.at === 0 && labelsIn(l.text)[0].label === first ? [i] : [])), title: false });
  }
  return out;
}

/** How well a split fits: each label once in each entry. */
function fit(lines: PdfLine[], starts: number[], labels: string[]): number {
  if (!labels.length) return 0;
  let once = 0;
  starts.forEach((s, i) => {
    const seen = new Map<string, number>();
    for (const l of lines.slice(s, starts[i + 1])) for (const h of labelsIn(l.text)) seen.set(h.label, (seen.get(h.label) ?? 0) + 1);
    for (const l of labels) if (seen.get(l) === 1) once++;
  });
  return once / (starts.length * labels.length);
}

const LATIN = /[A-Za-z0-9]/;
/** Goes on in the next line only because the line was full. */
function wraps(prev: PdfLine, next: PdfLine, right: number): boolean {
  const word = next.text.match(/^(?:[A-Za-z0-9'’.,!?-]+|.[，。、！？；：」』”）)]*)/)?.[0] ?? '';
  const w = [...word].reduce((n, c) => n + (c.charCodeAt(0) > 0x2e7f ? 1 : 0.55), 0) * next.size;
  if (prev.x1 + w < right - prev.size * 0.5) return false;
  return next.page !== prev.page || next.y - prev.y < prev.size * 2.1;
}
const join = (a: string, b: string) => (a.endsWith('-') && LATIN.test(b[0] ?? '') ? a.slice(0, -1) + b : LATIN.test(b[0] ?? '') && /[A-Za-z0-9,.;:!?'"’”)]$/.test(a) ? `${a} ${b}` : a + b);

function shape(text: string, n: number): HeadKey {
  if (/^[“"「『].*[”"」』]$/s.test(text)) return 'quote';
  if (/^[(（].*[)）]$/s.test(text)) return 'paren';
  return `line${n}`;
}

/** `known`: names a template has; a line that is only one of them is a label without a colon. */
export function readEntries(all: PdfLine[], known: string[] = [], want?: SplitBy): Document {
  const lines = withoutRunning(all).filter((l) => l.text);
  if (!lines.length) return { by: 'page', ways: [], entries: [], labels: [] };
  const names = new Set(known.map(norm).filter(Boolean));

  const counts = new Map<string, number>();
  const atStart = new Map<string, number>();
  for (const l of lines)
    for (const h of labelsIn(l.text)) {
      counts.set(h.label, (counts.get(h.label) ?? 0) + 1);
      if (h.at === 0) atStart.set(h.label, (atStart.get(h.label) ?? 0) + 1);
    }
  const most = Math.max(0, ...counts.values());
  const common = [...counts].filter(([, n]) => n > 1 && n >= most * 0.5).map(([l]) => l);

  const splits = startsBy(lines, counts);
  const order: SplitBy[] = ['heading', 'page', 'label'];
  const ways = order.flatMap((by) => (splits.has(by) ? [{ by, count: splits.get(by)!.starts.length }] : []));
  const by =
    want && splits.has(want)
      ? want
      : [...ways].sort((a, b) => fit(lines, splits.get(b.by)!.starts, common) - fit(lines, splits.get(a.by)!.starts, common) || order.indexOf(a.by) - order.indexOf(b.by))[0].by;
  const { starts, title: titled } = splits.get(by)!;

  const isLabel = (h: Hit): boolean => {
    if (names.has(norm(h.label))) return true;
    const n = counts.get(h.label) ?? 0;
    if (starts.length === 1) return h.at === 0;
    // Seen in a fair share of the entries; within a line, in most.
    return n > 1 && n >= starts.length * (h.at === 0 && (atStart.get(h.label) ?? 0) >= n / 2 ? 0.25 : 0.5);
  };
  // Where labels have no colons, short lines that come again in most entries are the labels (a heading over each part).
  const repeated = new Map<string, number>();
  for (const l of lines) if (l.text.length <= 16) repeated.set(l.text, (repeated.get(l.text) ?? 0) + 1);
  const bare = (t: string) => t.length <= 24 && (names.has(norm(t)) || (!common.length && starts.length > 2 && (repeated.get(t) ?? 0) >= starts.length * 0.6));

  // The text's right edge: what a full line reaches.
  const left = Math.min(...lines.map((l) => l.x0));
  const right = Math.max(...lines.filter((l) => !centred(l, left)).map((l) => l.x1), 0);

  const labels: string[] = [];
  const entries = starts.map((from, i): Entry => {
    let part = lines.slice(from, starts[i + 1]);
    let title = '';
    if (titled) {
      const look = part[0].size;
      let n = 1;
      while (n < part.length && n < 3 && part[n].size === look && part[n].page === part[0].page && look !== part[n + 1]?.size && centred(part[n], left) && centred(part[0], left)) n++;
      title = part.slice(0, n).map((l) => l.text).join(' ');
      part = part.slice(n);
    }
    const fields: Field[] = [];
    const paras: string[] = [];
    let prev: PdfLine | null = null;
    /** What a wrapped line goes on: the last paragraph, or the value beside its label. */
    let onLabel = false;
    for (const l of part) {
      const hits = bare(l.text) ? [{ label: l.text.replace(/\s*[:：]$/, ''), at: 0, end: l.text.length }] : labelsIn(l.text).filter(isLabel);
      const before = hits.length ? l.text.slice(0, hits[0].at).trim() : l.text;
      const into = fields[fields.length - 1]?.body ?? paras;
      if (before) {
        const go = prev && wraps(prev, l, right);
        if (go && onLabel && fields.length) fields[fields.length - 1].inline = join(fields[fields.length - 1].inline, before);
        else if (go && into.length) into[into.length - 1] = join(into[into.length - 1], before);
        else {
          into.push(before);
          onLabel = false;
        }
      }
      hits.forEach((h, k) => {
        const inline = l.text.slice(h.end, hits[k + 1]?.at).trim();
        const label = h.label.trim();
        fields.push({ label, inline, body: [] });
        if (!labels.includes(label)) labels.push(label);
        onLabel = !!inline;
      });
      prev = l;
    }
    if (!title) title = paras.length ? paras.shift()! : (fields.find((f) => f.inline)?.inline ?? '');
    let n = 0;
    const head = paras.map((text) => {
      let key = shape(text, n + 1);
      if (key.startsWith('line')) n++;
      else if (paras.some((p) => p !== text && shape(p, 0) === key && paras.indexOf(p) < paras.indexOf(text))) key = `line${++n}`;
      return { key, text };
    });
    return { title: title.slice(0, 200), head, fields };
  });
  return { by, ways, entries: entries.filter((e) => e.title || e.head.length || e.fields.length), labels };
}
