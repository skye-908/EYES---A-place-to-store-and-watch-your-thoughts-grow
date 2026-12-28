// The 桌寵 in a window of its own on the desktop: it can be dragged over the whole
// screen, looks at the mouse wherever it is, and is asked as in the app; what it finds
// opens in the main window. A tap has it say something first, unless EYES is what is being
// used. Left alone it rests its eye now and then, and after a while drifts over the screen
// until something is touched. By itself it speaks as lib/petCues says.
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../db/db';
import { lang, tx } from '../i18n';
import { desk, hear, type DeskLooks } from '../lib/desk';
import { useLooks } from '../state/looks';
import { SpaceProvider } from '../state/space';
import { useUI } from '../state/ui';
import { Alone, cuesOf, oneOf, placeOf, Watcher } from '../lib/petCues';
import { short, type SayGo } from '../lib/petSays';
import { lookAt, moodOf, PetPanel, usePet, useSearching } from './Pet';
import { PetArt, type Look } from './PetArt';
import { OwnSay, PEEK_MS, SAY_MS, SayBubble } from './PetSays';

/** src-tauri/src/desk_pet.rs: Room. */
interface Room {
  above: boolean;
  left: boolean;
  height: number;
}
/** `soft`: said to itself, it goes on resting; `over`: over what fills the screen, too;
 * `tap`: it was pressed, so a press elsewhere shuts it. What it says by itself stays its time. */
interface Talk {
  kind: 'tap' | 'back' | 'line';
  text?: string;
  soft?: boolean;
  over?: boolean;
  tap?: boolean;
}
/** (As desk_pet.rs begins.) */
const SHUT: Room = { above: true, left: false, height: 0 };
/** How often it looks where the mouse is (ms): awake, asleep. */
const LOOK_MS = 160;
const DOZE_MS = 700;
/** Nothing touched for this long: it may close its eye; it drifts. */
const REST_MS = 60_000;
const DRIFT_MS = 300_000;
/** How far it drifts in a second. */
const DRIFT = 14;
/** How often it looks which app is in front (ms). */
const FRONT_MS = 3000;
/** How often it looks whether its window is as large as it should be (ms), and after some tries in vain. */
const FIT_MS = 1500;
const FIT_LATER_MS = 60_000;
/** The window with what it says by itself. */
const SAY_H = 270;
const wait = (ms: number) => new Promise((ok) => setTimeout(ok, ms));
/** The size of the window with only the pet in it, and of the pet. */
const [W, H, PET_W] = [104, 88, 72];
const still = () => !useUI.getState().motion || matchMedia('(prefers-reduced-motion: reduce)').matches;
const frames = () => new Promise<void>((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok())));

export function DeskPet() {
  useLooks();
  const { open, setOpen, turns } = usePet();
  const spaceId = useUI((s) => s.spaceId);
  const [room, setRoom] = useState(SHUT);
  /** The window has made room for what it says. */
  const [wide, setWide] = useState(false);
  const [held, setHeld] = useState(false);
  const [walk, setWalk] = useState<'left' | 'right' | null>(null);
  const [asleep, setAsleep] = useState(false);
  const [look, setLook] = useState<Look | null>(null);
  const press = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  /** It says something by itself: after a tap, when the screen is unlocked, or this line. */
  const [say, setSay] = useState<Talk | null>(null);
  const shows = open ? 'ask' : say?.tap ? 'tap' : (say?.kind ?? null);
  const talks = useUI((s) => s.petTalk);
  const name = useLiveQuery(async () => (spaceId ? (await db.spaces.get(spaceId))?.name : ''), [spaceId]);
  const cues = useMemo(() => (name === undefined ? null : cuesOf(short(name))), [name]);
  const last = useRef('');
  /** One of these, another than last time. */
  const speak = useCallback((lines: string[], more: Pick<Talk, 'soft' | 'over' | 'tap'> = {}) => setSay({ kind: 'line', text: (last.current = oneOf(lines, last.current)), ...more }), []);
  const [adrift, setAdrift] = useState(false);
  /** Something fills the screen (a video, a game): it is not in the way. */
  const [full, setFull] = useState(false);
  const roomNow = useRef(room);
  roomNow.current = room;
  const state = { shows: !!shows, busy: !!shows && !say?.soft, held, asleep, adrift, full, cues, talks };
  const now = useRef(state);
  now.current = state;
  const wokeAt = useRef(-Infinity);
  const over = !!say?.over;
  useEffect(() => {
    if (full) {
      setSay((s) => (s?.over ? s : null));
      setOpen(false);
    }
    void desk('shy', { on: full }).catch(() => undefined);
  }, [full, setOpen]);

  // The window opens to where there is room, then the talk is drawn in it; and shut the
  // other way round, so the pet itself stays where it is.
  const turn = useRef(Promise.resolve());
  useEffect(() => {
    let on = true;
    turn.current = turn.current
      .then(async () => {
        if (shows) {
          if (!on) return;
          setWide(false);
          const all = await desk<Room>('room');
          const r = shows === 'ask' ? all : { ...all, height: Math.min(all.height, SAY_H) };
          setRoom(r);
          await frames();
          // (What it says unasked is not a reason to take the keyboard.)
          await desk('open', { room: r, focus: shows === 'ask' || shows === 'tap' });
          if (on) setWide(true);
        } else {
          setWide(false);
          await frames();
          await desk('open', { room: null, focus: false });
        }
      })
      .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [shows]);
  // Its window, once settled, as large as it should be: a smaller one cuts it off, and would stay so.
  useEffect(() => {
    if (held || wide !== !!shows) return;
    let t: ReturnType<typeof setTimeout>;
    let tries = 0;
    const next = () => {
      t = setTimeout(() => void look(), tries > 4 ? FIT_LATER_MS : FIT_MS);
    };
    let on = true;
    const look = async () => {
      const wrong = await desk<boolean>('fit', { width: window.innerWidth, height: window.innerHeight, tries }).catch(() => false);
      tries = wrong === true ? tries + 1 : 0;
      if (on) next();
    };
    next();
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, [shows, wide, held]);
  // A press anywhere else shuts what a press opened.
  useEffect(() => {
    const shut = () => {
      if (!wide) return;
      setOpen(false);
      setSay((s) => (s?.tap ? null : s));
    };
    window.addEventListener('blur', shut);
    return () => window.removeEventListener('blur', shut);
  }, [wide, setOpen]);

  // Where the mouse is, and since when it has not moved.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    let last = '';
    let since = Date.now();
    let asked = 0;
    let locked = false;
    let hidden = false;
    /** When its eye next closes, or opens. */
    let turnAt = 0;
    let on = true;
    const watcher = new Watcher();
    const alone = new Alone();
    let looked = 0;
    let quietPlace = false;
    /** What app is in front, and what there is to say of it. */
    const front = async () => {
      const { petAware, petApps } = useUI.getState();
      const { cues, talks } = now.current;
      if (!petAware || !talks || !cues || locked) return void (quietPlace = false);
      const [path, title] = await desk<[string, string]>('front');
      if (!on) return;
      const place = placeOf(path, title, petApps);
      quietPlace = cues.places.some((p) => p.id === place && p.hush);
      const cue = watcher.see(cues, place, Date.now(), (c) => !now.current.shows && !now.current.held && (!now.current.full || !!c.over));
      if (cue) speak(cue.lines, { over: cue.over });
    };
    const see = async () => {
      if (!now.current.held)
        try {
          const [x, y, sx, sy] = await desk<[number, number, number, number]>('mouse');
          if (!on) return;
          // (From the pet, wherever in the window it is.)
          const r = roomNow.current;
          const cx = r.left ? W / 2 : window.innerWidth - W / 2;
          const cy = r.above ? window.innerHeight - H / 2 : H / 2;
          setLook(lookAt(x - cx, y - cy));
          const at = `${sx},${sy}`;
          if (at !== last) since = Date.now();
          last = at;
          if (Date.now() - asked > 1000) {
            asked = Date.now();
            // Where the system tells (Windows): the keyboard too, and the lock screen.
            const [idle, lock, filled] = await desk<[number | null, boolean, boolean]>('rest');
            if (!on) return;
            hidden = filled === true;
            setFull(hidden);
            if (typeof idle === 'number') since = Date.now() - idle * 1000;
            if (locked && !lock) {
              since = Date.now();
              setTimeout(() => on && !now.current.busy && !now.current.held && !now.current.full && setSay({ kind: 'back' }), 900);
            }
            locked = lock === true;
          }
          const quiet = Date.now() - since;
          setAdrift(quiet > DRIFT_MS && !locked && !hidden && useUI.getState().petDrift);
          if (now.current.busy || quiet < REST_MS) {
            turnAt = 0;
            if (now.current.asleep) wokeAt.current = Date.now();
            setAsleep(false);
          } else if (!turnAt) turnAt = Date.now() + 1000 + Math.random() * 60_000;
          else if (Date.now() > turnAt) {
            const rest = !now.current.asleep;
            turnAt = Date.now() + (rest ? 30_000 + Math.random() * 45_000 : 40_000 + Math.random() * 70_000);
            setAsleep(rest);
          }
          if (Date.now() - looked > FRONT_MS) {
            looked = Date.now();
            await front();
          }
          const { shows, held, full, asleep, adrift, talks, cues } = now.current;
          if (talks && cues && !shows && !held && !full && !locked && !quietPlace) {
            const what = alone.see(Date.now() - since, asleep, adrift && !still(), Date.now());
            if (what) speak(cues[what], { soft: true });
          }
        } catch {
          /* it is being put away */
        }
      if (on) t = setTimeout(() => void see(), now.current.asleep || now.current.full ? DOZE_MS : LOOK_MS);
    };
    void see();
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, [speak]);

  // A short stroll now and then.
  const stop = useCallback(() => {
    setWalk(null);
  }, []);
  useEffect(() => {
    if (shows || held || asleep || adrift || full) return;
    let t: ReturnType<typeof setTimeout>;
    let on = true;
    const next = () => {
      t = setTimeout(() => void go(), 12_000 + Math.random() * 16_000);
    };
    const go = async () => {
      if (!still()) {
        const dx = Math.random() < 0.5 ? -1 : 1;
        let left = 20 + Math.random() * 70;
        setWalk(dx < 0 ? 'left' : 'right');
        while (on && left-- > 0 && (await desk<boolean>('step', { dx }).catch(() => false))) await wait(28);
        stop();
      }
      if (on) next();
    };
    next();
    return () => {
      on = false;
      clearTimeout(t);
      stop();
    };
  }, [shows, held, asleep, adrift, full, stop]);

  // Adrift, slowly, until something is touched; then back to where it was.
  // (What it says to itself drifts along; it goes back once that is said.)
  const waits = !!shows && !(say?.soft && adrift);
  useEffect(() => {
    if (waits || held) return;
    let on = true;
    void (async () => {
      if (!adrift) {
        // (At once done when it is where it belongs.)
        while (on && !(await desk<boolean>('back').catch(() => true))) await wait(16);
        return;
      }
      let way = Math.random() * Math.PI * 2;
      let [x, y] = [0, 0];
      let t = performance.now();
      while (on) {
        await wait(40);
        const ms = Math.min(200, performance.now() - t);
        t = performance.now();
        if (now.current.asleep || still()) continue;
        way += (Math.random() - 0.5) * 0.12;
        x += (Math.cos(way) * DRIFT * ms) / 1000;
        y += (Math.sin(way) * DRIFT * ms) / 1000;
        const [dx, dy] = [Math.trunc(x), Math.trunc(y)];
        if (!dx && !dy) continue;
        x -= dx;
        y -= dy;
        // At the edge of the screen, another way.
        if (on && !(await desk<boolean>('float', { dx, dy }).catch(() => false))) way += Math.PI * (0.6 + Math.random() * 0.8);
      }
    })();
    return () => {
      on = false;
    };
  }, [adrift, waits, held]);

  // From the app.
  useEffect(() => {
    const off = [
      hear<null>('desk-ask', () => {
        setSay(null);
        setOpen(true);
      }),
      // (Of what is done in the app itself.)
      hear<string>('desk-say', (text) => {
        if (!usePet.getState().open && !now.current.held && !now.current.full) setSay({ kind: 'line', text });
      }),
      hear<DeskLooks>('desk-looks', (l) => {
        if (l.lang !== lang) return location.reload();
        useUI.setState({ theme: l.theme as never, emojiStyle: l.emojiStyle as never, font: l.font as never, motion: l.motion, petDrift: l.petDrift, petTalk: l.petTalk ?? true, petAware: l.petAware ?? false, petApps: l.petApps ?? [], spaceId: l.spaceId });
      }),
    ];
    return () => off.forEach((f) => f());
  }, [setOpen]);

  const searching = useSearching(turns);
  const talk = moodOf(open, turns, searching);
  const mood = held ? 'idle' : (walk ?? (asleep ? 'sleep' : talk));
  const show = useCallback((to: SayGo) => {
    setOpen(false);
    setSay(null);
    void desk('go', { to: { ...to, spaceId: useUI.getState().spaceId } });
  }, [setOpen]);
  const go = useCallback((id: string, blockId?: string) => show({ id, blockId }), [show]);
  const ask = () => {
    setSay(null);
    setOpen(true);
  };
  /** EYES was in front when it was pressed. */
  const inside = useRef<Promise<boolean>>(Promise.resolve(false));
  const poked = useRef(false);

  return (
    <div className={`desk-pet ${room.above ? 'above' : 'below'} ${room.left ? 'at-left' : 'at-right'} ${full && !over ? 'shy' : ''}`}>
      <button
        className={`pet ${held ? 'held' : ''}`}
        aria-label={tx('桌寵')}
        aria-expanded={open}
        title={shows ? undefined : tx('點一下聽它說話；按住可以拖走，按右鍵有更多')}
        onPointerDown={(e) => {
          if (e.button) return;
          press.current = { x: e.screenX, y: e.screenY, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
          stop();
          poked.current = asleep || Date.now() - wokeAt.current < 1500;
          inside.current = desk<boolean>('inside').catch(() => false);
          if (!shows) void desk('hold', { x: e.clientX, y: e.clientY });
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (!p || shows) return;
          if (!p.moved && Math.hypot(e.screenX - p.x, e.screenY - p.y) < 6) return;
          p.moved = true;
          setHeld(true);
          void desk('drag', { drop: false });
        }}
        onPointerUp={() => {
          if (!press.current?.moved) return;
          setHeld(false);
          void desk('drag', { drop: true });
        }}
        onPointerCancel={() => {
          press.current = null;
          setHeld(false);
          void desk('drag', { drop: true });
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          void desk('menu', { words: { ask: tx('問桌寵'), open: tx('打開 EYES'), home: tx('回到 EYES 視窗裡'), quit: tx('結束 EYES') } });
        }}
        onClick={() => {
          const moved = press.current?.moved;
          press.current = null;
          if (moved) return;
          // Poked with its eye closed.
          if (poked.current && talks && cues && !open) speak(cues.wake, { tap: true });
          else if (open || say?.tap) {
            setOpen(false);
            setSay(null);
          } else void inside.current.then((yes) => {
            // (In place of what it was saying by itself.)
            setSay(yes ? null : { kind: 'tap', tap: true });
            if (yes) setOpen(true);
          });
        }}
      >
        <PetArt mood={mood} look={look} width={PET_W} />
      </button>
      {wide && say?.kind === 'line' && !open && (
        <SayBubble
          say={{ text: say.text ?? '' }}
          ms={say.over ? PEEK_MS : SAY_MS}
          close={() => setSay(null)}
          ask={say.tap ? ask : undefined}
        />
      )}
      {wide && say && say.kind !== 'line' && !open && spaceId && (
        <SpaceProvider spaceId={spaceId} fallback={null}>
          <OwnSay
            back={say.kind === 'back'}
            go={show}
            close={() => setSay(null)}
            ask={say.tap ? ask : undefined}
          />
        </SpaceProvider>
      )}
      {wide && open && spaceId && (
        <SpaceProvider spaceId={spaceId} fallback={null}>
          <PetPanel mood={talk} go={go} keyboard />
        </SpaceProvider>
      )}
    </div>
  );
}
