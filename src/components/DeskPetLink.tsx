// The app's side of the 桌寵 outside it (on the desktop, or over the phone's other apps):
// brings it out and keeps its looks in step, and opens what it found.
import { useEffect, useRef } from 'react';
import { lang, tx } from '../i18n';
import { desk, hasDesk, hear, type DeskGo, type DeskLooks } from '../lib/desk';
import { petSheetData } from '../lib/petSheet';
import { answerPhonePet, hasPhonePet, syncPhonePet } from '../lib/phonePet';
import { useThemeName } from '../state/looks';
import { useUI } from '../state/ui';
import { goTo } from './Pet';

export function DeskPetLink() {
  return hasDesk() ? <Link /> : hasPhonePet() ? <PhoneLink /> : null;
}

/** Show what it found. */
function show(to: DeskGo) {
  // Past the title screen, if it is still there.
  if (document.querySelector('.splash.title')) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  if (to.spaceId && to.spaceId !== useUI.getState().spaceId) useUI.getState().setSpace(to.spaceId);
  goTo(to.id, to.blockId);
}

/** On a phone: it stands over the other apps, drawn by the native side (lib/phonePet). */
function PhoneLink() {
  const out = useUI((s) => s.pet && s.petDesk);
  const theme = useThemeName();
  const coarse = useUI((s) => s.emojiStyle === 'pixel');
  const motion = useUI((s) => s.motion);
  const id = `1|${theme}|${coarse}`;
  const now = useRef({ out, coarse, motion, id });
  now.current = { out, coarse, motion, id };
  const sheet = useRef({ id: '', data: '' });
  /** Turned on just now: the phone's setting for it is opened once (`there`: it is on the screen). */
  const asking = useRef<'' | 'ask' | 'asked' | 'there'>('');
  useEffect(() => {
    const f = () => {
      if (document.visibilityState === 'hidden' && asking.current === 'asked') asking.current = 'there';
    };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
  const before = useRef(out);
  if (out !== before.current) asking.current = out ? 'ask' : '';
  before.current = out;

  useEffect(
    () =>
      answerPhonePet((s) => {
        const off = (why?: string) => {
          // (After this answer.)
          setTimeout(() => {
            useUI.getState().setPetDesk(false);
            if (why) useUI.getState().showToast(why);
          });
        };
        if (s.want) {
          try {
            const to = JSON.parse(s.want) as DeskGo;
            setTimeout(() => show(to));
          } catch {
            /* not a page */
          }
        }
        const { out, coarse, motion, id } = now.current;
        const words = { title: tx('EYES 桌寵'), text: tx('點桌寵就能問；拖到下方的 ✕ 可以收起來'), ask: tx('問桌寵'), away: tx('收起來') };
        const answer = { on: out, id, coarse, motion, words };
        if (!out) return answer;
        if (s.away) {
          off();
          return { ...answer, on: false };
        }
        if (!s.allowed) {
          if (asking.current === 'ask') {
            asking.current = 'asked';
            return { ...answer, on: false, ask: true };
          }
          // Back from the phone's setting without it (or it was taken back later).
          if (asking.current !== 'asked' && document.visibilityState === 'visible') off(tx('手機還沒有允許 EYES 顯示在其他應用程式上層，桌寵先留在 EYES 裡。'));
          return { ...answer, on: false };
        }
        asking.current = '';
        if (s.id === id) return answer;
        // Its picture in this look first.
        if (sheet.current.id !== id) return null;
        return { ...answer, sheet: sheet.current.data };
      }),
    [],
  );
  useEffect(() => {
    let on = true;
    syncPhonePet();
    if (out)
      petSheetData(theme, coarse)
        .then((data) => {
          if (!on) return;
          sheet.current = { id, data };
          syncPhonePet();
        })
        .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [out, theme, coarse, motion, id]);
  return null;
}

function Link() {
  const out = useUI((s) => s.pet && s.petDesk);
  const { theme, emojiStyle, font, motion, spaceId } = useUI();
  useEffect(() => {
    desk('show', { on: out }).catch((e) => {
      if (!out) return;
      useUI.getState().setPetDesk(false);
      useUI.getState().showToast(tx('桌寵沒辦法到桌面上：{0}', String(e)));
    });
  }, [out]);
  useEffect(() => {
    if (out) void desk('tell', { looks: { theme, emojiStyle, font, motion, spaceId, lang } satisfies DeskLooks }).catch(() => undefined);
  }, [out, theme, emojiStyle, font, motion, spaceId]);
  useEffect(() => {
    // What is typed but not yet written (the same as when a page is left).
    const flush = () => window.dispatchEvent(new Event('pagehide'));
    const off = [
      hear<DeskGo>('desk-go', show),
      hear<null>('desk-home', () => useUI.getState().setPetDesk(false)),
      hear<null>('desk-hidden', flush),
      hear<null>('desk-quit', flush),
    ];
    return () => off.forEach((f) => f());
  }, []);
  return null;
}
