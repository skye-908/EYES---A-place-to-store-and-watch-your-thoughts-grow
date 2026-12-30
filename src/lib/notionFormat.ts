// What the two readers of a Notion export (HTML: notionHtml.ts, Markdown & CSV:
// notionMd.ts) hand to notion.ts, and what they share.
import { OPTION_COLORS, type Block, type OptionColor, type RelationFormat } from '../db/schema';

export const COLORS: Record<string, OptionColor> = {
  default: 'grey',
  gray: 'grey',
  brown: 'orange',
  orange: 'orange',
  yellow: 'yellow',
  green: 'teal',
  teal: 'teal',
  blue: 'blue',
  purple: 'purple',
  pink: 'pink',
  red: 'red',
};

/** A property's value as it stands in the export. */
export interface Cell {
  text: string;
  options?: { label: string; color?: OptionColor }[];
  checked?: boolean;
  /** Where its links lead (as written in the export). */
  refs?: string[];
  /** Pictures and files kept in a property (their addresses). */
  files?: string[];
}

export interface Column {
  name: string;
  /** Notion's own name of the kind (select, multi_select, relation…), where the export tells. */
  type?: string;
}

export interface Row {
  title: string;
  /** Its page's address or id, where it has one. */
  ref?: string;
  cells: Map<string, Cell>;
}

export interface Table {
  /** Notion's id (32 hex digits), or one made from where it is. */
  id: string;
  title: string;
  icon: string;
  description: string;
  columns: Column[];
  rows: Row[];
}

/** What a page's blocks are made with: what an address in it leads to. */
export interface BodyCtx {
  /** The page's id in Notion. */
  notionId: string;
  /** Its id in EYES. */
  pageId: string;
  /** A page (its EYES id), a file kept in EYES, an address outside, or nothing. */
  resolve(href: string): Target;
  /** An inline database (by its id): the EYES id of its set. */
  table(id: string): string | null;
  blockId(notionId?: string): string;
  note(text: string): void;
}
export type Target = { page: string } | { file: string; mime: string } | { url: string } | null;

export interface NotionPage {
  /** In the export, without its ending: "Projects/Plan 0123…" */
  path: string;
  id: string;
  title: string;
  icon: string;
  /** The address of its cover. */
  cover: string;
  description: string;
  cells: Map<string, Cell>;
  types: Map<string, string>;
  /** Set when the page is a database. */
  table?: Table;
  /** The databases standing in its text. */
  inline: Table[];
  body(ctx: BodyCtx): Block[];
}

export const hex32 = (s: string): string | undefined => s.match(/(?:^|[^0-9a-f])([0-9a-f]{32})(?![0-9a-f])/i)?.[1].toLowerCase() ?? s.match(/[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}/i)?.[0].replace(/-/g, '').toLowerCase();

/** A short id made from a text, the same each time. */
export function hashOf(s: string): string {
  let a = 0xcbf29ce4;
  let b = 0x84222325;
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ s.charCodeAt(i), 0x5bd1e995) ^ (a >>> 13);
  }
  return (a >>> 0).toString(36) + (b >>> 0).toString(36);
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

/** A date as Notion writes it, or null: "June 3, 2024 10:00 AM (GMT+8)", "2024/06/03", "2024年6月3日", "03/06/2024" (day first). */
export function oneDate(raw: string): number | null {
  const s = raw.replace(/^@/, '').replace(/\([^)]*\)/g, '').trim();
  const time = s.match(/(上午|下午|AM|PM)?\s*(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  const day = time ? s.slice(0, time.index).replace(/,\s*$/, '').trim() : s;
  let y = 0;
  let mo = 0;
  let d = 0;
  let m: RegExpMatchArray | null;
  if ((m = day.match(/^([A-Za-z]{3,9})\.? (\d{1,2}),? (\d{4})$/))) [y, mo, d] = [+m[3], MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()) + 1, +m[2]];
  else if ((m = day.match(/^(\d{1,2}) ([A-Za-z]{3,9})\.?,? (\d{4})$/))) [y, mo, d] = [+m[3], MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()) + 1, +m[1]];
  else if ((m = day.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})T?$/))) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = day.match(/^(\d{4})\s*年\s*(\d{1,2})\s*月\s*(\d{1,2})\s*日$/))) [y, mo, d] = [+m[1], +m[2], +m[3]];
  else if ((m = day.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/))) {
    [y, mo, d] = [+m[3], +m[2], +m[1]];
    if (mo > 12) [mo, d] = [d, mo];
  }
  if (!y || mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  let h = time ? +time[2] : 0;
  const half = (time?.[1] ?? time?.[4] ?? '').toUpperCase();
  if ((half === 'PM' || half === '下午') && h < 12) h += 12;
  if ((half === 'AM' || half === '上午') && h === 12) h = 0;
  return new Date(y, mo - 1, d, h, time ? +time[3] : 0).getTime();
}

/** A date, or the two of a range. */
export function dates(raw: string): [number, number | null] | null {
  const parts = raw.split(/\s*(?:→|->)\s*/);
  const from = oneDate(parts[0]);
  if (from === null || parts.length > 2) return null;
  if (parts.length === 1) return [from, null];
  // "June 3, 2024 10:00 AM → 11:00 AM": the same day.
  const to = oneDate(parts[1]) ?? (/^\s*\d{1,2}:\d{2}/.test(parts[1]) ? oneDate(`${parts[0].replace(/\s*(上午|下午)?\s*\d{1,2}:\d{2}.*$/, '')} ${parts[1]}`) : null);
  return [from, to];
}

export function oneNumber(raw: string): number | null {
  const s = raw.replace(/[,\s%$€£¥￥₩₹]|NT\$|HK\$|US\$/g, '').replace(/^(?:NT|HK|US|A|C)(?=-?\d)/, '');
  return /^-?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s) ? Number(s) : null;
}

const URL_ = /^https?:\/\/\S+$/i;

/** What a column holds: what the export says it is, as far as its values bear it out, else what they look like. */
export function formatOf(type: string | undefined, cells: Cell[]): RelationFormat | 'skip' {
  const full = cells.filter((c) => c.text.trim() || c.options?.length || c.refs?.length || c.files?.length || c.checked !== undefined);
  const every = (f: (c: Cell) => boolean) => full.length > 0 && full.every(f);
  const isNumber = every((c) => oneNumber(c.text) !== null);
  const isDate = every((c) => dates(c.text) !== null);
  switch (type) {
    case 'select':
    case 'status':
      return 'select';
    case 'multi_select':
    case 'person':
    case 'people':
    case 'created_by':
    case 'last_edited_by':
      return 'tag';
    case 'relation':
      return 'object';
    case 'checkbox':
      return 'checkbox';
    case 'url':
      return 'url';
    case 'email':
      return 'email';
    case 'phone_number':
      return 'phone';
    case 'number':
      return isNumber || !full.length ? 'number' : 'text';
    case 'date':
      return isDate || !full.length ? 'date' : 'text';
    case 'created_time':
    case 'last_edited_time':
    case 'button':
      return 'skip';
    case 'text':
    case 'title':
    case 'file':
    case 'auto_increment_id':
      return 'text';
  }
  // A formula, a rollup, or an export that does not say.
  if (every((c) => c.checked !== undefined)) return 'checkbox';
  if (every((c) => !!c.options?.length)) return full.some((c) => c.options!.length > 1) ? 'tag' : 'select';
  if (every((c) => !!c.refs?.length)) return 'object';
  if (isDate) return 'date';
  if (isNumber) return 'number';
  if (every((c) => URL_.test(c.text.trim()))) return 'url';
  if (every((c) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(c.text.trim()))) return 'email';
  return 'text';
}

export const isColor = (c: string): c is OptionColor => (OPTION_COLORS as string[]).includes(c);
export const extOf = (name: string): string => name.match(/\.([a-z0-9]{1,5})$/i)?.[1].toLowerCase() ?? '';
/** `file` block's kind for a file or an address by its ending. */
export function fileProcessor(mime: string): string {
  const k = mime.split('/')[0];
  return k === 'image' || k === 'video' || k === 'audio' ? k : 'any';
}
