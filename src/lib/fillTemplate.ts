// Putting an entry's fields where a template has a place for them: after 「性別：」,
// under a heading, over a 【placeholder】, or in a property.
import type { Block, BlockType, Relation } from '../db/schema';
import { allBlocks } from './blocks';
import { newId } from './id';
import { norm, type Entry, type Field } from './pdfEntries';
import { escapeHtml, htmlToText } from './sanitize';

export interface Slot {
  /** slot:<block>:<nth in the block>, or prop:<relation key>. */
  id: string;
  name: string;
  kind: 'heading' | 'line' | 'placeholder' | 'prop';
}

const HEADINGS: BlockType[] = ['h1', 'h2', 'h3'];
const LINES: BlockType[] = ['text', 'bullet', 'numbered', 'quote', 'callout', 'toggle', 'todo'];
const textOf = (b: Block) => htmlToText(b.text);
/** All of the block is a note of what goes there: 【異能力描述】. */
const placeholder = (s: string) => s.trim().match(/^(?:【([^】]+)】|\[([^\]]+)\]|<([^>]+)>|〈([^〉]+)〉|（([^）]+)）)$/)?.slice(1).find(Boolean);
/** 「年齡：」, or several in a line with nothing after any of them. */
function emptyLabels(s: string): { name: string; end: number }[] {
  if (!/^\s*(?:[^:：]{1,24}[:：]\s*(?:【[^】]*】\s*)?)+$/.test(s)) return [];
  return [...s.matchAll(/([^:：【】]{1,24})[:：]/g)].map((m) => ({ name: m[1].trim(), end: m.index + m[0].length }));
}

export function templateSlots(blocks: Block[], relations: Relation[] = []): Slot[] {
  const out: Slot[] = [];
  for (const b of allBlocks(blocks)) {
    const text = textOf(b);
    if (HEADINGS.includes(b.type)) {
      if (norm(text)) out.push({ id: `slot:${b.id}:0`, name: text.replace(/\s*[:：]\s*$/, '').trim(), kind: 'heading' });
    } else if (LINES.includes(b.type)) {
      const hint = placeholder(text);
      if (hint) out.push({ id: `slot:${b.id}:0`, name: hint, kind: 'placeholder' });
      else emptyLabels(text).forEach((l, i) => norm(l.name) && out.push({ id: `slot:${b.id}:${i}`, name: l.name, kind: b.type === 'toggle' ? 'heading' : 'line' }));
    }
  }
  const usable: Relation['format'][] = ['text', 'number', 'date', 'select', 'tag', 'url', 'email', 'phone', 'progress'];
  for (const r of relations) if (!r.readonly && !r.system && usable.includes(r.format)) out.push({ id: `prop:${r.key}`, name: r.name, kind: 'prop' });
  return out;
}

/** Names for one thing (compared with norm). */
const SAME = [
  ['姓名', '名字', '名稱', '全名', '對象全名', '角色名', '角色名稱', '本名', 'name', 'fullname'],
  ['暱稱', '綽號', '別名', '外號', '小名', 'nickname', 'alias'],
  ['年齡', '歲數', '年紀', 'age'],
  ['性別', 'gender', 'sex'],
  ['生日', '出生日期', '出生年月日', 'birthday', 'dateofbirth'],
  ['身高', 'height'],
  ['體重', 'weight'],
  ['外表', '外貌', '外觀', '樣貌', '長相', 'appearance', 'looks'],
  ['服裝', '穿搭', '穿著', '衣著', 'outfit'],
  ['能力', '異能力', '異能', '技能', '超能力', '特殊能力', 'ability', 'abilities', 'power', 'skill'],
  ['喜歡', '喜歡的事物', '喜歡的東西', '喜好', 'likes'],
  ['討厭', '討厭的事物', '討厭的東西', '不喜歡', 'dislikes'],
  ['興趣', '愛好', '嗜好', 'hobby', 'hobbies'],
  ['性格', '個性', '表現性格', 'personality'],
  ['簡介', '介紹', '個人簡介', '角色簡介', '人物簡介', '背景', '背景故事', 'bio', 'profile', 'background', 'description'],
  ['陣營', '所屬陣營', '所屬', '組織', '勢力', 'affiliation', 'faction'],
  ['特點', '特徵', '特色', 'features', 'traits'],
  ['名言', '台詞', '口頭禪', '語錄', 'quote'],
  ['職業', '工作', 'job', 'occupation'],
];

/** Where each source goes, as far as the names tell; each place is used once. */
export function matchSlots(sources: { id: string; names: string[] }[], slots: Slot[]): Record<string, string> {
  const out: Record<string, string> = {};
  const used = new Set<string>();
  const pass = (same: (a: string, b: string) => boolean) => {
    for (const s of sources) {
      if (out[s.id]) continue;
      const hit = slots.find((x) => !used.has(x.id) && x.kind !== 'placeholder' && s.names.some((n) => norm(n) && same(norm(n), norm(x.name))));
      if (!hit) continue;
      out[s.id] = hit.id;
      used.add(hit.id);
    }
  };
  pass((a, b) => a === b);
  pass((a, b) => SAME.some((g) => g.includes(a) && g.includes(b)));
  pass((a, b) => Math.min(a.length, b.length) > 1 && (a.includes(b) || b.includes(a)));
  return out;
}

export interface Fill extends Field {
  /** A slot's id; 'end': at the end of the page. */
  to: string;
}

/** `text` put into inline HTML at a place in its plain text (after the formatting that ends there). */
function insertAt(html: string, at: number, text: string): string {
  const box = document.createElement('div');
  box.innerHTML = html;
  const walk = document.createTreeWalker(box, NodeFilter.SHOW_TEXT);
  let left = at;
  for (let n = walk.nextNode() as Text | null; n; n = walk.nextNode() as Text | null) {
    if (left > n.data.length) {
      left -= n.data.length;
      continue;
    }
    if (left < n.data.length) n.insertData(left, text);
    else {
      let after: Node = n;
      while (after.parentNode !== box && !after.nextSibling) after = after.parentNode!;
      after.parentNode!.insertBefore(document.createTextNode(text), after.nextSibling);
    }
    return box.innerHTML;
  }
  return html + escapeHtml(text);
}

const para = (text: string, like?: Block): Block => ({ id: newId('b'), type: like?.type ?? 'text', text: escapeHtml(text), ...(like?.indent ? { indent: like.indent } : {}), ...(like?.icon ? { icon: like.icon } : {}) });

/**
 * The page's blocks with the values in. `blocks` are the page's copies of the template's
 * (each knows its own, `tpl`), or the template's.
 */
export function fillBlocks(blocks: Block[], fills: Fill[]): Block[] {
  const at = new Map<string, Fill[]>();
  for (const f of fills) if ((f.inline || f.body.length) && f.to.startsWith('slot:')) at.set(f.to, [...(at.get(f.to) ?? []), f]);
  const taken = new Set<string>();

  const list = (src: Block[]): Block[] => {
    const out = src.map((b) => (b.columns ? { ...b, columns: b.columns.map(list) } : b));
    for (let i = 0; i < out.length; i++) {
      const b = out[i];
      const key = b.tpl ?? b.id;
      const next = out[i + 1];
      const free = (x: Block | undefined): x is Block => !!x && LINES.includes(x.type) && !taken.has(x.id) && !at.has(`slot:${x.tpl ?? x.id}:0`) && (!textOf(x).trim() || !!placeholder(textOf(x)));
      const text = textOf(b);
      const labels = LINES.includes(b.type) ? emptyLabels(text) : [];

      if (labels.length && !placeholder(text)) {
        const extra: string[] = [];
        // From the last one, so the places before it stay where they are.
        for (let n = labels.length - 1; n >= 0; n--) {
          const got = at.get(`slot:${key}:${n}`);
          if (!got) continue;
          const [first, ...rest] = got.flatMap(paragraphs);
          if (n === labels.length - 1 && free(next) && ['quote', 'callout'].includes(next.type) && labels.length === 1) {
            out[i + 1] = { ...next, text: [first, ...rest].map(escapeHtml).join('<br>') };
            taken.add(next.id);
            continue;
          }
          const gap = n < labels.length - 1 && !/\s/.test(text[labels[n].end] ?? '') ? '　' : '';
          out[i] = { ...out[i], text: insertAt(out[i].text, labels[n].end, first + gap) };
          extra.unshift(...rest);
        }
        out.splice(i + 1, 0, ...extra.map((t) => para(t)));
        i += extra.length;
        continue;
      }

      const got = at.get(`slot:${key}:0`);
      if (!got) continue;
      if (placeholder(text) && !HEADINGS.includes(b.type)) {
        const [first, ...rest] = got.flatMap(paragraphs);
        out[i] = { ...b, text: escapeHtml(first) };
        out.splice(i + 1, 0, ...rest.map((t) => para(t, b)));
        i += rest.length;
        continue;
      }
      if (!HEADINGS.includes(b.type)) continue;
      // 「異能力：」 with a name beside it and a text under it: the name goes on the heading.
      let values = got.flatMap(paragraphs);
      if (/[:：]\s*$/.test(text) && got.length === 1 && got[0].inline && (got[0].body.length || !free(next))) {
        out[i] = { ...b, text: insertAt(b.text, text.length, got[0].inline) };
        values = got[0].body;
      }
      if (!values.length) continue;
      let j = i + 1;
      if (free(out[j])) {
        out[j] = { ...out[j], text: escapeHtml(values[0]) };
        taken.add(out[j].id);
        const like = out[j];
        out.splice(j + 1, 0, ...values.slice(1).map((t) => para(t, like)));
      } else out.splice(j, 0, ...values.map((t) => para(t)));
      j += values.length;
      i = j - 1;
    }
    return out;
  };
  const filled = list(blocks);
  const rest = fills.filter((f) => f.to === 'end' && (f.inline || f.body.length));
  return [...filled, ...rest.flatMap((f) => (f.label ? [`${f.label}：${f.inline}`, ...f.body] : paragraphs(f)).map((t) => para(t)))];
}

/** A field that shares its place with another keeps its name. */
const paragraphs = (f: Fill): string[] => (f.label ? [`${f.label}：${f.inline}`, ...f.body] : [f.inline, ...f.body].filter(Boolean));

export const TITLE = 'title';
/** What of an entry can be put somewhere: its title, the lines before the labels, its fields. */
export function sourcesOf(entries: Entry[], labels: string[]): { id: string; count: number; sample: string }[] {
  const ids = [TITLE, ...new Set(entries.flatMap((e) => e.head.map((h) => h.key))), ...labels.map((l) => `field:${l}`)];
  return ids.map((id) => {
    const values = entries.map((e) => valueOf(e, id)).filter((v) => v.inline || v.body.length);
    const v = values[0];
    return { id, count: values.length, sample: v ? [v.inline, ...v.body].filter(Boolean).join(' ').slice(0, 80) : '' };
  });
}

export function valueOf(e: Entry, id: string): Field {
  if (id === TITLE) return { label: '', inline: e.title, body: [] };
  if (!id.startsWith('field:')) return { label: '', inline: '', body: e.head.filter((h) => h.key === id).map((h) => h.text) };
  const got = e.fields.filter((f) => f.label === id.slice(6));
  return { label: '', inline: got.map((f) => f.inline).filter(Boolean).join('；'), body: got.flatMap((f) => f.body) };
}

/**
 * An entry's values with where they go. A field keeps its name at the page's end, and where
 * several share a place: all but the one the place is for (`matched`), which comes first.
 */
export function fillsOf(e: Entry, map: Record<string, string>, ids: string[], matched: Record<string, string> = {}): Fill[] {
  const goes = ids.filter((id) => map[id] && map[id] !== 'skip');
  const own = (id: string) => matched[id] === map[id];
  return [...goes.filter(own), ...goes.filter((id) => !own(id))].flatMap((id) => {
    const v = valueOf(e, id);
    if (!v.inline && !v.body.length) return [];
    const to = map[id];
    const named = id.startsWith('field:') && !own(id) && (to === 'end' || goes.filter((x) => map[x] === to).length > 1);
    return [{ ...v, label: named ? id.slice(6) : '', to }];
  });
}

/** A property's value out of text; `option` gives the id of an option by its name. */
export function propValue(text: string, rel: Relation, option: (label: string) => string): string | number | string[] | null {
  const t = text.trim();
  if (!t) return null;
  switch (rel.format) {
    case 'number':
    case 'progress': {
      const n = t.replace(/(\d),(?=\d{3})/g, '$1').match(/-?\d+(?:\.\d+)?/);
      return n ? Number(n[0]) : null;
    }
    case 'date': {
      const m = t.match(/(\d{4})\s*[-/.年]\s*(\d{1,2})\s*[-/.月]\s*(\d{1,2})/);
      return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12).getTime() : null;
    }
    case 'select':
      return option(t);
    case 'tag':
      return [...new Set(t.split(/[、，,;；/|]/).map((x) => x.trim()).filter(Boolean))].map(option);
    default:
      return t;
  }
}
