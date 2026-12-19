// Core data model. Everything in EYES is an "object": pages, notes, tasks,
// sets and collections are objects that differ by their type and layout.
// Types and relations (properties) are user-editable and scoped to a space.

export type Id = string;

export interface Space {
  id: Id;
  name: string;
  icon: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
}

/** How an object page is laid out. */
export type Layout = 'basic' | 'note' | 'todo' | 'profile' | 'set' | 'collection';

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
  | 'object';

export interface SelectOption {
  id: Id;
  label: string;
  color: OptionColor;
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
  | 'set';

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
  | 'checked'
  | 'unchecked';

export interface Filter {
  id: Id;
  key: string;
  op: FilterOp;
  value?: RelationValue;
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
}

export interface EyesObject {
  id: Id;
  spaceId: Id;
  typeId: Id;
  name: string;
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
  isFavorite: boolean;
  isArchived: boolean;
  isTemplate?: boolean;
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
export type WidgetKind = 'favorites' | 'recent' | 'sets' | 'collections' | 'object' | 'type';
export interface Widget {
  id: Id;
  spaceId: Id;
  kind: WidgetKind;
  /** For object/type widgets. */
  targetId?: Id;
  layout: 'list' | 'compact' | 'tree';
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
