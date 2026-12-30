// A small reader of machine-written HTML (Notion's export), which also works in a worker,
// where there is no DOMParser. Tags are taken as they are nested in the file: Notion puts
// blocks inside a <p>, which a browser's parser would pull apart.

export interface El {
  tag: string;
  attrs: Record<string, string>;
  classes: string[];
  children: HNode[];
}
export type HNode = El | string;

export const isEl = (n: HNode): n is El => typeof n !== 'string';

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const RAW = new Set(['style', 'script']);
const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0', hellip: '…', mdash: '—', ndash: '–', copy: '©', middot: '·' };

export function decodeEntities(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (all, e: string) => {
    if (e[0] === '#') {
      const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : all;
    }
    return NAMED[e] ?? all;
  });
}

const ATTR = /([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g;

export function parseHtml(html: string): El {
  const root: El = { tag: '#root', attrs: {}, classes: [], children: [] };
  const open: El[] = [root];
  const TAG = /<!--[\s\S]*?-->|<![^>]*>|<\/([a-zA-Z][\w:-]*)\s*>|<([a-zA-Z][\w:-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/g;
  let at = 0;
  const text = (to: number) => {
    if (to > at) open[open.length - 1].children.push(decodeEntities(html.slice(at, to)));
  };
  for (let m = TAG.exec(html); m; m = TAG.exec(html)) {
    text(m.index);
    at = TAG.lastIndex;
    if (m[1]) {
      const tag = m[1].toLowerCase();
      // Up to the nearest one of that name; a stray end is nothing.
      const i = open.map((e) => e.tag).lastIndexOf(tag);
      if (i > 0) open.length = i;
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      const attrs: Record<string, string> = {};
      const inner = m[3].replace(/\/\s*$/, '');
      for (const a of inner.matchAll(ATTR)) attrs[a[1].toLowerCase()] = decodeEntities(a[2] ?? a[3] ?? a[4] ?? '');
      const el: El = { tag, attrs, classes: (attrs.class ?? '').split(/\s+/).filter(Boolean), children: [] };
      open[open.length - 1].children.push(el);
      if (RAW.has(tag)) {
        const end = html.toLowerCase().indexOf(`</${tag}`, at);
        at = end < 0 ? html.length : html.indexOf('>', end) + 1 || html.length;
        TAG.lastIndex = at;
      } else if (!VOID.has(tag) && !/\/\s*$/.test(m[3])) open.push(el);
    }
  }
  text(html.length);
  return root;
}

export const hasClass = (e: El, c: string): boolean => e.classes.includes(c);
export const childEls = (e: El): El[] => e.children.filter(isEl);

/** The first element under `e` (in the order of the file) that fits. */
export function find(e: El, fits: (x: El) => boolean): El | undefined {
  for (const c of e.children) {
    if (!isEl(c)) continue;
    if (fits(c)) return c;
    const deep = find(c, fits);
    if (deep) return deep;
  }
  return undefined;
}
export function findAll(e: El, fits: (x: El) => boolean, out: El[] = []): El[] {
  for (const c of e.children) {
    if (!isEl(c)) continue;
    if (fits(c)) out.push(c);
    findAll(c, fits, out);
  }
  return out;
}
export const byClass = (c: string) => (e: El) => hasClass(e, c);
export const byTag = (t: string) => (e: El) => e.tag === t;

/** Its text (pictures and formulas' second copy aside). */
export function textOf(n: HNode): string {
  if (!isEl(n)) return n;
  if (n.tag === 'br') return '\n';
  if (n.tag === 'svg' || RAW.has(n.tag)) return '';
  return n.children.map(textOf).join('');
}
