// The bar over selected text (computers): what the line is, how the words look, their colour
// and background, what the words can do, and the line's whole menu.
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { OPTION_COLORS, type Block, type OptionColor } from '../../db/schema';
import { escapeHtml } from '../../lib/sanitize';
import { Emo, Icon } from '../common';
import { COLOR_NAMES } from '../RelationValue';
import { appPrompt } from '../dialogs';
import { SLASH_ITEMS, TEXTLIKE } from './blockTypes';
import { tx } from '../../i18n';

type Paint = 'data-color' | 'data-bg';
const elementAt = (n: Node): Element | null => (n instanceof Element ? n : n.parentElement);

/** Colour the selected text, or (null) take its colour off. False when nothing is selected. `keep`: it stays selected. */
export function paintSelection(attr: Paint, c: OptionColor | null, keep = false): boolean {
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
  const range = sel.getRangeAt(0);
  const host = elementAt(range.commonAncestorContainer)?.closest<HTMLElement>('.editable');
  if (!host) return false;
  // Inside text of another colour: that is cut in two around the selection, which keeps what
  // else it was (bold in it, say).
  let painted: Element | null = null;
  for (let e = elementAt(range.commonAncestorContainer); e && e !== host; e = e.parentElement) if (e.hasAttribute(attr)) painted = e;
  const within: Element[] = [];
  if (painted) for (let e = elementAt(range.commonAncestorContainer)!; e !== painted; e = e.parentElement!) within.push(e);
  let content: DocumentFragment = range.extractContents();
  const wrap = (shell: Element) => {
    shell.append(content);
    content = document.createDocumentFragment();
    content.append(shell);
  };
  for (const e of within) wrap(e.cloneNode(false) as Element);
  // Drop the same attribute inside the selection, then wrap it once.
  content.querySelectorAll(`[${attr}]`).forEach((n) => n.removeAttribute(attr));
  if (painted) {
    const rest = painted.cloneNode(false) as Element;
    rest.removeAttribute(attr);
    if (rest.attributes.length) wrap(rest);
  }
  if (c) {
    const span = document.createElement('span');
    span.setAttribute(attr, c);
    wrap(span);
  }
  if (painted) {
    range.setEndAfter(painted);
    const tail = range.extractContents();
    range.collapse(false);
    if (tail.textContent) {
      const first = tail.firstChild!;
      range.insertNode(tail);
      range.setStartBefore(first);
      range.collapse(true);
    }
  }
  const [first, last] = [content.firstChild, content.lastChild];
  range.insertNode(content);
  if (painted && !painted.textContent) painted.remove();
  if (first && last) {
    const r = document.createRange();
    r.setStartBefore(first);
    r.setEndAfter(last);
    if (!keep) r.collapse(false);
    sel.removeAllRanges();
    sel.addRange(r);
  }
  host.dispatchEvent(new Event('input', { bubbles: true }));
  return true;
}

interface At {
  /** The middle of the selected text, its top and its bottom. */
  x: number;
  top: number;
  bottom: number;
  rowId?: string;
  color: string | null;
  bg: string | null;
}

export function FormatBar({
  root,
  blockOf,
  onTurn,
  onMenu,
  onSmart,
  onLater,
  onEditAll,
  onWordColor,
}: {
  root: RefObject<HTMLDivElement | null>;
  blockOf: (id: string) => Block | undefined;
  /** What the line is, and its menu (the button pressed, the block). */
  onTurn: (from: Element, id: string) => void;
  onMenu: (from: Element, id: string) => void;
  onSmart: () => void;
  onLater?: () => void;
  onEditAll: () => void;
  onWordColor?: () => void;
}) {
  const [at, setAt] = useState<At | null>(null);
  const [open, setOpen] = useState<Paint | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    if (!at) setOpen(null);
  }, [at]);
  useLayoutEffect(() => {
    if (bar.current) setWidth(bar.current.offsetWidth);
  }, [at]);
  useEffect(() => {
    const onSel = () => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return setAt(null);
      const r = sel.getRangeAt(0);
      const host = elementAt(r.commonAncestorContainer)?.closest('.editable');
      if (!host || host.closest('.editor') !== root.current || host.classList.contains('b-code')) return setAt(null);
      const rect = r.getBoundingClientRect();
      // The colour of what is selected: around it, or all it has in it.
      const colour = (attr: Paint) => {
        const around = elementAt(r.commonAncestorContainer)?.closest(`[${attr}]`);
        const inside = around ? null : r.cloneContents().firstElementChild;
        const only = inside && inside.textContent === r.toString() ? (inside.matches(`[${attr}]`) ? inside : inside.querySelector(`[${attr}]`)) : null;
        return (around ?? only)?.getAttribute(attr) ?? null;
      };
      setAt({
        x: rect.left + rect.width / 2,
        top: rect.top,
        bottom: rect.bottom,
        rowId: host.closest<HTMLElement>('.block-row')?.dataset.rowId,
        color: colour('data-color'),
        bg: colour('data-bg'),
      });
    };
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  }, [root]);
  if (!at) return null;
  const block = at.rowId ? blockOf(at.rowId) : undefined;
  const type = block && TEXTLIKE.includes(block.type) ? SLASH_ITEMS.find((x) => x.type === block.type) : undefined;
  const run = (cmd: string, arg?: string) => document.execCommand(cmd, false, arg);
  const btn = (label: ReactNode, title: string, fn: () => void, cls = '') => (
    <button
      className={`fmt-btn ${cls}`}
      title={title}
      aria-label={title}
      onMouseDown={(e) => {
        e.preventDefault();
        fn();
      }}
    >
      {label}
    </button>
  );
  /** Opens a menu: on the click (the text stays selected). */
  const menuBtn = (label: ReactNode, title: string, fn: (from: Element, id: string) => void, cls: string) =>
    at.rowId && (
      <button className={`fmt-btn ${cls}`} title={title} aria-label={title} aria-haspopup="menu" onMouseDown={(e) => e.preventDefault()} onClick={(e) => fn(e.currentTarget, at.rowId!)}>
        {label}
      </button>
    );
  const palette = (attr: Paint, label: ReactNode, title: string, cls: string) => {
    const now = attr === 'data-color' ? at.color : at.bg;
    const paint = (c: OptionColor | null) => {
      paintSelection(attr, c, true);
      setOpen(null);
    };
    const none = attr === 'data-color' ? tx('預設文字顏色') : tx('無背景');
    return (
      <span className="fmt-group">
        {btn(label, title, () => setOpen(open === attr ? null : attr), `${cls} ${open === attr ? 'on' : ''}`)}
        {open === attr && (
          <div className={`fmt-palette ${at.top > 180 ? 'up' : ''}`} role="group" aria-label={title} onMouseDown={(e) => e.preventDefault()}>
            <div className="menu-header">{title}</div>
            <div className="swatches">
              <button className={`swatch none ${now ? '' : 'on'}`} title={none} aria-label={none} onClick={() => paint(null)} />
              {OPTION_COLORS.map((c) => (
                <button
                  key={c}
                  className={`swatch ${attr === 'data-color' ? 'fg' : 'bg'} c-${c} ${now === c ? 'on' : ''}`}
                  title={COLOR_NAMES[c]}
                  aria-label={attr === 'data-color' ? tx('文字{0}', COLOR_NAMES[c]) : tx('背景{0}', COLOR_NAMES[c])}
                  onClick={() => paint(c)}
                >
                  {attr === 'data-color' ? 'A' : ''}
                </button>
              ))}
            </div>
          </div>
        )}
      </span>
    );
  };
  return (
    <div
      className="format-bar"
      ref={bar}
      role="toolbar"
      aria-label={tx('選取的文字')}
      style={{ left: Math.max(8, Math.min(at.x - width / 2, window.innerWidth - width - 8)), top: at.top > 56 ? at.top - 48 : at.bottom + 8 }}
    >
      {type && menuBtn(<>{type.label} <Icon name="chevron" size={12} /></>, tx('轉換為'), onTurn, 'type-btn')}
      {type && <i className="fmt-sep" />}
      {btn('B', tx('粗體 Ctrl+B'), () => run('bold'), 'b')}
      {btn('I', tx('斜體 Ctrl+I'), () => run('italic'), 'i')}
      {btn('U', tx('底線 Ctrl+U'), () => run('underline'), 'u')}
      {btn('S', tx('刪除線 Ctrl+Shift+S'), () => run('strikeThrough'), 's')}
      {btn('</>', tx('行內程式碼 Ctrl+E'), () => {
        const sel = window.getSelection();
        if (sel) run('insertHTML', `<code>${escapeHtml(sel.toString())}</code>`);
      })}
      {btn('✕', tx('清除格式'), () => run('removeFormat'))}
      <i className="fmt-sep" />
      {palette('data-color', <span className={`fmt-ink ${at.color ? `c-${at.color}` : ''}`}>A</span>, tx('文字顏色'), 'color')}
      {palette('data-bg', <span className={`fmt-ink bg ${at.bg ? `c-${at.bg}` : ''}`}>A</span>, tx('背景顏色'), 'back')}
      <i className="fmt-sep" />
      {btn(<Emo e="🔗" />, tx('連結'), () => {
        // The dialog takes the focus: keep the selection and put it back for the link.
        const sel = window.getSelection();
        const range = sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : null;
        const host = range && elementAt(range.commonAncestorContainer)?.closest<HTMLElement>('.editable');
        void appPrompt(tx('連結網址'), 'https://').then((url) => {
          if (!url || !/^(https?:|mailto:|tel:)/.test(url) || !range || !host) return;
          host.focus();
          const s = window.getSelection();
          s?.removeAllRanges();
          s?.addRange(range);
          run('createLink', url);
          host.dispatchEvent(new Event('input', { bubbles: true }));
        });
      })}
      {btn('⇢', tx('自動連結：前往這個字的主頁面'), onSmart, 'smart-btn')}
      {onLater && btn(<Emo e="🔖" />, tx('稍後回來：標記選取的文字'), onLater, 'later-btn')}
      {btn(<Emo e="✏️" />, tx('全域編輯：這一頁所有相同的字詞 Ctrl+F2'), onEditAll, 'edit-all-btn')}
      {onWordColor && btn(<Emo e="🎨" />, tx('變色文字：在同一個集合裡都顯示這個顏色'), onWordColor, 'word-color-btn')}
      {menuBtn(<Icon name="more" size={16} />, tx('更多操作'), onMenu, 'more-btn')}
    </div>
  );
}
