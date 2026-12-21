// Import a space exported from Anytype ("Any-Block" export, JSON format).
//
// The export is a folder (usually zipped) of JSON snapshots, one per object:
// pages, types, relations, relation options, file objects, templates… plus the
// files themselves under files/. Each snapshot has a smartblock type, the
// object's details (its relations) and its blocks as a flat list linked by
// childrenIds.
//
// convertAnytype() turns that into EYES records without touching the database,
// so it can be previewed and tested; db/anytypeImport.ts writes the result.
//
// Ids are derived from the Anytype ids, so importing the same export again (or
// a newer one) updates the same objects instead of making copies.

import type {
  Block,
  BlockAlign,
  BlockType,
  EyesFile,
  EyesObject,
  Filter,
  FilterOp,
  Layout,
  ObjectType,
  OptionColor,
  Relation,
  RelationFormat,
  RelationValue,
  RelDate,
  SelectOption,
  Sort,
  Space,
  View,
  ViewType,
  Widget,
} from '../db/schema';
import { OPTION_COLORS, SYSTEM_RELATION_KEYS } from '../db/schema';
import { buildRelations, buildTypes, relId, typeId } from '../db/seed';
import { CODE_EMBEDS, embedFrame } from './embeds';
import { mimeFromName } from './files';
import { escapeHtml, sanitizeInline } from './sanitize';
import { markTemplateBlocks, templateByBlocks } from './blocks';

// ---------------------------------------------------------------- input

export interface ZipEntry {
  path: string;
  data: Uint8Array;
}

/** Any JSON value from the export. The format varies between Anytype versions, so everything is read defensively. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;

export interface ImportReport {
  spaceName: string;
  objects: number;
  sets: number;
  collections: number;
  inlineViews: number;
  types: number;
  relations: number;
  files: number;
  filesBytes: number;
  /** Files referenced by blocks or icons but not found in the export. */
  missingFiles: number;
  /** Things that could not be brought over exactly, with how often they occurred. */
  notes: { text: string; count: number }[];
}

export interface Converted {
  space: Space;
  types: ObjectType[];
  relations: Relation[];
  objects: EyesObject[];
  widgets: Widget[];
  files: EyesFile[];
  report: ImportReport;
}

export interface ConvertOptions {
  /** Import into this space id instead of the one derived from the export. */
  spaceId?: string;
  /** Used when the export does not name its space. */
  fallbackName?: string;
  /** Called as pages are converted. */
  onProgress?: (done: number, total: number) => void;
}

// ---------------------------------------------------------------- enums
// Anytype writes enums as names in JSON exports; older or other writers used
// numbers. Both are accepted.

const SB_TYPES: Record<number, string> = {
  16: 'Page',
  17: 'ProfilePage',
  32: 'Home',
  48: 'Archive',
  112: 'Widget',
  256: 'File',
  288: 'Template',
  289: 'BundledTemplate',
  512: 'BundledRelation',
  513: 'SubObject',
  514: 'BundledObjectType',
  515: 'AnytypeProfile',
  516: 'Date',
  518: 'Workspace',
  519: 'MissingObject',
  521: 'STRelation',
  528: 'STType',
  529: 'STRelationOption',
  530: 'SpaceView',
  532: 'Identity',
  533: 'FileObject',
  534: 'Participant',
};

const TEXT_STYLES = [
  'Paragraph',
  'Header1',
  'Header2',
  'Header3',
  'Header4',
  'Quote',
  'Code',
  'Title',
  'Checkbox',
  'Marked',
  'Numbered',
  'Toggle',
  'Description',
  'Callout',
  'ToggleHeader1',
  'ToggleHeader2',
  'ToggleHeader3',
];
const FILE_TYPES = ['None', 'File', 'Image', 'Video', 'Audio', 'PDF'];
const LAYOUT_STYLES = ['Row', 'Column', 'Div', 'Header', 'TableRows', 'TableColumns'];
const VIEW_TYPES = ['Table', 'List', 'Gallery', 'Kanban', 'Calendar', 'Graph'];
const CONDITIONS = [
  'None',
  'Equal',
  'NotEqual',
  'Greater',
  'Less',
  'GreaterOrEqual',
  'LessOrEqual',
  'Like',
  'NotLike',
  'In',
  'NotIn',
  'Empty',
  'NotEmpty',
  'AllIn',
  'NotAllIn',
  'ExactIn',
  'NotExactIn',
  'Exists',
];

const QUICK_OPTIONS = [
  'ExactDate',
  'Yesterday',
  'Today',
  'Tomorrow',
  'LastWeek',
  'CurrentWeek',
  'NextWeek',
  'LastMonth',
  'CurrentMonth',
  'NextMonth',
  'NumberOfDaysAgo',
  'NumberOfDaysNow',
  'LastYear',
  'CurrentYear',
  'NextYear',
];
const QUICK_TO_REL: Record<string, RelDate | undefined> = {
  Yesterday: 'yesterday',
  Today: 'today',
  Tomorrow: 'tomorrow',
  LastWeek: 'lastWeek',
  CurrentWeek: 'thisWeek',
  NextWeek: 'nextWeek',
  LastMonth: 'lastMonth',
  CurrentMonth: 'thisMonth',
  NextMonth: 'nextMonth',
  NumberOfDaysAgo: 'daysAgo',
  NumberOfDaysNow: 'daysAhead',
  CurrentYear: 'thisYear',
};
const PROCESSORS = [
  'Latex',
  'Mermaid',
  'Chart',
  'Youtube',
  'Vimeo',
  'Soundcloud',
  'GoogleMaps',
  'Miro',
  'Figma',
  'Twitter',
  'OpenStreetMap',
  'Reddit',
  'Facebook',
  'Instagram',
  'Telegram',
  'GithubGist',
  'Codepen',
  'Bilibili',
  'Excalidraw',
  'Kroki',
  'Graphviz',
  'Sketchfab',
  'Image',
  'Drawio',
  'Spotify',
];
const ALIGNS = ['AlignLeft', 'AlignCenter', 'AlignRight', 'AlignJustify'];
const REL_FORMATS = ['longtext', 'shorttext', 'number', 'status', 'date', 'file', 'checkbox', 'url', 'email', 'phone', 'emoji', 'tag'];

/** An enum value as its name. */
function enumName(v: unknown, names: string[] | Record<number, string>, fallback = ''): string {
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return (names as Record<number, string>)[v] ?? fallback;
  return fallback;
}

function relFormatName(v: unknown): string {
  if (typeof v === 'string') return v.toLowerCase();
  if (typeof v === 'number') return v === 100 ? 'object' : v === 101 ? 'relations' : (REL_FORMATS[v] ?? 'shorttext');
  return 'shorttext';
}

// Object layouts (ObjectType.Layout)
const LAYOUT_BY_NUMBER: Record<number, string> = {
  0: 'basic',
  1: 'profile',
  2: 'todo',
  3: 'set',
  4: 'objectType',
  5: 'relation',
  6: 'file',
  7: 'dashboard',
  8: 'image',
  9: 'note',
  10: 'space',
  11: 'bookmark',
  12: 'relationOptionsList',
  13: 'relationOption',
  14: 'collection',
  15: 'audio',
  16: 'video',
  17: 'date',
  18: 'spaceView',
  19: 'participant',
  20: 'pdf',
  21: 'chat',
  22: 'chatDerived',
  23: 'tag',
};
const layoutName = (v: unknown) => (typeof v === 'number' ? (LAYOUT_BY_NUMBER[v] ?? 'basic') : typeof v === 'string' ? v : 'basic');

// ---------------------------------------------------------------- mapping tables

/** Anytype system relations that become EYES object fields or built-in relations. */
const KEY_MAP: Record<string, string> = {
  name: 'name',
  description: 'description',
  type: 'type',
  createdDate: 'createdAt',
  lastModifiedDate: 'updatedAt',
  lastOpenedDate: 'lastOpenedAt',
  links: 'links',
  backlinks: 'backlinks',
  done: 'done',
  tag: 'tag',
  status: 'status',
  dueDate: 'dueDate',
  url: 'url',
  source: 'url',
  email: 'email',
  phone: 'phone',
  assignee: 'assignee',
};

/** Anytype bookkeeping relations that are not brought over. */
const SKIP_KEYS = new Set([
  'id',
  'spaceId',
  'layout',
  'resolvedLayout',
  'iconEmoji',
  'iconImage',
  'iconOption',
  'iconName',
  'coverId',
  'coverType',
  'coverX',
  'coverY',
  'coverScale',
  'featuredRelations',
  'isFavorite',
  'isArchived',
  'isHidden',
  'isHiddenDiscovery',
  'isDeleted',
  'isReadonly',
  'isUninstalled',
  'creator',
  'lastModifiedBy',
  'snippet',
  'restrictions',
  'internalFlags',
  'sourceObject',
  'workspaceId',
  'origin',
  'importType',
  'mentions',
  'setOf',
  'layoutAlign',
  'layoutWidth',
  'lastUsedDate',
  'revision',
  'uniqueKey',
  'recommendedRelations',
  'recommendedFeaturedRelations',
  'recommendedHiddenRelations',
  'recommendedFileRelations',
  'recommendedLayout',
  'relationKey',
  'relationFormat',
  'relationFormatObjectTypes',
  'relationMaxCount',
  'relationReadonlyValue',
  'relationDefaultValue',
  'relationOptionColor',
  'fileExt',
  'fileMimeType',
  'sizeInBytes',
  'fileId',
  'fileIndexingStatus',
  'fileSyncStatus',
  'fileBackupStatus',
  'fileVariantIds',
  'fileVariantPaths',
  'fileVariantKeys',
  'fileVariantWidths',
  'fileVariantChecksums',
  'fileVariantMills',
  'fileVariantOptions',
  'fileSourceChecksum',
  'widthInPixels',
  'heightInPixels',
  'targetObjectType',
  'templateIsBundled',
  'sourceFilePath',
  'oldAnytypeID',
  'spaceDashboardId',
  'spaceAccessType',
  'spaceAccountStatus',
  'spaceLocalStatus',
  'spaceRemoteStatus',
  'spaceShareableStatus',
  'spaceUxType',
  'addedDate',
  'syncDate',
  'syncStatus',
  'syncError',
  'picture',
  'profileOwnerIdentity',
  'identity',
  'globalName',
  'identityProfileLink',
  'participantPermissions',
  'participantStatus',
  'smartblockTypes',
  'defaultTemplateId',
  'defaultTypeId',
  'defaultViewType',
  'isHighlighted',
  'timestamp',
  'pluralName',
  'apiObjectKey',
  'autoWidgetTargets',
  'autoWidgetDisabled',
  'orderId',
  'spaceOrder',
  'headerRelationsLayout',
  'lastMessageDate',
  'hasChat',
  'chatId',
  'mentionsCount',
  'unreadCount',
  'analyticsContext',
  'analyticsOriginalId',
  'createdInContext',
  'createdInContextRef',
  'sharedSpacesLimit',
  'readersLimit',
  'writersLimit',
  'guestKey',
  'iconMigrated',
  'lastChangeId',
  'toBeDeletedDate',
  'tagFilter',
]);

const TYPE_MAP: Record<string, string> = {
  'ot-page': 'page',
  'ot-note': 'note',
  'ot-task': 'task',
  'ot-human': 'person',
  'ot-profile': 'person',
  'ot-contact': 'person',
  'ot-bookmark': 'bookmark',
  'ot-set': 'set',
  'ot-collection': 'collection',
};

/** Anytype types for records that are not pages: they are not imported as types. */
const SKIP_TYPES = new Set([
  'ot-objectType',
  'ot-relation',
  'ot-relationOption',
  'ot-file',
  'ot-image',
  'ot-audio',
  'ot-video',
  'ot-pdf',
  'ot-date',
  'ot-space',
  'ot-spaceView',
  'ot-participant',
  'ot-template',
  'ot-dashboard',
  'ot-chat',
  'ot-chatDerived',
  'ot-tag',
]);

const LAYOUTS: Record<string, Layout> = { basic: 'basic', profile: 'profile', todo: 'todo', set: 'set', note: 'note', collection: 'collection' };

const COLORS = new Set<string>(OPTION_COLORS);
const color = (v: unknown): OptionColor | undefined => (typeof v === 'string' && COLORS.has(v) ? (v as OptionColor) : undefined);

/** Anytype colour and gradient covers, mapped to the nearest EYES cover. */
const COVER_MAP: Record<string, string> = {
  yellow: 'gradient:sand',
  orange: 'gradient:sand',
  red: 'color:rose',
  pink: 'color:rose',
  purple: 'gradient:dusk',
  blue: 'color:sky',
  ice: 'color:sky',
  teal: 'gradient:sea',
  green: 'gradient:moss',
  lime: 'gradient:moss',
  grey: 'color:ink',
  black: 'color:ink',
  pinkOrange: 'gradient:dawn',
  bluePink: 'gradient:dusk',
  greenOrange: 'gradient:moss',
  sky: 'gradient:sea',
};

// ---------------------------------------------------------------- helpers

const secToMs = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN;
  if (!Number.isFinite(n) || n <= 0) return undefined;
  return n < 1e11 ? Math.round(n * 1000) : Math.round(n);
};
const arr = (v: unknown): J[] => (Array.isArray(v) ? v : v === undefined || v === null || v === '' ? [] : [v]);
const str = (v: unknown): string => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));
const objId = (id: string) => `any_${id}`;
const optId = (id: string) => `opt_any_${id}`;

/** A key safe to use as an EYES relation key. */
function safeKey(key: string): string {
  const k = key.replace(/[^A-Za-z0-9_-]/g, '_');
  return k || 'field';
}

const decoder = new TextDecoder();

function basename(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

// ---------------------------------------------------------------- notes

class Notes {
  private counts = new Map<string, number>();
  add(text: string, n = 1) {
    this.counts.set(text, (this.counts.get(text) ?? 0) + n);
  }
  list() {
    return [...this.counts].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count);
  }
}

// ---------------------------------------------------------------- snapshots

interface Snapshot {
  path: string;
  sbType: string;
  id: string;
  details: J;
  blocks: J[];
  data: J;
}

function readSnapshot(entry: ZipEntry): Snapshot | null {
  let doc: J;
  try {
    doc = JSON.parse(decoder.decode(entry.data));
  } catch {
    return null;
  }
  if (!doc || typeof doc !== 'object') return null;
  const snap = doc.snapshot ?? doc;
  const data = snap.data ?? snap;
  const details = data.details ?? {};
  const sbType = enumName(doc.sbType ?? snap.sbType ?? data.sbType, SB_TYPES, 'Page');
  const blocks: J[] = Array.isArray(data.blocks) ? data.blocks : [];
  const id = str(details.id) || str(blocks[0]?.id);
  if (!id || (!data.details && !data.blocks)) return null;
  return { path: entry.path, sbType, id, details, blocks, data };
}

/** The kind of content a block holds. */
function contentOf(b: J): [string, J] {
  for (const k of [
    'text',
    'file',
    'layout',
    'div',
    'bookmark',
    'link',
    'dataview',
    'relation',
    'featuredRelations',
    'latex',
    'table',
    'tableColumn',
    'tableRow',
    'tableOfContents',
    'smartblock',
    'widget',
    'chat',
    'icon',
    'embed',
  ]) {
    if (b[k] !== undefined) return [k, b[k] ?? {}];
  }
  return ['unknown', {}];
}

// ---------------------------------------------------------------- inline text

interface CharFmt {
  b?: boolean;
  i?: boolean;
  u?: boolean;
  s?: boolean;
  code?: boolean;
  href?: string;
  color?: string;
  bg?: string;
  mention?: string;
}

/** Text with Anytype marks as EYES inline HTML. Ranges count UTF-16 code units, like JS strings. */
export function marksToHtml(text: string, marks: J[], mapObject: (id: string) => string | null): string {
  if (!text) return '';
  const fmt: CharFmt[] = Array.from({ length: text.length }, () => ({}));
  for (const m of marks) {
    const from = Math.max(0, Number(m?.range?.from ?? 0));
    const to = Math.min(text.length, Number(m?.range?.to ?? 0));
    if (!(to > from)) continue;
    const type = typeof m.type === 'number' ? ['Strikethrough', 'Keyboard', 'Italic', 'Bold', 'Underscored', 'Link', 'TextColor', 'BackgroundColor', 'Mention', 'Emoji', 'Object'][m.type] : m.type;
    const param = str(m.param);
    for (let i = from; i < to; i++) {
      const f = fmt[i];
      switch (type) {
        case 'Bold':
          f.b = true;
          break;
        case 'Italic':
          f.i = true;
          break;
        case 'Underscored':
          f.u = true;
          break;
        case 'Strikethrough':
          f.s = true;
          break;
        case 'Keyboard':
          f.code = true;
          break;
        case 'Link':
          if (/^(https?:|mailto:|tel:)/i.test(param)) f.href = param;
          else if (/^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(param)) f.href = `https://${param}`;
          break;
        case 'TextColor':
          if (color(param)) f.color = param;
          break;
        case 'BackgroundColor':
          if (color(param)) f.bg = param;
          break;
        case 'Mention':
        case 'Object': {
          const target = mapObject(param);
          if (target) f.mention = target;
          break;
        }
      }
    }
  }
  const key = (f: CharFmt) => JSON.stringify(f);
  let out = '';
  let i = 0;
  while (i < text.length) {
    let j = i + 1;
    const k = key(fmt[i]);
    while (j < text.length && key(fmt[j]) === k) j++;
    const f = fmt[i];
    const raw = text.slice(i, j);
    if (f.mention) {
      out += `<span data-mention="${escapeHtml(f.mention)}" contenteditable="false">${escapeHtml(raw)}</span>`;
    } else {
      let h = escapeHtml(raw).replace(/\n/g, '<br>');
      if (f.code) h = `<code>${h}</code>`;
      if (f.s) h = `<s>${h}</s>`;
      if (f.u) h = `<u>${h}</u>`;
      if (f.i) h = `<i>${h}</i>`;
      if (f.b) h = `<b>${h}</b>`;
      if (f.bg) h = `<span data-bg="${f.bg}">${h}</span>`;
      if (f.color) h = `<span data-color="${f.color}">${h}</span>`;
      if (f.href) h = `<a href="${escapeHtml(f.href)}">${h}</a>`;
      out += h;
    }
    i = j;
  }
  // Built from escaped text and known tags only. In a worker (no DOMParser)
  // it is sanitized again on the page (sanitizeConverted).
  return typeof DOMParser === 'undefined' ? out : sanitizeInline(out);
}

// ---------------------------------------------------------------- converter

export function convertAnytype(entries: ZipEntry[], opts: ConvertOptions = {}): Converted {
  const notes = new Notes();
  const snapshots: Snapshot[] = [];
  const binaries: ZipEntry[] = [];
  for (const e of entries) {
    const p = e.path.replace(/\\/g, '/');
    if (p.endsWith('/') || /(^|\/)(__MACOSX|\.DS_Store)/.test(p)) continue;
    if (/\.json$/i.test(p) && !/(^|\/)files\//.test(p)) {
      const s = readSnapshot({ ...e, path: p });
      if (s) snapshots.push(s);
      else if (!/manifest|profile/i.test(basename(p))) notes.add('無法讀取的 JSON 檔（已略過）');
    } else if (/\.pb$/i.test(p)) {
      notes.add('Protobuf 格式的檔案無法讀取：請在 Anytype 匯出時選擇 JSON 格式');
    } else {
      binaries.push({ ...e, path: p });
    }
  }
  if (snapshots.length === 0) {
    throw new Error('找不到 Anytype 匯出的 JSON 物件。請在 Anytype 選擇「Any-Block」匯出，格式選 JSON。');
  }

  const bySb = (...types: string[]) => snapshots.filter((s) => types.includes(s.sbType));
  const anySpaceId = snapshots.map((s) => str(s.details.spaceId)).find(Boolean) ?? '';
  const workspace = bySb('Workspace', 'SpaceView')[0];
  const spaceName = str(workspace?.details.name) || opts.fallbackName || 'Anytype 匯入';
  const spaceId = opts.spaceId ?? `sp_any_${safeKey(anySpaceId || spaceName)}`;

  const newest = Math.max(0, ...snapshots.map((s) => secToMs(s.details.lastModifiedDate) ?? 0));
  const base = newest || Date.UTC(2020, 0, 1);

  // ---- files: index the binaries so file objects can find their bytes.
  const byName = new Map<string, ZipEntry[]>();
  for (const b of binaries) {
    const n = basename(b.path).toLowerCase();
    for (const k of [n, n.replace(/\.[^.]+$/, '')]) {
      if (!byName.has(k)) byName.set(k, []);
      byName.get(k)!.push(b);
    }
  }
  const fileObjects = new Map<string, J>();
  for (const s of snapshots) {
    if (s.sbType === 'FileObject' || s.sbType === 'File' || ['file', 'image', 'audio', 'video', 'pdf'].includes(layoutName(s.details.layout)) && s.sbType !== 'Page') {
      fileObjects.set(s.id, s.details);
    }
  }
  const files = new Map<string, EyesFile>();
  let missingFiles = 0;
  const findBytes = (anyFileId: string, name: string, ext: string, extra: string[] = []): ZipEntry | undefined => {
    const byId = binaries.find((b) => b.path.includes(anyFileId));
    if (byId) return byId;
    const candidates = [ext && name && !name.toLowerCase().endsWith(`.${ext.toLowerCase()}`) ? `${name}.${ext}` : name, ...extra]
      .filter(Boolean)
      .map((x) => basename(x).toLowerCase());
    for (const c of candidates) {
      const hit = byName.get(c);
      if (hit?.length) return hit.length === 1 ? hit[0] : (hit.find((h) => !files.has(h.path)) ?? hit[0]);
    }
    return undefined;
  };
  /** The EYES file id for an Anytype file object (or file hash), storing its bytes once. */
  const fileFor = (anyFileId: string, hint: { name?: string; mime?: string; hash?: string } = {}): string | null => {
    if (!anyFileId && !hint.hash) return null;
    const key = anyFileId || hint.hash!;
    const id = `file_any_${safeKey(key)}`;
    if (files.has(id)) return id;
    const d = fileObjects.get(anyFileId) ?? {};
    const ext = str(d.fileExt);
    let name = str(d.name) || hint.name || '';
    if (ext && name && !name.toLowerCase().endsWith(`.${ext.toLowerCase()}`)) name = `${name}.${ext}`;
    const entry = findBytes(anyFileId, str(d.name) || hint.name || '', ext, [str(d.source), str(d.sourceFilePath), hint.hash ?? '']);
    if (!entry) {
      missingFiles++;
      return id; // the block still points at it; shows "file not found"
    }
    name = name || basename(entry.path);
    const mime = str(d.fileMimeType) || hint.mime || mimeFromName(name);
    const data = entry.data.buffer.slice(entry.data.byteOffset, entry.data.byteOffset + entry.data.byteLength) as ArrayBuffer;
    const t = secToMs(d.createdDate) ?? base;
    files.set(id, { id, spaceId, name, mime, size: data.byteLength, data, createdAt: t, updatedAt: secToMs(d.lastModifiedDate) ?? t });
    return id;
  };

  // ---- relations
  const relations = new Map<string, Relation>(buildRelations(spaceId, base).map((r) => [r.key, r]));
  // Built-in options get stable ids, so importing again does not orphan values.
  for (const r of relations.values()) r.options = r.options.map((o, i) => ({ ...o, id: `opt_${spaceId}_${r.key}_${i}` }));
  const relSnapById = new Map<string, Snapshot>();
  const anyRelByKey = new Map<string, Snapshot>();
  for (const s of bySb('STRelation', 'BundledRelation', 'SubObject')) {
    const key = str(s.details.relationKey);
    if (!key) continue;
    relSnapById.set(s.id, s);
    anyRelByKey.set(key, s);
  }
  /** EYES relation key for an Anytype relation key (null: not imported). */
  const keyMap = new Map<string, string | null>();
  const eyesKey = (anyKey: string): string | null => {
    if (keyMap.has(anyKey)) return keyMap.get(anyKey)!;
    let out: string | null;
    if (KEY_MAP[anyKey]) out = KEY_MAP[anyKey];
    else if (SKIP_KEYS.has(anyKey)) out = null;
    else {
      const s = anyRelByKey.get(anyKey);
      const fmt = relFormatName(s?.details.relationFormat);
      if (!s || s.details.isHidden || fmt === 'relations' || fmt === 'emoji') out = null;
      else {
        // Custom relations keep their key, unless it is one EYES uses itself.
        const k = safeKey(anyKey);
        out = relations.get(k)?.system || (SYSTEM_RELATION_KEYS as readonly string[]).includes(k) ? `any_${k}` : k;
      }
    }
    keyMap.set(anyKey, out);
    return out;
  };
  const relKeyOfId = (relationObjectId: string) => {
    const s = relSnapById.get(relationObjectId);
    return s ? str(s.details.relationKey) : relationObjectId;
  };

  // Types are needed to resolve object relation targets, so map them first.
  const types = new Map<string, ObjectType>(buildTypes(spaceId, base).map((t) => [t.id, t]));
  const typeByAny = new Map<string, string>();
  for (const [uk, k] of Object.entries(TYPE_MAP)) {
    typeByAny.set(uk, typeId(spaceId, k));
    typeByAny.set(`_ot${uk.slice(3)}`, typeId(spaceId, k));
  }
  const typeSnaps = bySb('STType', 'BundledObjectType');
  for (const s of typeSnaps) {
    const uk = str(s.details.uniqueKey) || (str(s.id).startsWith('_ot') ? `ot-${s.id.slice(3)}` : '');
    if (SKIP_TYPES.has(uk) || s.details.isArchived || s.details.isDeleted) continue;
    const mapped = TYPE_MAP[uk];
    if (mapped) {
      typeByAny.set(s.id, typeId(spaceId, mapped));
      continue;
    }
    const layout = LAYOUTS[layoutName(s.details.recommendedLayout ?? s.details.layout)] ?? 'basic';
    const id = typeId(spaceId, `any_${safeKey(s.id)}`);
    typeByAny.set(s.id, id);
    if (uk) typeByAny.set(uk, id);
    types.set(id, {
      id,
      spaceId,
      name: str(s.details.name) || '未命名類型',
      pluralName: str(s.details.pluralName) || str(s.details.name) || '未命名類型',
      icon: str(s.details.iconEmoji) || '🔷',
      layout,
      relationKeys: [],
      createdAt: secToMs(s.details.createdDate) ?? base,
      updatedAt: secToMs(s.details.lastModifiedDate) ?? base,
    });
  }
  const resolveType = (ref: unknown): string | undefined => {
    for (const r of arr(ref)) {
      const t = typeByAny.get(str(r));
      if (t) return t;
    }
    return undefined;
  };

  // Relations defined in the export (custom ones are created; built-in ones take Anytype's options).
  const usedKeys = new Set<string>();
  const optionsByKey = new Map<string, SelectOption[]>();
  for (const s of bySb('STRelationOption')) {
    const key = str(s.details.relationKey);
    const k = key ? eyesKey(key) : null;
    if (!k || s.details.isDeleted || s.details.isArchived) continue;
    if (!optionsByKey.has(k)) optionsByKey.set(k, []);
    optionsByKey.get(k)!.push({ id: optId(s.id), label: str(s.details.name) || '未命名', color: color(s.details.relationOptionColor) ?? 'grey' });
  }
  const ensureRelation = (anyKey: string): Relation | undefined => {
    const k = eyesKey(anyKey);
    if (!k) return undefined;
    const existing = relations.get(k);
    if (existing) return existing;
    const s = anyRelByKey.get(anyKey);
    if (!s) return undefined;
    const fmtName = relFormatName(s.details.relationFormat);
    const format: RelationFormat =
      (
        {
          longtext: 'text',
          shorttext: 'text',
          number: 'number',
          status: 'select',
          date: 'date',
          file: 'text',
          checkbox: 'checkbox',
          url: 'url',
          email: 'email',
          phone: 'phone',
          tag: 'tag',
          object: 'object',
        } as Record<string, RelationFormat>
      )[fmtName] ?? 'text';
    if (fmtName === 'file') notes.add('檔案類型的關聯改為文字（顯示檔名）');
    const rel: Relation = {
      id: relId(spaceId, k),
      spaceId,
      key: k,
      name: str(s.details.name) || anyKey,
      format,
      options: [],
      objectTypes: arr(s.details.relationFormatObjectTypes)
        .map((t) => resolveType(t))
        .filter((t): t is string => !!t),
      createdAt: secToMs(s.details.createdDate) ?? base,
      updatedAt: secToMs(s.details.lastModifiedDate) ?? base,
    };
    relations.set(k, rel);
    return rel;
  };
  const relOf = (eyesK: string) => relations.get(eyesK);

  // Type relation lists, now that relations can be resolved.
  for (const s of typeSnaps) {
    const id = typeByAny.get(s.id);
    const t = id ? types.get(id) : undefined;
    if (!t) continue;
    const keys = arr(s.details.recommendedRelations)
      .map((r) => relKeyOfId(str(r)))
      .map((k) => (ensureRelation(k) ? eyesKey(k) : null))
      .filter((k): k is string => !!k && !['name', 'description', 'type', 'createdAt', 'updatedAt', 'lastOpenedAt', 'links', 'backlinks'].includes(k));
    for (const k of keys) usedKeys.add(k);
    if (t.system) t.relationKeys = [...new Set([...t.relationKeys, ...keys])];
    else t.relationKeys = [...new Set(keys)];
  }

  // ---- values
  const isPageSnap = (s: Snapshot) =>
    ['Page', 'ProfilePage', 'Template', 'Home'].includes(s.sbType) || (s.sbType === 'SubObject' && !s.details.relationKey && !s.details.uniqueKey);
  const pageSnaps = snapshots.filter(isPageSnap);
  const objectIds = new Set<string>(pageSnaps.filter((s) => s.sbType !== 'Home').map((s) => s.id));
  const mapObject = (id: string): string | null => (id && objectIds.has(id) ? objId(id) : null);

  const convertValue = (rel: Relation, v: unknown): RelationValue => {
    if (v === null || v === undefined || v === '') return null;
    switch (rel.format) {
      case 'checkbox':
        return v === true || v === 'true' || v === 1;
      case 'number': {
        const n = Number(Array.isArray(v) ? v[0] : v);
        return Number.isFinite(n) ? n : null;
      }
      case 'date':
        return secToMs(Array.isArray(v) ? v[0] : v) ?? null;
      case 'select': {
        const first = arr(v)[0];
        return first ? optId(str(first)) : null;
      }
      case 'tag': {
        const ids = arr(v).map((x) => optId(str(x)));
        return ids.length ? ids : null;
      }
      case 'object': {
        const ids = arr(v)
          .map((x) => mapObject(str(x)))
          .filter((x): x is string => !!x);
        return ids.length ? ids : null;
      }
      default: {
        const parts = arr(v).map((x) => {
          const s = str(x);
          const f = fileObjects.get(s);
          if (f) return str(f.name) + (f.fileExt ? `.${f.fileExt}` : '');
          return s;
        });
        const text = parts.filter(Boolean).join(', ');
        return text || null;
      }
    }
  };
  // Option ids are only valid when the option exists; drop dangling ones later.

  // ---- views
  let inlineViews = 0;
  const convertFilterValue = (rel: Relation | undefined, k: string, v: unknown): RelationValue | undefined => {
    if (v === undefined || v === null) return undefined;
    if (k === 'type') {
      const t = resolveType(v);
      return t ?? undefined;
    }
    if (!rel) return typeof v === 'object' ? undefined : (v as RelationValue);
    if (rel.format === 'select' || rel.format === 'tag') {
      const first = arr(v)[0];
      return first ? optId(str(first)) : undefined;
    }
    if (rel.format === 'object') {
      const first = arr(v)
        .map((x) => mapObject(str(x)))
        .find(Boolean);
      return first ?? undefined;
    }
    const cv = convertValue(rel, v);
    return cv === null ? undefined : cv;
  };
  const flattenFilters = (list: J[], out: J[]) => {
    for (const f of list) {
      const nested = arr(f?.nestedFilters);
      if (nested.length) {
        const op = enumName(f.operator, ['No', 'Or', 'And'], 'And');
        if (op === 'Or') notes.add('「或」條件的篩選器改為「且」');
        flattenFilters(nested, out);
      } else if (f) out.push(f);
    }
  };
  const convertView = (v: J): View | null => {
    if (!v) return null;
    const vt = enumName(v.type, VIEW_TYPES, 'Table');
    const type: ViewType = ({ Table: 'grid', List: 'list', Gallery: 'gallery', Kanban: 'kanban' } as Record<string, ViewType>)[vt] ?? 'grid';
    if (vt === 'Calendar') notes.add('行事曆檢視改為表格檢視');
    if (vt === 'Graph') notes.add('關係圖檢視改為清單檢視');
    const mapKey = (anyKey: string) => {
      const k = eyesKey(anyKey);
      if (!k) return null;
      if (!relOf(k)) ensureRelation(anyKey);
      return relOf(k) ? k : null;
    };
    const filters: Filter[] = [];
    const raw: J[] = [];
    flattenFilters(arr(v.filters), raw);
    for (const f of raw) {
      const anyKey = str(f.RelationKey ?? f.relationKey);
      const k = mapKey(anyKey);
      if (!k) {
        if (anyKey) notes.add('篩選條件使用了無法匯入的關聯（已略過）');
        continue;
      }
      usedKeys.add(k);
      const rel = relOf(k);
      const cond = enumName(f.condition, CONDITIONS, 'Equal');
      const quick = enumName(f.quickOption, QUICK_OPTIONS, 'ExactDate');
      const relDate = QUICK_TO_REL[quick];
      let op: FilterOp | null = (
        {
          Equal: 'eq',
          NotEqual: 'neq',
          Greater: 'gt',
          GreaterOrEqual: relDate ? 'gte' : 'gt',
          Less: 'lt',
          LessOrEqual: relDate ? 'lte' : 'lt',
          Like: 'contains',
          NotLike: 'notContains',
          In: 'eq',
          AllIn: 'eq',
          ExactIn: 'eq',
          NotIn: 'neq',
          NotAllIn: 'neq',
          NotExactIn: 'neq',
          Empty: 'empty',
          NotEmpty: 'notEmpty',
          Exists: 'notEmpty',
        } as Record<string, FilterOp>
      )[cond] ?? null;
      if (!op) continue;
      const fid = `f_any_${safeKey(str(f.id) || `${k}_${filters.length}`)}`;
      if (quick !== 'ExactDate' && (rel?.format === 'date' || ['createdAt', 'updatedAt', 'lastOpenedAt'].includes(k))) {
        if (!relDate) {
          notes.add('不支援的相對日期篩選（已略過）');
          continue;
        }
        if (op === 'empty' || op === 'notEmpty') {
          filters.push({ id: fid, key: k, op });
          continue;
        }
        const days = Number(f.value);
        filters.push({ id: fid, key: k, op, date: relDate, ...(relDate === 'daysAgo' || relDate === 'daysAhead' ? { value: Number.isFinite(days) ? days : 1 } : {}) });
        continue;
      }
      if (rel?.format === 'checkbox' && (op === 'eq' || op === 'neq')) {
        const on = f.value === true || f.value === 'true';
        op = (op === 'eq') === on ? 'checked' : 'unchecked';
        filters.push({ id: fid, key: k, op });
        continue;
      }
      const many = arr(f.value);
      if (many.length > 1 && (rel?.format === 'select' || rel?.format === 'tag' || rel?.format === 'object')) {
        const values = many.map((x) => convertFilterValue(rel, k, x)).filter((x): x is string => typeof x === 'string');
        // EYES: "equals [a, b]" means "has all of a, b" for tags and objects, and "is one of a, b" for a select.
        if (cond === 'NotIn' || cond === 'NotExactIn' || (cond === 'NotAllIn' && rel.format === 'select')) {
          values.forEach((v, i) => filters.push({ id: `${fid}_${i}`, key: k, op: 'neq', value: v }));
          continue;
        }
        if ((cond === 'AllIn' || cond === 'ExactIn') && rel.format !== 'select') {
          filters.push({ id: fid, key: k, op: 'eq', value: values });
          continue;
        }
        if (cond === 'In' && rel.format === 'select') {
          filters.push({ id: fid, key: k, op: 'eq', value: values });
          continue;
        }
        notes.add('「包含其中之一」的多值篩選只保留第一個值');
      }
      const value = op === 'empty' || op === 'notEmpty' ? undefined : convertFilterValue(rel, k, f.value);
      if (value === undefined && op !== 'empty' && op !== 'notEmpty') continue;
      filters.push({ id: fid, key: k, op, ...(value !== undefined ? { value } : {}) });
    }
    const sorts: Sort[] = [];
    for (const s of arr(v.sorts)) {
      const k = mapKey(str(s.RelationKey ?? s.relationKey));
      const dir = enumName(s.type, ['Asc', 'Desc', 'Custom'], 'Asc');
      if (!k || dir === 'Custom') continue;
      usedKeys.add(k);
      sorts.push({ key: k, dir: dir === 'Desc' ? 'desc' : 'asc' });
    }
    const columns = arr(v.relations)
      .filter((r) => r && r.isVisible !== false)
      .map((r) => mapKey(str(r.key)))
      .filter((k): k is string => !!k && k !== 'name');
    for (const k of columns) usedKeys.add(k);
    const view: View = {
      id: `view_any_${safeKey(str(v.id) || Math.random().toString(36).slice(2))}`,
      name: str(v.name) || ({ grid: '表格', list: '清單', gallery: '圖庫', kanban: '看板' } as const)[type],
      type,
      filters,
      sorts,
      columns: [...new Set(columns)],
    };
    if (type === 'kanban') {
      const g = mapKey(str(v.groupRelationKey));
      if (g) {
        view.groupBy = g;
        usedKeys.add(g);
      } else notes.add('看板的分組關聯無法匯入');
    }
    if (type === 'gallery') view.showCover = !!str(v.coverRelationKey);
    const limit = Number(v.pageLimit);
    if (limit > 0) view.limit = Math.round(limit);
    const newType = resolveType(str(v.defaultObjectTypeId));
    if (newType && !['set', 'collection'].includes(types.get(newType)?.layout ?? '')) view.newTypeId = newType;
    const newTpl = mapObject(str(v.defaultTemplateId));
    if (newTpl) view.newTemplateId = newTpl;
    return view;
  };

  // ---- objects
  const objects: EyesObject[] = [];
  const homeFavorites = new Set<string>();
  const homeSnap = pageSnaps.find((s) => s.sbType === 'Home');
  if (homeSnap) {
    for (const b of homeSnap.blocks) {
      const t = str(b.link?.targetBlockId);
      if (t) homeFavorites.add(t);
    }
  }

  const iconFor = (d: J): string => {
    if (str(d.iconEmoji)) return str(d.iconEmoji);
    if (str(d.iconImage)) {
      const f = fileFor(str(d.iconImage));
      return f ? `file:${f}` : '';
    }
    return '';
  };
  const coverFor = (d: J): string => {
    const id = str(d.coverId);
    const ct = typeof d.coverType === 'number' ? d.coverType : Number(d.coverType ?? 0);
    if (!id || !ct) return '';
    if (ct === 1 || ct === 5) {
      const f = fileFor(id);
      return f ? `file:${f}` : '';
    }
    if (ct === 2 || ct === 3) return COVER_MAP[id] ?? 'gradient:moss';
    notes.add('Anytype 內建圖片封面改為漸層');
    return 'gradient:moss';
  };

  const extraObjects: EyesObject[] = [];

  let converted = 0;
  for (const s of pageSnaps) {
    opts.onProgress?.(converted++, pageSnaps.length);
    if (s.sbType === 'Home') continue;
    const d = s.details;
    if (d.isDeleted || d.isUninstalled) continue;
    const anyLayout = layoutName(d.layout ?? d.resolvedLayout);
    if (['objectType', 'relation', 'relationOption', 'relationOptionsList', 'file', 'image', 'audio', 'video', 'pdf', 'date', 'space', 'spaceView', 'participant', 'dashboard', 'chat', 'chatDerived'].includes(anyLayout)) continue;

    let tId = s.sbType === 'Template' ? resolveType(d.targetObjectType) : resolveType(d.type ?? s.data.objectTypes);
    if (!tId) {
      const byLayout: Record<string, string> = { profile: 'person', todo: 'task', set: 'set', note: 'note', collection: 'collection', bookmark: 'bookmark' };
      tId = typeId(spaceId, byLayout[anyLayout] ?? 'page');
      if (d.type || s.data.objectTypes) notes.add('物件的類型無法辨識，改用「頁面」等內建類型');
    }
    const type = types.get(tId)!;
    const created = secToMs(d.createdDate) ?? base;
    const updated = secToMs(d.lastModifiedDate) ?? created;
    const ctx: BlockCtx = {
      snap: s,
      byId: new Map(s.blocks.map((b) => [str(b.id), b])),
      notes,
      mapObject,
      fileFor,
      fileObjects,
      resolveType,
      convertView,
      extraObjects,
      spaceId,
      setTypeId: typeId(spaceId, 'set'),
      collectionTypeId: typeId(spaceId, 'collection'),
      base,
      eyesKey,
      snapshots,
      host: { name: str(d.name), created, updated },
      relationBlockKey: (anyKey: string) => {
        const rel = ensureRelation(anyKey);
        if (!rel || rel.readonly) return null;
        usedKeys.add(rel.key);
        return rel.key;
      },
    };

    // Title from the title block when the details have no name.
    let name = str(d.name);
    if (!name) name = str(ctx.byId.get('title')?.text?.text);

    const o: EyesObject = {
      id: objId(s.id),
      spaceId,
      typeId: tId,
      name: type.layout === 'note' ? '' : name,
      icon: iconFor(d),
      cover: coverFor(d),
      description: str(d.description),
      blocks: [],
      relations: {},
      extraRelationKeys: [],
      featuredKeys: ['type'],
      isFavorite: !!d.isFavorite || homeFavorites.has(s.id),
      isArchived: !!d.isArchived,
      links: [],
      createdAt: created,
      updatedAt: updated,
      lastOpenedAt: secToMs(d.lastOpenedDate) ?? updated,
    };
    if (s.sbType === 'Template') o.isTemplate = true;

    // Relation values.
    for (const [anyKey, raw] of Object.entries(d)) {
      if (KEY_MAP[anyKey] && ['name', 'description', 'type', 'createdAt', 'updatedAt', 'lastOpenedAt', 'links', 'backlinks'].includes(KEY_MAP[anyKey])) continue;
      if (anyKey === 'source' && type.layout !== 'basic') continue;
      const rel = ensureRelation(anyKey);
      if (!rel || rel.readonly) continue;
      const v = convertValue(rel, raw);
      if (v === null || (Array.isArray(v) && v.length === 0)) continue;
      o.relations[rel.key] = v;
      usedKeys.add(rel.key);
      if (!type.relationKeys.includes(rel.key)) o.extraRelationKeys.push(rel.key);
    }
    if (type.layout === 'todo' && o.relations.done === undefined) o.relations.done = false;
    const featured = arr(d.featuredRelations)
      .map((k) => eyesKey(str(k)))
      .filter((k): k is string => !!k && k !== 'name' && k !== 'description');
    if (featured.length) o.featuredKeys = [...new Set(featured)];
    for (const k of o.featuredKeys) if (k !== 'type') usedKeys.add(k);

    // Sets and collections: the object's own dataview is its main view.
    const setLike = type.layout === 'set' || type.layout === 'collection';
    const rootBlock = ctx.byId.get(s.id) ?? s.blocks.find((b) => b.smartblock) ?? s.blocks[0];
    const mainDv = setLike
      ? (s.blocks.find((b) => b.dataview && str(b.id) === 'dataview') ?? s.blocks.find((b) => b.dataview && arr(rootBlock?.childrenIds).includes(b.id)))
      : undefined;
    if (setLike) {
      const dv = mainDv?.dataview ?? {};
      if (type.layout === 'set') {
        const src = arr(d.setOf).length ? arr(d.setOf) : arr(dv.source);
        o.setOf = src.map((x) => resolveType(str(x))).filter((x): x is string => !!x);
        if (src.length && o.setOf.length < src.length) notes.add('依關聯建立的集合查詢無法完全對應，改為顯示所有物件');
      } else {
        const cols = s.data.collections ?? {};
        const items = arr(cols.objects ?? cols['objects'] ?? s.data.collection?.objects);
        o.items = items.map((x) => mapObject(str(x))).filter((x): x is string => !!x);
      }
      o.views = arr(dv.views)
        .map((v) => convertView(v))
        .filter((v): v is View => !!v);
      if (!o.views.length) o.views = [{ id: `view_any_${safeKey(s.id)}`, name: type.layout === 'set' ? '表格' : '清單', type: type.layout === 'set' ? 'grid' : 'list', filters: [], sorts: [], columns: ['type', 'updatedAt'] }];
      o.activeViewId = o.views.find((v) => v.id === `view_any_${safeKey(str(dv.activeView))}`)?.id ?? o.views[0].id;
    }

    // Body blocks.
    const top = arr(rootBlock?.childrenIds).map(str);
    o.blocks = walk(ctx, top.filter((id) => !(mainDv && id === str(mainDv.id))), 0, false);
    if (!o.blocks.length && !setLike) o.blocks = [{ id: `b_any_${safeKey(s.id)}_0`, type: 'text', text: '' }];
    objects.push(o);
  }
  objects.push(...extraObjects);

  // Drop relation values pointing at options that do not exist.
  for (const [k, opts2] of optionsByKey) {
    const rel = relations.get(k);
    if (!rel) continue;
    // Anytype's own options replace the EYES defaults (status: 待辦/進行中/完成…).
    rel.options = opts2;
  }
  const sweepOptions = (rel: Relation, v: RelationValue): RelationValue => {
    const ok = new Set(rel.options.map((o) => o.id));
    if (rel.format === 'select') return typeof v === 'string' && ok.has(v) ? v : null;
    if (rel.format === 'tag' && Array.isArray(v)) {
      const kept = v.filter((x) => ok.has(x));
      return kept.length ? kept : null;
    }
    return v;
  };
  for (const o of objects) {
    for (const [k, v] of Object.entries(o.relations)) {
      const rel = relations.get(k);
      if (!rel || (rel.format !== 'select' && rel.format !== 'tag')) continue;
      const cleaned = sweepOptions(rel, v);
      if (cleaned === null) delete o.relations[k];
      else o.relations[k] = cleaned;
    }
  }
  // Built-in relations nobody uses keep their EYES defaults; custom relations are kept only when used.
  const relList = [...relations.values()].filter((r) => r.system || usedKeys.has(r.key));
  for (const r of relList) {
    const s = anyRelByKey.get([...keyMap].find(([, v]) => v === r.key)?.[0] ?? '');
    if (s) r.updatedAt = Math.max(r.updatedAt, secToMs(s.details.lastModifiedDate) ?? 0);
  }

  // Widgets: the sidebar as it is in Anytype, or the EYES defaults when the export has none.
  const archived = new Set(objects.filter((o) => o.isArchived).map((o) => o.id));
  const widgets = convertWidgets(bySb('Widget')[0], spaceId, base, mapObject, (id) => typeByAny.get(id), (id) => archived.has(id), notes);

  // Each type's default template in Anytype stays its default.
  for (const s of typeSnaps) {
    const tpl = mapObject(str(s.details.defaultTemplateId));
    const o = tpl ? objects.find((x) => x.id === tpl) : undefined;
    if (o?.isTemplate) o.relations.__defaultTemplate = true;
  }

  // Objects made from a template know it, and so do their blocks: Anytype copies a
  // template's blocks with their ids, so a block with a template block's id came from it.
  // Template sync then updates these objects when the template changes.
  // An object whose type was changed later still follows its template; one whose
  // export does not name its template is matched by the template blocks it holds.
  const byId = new Map(objects.map((o) => [o.id, o]));
  const templates = objects.filter((o) => o.isTemplate && !o.deletedAt);
  for (const snap of pageSnaps) {
    const o = byId.get(objId(snap.id));
    if (!o || o.isTemplate) continue;
    const named = byId.get(mapObject(str(snap.details.sourceObject)) ?? '');
    const tpl = named?.isTemplate ? named : templateByBlocks(o, templates);
    if (!tpl) continue;
    o.templateId = tpl.id;
    o.blocks = markTemplateBlocks(o.blocks, tpl.blocks);
  }

  const space: Space = {
    id: spaceId,
    name: spaceName,
    icon: str(workspace?.details.iconEmoji) || '🧩',
    createdAt: secToMs(workspace?.details.createdDate) ?? base,
    updatedAt: secToMs(workspace?.details.lastModifiedDate) ?? base,
  };

  for (const o of objects) for (const b of o.blocks) if (b.type === 'set' && b.views?.length) inlineViews++;
  const typeList = [...types.values()];
  const fileList = [...files.values()];
  return {
    space,
    types: typeList,
    relations: relList,
    objects,
    widgets,
    files: fileList,
    report: {
      spaceName,
      objects: objects.filter((o) => !o.isTemplate).length,
      sets: objects.filter((o) => types.get(o.typeId)?.layout === 'set').length,
      collections: objects.filter((o) => types.get(o.typeId)?.layout === 'collection').length,
      inlineViews,
      types: typeList.filter((t) => !t.system).length,
      relations: relList.filter((r) => !r.system).length,
      files: fileList.length,
      filesBytes: fileList.reduce((a, f) => a + f.size, 0),
      missingFiles,
      notes: notes.list(),
    },
  };
}

// ---------------------------------------------------------------- widgets

const SPECIAL_WIDGETS: Record<string, Widget['kind']> = { favorite: 'favorites', recent: 'recent', recentOpen: 'recent', set: 'sets', collection: 'collections' };

function convertWidgets(
  snap: Snapshot | undefined,
  spaceId: string,
  base: number,
  mapObject: (id: string) => string | null,
  mapType: (id: string) => string | undefined,
  isArchived: (eyesId: string) => boolean,
  notes: Notes,
): Widget[] {
  const out: Widget[] = [];
  if (snap) {
    const byId = new Map(snap.blocks.map((b) => [str(b.id), b]));
    const root = byId.get(snap.id) ?? snap.blocks.find((b) => b.smartblock) ?? snap.blocks[0];
    for (const wid of arr(root?.childrenIds).map(str)) {
      const w = byId.get(wid);
      if (!w?.widget) continue;
      const link = arr(w.childrenIds)
        .map((c) => byId.get(str(c)))
        .find((c) => c?.link);
      const target = str(link?.link?.targetBlockId);
      const style = enumName(w.widget.layout, ['Link', 'Tree', 'List', 'CompactList', 'View'], 'Link');
      const layout: Widget['layout'] = style === 'Link' ? 'link' : style === 'Tree' ? 'tree' : style === 'CompactList' ? 'compact' : 'list';
      const limit = Number(w.widget.limit) > 0 ? Number(w.widget.limit) : 6;
      // Collapsed, as in the Anytype sidebar (its open/closed state is not exported).
      const base_ = { id: `w_${spaceId}_any_${safeKey(wid)}`, spaceId, layout, limit, order: out.length, updatedAt: base, collapsed: layout !== 'link' };
      if (SPECIAL_WIDGETS[target]) out.push({ ...base_, kind: SPECIAL_WIDGETS[target], layout: layout === 'link' ? 'list' : layout });
      else if (mapType(target)) out.push({ ...base_, kind: 'type', targetId: mapType(target) });
      else if (mapObject(target)) {
        // Anytype hides widgets of archived objects.
        if (!isArchived(mapObject(target)!)) out.push({ ...base_, kind: 'object', targetId: mapObject(target)! });
      }
      else if (target) notes.add('側邊欄小工具指向不在匯出中的物件（已略過）');
    }
  }
  if (out.length) return out;
  return (['favorites', 'sets', 'recent'] as const).map((kind, order) => ({
    id: `w_${spaceId}_${kind}`,
    spaceId,
    kind,
    layout: kind === 'recent' ? 'compact' : 'list',
    limit: 6,
    order,
    updatedAt: base,
  }));
}

// ---------------------------------------------------------------- blocks

interface BlockCtx {
  snap: Snapshot;
  byId: Map<string, J>;
  notes: Notes;
  mapObject: (id: string) => string | null;
  fileFor: (anyFileId: string, hint?: { name?: string; mime?: string; hash?: string }) => string | null;
  fileObjects: Map<string, J>;
  resolveType: (ref: unknown) => string | undefined;
  convertView: (v: J) => View | null;
  extraObjects: EyesObject[];
  spaceId: string;
  setTypeId: string;
  collectionTypeId: string;
  base: number;
  eyesKey: (k: string) => string | null;
  snapshots: Snapshot[];
  /** The page the blocks belong to. */
  host: { name: string; created: number; updated: number };
  /** The EYES key of a relation shown by a relation block, or null when it is not imported. */
  relationBlockKey: (anyKey: string) => string | null;
}

/** setOf of a set whose source has not been chosen yet: it shows nothing (as in Anytype). */
export const NO_SOURCE = '__no_source__';

const SKIP_IDS = new Set(['header', 'title', 'description', 'featuredRelations']);

function blockStyle(b: J, text?: J): Partial<Block> {
  const out: Partial<Block> = {};
  const c = color(text?.color);
  const bg = color(b.backgroundColor);
  const al = enumName(b.align, ALIGNS, 'AlignLeft');
  if (c) out.color = c;
  if (bg) out.bg = bg;
  if (al === 'AlignCenter') out.align = 'center' as BlockAlign;
  if (al === 'AlignRight') out.align = 'right' as BlockAlign;
  return out;
}

/** Convert a list of child block ids, in order. */
function walk(ctx: BlockCtx, ids: string[], indent: number, nested: boolean): Block[] {
  const out: Block[] = [];
  for (const id of ids) {
    if (SKIP_IDS.has(id)) continue;
    const b = ctx.byId.get(id);
    if (!b) continue;
    out.push(...convertBlock(ctx, b, indent, nested));
  }
  return out;
}

function convertBlock(ctx: BlockCtx, b: J, indent: number, nested: boolean): Block[] {
  const [kind, c] = contentOf(b);
  const id = `b_any_${safeKey(str(b.id))}`;
  const children = arr(b.childrenIds).map(str);
  const ind = Math.min(4, indent);
  const kids = () => walk(ctx, children, indent + 1, nested);
  switch (kind) {
    case 'text': {
      const style = enumName(c.style, TEXT_STYLES, 'Paragraph');
      if (style === 'Title' || style === 'Description') return [];
      const map: Record<string, BlockType> = {
        Paragraph: 'text',
        Header1: 'h1',
        Header2: 'h2',
        Header3: 'h3',
        Header4: 'h3',
        Quote: 'quote',
        Code: 'code',
        Checkbox: 'todo',
        Marked: 'bullet',
        Numbered: 'numbered',
        Toggle: 'toggle',
        ToggleHeader1: 'toggle',
        ToggleHeader2: 'toggle',
        ToggleHeader3: 'toggle',
        Callout: 'callout',
      };
      const type = map[style] ?? 'text';
      const raw = str(c.text);
      const block: Block = {
        id,
        type,
        text: type === 'code' ? escapeHtml(raw) : marksToHtml(raw, arr(c.marks?.marks ?? c.marks), ctx.mapObject),
        ...blockStyle(b, c),
      };
      if (ind) block.indent = ind;
      if (type === 'todo') block.checked = !!c.checked;
      if (type === 'callout') block.icon = str(c.iconEmoji) || '💡';
      if (type === 'code') {
        delete block.color;
        delete block.bg;
        const lang = str(b.fields?.lang);
        if (lang) block.lang = lang;
      }
      if (style === 'Header4') ctx.notes.add('標題 4 改為標題 3');
      return [block, ...kids()];
    }
    case 'layout': {
      const style = enumName(c.style, LAYOUT_STYLES, 'Div');
      if (style === 'Header') return [];
      if (style === 'Row' && !nested) {
        const cols = children.map((cid) => ctx.byId.get(cid)).filter(Boolean);
        const columns = cols.map((col) => {
          const inner = walk(ctx, arr(col.childrenIds).map(str), 0, true);
          return inner.length ? inner : [{ id: `b_any_${safeKey(str(col.id))}_empty`, type: 'text' as const, text: '' }];
        });
        if (columns.length < 2) return columns.flat();
        const widths = cols.map((col) => Number(col.fields?.width) || 0);
        const block: Block = { id, type: 'columns', text: '', columns };
        if (widths.every((w) => w > 0)) block.widths = widths.map((w) => Math.round(w * 100) / 100);
        if (columns.length > 5) ctx.notes.add('超過 5 欄的版面保留所有欄位');
        return [block];
      }
      if (style === 'Row' && nested) ctx.notes.add('欄位內的多欄版面改為依序排列');
      return walk(ctx, children, indent, nested);
    }
    case 'div':
      return [{ id, type: 'divider', text: '' }, ...kids()];
    case 'file': {
      const ft = enumName(c.type, FILE_TYPES, 'File');
      const anyFile = str(c.targetObjectId);
      const fileId = ctx.fileFor(anyFile, { name: str(c.name), mime: str(c.mime), hash: str(c.hash) });
      const processor = ft === 'Image' ? 'image' : ft === 'Video' ? 'video' : ft === 'Audio' ? 'audio' : 'any';
      if (!fileId) return [{ id, type: 'file', text: '', processor }];
      const block: Block = { id, type: 'file', text: '', fileId, processor, ...blockStyle(b) };
      const w = Number(b.fields?.width);
      if (ft === 'Image' && w > 0 && w <= 1) block.width = Math.max(10, Math.min(100, Math.round(w * 100)));
      return [block, ...kids()];
    }
    case 'bookmark': {
      let url = str(c.url);
      let title = str(c.title);
      let desc = str(c.description);
      const target = str(c.targetObjectId);
      if (target) {
        const t = ctx.snapshots.find((s) => s.id === target);
        if (t) {
          url = url || str(t.details.source) || str(t.details.url);
          title = title || str(t.details.name);
          desc = desc || str(t.details.description);
        }
      }
      if (!url) return kids();
      return [{ id, type: 'bookmark', text: escapeHtml(title), url, ...(desc ? { desc: escapeHtml(desc) } : {}) }, ...kids()];
    }
    case 'link': {
      const target = ctx.mapObject(str(c.targetBlockId));
      if (!target) {
        ctx.notes.add('連結到不在匯出中的物件（已略過）');
        return kids();
      }
      return [{ id, type: 'link', text: '', targetId: target }, ...kids()];
    }
    case 'dataview': {
      // The export spells it TargetObjectId; older ones targetObjectId.
      let target = ctx.mapObject(str(c.targetObjectId ?? c.TargetObjectId));
      const views = arr(c.views)
        .map((v) => ctx.convertView(v))
        .filter((v): v is View => !!v);
      if (!target) {
        // An inline set or collection without an object of its own (Anytype keeps its
        // views on the block). Its views' filters say what it shows (a tag, a type, a
        // code…), over the whole space: so it becomes a query over every object.
        // With no filter at all it would show everything, so it starts empty instead:
        // a collection with no items, or a set whose source is still to be chosen.
        // It is named after the page it is on.
        const sources = arr(c.source)
          .map((x) => ctx.resolveType(str(x)))
          .filter((x): x is string => !!x);
        const filtered = views.some((v) => v.filters.length > 0);
        const isCollection = !!c.isCollection && !filtered && !sources.length;
        const sid = `any_${safeKey(ctx.snap.id)}_${safeKey(str(b.id))}`;
        target = sid;
        const ownViews = views.length ? views : [{ id: `view_${sid}`, name: '表格', type: 'grid' as const, filters: [], sorts: [], columns: ['type', 'updatedAt'] }];
        const title = str(b.fields?.name) || `${ctx.host.name || '未命名'}・${isCollection ? '內嵌收藏集' : '內嵌集合查詢'}`;
        ctx.extraObjects.push({
          id: sid,
          spaceId: ctx.spaceId,
          typeId: isCollection ? ctx.collectionTypeId : ctx.setTypeId,
          name: title,
          icon: '',
          cover: '',
          description: '',
          blocks: [],
          relations: {},
          extraRelationKeys: [],
          featuredKeys: ['type'],
          ...(isCollection ? { items: [] } : { setOf: sources.length ? sources : filtered ? [] : [NO_SOURCE] }),
          views: ownViews,
          activeViewId: ownViews[0].id,
          isFavorite: false,
          isArchived: false,
          links: [],
          createdAt: ctx.host.created,
          updatedAt: ctx.host.updated,
          lastOpenedAt: ctx.host.updated,
        });
        if (!sources.length && !isCollection && !filtered) ctx.notes.add('沒有設定來源與篩選的內嵌集合查詢：匯入後是空的，可在集合中選擇來源類型');
      }
      const block: Block = { id, type: 'set', text: '', targetId: target };
      // Anytype keeps each inline set's views on the block: so does EYES.
      if (views.length) {
        block.views = views;
        block.activeViewId = views.find((v) => v.id === `view_any_${safeKey(str(c.activeView))}`)?.id ?? views[0].id;
      }
      return [block];
    }
    case 'latex': {
      const proc = enumName(c.processor, PROCESSORS, 'Latex');
      const text = str(c.text);
      if (proc === 'Latex') return [{ id, type: 'latex', text: escapeHtml(text), ...blockStyle(b) }];
      const lower = proc.toLowerCase();
      if (CODE_EMBEDS.has(lower) || lower === 'drawio') return [{ id, type: 'embed', text: escapeHtml(text), processor: lower }];
      if (proc === 'Image') {
        const url = text.match(/https?:\/\/[^\s"'<>]+/)?.[0];
        return url ? [{ id, type: 'file', text: '', url, processor: 'image' }] : [];
      }
      const url = /^https?:\/\//.test(text.trim()) ? text.trim() : (text.match(/src=["'](https?:\/\/[^"']+)["']/)?.[1] ?? text.match(/https?:\/\/[^\s"'<>]+/)?.[0]);
      if (!url) {
        ctx.notes.add('無網址的嵌入內容（已略過）');
        return [];
      }
      return [{ id, type: 'embed', text: '', url, processor: embedFrame(url)?.processor ?? lower }];
    }
    case 'table':
      return [convertTable(ctx, b, id)];
    case 'tableOfContents':
      return [{ id, type: 'toc', text: '' }];
    case 'relation': {
      // A relation shown in the page body: the field's name and its value.
      const key = ctx.relationBlockKey(str(c.key));
      if (!key) return kids();
      return [{ id, type: 'relation', text: '', relationKey: key }, ...kids()];
    }
    case 'featuredRelations':
    case 'smartblock':
    case 'widget':
      return [];
    default:
      if (kind !== 'unknown') ctx.notes.add(`不支援的區塊（${kind}）已略過`);
      return kids();
  }
}

function convertTable(ctx: BlockCtx, b: J, id: string): Block {
  let colIds: string[] = [];
  let rowBlocks: J[] = [];
  for (const cid of arr(b.childrenIds).map(str)) {
    const part = ctx.byId.get(cid);
    const style = enumName(part?.layout?.style, LAYOUT_STYLES, '');
    if (style === 'TableColumns') colIds = arr(part.childrenIds).map(str);
    if (style === 'TableRows') rowBlocks = arr(part.childrenIds).map((r: J) => ctx.byId.get(str(r))).filter(Boolean);
  }
  const rows = rowBlocks.map((row) => {
    const cells = new Map<string, J>();
    for (const cellId of arr(row.childrenIds).map(str)) cells.set(cellId, ctx.byId.get(cellId));
    return colIds.map((col) => {
      const cell = cells.get(`${row.id}-${col}`) ?? ctx.byId.get(`${row.id}-${col}`);
      const t = cell?.text;
      return t ? marksToHtml(str(t.text), arr(t.marks?.marks ?? t.marks), ctx.mapObject) : '';
    });
  });
  const block: Block = { id, type: 'table', text: '', rows: rows.length ? rows : [['', ''], ['', '']] };
  if (rowBlocks[0]?.tableRow?.isHeader) block.headerRow = true;
  return block;
}
