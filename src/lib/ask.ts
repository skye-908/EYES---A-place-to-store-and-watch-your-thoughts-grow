// 桌寵: what a question about the space asks, and the answer, found on this device only
// (no network, no model): where something is, what is linked to a page, and what two
// pages have to do with each other.
import type { Block, EyesObject, Id } from '../db/schema';
import { allBlocks, blockHtml, blockPlain } from './blocks';
import { getValue, searchText, valueText, type QueryContext } from './query';
import { mentionIds } from './sanitize';
import { countAnswer, type Counted } from './stats';
import { tx } from '../i18n';

export type Question = { kind: 'find' | 'related'; term: string } | { kind: 'between'; a: string; b: string };

const TRIM = /^[\s,，、:：]+|[\s?？!！。.,，~～…、]+$/g;
const QUOTED = /[「『“"《]([^」』”"》]+)[」』”"》]/g;
/** Words around what is asked about, taken off one at a time. */
const LEAD = [
  /^(?:請問|請|麻煩|幫我|幫忙|你知道|你知不知道|我想知道|想知道|告訴我|我想找|我要找|搜尋|搜索|查詢|查找|找找|尋找|找一下|查一下|找|查)\s*/,
  /^(?:在)?\s*eyes\s*(?:裡面|裡頭|裡|內|中)?\s*/i,
  /^(?:我)?(?:之前|以前|曾經|到底|究竟)?(?:有沒有|是不是有|是否有|是否|哪裡有|哪裡|哪一頁|哪個頁面|哪些頁面|什麼地方|誰)(?:曾經)?\s*/,
  /^(?:我)?(?:有)?(?:提過|提到過|提到|提及|寫過|寫到|寫了|記過|記錄過|記錄了|記了|出現過|說過|關於|有關)\s*/,
  /^(?:please|can you|could you|tell me|show me|search for|search|look for|look up|find|where(?:'s| is| are| did i (?:write|mention|put))|who(?:'s| is)|what(?:'s| is| are)|which pages? (?:mentions?|has|have)|is there|are there|do i have|did i (?:write|mention|say|note)|have i (?:written|mentioned|noted)|any(?:thing|where)?|something|(?:a |any |the )?(?:pages?|notes?) (?:about|on|with)|about|mention(?:s|ed)?)\s+/i,
];
const TAIL = [
  /\s*(?:嗎|呢|啊|呀|吧)$/,
  /\s*(?:現在)?(?:是)?(?:在|放在|寫在|記在|出現在)(?:哪裡|哪兒|哪一頁|哪頁|哪個頁面|哪些頁面|什麼地方|哪些地方|哪)$/,
  /\s*(?:是什麼|是甚麼|是誰|有沒有|有哪些|有什麼)$/,
  /\s*的(?:頁面|資料|筆記|內容|資訊|東西|記錄|紀錄|位置)$/,
  /\s*(?:相關|有關)的?(?:頁面|資料|筆記|內容|資訊|東西)?$/,
  /\s+(?:in eyes|anywhere|in my notes|written|mentioned)$/i,
];
const WHAT = '(?:什麼|甚麼|哪些|哪個|哪裡|誰|啥)(?:頁面|東西|人|物件|地方|條目)?';
const LINKED = '(?:有關係|有關聯|有關連|有連結|有關|相關|關聯|連結|連在一起)';
const TIE = '(?:關係|關聯|關連|連結)';

/** What is left once the words around it are off, and the steps on the way (least taken off last). */
function core(text: string): string[] {
  const steps = [text];
  for (let t = text; ; ) {
    let next = t;
    for (const re of [...TAIL, ...LEAD]) {
      next = next.replace(re, '').replace(TRIM, '');
      if (next !== t) break;
    }
    // 「有 X 嗎」: 有 alone is only a question word there (有 also begins names).
    if (next === t && /[嗎？?]\s*$/.test(text) && /^有./.test(t)) next = t.slice(1).trim();
    if (next === t) return steps.reverse();
    steps.push((t = next));
    if (!t) return steps.reverse();
  }
}

/** The question, and other readings of a `find` one to try when nothing is found. `whole`: both names of a `between` one with the word joining them, which may be one name (光和影). */
export function readQuestion(raw: string): { q: Question; others: string[]; whole?: string } {
  const quoted = [...raw.matchAll(QUOTED)].map((m) => m[1].trim()).filter(Boolean);
  const text = raw.trim().replace(TRIM, '');
  const plain = text.replace(/[「」『』“”"《》]/g, '');
  const bare = (s: string) => core(s.replace(TRIM, ''))[0] ?? '';
  const tied = new RegExp(`${TIE}|${LINKED}|怎麼連|related|relat(?:ion|e)|connect|link`, 'i').test(plain);
  if (tied && quoted.length >= 2) return { q: { kind: 'between', a: quoted[0], b: quoted[1] }, others: [] };
  if (tied && quoted.length === 1) return { q: { kind: 'related', term: quoted[0] }, others: [] };
  if (quoted.length) return { q: { kind: 'find', term: quoted[0] }, others: [] };

  let m =
    plain.match(new RegExp(`^(.*?)\\s*(?:跟|和|與|同)\\s*${WHAT}\\s*${LINKED}.*$`)) ??
    plain.match(new RegExp(`^(?:有)?(?:沒有)?(?:${WHAT})?\\s*(?:是)?(?:跟|和|與|同)\\s*(.+?)\\s*${LINKED}.*$`)) ??
    plain.match(new RegExp(`^(.*?)\\s*(?:的)?(?:關聯|關係|關連|連結)(?:在|到|了|是)(?:哪|什麼|甚麼|誰).*$`)) ??
    plain.match(/^what(?:'s| is| are)?\s+(?:pages? )?(?:is |are )?(?:related|linked|connected)\s+(?:to|with)\s+(.+)$/i) ??
    plain.match(/^what\s+(?:is|are)\s+(.+?)\s+(?:related|linked|connected)\s+(?:to|with)$/i) ??
    plain.match(/^what\s+links?\s+to\s+(.+)$/i);
  if (m) return { q: { kind: 'related', term: bare(m[1]) }, others: [] };

  m =
    plain.match(new RegExp(`^(.+?)\\s*(?:跟|和|與|同)\\s*(.+?)\\s*(?:之間)?(?:的|有沒有|有什麼|有甚麼|有何|有|是什麼|是)?\\s*${TIE}.*$`)) ??
    plain.match(/^(.+?)\s*(?:跟|和|與|同)\s*(.+?)\s*(?:怎麼|如何|有沒有)(?:有關|相關|連|關).*$/) ??
    plain.match(/^how\s+(?:is|are)\s+(.+?)\s+(?:and|(?:related|linked|connected)\s+(?:to|with))\s+(.+?)(?:\s+(?:related|linked|connected))?$/i) ??
    plain.match(/(?:relation(?:ship)?|connection|links?)\s+between\s+(.+?)\s+and\s+(.+)$/i);
  if (m) return { q: { kind: 'between', a: bare(m[1]), b: m[2].trim() }, others: [], whole: m[0].slice(m[0].indexOf(m[1]), m[0].indexOf(m[2], m[0].indexOf(m[1]) + m[1].length) + m[2].length) };

  m = plain.match(new RegExp(`^(.*?)\\s*有${WHAT}${TIE}$`)) ?? plain.match(new RegExp(`^(.+?)\\s*的\\s*(?:反向)?${TIE}$`));
  if (m) return { q: { kind: 'related', term: bare(m[1]) }, others: [] };

  const [term, ...others] = core(plain);
  return { q: { kind: 'find', term }, others };
}

/** 它, this…: what the last answer was about. */
const isIt = (s: string) => !s || /^(?:它|他|她|牠|這個|那個|這頁|it|this|that)$/i.test(s);

export interface Place {
  /** Where to go in the page. */
  blockId?: Id;
  /** The property it is in. */
  prop?: string;
  text: string;
}
export interface Found {
  id: Id;
  /** In the title. */
  title: boolean;
  places: Place[];
  /** Places beyond those listed. */
  more: number;
}
export interface Tie {
  id: Id;
  how: string[];
}
export type Answer =
  | { kind: 'find'; term: string; words: string[]; found: Found[]; ties: Tie[]; of?: Id }
  | { kind: 'related'; of: Id; ties: Tie[]; named: Found[] }
  | { kind: 'between'; a: Id; b: Id; direct: string[]; common: Tie[]; together: Found[] }
  | { kind: 'none'; term: string; near: Id[] }
  | Counted;

export interface AskSpace extends QueryContext {
  all: EyesObject[];
  backlinks: Map<string, string[]>;
}

const live = (o: EyesObject | undefined): o is EyesObject => !!o && !o.isArchived && !o.isTemplate && !o.deletedAt;
const titleOf = (o: EyesObject) => (o.name || '').trim();

/** The page a name means: the name itself, else the shortest title with it. */
export function pageNamed(name: string, all: EyesObject[]): EyesObject | undefined {
  const q = name.trim().toLowerCase();
  if (!q) return undefined;
  let best: EyesObject | undefined;
  for (const o of all) {
    if (!live(o)) continue;
    const t = titleOf(o).toLowerCase();
    if (t === q) return o;
    if (t.includes(q) && (!best || t.length < titleOf(best).length)) best = o;
  }
  return best;
}

/** How `from` leads to `to`: properties, the text, a collection's list. */
function waysTo(from: EyesObject, to: Id, ctx: QueryContext): { props: string[]; text: boolean; item: boolean } {
  const props: string[] = [];
  for (const [key, v] of Object.entries(from.relations)) {
    const rel = ctx.relations.get(key);
    if (rel?.format === 'object' && (Array.isArray(v) ? v.includes(to) : v === to)) props.push(rel.name);
  }
  const text = allBlocks(from.blocks).some((b) => b.targetId === to || blockHtml(b).some((h) => h.includes(to) && mentionIds(h).includes(to)));
  return { props, text, item: !!from.items?.includes(to) };
}

/** In words, from the side of the page asked about. */
function howTied(of: EyesObject, other: EyesObject, ctx: QueryContext): string[] {
  const out = waysTo(of, other.id, ctx);
  const back = waysTo(other, of.id, ctx);
  return [
    ...out.props.map((p) => tx('「{0}」裡填了它', p)),
    ...back.props.map((p) => tx('它的「{0}」填了這頁', p)),
    ...(out.item ? [tx('收在這個合集裡')] : []),
    ...(back.item ? [tx('這頁收在它裡面')] : []),
    ...(out.text ? [tx('內文連到它')] : []),
    ...(back.text ? [tx('它的內文連到這頁')] : []),
  ];
}

function tiesOf(of: EyesObject, s: AskSpace): Tie[] {
  const ids = [...new Set([...of.links, ...(s.backlinks.get(of.id) ?? [])])];
  return ids.flatMap((id) => {
    const o = s.objects.get(id);
    if (!live(o) || id === of.id) return [];
    const how = howTied(of, o, s);
    return how.length ? [{ id, how }] : [];
  });
}

const PLACES = 3;
function snippet(text: string, at: number, len: number): string {
  const start = Math.max(0, at - 18);
  const end = at + len + 46;
  return ((start ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '')).replace(/\s+/g, ' ').trim();
}

function propsText(o: EyesObject, s: AskSpace): { name: string; text: string }[] {
  return Object.keys(o.relations).flatMap((key) => {
    const rel = s.relations.get(key);
    if (!rel || rel.format === 'checkbox' || rel.format === 'date' || rel.format === 'progress') return [];
    const text = valueText(getValue(o, key, s), rel, s);
    return text ? [{ name: rel.name, text }] : [];
  });
}

/** Lets the app draw while a large space is read. */
function pacer(): () => Promise<void> | void {
  let until = performance.now() + 10;
  return () => {
    if (performance.now() < until) return;
    return new Promise<void>((r) => setTimeout(r)).then(() => void (until = performance.now() + 10));
  };
}

const HEAD = ['h1', 'h2', 'h3'];

/** Pages with every word in the title, the properties or the text, best first. */
async function find(words: string[], s: AskSpace, skip: Set<Id> = new Set()): Promise<Found[]> {
  const ws = words.map((w) => w.toLowerCase()).filter(Boolean);
  if (!ws.length) return [];
  const pause = pacer();
  const hits: (Found & { score: number })[] = [];
  for (const o of s.all) {
    if (!live(o) || skip.has(o.id)) continue;
    const p = pause();
    if (p) await p;
    const { lower } = searchText(o);
    const props = propsText(o, s);
    const propsLower = props.map((x) => x.text.toLowerCase());
    if (!ws.every((w) => lower.includes(w) || propsLower.some((t) => t.includes(w)))) continue;
    const name = titleOf(o).toLowerCase();
    const places: Place[] = [];
    let score = name === ws.join(' ') ? 100 : ws.every((w) => name.includes(w)) ? 60 - Math.min(20, name.length / 4) : 0;
    const title = score > 0;
    const at = (text: string) => ws.map((w) => [text.toLowerCase().indexOf(w), w.length]).find(([i]) => i >= 0);
    props.forEach((x) => {
      const i = at(x.text);
      if (!i) return;
      places.push({ prop: x.name, text: snippet(x.text, i[0], i[1]) });
      score += 6;
    });
    const say = (text: string, b?: Block) => {
      const i = at(text);
      if (!i) return;
      places.push({ blockId: b?.id, text: snippet(text, i[0], i[1]) });
      score += b && HEAD.includes(b.type) ? 5 : 1;
    };
    say(o.description ?? '');
    for (const b of allBlocks(o.blocks)) say(blockPlain(b), b);
    score = Math.min(score, title ? 130 : 39) + Math.min(5, Math.max(0, 5 - (Date.now() - o.lastOpenedAt) / 864e5 / 6));
    hits.push({ id: o.id, title, places: places.slice(0, PLACES), more: Math.max(0, places.length - PLACES), score });
  }
  return hits.sort((a, b) => b.score - a.score).map(({ score: _, ...h }) => h);
}

async function findTerm(term: string, s: AskSpace): Promise<{ words: string[]; found: Found[] } | null> {
  const whole = await find([term], s);
  if (whole.length) return { words: [term], found: whole };
  const words = term.split(/[\s、，,]+|的|和|跟|與/).filter(Boolean);
  if (words.length < 2) return null;
  const parts = await find(words, s);
  return parts.length ? { words, found: parts } : null;
}

/** `last`: the page the answer before was about (「它跟什麼有關」). */
export async function answer(raw: string, s: AskSpace, last?: Id): Promise<Answer> {
  const typed = raw.trim().replace(TRIM, '');
  const lastPage = last ? s.objects.get(last) : undefined;
  const page = (name: string) => (isIt(name) && live(lastPage) ? lastPage : pageNamed(name, s.all));
  // A title typed as it is, whatever words are in it, is that page.
  const isTitle = (t: string) => !!t && s.all.some((o) => live(o) && titleOf(o).toLowerCase() === t.toLowerCase());
  if (!isTitle(typed)) {
    // 「多少頁面提到 X」「X 有幾個關聯」 are the other questions: their answers say how many.
    const other = /提到|提過|提及|寫到|寫過|關聯|關連|連結|有關|相關|\bmention|\blink|\brelated\b/i.test(raw);
    if (other) raw = raw.replace(/(?:多少|幾)(?:個|頁(?!面)|篇|種)?/g, '哪些').replace(/^\s*有(?=哪些頁面)/, '').replace(/how many/i, 'which');
    else {
      const counted = countAnswer(raw, s);
      if (counted) return counted;
    }
  }
  const read = readQuestion(raw);
  const { others } = read;
  let { q } = read;
  if (isTitle(typed)) q = { kind: 'find', term: typed };
  else if (q.kind === 'between' && read.whole && isTitle(read.whole)) q = { kind: 'related', term: read.whole };
  else if (q.kind === 'find') {
    const title = [...others].reverse().find(isTitle);
    if (title) q = { kind: 'find', term: title };
  }

  if (q.kind === 'between') {
    const a = page(q.a);
    const b = page(q.b);
    if (a && b && a.id !== b.id) {
      const of = new Map(tiesOf(b, s).map((t) => [t.id, t]));
      const common = tiesOf(a, s).filter((t) => of.has(t.id) && t.id !== b.id);
      const names = [titleOf(a), titleOf(b)];
      const together = await find(names, s, new Set([a.id, b.id, ...common.map((t) => t.id)]));
      return { kind: 'between', a: a.id, b: b.id, direct: howTied(a, b, s), common, together };
    }
    const both = await find([q.a, q.b], s);
    return both.length ? { kind: 'find', term: `${q.a} ${q.b}`, words: [q.a, q.b], found: both, ties: [] } : none(typed, s);
  }

  if (q.kind === 'related') {
    const of = page(q.term);
    if (of) {
      const ties = tiesOf(of, s);
      const name = titleOf(of);
      const named = name.length > 1 ? await find([name], s, new Set([of.id, ...ties.map((t) => t.id)])) : [];
      return { kind: 'related', of: of.id, ties, named };
    }
  }

  if (isIt(q.term) && live(lastPage)) return { kind: 'find', term: titleOf(lastPage), words: [titleOf(lastPage)], found: await find([titleOf(lastPage)], s), ties: tiesOf(lastPage, s), of: last };
  for (const term of [q.term, ...others]) {
    if (!term) continue;
    const got = await findTerm(term, s);
    if (!got) continue;
    const top = got.found[0].title ? s.objects.get(got.found[0].id) : undefined;
    return { kind: 'find', term, ...got, ties: top ? tiesOf(top, s) : [], of: top?.id };
  }
  return none(q.term || typed, s, typed);
}

/** Nothing: pages whose title is in the question may be what was meant. */
function none(term: string, s: AskSpace, typed = term): Answer {
  const t = typed.toLowerCase();
  const near = s.all
    .filter((o) => live(o) && titleOf(o).length > 1 && t.includes(titleOf(o).toLowerCase()))
    .sort((a, b) => titleOf(b).length - titleOf(a).length)
    .slice(0, 3)
    .map((o) => o.id);
  return { kind: 'none', term, near };
}
