// Pages of a Notion export in HTML: the format that keeps the most (what kind each
// property is, colours, toggles, callouts, columns).
import type { Block, OptionColor } from '../db/schema';
import { CODE_EMBEDS, embedFrame } from './embeds';
import { mimeFromName } from './files';
import { byClass, byTag, childEls, find, findAll, hasClass, isEl, parseHtml, textOf, type El, type HNode } from './htmlTree';
import { COLORS, extOf, fileProcessor, hashOf, hex32, type BodyCtx, type Cell, type Column, type NotionPage, type Row, type Table } from './notionFormat';
import { escapeHtml } from './sanitize';
import { tx } from '../i18n';

const clean = (s: string) => s.replace(/\s+/g, ' ').trim();
const colorIn = (classes: string[], prefix: string): { color?: OptionColor; bg?: OptionColor } => {
  for (const c of classes) {
    if (!c.startsWith(prefix)) continue;
    const name = c.slice(prefix.length);
    const hit = COLORS[name.replace(/_background$/, '')];
    if (hit && !/^default/.test(name)) return name.endsWith('_background') ? { bg: hit } : { color: hit };
  }
  return {};
};

/** An emoji, or the address of a picture kept in the export. */
function iconOf(holder: El | undefined): string {
  if (!holder) return '';
  const img = holder.tag === 'img' ? holder : find(holder, byTag('img'));
  if (img) return img.attrs.src ?? '';
  const t = clean(textOf(holder));
  return t.length <= 16 ? t : '';
}

function cellOf(td: El): Cell {
  const box = find(td, byClass('checkbox'));
  if (box) return { text: '', checked: hasClass(box, 'checkbox-on') };
  const chosen = findAll(td, (e) => hasClass(e, 'selected-value') || hasClass(e, 'status-value'));
  if (chosen.length) {
    const options = chosen.map((e) => ({ label: clean(textOf(e)), color: COLORS[e.classes.find((c) => c.startsWith('select-value-color-'))?.slice(19) ?? ''] })).filter((o) => o.label);
    return { text: options.map((o) => o.label).join(', '), options };
  }
  const users = findAll(td, byClass('user'));
  if (users.length) {
    const options = users.map((u) => ({ label: clean(textOf(u)).replace(/^@/, '') })).filter((o) => o.label);
    return { text: options.map((o) => o.label).join(', '), options };
  }
  const text = textOf(td).replace(/\u00a0/g, ' ').trim();
  const links = findAll(td, byTag('a')).map((a) => a.attrs.href ?? '').filter(Boolean);
  const imgs = findAll(td, byTag('img')).filter((i) => !hasClass(i, 'icon')).map((i) => i.attrs.src ?? '').filter(Boolean);
  const inside = links.filter((h) => !/^[a-z]+:/i.test(h) || (/notion\.(so|com|site)\//.test(h) && !!hex32(h)));
  const refs = inside.filter((h) => /^https?:/i.test(h) || /\.(html|md|csv)([#?].*)?$/i.test(h));
  const files = [...inside.filter((h) => !refs.includes(h)), ...imgs].filter((h, i, all) => all.indexOf(h) === i);
  return { text, ...(refs.length ? { refs } : {}), ...(files.length ? { files } : {}) };
}

/** The kind by the icon of an older export's column ("typesDate"…). */
const ICON_TYPE: Record<string, string> = {
  typesDate: 'date', typesNumber: 'number', typesCheckbox: 'checkbox', typesSelect: 'select', typesMultipleSelect: 'multi_select', typesUrl: 'url', typesEmail: 'email',
  typesPhoneNumber: 'phone_number', typesPerson: 'person', typesFile: 'file', typesText: 'text', typesTitle: 'title', typesCreatedAt: 'created_time', typesCreatedBy: 'created_by',
  typesFormula: 'formula', typesRelation: 'relation', typesRollup: 'rollup', typesStatus: 'status',
};

const isTable = byClass('collection-content');

function tableOf(holder: El, base: { id: string; title: string; icon: string; description: string }): Table | undefined {
  const table = holder.tag === 'table' ? holder : find(holder, byTag('table'));
  if (!table) return undefined;
  const heads = findAll(table, byTag('th'));
  const columns: Column[] = heads.map((th) => {
    const svg = find(th, byTag('svg'));
    return { name: clean(textOf(th)), type: ICON_TYPE[svg?.classes[0] ?? ''] };
  });
  const bodyRows = findAll(table, byTag('tr')).filter((tr) => childEls(tr).some((c) => c.tag === 'td'));
  let at = -1;
  const rows: Row[] = bodyRows.map((tr) => {
    const tds = childEls(tr).filter(byTag('td'));
    const t = tds.findIndex((td) => hasClass(td, 'cell-title') || !!find(td, byClass('cell-title')));
    if (t >= 0 && at < 0) at = t;
    const title = tds[at < 0 ? 0 : at];
    const cells = new Map<string, Cell>();
    tds.forEach((td, i) => {
      if (td !== title && columns[i]?.name) cells.set(columns[i].name, cellOf(td));
    });
    const href = title && find(title, byTag('a'))?.attrs.href;
    return { title: title ? clean(textOf(title)) : '', ref: href || tr.attrs.id, cells };
  });
  columns.splice(at < 0 ? 0 : at, 1);
  return { ...base, columns: columns.filter((c) => c.name), rows };
}

export function readHtmlPage(path: string, html: string): NotionPage | null {
  const root = parseHtml(html);
  const article = find(root, byTag('article'));
  if (!article) return null;
  const base = path.replace(/\.html?$/i, '');
  const id = hex32(article.attrs.id ?? '') ?? hex32(base.split('/').pop()!) ?? hashOf(base);
  const header = find(article, byTag('header')) ?? article;
  const h1 = find(header, byClass('page-title'));
  const title = clean(h1 ? textOf(h1) : textOf(find(root, byTag('title')) ?? ''));
  const cells = new Map<string, Cell>();
  const types = new Map<string, string>();
  for (const tr of findAll(header, byClass('property-row'))) {
    const [th, td] = [find(tr, byTag('th')), find(tr, byTag('td'))];
    const name = th ? clean(textOf(th)) : '';
    if (!name || !td) continue;
    cells.set(name, cellOf(td));
    const type = tr.classes.find((c) => c.startsWith('property-row-'))?.slice(13);
    if (type) types.set(name, type);
  }
  const body = find(article, byClass('page-body'));
  const desc = find(header, byClass('page-description'));
  const page: NotionPage = {
    path: base,
    id,
    title,
    icon: iconOf(find(header, byClass('page-header-icon'))),
    cover: find(header, byClass('page-cover-image'))?.attrs.src ?? '',
    description: desc ? clean(textOf(desc)) : '',
    cells,
    types,
    inline: [],
    body: (ctx) => (body ? new Body(ctx).blocks(body.children, 0) : []),
  };
  // A database's own page: nothing but its table.
  const first = body && body.children.filter((n) => isEl(n) || n.trim());
  if (first?.length === 1 && isEl(first[0]) && isTable(first[0]) && !find(first[0], byClass('collection-title')))
    page.table = tableOf(first[0], { id, title, icon: page.icon, description: page.description });
  else if (body) page.inline = findAll(body, isTable).flatMap((e) => inlineTable(e, id) ?? []);
  return page;
}

function inlineTable(e: El, pageId: string): Table | undefined {
  const h = find(e, byClass('collection-title'));
  const icon = h ? iconOf(find(h, byClass('icon'))) : '';
  const title = h ? clean(textOf(h)) : '';
  // (Without an id: by its name and where it is.)
  const id = hex32(e.attrs.id ?? '') ?? hashOf(`${pageId}/${title}`);
  return tableOf(e, { id, title: icon && title.startsWith(icon) ? title.slice(icon.length).trim() : title, icon, description: '' });
}

const BLOCK_TAGS = new Set(['p', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'ul', 'ol', 'li', 'div', 'blockquote', 'figure', 'hr', 'pre', 'table', 'nav', 'details', 'section', 'article', 'aside', 'header', 'dl', 'video', 'audio', 'iframe']);
const isBlock = (n: HNode): n is El => isEl(n) && BLOCK_TAGS.has(n.tag) && !hasClass(n, 'checkbox');
/** Inline wrappers with blocks in them are looked into. */
const holdsBlocks = (n: HNode): boolean => isEl(n) && (BLOCK_TAGS.has(n.tag) || (n.tag === 'span' && n.children.some(holdsBlocks)));

const deg = (indent: number) => (indent ? { indent: Math.min(4, indent) } : {});

class Body {
  constructor(private ctx: BodyCtx) {}

  // -------------------------------------------------------------- text

  private inline(nodes: HNode[]): string {
    return nodes
      .map((n) => this.inlineOne(n))
      .join('')
      .replace(/^(?:\s|<br>)+|(?:\s|<br>)+$/g, '');
  }

  private inlineOne(n: HNode): string {
    if (!isEl(n)) return escapeHtml(n).replace(/\n/g, '<br>');
    const inside = () => n.children.map((c) => this.inlineOne(c)).join('');
    const wrap = (t: string) => {
      const s = inside();
      return s ? `<${t}>${s}</${t}>` : '';
    };
    switch (n.tag) {
      case 'br':
        return '<br>';
      case 'strong':
      case 'b':
        return wrap('b');
      case 'em':
      case 'i':
        return wrap('i');
      case 'del':
      case 's':
        return wrap('s');
      case 'u':
        return wrap('u');
      case 'code':
        return `<code>${escapeHtml(textOf(n))}</code>`;
      case 'svg':
      case 'style':
      case 'script':
      case 'input':
        return '';
      case 'img':
        return hasClass(n, 'icon') ? '' : escapeHtml(n.attrs.alt ?? '');
      case 'a': {
        const label = clean(textOf(n));
        const to = this.ctx.resolve(n.attrs.href ?? '');
        if (!label) return '';
        if (to && 'page' in to) return to.page === this.ctx.pageId ? inside() : `<span data-mention="${escapeHtml(to.page)}" contenteditable="false">${escapeHtml(label)}</span>`;
        if (to && 'url' in to) return `<a href="${escapeHtml(to.url)}">${inside()}</a>`;
        return inside();
      }
      case 'mark':
      case 'span': {
        const c = colorIn(n.classes, 'highlight-');
        const tex = hasClass(n, 'notion-text-equation-token') || find(n, byTag('annotation')) ? find(n, byTag('annotation')) : undefined;
        if (tex) return `<code>${escapeHtml(textOf(tex).trim())}</code>`;
        let s = inside();
        if (!s) return '';
        if (/border-bottom:\s*0\.05em solid/.test(n.attrs.style ?? '')) s = `<u>${s}</u>`;
        if (c.bg) s = `<span data-bg="${c.bg}">${s}</span>`;
        if (c.color) s = `<span data-color="${c.color}">${s}</span>`;
        return s;
      }
      default:
        return inside();
    }
  }

  // -------------------------------------------------------------- blocks

  private make(e: El | null, type: Block['type'], text: string, indent: number, more: Partial<Block> = {}): Block {
    return { id: this.ctx.blockId(e?.attrs.id), type, text, ...deg(indent), ...(e ? colorIn(e.classes, 'block-color-') : {}), ...more };
  }

  /** Blocks of mixed content: what is between blocks becomes text of its own. */
  blocks(nodes: HNode[], indent: number, loose: Block['type'] = 'text'): Block[] {
    const out: Block[] = [];
    let run: HNode[] = [];
    const flush = () => {
      const t = this.inline(run);
      if (t) out.push(this.make(null, loose, t, indent));
      run = [];
    };
    for (const n of nodes) {
      if (isBlock(n)) {
        flush();
        out.push(...this.block(n, indent));
      } else if (isEl(n) && holdsBlocks(n)) {
        flush();
        out.push(...this.blocks(n.children, indent));
      } else run.push(n);
    }
    flush();
    return out;
  }

  /** A block with its own text, and what is nested in it one step in. */
  private withKids(e: El, type: Block['type'], indent: number, more: Partial<Block> = {}, nodes = e.children): Block[] {
    // (Notion wraps a to-do's words and what is under it in one span.)
    const flat = nodes.flatMap((n) => (isEl(n) && n.tag === 'span' && holdsBlocks(n) ? n.children : [n]));
    const at = flat.findIndex(isBlock);
    let own = at < 0 ? flat : flat.slice(0, at);
    let rest = at < 0 ? [] : flat.slice(at);
    let text = this.inline(own);
    // A list item whose words are in a paragraph.
    if (!text && rest.length && isEl(rest[0]) && rest[0].tag === 'p' && type !== 'text') {
      const p = rest[0];
      const cut = p.children.findIndex(isBlock);
      own = cut < 0 ? p.children : p.children.slice(0, cut);
      text = this.inline(own);
      rest = [...(cut < 0 ? [] : p.children.slice(cut)), ...rest.slice(1)];
    }
    return [this.make(e, type, text, indent, more), ...this.blocks(rest, indent + 1)];
  }

  private block(e: El, indent: number): Block[] {
    const { ctx } = this;
    if (hasClass(e, 'callout')) {
      const icon = iconOf(find(e, byClass('icon')));
      // Its icon stands in the first part, its words in the last.
      const parts = childEls(e);
      const body = parts.length > 1 ? parts[parts.length - 1] : e;
      const [first, ...rest] = this.blocks(body.children, 0);
      const plain = first && (first.type === 'text' || /^h[1-3]$/.test(first.type));
      const head = this.make(e, 'callout', plain ? first.text : '', indent, { icon: /^[^\s./]{1,16}$/u.test(icon) ? icon : '💡' });
      return [head, ...(plain ? rest : [first, ...rest]).filter(Boolean).map((b) => ({ ...b, indent: Math.min(4, (b.indent ?? 0) + indent + 1) }))];
    }
    if (isTable(e)) {
      const t = inlineTable(e, ctx.notionId);
      const target = t && ctx.table(t.id);
      return target ? [this.make(e, 'set', '', 0, { targetId: target })] : [];
    }
    switch (e.tag) {
      case 'p':
        return this.withKids(e, 'text', indent);
      case 'h1':
      case 'h2':
      case 'h3':
        return this.withKids(e, e.tag, indent);
      case 'h4':
      case 'h5':
      case 'h6':
        return this.withKids(e, 'h3', indent);
      case 'blockquote':
        return this.withKids(e, 'quote', indent);
      case 'hr':
        return [this.make(e, 'divider', '', 0)];
      case 'nav':
        return [this.make(e, 'toc', '', 0)];
      case 'ul':
      case 'ol':
        return childEls(e).flatMap((li) => (li.tag === 'li' ? this.item(e, li, indent) : this.block(li, indent)));
      case 'li':
        return this.withKids(e, 'bullet', indent);
      case 'details':
        return this.toggle(e, e, indent);
      case 'pre': {
        const code = find(e, byTag('code'));
        const lang = code?.classes.find((c) => c.startsWith('language-'))?.slice(9).toLowerCase() ?? '';
        const text = textOf(code ?? e).replace(/\n$/, '');
        if (CODE_EMBEDS.has(lang)) return [this.make(e, 'embed', escapeHtml(text), indent, { processor: lang })];
        const b = this.make(e, 'code', escapeHtml(text), indent, lang && lang !== 'plain' ? { lang } : {});
        delete b.color;
        delete b.bg;
        return [b];
      }
      case 'table': {
        const trs = findAll(e, byTag('tr'));
        const rows = trs.map((tr) => childEls(tr).filter((c) => c.tag === 'td' || c.tag === 'th').map((c) => this.inline(c.children)));
        if (!rows.length) return [];
        const top = childEls(trs[0]);
        const headerRow = top.length > 0 && top.every((c) => c.tag === 'th' || hasClass(c, 'simple-table-header'));
        return [this.make(e, 'table', '', 0, { rows, ...(headerRow ? { headerRow } : {}) })];
      }
      case 'figure':
        return this.figure(e, indent);
      case 'video':
      case 'audio':
      case 'iframe':
        return this.media(e, e.attrs.src ?? find(e, byTag('source'))?.attrs.src ?? '', '', indent);
      case 'div': {
        if (hasClass(e, 'column-list')) {
          const cols = childEls(e).filter(byClass('column'));
          const columns = cols.map((c) => {
            const inner = this.blocks(c.children, 0).flatMap((b) => (b.type === 'columns' ? (b.columns ?? []).flat() : [b]));
            return inner.length ? inner : [this.make(null, 'text', '', 0)];
          });
          if (columns.length < 2) return columns.flat();
          const widths = cols.map((c) => Number(c.attrs.style?.match(/width:\s*([\d.]+)%/)?.[1]) / 100);
          return [this.make(e, 'columns', '', 0, { columns, ...(widths.every((w) => w > 0) ? { widths: widths.map((w) => Math.round(w * 100) / 100) } : {}) })];
        }
        if (hasClass(e, 'indented')) return this.blocks(e.children, indent);
        if (find(e, byTag('annotation')) && hasClass(e, 'equation')) return this.figure(e, indent);
        return this.blocks(e.children, indent);
      }
      default:
        return this.blocks(e.children, indent);
    }
  }

  private item(list: El, li: El, indent: number): Block[] {
    const from = li.attrs.id ? li : list;
    const styled: El = { ...li, attrs: from.attrs, classes: [...li.classes, ...list.classes.filter((c) => c.startsWith('block-color-'))] };
    if (hasClass(list, 'to-do-list')) {
      const box = find(li, byClass('checkbox'));
      const input = find(li, byTag('input'));
      return this.withKids(styled, 'todo', indent, { checked: box ? hasClass(box, 'checkbox-on') : input?.attrs.checked !== undefined }, li.children.filter((n) => !(isEl(n) && (n === box || n === input))));
    }
    const details = childEls(li).find(byTag('details'));
    if (details) return this.toggle(styled, details, indent);
    return this.withKids(styled, list.tag === 'ol' ? 'numbered' : 'bullet', indent);
  }

  private toggle(e: El, details: El, indent: number): Block[] {
    const summary = childEls(details).find(byTag('summary'));
    const text = summary ? this.inline(summary.children) : '';
    return [this.make(e, 'toggle', text, indent), ...this.blocks(details.children.filter((n) => n !== summary), indent + 1)];
  }

  private figure(e: El, indent: number): Block[] {
    const { ctx } = this;
    const cap = find(e, byTag('figcaption'));
    const caption = cap ? this.inline(cap.children) : '';
    const tex = find(e, byTag('annotation'));
    if (tex) return [this.make(e, 'latex', escapeHtml(textOf(tex).trim()), 0)];
    if (hasClass(e, 'link-to-page')) {
      const a = find(e, byTag('a'));
      const to = ctx.resolve(a?.attrs.href ?? '');
      if (to && 'page' in to) return [this.make(e, 'link', '', indent, { targetId: to.page })];
      const text = a ? this.inline([a]) : this.inline(e.children);
      return text ? [this.make(e, 'text', text, indent)] : [];
    }
    const mark = find(e, byClass('bookmark'));
    if (mark) {
      const to = ctx.resolve(mark.attrs.href ?? '');
      if (to && 'page' in to) return [this.make(e, 'link', '', indent, { targetId: to.page })];
      if (!to || !('url' in to)) return [];
      const part = (c: string) => {
        const x = find(mark, byClass(c));
        return x ? clean(textOf(x)) : '';
      };
      const desc = part('bookmark-description');
      return [this.make(e, 'bookmark', escapeHtml(part('bookmark-title') || to.url), indent, { url: to.url, ...(desc ? { desc: escapeHtml(desc) } : {}) })];
    }
    const img = find(e, byTag('img'));
    if (img && (hasClass(e, 'image') || !find(e, byClass('source')))) {
      const [b] = this.media(e, img.attrs.src ?? '', caption, indent, 'image');
      if (!b) return [];
      const w = (img.attrs.style ?? '').match(/width:\s*([\d.]+)(px|%)/);
      const pct = w ? (w[2] === '%' ? Number(w[1]) : Number(w[1]) / 7.08) : 0;
      if (pct >= 10 && pct < 97) b.width = Math.round(pct);
      return [b];
    }
    const src = find(e, byClass('source'));
    const a = src ? (src.tag === 'a' ? src : find(src, byTag('a'))) : find(e, byTag('a'));
    if (a) return this.media(e, a.attrs.href ?? '', caption, indent);
    return this.blocks(e.children, indent);
  }

  /** A picture, a sound, a film, a file or something of another site, by its address. */
  private media(e: El, href: string, caption: string, indent: number, kind = ''): Block[] {
    const to = this.ctx.resolve(href);
    if (!to) {
      if (href) this.ctx.note(tx('檔案不在匯出檔中'));
      return caption ? [this.make(e, 'text', caption, indent)] : [];
    }
    if ('page' in to) return [this.make(e, 'link', '', indent, { targetId: to.page })];
    if ('file' in to) return [this.make(e, 'file', caption, 0, { fileId: to.file, processor: kind || fileProcessor(to.mime) })];
    const frame = embedFrame(to.url);
    if (frame) return [this.make(e, 'embed', '', 0, { url: to.url, processor: frame.processor })];
    let path = '';
    try {
      path = new URL(to.url).pathname;
    } catch {
      /* not an address: a bookmark of it */
    }
    const k = kind || (extOf(path) ? fileProcessor(mimeFromName(path)) : 'any');
    if (k !== 'any') return [this.make(e, 'file', caption, 0, { url: to.url, processor: k })];
    return [this.make(e, 'bookmark', caption || escapeHtml(to.url), indent, { url: to.url })];
  }
}
