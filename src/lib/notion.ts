// Import what Notion exports ("Markdown & CSV" or "HTML", a .zip) into a space.
//
// The export is one file per page, in folders that follow the pages, with the pictures and
// files beside them. A database is a table (in HTML on its page, else a .csv) and a folder
// with its rows' pages. Here a database becomes a type (its properties) and a set of that
// type, its rows pages of the type, and the pages at the top the sidebar. Notion's sidebar
// itself, a database's other views, comments and formulas are not in its export.
//
// Ids are made from Notion's, so importing a newer export updates the same pages
// (db/notionImport.ts). Like convertAnytype(), this does not touch the database.
import type { Block, EyesFile, EyesObject, ObjectType, Relation, RelationFormat, RelationValue, SelectOption, Space, View, Widget } from '../db/schema';
import { buildRelations, buildTypes, relId, typeId, viewName } from '../db/seed';
import type { Converted, ImportReport, ZipEntry } from './anytype';
import { allBlocks } from './blocks';
import { mimeFromName } from './files';
import { findAll, parseHtml } from './htmlTree';
import { dates, fileProcessor, formatOf, hashOf, hex32, oneDate, oneNumber, type BodyCtx, type Cell, type NotionPage, type Table, type Target } from './notionFormat';
import { readHtmlPage } from './notionHtml';
import { readCsvTable, readMdPage } from './notionMd';
import { tx } from '../i18n';

export interface NotionOptions {
  /** The space to import into (one that has this workspace already), else a new one. */
  spaceId?: string;
  now?: number;
  onProgress?: (done: number, total: number) => void;
}

export const notionObject = (id: string): string => `ntn_${id}`;

const decoder = new TextDecoder();
const dirOf = (p: string) => p.split('/').slice(0, -1).join('/');
const noId = (p: string) => p.replace(/\s+[0-9a-f]{32}(?=\/|$)/gi, '');
const norm = (p: string) => {
  const out: string[] = [];
  for (const part of p.replace(/\\/g, '/').normalize('NFC').split('/')) {
    if (part === '..') out.pop();
    else if (part && part !== '.') out.push(part);
  }
  return out.join('/');
};
const decode = (s: string) => {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
};

/** The EYES ids of the pages that the export's file names tell: whether it was imported before. */
export function notionIdsIn(entries: ZipEntry[]): string[] {
  return [...new Set(entries.filter((e) => /\.(html|md|csv)$/i.test(e.path)).flatMap((e) => hex32(e.path.split('/').pop()!) ?? []))].map(notionObject);
}

interface Db {
  table: Table;
  /** The page (file) its addresses are from. */
  from: string;
  /** The page it is itself. */
  page?: NotionPage;
  members: Member[];
}
interface Member {
  page: NotionPage;
  cells: Map<string, { cell: Cell; from: string }>;
}

export function convertNotion(entries: ZipEntry[], opts: NotionOptions = {}): Converted {
  const t0 = opts.now ?? Date.now();
  const spaceId = opts.spaceId ?? `sp_ntn_${t0.toString(36)}${hashOf(entries.map((e) => e.path).join('|'))}`;
  const counts = new Map<string, number>();
  const note = (text: string, n = 1) => counts.set(text, (counts.get(text) ?? 0) + n);

  // ---- the files
  const all = entries.map((e) => ({ ...e, path: norm(e.path) })).filter((e) => e.path && !/(^|\/)(__MACOSX|\.DS_Store)/.test(e.path) && !e.path.endsWith('/'));
  const isIndex = (p: string) => /(^|\/)index\.html$/i.test(p);
  const read = (e: ZipEntry) => decoder.decode(e.data);
  const pages: NotionPage[] = [];
  const seen = new Set<string>();
  const used = new Set<string>();
  const put = (e: ZipEntry, p: NotionPage | null) => {
    if (!p) return;
    used.add(e.path);
    if (seen.has(p.id)) return;
    seen.add(p.id);
    pages.push(p);
  };
  for (const e of all) if (/\.html?$/i.test(e.path) && !isIndex(e.path)) put(e, readHtmlPage(e.path, read(e)));
  const fromHtml = pages.length > 0;
  const mds = all.filter((e) => /\.md$/i.test(e.path));
  if (mds.length) {
    const paths = new Set(all.map((e) => e.path));
    const folders = new Set(mds.map((e) => dirOf(e.path)));
    for (const e of all) {
      if (!/\.csv$/i.test(e.path)) continue;
      const base = e.path.replace(/(_all)?\.csv$/i, '');
      const whole = /_all\.csv$/i.test(e.path);
      // A .csv somebody attached to a page is a file.
      if (!whole && !hex32(base.split('/').pop()!) && !paths.has(`${base}_all.csv`) && !folders.has(base) && !folders.has(noId(base))) continue;
      used.add(e.path);
      if (!whole && paths.has(`${base}_all.csv`)) continue;
      put(e, readCsvTable(e.path, read(e)));
    }
    const tables = new Map(pages.flatMap((p) => (p.table ? [[p.path, p.table.columns] as const, [noId(p.path), p.table.columns] as const] : [])));
    for (const e of mds) put(e, readMdPage(e.path, read(e), tables.get(dirOf(e.path)) ?? tables.get(noId(dirOf(e.path)))));
  } else if (!fromHtml) {
    for (const e of all) if (/\.csv$/i.test(e.path) && !(!/_all\.csv$/i.test(e.path) && all.some((x) => x.path === e.path.replace(/\.csv$/i, '_all.csv')))) put(e, readCsvTable(e.path, read(e)));
  }
  if (!pages.length) throw new Error(tx('找不到 Notion 匯出的頁面。請在 Notion 選擇匯出，格式選 HTML 或「Markdown & CSV」，再選擇下載的 .zip 檔。'));
  if (!fromHtml) note(tx('Markdown 格式沒有顏色與屬性類型，屬性類型是依內容推測的；用 HTML 格式匯出會更完整'));

  // ---- what an address leads to
  const byPath = new Map<string, NotionPage>();
  const byId = new Map<string, NotionPage>();
  for (const p of pages) {
    byId.set(p.id, p);
    byPath.set(p.path, p);
    if (!byPath.has(noId(p.path))) byPath.set(noId(p.path), p);
  }
  const bins = new Map<string, ZipEntry>();
  for (const e of all) if (!used.has(e.path) && !isIndex(e.path)) bins.set(e.path, e);
  const files = new Map<string, EyesFile>();
  const fileId = (e: ZipEntry): string => {
    const id = `file_ntn_${hashOf(e.path)}`;
    if (!files.has(id)) {
      const name = e.path.split('/').pop()!;
      const data = e.data.buffer.slice(e.data.byteOffset, e.data.byteOffset + e.data.byteLength) as ArrayBuffer;
      files.set(id, { id, spaceId, name, mime: mimeFromName(name), size: data.byteLength, data, createdAt: t0, updatedAt: t0 });
    }
    return id;
  };
  let missing = 0;
  const pageAt = (href: string, from: string): NotionPage | undefined => {
    if (/^https?:/i.test(href)) return /notion\.(so|com|site)\//i.test(href) ? byId.get(hex32(href.replace(/[?#].*$/, '')) ?? '') : undefined;
    const path = decode(href.replace(/[?#].*$/, ''));
    if (!path) return byId.get(hex32(href) ?? '');
    const at = norm(`${dirOf(from)}/${path}`).replace(/(?:_all)?\.(html?|md|csv)$/i, '');
    return byPath.get(at) ?? byId.get(hex32(path.split('/').pop()!) ?? '') ?? byPath.get(noId(at));
  };
  const entryAt = (href: string, from: string): ZipEntry | undefined => {
    const path = decode(href.replace(/[?#].*$/, ''));
    return bins.get(norm(`${dirOf(from)}/${path}`)) ?? bins.get(norm(path));
  };
  const objectOf = (p: NotionPage) => notionObject(p.id);
  const resolve = (href: string, from: string): Target => {
    const h = href.trim();
    if (!h) return null;
    if (/^(mailto|tel):/i.test(h)) return { url: h };
    // (An attached .csv or .md is no page.)
    const e = /^[a-z][a-z0-9+.-]*:/i.test(h) ? undefined : entryAt(h, from);
    if (e) return { file: fileId(e), mime: mimeFromName(e.path) };
    const p = pageAt(h, from);
    if (p) return { page: objectOf(p) };
    if (/^https?:/i.test(h)) return { url: h };
    if (/^[^#?]/.test(h) && !/^[a-z][a-z0-9+.-]*:/i.test(h) && !/\.(html?|md)([?#].*)?$/i.test(h)) missing++;
    return null;
  };

  // ---- the databases, and which one each page is a row of
  const parentOf = (p: NotionPage): NotionPage | undefined => {
    for (let d = dirOf(p.path); d; d = dirOf(d)) {
      const up = byPath.get(d);
      if (up && up !== p) return up;
    }
    return undefined;
  };
  const dbs = new Map<string, Db>();
  const alias = new Map<string, string>();
  const rowOf = new Map<NotionPage, Db>();
  const claim = (table: Table, from: string, page?: NotionPage) => {
    const db: Db = { table, from, page, members: [] };
    dbs.set(table.id, db);
    const taken = new Set<NotionPage>();
    const folder = page && [page.path, noId(page.path)];
    const here = folder ? pages.filter((p) => !p.table && folder.includes(dirOf(p.path))) : [];
    const byTitle = new Map<string, NotionPage[]>();
    for (const p of here) byTitle.set(p.title, [...(byTitle.get(p.title) ?? []), p]);
    table.rows.forEach((r, i) => {
      let p = r.ref ? pageAt(r.ref, from) : undefined;
      if (!p) p = byTitle.get(r.title)?.find((x) => !taken.has(x));
      if (p && (p.table || rowOf.has(p) || taken.has(p))) p = undefined;
      // A row that was exported without a page of its own.
      p ??= { path: `${from}#${table.id}/${i}`, id: hex32(r.ref ?? '') ?? hashOf(`${table.id}/${r.title}/${i}`), title: r.title, icon: '', cover: '', description: '', cells: new Map(), types: new Map(), inline: [], body: () => [] };
      if (!r.title && !p.title && ![...r.cells.values()].some((c) => c.text || c.options || c.refs)) return;
      taken.add(p);
      const cells = new Map([...r.cells].map(([k, cell]) => [k, { cell, from }]));
      for (const [k, cell] of p.cells) cells.set(k, { cell, from: p.path });
      db.members.push({ page: p, cells });
    });
    for (const p of here) if (!taken.has(p) && !rowOf.has(p)) db.members.push({ page: p, cells: new Map([...p.cells].map(([k, cell]) => [k, { cell, from: p.path }])) });
    for (const m of db.members) rowOf.set(m.page, db);
    return db;
  };
  for (const p of pages) if (p.table) claim(p.table, p.path, p);
  // Those standing in a page's text: first the ones whose rows lie in their own folder, then
  // the rest, which may be views of a database that is somewhere else.
  const inline = pages.flatMap((p) => p.inline.map((table) => ({ table, from: p.path })));
  const own = (x: (typeof inline)[number]) => {
    const title = x.table.title.replace(/[/\\:*?"<>|]+/g, ' ').trim();
    return x.table.rows.some((r) => {
      const p = r.ref && pageAt(r.ref, x.from);
      const folder = p ? noId(dirOf(p.path)).split('/').pop()! : '';
      // (Long names are cut in the export.)
      return !!folder && title.startsWith(folder) && noId(dirOf(dirOf((p as NotionPage).path))) === noId(x.from.replace(/\.html$/i, ''));
    });
  };
  for (const x of [...inline.filter(own), ...inline.filter((x) => !own(x))]) {
    if (dbs.has(x.table.id)) continue;
    const of = new Map<string, number>();
    for (const r of x.table.rows) {
      const p = r.ref && pageAt(r.ref, x.from);
      const d = p && rowOf.get(p);
      if (d) of.set(d.table.id, (of.get(d.table.id) ?? 0) + 1);
    }
    const top = [...of].sort((a, b) => b[1] - a[1])[0];
    const same = x.table.rows.length ? undefined : [...dbs.values()].find((d) => d.table.title === x.table.title && x.table.title);
    if (top && top[1] * 2 >= x.table.rows.length) alias.set(x.table.id, top[0]);
    else if (same) alias.set(x.table.id, same.table.id);
    else claim(x.table, x.from);
  }
  const setOf = (id: string) => (dbs.has(id) ? notionObject(id) : alias.has(id) ? notionObject(alias.get(id)!) : null);

  // ---- types and properties
  const relations = buildRelations(spaceId, t0).map((r) => ({ ...r, options: r.options.map((o, i) => ({ ...o, id: `opt_${spaceId}_${r.key}_${i}` })) }));
  const types = buildTypes(spaceId, t0);
  const pageType = typeId(spaceId, 'page');
  const setType = typeId(spaceId, 'set');
  const objects: EyesObject[] = [];
  let order = 0;
  const base = (id: string, type: string, p: { title: string; icon?: string; cover?: string; description?: string; path: string }): EyesObject => {
    const pic = (href: string | undefined) => {
      const e = href && !/^https?:/i.test(href) ? entryAt(href, p.path) : undefined;
      return e && fileProcessor(mimeFromName(e.path)) === 'image' ? `file:${fileId(e)}` : '';
    };
    const icon = p.icon ?? '';
    const cover = pic(p.cover);
    if (p.cover && !cover) note(tx('Notion 圖庫或網路上的封面不在匯出檔中'));
    const at = t0 + order++;
    return {
      id,
      spaceId,
      typeId: type,
      name: p.title,
      icon: /[./]/.test(icon) || icon.length > 16 ? pic(icon) : icon,
      cover,
      description: p.description ?? '',
      blocks: [],
      relations: {},
      extraRelationKeys: [],
      featuredKeys: ['type'],
      isFavorite: false,
      isArchived: false,
      links: [],
      createdAt: at,
      updatedAt: t0,
      lastOpenedAt: 0,
    };
  };

  const total = pages.length + 1;
  let done = 0;
  const tick = () => opts.onProgress?.(Math.min(total, ++done), total);

  const bodyOf = (p: NotionPage, id: string): Block[] => {
    let n = 0;
    const ids = new Set<string>();
    const ctx: BodyCtx = {
      notionId: p.id,
      pageId: id,
      resolve: (href) => resolve(href, p.path),
      table: setOf,
      blockId: (nid) => {
        const hex = nid && hex32(nid);
        let bid = hex ? `b_ntn_${hex}` : `b_ntn_${p.id}_${n++}`;
        while (ids.has(bid)) bid = `b_ntn_${p.id}_${n++}`;
        ids.add(bid);
        return bid;
      },
      note,
    };
    return p.body(ctx);
  };

  const makePage = (p: NotionPage, type: string): EyesObject => {
    const o = base(objectOf(p), type, p);
    o.blocks = bodyOf(p, o.id);
    objects.push(o);
    tick();
    return o;
  };

  for (const db of dbs.values()) {
    const { table } = db;
    const tid = typeId(spaceId, `ntn_${table.id}`);
    const title = db.page?.title || table.title || tx('未命名的資料庫');
    // The table's columns, then those only its pages have (hidden in the table).
    const names = [...new Set([...table.columns.map((c) => c.name), ...db.members.flatMap((m) => [...m.page.types.keys()])])];
    const keys: string[] = [];
    const columns: string[] = [];
    const set: ((o: EyesObject, m: Member, extra: Block[]) => void)[] = [];
    let board = '';
    for (const name of names) {
      const cells = db.members.flatMap((m) => m.cells.get(name)?.cell ?? []);
      let type = db.members.map((m) => m.page.types.get(name)).find(Boolean) ?? table.columns.find((c) => c.name === name)?.type;
      if (!type && /^(created( time)?|date created|建立時間|建立日期)$/i.test(name)) type = 'created_time';
      if (!type && /^(last edited( time)?|updated( at)?|上次編輯時間|最後編輯時間|修改時間)$/i.test(name)) type = 'last_edited_time';
      const format = formatOf(type, cells);
      if (type === 'formula' || type === 'rollup') note(tx('公式與彙總改為目前的值，不會再自動計算'));
      if (format === 'skip') {
        if (type === 'button') continue;
        const field = type === 'created_time' ? 'createdAt' : 'updatedAt';
        columns.push(field);
        set.push((o, m) => {
          const d = oneDate(m.cells.get(name)?.cell.text ?? '');
          if (d) o[field] = d;
        });
        continue;
      }
      const key = `ntn_${hashOf(`${table.id}|${name}`)}`;
      const options = new Map<string, SelectOption>();
      const rel: Relation = { id: relId(spaceId, key), spaceId, key, name, format: format as RelationFormat, options: [], createdAt: t0 + relations.length, updatedAt: t0 };
      relations.push(rel);
      keys.push(key);
      columns.push(key);
      const optionId = (o: { label: string; color?: SelectOption['color'] }) => {
        const cur = options.get(o.label);
        if (cur) {
          if (o.color && cur.color === 'grey') cur.color = o.color;
          return cur.id;
        }
        const made: SelectOption = { id: `opt_ntn_${hashOf(`${key}|${o.label}`)}`, label: o.label, color: o.color ?? 'grey' };
        options.set(o.label, made);
        rel.options.push(made);
        return made.id;
      };
      if (type === 'status' || (!board && format === 'select' && /^(status|狀態)$/i.test(name))) board = key;
      const range = format === 'date' && cells.some((c) => dates(c.text)?.[1]);
      const endKey = `${key}_end`;
      if (range) {
        relations.push({ ...rel, id: relId(spaceId, endKey), key: endKey, name: tx('{0}（結束）', name), options: [], createdAt: t0 + relations.length });
        keys.push(endKey);
        columns.push(endKey);
      }
      set.push((o, m, extra) => {
        const got = m.cells.get(name);
        if (!got) return;
        const { cell, from } = got;
        const words = cell.options ?? (cell.text && (format === 'select' || format === 'tag') ? [{ label: cell.text }] : []);
        let v: RelationValue = null;
        switch (format) {
          case 'checkbox':
            v = cell.checked ?? /^(yes|true|✓)$/i.test(cell.text);
            break;
          case 'select':
            v = words[0] ? optionId(words[0]) : null;
            break;
          case 'tag':
            v = words.length ? words.map(optionId) : null;
            break;
          case 'number':
            v = cell.text ? oneNumber(cell.text) : null;
            break;
          case 'date': {
            const d = dates(cell.text);
            v = d?.[0] ?? null;
            if (range && d?.[1]) o.relations[endKey] = d[1];
            break;
          }
          case 'object': {
            const to = (cell.refs ?? []).flatMap((h) => pageAt(h, from) ?? []);
            if (to.length < (cell.refs?.length ?? 0)) note(tx('關聯的頁面不在匯出檔中'), (cell.refs?.length ?? 0) - to.length);
            v = to.length ? [...new Set(to.map(objectOf))] : null;
            break;
          }
          default:
            v = (cell.text || (cell.checked === undefined ? '' : cell.checked ? '✓' : '')).trim() || null;
        }
        // Pictures and files kept in a property stand at the top of the page.
        for (const h of cell.files ?? []) {
          const to = resolve(h, from);
          if (to && 'file' in to) extra.push({ id: `b_ntn_${m.page.id}_f${extra.length}`, type: 'file', text: '', fileId: to.file, processor: fileProcessor(to.mime) });
          else if (to && 'url' in to) extra.push({ id: `b_ntn_${m.page.id}_f${extra.length}`, type: 'bookmark', text: '', url: to.url });
        }
        if (v !== null) o.relations[key] = v;
      });
    }
    const icon = db.page?.icon || table.icon;
    const type: ObjectType = {
      id: tid,
      spaceId,
      name: title,
      pluralName: title,
      icon: icon && !/[./]/.test(icon) && icon.length <= 16 ? icon : '🗃️',
      layout: 'basic',
      relationKeys: keys,
      createdAt: t0 + types.length,
      updatedAt: t0,
    };
    types.push(type);

    const s = base(notionObject(table.id), setType, db.page ? { ...db.page, title } : { title, icon: table.icon, path: db.from });
    s.setOf = [tid];
    const view = (type: View['type'], more: Partial<View> = {}): View => ({ id: `view_ntn_${table.id}_${type}`, name: viewName(type), type, filters: [], sorts: [{ key: 'createdAt', dir: 'asc' }], columns, ...more });
    s.views = [view('grid'), ...(board ? [view('kanban', { groupBy: board, columns: columns.filter((c) => c !== board).slice(0, 4) })] : [])];
    s.activeViewId = s.views[0].id;
    objects.push(s);
    if (db.page) tick();

    for (const m of db.members) {
      const o = makePage(m.page, tid);
      const extra: Block[] = [];
      for (const f of set) f(o, m, extra);
      o.featuredKeys = ['type', ...keys.filter((k) => o.relations[k] !== undefined).slice(0, 6)];
      o.blocks = [...extra, ...o.blocks];
      if (!o.blocks.length) o.blocks = [{ id: `b_ntn_${m.page.id}_0`, type: 'text', text: '' }];
    }
  }
  if (dbs.size) note(tx('資料庫的其他檢視與篩選不在 Notion 的匯出檔中，只建立表格（有「狀態」時加上看板）'), dbs.size);
  for (const p of pages) if (!p.table && !rowOf.has(p)) makePage(p, pageType);

  // ---- the tree: a page inside another is linked from it, and those at the top are the sidebar
  const made = new Map(objects.map((o) => [o.id, o]));
  const roots: NotionPage[] = [];
  for (const p of pages) {
    const up = rowOf.has(p) ? undefined : parentOf(p);
    if (!up) {
      if (!rowOf.has(p)) roots.push(p);
      continue;
    }
    const holder = made.get(objectOf(up));
    if (!holder || up.table) continue;
    const id = objectOf(p);
    const linked = allBlocks(holder.blocks).some((b) => b.targetId === id || b.text.includes(`data-mention="${id}"`));
    if (!linked) holder.blocks.push({ id: `b_ntn_${up.id}_c${p.id}`, type: p.table ? 'set' : 'link', text: '', targetId: id });
  }
  for (const o of objects) if (!o.blocks.length && !o.setOf) o.blocks = [{ id: `b_${o.id}_0`, type: 'text', text: '' }];

  // In the order of the export's list of pages, where there is one.
  const place = new Map<string, number>();
  for (const e of all.filter((x) => isIndex(x.path)))
    for (const a of findAll(parseHtml(read(e)), (x) => x.tag === 'a' && !!x.attrs.href)) {
      const p = pageAt(a.attrs.href, e.path);
      if (p && !place.has(p.id)) place.set(p.id, place.size);
    }
  const at = (p: NotionPage) => place.get(p.id) ?? 1e9;
  roots.sort((a, b) => at(a) - at(b) || a.path.localeCompare(b.path));
  const widgets: Widget[] = roots.slice(0, 30).map((p, i) => {
    const o = made.get(objectOf(p))!;
    const layout: Widget['layout'] = p.table ? 'list' : allBlocks(o.blocks).some((b) => b.targetId) ? 'tree' : 'link';
    return { id: `w_${spaceId}_ntn_${p.id}`, spaceId, kind: 'object', targetId: o.id, layout, limit: 6, order: i, collapsed: layout !== 'link', updatedAt: t0 };
  });
  widgets.push({ id: `w_${spaceId}_recent`, spaceId, kind: 'recent', layout: 'compact', limit: 6, order: widgets.length, updatedAt: t0 });
  if (roots.length > 30) note(tx('最上層的頁面超過 30 個，其餘沒有放進側邊欄'), roots.length - 30);

  const name = (roots.length === 1 && roots[0].title) || 'Notion';
  const space: Space = { id: spaceId, name, icon: '', createdAt: t0, updatedAt: t0 };
  tick();
  const fileList = [...files.values()];
  const report: ImportReport = {
    spaceName: name,
    objects: objects.length,
    sets: dbs.size,
    collections: 0,
    inlineViews: objects.reduce((n, o) => n + allBlocks(o.blocks).filter((b) => b.type === 'set').length, 0),
    types: dbs.size,
    relations: relations.filter((r) => !r.system).length,
    files: fileList.length,
    filesBytes: fileList.reduce((n, f) => n + f.size, 0),
    missingFiles: missing,
    notes: [...counts].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count),
  };
  return { space, types, relations, objects, widgets, files: fileList, report };
}

