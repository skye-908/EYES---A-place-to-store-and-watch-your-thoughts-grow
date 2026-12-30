// A space laid out as Notion's own "Markdown & CSV" export: a .md per page in folders that
// follow the pages, a .csv per database with its rows' pages in a folder of its name, and the
// pictures and files beside the pages they stand in. Notion reads it through Import › ZIP
// (other apps that read Markdown do too). The other way round is notion.ts.
import type { Block, EyesObject, ObjectType, RelationValue } from '../db/schema';
import { NO_SOURCE } from './anytype';
import { applyView, sourceObjects, type QueryContext } from './query';
import { APP_BLOCKS, Counts, extension, plainName, runsOf, type Exported, type SpaceData } from './exportData';
import { withMapText } from './map';
import { hashOf } from './notionFormat';
import { tx } from '../i18n';

/** 32 hex digits, the same each time (Notion's own, where the page came from there). */
function hexId(id: string): string {
  const own = id.match(/^ntn_([0-9a-f]{32})$/)?.[1];
  if (own) return own;
  let out = '';
  for (let n = 0; out.length < 32; n++) out += [...hashOf(`${n}|${id}`)].map((c) => (parseInt(c, 36) % 16).toString(16)).join('');
  return out.slice(0, 32);
}

const cut = (name: string) => [...(plainName(name) || tx('未命名'))].slice(0, 50).join('').replace(/[. ]+$/, '') || tx('未命名');
const enc = (path: string) => path.split('/').map((p) => encodeURIComponent(p).replace(/[()]/g, (c) => (c === '(' ? '%28' : '%29'))).join('/');
const MONTH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
function dateText(ms: number): string {
  const d = new Date(ms);
  const day = `${MONTH[d.getMonth()]} ${d.getDate()}, ${d.getFullYear()}`;
  const [h, m] = [d.getHours(), d.getMinutes()];
  return h || m ? `${day} ${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}` : day;
}
const csvCell = (s: string) => (/[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
const MAX_DEEP = 5;

interface Place {
  /** Without its ending. */
  path: string;
  kind: 'md' | 'csv';
}

export function exportNotion(data: SpaceData): Exported {
  const notes = new Counts();
  const { types, relations } = data;
  const typeById = new Map(types.map((t) => [t.id, t]));
  const relByKey = new Map(relations.map((r) => [r.key, r]));
  const names = new Map(data.objects.map((o) => [o.id, o.name]));
  const objects = data.objects.filter((o) => !o.isTemplate).map((o) => withMapText(o, (id) => names.get(id)));
  const byId = new Map(objects.map((o) => [o.id, o]));
  const fileById = new Map(data.files.map((f) => [f.id, f]));
  const ctx: QueryContext = { types: typeById, relations: relByKey, objects: byId };
  if (data.objects.length > objects.length) notes.add(tx('範本不會匯出到 Notion'), data.objects.length - objects.length);

  // ---- databases: the types with properties of their own
  const dbKeys = (t: ObjectType): string[] => t.relationKeys.filter((k) => relByKey.has(k) && !k.startsWith('__'));
  const isDb = (t: ObjectType) => t.layout !== 'set' && t.layout !== 'collection' && (t.system ? /:type:(task|person|bookmark)$/.test(t.id) : dbKeys(t).length > 0);
  const members = new Map<string, EyesObject[]>();
  for (const t of types) if (isDb(t)) members.set(t.id, objects.filter((o) => o.typeId === t.id && !o.isHome).sort((a, b) => a.createdAt - b.createdAt));
  for (const [id, list] of members) if (!list.length) members.delete(id);
  /** A set that shows a whole database is that database. */
  const wholeOf = (o: EyesObject): string | undefined =>
    typeById.get(o.typeId)?.layout === 'set' && o.setOf?.length === 1 && members.has(o.setOf[0]) && !(o.views ?? []).some((v) => v.filters.length) && !o.blocks.some((b) => b.text || b.targetId) ? o.setOf[0] : undefined;

  // ---- where everything goes
  const places = new Map<string, Place>();
  const put = (id: string, name: string, dir: string, kind: Place['kind']) => {
    const place: Place = { path: `${dir ? `${dir}/` : ''}${cut(name)} ${hexId(id)}`, kind };
    places.set(id, place);
    return place;
  };
  const nameOf = (o: EyesObject) => o.name || (o.isHome ? tx('首頁') : '');
  const lead = (o: EyesObject): string[] =>
    [...(function* walk(list: Block[]): Generator<string> {
      for (const b of list) {
        if ((b.type === 'link' || b.type === 'set') && b.targetId) yield b.targetId;
        for (const c of b.columns ?? []) yield* walk(c);
      }
    })(o.blocks)];
  // Breadth first, from the sidebar and the home page: a page goes under the first that leads to it.
  const home = objects.find((o) => o.isHome);
  const side = [...data.widgets].sort((a, b) => a.order - b.order).flatMap((w) => (w.kind === 'object' && w.targetId ? [w.targetId] : []));
  const queue: { id: string; dir: string; deep: number }[] = [...side, ...(home ? lead(home) : [])].map((id) => ({ id, dir: '', deep: 0 }));
  const place = (id: string, dir: string, deep: number) => {
    const o = byId.get(id);
    if (!o || o.isHome || places.has(id)) return;
    const whole = wholeOf(o);
    if (whole) {
      const t = places.get(whole) ?? db(whole, o.name, dir, deep);
      places.set(id, t);
      return;
    }
    if (members.has(o.typeId)) {
      if (!places.has(o.typeId)) db(o.typeId, typeById.get(o.typeId)!.pluralName, '', 0);
      return;
    }
    const p = put(id, nameOf(o), deep > MAX_DEEP ? '' : dir, 'md');
    for (const x of lead(o)) queue.push({ id: x, dir: p.path, deep: deep > MAX_DEEP ? 1 : deep + 1 });
  };
  function db(tid: string, name: string, dir: string, deep: number): Place {
    const p = put(tid, name, deep > MAX_DEEP ? '' : dir, 'csv');
    for (const o of members.get(tid)!) {
      const row = put(o.id, nameOf(o), p.path, 'md');
      for (const x of lead(o)) queue.push({ id: x, dir: row.path, deep: deep + 2 });
    }
    return p;
  }
  const drain = () => {
    for (let q = queue.shift(); q; q = queue.shift()) place(q.id, q.dir, q.deep);
  };
  drain();
  // Then what nothing leads to: sets and collections first, as pages may stand in them only.
  const layoutOf = (o: EyesObject) => typeById.get(o.typeId)?.layout;
  for (const o of [...objects].sort((a, b) => Number(layoutOf(b) === 'set' || layoutOf(b) === 'collection') - Number(layoutOf(a) === 'set' || layoutOf(a) === 'collection'))) {
    place(o.id, '', 0);
    drain();
  }
  if (home?.blocks.some((b) => !APP_BLOCKS.has(b.type) && (b.text || b.type !== 'text'))) put(home.id, nameOf(home), '', 'md');

  // ---- links, from one place to another
  const relative = (from: string, to: string): string => {
    const a = from.split('/').slice(0, -1);
    const b = to.split('/');
    let n = 0;
    while (n < a.length && n < b.length - 1 && a[n] === b[n]) n++;
    return enc([...a.slice(n).map(() => '..'), ...b.slice(n)].join('/'));
  };
  const linkTo = (id: string, from: string): string | undefined => {
    const p = places.get(id);
    return p && relative(from, `${p.path}.${p.kind}`);
  };
  const outFiles: Exported['files'] = [];
  const filePath = new Map<string, string>();
  const fileLink = (id: string, from: string): string | undefined => {
    const f = fileById.get(id);
    if (!f) return undefined;
    if (!filePath.has(id)) {
      const ext = extension(f.name);
      const stem = cut(ext ? f.name.slice(0, -ext.length - 1) : f.name);
      let path = `${from}/${stem}${ext ? `.${ext}` : ''}`;
      for (let n = 1; outFiles.some((x) => x.path === path); n++) path = `${from}/${stem} ${n}${ext ? `.${ext}` : ''}`;
      filePath.set(id, path);
      outFiles.push({ path, id });
    }
    return relative(from, filePath.get(id)!);
  };

  // ---- text
  const esc = (s: string) => s.replace(/([\\`*_~[\]<>$])/g, '\\$1');
  const inline = (html: string, from: string): string => {
    let out = '';
    for (const r of runsOf(html)) {
      const to = r.mention ? linkTo(r.mention, from) : r.href;
      if (r.code) {
        out += `\`${r.text}\``;
        continue;
      }
      // Marks do not hold where they touch a space.
      const [, a, mid, z] = r.text.match(/^(\s*)([\s\S]*?)(\s*)$/)!;
      if (!mid) {
        out += r.text;
        continue;
      }
      let t = esc(mid);
      if (r.s) t = `~~${t}~~`;
      if (r.i) t = `*${t}*`;
      if (r.b) t = `**${t}**`;
      if (to) t = `[${t}](${r.mention ? to : to.replace(/[()\s]/g, encodeURIComponent)})`;
      if (r.color || r.bg || r.u) notes.add(tx('Markdown 沒有文字顏色與底線'));
      out += a + t + z;
    }
    return out;
  };
  const plain = (html: string) => runsOf(html).map((r) => r.text).join('');

  const md = (blocks: Block[], from: string): string => {
    const out: string[] = [];
    let last = '';
    const LIST = new Set(['bullet', 'numbered', 'todo', 'toggle']);
    // Steps in hold only under something that takes them in.
    const open: number[] = [];
    let n: number[] = [];
    const add = (type: string, text: string, deep: number) => {
      const pad = '    '.repeat(deep);
      const body = text.split('\n').map((l) => (l ? pad + l : l)).join('\n');
      out.push(out.length && !(LIST.has(type) && LIST.has(last)) ? `\n${body}` : body);
      last = type;
    };
    const go = (list: Block[], base: number) => {
      for (const b of list) {
        if (APP_BLOCKS.has(b.type)) continue;
        const indent = b.indent ?? 0;
        while (open.length && open[open.length - 1] >= indent) open.pop();
        const deep = base + open.length;
        n = n.slice(0, deep + 1);
        if (b.type !== 'numbered') n[deep] = 0;
        const t = inline(b.text, from);
        const soft = t.replace(/\n/g, `\n${LIST.has(b.type) ? '  ' : ''}`);
        switch (b.type) {
          case 'h1':
          case 'h2':
          case 'h3':
            add(b.type, `${'#'.repeat(Number(b.type[1]))} ${t.replace(/\n/g, ' ')}`, deep);
            break;
          case 'bullet':
          case 'toggle':
            if (b.type === 'toggle') notes.add(tx('折疊列表在 Markdown 裡是一般清單'));
            add(b.type, `- ${soft}`, deep);
            open.push(indent);
            break;
          case 'numbered':
            n[deep] = (n[deep] ?? 0) + 1;
            add(b.type, `${n[deep]}. ${soft}`, deep);
            open.push(indent);
            break;
          case 'todo':
            add(b.type, `- [${b.checked ? 'x' : ' '}] ${soft}`, deep);
            open.push(indent);
            break;
          case 'quote':
            add(b.type, t.split('\n').map((l) => `> ${l}`).join('\n'), deep);
            break;
          case 'callout':
            add(b.type, `<aside>\n${/^\S{1,16}$/.test(b.icon ?? '') ? b.icon : '💡'} ${t}\n\n</aside>`, deep);
            break;
          case 'code':
            add(b.type, `\`\`\`${b.lang ?? ''}\n${plain(b.text)}\n\`\`\``, deep);
            break;
          case 'latex':
            add(b.type, `$$\n${plain(b.text)}\n$$`, deep);
            break;
          case 'divider':
            add(b.type, '---', 0);
            break;
          case 'link':
          case 'set': {
            const o = b.targetId ? byId.get(b.targetId) : undefined;
            const to = b.targetId && linkTo(b.targetId, from);
            if (o && to) add(b.type, `[${esc(nameOf(o) || tx('未命名'))}](${to})`, deep);
            break;
          }
          case 'table': {
            const rows = b.rows ?? [];
            const width = Math.max(0, ...rows.map((r) => r.length));
            if (!width) break;
            const row = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => inline(r[i] ?? '', from).replace(/\|/g, '\\|').replace(/\n/g, '<br>')).join(' | ')} |`;
            const [head, ...rest] = b.headerRow ? rows : [Array<string>(width).fill(''), ...rows];
            add(b.type, [row(head), `| ${Array(width).fill('---').join(' | ')} |`, ...rest.map(row)].join('\n'), 0);
            break;
          }
          case 'columns':
            notes.add(tx('多欄版面改為依序排列'));
            for (const c of b.columns ?? []) {
              open.length = 0;
              go(c, 0);
            }
            break;
          case 'file': {
            const to = b.fileId ? fileLink(b.fileId, from) : b.url;
            if (!to) {
              if (b.fileId) notes.add(tx('檔案不在這台裝置上'));
              if (t) add('text', t, deep);
              break;
            }
            const name = t.replace(/\n/g, ' ') || (b.fileId ? esc(fileById.get(b.fileId)!.name) : to);
            add(b.type, `${b.processor === 'image' ? '!' : ''}[${name}](${to})`, deep);
            break;
          }
          case 'embed':
            if (b.url) add(b.type, `[${b.url}](${b.url})`, deep);
            else add('code', `\`\`\`${b.processor ?? ''}\n${plain(b.text)}\n\`\`\``, deep);
            break;
          case 'bookmark':
            if (b.url) add(b.type, `[${t.replace(/\n/g, ' ') || b.url}](${b.url})`, deep);
            break;
          case 'relation': {
            const r = b.relationKey ? relByKey.get(b.relationKey) : undefined;
            const v = r && host ? valueText(host, r.key, from) : '';
            if (r && v) add('text', `**${esc(r.name)}：** ${v}`, deep);
            break;
          }
          case 'progress':
            add('text', `${t ? tx('{0}：', t) : ''}${b.value ?? b.min ?? 0} / ${b.max ?? 100}`, deep);
            break;
          case 'toc':
            break;
          default:
            if (!t) break;
            // (Words that would read as something else at the start of a line.)
            add('text', t.replace(/^(\s*)([#+-]|\d+\.)(?=\s)/, '$1\\$2'), deep);
        }
      }
    };
    go(blocks, 0);
    return out.join('\n');
  };

  // ---- values
  let host: EyesObject | undefined;
  function valueText(o: EyesObject, key: string, from: string): string {
    const r = relByKey.get(key)!;
    const v: RelationValue = o.relations[key] ?? null;
    if (r.format === 'checkbox') return v ? 'Yes' : 'No';
    if (v === null || v === '') return '';
    const list = Array.isArray(v) ? v : [String(v)];
    switch (r.format) {
      case 'date':
        return typeof v === 'number' ? dateText(v) : '';
      case 'select':
      case 'tag':
        // (A comma parts two options in a .csv.)
        return list.flatMap((id) => r.options.find((x) => x.id === id)?.label.replace(/,\s*/g, '，') ?? []).join(', ');
      case 'object':
        return list
          .flatMap((id) => {
            const x = byId.get(id);
            const to = linkTo(id, from);
            return x && to ? [`${nameOf(x).replace(/[()]/g, ' ')} (${to})`] : [];
          })
          .join(', ');
      default:
        return String(v);
    }
  }

  // ---- write
  const texts: Exported['texts'] = [];
  const listed = (o: EyesObject): EyesObject[] => {
    if (o.setOf?.includes(NO_SOURCE)) return [];
    const view = o.views?.find((v) => v.id === o.activeViewId) ?? o.views?.[0];
    const src = sourceObjects(o, objects);
    return view ? applyView(src, view, ctx, layoutOf(o) === 'collection') : src;
  };
  for (const o of objects) {
    const p = places.get(o.id);
    if (!p || p.kind === 'csv') continue;
    host = o;
    const keys = members.has(o.typeId) ? columnsOf(o.typeId) : [];
    const props = keys.flatMap((k) => {
      const v = valueText(o, k, p.path).replace(/\n/g, ' ');
      return v ? [`${relByKey.get(k)!.name}: ${v}`] : [];
    });
    const parts = [`# ${(nameOf(o) || tx('未命名')).replace(/\n/g, ' ')}`];
    if (props.length) parts.push(props.join('\n'));
    if (o.cover.startsWith('file:')) {
      const to = fileLink(o.cover.slice(5), p.path);
      if (to) parts.push(`![${tx('封面')}](${to})`);
    }
    if (o.description) parts.push(`> ${o.description.replace(/\n/g, '\n> ')}`);
    const body = md(o.blocks, p.path);
    if (body) parts.push(body);
    const layout = layoutOf(o);
    if (layout === 'set' || layout === 'collection') {
      const all = listed(o).flatMap((x) => {
        const to = linkTo(x.id, p.path);
        return to ? [`- [${esc(nameOf(x) || tx('未命名'))}](${to})`] : [];
      });
      if (all.length) parts.push(all.join('\n'));
      notes.add(tx('有篩選的集合查詢與收藏集改為列出內容的頁面'));
    }
    texts.push({ path: `${p.path}.md`, text: `${parts.join('\n\n')}\n` });
  }
  for (const [tid, list] of members) {
    const p = places.get(tid);
    if (!p) continue;
    const keys = columnsOf(tid);
    const rows = [['Name', ...keys.map((k) => relByKey.get(k)!.name)], ...list.map((o) => [nameOf(o), ...keys.map((k) => valueText(o, k, p.path))])];
    texts.push({ path: `${p.path}.csv`, text: `\uFEFF${rows.map((r) => r.map(csvCell).join(',')).join('\n')}\n` });
  }
  function columnsOf(tid: string): string[] {
    const extra = new Set(members.get(tid)!.flatMap((o) => o.extraRelationKeys));
    return [...new Set([...dbKeys(typeById.get(tid)!), ...extra])].filter((k) => relByKey.has(k) && !relByKey.get(k)!.readonly && !k.startsWith('__'));
  }
  return { texts, files: outFiles, notes: notes.list() };
}
