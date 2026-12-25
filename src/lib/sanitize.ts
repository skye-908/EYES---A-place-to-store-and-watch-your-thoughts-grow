// Inline rich text is stored as a tiny, allowlisted subset of HTML.
// Anything else (scripts, styles, event handlers, unknown tags) is removed.

const ALLOWED: Record<string, string[]> = {
  B: [],
  STRONG: [],
  I: [],
  EM: [],
  U: [],
  S: [],
  STRIKE: [],
  CODE: [],
  KBD: [],
  A: ['href'],
  SPAN: ['data-mention', 'data-smart', 'data-later', 'class', 'data-color', 'data-bg'],
  BR: [],
};

const RENAME: Record<string, string> = { STRONG: 'b', EM: 'i', STRIKE: 's' };

/** Colours an inline span may carry (the option palette). */
const COLORS = new Set(['grey', 'yellow', 'orange', 'red', 'pink', 'purple', 'blue', 'ice', 'teal', 'lime']);

function safeHref(href: string): string | null {
  const v = href.trim();
  if (/^(https?:|mailto:|tel:)/i.test(v)) return v;
  return null;
}

function cleanNode(node: Node, out: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) return out.createTextNode(node.textContent ?? '');
  if (node.nodeType !== Node.ELEMENT_NODE) return null;
  const el = node as Element;
  const tag = el.tagName.toUpperCase();
  const children = Array.from(el.childNodes)
    .map((c) => cleanNode(c, out))
    .filter((c): c is Node => c !== null);

  if (!(tag in ALLOWED)) {
    // Unwrap unknown elements but keep their text; drop dangerous ones entirely.
    if (['SCRIPT', 'STYLE', 'IFRAME', 'OBJECT', 'EMBED', 'TEMPLATE'].includes(tag)) return null;
    const frag = out.createDocumentFragment();
    if (tag === 'DIV' || tag === 'P') {
      // contentEditable may wrap lines in divs; keep them as line breaks.
      if (frag.childNodes.length === 0 && el.previousSibling) frag.appendChild(out.createElement('br'));
    }
    children.forEach((c) => frag.appendChild(c));
    return frag;
  }

  const copy = out.createElement(RENAME[tag] ?? tag.toLowerCase());
  for (const attr of ALLOWED[tag]) {
    const v = el.getAttribute(attr);
    if (v == null) continue;
    if (attr === 'href') {
      const href = safeHref(v);
      if (href) copy.setAttribute('href', href);
    } else if (attr === 'class') {
      if (v === 'mention') copy.setAttribute('class', 'mention');
    } else if (attr === 'data-mention') {
      if (/^[\w:-]+$/.test(v)) copy.setAttribute('data-mention', v);
    } else if (attr === 'data-smart') {
      // 自動連結: the word itself (its main page is the space's to look up).
      const w = v.trim();
      if (w && w.length <= 40 && !/[<>\n]/.test(w)) copy.setAttribute('data-smart', w);
    } else if (attr === 'data-later') {
      if (/^[\w-]+$/.test(v)) copy.setAttribute('data-later', v);
    } else if (attr === 'data-color' || attr === 'data-bg') {
      if (COLORS.has(v)) copy.setAttribute(attr, v);
    }
  }
  if (tag === 'SPAN' && copy.hasAttribute('data-smart')) copy.setAttribute('class', 'smart');
  const isMention = tag === 'SPAN' && (copy.hasAttribute('data-mention') || copy.hasAttribute('data-smart'));
  if (isMention) {
    copy.removeAttribute('data-color');
    copy.removeAttribute('data-bg');
  }
  if (tag === 'SPAN' && !isMention && !copy.hasAttribute('data-color') && !copy.hasAttribute('data-bg') && !copy.hasAttribute('data-later')) {
    // Plain spans carry no meaning; unwrap them.
    const frag = out.createDocumentFragment();
    children.forEach((c) => frag.appendChild(c));
    return frag;
  }
  if (tag === 'A') {
    copy.setAttribute('target', '_blank');
    copy.setAttribute('rel', 'noopener noreferrer');
  }
  if (isMention) copy.setAttribute('contenteditable', 'false');
  children.forEach((c) => copy.appendChild(c));
  return copy;
}

export function sanitizeInline(html: string): string {
  if (!html) return '';
  const parsed = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html');
  const out = document.implementation.createHTMLDocument('');
  const wrap = out.createElement('div');
  Array.from(parsed.body.childNodes).forEach((n) => {
    const c = cleanNode(n, out);
    if (c) wrap.appendChild(c);
  });
  let result = wrap.innerHTML;
  // A lone trailing <br> is a contentEditable artifact.
  result = result.replace(/(<br>)+$/, '');
  return result;
}

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** Plain text of stored inline HTML (for search, titles, exports). */
export function htmlToText(html: string): string {
  if (!html) return '';
  if (!/[<&\r\0]/.test(html)) return html;
  return quickText(html) ?? parsedText(html);
}

const INLINE_TAG = /<\/?(?:span|a|b|i|u|s|em|strong|code|mark|del)(?:\s+[\w-]+="[^"]*")*\s*>/g;
const ENTITIES: Record<string, string> = { '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"', '&nbsp;': '\u00a0', '&#39;': "'" };

/** The text of HTML as the editor writes it, without a parser (many times faster); null for anything else. */
function quickText(html: string): string | null {
  const bare = html.replace(/<br\s*\/?>/gi, '\n').replace(INLINE_TAG, '');
  if (/[<\r\0]/.test(bare)) return null;
  let known = true;
  const text = bare.replace(/&(?:#?\w+;?)?/g, (m) => {
    if (m === '&') return m;
    if (!(m in ENTITIES)) known = false;
    return ENTITIES[m] ?? m;
  });
  return known ? text : null;
}

export function parsedText(html: string): string {
  const doc = new DOMParser().parseFromString(`<body>${html.replace(/<br\s*\/?>/gi, '\n')}</body>`, 'text/html');
  return doc.body.textContent ?? '';
}

/** The 稍後回來 marks in some HTML, by id, in order. */
export function laterIds(html: string): string[] {
  if (!html.includes('data-later=')) return [];
  return [...new Set([...html.matchAll(/data-later="([\w-]+)"/g)].map((m) => m[1]))];
}

/** The HTML without the 稍後回來 marks (or without one of them); the words stay. */
export function withoutLaterMarks(html: string, id?: string): string {
  if (!html.includes('data-later=')) return html;
  const body = new DOMParser().parseFromString(`<body>${html}</body>`, 'text/html').body;
  for (const el of body.querySelectorAll('[data-later]')) if (!id || el.getAttribute('data-later') === id) el.removeAttribute('data-later');
  return sanitizeInline(body.innerHTML);
}

/** Object ids mentioned inline. */
export function mentionIds(html: string): string[] {
  const ids: string[] = [];
  const re = /data-mention="([\w:-]+)"/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html))) ids.push(m[1]);
  return ids;
}
