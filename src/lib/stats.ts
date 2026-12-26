// 桌寵: questions about how many (「有多少個角色」「每種元素有幾個角色」「平均體力」「總共多少字」),
// counted from what is on this device.
import type { EyesObject, Id, ObjectType, Relation } from '../db/schema';
import { tx } from '../i18n';
import { getValue, isEmpty, searchText, sourceObjects, valueText, type QueryContext } from './query';
import { countText } from './words';

export interface Bar {
  label: string;
  n: number;
  color?: string;
  /** What to ask to see these. */
  ask?: string;
}
export interface Counted {
  kind: 'count';
  /** What was counted, in words; '' = everything. */
  what: string;
  n: number;
  /** The pages counted, last opened first (or ranked, with `value`). */
  ids: Id[];
  /** By `by`, the most first. */
  bars?: Bar[];
  by?: string;
  /** Of a number property: over the pages that have it. */
  sums?: { name: string; filled: number; avg: number; sum: number; min: number; max: number };
  /** Words on them. */
  words?: number;
  /** What each page of `ids` is ranked by. */
  value?: Record<Id, number>;
  /** Made in the last 7 days (for everything). */
  fresh?: number;
}

interface Space extends QueryContext {
  all: EyesObject[];
}

const CUE =
  /多少|幾(?=[個頁篇種位隻件項則條字])|總共|一共|總數|統計|數量|數目|分佈|分布|比例|平均|總和|加總|合計|最[高低大小多少長短]|字數|\bhow many\b|\bhow much\b|\bcount\b|\bnumber of\b|\btotal\b|\baverage\b|\bmean\b|\bsum\b|\bhighest\b|\blowest\b|\blongest\b|\bshortest\b|\bstat(?:s|istics)\b|\bbreakdown\b|\bdistribution\b/i;
const WHERE = /在哪|哪裡|\bwhere\b/i;
const WORDS = /多少(?:個)?字|幾(?:個)?字|字數|最長|最短|\bwords?\b|\blongest\b|\bshortest\b/i;
const EACH = /各|每(?:個|種|一)?|分佈|分布|比例|統計|\beach\b|\bper\b|\bby\b|\bbreakdown\b|\bdistribution\b|\bstat(?:s|istics)\b/i;
const SUMS = /平均|總和|加總|合計|最[高低大小多少]|\baverage\b|\bmean\b|\bsum\b|\btotal\b|\bhighest\b|\blowest\b/i;
const LOW = /最[低小少短]|\blowest\b|\bshortest\b/i;
/** Words that only make the question, at the ends of what is left of it. */
const FILL =
  '頁面|條目|一共|請問|請|幫我|告訴我|我想知道|想知道|列出|總共|一共|共有|共|總數|總|統計|數量|數目|分佈|分布|比例|平均|總和|加總|合計|最[高低大小多少長短]|字數|多少|幾|全部|所有|整體|整個|目前|現在|其中|裡面|裡|內|中|eyes|空間|我|有|是|的|了|過|嗎|呢|啊|個|頁|篇|種|位|名|隻|件|項|則|條|字|各|每|一|在|被|為|跟|和|與|按|依|照|屬性|類型|物件|東西|筆記|新增|建立|創建|加入|編輯|修改|更新|改|還|填|寫|用|有著' +
  '|how many|how much|number of|count|total|average|mean|sum|highest|lowest|longest|shortest|statistics|stats|breakdown|distribution|words?|word count|everything|pages?|objects?|notes?|entries|entry|do i have|did i|i have|have|has|are there|is there|there|are|is|were|was|the|a|an|of|in|on|my|all|each|per|by|with|for|and|what|which|show|me|i|do|created?|made|added?|edited|changed|eyes';
const ENDS = new RegExp(`^(?:[\\s,，、:：?？!！。.「」『』“”"]+|${FILL})`, 'i');
const TAILS = new RegExp(`(?:[\\s,，、:：?？!！。.「」『』“”"]+|${FILL})$`, 'i');
const latin = (s: string) => /^[a-z]/i.test(s);
function strip(text: string): string {
  let t = text;
  for (;;) {
    let next = t;
    const a = next.match(ENDS)?.[0];
    // (A whole word, in English.)
    if (a && !(latin(a) && /[a-z]$/i.test(a) && /^[a-z]/i.test(next.slice(a.length)))) next = next.slice(a.length);
    const b = next.match(TAILS)?.[0];
    if (b && !(latin(b) && /[a-z]$/i.test(next.slice(0, -b.length)))) next = next.slice(0, -b.length);
    if (next === t) return t;
    t = next;
  }
}

const DAY = 864e5;
const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
/** Days named in the question. */
function period(text: string, now: number): { said: string; label: string; from: number; to: number } | null {
  const d = new Date(now);
  const today = midnight(now);
  const week = midnight(today - ((d.getDay() + 6) % 7) * DAY + DAY / 24); // Monday
  const month = (n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1).getTime();
  const year = (n: number) => new Date(d.getFullYear() + n, 0, 1).getTime();
  const list: [RegExp, string, number, number][] = [
    [/今天|今日|\btoday\b/i, tx('今天'), today, Infinity],
    [/昨天|昨日|\byesterday\b/i, tx('昨天'), midnight(today - DAY / 2), today],
    [/(?:上|前一)(?:個)?(?:週|周|星期|禮拜)|\blast week\b/i, tx('上週'), midnight(week - 6.5 * DAY), week],
    [/(?:這|本|這一)(?:個)?(?:週|周|星期|禮拜)|\bthis week\b/i, tx('這週'), week, Infinity],
    [/上(?:個)?月|\blast month\b/i, tx('上個月'), month(-1), month(0)],
    [/(?:這|本)(?:個)?月|\bthis month\b/i, tx('這個月'), month(0), Infinity],
    [/去年|\blast year\b/i, tx('去年'), year(-1), year(0)],
    [/今年|\bthis year\b/i, tx('今年'), year(0), Infinity],
  ];
  for (const [re, label, from, to] of list) {
    const m = text.match(re);
    if (m) return { said: m[0], label, from, to };
  }
  const n = text.match(/(?:最近|過去|近)\s*(\d{1,3})\s*(?:天|日)|\b(?:last|past)\s+(\d{1,3})\s+days\b/i);
  if (!n) return null;
  const days = Math.max(1, Number(n[1] ?? n[2]));
  return { said: n[0], label: tx('最近 {0} 天', days), from: midnight(today - (days - 1) * DAY + DAY / 24), to: Infinity };
}

const live = (o: EyesObject | undefined): o is EyesObject => !!o && !o.isArchived && !o.isTemplate && !o.deletedAt;
const recent = (list: EyesObject[]) => [...list].sort((a, b) => b.lastOpenedAt - a.lastOpenedAt).map((o) => o.id);

/** Longest first, the names found in `text`; each is taken out of it. */
class Rest {
  constructor(public text: string) {}
  take<T>(items: { name: string; is: T }[], least = 1): T | undefined {
    let best: { name: string; is: T; at: number; len: number } | undefined;
    const lower = this.text.toLowerCase();
    for (const it of items) {
      const name = it.name.trim().toLowerCase();
      if (name.length < least || (best && name.length <= best.name.length)) continue;
      const at = lower.indexOf(name);
      if (at < 0) continue;
      let len = name.length;
      if (latin(name)) {
        // A whole word, one or many of them.
        if (/[a-z0-9]/i.test(lower[at - 1] ?? '')) continue;
        len += lower.slice(at + len).match(/^e?s(?![a-z0-9])/i)?.[0].length ?? 0;
        if (/[a-z0-9]/i.test(lower[at + len] ?? '')) continue;
      }
      best = { name, is: it.is, at, len };
    }
    if (best) this.text = `${this.text.slice(0, best.at)}\n${this.text.slice(best.at + best.len)}`;
    return best?.is;
  }
  cut(said: string | RegExp) {
    this.text = this.text.replace(said, '\n');
  }
}

const isPageType = (t: ObjectType) => t.id.endsWith(':type:page');

/** The answer to a question about how many, or null when it is not one (or nothing in it is known). */
export function countAnswer(raw: string, s: Space, now = Date.now()): Counted | null {
  if (!CUE.test(raw) || WHERE.test(raw)) return null;
  const all = s.all.filter(live);
  const rest = new Rest(raw.trim());
  const types = [...s.types.values()].filter((t) => !t.deletedAt && t.name.trim());
  const rels = [...s.relations.values()].filter((r) => r.name.trim() && !r.key.startsWith('__'));
  const words = WORDS.test(raw);

  // A page by its name: how many words are on it.
  if (words) {
    const page = new Rest(rest.text);
    const o = page.take(
      all.filter((x) => x.name.trim().length > 1 && !x.items && !x.setOf).map((x) => ({ name: x.name, is: x })),
      2,
    );
    if (o && !strip(page.text.replace(/\n/g, ' ')) && !types.some((t) => t.name.trim() === o.name.trim())) {
      return { kind: 'count', what: o.name, n: 1, ids: [o.id], words: countText(o.blocks).words };
    }
  }

  // Which pages: of a collection or a type…
  const said: string[] = [];
  let list = all;
  const box = rest.take(all.filter((o) => (o.items || o.setOf) && o.name.trim().length > 1).map((o) => ({ name: o.name, is: o })));
  const named = (list: ObjectType[]) => list.flatMap((t) => [t.name, t.pluralName].filter(Boolean).map((name) => ({ name, is: t })));
  // (「頁面」 is the kind of that name, unless another is named or it is the pages of a collection: 「角色頁面」.)
  const type = rest.take(named(types.filter((t) => !isPageType(t)))) ?? (box ? undefined : rest.take(named(types.filter(isPageType))));
  if (box && !(type && type.name.length > box.name.length)) {
    list = sourceObjects(box, s.all).filter(live);
    said.push(tx('「{0}」裡', box.name));
  }
  if (type) {
    list = list.filter((o) => o.typeId === type.id);
    said.push(type.name);
  }
  // …made or changed in a time…
  const when = period(raw, now);
  if (when) {
    rest.cut(when.said);
    const edited = /編輯|修改|更新|改過|改了|\bedit(?:ed)?\b|\bchanged\b/i.test(raw);
    list = list.filter((o) => {
      const t = edited ? o.updatedAt : o.createdAt;
      return t >= when.from && t < when.to;
    });
    said.push(edited ? tx('{0}編輯過', when.label) : tx('{0}新增', when.label));
  }
  // …with an option chosen. (A one-letter one only of a known kind of page.)
  const options = rels.flatMap((r) => (r.format === 'select' || r.format === 'tag' ? r.options.map((o) => ({ name: o.label, is: { r, id: o.id, label: o.label } })) : []));
  const has = (o: EyesObject, r: Relation, id: string) => {
    const v = getValue(o, r.key, s);
    return Array.isArray(v) ? v.includes(id) : v === id;
  };
  let picked = 0;
  for (; picked < 3; picked++) {
    // The one some of these pages have, when two properties share a name for an option.
    const used = options.filter((x) => list.some((o) => has(o, x.is.r, x.is.id)));
    const opt = rest.take(used, type || box ? 1 : 2) ?? rest.take(options, 2);
    if (!opt) break;
    list = list.filter((o) => has(o, opt.r, opt.id));
    said.push(tx('{0}：{1}', opt.r.name, opt.label));
  }
  // …tasks done or not.
  const done = rest.text.match(/(未|沒有?|還沒有?|尚未)?(?:完成|做完)|\b(not |un)?(?:done|finished)\b/i);
  if (done) {
    const tasks = new Set(types.filter((t) => t.layout === 'todo').map((t) => t.id));
    const not = !!(done[1] || done[2]);
    rest.cut(done[0]);
    list = list.filter((o) => tasks.has(o.typeId) && (getValue(o, 'done', s) === true) !== not);
    if (!type) said.push(tx('任務'));
    said.push(not ? tx('未完成') : tx('已完成'));
  }
  // By a property, or of a number.
  const rel = rest.take(rels.map((r) => ({ name: r.name, is: r })));
  const known = !!(box || type || when || picked || done || rel);
  const byType = /類型|\btypes?\b|\bkinds?\b/i.test(rest.text);

  // What is left of the question: words the pages must have.
  const left = rest.text
    .split('\n')
    .map(strip)
    .filter((t) => t && !/^(?:types?|kinds?|類|型)$/i.test(t));
  if (left.length && !known) return null;
  if (left.length) {
    const ws = left.flatMap((t) => t.split(/[\s、，,]+/)).filter(Boolean).map((t) => t.toLowerCase());
    list = list.filter((o) => {
      const props = Object.keys(o.relations).map((k) => valueText(getValue(o, k, s), s.relations.get(k), s).toLowerCase());
      return ws.every((w) => searchText(o).lower.includes(w) || props.some((p) => p.includes(w)));
    });
    said.push(tx('提到「{0}」', left.join(' ')));
  }

  const out: Counted = { kind: 'count', what: said.join(tx('、')), n: list.length, ids: recent(list) };
  const rank = (value: Record<Id, number>, low: boolean) => {
    out.value = value;
    out.ids = list.filter((o) => o.id in value).sort((a, b) => (low ? 1 : -1) * (value[a.id] - value[b.id])).map((o) => o.id);
  };

  if (words) {
    const each = Object.fromEntries(list.map((o) => [o.id, countText(o.blocks).words]));
    out.words = Object.values(each).reduce((a, b) => a + b, 0);
    rank(each, LOW.test(raw));
    return out;
  }
  if (rel && (rel.format === 'number' || rel.format === 'progress')) {
    const each: Record<Id, number> = {};
    for (const o of list) {
      const v = getValue(o, rel.key, s);
      if (!isEmpty(v) && Number.isFinite(Number(v))) each[o.id] = Number(v);
    }
    const nums = Object.values(each);
    if (!SUMS.test(raw) && !EACH.test(raw)) {
      list = list.filter((o) => o.id in each);
      return { ...out, what: [...said, tx('填了「{0}」', rel.name)].join(tx('、')), n: list.length, ids: recent(list) };
    }
    const sum = nums.reduce((a, b) => a + b, 0);
    out.sums = { name: rel.name, filled: nums.length, sum, avg: nums.length ? sum / nums.length : 0, min: nums.length ? Math.min(...nums) : 0, max: nums.length ? Math.max(...nums) : 0 };
    rank(each, LOW.test(raw));
    return out;
  }
  if (rel) {
    const bars = new Map<string, Bar>();
    const add = (key: string, label: string, color?: string, ask?: string) => {
      const b = bars.get(key) ?? { label, n: 0, color, ask };
      b.n++;
      bars.set(key, b);
    };
    const kind = type ? tx('{0}有多少個？', type.name) : '';
    for (const o of list) {
      const v = getValue(o, rel.key, s);
      if (rel.format === 'checkbox') add(String(v === true), v === true ? tx('已勾選') : tx('未勾選'));
      else if (isEmpty(v)) add('', tx('沒有{0}', rel.name));
      else
        for (const x of Array.isArray(v) ? v : [v]) {
          const opt = rel.options?.find((p) => p.id === x);
          const label = opt?.label ?? (rel.format === 'date' ? new Date(Number(x)).getFullYear().toString() : valueText(x as string, rel, s));
          if (label) add(opt ? opt.id : label, label, opt?.color, opt && kind ? `${opt.label} ${kind}` : undefined);
          else add('', tx('沒有{0}', rel.name));
        }
    }
    // Those without it at the end. (A page may be of a type that does not have the property at all.)
    const none = bars.get('');
    bars.delete('');
    out.bars = [...[...bars.values()].sort((a, b) => b.n - a.n || a.label.localeCompare(b.label)), ...(none && (type || box) ? [none] : [])];
    out.by = rel.name;
    if (!type && !box) {
      list = list.filter((o) => !isEmpty(getValue(o, rel.key, s)));
      out.n = list.length;
      out.ids = recent(list);
    }
    return out;
  }
  if (!known || byType || (!type && !picked && !done && EACH.test(raw))) {
    const n = new Map<string, number>();
    for (const o of list) n.set(o.typeId, (n.get(o.typeId) ?? 0) + 1);
    out.by = tx('類型');
    out.bars = [...n].map(([id, k]) => ({ label: s.types.get(id)?.name ?? '', n: k, ask: known ? undefined : tx('{0}有多少個？', s.types.get(id)?.name ?? '') })).filter((b) => b.label).sort((a, b) => b.n - a.n || a.label.localeCompare(b.label));
    if (!known) out.fresh = list.filter((o) => o.createdAt >= midnight(now - 6 * DAY)).length;
  }
  return out;
}
