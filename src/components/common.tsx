import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useBackClose } from '../state/backClose';
import { createPortal } from 'react-dom';
import type { EyesObject, ObjectType, OptionColor } from '../db/schema';
import { fileRef, useFile } from './useFile';
import { PIXYMOJI } from '../data/pixymoji';
import { NOTO_PIXEL } from '../data/notoPixel';
import { useUI } from '../state/ui';
import { expectedKeyboard } from '../lib/insets';
import { isDone } from '../lib/tasks';
import { tx } from '../i18n';

// ---------------------------------------------------------------- icons

export function ObjIcon({ obj, type, size = 18 }: { obj?: EyesObject; type?: ObjectType; size?: number }) {
  const style: CSSProperties = { width: size, height: size, fontSize: size * 0.82, lineHeight: `${size}px` };
  const img = fileRef(obj?.icon);
  if (img) return <FileIcon fileId={img} style={style} fallback={type?.icon ?? '📄'} />;
  if (obj?.icon)
    return (
      <span className="obj-icon" style={style}>
        <Emo e={obj.icon} />
      </span>
    );
  if (type?.layout === 'todo' && obj) {
    return <span className={`obj-icon todo-box ${isDone(obj) ? 'done' : ''}`} style={style} />;
  }
  if (type?.layout === 'profile' && obj) {
    const letter = (obj.name || '?').trim().charAt(0).toUpperCase() || '?';
    return (
      <span className="obj-icon avatar" style={{ ...style, fontSize: size * 0.55 }}>
        {letter}
      </span>
    );
  }
  const fallback = type?.icon ?? '📄';
  return (
    <span className="obj-icon faded" style={style}>
      <Emo e={fallback} />
    </span>
  );
}

/** The pixel picture of an emoji, if the pack has one. */
export function pixyUrl(e: string): string | null {
  const k = e.replace(/\ufe0f/g, '');
  const name = PIXYMOJI[k];
  if (name) return `${import.meta.env.BASE_URL}pixymoji/${name}.png`;
  // The rest: Noto Emoji made pixel-sized in the pack's style.
  const noto = NOTO_PIXEL[k];
  return noto ? `${import.meta.env.BASE_URL}notopx/${noto}.png` : null;
}

/**
 * An emoji as the app shows it: from the pixel pack (表情符號 › 像素, the
 * default) when it has that emoji, else as text. Anything that is not a lone
 * emoji (text, several emoji) is shown as it is.
 */
export function Emo({ e, className = '' }: { e: string; className?: string }) {
  const style = useUI((s) => s.emojiStyle);
  const url = style === 'pixel' ? pixyUrl(e) : null;
  if (!url) return <>{e}</>;
  // The emoji stays in the page (copying, screen readers); the picture is drawn over it.
  return (
    <span className={`emo-px ${className}`} style={{ backgroundImage: `url("${url}")` }} role="img" aria-label={e}>
      <span className="emo-ch">{e}</span>
    </span>
  );
}

/** Plain text with the emoji in it drawn from the pixel pack (titles such as「⭐ 我的最愛」). */
export function EmoText({ text }: { text: string }) {
  const style = useUI((s) => s.emojiStyle);
  if (style !== 'pixel' || typeof Intl === 'undefined' || !('Segmenter' in Intl)) return <>{text}</>;
  const parts = [...new Intl.Segmenter('zh', { granularity: 'grapheme' }).segment(text)].map((g) => g.segment);
  if (!parts.some((g) => pixyUrl(g))) return <>{text}</>;
  return (
    <>
      {parts.map((g, i) => (pixyUrl(g) ? <Emo key={i} e={g} /> : g))}
    </>
  );
}

/**
 * A space's avatar: an image the user chose ("file:<id>"), or nothing (an
 * emoji is no longer used as one). `placeholder` shows an empty frame instead.
 */
export function SpaceAvatar({ icon, size = 26, placeholder }: { icon?: string; size?: number; placeholder?: ReactNode }) {
  const img = fileRef(icon);
  const { url } = useFile(img);
  if (img && url) return <img className="space-icon img" style={{ width: size, height: size }} src={url} alt="" draggable={false} />;
  return placeholder ? <span className="space-icon empty" style={{ width: size, height: size }}>{placeholder}</span> : null;
}

/** An icon that is a stored image (imported from Anytype, for example). */
function FileIcon({ fileId, style, fallback }: { fileId: string; style: CSSProperties; fallback: string }) {
  const { url } = useFile(fileId);
  if (!url) return <span className="obj-icon faded" style={style}>{fallback}</span>;
  return <img className="obj-icon img" style={style} src={url} alt="" draggable={false} />;
}

/** An emoji to show where only text fits (canvas, menus): image icons fall back to the type's. */
export function textIcon(o: EyesObject | undefined, type?: ObjectType): string {
  if (o?.icon && !fileRef(o.icon)) return o.icon;
  return type?.icon ?? '📄';
}

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return (
    <svg className="ico" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {ICONS[name]}
    </svg>
  );
}

export type IconName = keyof typeof ICONS;
const ICONS = {
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  expand: <path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" />,
  shrink: <path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5" />,
  search: (
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </>
  ),
  back: <path d="m15 18-6-6 6-6" />,
  forward: <path d="m9 18 6-6-6-6" />,
  menu: <path d="M4 6h16M4 12h16M4 18h16" />,
  more: (
    <>
      <circle cx="5" cy="12" r="1.2" fill="currentColor" />
      <circle cx="12" cy="12" r="1.2" fill="currentColor" />
      <circle cx="19" cy="12" r="1.2" fill="currentColor" />
    </>
  ),
  star: <path d="m12 3 2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.8l-5.4 2.9 1.1-6.1-4.5-4.2 6.1-.8z" />,
  relations: (
    <>
      <path d="M4 6h10M4 12h16M4 18h7" />
      <circle cx="18" cy="6" r="2" />
      <circle cx="15" cy="18" r="2" />
    </>
  ),
  library: (
    <>
      <rect x="4" y="4" width="6" height="6" rx="1.5" />
      <rect x="14" y="4" width="6" height="6" rx="1.5" />
      <rect x="4" y="14" width="6" height="6" rx="1.5" />
      <circle cx="17" cy="17" r="3" />
    </>
  ),
  graph: (
    <>
      <circle cx="6" cy="6" r="2.2" />
      <circle cx="18" cy="8" r="2.2" />
      <circle cx="10" cy="18" r="2.2" />
      <path d="M8 7l8 1M7 8l2 8M12 17l5-7" />
    </>
  ),
  bin: <path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v6M14 11v6" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z" />
    </>
  ),
  edit: <path d="M4 20l1-4.5L16.5 4l3.5 3.5L8.5 19zM14 6.5l3.5 3.5" />,
  words: <path d="M5 8V5h14v3M12 5v14M9 19h6" />,
  bulb: <path d="M9 17c0-2.2-3-3.6-3-7.5a6 6 0 0 1 12 0c0 3.9-3 5.3-3 7.5zM9.5 20.5h5" />,
  home: <path d="M4 11 12 4l8 7v9h-5v-6H9v6H4z" />,
  close: <path d="M6 6l12 12M18 6 6 18" />,
  drag: (
    <>
      <circle cx="9" cy="6" r="1.2" fill="currentColor" />
      <circle cx="15" cy="6" r="1.2" fill="currentColor" />
      <circle cx="9" cy="12" r="1.2" fill="currentColor" />
      <circle cx="15" cy="12" r="1.2" fill="currentColor" />
      <circle cx="9" cy="18" r="1.2" fill="currentColor" />
      <circle cx="15" cy="18" r="1.2" fill="currentColor" />
    </>
  ),
  chevron: <path d="m9 6 6 6-6 6" />,
  down: <path d="m6 9 6 6 6-6" />,
  grid: <path d="M3 5h18M3 12h18M3 19h18M9 5v14M15 5v14" />,
  list: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  gallery: (
    <>
      <rect x="3" y="3" width="8" height="8" rx="1.5" />
      <rect x="13" y="3" width="8" height="8" rx="1.5" />
      <rect x="3" y="13" width="8" height="8" rx="1.5" />
      <rect x="13" y="13" width="8" height="8" rx="1.5" />
    </>
  ),
  kanban: (
    <>
      <rect x="3" y="4" width="5" height="16" rx="1.5" />
      <rect x="10" y="4" width="5" height="10" rx="1.5" />
      <rect x="17" y="4" width="4" height="13" rx="1.5" />
    </>
  ),
  filter: <path d="M3 5h18l-7 8v6l-4 2v-8z" />,
  sort: <path d="M7 4v16M3 8l4-4 4 4M17 20V4M13 16l4 4 4-4" />,
  eye: (
    <>
      <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  link: <path d="M10 14a5 5 0 0 0 7 0l3-3a5 5 0 0 0-7-7l-1 1M14 10a5 5 0 0 0-7 0l-3 3a5 5 0 0 0 7 7l1-1" />,
  check: <path d="m5 12 5 5 9-10" />,
  open: <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />,
  pin: <path d="M12 16v6M8 3h8l-1 6 3 4H6l3-4z" />,
  bell: <path d="M6 9a6 6 0 1 1 12 0c0 5 2 6 2 7H4c0-1 2-2 2-7M10 20a2 2 0 0 0 4 0" />,
  tabs: <path d="M4 7a2 2 0 0 1 2-2h4l2 3h6a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM12 8h8" />,
  offline: (
    <>
      <path d="M12 3v12M7 10l5 5 5-5" />
      <path d="M4 19h16" />
    </>
  ),
  restore: <path d="M3 12a9 9 0 1 0 3-6.7L3 8M3 3v5h5" />,
  copy: (
    <>
      <rect x="8" y="8" width="12" height="12" rx="2" />
      <path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3" />
    </>
  ),
  archive: <path d="M3 4h18v4H3zM5 8v12h14V8M10 12h4" />,
  export: <path d="M12 3v12M7 8l5-5 5 5M5 15v5h14v-5" />,
  template: <path d="M4 4h16v5H4zM4 13h7v7H4zM15 13h5v7h-5z" />,
  widget: (
    <>
      <rect x="3" y="3" width="7" height="9" rx="1.5" />
      <rect x="14" y="3" width="7" height="5" rx="1.5" />
      <rect x="14" y="12" width="7" height="9" rx="1.5" />
      <rect x="3" y="16" width="7" height="5" rx="1.5" />
    </>
  ),
  type: (
    <>
      <path d="M12 3 3 8l9 5 9-5z" />
      <path d="m3 13 9 5 9-5" />
    </>
  ),
};

// ---------------------------------------------------------------- popover

export interface Anchor {
  x: number;
  y: number;
  w?: number;
  h?: number;
}

export function anchorOf(el: Element | null): Anchor {
  const r = el?.getBoundingClientRect();
  return r ? { x: r.left, y: r.top, w: r.width, h: r.height } : { x: 100, y: 100 };
}

// What was pressed last: when a popover opens, that is what opened it.
let pressed: Element | null = null;
let lastOpener: Element | null = null;
const CONTROL = 'button, a, [role="button"], [tabindex]';
/** What is at this point under an open popover's layer. */
const under = (x: number, y: number) => document.elementsFromPoint(x, y).find((el) => !el.closest('.pop-layer')) ?? null;
const notePress = (e: MouseEvent) => {
  const at = e.target instanceof Element ? (e.target.classList.contains('pop-layer') ? under(e.clientX, e.clientY) : e.target) : null;
  pressed = at?.closest(CONTROL) ?? null;
};
if (typeof document !== 'undefined') {
  document.addEventListener('pointerdown', notePress, true);
  document.addEventListener('click', notePress, true);
}

/** The click of the press now under way does nothing. */
function swallowClick() {
  const stop = (e: MouseEvent) => {
    off();
    e.preventDefault();
    e.stopPropagation();
  };
  const off = () => {
    window.removeEventListener('click', stop, true);
    window.removeEventListener('pointerdown', off, true);
    window.removeEventListener('keydown', off, true);
  };
  window.addEventListener('click', stop, true);
  window.addEventListener('pointerdown', off, true); // no click came of it (a swipe)
  window.addEventListener('keydown', off, true);
}

/** A floating panel placed under an anchor, kept on screen, closed on outside click / Escape. */
export function Popover({
  anchor,
  onClose,
  children,
  width = 260,
  className = '',
  placement = 'below',
  backClose = true,
}: {
  anchor: Anchor;
  onClose: () => void;
  children: ReactNode;
  width?: number;
  className?: string;
  placement?: 'below' | 'right';
  /** Close on the back button (off for menus that follow typing). */
  backClose?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useBackClose(backClose, onClose);
  // What opened it, pressed again, closes it. A finger closes it on touching the screen, and
  // the click that follows lands on the button beneath: that must not open it again.
  // (Opened from another popover's item, gone by now: what opened that one.)
  const opener = useRef<Element | null>(null);
  useLayoutEffect(() => {
    opener.current = lastOpener = pressed?.isConnected ? pressed : lastOpener;
  }, []);
  const pressOutside = (e: { target: EventTarget; currentTarget: EventTarget }, x: number, y: number) => {
    if (e.target !== e.currentTarget) return;
    if (opener.current?.isConnected && opener.current.contains(under(x, y))) swallowClick();
    onClose();
  };
  const [pos, setPos] = useState<{ left: number; top: number; bottom?: number; maxH: number; up?: boolean }>({ left: -9999, top: -9999, maxH: 400 });

  // Placed once, before it is first drawn, and then it stays where it is: the keyboard its
  // search field is about to open is counted already, and one that closes moves nothing.
  // Only a new anchor or a turned screen places it again.
  const [turned, setTurned] = useState(0);
  useEffect(() => {
    let w = window.innerWidth;
    let h = window.innerHeight;
    const onResize = () => {
      // On a phone a change of height alone is the keyboard.
      if (window.innerWidth === w && (window.innerHeight === h || window.matchMedia('(pointer: coarse)').matches)) return;
      w = window.innerWidth;
      h = window.innerHeight;
      setTurned((n) => n + 1);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    // The room on screen: above the on-screen keyboard and the editing toolbar.
    const css = getComputedStyle(document.documentElement);
    const px = (name: string) => parseFloat(css.getPropertyValue(name)) || 0;
    const vv = window.visualViewport;
    const visible = vv ? vv.offsetTop + vv.height : vh;
    const up = px('--kbd-h') > 0 || visible < vh - 100;
    // Its own text field has the focus already (autoFocus): the keyboard is coming.
    const a = document.activeElement;
    const types = !!a && el.contains(a) && a.matches('textarea, input:not([type="date"], [type="checkbox"], [type="range"], [type="color"], [type="file"])');
    const coming = !up && types ? expectedKeyboard() : 0;
    const bottom = Math.min(visible, vh - px('--kbd-h') - px('--kbdbar-h'), vh - coming);
    const w = Math.min(width, vw - 16);
    let left = placement === 'right' ? anchor.x + (anchor.w ?? 0) + 4 : anchor.x;
    let top = placement === 'right' ? anchor.y : anchor.y + (anchor.h ?? 0) + 6;
    left = Math.max(8, Math.min(left, vw - w - 8));
    // Its full height (not cut short by the last placement).
    const h = el.scrollHeight + (el.offsetHeight - el.clientHeight);
    const spaceBelow = bottom - top - 8;
    // An anchor the keyboard will cover: above it, but still above the keyboard.
    const above = Math.min(anchor.y - 6, bottom - 8);
    // Not under the status bar.
    const least = 8 + px('--native-top');
    const spaceAbove = above - least;
    if (h > spaceBelow && spaceAbove > spaceBelow) {
      // Flip above the anchor.
      // A menu that follows typing gets shorter as it is filtered: held by its lower edge,
      // it stays by the text and never covers it.
      if (!backClose) return setPos({ left, top: 0, bottom: vh - above, maxH: spaceAbove, up: true });
      top = Math.max(least, above - h);
      setPos({ left, top, maxH: Math.max(above, bottom - 8) - top, up: true });
    } else {
      setPos({ left, top, maxH: Math.max(Math.min(120, spaceBelow), spaceBelow) });
    }
  }, [anchor.x, anchor.y, anchor.w, anchor.h, width, placement, turned, backClose]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), onClose());
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose]);

  return createPortal(
    <div className="pop-layer" onMouseDown={(e) => pressOutside(e, e.clientX, e.clientY)} onTouchStart={(e) => pressOutside(e, e.touches[0].clientX, e.touches[0].clientY)}>
      <div
        ref={ref}
        className={`popover ${pos.up ? 'up ' : ''}${className}`}
        // It grows from what opened it.
        style={{ '--from': `${Math.round(anchor.x + (anchor.w ?? 0) / 2 - pos.left)}px`, left: pos.left, ...(pos.bottom === undefined ? { top: pos.top } : { bottom: pos.bottom }), width: Math.min(width, window.innerWidth - 16), maxHeight: pos.maxH } as unknown as CSSProperties}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
}

export interface MenuItem {
  label: string;
  icon?: IconName | string;
  danger?: boolean;
  hint?: string;
  checked?: boolean;
  onClick: () => void;
}

/**
 * Menu icons in the pixel style (設定 › 表情符號 › 像素): the line icons and plain
 * symbols are drawn as the pixel pack's emoji that mean the same.
 */
const PIXEL_FOR: Record<string, string> = {
  words: '🔢', copy: '📋', bin: '🗑️', restore: '♻️', export: '📤', pin: '📌', back: '⬅️', forward: '➡️', widget: '🧩',
  template: '📑', close: '❌', tabs: '🗂️', star: '⭐', link: '🔗', plus: '➕', edit: '✏️', search: '🔍',
  settings: '⚙️', home: '🏠',
  '↑': '⬆️', '↓': '⬇️', '⇄': '🔄', '✕': '❌', '☑': '☑️', '▭': '➖', '▦': '🔲', '▤': '📊', '🗑': '🗑️', '↗': '↗️',
  '⧉': '📑', '▶': '▶️', '▸': '▶️', '—': '➖', '⇢': '🔗', '✎': '✏️', '▫️': '⬜',
};
export function MenuIcon({ icon }: { icon: string }) {
  const style = useUI((s) => s.emojiStyle);
  const pixel = style === 'pixel' ? PIXEL_FOR[icon] : undefined;
  // Decorative: the item's name is its label.
  if (pixel) return <span className="menu-emoji" aria-hidden="true"><Emo e={pixel} /></span>;
  return icon in ICONS ? <Icon name={icon as IconName} /> : <span className="menu-emoji" aria-hidden="true"><Emo e={icon} /></span>;
}

export function MenuList({ items, onClose }: { items: (MenuItem | 'sep')[]; onClose: () => void }) {
  return (
    <div className="menu" role="menu">
      {items.map((it, i) =>
        it === 'sep' ? (
          <div key={i} className="menu-sep" />
        ) : (
          <button
            key={i}
            role="menuitem"
            className={`menu-item ${it.danger ? 'danger' : ''}`}
            onClick={() => {
              onClose();
              it.onClick();
            }}
          >
            {it.icon && <MenuIcon icon={it.icon} />}
            <span className="grow">{it.label}</span>
            {it.checked && <Icon name="check" />}
            {it.hint && <span className="hint">{it.hint}</span>}
          </button>
        ),
      )}
    </div>
  );
}

/** Hook for "button that opens a popover". */
export function usePopover() {
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  return {
    anchor,
    open: (e: { currentTarget: Element }) => setAnchor(anchorOf(e.currentTarget)),
    openAt: (a: Anchor) => setAnchor(a),
    close: () => setAnchor(null),
  };
}

// ---------------------------------------------------------------- emoji picker

export { EmojiPicker } from './EmojiPicker';

// ---------------------------------------------------------------- bits

/** An option of a tag / select property: its icon and label, or (iconOnly, when it has an icon) the icon alone. */
export function Tag({ label, color, icon, iconOnly }: { label: string; color: OptionColor | string; icon?: string; iconOnly?: boolean }) {
  if (icon && iconOnly)
    return (
      <span className="tag-icon-only" title={label} aria-label={label} role="img">
        <Emo e={icon} />
      </span>
    );
  return (
    <span className={`tag c-${color}`}>
      {icon && (
        <span className="tag-icon">
          <Emo e={icon} />
        </span>
      )}
      {label}
    </span>
  );
}

/** Escape closes one dialog, the topmost, not those under it. */
const escaped = new WeakSet<Event>();

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useBackClose(true, onClose);
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || escaped.has(e)) return;
      const layers = document.querySelectorAll('.modal-layer:not(.leaving)');
      if (layers[layers.length - 1] !== layer.current) return;
      escaped.add(e);
      onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  return createPortal(
    <div className="modal-layer" ref={layer} onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={`modal ${wide ? 'wide' : ''}`} role="dialog" aria-label={title}>
        <div className="modal-head">
          <h3>{title}</h3>
          <button className="icon-btn" onClick={onClose} aria-label={tx('關閉')}>
            <Icon name="close" />
          </button>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function formatDate(t: number | null | undefined, withTime = false): string {
  if (!t) return '';
  const d = new Date(t);
  const date = `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')}`;
  if (!withTime) return date;
  return `${date} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function relativeTime(t: number): string {
  const diff = Date.now() - t;
  if (diff < 60_000) return tx('剛剛');
  if (diff < 3_600_000) return tx('{0} 分鐘前', Math.floor(diff / 60_000));
  if (diff < 86_400_000) return tx('{0} 小時前', Math.floor(diff / 3_600_000));
  if (diff < 7 * 86_400_000) return tx('{0} 天前', Math.floor(diff / 86_400_000));
  return formatDate(t);
}

export const COVERS: Record<string, string> = {
  'gradient:dawn': 'linear-gradient(120deg, #f6d5c4 0%, #e9c7e8 45%, #b9c8f5 100%)',
  'gradient:sea': 'linear-gradient(120deg, #a8e6cf 0%, #6fb7d9 60%, #4a6fd1 100%)',
  'gradient:dusk': 'linear-gradient(120deg, #2b2d5b 0%, #6b4a8a 50%, #e48f7a 100%)',
  'gradient:moss': 'linear-gradient(120deg, #d8e6b8 0%, #8fbf8f 55%, #3f7b6a 100%)',
  'gradient:sand': 'linear-gradient(120deg, #f4ece0 0%, #e8d2b0 60%, #c9a27a 100%)',
  'color:ink': '#1e1d24',
  'color:sky': '#cfe1ff',
  'color:rose': '#f8d7de',
};

/** A cover area: a gradient, a colour, a web image or a stored image. */
export function Cover({ cover, className, children }: { cover: string; className: string; children?: ReactNode }) {
  const { url } = useFile(fileRef(cover));
  const style = url ? { backgroundImage: `url("${url}")`, backgroundSize: 'cover', backgroundPosition: 'center' } : coverStyle(cover);
  return (
    <div className={className} style={style}>
      {children}
    </div>
  );
}

export function coverStyle(cover: string): CSSProperties {
  if (!cover) return {};
  if (COVERS[cover]) return { background: COVERS[cover] };
  if (/^(https?:|data:image\/)/.test(cover)) return { backgroundImage: `url("${cover.replace(/"/g, '%22')}")`, backgroundSize: 'cover', backgroundPosition: 'center' };
  return {};
}
