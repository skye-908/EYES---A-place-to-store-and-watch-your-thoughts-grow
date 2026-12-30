// A space as Anytype's own export writes it ("Any-Block", JSON): one snapshot per object,
// type, property and option, the sidebar, and the pictures and files beside them. Anytype
// reads it through Settings › Import › Any-Block. The other way round is anytype.ts.
import type { Block, EyesObject, Filter, ObjectType, OptionColor, Relation, RelationValue, View } from '../db/schema';
import { typeId } from '../db/seed';
import { NO_SOURCE } from './anytype';
import { APP_BLOCKS, Counts, extension, runsOf, type Exported, type SpaceData } from './exportData';
import { withMapText } from './map';
import { hashOf } from './notionFormat';
import { tx } from '../i18n';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type J = any;

const FORMAT: Record<Relation['format'], number> = { text: 0, number: 2, select: 3, date: 4, checkbox: 6, url: 7, email: 8, phone: 9, tag: 11, object: 100, progress: 2 };
const FORMAT_NAME: Record<number, string> = { 0: 'longtext', 1: 'shorttext', 2: 'number', 3: 'status', 4: 'date', 6: 'checkbox', 7: 'url', 8: 'email', 9: 'phone', 11: 'tag', 100: 'object' };
const LAYOUT: Record<ObjectType['layout'], number> = { basic: 0, profile: 1, todo: 2, set: 3, note: 9, collection: 14, map: 0 };
const BUNDLED_TYPE: Record<string, string> = { page: 'page', note: 'note', task: 'task', person: 'human', bookmark: 'bookmark', set: 'set', collection: 'collection' };
/** EYES's own properties under Anytype's names (its "priority" is a number, so ours is a property of its own). */
const BUNDLED_REL: Record<string, string> = {
  name: 'name', type: 'type', description: 'description', createdAt: 'createdDate', updatedAt: 'lastModifiedDate', lastOpenedAt: 'lastOpenedDate', links: 'links', backlinks: 'backlinks',
  done: 'done', status: 'status', tag: 'tag', dueDate: 'dueDate', url: 'url', email: 'email', phone: 'phone', assignee: 'assignee',
};
const SYSTEM_FORMAT: Record<string, number> = { name: 1, type: 100, description: 0, createdDate: 4, lastModifiedDate: 4, lastOpenedDate: 4, links: 100, backlinks: 100 };
const COVER: Record<string, [string, number]> = {
  'gradient:dawn': ['pinkOrange', 3],
  'gradient:sea': ['sky', 3],
  'gradient:dusk': ['bluePink', 3],
  'gradient:moss': ['greenOrange', 3],
  'gradient:sand': ['yellow', 2],
  'color:ink': ['black', 2],
  'color:sky': ['blue', 2],
  'color:rose': ['pink', 2],
};
const TEXT_STYLE: Partial<Record<Block['type'], string>> = {
  text: 'Paragraph', h1: 'Header1', h2: 'Header2', h3: 'Header3', bullet: 'Marked', numbered: 'Numbered', todo: 'Checkbox', toggle: 'Toggle', quote: 'Quote', callout: 'Callout', code: 'Code',
};
const PROCESSOR: Record<string, string> = {
  mermaid: 'Mermaid', chart: 'Chart', youtube: 'Youtube', vimeo: 'Vimeo', soundcloud: 'Soundcloud', googlemaps: 'GoogleMaps', miro: 'Miro', figma: 'Figma', codepen: 'Codepen', bilibili: 'Bilibili',
  excalidraw: 'Excalidraw', kroki: 'Kroki', graphviz: 'Graphviz', spotify: 'Spotify', drawio: 'Drawio', sketchfab: 'Sketchfab',
};
const QUICK: Record<string, string> = {
  yesterday: 'Yesterday', today: 'Today', tomorrow: 'Tomorrow', lastWeek: 'LastWeek', thisWeek: 'CurrentWeek', nextWeek: 'NextWeek', lastMonth: 'LastMonth', thisMonth: 'CurrentMonth', nextMonth: 'NextMonth',
  daysAgo: 'NumberOfDaysAgo', daysAhead: 'NumberOfDaysNow', thisYear: 'CurrentYear',
};
const VIEW: Record<View['type'], string> = { grid: 'Table', list: 'List', gallery: 'Gallery', kanban: 'Kanban' };

/** An id as Anytype had it, where the thing came from there. */
const back = (id: string) => id.replace(/^(?:b_|opt_|file_|view_|f_)?any_/, '');
const sec = (ms: number) => Math.floor(ms / 1000);
const kindOf = (mime: string) => (mime.startsWith('image/') ? 'Image' : mime.startsWith('video/') ? 'Video' : mime.startsWith('audio/') ? 'Audio' : mime === 'application/pdf' ? 'PDF' : 'File');

export function exportAnytype(data: SpaceData, now = Date.now()): Exported {
  const { space } = data;
  const notes = new Counts();
  const texts: Exported['texts'] = [];
  const outFiles: Exported['files'] = [];
  const spaceId = `eyes.${hashOf(space.id)}`;
  // (A home page with nothing but the app's own blocks is not a page there.)
  const nameById = new Map(data.objects.map((o) => [o.id, o.name]));
  const objects = data.objects.filter((o) => !o.isHome || o.blocks.some((b) => !APP_BLOCKS.has(b.type) && (b.type !== 'text' || b.text))).map((o) => withMapText(o, (id) => nameById.get(id)));
  const ids = new Map<string, string>(objects.map((o) => [o.id, back(o.id)]));
  const oid = (id: string | undefined): string | undefined => (id ? ids.get(id) : undefined);

  const snapshot = (dir: string, id: string, sbType: string, objectTypes: string[], details: J, blocks?: J[], more: J = {}) => {
    const root = blocks ?? [{ id, childrenIds: [], smartblock: {} }];
    const full = { id, spaceId, createdDate: sec(now), lastModifiedDate: sec(now), ...details };
    texts.push({ path: `${dir ? `${dir}/` : ''}${id.replace(/[^\w.-]/g, '_')}.pb.json`, text: JSON.stringify({ sbType, snapshot: { data: { blocks: root, details: full, objectTypes, ...more } } }) });
  };

  // ---- files (their snapshots come last, when it is known which are used)
  const fileById = new Map(data.files.map((f) => [f.id, f]));
  const fileIds = new Map<string, string>();
  const fid = (id: string | undefined): string | undefined => {
    const f = id ? fileById.get(id) : undefined;
    if (!f) return undefined;
    if (!fileIds.has(f.id)) fileIds.set(f.id, back(f.id));
    return fileIds.get(f.id);
  };

  // ---- properties
  const relByKey = new Map(data.relations.map((r) => [r.key, r]));
  const keyOf = (r: Relation): string => {
    if (r.system && BUNDLED_REL[r.key]) return BUNDLED_REL[r.key];
    // One that came from Anytype keeps its key; ours get one that is none of Anytype's own.
    const fromAny = space.id.startsWith('sp_any_') && !r.system;
    const k = back(r.key).replace(/^any_/, '');
    return fromAny && /^\w+$/.test(k) ? k : `eyes${/^\w+$/.test(r.key) ? r.key.replace(/_/g, '') : hashOf(r.key)}`;
  };
  const used = new Set<string>();
  const anyKey = (key: string): string | undefined => {
    const r = relByKey.get(key);
    if (!r || key.startsWith('__')) return undefined;
    used.add(key);
    return keyOf(r);
  };
  const formatOf = (key: string): number => {
    return SYSTEM_FORMAT[BUNDLED_REL[key] ?? ''] ?? FORMAT[relByKey.get(key)?.format ?? 'text'];
  };
  const optId = (id: string) => back(id);

  // ---- types
  const typeById = new Map(data.types.map((t) => [t.id, t]));
  const typeKey = (t: ObjectType): string => {
    const k = t.id.slice(space.id.length + 6);
    return (t.system && BUNDLED_TYPE[k]) || `eyes${hashOf(k)}`;
  };
  const tid = (id: string | undefined): string | undefined => {
    const t = id ? typeById.get(id) : undefined;
    return t ? `type-${typeKey(t)}` : undefined;
  };

  const valueOf = (r: Relation, v: RelationValue): J => {
    if (v === null || v === undefined || v === '') return undefined;
    switch (r.format) {
      case 'date':
        return typeof v === 'number' ? sec(v) : undefined;
      case 'select':
        return [optId(String(Array.isArray(v) ? v[0] : v))];
      case 'tag':
        return (Array.isArray(v) ? v : [String(v)]).map(optId);
      case 'object': {
        const to = (Array.isArray(v) ? v : [String(v)]).flatMap((id) => oid(id) ?? tid(id) ?? []);
        return to.length ? to : undefined;
      }
      default:
        return v;
    }
  };

  // ---- views
  const filterOf = (f: Filter): J | undefined => {
    const RelationKey = anyKey(f.key);
    if (!RelationKey) return undefined;
    const format = formatOf(f.key);
    const r = relByKey.get(f.key)!;
    const out: J = { id: back(f.id), RelationKey, format: FORMAT_NAME[format], operator: 'And' };
    if (f.op === 'empty' || f.op === 'notEmpty') return { ...out, condition: f.op === 'empty' ? 'Empty' : 'NotEmpty', value: null };
    if (f.op === 'checked' || f.op === 'unchecked') return { ...out, condition: 'Equal', value: f.op === 'checked' };
    const cond = { eq: 'Equal', neq: 'NotEqual', contains: 'Like', notContains: 'NotLike', gt: 'Greater', lt: 'Less', gte: 'GreaterOrEqual', lte: 'LessOrEqual' }[f.op];
    if (f.date) return { ...out, condition: cond, quickOption: QUICK[f.date], value: f.date === 'daysAgo' || f.date === 'daysAhead' ? Number(f.value ?? 1) : null };
    if (f.value === undefined || f.value === null) return undefined;
    if (format === 3 || format === 11 || format === 100) {
      const all = (Array.isArray(f.value) ? f.value : [String(f.value)]).flatMap((x) => (f.key === 'type' ? tid(x) : format === 100 ? oid(x) : optId(x)) ?? []);
      if (!all.length) return undefined;
      return { ...out, condition: f.op === 'neq' || f.op === 'notContains' ? 'NotIn' : Array.isArray(f.value) && format !== 3 && f.key !== 'type' ? 'AllIn' : 'In', value: all };
    }
    return { ...out, condition: cond, value: f.key === 'type' ? undefined : (valueOf(r.format === 'date' || format === 4 ? { ...r, format: 'date' } : r, f.value) ?? f.value) };
  };
  const viewOf = (v: View, setKeys: string[]): J => {
    const columns = v.columns.filter((k) => k !== 'name' && anyKey(k));
    return {
      id: back(v.id),
      type: VIEW[v.type],
      name: v.name,
      sorts: v.sorts.flatMap((s) => {
        const RelationKey = anyKey(s.key);
        return RelationKey ? [{ id: `sort-${RelationKey}`, RelationKey, type: s.dir === 'desc' ? 'Desc' : 'Asc', format: FORMAT_NAME[formatOf(s.key)] }] : [];
      }),
      filters: v.filters.flatMap((f) => filterOf(f) ?? []),
      relations: [{ key: 'name', isVisible: true }, ...columns.map((k) => ({ key: anyKey(k), isVisible: true })), ...setKeys.filter((k) => !columns.includes(k)).flatMap((k) => (anyKey(k) ? [{ key: anyKey(k), isVisible: false }] : []))],
      ...(v.showCover ? { coverRelationKey: 'pageCover' } : {}),
      ...(v.groupBy && anyKey(v.groupBy) ? { groupRelationKey: anyKey(v.groupBy) } : {}),
      ...(v.limit ? { pageLimit: v.limit } : {}),
      ...(v.newTypeId && tid(v.newTypeId) ? { defaultObjectTypeId: tid(v.newTypeId) } : {}),
      ...(v.newTemplateId && oid(v.newTemplateId) ? { defaultTemplateId: oid(v.newTemplateId) } : {}),
    };
  };
  const dataview = (views: View[], activeViewId: string | undefined, source: EyesObject, target?: string): J => {
    const sources = (source.setOf ?? []).filter((t) => t !== NO_SOURCE);
    const setKeys = [...new Set(sources.flatMap((t) => typeById.get(t)?.relationKeys ?? []))];
    const out = views.map((v) => viewOf(v, setKeys));
    const keys = [...new Set(['name', ...out.flatMap((v: J) => v.relations.map((r: J) => r.key as string))])];
    const byAny = new Map([...used].map((k) => [anyKey(k), k]));
    return {
      views: out,
      activeView: back(activeViewId ?? views[0]?.id ?? ''),
      isCollection: typeById.get(source.typeId)?.layout === 'collection',
      relationLinks: keys.map((key) => ({ key, format: FORMAT_NAME[key === 'name' ? 1 : formatOf(byAny.get(key) ?? '')] })),
      source: sources.flatMap((t) => tid(t) ?? []),
      ...(target ? { TargetObjectId: target } : {}),
    };
  };

  // ---- blocks
  const objectById = new Map(objects.map((o) => [o.id, o]));
  const textOf = (html: string): J => {
    let text = '';
    const marks: J[] = [];
    // (Neighbours in the same form are one mark.)
    const mark = (from: number, to: number, type: string, param = '') => {
      const same = marks.find((m) => m.type === type && m.param === param && m.range.to === from && type !== 'Mention');
      if (same) same.range.to = to;
      else marks.push({ range: { from, to }, type, param });
    };
    for (const r of runsOf(html)) {
      const [from, to] = [text.length, text.length + r.text.length];
      text += r.text;
      if (r.b) mark(from, to, 'Bold');
      if (r.i) mark(from, to, 'Italic');
      if (r.u) mark(from, to, 'Underscored');
      if (r.s) mark(from, to, 'Strikethrough');
      if (r.code) mark(from, to, 'Keyboard');
      if (r.href) mark(from, to, 'Link', r.href);
      if (r.color) mark(from, to, 'TextColor', r.color);
      if (r.bg) mark(from, to, 'BackgroundColor', r.bg);
      if (r.mention && oid(r.mention)) mark(from, to, 'Mention', oid(r.mention));
    }
    return { text, marks: { marks } };
  };

  const bodyOf = (o: EyesObject, list: J[]): string[] => {
    const ids_ = new Set(['header', 'title', 'description', 'featuredRelations', 'dataview', oid(o.id)!]);
    const id = (want: string) => {
      let x = want.replace(/[^\w-]/g, '_');
      for (let n = 1; ids_.has(x); n++) x = `${want.replace(/[^\w-]/g, '_')}_${n}`;
      ids_.add(x);
      return x;
    };
    const one = (b: Block, inColumn: boolean): J[] => {
      const base: J = {
        id: id(back(b.id)),
        childrenIds: [] as string[],
        ...(b.bg ? { backgroundColor: b.bg } : {}),
        ...(b.align && b.align !== 'left' ? { align: b.align === 'center' ? 'AlignCenter' : 'AlignRight' } : {}),
      };
      const para = (text: string) => ({ id: id(`${base.id}-text`), childrenIds: [], text: { ...textOf(text), style: 'Paragraph' } });
      if (APP_BLOCKS.has(b.type)) return [];
      switch (b.type) {
        case 'divider':
          return [{ ...base, div: { style: 'Line' } }];
        case 'toc':
          return [{ ...base, tableOfContents: {} }];
        case 'latex':
          return [{ ...base, latex: { text: runsOf(b.text).map((r) => r.text).join(''), processor: 'Latex' } }];
        case 'link': {
          const target = oid(b.targetId);
          if (!target) return [];
          return [{ ...base, link: { targetBlockId: target, style: 'Page', iconSize: 'SizeSmall', cardStyle: b.tile ? 'Card' : 'Text', description: 'None' } }];
        }
        case 'set': {
          const src = b.targetId ? objectById.get(b.targetId) : undefined;
          const target = oid(b.targetId);
          if (!src || !target) return [];
          if (b.tile || !(b.views ?? src.views)?.length) return [{ ...base, link: { targetBlockId: target, style: 'Page', iconSize: 'SizeSmall', cardStyle: 'Card', description: 'None' } }];
          return [{ ...base, dataview: dataview(b.views?.length ? b.views : src.views!, b.views?.length ? b.activeViewId : src.activeViewId, src, target) }];
        }
        case 'relation': {
          const key = b.relationKey && anyKey(b.relationKey);
          return key ? [{ ...base, relation: { key } }] : [];
        }
        case 'progress': {
          notes.add(tx('數字條改為文字'));
          const label = runsOf(b.text).map((r) => r.text).join('');
          return [{ ...base, text: { text: `${label ? `${label}：` : ''}${b.value ?? b.min ?? 0} / ${b.max ?? 100}`, marks: { marks: [] }, style: 'Paragraph' } }];
        }
        case 'bookmark':
          return b.url ? [{ ...base, bookmark: { url: b.url, title: runsOf(b.text).map((r) => r.text).join(''), description: runsOf(b.desc ?? '').map((r) => r.text).join(''), state: 'Empty' } }] : [];
        case 'embed': {
          const processor = PROCESSOR[b.processor ?? ''];
          if (b.url && !processor) return [{ ...base, bookmark: { url: b.url, state: 'Empty' } }];
          return [{ ...base, latex: { text: b.url ?? runsOf(b.text).map((r) => r.text).join(''), processor: processor ?? 'Mermaid' } }];
        }
        case 'file': {
          const caption = b.text ? [para(b.text)] : [];
          if (b.url) return b.processor === 'image' ? [{ ...base, latex: { text: b.url, processor: 'Image' } }, ...caption] : [{ ...base, bookmark: { url: b.url, state: 'Empty' } }, ...caption];
          const f = b.fileId ? fileById.get(b.fileId) : undefined;
          if (!f) {
            if (b.fileId) notes.add(tx('檔案不在這台裝置上'));
            return caption;
          }
          return [
            {
              ...base,
              ...(b.width && b.width < 100 ? { fields: { width: b.width / 100 } } : {}),
              file: { targetObjectId: fid(f.id), name: f.name, type: kindOf(f.mime), mime: f.mime, size: f.size, state: 'Done', style: kindOf(f.mime) === 'File' || kindOf(f.mime) === 'PDF' ? 'Link' : 'Embed' },
            },
            ...caption,
          ];
        }
        case 'table': {
          const rows = b.rows ?? [];
          const width = Math.max(1, ...rows.map((r) => r.length));
          const cols = Array.from({ length: width }, (_, i) => `${base.id}c${i}`.replace(/-/g, ''));
          const parts: J[] = [];
          const rowIds = rows.map((r, y) => {
            const rid = `${base.id}r${y}`.replace(/-/g, '');
            const cells = r.flatMap((cell, x) => {
              if (!cell) return [];
              parts.push({ id: `${rid}-${cols[x]}`, childrenIds: [], text: { ...textOf(cell), style: 'Paragraph' } });
              return [`${rid}-${cols[x]}`];
            });
            parts.push({ id: rid, childrenIds: cells, tableRow: { isHeader: y === 0 && !!b.headerRow } });
            return rid;
          });
          list.push(...cols.map((c) => ({ id: c, childrenIds: [], tableColumn: {} })), ...parts);
          list.push({ id: `${base.id}cols`, childrenIds: cols, layout: { style: 'TableColumns' } }, { id: `${base.id}rows`, childrenIds: rowIds, layout: { style: 'TableRows' } });
          return [{ ...base, childrenIds: [`${base.id}cols`, `${base.id}rows`], table: {} }];
        }
        case 'columns': {
          const cols = b.columns ?? [];
          if (inColumn) return cols.flat().flatMap((x) => one(x, true));
          const total = (b.widths ?? []).reduce((a, w) => a + w, 0);
          const colIds = cols.map((c, i) => {
            const cid = id(`${base.id}-col${i}`);
            const kids = tree(c, true);
            list.push({ id: cid, childrenIds: kids, ...(total ? { fields: { width: Math.round(((b.widths![i] ?? total / cols.length) / total) * 1000) / 1000 } } : {}), layout: { style: 'Column' } });
            return cid;
          });
          return [{ ...base, childrenIds: colIds, layout: { style: 'Row' } }];
        }
        case 'code':
          return [{ ...base, fields: { lang: b.lang ?? 'plain' }, text: { text: runsOf(b.text).map((r) => r.text).join(''), marks: { marks: [] }, style: 'Code' } }];
        default:
          return [
            {
              ...base,
              text: {
                ...textOf(b.text),
                style: TEXT_STYLE[b.type] ?? 'Paragraph',
                ...(b.color ? { color: b.color } : {}),
                ...(b.type === 'todo' ? { checked: !!b.checked } : {}),
                ...(b.type === 'callout' ? { iconEmoji: b.icon ?? '💡' } : {}),
              },
            },
          ];
      }
    };
    /** EYES's steps in are Anytype's blocks within blocks. */
    const tree = (blocks: Block[], inColumn: boolean): string[] => {
      const top: string[] = [];
      const open: { indent: number; block: J }[] = [];
      for (const b of blocks) {
        const made = one(b, inColumn);
        const indent = b.indent ?? 0;
        while (open.length && open[open.length - 1].indent >= indent) open.pop();
        const parent = open[open.length - 1]?.block;
        for (const m of made) {
          list.push(m);
          (parent ? parent.childrenIds : top).push(m.id);
        }
        if (made[0]?.text && b.type !== 'code') open.push({ indent, block: made[0] });
      }
      return top;
    };
    return tree(o.blocks, false);
  };

  // ---- objects
  for (const o of objects) {
    const type = typeById.get(o.typeId) ?? typeById.get(typeId(space.id, 'page'))!;
    const id = oid(o.id)!;
    const key = typeKey(type);
    const setLike = type.layout === 'set' || type.layout === 'collection';
    const list: J[] = [];
    const body = bodyOf(o, list);
    const name = o.isHome ? o.name || tx('首頁') : o.name;
    const details: J = {
      name,
      layout: LAYOUT[type.layout],
      resolvedLayout: LAYOUT[type.layout],
      createdDate: sec(o.createdAt),
      lastModifiedDate: sec(o.updatedAt),
      featuredRelations: ['type', ...o.featuredKeys.filter((k) => k !== 'type').flatMap((k) => anyKey(k) ?? [])],
      ...(o.description ? { description: o.description } : {}),
      ...(o.isFavorite ? { isFavorite: true } : {}),
    };
    if (o.description) details.featuredRelations.push('description');
    const icon = o.icon.startsWith('file:') ? fid(o.icon.slice(5)) : undefined;
    if (icon) details.iconImage = icon;
    else if (o.icon && !o.icon.startsWith('file:')) details.iconEmoji = o.icon;
    const cover = o.cover.startsWith('file:') ? fid(o.cover.slice(5)) : undefined;
    if (cover) Object.assign(details, { coverId: cover, coverType: 1 });
    else if (COVER[o.cover]) [details.coverId, details.coverType] = COVER[o.cover];
    else if (/^https?:/.test(o.cover)) notes.add(tx('用網址的封面沒有匯出'));
    for (const [k, v] of Object.entries(o.relations)) {
      const r = relByKey.get(k);
      const to = r && !r.readonly ? anyKey(k) : undefined;
      const value = to ? valueOf(r!, v) : undefined;
      if (value === undefined) continue;
      details[k === 'url' && key === 'bookmark' ? 'source' : to!] = value;
    }
    const more: J = {};
    if (setLike) {
      const sources = (o.setOf ?? []).filter((t) => t !== NO_SOURCE).flatMap((t) => tid(t) ?? []);
      if (type.layout === 'set') {
        details.setOf = sources;
        if (o.setOf && !o.setOf.length) notes.add(tx('來源是「所有物件」的集合查詢：Anytype 需要選擇來源類型，匯入後請自行選擇'));
      } else more.collections = { objects: (o.items ?? []).flatMap((x) => oid(x) ?? []) };
      list.push({ id: 'dataview', childrenIds: [], dataview: { ...dataview(o.views ?? [], o.activeViewId, o), source: sources } });
      body.unshift('dataview');
    }
    const headIds = type.layout === 'note' ? ['featuredRelations'] : ['title', ...(o.description ? ['description'] : []), 'featuredRelations'];
    const blocks: J[] = [
      { id, childrenIds: ['header', ...body], smartblock: {} },
      { id: 'header', childrenIds: headIds, layout: { style: 'Header' }, restrictions: { edit: true, remove: true, drag: true, dropOn: true } },
      ...(type.layout === 'note' ? [] : [{ id: 'title', fields: { _detailsKey: ['name', 'done'] }, childrenIds: [], text: { text: name, style: 'Title', marks: { marks: [] } } }]),
      ...(o.description && type.layout !== 'note' ? [{ id: 'description', fields: { _detailsKey: 'description' }, childrenIds: [], text: { text: o.description, style: 'Description', marks: { marks: [] } } }] : []),
      { id: 'featuredRelations', childrenIds: [], featuredRelations: {} },
      ...list,
    ];
    if (o.isTemplate) snapshot('templates', id, 'Template', ['ot-template', `ot-${key}`], { ...details, targetObjectType: tid(type.id) }, blocks, more);
    else {
      const tpl = oid(o.templateId);
      snapshot('objects', id, 'Page', [`ot-${key}`], { ...details, type: tid(type.id), ...(tpl ? { sourceObject: tpl } : {}) }, blocks, more);
    }
  }

  // ---- types
  for (const t of data.types) {
    // (Anytype has no maps: the type goes only where there are some.)
    if (t.system && t.layout === 'map' && !objects.some((o) => o.typeId === t.id)) continue;
    const key = typeKey(t);
    const tpl = data.objects.find((o) => o.isTemplate && o.typeId === t.id && o.relations.__defaultTemplate);
    snapshot('types', `type-${key}`, 'STType', ['ot-objectType'], {
      name: t.name,
      pluralName: t.pluralName,
      iconEmoji: t.icon,
      uniqueKey: `ot-${key}`,
      layout: 4,
      resolvedLayout: 4,
      recommendedLayout: LAYOUT[t.layout],
      recommendedRelations: t.relationKeys.flatMap((k) => (anyKey(k) ? [`rel-${anyKey(k)}`] : [])),
      createdDate: sec(t.createdAt),
      lastModifiedDate: sec(t.updatedAt),
      ...(t.system && t.layout !== 'map' ? { sourceObject: `_ot${key}` } : {}),
      ...(tpl ? { defaultTemplateId: oid(tpl.id) } : {}),
    }, undefined, { key });
  }

  // ---- properties and their options
  for (const r of data.relations) {
    if (r.key.startsWith('__') || (r.system && !used.has(r.key))) continue;
    const key = keyOf(r);
    if (SYSTEM_FORMAT[key] !== undefined && r.system) continue;
    if (r.format === 'progress') notes.add(tx('數字條的屬性改為數字'));
    snapshot('relations', `rel-${key}`, 'STRelation', ['ot-relation'], {
      name: r.name,
      relationKey: key,
      uniqueKey: `rel-${key}`,
      relationFormat: FORMAT[r.format],
      relationMaxCount: r.format === 'tag' || r.format === 'object' ? 0 : 1,
      layout: 5,
      resolvedLayout: 5,
      createdDate: sec(r.createdAt),
      lastModifiedDate: sec(r.updatedAt),
      ...(r.objectTypes?.length ? { relationFormatObjectTypes: r.objectTypes.flatMap((t) => tid(t) ?? []) } : {}),
      ...(r.system && BUNDLED_REL[r.key] ? { sourceObject: `_br${key}` } : {}),
    }, undefined, { key });
    r.options.forEach((o, i) => {
      const oKey = optId(o.id);
      snapshot('relationsOptions', oKey, 'STRelationOption', ['ot-relationOption'], {
        name: o.label,
        relationKey: key,
        uniqueKey: `opt-${oKey}`,
        relationOptionColor: (o.color ?? 'grey') as OptionColor,
        orderId: String(i).padStart(4, '0'),
        layout: 13,
        resolvedLayout: 13,
      }, undefined, { key: oKey });
    });
  }

  // ---- files
  const spacePicture = space.icon.startsWith('file:') ? fid(space.icon.slice(5)) : undefined;
  const names = new Set<string>();
  for (const [eyes, id] of fileIds) {
    const f = fileById.get(eyes)!;
    const ext = extension(f.name);
    const stem = (ext ? f.name.slice(0, -ext.length - 1) : f.name) || 'file';
    const safe = stem.replace(/[^\p{L}\p{N}_-]+/gu, '_').slice(0, 60);
    let name = `${safe}${ext ? `.${ext}` : ''}`;
    for (let n = 1; names.has(name.toLowerCase()); n++) name = `${safe}_${n}${ext ? `.${ext}` : ''}`;
    names.add(name.toLowerCase());
    outFiles.push({ path: `files/${name}`, id: eyes });
    const kind = kindOf(f.mime);
    const [type, layout] = ({ Image: ['image', 8], Video: ['video', 16], Audio: ['audio', 15], PDF: ['file', 20], File: ['file', 6] } as const)[kind];
    snapshot('filesObjects', id, 'FileObject', [`ot-${type}`], { name: stem, fileExt: ext, fileMimeType: f.mime, sizeInBytes: f.size, source: `files/${name}`, layout, resolvedLayout: layout, createdDate: sec(f.createdAt), lastModifiedDate: sec(f.updatedAt) });
  }

  // ---- the sidebar
  const SPECIAL: Partial<Record<string, string>> = { favorites: 'favorite', recent: 'recent', sets: 'set', collections: 'collection' };
  const wid = `widgets-${hashOf(space.id)}`;
  const widgets = [...data.widgets].sort((a, b) => a.order - b.order).flatMap((w, i) => {
    const target = SPECIAL[w.kind] ?? (w.kind === 'object' ? oid(w.targetId) : w.kind === 'type' ? tid(w.targetId) : undefined);
    if (!target) return [];
    const layout = { link: 'Link', tree: 'Tree', compact: 'CompactList', list: 'List' }[w.layout];
    return [
      { id: `widget${i}`, childrenIds: [`widget${i}link`], widget: { layout, limit: w.limit } },
      { id: `widget${i}link`, childrenIds: [], link: { targetBlockId: target, style: 'Page', iconSize: 'SizeNone', cardStyle: 'Text', description: 'None' } },
    ];
  });
  snapshot('', wid, 'Widget', ['ot-dashboard'], { layout: 0 }, [{ id: wid, childrenIds: widgets.filter((b) => 'widget' in b).map((b) => b.id), smartblock: {} }, ...widgets]);
  snapshot('', `workspace-${hashOf(space.id)}`, 'Workspace', ['ot-space'], { name: space.name, layout: 10, resolvedLayout: 10, ...(spacePicture ? { iconImage: spacePicture } : space.icon && !space.icon.startsWith('file:') ? { iconEmoji: space.icon } : {}), createdDate: sec(space.createdAt), lastModifiedDate: sec(space.updatedAt) });
  return { texts, files: outFiles, notes: notes.list() };
}
