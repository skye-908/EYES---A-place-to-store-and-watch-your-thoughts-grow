// The 桌寵 in a window of its own on the desktop: it can be dragged over the whole
// screen, looks at the mouse wherever it is, and is asked as in the app; what it finds
// opens in the main window.
import { useCallback, useEffect, useRef, useState } from 'react';
import { lang, tx } from '../i18n';
import { desk, hear, type DeskLooks } from '../lib/desk';
import { useLooks } from '../state/looks';
import { SpaceProvider } from '../state/space';
import { useUI } from '../state/ui';
import { lookAt, moodOf, PetPanel, SLEEP_MS, usePet, useSearching } from './Pet';
import { PetArt, type Look } from './PetArt';

/** src-tauri/src/desk_pet.rs: Room. */
interface Room {
  above: boolean;
  left: boolean;
  height: number;
}
/** (As desk_pet.rs begins.) */
const SHUT: Room = { above: true, left: false, height: 0 };
/** How often it looks where the mouse is (ms): awake, asleep. */
const LOOK_MS = 160;
const DOZE_MS = 700;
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
  const roomNow = useRef(room);
  roomNow.current = room;
  const now = useRef({ open, held, asleep });
  now.current = { open, held, asleep };

  // The window opens to where there is room, then the talk is drawn in it; and shut the
  // other way round, so the pet itself stays where it is.
  const turn = useRef(Promise.resolve());
  useEffect(() => {
    let on = true;
    turn.current = turn.current
      .then(async () => {
        if (open) {
          if (!on) return;
          const r = await desk<Room>('room');
          setRoom(r);
          await frames();
          await desk('open', { room: r });
          if (on) setWide(true);
        } else {
          setWide(false);
          await frames();
          await desk('open', { room: null });
        }
      })
      .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [open]);
  // A press anywhere else shuts it.
  useEffect(() => {
    const shut = () => wide && setOpen(false);
    window.addEventListener('blur', shut);
    return () => window.removeEventListener('blur', shut);
  }, [wide, setOpen]);

  // Where the mouse is, and since when it has not moved.
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    let last = '';
    let since = Date.now();
    let on = true;
    const see = async () => {
      if (!now.current.held)
        try {
          const [x, y] = await desk<[number, number]>('mouse');
          if (!on) return;
          // (From the pet, wherever in the window it is.)
          const r = roomNow.current;
          const cx = r.left ? W / 2 : window.innerWidth - W / 2;
          const cy = r.above ? window.innerHeight - H / 2 : H / 2;
          setLook(lookAt(x - cx, y - cy));
          const at = `${Math.round(x)},${Math.round(y)}`;
          // (Its own steps move it under a still mouse.)
          if (at !== last && !walking.current) since = Date.now();
          last = at;
          setAsleep(!now.current.open && Date.now() - since > SLEEP_MS);
        } catch {
          /* it is being put away */
        }
      if (on) t = setTimeout(() => void see(), now.current.asleep ? DOZE_MS : LOOK_MS);
    };
    void see();
    return () => {
      on = false;
      clearTimeout(t);
    };
  }, []);

  // A short stroll now and then.
  const walking = useRef(false);
  const stop = useCallback(() => {
    walking.current = false;
    setWalk(null);
  }, []);
  useEffect(() => {
    if (open || held || asleep) return;
    let t: ReturnType<typeof setTimeout>;
    let on = true;
    const next = () => {
      t = setTimeout(() => void go(), 12_000 + Math.random() * 16_000);
    };
    const go = async () => {
      if (!still()) {
        const dx = Math.random() < 0.5 ? -1 : 1;
        let left = 20 + Math.random() * 70;
        walking.current = true;
        setWalk(dx < 0 ? 'left' : 'right');
        while (on && left-- > 0 && (await desk<boolean>('step', { dx }).catch(() => false))) await new Promise((ok) => setTimeout(ok, 28));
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
  }, [open, held, asleep, stop]);

  // From the app.
  useEffect(() => {
    const off = [
      hear<null>('desk-ask', () => setOpen(true)),
      hear<DeskLooks>('desk-looks', (l) => {
        if (l.lang !== lang) return location.reload();
        useUI.setState({ theme: l.theme as never, emojiStyle: l.emojiStyle as never, font: l.font as never, motion: l.motion, spaceId: l.spaceId });
      }),
    ];
    return () => off.forEach((f) => f());
  }, [setOpen]);

  const searching = useSearching(turns);
  const talk = moodOf(open, turns, searching);
  const mood = held ? 'idle' : (walk ?? (asleep ? 'sleep' : talk));
  const go = useCallback((id: string, blockId?: string) => {
    setOpen(false);
    void desk('go', { to: { id, blockId, spaceId: useUI.getState().spaceId } });
  }, [setOpen]);

  return (
    <div className={`desk-pet ${room.above ? 'above' : 'below'} ${room.left ? 'at-left' : 'at-right'}`}>
      <button
        className={`pet ${held ? 'held' : ''}`}
        aria-label={tx('桌寵')}
        aria-expanded={open}
        title={open ? undefined : tx('問我 EYES 裡有什麼；按住可以拖走，按右鍵有更多')}
        onPointerDown={(e) => {
          if (e.button) return;
          press.current = { x: e.screenX, y: e.screenY, moved: false };
          e.currentTarget.setPointerCapture(e.pointerId);
          stop();
          if (!open) void desk('hold', { x: e.clientX, y: e.clientY });
        }}
        onPointerMove={(e) => {
          const p = press.current;
          if (!p || open) return;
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
          if (!moved) setOpen(!open);
        }}
      >
        <PetArt mood={mood} look={look} width={PET_W} />
      </button>
      {wide && open && spaceId && (
        <SpaceProvider spaceId={spaceId} fallback={null}>
          <PetPanel mood={talk} go={go} keyboard />
        </SpaceProvider>
      )}
    </div>
  );
}
