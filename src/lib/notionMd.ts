// Pages of a Notion export in Markdown & CSV. It says less than the HTML one: no colours,
// and what kind each property is has to be told from its values.
import type { Block } from '../db/schema';
import { CODE_EMBEDS, embedFrame } from './embeds';
import { dates, fileProcessor, hashOf, hex32, oneNumber, type BodyCtx, type Cell, type Column, type NotionPage, type Row, type Table } from './notionFormat';
import { escapeHtml } from './sanitize';
import { tx } from '../i18n';

// ---------------------------------------------------------------- CSV

export function parseCsv(text: string): string[][] {
  const s = text.replace(/^\uFEFF/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c !== '"') cell += c;
      else if (s[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (c === '"' && !cell) quoted = true;
    else if (c === ',') {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell || row.length) rows.push([...row, cell]);
  return rows.filter((r) => r.length > 1 || r[0]);
}

// "Title (path/to/page.md)", several with commas between
const REL = /\s*(.*?)\s*\((https?:\/\/(?:www\.|app\.)?notion\.[^\s)]+|[^()]*(?:\([^()]*\)[^()]*)*\.(?:md|csv|html))\)\s*(?:,|$)/gy;
function refsIn(text: string): string[] {
  const out: string[] = [];
  REL.lastIndex = 0;
  let end = 0;
  for (let m = REL.exec(text); m; m = REL.exec(text)) {
    out.push(m[2]);
    end = REL.lastIndex;
    if (end >= text.length) break;
  }
  return end >= text.trimEnd().length ? out : [];
}

/** The kind of a column, from what stands in it. */
function guess(values: string[]): string | undefined {
  const full = values.map((v) => v.trim()).filter(Boolean);
  if (!full.length) return undefined;
  if (full.every((v) => v === 'Yes' || v === 'No')) return 'checkbox';
  if (full.every((v) => refsIn(v).length > 0)) return 'relation';
  if (full.every((v) => dates(v) !== null) || full.every((v) => oneNumber(v) !== null) || full.every((v) => /^\S+@\S+\.\S+$|^https?:\/\/\S+$/.test(v))) return undefined;
  // The same few short words again and again: options.
  if (full.length < 4 || full.some((v) => v.includes('\n') || v.length > 120)) return 'text';
  const words = full.flatMap((v) => v.split(', '));
  const kinds = new Set(words);
  const short = [...kinds].every((w) => w.length <= 30);
  if (!short || kinds.size > Math.max(2, words.length / 2)) return 'text';
  return full.some((v) => v.includes(', ')) ? 'multi_select' : 'select';
}

export function cellOfText(text: string, type?: string): Cell {
  const t = text.trim();
  if (type === 'checkbox') return { text: '', checked: t === 'Yes' };
  if (type === 'relation') return { text: t, refs: refsIn(t) };
  if ((type === 'select' || type === 'multi_select') && t) return { text: t, options: (type === 'select' ? [t] : t.split(', ')).map((label) => ({ label })) };
  return { text: t };
}

export function readCsvTable(path: string, text: string): NotionPage | null {
  const [head, ...lines] = parseCsv(text);
  if (!head?.length) return null;
  const base = path.replace(/(?:_all)?\.csv$/i, '');
  const file = base.split('/').pop()!;
  const id = hex32(file) ?? hashOf(base);
  const title = file.replace(/\s*[0-9a-f]{32}$/i, '').trim();
  const columns: Column[] = head.slice(1).map((name, i) => ({ name: name.trim(), type: guess(lines.map((l) => l[i + 1] ?? '')) }));
  const rows: Row[] = lines.map((l) => ({ title: (l[0] ?? '').trim(), cells: new Map(columns.flatMap((c, i) => (c.name ? [[c.name, cellOfText(l[i + 1] ?? '', c.type)] as const] : []))) }));
  const table: Table = { id, title, icon: '', description: '', columns: columns.filter((c) => c.name), rows };
  return { path: base, id, title, icon: '', cover: '', description: '', cells: new Map(), types: new Map(), table, inline: [], body: () => [] };
}

// ---------------------------------------------------------------- Markdown

export function readMdPage(path: string, text: string, columns?: Column[]): NotionPage {
  const base = path.replace(/\.md$/i, '');
  const file = base.split('/').pop()!;
  const lines = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n').split('\n');
  while (lines.length && !lines[0].trim()) lines.shift();
  let title = file.replace(/\s*[0-9a-f]{32}$/i, '').trim();
  const h = lines[0]?.match(/^# (.*)$/);
  if (h) {
    title = h[1].trim();
    lines.shift();
  }
  const cells = new Map<string, Cell>();
  if (columns?.length) {
    while (lines.length && !lines[0].trim()) lines.shift();
    // The properties of a database's page: "Name: value", up to a blank line.
    let last = '';
    while (lines.length && lines[0].trim()) {
      const hit = columns.find((c) => lines[0].startsWith(`${c.name}:`));
      if (hit) cells.set((last = hit.name), cellOfText(lines[0].slice(hit.name.length + 1), hit.type));
      else if (last) cells.set(last, cellOfText(`${cells.get(last)!.text}\n${lines[0]}`, columns.find((c) => c.name === last)!.type));
      else break;
      lines.shift();
    }
  }
  return { path: base, id: hex32(file) ?? hashOf(base), title, icon: '', cover: '', description: '', cells, types: new Map(), inline: [], body: (ctx) => new Md(ctx).blocks(lines) };
}

const LINK = String.raw`\[((?:[^\[\]\\]|\\.|\[[^\]]*\])*)\]\(((?:[^()\\\s]|\\.|\([^()]*\)|\s(?!"))*)(?:\s+"[^"]*")?\)`;
const INLINE = new RegExp(String.raw`(\`+)([\s\S]+?)\1|!?${LINK}|\*\*(?=\S)([\s\S]+?\S?)\*\*|~~(?=\S)([\s\S]+?)~~|(?<![\w*])\*(?=[^\s*])([^*]+?)\*(?![\w*])|(?<!\w)_(?=\S)([^_]+?)_(?!\w)|\$\`?([^$\n]+?)\`?\$|<(https?:\/\/[^>\s]+)>|\\([\\\`*_{}\[\]()#+\-.!|~>$<])`, 'g');
const LONE_LINK = new RegExp(`^(!?)${LINK}$`);
/** A heading's or a list's mark, and what is after it. */
const deg = (indent: number) => (indent ? { indent: Math.min(4, indent) } : {});

export class Md {
  constructor(private ctx: BodyCtx) {}

  inline(s: string): string {
    let out = '';
    let at = 0;
    for (const m of s.matchAll(INLINE)) {
      out += this.plain(s.slice(at, m.index));
      at = m.index + m[0].length;
      if (m[2] !== undefined) out += `<code>${escapeHtml(m[2])}</code>`;
      else if (m[4] !== undefined) out += this.link(m[3], m[4]);
      else if (m[5] !== undefined) out += `<b>${this.inline(m[5])}</b>`;
      else if (m[6] !== undefined) out += `<s>${this.inline(m[6])}</s>`;
      else if (m[7] !== undefined) out += `<i>${this.inline(m[7])}</i>`;
      else if (m[8] !== undefined) out += `<i>${this.inline(m[8])}</i>`;
      else if (m[9] !== undefined) out += `<code>${escapeHtml(m[9])}</code>`;
      else if (m[10] !== undefined) out += `<a href="${escapeHtml(m[10])}">${escapeHtml(m[10])}</a>`;
      else out += escapeHtml(m[11]);
    }
    return (out + this.plain(s.slice(at))).replace(/^(?:\s|<br>)+|(?:\s|<br>)+$/g, '');
  }

  private plain(s: string): string {
    return escapeHtml(s.replace(/<br\s*\/?>/gi, '\n').replace(/<\/?(?:u|span|mark|font|sup|sub|div|p)(?:\s[^>]*)?>/gi, '')).replace(/ *\n/g, '<br>');
  }

  private link(label: string, href: string): string {
    const to = this.ctx.resolve(href);
    const text = label.replace(/\\(.)/g, '$1');
    if (to && 'page' in to && to.page !== this.ctx.pageId) return `<span data-mention="${escapeHtml(to.page)}" contenteditable="false">${escapeHtml(text.replace(/[*_~`]{1,2}/g, ''))}</span>`;
    if (to && 'url' in to) return `<a href="${escapeHtml(to.url)}">${this.inline(label)}</a>`;
    return this.inline(label);
  }

  private make(type: Block['type'], text: string, indent = 0, more: Partial<Block> = {}): Block {
    return { id: this.ctx.blockId(), type, text, ...deg(indent), ...more };
  }

  /** One paragraph's lines; a link alone on it is what it leads to. */
  private paragraph(text: string, indent: number): Block[] {
    const m = text.trim().match(LONE_LINK);
    if (m) {
      const [, pic, label, href] = m;
      const to = this.ctx.resolve(href);
      const same = label === href || label === decodeURI(href.replace(/%(?![0-9a-f]{2})/gi, '%25'));
      const caption = same || label.trim() === href.split('/').pop() ? '' : this.inline(label);
      if (to && 'page' in to) return [this.make('link', '', indent, { targetId: to.page })];
      if (to && 'file' in to) return [this.make('file', caption === escapeHtml(to.file) ? '' : caption, 0, { fileId: to.file, processor: fileProcessor(to.mime) })];
      if (to && 'url' in to) {
        if (pic) return [this.make('file', caption, 0, { url: to.url, processor: 'image' })];
        const frame = embedFrame(to.url);
        if (frame) return [this.make('embed', '', 0, { url: to.url, processor: frame.processor })];
        if (same) return [this.make('bookmark', escapeHtml(to.url), indent, { url: to.url })];
      } else if (pic) {
        this.ctx.note(tx('檔案不在匯出檔中'));
        return caption ? [this.make('text', caption, indent)] : [];
      }
    }
    const t = this.inline(text);
    return t ? [this.make('text', t, indent)] : [];
  }

  blocks(lines: string[], base = 0): Block[] {
    const out: Block[] = [];
    let para: string[] = [];
    let paraAt = 0;
    const flush = () => {
      if (para.length) out.push(...this.paragraph(para.join('\n'), paraAt));
      para = [];
    };
    for (let i = 0; i < lines.length; i++) {
      const raw = lines[i].replace(/\t/g, '    ');
      const lead = raw.length - raw.trimStart().length;
      const line = raw.trim();
      const indent = base + Math.round(lead / 4);
      if (!line) {
        flush();
        continue;
      }
      let m: RegExpMatchArray | null;
      const until = (end: RegExp): string[] => {
        const inner: string[] = [];
        let deep = 0;
        const start = new RegExp(end.source.replace('\\/', ''));
        for (i++; i < lines.length; i++) {
          const l = lines[i].trim();
          if (end.test(l) && deep-- === 0) break;
          if (start.source !== end.source && start.test(l)) deep++;
          inner.push(lines[i].startsWith(' '.repeat(lead)) ? lines[i].slice(lead) : lines[i].trimStart());
        }
        return inner;
      };
      if ((m = line.match(/^(`{3,}|~{3,})\s*([\w+#-]*)/))) {
        flush();
        const text = until(new RegExp(`^${m[1]}\\s*$`)).join('\n');
        const lang = m[2].toLowerCase();
        out.push(CODE_EMBEDS.has(lang) ? this.make('embed', escapeHtml(text), indent, { processor: lang }) : this.make('code', escapeHtml(text), indent, lang && lang !== 'plain' ? { lang } : {}));
      } else if (/^<aside>/.test(line)) {
        flush();
        const inner = [line.slice(7), ...until(/^<\/aside>/)];
        while (inner.length && !inner[0].trim()) inner.shift();
        const icon = inner[0]?.trim().match(/^(\p{Extended_Pictographic}[\p{Emoji_Modifier}\u200d\ufe0f\p{Extended_Pictographic}]*)\s*/u);
        if (icon) inner[0] = inner[0].trim().slice(icon[0].length);
        else if (/^<img[^>]*>/.test(inner[0]?.trim() ?? '')) inner[0] = inner[0].trim().replace(/^<img[^>]*>\s*/, '');
        const [first, ...rest] = this.blocks(inner, indent + 1);
        const plain = first?.type === 'text';
        out.push(this.make('callout', plain ? first.text : '', indent, { icon: icon?.[1] ?? '💡' }), ...(plain ? rest : [first, ...rest].filter(Boolean)));
      } else if (/^<details>/.test(line)) {
        flush();
        const inner = [line.slice(9), ...until(/^<\/details>/)].join('\n');
        const sum = inner.match(/<summary>([\s\S]*?)<\/summary>/);
        out.push(this.make('toggle', this.inline(sum?.[1].trim() ?? ''), indent), ...this.blocks((sum ? inner.replace(sum[0], '') : inner).split('\n'), indent + 1));
      } else if (/^\$\$/.test(line)) {
        flush();
        const one = line.match(/^\$\$(.+)\$\$$/);
        out.push(this.make('latex', escapeHtml(one ? one[1].trim() : [line.slice(2), ...until(/\$\$$/)].join('\n').trim())));
      } else if ((m = line.match(/^(#{1,6}) (.*)$/))) {
        flush();
        out.push(this.make((['h1', 'h2', 'h3'] as const)[Math.min(3, m[1].length) - 1], this.inline(m[2]), indent));
      } else if (/^(?:-{3,}|\*{3,}|_{3,})$/.test(line)) {
        flush();
        out.push(this.make('divider', ''));
      } else if ((m = line.match(/^[-*+] \[([ xX])\] ?(.*)$/))) {
        flush();
        out.push(this.make('todo', this.inline(m[2]), indent, { checked: m[1] !== ' ' }));
      } else if ((m = line.match(/^[-*+] (.*)$/))) {
        flush();
        out.push(this.make('bullet', this.inline(m[1]), indent));
      } else if ((m = line.match(/^\d+[.)] (.*)$/))) {
        flush();
        out.push(this.make('numbered', this.inline(m[1]), indent));
      } else if (/^>/.test(line)) {
        flush();
        const inner = [line.replace(/^> ?/, '')];
        while (i + 1 < lines.length && /^\s*>/.test(lines[i + 1])) inner.push(lines[++i].replace(/^\s*> ?/, ''));
        out.push(this.make('quote', this.inline(inner.join('\n')), indent));
      } else if (/^\|.*\|$/.test(line)) {
        flush();
        const rows = [line];
        while (i + 1 < lines.length && /^\s*\|.*\|\s*$/.test(lines[i + 1])) rows.push(lines[++i].trim());
        const cut = (r: string) => r.slice(1, -1).split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
        const rule = rows.length > 1 && /^\|(?:\s*:?-+:?\s*\|)+$/.test(rows[1]);
        const cells = (rule ? [rows[0], ...rows.slice(2)] : rows).map((r) => cut(r).map((c) => this.inline(c)));
        const head = rule && cells[0].some(Boolean);
        out.push(this.make('table', '', 0, { rows: rule && !head ? cells.slice(1) : cells, ...(head ? { headerRow: true } : {}) }));
      } else {
        if (!para.length) paraAt = indent;
        para.push(line);
      }
    }
    flush();
    return out;
  }
}

