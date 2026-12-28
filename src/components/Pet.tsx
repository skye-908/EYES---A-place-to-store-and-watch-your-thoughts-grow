// 桌寵: a small companion over the pages. It can be dragged anywhere, and asked about
// what is in the space (lib/ask): the answer lists pages and places to jump to.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { create } from 'zustand';
import { answer, type Answer, type Found, type Tie } from '../lib/ask';
import type { Counted } from '../lib/stats';
import { desk, hasDesk, sayOnDesk } from '../lib/desk';
import { Alone, cuesOf, oneOf } from '../lib/petCues';
import { short } from '../lib/petSays';
import { hasPhonePet, sayOnPhone } from '../lib/phonePet';
import { tx } from '../i18n';
import { useBackClose } from '../state/backClose';
import { openObject } from '../state/router';
import { useSpace } from '../state/space';
import { isMobile, useUI } from '../state/ui';
import { FOCUS_BLOCK_KEY, FOCUS_MARK_KEY } from './EditTodos';
import { Icon, ObjIcon } from './common';
import { displayName } from './sets/SetView';
import { SayBubble } from './PetSays';
import { PetArt, type Look, type PetMood } from './PetArt';

interface Turn {
  id: number;
  q: string;
  /** Unset while it looks. */
  a?: Answer;
}
interface PetState {
  open: boolean;
  /** Kept while the app is open, for the space it is about. */
  turns: Turn[];
  spaceId: string;
  /** What it says by itself, here in the app. */
  said: string;
  /** It was pressed for that: a press anywhere shuts it. What it says by itself stays its time. */
  poked: boolean;
  setOpen: (open: boolean) => void;
}
export const usePet = create<PetState>((set) => ({ open: false, turns: [], spaceId: '', said: '', poked: false, setOpen: (open) => set({ open, said: '' }) }));
const standsOut = () => useUI.getState().petDesk && (hasDesk() || hasPhonePet());
/** Have it say something, wherever it is; false when there is no pet. */
export function petSay(text: string): boolean {
  if (!useUI.getState().pet) return false;
  if (standsOut() && hasPhonePet()) sayOnPhone(text);
  else if (standsOut()) sayOnDesk(text);
  else usePet.setState({ said: text, poked: false });
  return true;
}
let lastSaid = '';
/** …one of these, another than last time. */
export const petSayOne = (lines: string[]): boolean => petSay((lastSaid = oneOf(lines, lastSaid)));
/** Ctrl J: ask it, wherever it is. */
export const togglePet = () => {
  if (hasDesk() && useUI.getState().petDesk) void desk('tell', { looks: null });
  else usePet.setState((s) => ({ open: !s.open }));
};

/** Tell an open page to show a block (one just being opened looks for it by itself). */
export function goTo(id: string, blockId?: string, markId?: string) {
  if (blockId) sessionStorage.setItem(FOCUS_BLOCK_KEY, blockId);
  if (markId) sessionStorage.setItem(FOCUS_MARK_KEY, markId);
  else sessionStorage.removeItem(FOCUS_MARK_KEY);
  usePet.getState().setOpen(false);
  openObject(id);
  if (blockId) window.dispatchEvent(new Event('eyes:reveal'));
}

const W = 72;
const H = 50;
/** Falls asleep after this long without a tap or a key. */
export const SLEEP_MS = 90_000;
const AT = 'eyes.pet.at';
/** Where it stands: how far across and down the room it has (0 to 1), so it fits any window. */
interface Spot {
  x: number;
  y: number;
}
function savedSpot(): Spot {
  try {
    const s = JSON.parse(localStorage.getItem(AT) ?? '') as Spot;
    if (s.x >= 0 && s.x <= 1 && s.y >= 0 && s.y <= 1) return s;
  } catch {
    /* none yet */
  }
  return { x: 1, y: 1 };
}
function room() {
  const nav = document.querySelector<HTMLElement>('.mobile-nav');
  const navH = nav?.offsetHeight ?? 0;
  const top = 56;
  return { left: 8, top, w: Math.max(1, window.innerWidth - W - 16), h: Math.max(1, window.innerHeight - navH - top - H - 10) };
}
const clamp = (n: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, n));

export function Pet() {
  // (There is one of it: on the desktop or over the phone's apps, or here.)
  const on = useUI((s) => s.pet && !(s.petDesk && (hasDesk() || hasPhonePet())));
  return on ? <PetOn /> : null;
}

function PetOn() {
  const { open, setOpen, turns, said } = usePet();
  const talks = useUI((s) => s.petTalk);
  const cues = useOwnTalk(talks);
  const [spot, setSpot] = useState(savedSpot);
  const [, resized] = useState(0);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [walk, setWalk] = useState({ dx: 0, ms: 0, left: false });
  const press = useRef<{ x: number; y: number; ox: number; oy: number; moved: boolean; woken: boolean } | null>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const f = () => resized((n) => n + 1);
    f(); // the phone's bottom bar is measured once it is there
    window.addEventListener('resize', f);
    return () => window.removeEventListener('resize', f);
  }, []);

  const r = room();
  const home = { x: r.left + spot.x * r.w, y: r.top + spot.y * r.h };
  const at = drag ?? { x: home.x + walk.dx, y: home.y };

  const poked = usePet((s) => s.poked);
  useEffect(() => {
    if (!said || !poked) return;
    const shut = (e: PointerEvent) => {
      if (!(e.target as Element).closest?.('.pet, .pet-say')) usePet.setState({ said: '' });
    };
    window.addEventListener('pointerdown', shut, true);
    return () => window.removeEventListener('pointerdown', shut, true);
  }, [said, poked]);

  // A short stroll near its place now and then.
  useEffect(() => {
    if (open || drag || said) return;
    let t: ReturnType<typeof setTimeout>;
    const next = () => {
      t = setTimeout(
        () => {
          const still = !useUI.getState().motion || matchMedia('(prefers-reduced-motion: reduce)').matches || document.hidden || asleepNow || document.body.classList.contains('editing');
          if (!still) {
            const q = room();
            const x0 = q.left + spot.x * q.w;
            setWalk((w) => {
              const dx = clamp(x0 + (Math.random() - 0.5) * 180, q.left, q.left + q.w) - x0;
              const by = dx - w.dx;
              return Math.abs(by) < 16 ? w : { dx, ms: Math.abs(by) * 28, left: by < 0 };
            });
          }
          next();
        },
        12_000 + Math.random() * 16_000,
      );
    };
    next();
    return () => clearTimeout(t);
  }, [open, drag, spot, said]);
  const [walking, setWalking] = useState(false);
  useEffect(() => {
    if (!walk.ms) return;
    setWalking(true);
    const t = setTimeout(() => setWalking(false), walk.ms);
    return () => clearTimeout(t);
  }, [walk]);

  const searching = useSearching(turns);
  const talk = moodOf(open, turns, searching);
  const asleep = useAsleep(open);
  const mood: PetMood = drag ? 'idle' : walking ? (walk.left ? 'left' : 'right') : asleep ? 'sleep' : talk;
  const look = useLook(button);

  return (
    <>
      <button
        ref={button}
        className={`pet ${drag ? 'held' : ''} ${walking && !drag ? 'walking' : ''} ${open ? 'open' : ''}`}
        style={{ transform: `translate(${at.x}px, ${at.y}px)`, transitionDuration: drag || !walking ? '0ms' : `${walk.ms}ms` }}
        aria-label={tx('桌寵')}
        aria-expanded={open}
        title={tx('問我 EYES 裡有什麼（Ctrl J），按住可以拖走')}
        onPointerDown={(e) => {
          if (e.button) return;
          const b = e.currentTarget.getBoundingClientRect();
          press.current = { x: e.clientX, y: e.clientY, ox: e.clientX - b.left, oy: e.clientY - b.top, moved: false, woken: Date.now() - wokeAt < 1500 };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (!p || open) return;
          if (!p.moved && Math.hypot(e.clientX - p.x, e.clientY - p.y) < 6) return;
          p.moved = true;
          setDrag({ x: clamp(e.clientX - p.ox, r.left, r.left + r.w), y: clamp(e.clientY - p.oy, r.top, r.top + r.h) });
        }}
        onPointerUp={() => {
          if (!drag) return;
          const to = { x: (drag.x - r.left) / r.w, y: (drag.y - r.top) / r.h };
          setSpot(to);
          setWalk({ dx: 0, ms: 0, left: walk.left });
          setDrag(null);
          try {
            localStorage.setItem(AT, JSON.stringify(to));
          } catch {
            /* private mode */
          }
        }}
        onPointerCancel={() => {
          press.current = null;
          setDrag(null);
        }}
        onContextMenu={(e) => e.preventDefault()}
        onClick={() => {
          const { moved, woken } = press.current ?? {};
          press.current = null;
          if (moved) return;
          // Poked with its eye closed.
          if (woken && talks && !open) {
            petSayOne(cues.wake);
            usePet.setState({ poked: true });
          } else setOpen(!open);
        }}
      >
        <PetArt mood={mood} look={look} width={W} />
      </button>
      {said && !open && (
        <SayBubble
          say={{ text: said }}
          ask={poked ? () => setOpen(true) : undefined}
          close={() => usePet.setState({ said: '' })}
          style={{
            ...(at.x + W / 2 > window.innerWidth / 2 ? { right: clamp(window.innerWidth - at.x - W, 10, window.innerWidth) } : { left: clamp(at.x, 10, window.innerWidth) }),
            ...(at.y > window.innerHeight / 2 ? { bottom: window.innerHeight - at.y + 8 } : { top: at.y + H + 8 }),
          }}
        />
      )}
      {open && <PetPanel at={at} mood={talk} />}
    </>
  );
}

/** Its eye goes round once for each question, however soon the answer is there. */
export function useSearching(turns: Turn[]): boolean {
  const [searching, setSearching] = useState(false);
  const asked = turns[turns.length - 1]?.id;
  const answered = useRef(asked);
  useEffect(() => {
    if (!asked || asked === answered.current) return;
    answered.current = asked;
    setSearching(true);
    const t = setTimeout(() => setSearching(false), 880);
    return () => clearTimeout(t);
  }, [asked]);
  return searching;
}
export function moodOf(open: boolean, turns: Turn[], searching: boolean): PetMood {
  const last = turns[turns.length - 1];
  return !open || !last ? 'idle' : !last.a || searching ? 'think' : last.a.kind === 'none' ? 'sad' : 'happy';
}

let asleepNow = false;
let wokeAt = -Infinity;
let touchedAt = Date.now();
/** Nothing touched for a while (never while it is being talked to). */
function useAsleep(open: boolean): boolean {
  const [asleep, setAsleep] = useState(false);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    const wake = () => {
      clearTimeout(t);
      touchedAt = Date.now();
      if (asleepNow) wokeAt = touchedAt;
      asleepNow = false;
      setAsleep(false);
      if (open) return;
      t = setTimeout(() => {
        asleepNow = true;
        setAsleep(true);
      }, SLEEP_MS);
    };
    wake();
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;
    events.forEach((e) => window.addEventListener(e, wake, { passive: true, capture: true }));
    document.addEventListener('visibilitychange', wake);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      clearTimeout(t);
      events.forEach((e) => window.removeEventListener(e, wake, { capture: true }));
    };
  }, [open]);
  return asleep;
}

/** Here in the app, when nothing is touched: a word as its eye closes, and now and then. */
function useOwnTalk(on: boolean) {
  const name = useSpace().space.name;
  const cues = useMemo(() => cuesOf(short(name)), [name]);
  useEffect(() => {
    if (!on) return;
    const alone = new Alone();
    const t = setInterval(() => {
      const { open, said } = usePet.getState();
      if (document.hidden || open || said) return;
      const what = alone.see(Date.now() - touchedAt, asleepNow, false, Date.now());
      if (what) petSayOne(cues[what]);
    }, 2000);
    return () => clearInterval(t);
  }, [on, cues]);
  return cues;
}

/** The eighth of a turn towards a point this far off; straight ahead for one near. */
export const lookAt = (dx: number, dy: number): Look | null => (Math.hypot(dx, dy) < 70 ? null : (((Math.round((Math.atan2(-dy, dx) * 4) / Math.PI) + 8) % 8) as Look));

/** Towards the mouse; straight ahead when it is near. Undefined where there is no mouse. */
function useLook(ref: RefObject<HTMLElement | null>): Look | null | undefined {
  const mouse = matchMedia('(hover: hover) and (pointer: fine)').matches;
  const [look, setLook] = useState<Look | null>(null);
  useEffect(() => {
    if (!mouse) return;
    const f = (e: PointerEvent) => {
      const b = ref.current?.getBoundingClientRect();
      if (!b) return;
      setLook(lookAt(e.clientX - (b.left + b.width / 2), e.clientY - (b.top + b.height / 2)));
    };
    window.addEventListener('pointermove', f, { passive: true });
    return () => window.removeEventListener('pointermove', f);
  }, [mouse, ref]);
  return mouse ? look : undefined;
}

const Go = createContext(goTo);

/** `at`: the pet it stands beside (without it, where the style sheet says); `go`: opens a page. */
export function PetPanel({ at, mood, go = goTo, keyboard }: { at?: { x: number; y: number }; mood: PetMood; go?: typeof goTo; keyboard?: boolean }) {
  const space = useSpace();
  const { setOpen, turns } = usePet();
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), [setOpen]);
  useBackClose(true, close);
  const spaceId = space.space.id;
  const live = useRef(space);
  live.current = space;

  useEffect(() => {
    if (usePet.getState().spaceId !== spaceId) usePet.setState({ spaceId, turns: [] });
    if (keyboard || !isMobile()) input.current?.focus();
  }, [spaceId, keyboard]);
  // A new question at the top, its answer under it.
  useLayoutEffect(() => {
    const el = list.current;
    const turn = el?.querySelector<HTMLElement>('.pet-turn-row:last-of-type');
    if (el && turn) el.scrollTop = turn.offsetTop - 8;
  }, [turns]);

  const ask = async (q: string) => {
    if (!q.trim()) return;
    setText('');
    const id = Date.now() + Math.random();
    const before = usePet.getState().turns;
    const prev = [...before].reverse().find((t) => t.a && t.a.kind !== 'none' && t.a.kind !== 'count')?.a;
    const last = prev && (prev.kind === 'between' ? prev.a : prev.kind === 'none' || prev.kind === 'count' ? undefined : prev.of);
    usePet.setState({ turns: [...before.slice(-19), { id, q: q.trim() }] });
    const a = await answer(q, live.current, last);
    usePet.setState((s) => ({ turns: s.turns.map((t) => (t.id === id ? { ...t, a } : t)) }));
  };

  const above = !!at && at.y > window.innerHeight / 2;
  const style = !at || isMobile()
    ? undefined
    : {
        left: clamp(at.x + W - 380, 12, window.innerWidth - 392),
        ...(above ? { bottom: window.innerHeight - at.y + 8, maxHeight: at.y - 20 } : { top: at.y + H + 8, maxHeight: window.innerHeight - at.y - H - 20 }),
      };
  const recent = [...space.all].filter((o) => o.name && !o.isArchived && !o.isTemplate && o.name.length <= 16).sort((a, b) => b.lastOpenedAt - a.lastOpenedAt)[0]?.name;
  const type = useMemo(() => {
    const n = new Map<string, number>();
    for (const o of space.all) if (!o.isArchived && !o.isTemplate) n.set(o.typeId, (n.get(o.typeId) ?? 0) + 1);
    return [...n].filter(([id]) => !id.endsWith(':type:page')).sort((a, b) => b[1] - a[1]).map(([id]) => space.types.get(id)?.name)[0];
  }, [space]);
  const examples = [...(recent ? [tx('有沒有提過「{0}」？', recent), tx('「{0}」跟什麼有關？', recent)] : []), ...(type ? [tx('{0}有多少個？', type)] : []), tx('統計全部')];

  return (
    <Go.Provider value={go}>
    <section
      className="pet-panel"
      role="dialog"
      aria-label={tx('問桌寵')}
      style={style}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && !e.nativeEvent.isComposing) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <header className="pet-head">
        <PetArt mood={mood} width={44} />
        <span className="grow">{tx('想找什麼？')}</span>
        {turns.length > 0 && (
          <button className="btn ghost small" onClick={() => usePet.setState({ turns: [] })}>
            {tx('清空')}
          </button>
        )}
        <button className="icon-btn" aria-label={tx('關閉')} onClick={close}>
          <Icon name="close" />
        </button>
      </header>
      <div className="pet-talk" ref={list} aria-live="polite">
        {turns.length === 0 && (
          <div className="pet-hello">
            <p>{tx('問我某樣東西在哪裡、兩樣東西有什麼關係，或是某種條目有多少個。我只看這台裝置上的資料。')}</p>
            {examples.map((x) => (
              <button key={x} className="chip" onClick={() => void ask(x)}>
                {x}
              </button>
            ))}
          </div>
        )}
        {turns.map((t) => (
          <div key={t.id} className="pet-turn-row">
            <p className="pet-q">{t.q}</p>
            {t.a ? <Reply a={t.a} ask={(q) => void ask(q)} /> : <p className="muted">{tx('我找找…')}</p>}
          </div>
        ))}
      </div>
      <form
        className="pet-ask"
        onSubmit={(e) => {
          e.preventDefault();
          void ask(text);
        }}
      >
        <input
          ref={input}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            // Enter that only picks a character in the keyboard's list does not send.
            if (e.key === 'Enter' && e.nativeEvent.isComposing) e.preventDefault();
          }}
          placeholder={tx('例如：某某在哪裡？')}
          aria-label={tx('問題')}
          enterKeyHint="search"
        />
        <button className="btn primary" type="submit" disabled={!text.trim()}>
          {tx('問')}
        </button>
      </form>
    </section>
    </Go.Provider>
  );
}

/** The words asked about, marked. */
function Marked({ text, words }: { text: string; words: string[] }) {
  const ws = words.filter(Boolean).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!ws.length) return <>{text}</>;
  return (
    <>
      {text.split(new RegExp(`(${ws.join('|')})`, 'gi')).map((p, i) => (i % 2 ? <mark key={i}>{p}</mark> : p))}
    </>
  );
}

function usePage(id: string) {
  const space = useSpace();
  const obj = space.objects.get(id);
  const type = obj && space.typeOf(obj);
  return obj && { obj, type, name: displayName(obj, type?.layout) };
}

function FoundRow({ f, words }: { f: Found; words: string[] }) {
  const go = useContext(Go);
  const p = usePage(f.id);
  if (!p) return null;
  return (
    <li className="pet-hit">
      <button className="pet-page" onClick={() => go(f.id)}>
        <ObjIcon obj={p.obj} type={p.type} size={18} />
        <span className="ellipsis grow">
          <Marked text={p.name} words={words} />
        </span>
        <span className="muted small">{p.type?.name}</span>
      </button>
      {f.places.map((x, i) => (
        <button key={i} className="pet-place" onClick={() => go(f.id, x.blockId)}>
          {x.prop && <b>{x.prop}：</b>}
          <Marked text={x.text} words={words} />
        </button>
      ))}
      {f.more > 0 && <span className="pet-more muted small">{tx('這頁還有 {0} 處', f.more)}</span>}
    </li>
  );
}

function TieRow({ t }: { t: Tie }) {
  const go = useContext(Go);
  const p = usePage(t.id);
  if (!p) return null;
  return (
    <li className="pet-hit">
      <button className="pet-page" onClick={() => go(t.id)}>
        <ObjIcon obj={p.obj} type={p.type} size={18} />
        <span className="ellipsis grow">{p.name}</span>
        <span className="muted small">{p.type?.name}</span>
      </button>
      {t.how.length > 0 && <span className="pet-how muted small">{t.how.join(tx('、'))}</span>}
    </li>
  );
}

/** A list that shows its first few, then the rest. */
function Rows<T extends { id: string }>({ items, row }: { items: T[]; row: (x: T) => React.ReactNode }) {
  const [n, setN] = useState(5);
  return (
    <>
      <ul className="pet-list">{items.slice(0, n).map(row)}</ul>
      {items.length > n && (
        <button className="btn ghost small" onClick={() => setN(n + 15)}>
          {tx('再看 {0} 個', Math.min(15, items.length - n))}
        </button>
      )}
    </>
  );
}

const num = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

/** How many, by what, and which. */
function Counts({ a, ask }: { a: Counted; ask: (q: string) => void }) {
  const [all, setAll] = useState(false);
  const what = a.what || tx('全部');
  const most = Math.max(1, ...(a.bars ?? []).map((b) => b.n));
  const bars = a.bars && (all ? a.bars : a.bars.slice(0, 8));
  const s = a.sums;
  return (
    <div className="pet-a">
      <p>
        {a.words !== undefined
          ? a.n === 1
            ? tx('「{0}」有 {1} 字。', what, num(a.words))
            : tx('{0}：{1} 個，共 {2} 字，平均每個 {3} 字。', what, num(a.n), num(a.words), num(Math.round(a.words / Math.max(1, a.n))))
          : s
            ? s.filled
              ? tx('{0}：{1} 個填了「{2}」。', what, num(s.filled), s.name)
              : tx('{0}：沒有任何一個填了「{1}」。', what, s.name)
            : tx('{0}：{1} 個。', what, num(a.n))}
        {!!a.fresh && ` ${tx('最近 7 天新增了 {0} 個。', num(a.fresh))}`}
      </p>
      {s && s.filled > 0 && (
        <dl className="pet-sums">
          {([[tx('平均'), s.avg], [tx('最低'), s.min], [tx('最高'), s.max], [tx('總和'), s.sum]] as const).map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{num(v)}</dd>
            </div>
          ))}
        </dl>
      )}
      {bars && bars.length > 0 && (
        <ul className="pet-bars" aria-label={tx('依{0}', a.by ?? '')}>
          {bars.map((b, i) => {
            const inside = (
              <>
                <span className="ellipsis">{b.label}</span>
                <i style={{ width: `${(b.n / most) * 100}%` }} />
                <b>{num(b.n)}</b>
              </>
            );
            return <li key={i}>{b.ask ? <button onClick={() => ask(b.ask!)}>{inside}</button> : <span>{inside}</span>}</li>;
          })}
        </ul>
      )}
      {a.bars && !all && a.bars.length > 8 && (
        <button className="btn ghost small" onClick={() => setAll(true)}>
          {tx('再看 {0} 個', a.bars.length - 8)}
        </button>
      )}
      {/* Which they are (all of the space would say nothing). */}
      {(a.what || a.value) && <Rows items={a.ids.map((id) => ({ id }))} row={({ id }) => <CountRow key={id} id={id} value={a.value?.[id]} />} />}
    </div>
  );
}

function CountRow({ id, value }: { id: string; value?: number }) {
  const go = useContext(Go);
  const p = usePage(id);
  if (!p) return null;
  return (
    <li className="pet-hit">
      <button className="pet-page" onClick={() => go(id)}>
        <ObjIcon obj={p.obj} type={p.type} size={18} />
        <span className="ellipsis grow">{p.name}</span>
        {value === undefined ? <span className="muted small">{p.type?.name}</span> : <b>{num(value)}</b>}
      </button>
    </li>
  );
}

function Reply({ a, ask }: { a: Answer; ask: (q: string) => void }) {
  const space = useSpace();
  const name = (id: string) => {
    const o = space.objects.get(id);
    return o ? displayName(o, space.typeOf(o)?.layout) : tx('未命名');
  };
  const found = (list: Found[], words: string[]) => <Rows items={list} row={(f) => <FoundRow key={f.id} f={f} words={words} />} />;
  const ties = (list: Tie[]) => <Rows items={list} row={(t) => <TieRow key={t.id} t={t} />} />;
  if (a.kind === 'none')
    return (
      <div className="pet-a">
        <p>{tx('沒有找到「{0}」。', a.term)}</p>
        {a.near.length > 0 && (
          <>
            <p>{tx('你是不是想問：')}</p>
            <div className="row gap wrap">
              {a.near.map((id) => (
                <button key={id} className="chip" onClick={() => ask(tx('「{0}」在哪裡？', name(id)))}>
                  {name(id)}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    );
  if (a.kind === 'related')
    return (
      <div className="pet-a">
        <p>{a.ties.length ? tx('「{0}」跟這 {1} 個頁面有關聯：', name(a.of), a.ties.length) : tx('「{0}」還沒有跟任何頁面連結。', name(a.of))}</p>
        {ties(a.ties)}
        {a.named.length > 0 && (
          <>
            <p>{tx('另外 {0} 個頁面提到這個名字，但還沒連結：', a.named.length)}</p>
            {found(a.named, [name(a.of)])}
          </>
        )}
      </div>
    );
  if (a.kind === 'between') {
    const [x, y] = [name(a.a), name(a.b)];
    const nothing = !a.direct.length && !a.common.length && !a.together.length;
    return (
      <div className="pet-a">
        {nothing && <p>{tx('找不到「{0}」跟「{1}」的關聯。', x, y)}</p>}
        {a.direct.length > 0 && (
          <>
            <p>{tx('有，「{0}」跟「{1}」直接相連：', x, y)}</p>
            {ties([{ id: a.b, how: a.direct }])}
          </>
        )}
        {a.common.length > 0 && (
          <>
            <p>{tx('兩者都跟這些頁面有關聯：')}</p>
            {ties(a.common.map((t) => ({ id: t.id, how: [] })))}
          </>
        )}
        {a.together.length > 0 && (
          <>
            <p>{tx('這些頁面同時提到兩者：')}</p>
            {found(a.together, [x, y])}
          </>
        )}
      </div>
    );
  }
  if (a.kind === 'count') return <Counts a={a} ask={ask} />;
  return (
    <div className="pet-a">
      <p>{tx('有，在 {0} 個頁面找到「{1}」：', a.found.length, a.term)}</p>
      {found(a.found, a.words)}
      {a.of && a.ties.length > 0 && (
        <button className="chip" onClick={() => ask(tx('「{0}」跟什麼有關？', name(a.of!)))}>
          {tx('看「{0}」的 {1} 個關聯', name(a.of), a.ties.length)}
        </button>
      )}
    </div>
  );
}
