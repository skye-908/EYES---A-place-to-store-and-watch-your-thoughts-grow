// Core data model. Everything in EYES is an "object": pages, notes, tasks,
// sets and collections are objects that differ by their type and layout.
// Types and relations (properties) are user-editable and scoped to a space.

export type Id = string;

export interface Space {
  id: Id;
  name: string;
  icon: string;
  /** The home page's greetings: 深夜 (0–5), 早上 (5–12), 下午 (12–18), 晚上 (18–24); unset ones use the defaults. */
  greetings?: string[];
  /** The home page's cover for each of those times ("file:<id>"); unset ones use the home page's own cover. */
  greetingCovers?: string[];
  /**
   * 自動連結: where a word leads (word → a page's object id, or "<object id>#<block id>" for a heading in it). Wherever the word appears in a
   * page it shows as a link there (drawn over the text, which is not changed: no
   * backlinks), except on its main page and on pages that switched it off.
   */
  smartLinks?: Record<string, string>;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}

/** How an object page is laid out. */
export type Layout = 'basic' | 'note' | 'todo' | 'profile' | 'set' | 'collection' | 'map';

export interface ObjectType {
  id: Id;
  spaceId: Id;
  name: string;
  pluralName: string;
  icon: string;
  layout: Layout;
  /** Relation keys shown on every object of this type, in order. */
  relationKeys: string[];
  /** Built-in types cannot be deleted (but can be renamed). */
  system?: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}

export type RelationFormat =
  | 'text'
  | 'number'
  | 'date'
  | 'checkbox'
  | 'select'
  | 'tag'
  | 'url'
  | 'email'
  | 'phone'
  | 'object'
  | 'progress';

export interface SelectOption {
  id: Id;
  label: string;
  color: OptionColor;
  /** An emoji shown before the label (or instead of it, where a view asks for icons only). */
  icon?: string;
}

export type OptionColor =
  | 'grey'
  | 'yellow'
  | 'orange'
  | 'red'
  | 'pink'
  | 'purple'
  | 'blue'
  | 'ice'
  | 'teal'
  | 'lime';

export interface Relation {
  /** Composite id: `${spaceId}:${key}`. */
  id: Id;
  spaceId: Id;
  key: string;
  name: string;
  format: RelationFormat;
  options: SelectOption[];
  /** For `progress` (數字條) relations: the range every object's value is shown in (0 and 100 by default). */
  min?: number;
  max?: number;
  /** For `progress` relations: one bar (default) or a row of cells. */
  progressStyle?: 'bar' | 'cells';
  /** For `progress` relations: always show this many decimal places (0–3, zeros too); unset = as needed, up to 3. */
  decimals?: number;
  /** For `object` relations: limit targets to these type ids (empty = any). */
  objectTypes?: Id[];
  /** Read-only relations computed by the app (created, modified, type...). */
  readonly?: boolean;
  system?: boolean;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}

export type RelationValue = string | number | boolean | string[] | null;

export type BlockType =
  | 'text'
  | 'h1'
  | 'h2'
  | 'h3'
  | 'bullet'
  | 'numbered'
  | 'todo'
  | 'toggle'
  | 'quote'
  | 'callout'
  | 'code'
  | 'divider'
  | 'link'
  | 'set'
  | 'table'
  | 'columns'
  | 'file'
  | 'latex'
  | 'embed'
  | 'bookmark'
  | 'toc'
  | 'relation'
  | 'progress'
  | 'recent'
  | 'favorites'
  | 'activity'
  /** 繼續編輯...: the 稍後回來 items (on the home page, where it can be moved like any block). */
  | 'editTodos'
  /** 已分享項目: what was shared from other apps (on the home page). */
  | 'shared'
  /** 任務: 每日任務, and 待辦事項 by category (on the home page). */
  | 'tasks';

export type BlockAlign = 'left' | 'center' | 'right';

export interface Block {
  id: Id;
  type: BlockType;
  /** Sanitized inline HTML (b, i, u, s, code, a, span[data-mention]). */
  text: string;
  checked?: boolean;
  /** Indentation level for list-like blocks (0..4). */
  indent?: number;
  /** Collapsed state for toggle blocks. */
  collapsed?: boolean;
  /** For callouts. */
  icon?: string;
  /** For `link` / `set` blocks: the target object id. */
  targetId?: Id;
  /** For code blocks. */
  lang?: string;
  /** Text colour and background, as palette names (see OptionColor). */
  color?: OptionColor;
  bg?: OptionColor;
  align?: BlockAlign;

  /** `table`: cells as sanitized inline HTML, row by row. */
  rows?: string[][];
  /** `table`: the first row is a header. */
  headerRow?: boolean;
  /** `columns`: each column is its own list of blocks. */
  columns?: Block[][];
  /** `columns`: relative widths, one per column (defaults to equal). */
  widths?: number[];
  /** `file`: the stored file (see EyesFile). `text` holds the caption. */
  fileId?: Id;
  /** `file` / `embed` / `bookmark`: an external address. */
  url?: string;
  /** `file` images: width in % of the page (10..100). */
  width?: number;
  /** `embed`: which service or renderer (youtube, mermaid…); `text` holds code for code-based embeds. */
  processor?: string;
  /** `bookmark`: description (`text` holds the title). */
  desc?: string;
  /** `relation`: the relation whose value this block shows (a relation key). */
  relationKey?: string;
  /** `set`: this inline set's own views. Without them it shows the source's views. */
  views?: View[];
  activeViewId?: Id;
  /** Blocks copied from a template: the template block they came from (template sync). */
  tpl?: Id;
  /** `progress`: the value and its range (min defaults to 0, max to 100). */
  value?: number;
  min?: number;
  max?: number;
  /** `link` / `set`: shown as a square tile (tiles in a row sit side by side) instead of a line or the embedded view. */
  tile?: boolean;
  /** `recent` / `favorites`: how many objects to show. */
  limit?: number;
  /** 稍後回來: this block is marked to be edited (listed on the home page). */
  editTodo?: EditTodo;
}

export interface EditTodo {
  name: string;
  note: string;
  at: number;
  /** A notification at this time (ms), if set. */
  remindAt?: number;
  /** 稍後回來: kept at the top of 繼續編輯 (at most three). */
  pinned?: boolean;
}

/** 版本記錄: a page as it was at a moment (kept on this device only). */
export interface PageVersion {
  id: Id;
  objectId: Id;
  spaceId: Id;
  at: number;
  /** Why it was kept: before an edit here, before changes from another device, before a restore. */
  reason: 'edit' | 'sync' | 'restore' | 'template' | 'repair';
  name: string;
  icon: string;
  blocks: Block[];
  relations: Record<string, RelationValue>;
  /** A map as it was. */
  map?: Pick<EyesObject, 'mapSize' | 'mapRows' | 'mapPoints' | 'mapNotes'>;
  /** The content's signature, so the same state is not kept twice in a row. */
  sig: string;
}

/** A file stored in the local database (images, attachments…). */
export interface EyesFile {
  id: Id;
  spaceId: Id;
  name: string;
  mime: string;
  size: number;
  /** The bytes. Kept as an ArrayBuffer, which every IndexedDB stores reliably. */
  data: ArrayBuffer;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}

export type ViewType = 'grid' | 'list' | 'gallery' | 'kanban';

export type FilterOp =
  | 'eq'
  | 'neq'
  | 'contains'
  | 'notContains'
  | 'empty'
  | 'notEmpty'
  | 'gt'
  | 'lt'
  | 'gte'
  | 'lte'
  | 'checked'
  | 'unchecked';

/** A date relative to today, for date filters ("today", "last week"…). */
export type RelDate =
  | 'today'
  | 'yesterday'
  | 'tomorrow'
  | 'thisWeek'
  | 'lastWeek'
  | 'nextWeek'
  | 'thisMonth'
  | 'lastMonth'
  | 'nextMonth'
  | 'thisYear'
  | 'daysAgo'
  | 'daysAhead';

export interface Filter {
  id: Id;
  key: string;
  op: FilterOp;
  /** The value; for `date` with daysAgo / daysAhead, the number of days. */
  value?: RelationValue;
  /** Date filters: compare with a date relative to today instead of a fixed one. */
  date?: RelDate;
}

export interface Sort {
  key: string;
  dir: 'asc' | 'desc';
}

export interface View {
  id: Id;
  name: string;
  type: ViewType;
  filters: Filter[];
  sorts: Sort[];
  /** Relation keys displayed as columns / card fields. */
  columns: string[];
  /** Kanban: relation key to group by (select / tag / checkbox). */
  groupBy?: string;
  /** Gallery: show cover images. */
  showCover?: boolean;
  /** Tag / select columns shown as their options' icons only (no text). */
  iconOnly?: string[];
  /** Show this many objects, then a "show all" button. 0 = all. Unset = the default (10 in a page, all on the set's own page). */
  limit?: number;
  /** New objects made in this view: their type (else the set's single source type, or page) and template. */
  newTypeId?: Id;
  newTemplateId?: Id;
}

/** 地圖: something on a cell of a map. */
export interface MapPoint {
  /** (`fall`: on one cell of a 塌陷地帶, for all of it.) */
  kind: 'npc' | 'item' | 'object' | 'note' | 'exit' | 'fall';
  x: number;
  y: number;
  /** The other cells it takes up, from its own. */
  cells?: [dx: number, dy: number][];
  name: string;
  text: string;
  /** The page it opens. */
  targetId?: Id;
  /** `exit`, `fall`: the map it leads to, and where in it: at the exit that leads back, or (one way) on a cell. */
  to?: { map: Id; point?: Id; x?: number; y?: number };
  /** `exit`: what it takes to go through, in words. */
  cond?: string;
}

/** 地圖: 待修改, something to change at a cell. */
export interface MapNote {
  x: number;
  y: number;
  text: string;
  at: number;
}

export interface EyesObject {
  id: Id;
  spaceId: Id;
  typeId: Id;
  name: string;
  /** 自動連結 words not linked on this page (在此頁取消連結). */
  smartOff?: string[];
  /** 變色文字 (sets and collections): words shown in a colour, in it and in the pages it holds. */
  wordColors?: Record<string, OptionColor>;
  /** 稍後回來 on some words: what is to be done, by the id their span carries (data-later). One whose words are gone is not listed. */
  later?: Record<string, EditTodo>;
  icon: string;
  cover: string;
  description: string;
  blocks: Block[];
  relations: Record<string, RelationValue>;
  /** Relation keys added to this object only (beyond its type's). */
  extraRelationKeys: string[];
  /** Relations shown under the title. */
  featuredKeys: string[];
  /** Set layout: source type ids. Empty = all objects. */
  setOf?: Id[];
  /** Collection layout: manually curated object ids. */
  items?: Id[];
  views?: View[];
  activeViewId?: Id;
  /** Map layout: its cells, row by row (by row number; see lib/map), what is on them, and what is to be changed. */
  mapSize?: { w: number; h: number };
  mapRows?: Record<string, string>;
  mapPoints?: Record<Id, MapPoint>;
  mapNotes?: Record<Id, MapNote>;
  isFavorite: boolean;
  isArchived: boolean;
  isTemplate?: boolean;
  /** The template this object was made from, if any (smart fill, template sync). */
  templateId?: Id;
  /** Templates: changes are copied to the objects made from it (on unless false). */
  syncTemplate?: boolean;
  /** The space's home page (not listed anywhere else). */
  isHome?: boolean;
  /** Computed list of object ids this object links to (blocks + relations). */
  links: Id[];
  createdAt: number;
  updatedAt: number;
  lastOpenedAt: number;
  /** Tombstone for sync: permanently deleted objects keep a stub. */
  deletedAt?: number;
  /** Device id that last wrote this record (for merge diagnostics). */
  device?: string;
  /** Per-field change times, for merging edits made on several devices (see lib/merge.ts). */
  clock?: Record<string, number>;
}

/** Sidebar widget configuration (per space). */
export type WidgetKind = 'favorites' | 'recent' | 'sets' | 'collections' | 'object' | 'type' | 'editTodos';
export interface Widget {
  id: Id;
  spaceId: Id;
  kind: WidgetKind;
  /** For object/type widgets. */
  targetId?: Id;
  /** link: only the title, which opens the object. */
  layout: 'list' | 'compact' | 'tree' | 'link';
  limit: number;
  order: number;
  collapsed?: boolean;
  updatedAt: number;
  deletedAt?: number;
}

export interface Meta {
  key: string;
  value: unknown;
}

export const OPTION_COLORS: OptionColor[] = [
  'grey',
  'yellow',
  'orange',
  'red',
  'pink',
  'purple',
  'blue',
  'ice',
  'teal',
  'lime',
];

/** Relation keys every object has, computed from object fields. */
export const SYSTEM_RELATION_KEYS = [
  'name',
  'type',
  'description',
  'createdAt',
  'updatedAt',
  'lastOpenedAt',
  'links',
  'backlinks',
] as const;
