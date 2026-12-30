// The app's side of the 桌寵 outside it (on the desktop, or over the phone's other apps):
// brings it out and keeps its looks in step, and opens what it found. And of 快速記錄.
import { useEffect, useMemo, useRef } from 'react';
import { lang, tx } from '../i18n';
import { applyQuick, useQuick } from '../lib/quick';
import { desk, hasDesk, hear, type DeskGo, type DeskLooks } from '../lib/desk';
import { petSheetData } from '../lib/petSheet';
import { cueLines } from '../lib/petCues';
import type { Says } from '../lib/petSays';
import { answerPhonePet, hasPhonePet, syncPhonePet, usePhoneSay, type PhonePetWant } from '../lib/phonePet';
import { widgetArt, type WidgetArt } from '../lib/widgetArt';
import { useThemeName } from '../state/looks';
import { navigate } from '../state/router';
import { useUI } from '../state/ui';
import { goTo } from './Pet';
import { useSays } from './PetSays';
import { setTab } from './Tasks';
import { colorsNow } from './TaskWidget';

export function DeskPetLink() {
  return hasDesk() ? <Link /> : hasPhonePet() ? <PhoneLink /> : null;
}

/** Show what it found, or spoke of. */
function show(to: DeskGo) {
  // Past the title screen, if it is still there.
  if (document.querySelector('.splash.title')) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
  if (to.spaceId && to.spaceId !== useUI.getState().spaceId) useUI.getState().setSpace(to.spaceId);
  if (to.view === 'tasks') {
    setTab('daily');
    navigate({ name: 'tasks' });
  } else goTo(to.id, to.blockId, to.markId);
}

/** On a phone: it stands over the other apps, drawn by the native side (lib/phonePet). */
function PhoneLink() {
  const out = useUI((s) => s.pet && s.petDesk);
  const theme = useThemeName();
  const motion = useUI((s) => s.motion);
  const id = `2|${theme}`;
  const drift = useUI((s) => s.petDrift);
  const speaks = useUI((s) => s.petTalk);
  const aware = useUI((s) => s.petTalk && s.petAware);
  const mine = useUI((s) => s.petApps);
  const now = useRef({ out, motion, drift, id, speaks, aware, mine });
  now.current = { out, motion, drift, id, speaks, aware, mine };
  const sheet = useRef({ id: '', data: '' });
  /** What it can say, and the letters for it. */
  const talk = useRef<{ says: PhonePetWant['says']; letters?: WidgetArt; say: string }>({ says: undefined, say: '' });
  /** Turned on just now: the phone's setting for it is opened once (`there`: it is on the screen). */
  const asking = useRef<'' | 'ask' | 'asked' | 'there'>('');
  /** The same for the other one: which app is in front. */
  const askingUse = useRef<'' | 'ask' | 'asked' | 'there'>('');
  useEffect(() => {
    const f = () => {
      if (document.visibilityState !== 'hidden') return;
      if (asking.current === 'asked') asking.current = 'there';
      if (askingUse.current === 'asked') askingUse.current = 'there';
    };
    document.addEventListener('visibilitychange', f);
    return () => document.removeEventListener('visibilitychange', f);
  }, []);
  const before = useRef(out);
  if (out !== before.current) asking.current = out ? 'ask' : '';
  before.current = out;
  const beforeUse = useRef(aware);
  if (aware !== beforeUse.current) askingUse.current = aware ? 'ask' : '';
  beforeUse.current = aware;

  useEffect(
    () =>
      answerPhonePet((s) => {
        if (s.want) {
          try {
            const to = JSON.parse(s.want) as DeskGo;
            setTimeout(() => show(to));
          } catch {
            /* not a page */
          }
        }
        const { out, motion, drift, id, speaks, aware, mine } = now.current;
        const words = { title: tx('EYES 桌寵'), text: tx('點桌寵聽它說話或問它；拖到下方的 ✕ 會先收起來，下次打開 EYES 再出現'), ask: tx('詢問 EYE-WIT'), away: tx('收起來'), talk: tx('詢問 EYE-WIT') };
        const answer: PhonePetWant = { on: out, id, motion, drift, words, talk: speaks, aware: aware && s.usage === true, mine };
        if (!out) return answer;
        if (!s.allowed) {
          if (asking.current === 'ask') {
            asking.current = 'asked';
            return { ...answer, on: false, ask: true };
          }
          // Back from the phone's setting without it (or it was taken back later).
          if (asking.current !== 'asked' && document.visibilityState === 'visible')
            // (After this answer.)
            setTimeout(() => {
              useUI.getState().setPetDesk(false);
              useUI.getState().showToast(tx('手機還沒有允許 EYES 顯示在其他應用程式上層，桌寵先留在 EYES 裡。'));
            });
          return { ...answer, on: false };
        }
        asking.current = '';
        // Its picture in this look first.
        if (s.id !== id && sheet.current.id !== id) return null;
        let askUsage = false;
        if (aware && !s.usage) {
          if (askingUse.current === 'ask') {
            askingUse.current = 'asked';
            askUsage = true;
          } else if (askingUse.current !== 'asked' && document.visibilityState === 'visible')
            setTimeout(() => {
              useUI.getState().setPetAware(false);
              useUI.getState().showToast(tx('手機還沒有允許 EYES 的「使用情況存取權」，桌寵看不到你在用什麼 App。'));
            });
        } else if (aware) askingUse.current = '';
        const { says, letters, say } = talk.current;
        talk.current.say = '';
        return {
          ...answer,
          ...(s.id === id ? {} : { sheet: sheet.current.data }),
          ...(says ? { says } : {}),
          ...(letters && letters.id !== s.letters ? { letters } : {}),
          ...(say ? { say } : {}),
          ...(askUsage ? { askUsage } : {}),
        };
      }),
    [],
  );
  useEffect(() => {
    let on = true;
    syncPhonePet();
    if (out)
      petSheetData(theme)
        .then((data) => {
          if (!on) return;
          sheet.current = { id, data };
          syncPhonePet();
        })
        .catch(() => undefined);
    return () => {
      on = false;
    };
  }, [out, theme, motion, drift, id, speaks, aware, mine]);
  return out ? <PhoneSays talk={talk.current} /> : null;
}

/** Hands over what it can say, in the app's letters, each time that changes. */
function PhoneSays({ talk }: { talk: { says: PhonePetWant['says']; letters?: WidgetArt; say: string } }) {
  const says = useSays();
  const text = useMemo(() => JSON.stringify(says), [says]);
  const say = usePhoneSay((s) => s.text);
  const theme = useThemeName();
  const font = useUI((s) => s.font);
  const pixel = useUI((s) => s.emojiStyle === 'pixel');
  useEffect(() => {
    let old = false;
    const send = async () => {
      const s = JSON.parse(text) as Says;
      const all = [...s.daily, ...s.later, ...s.shared].map((x) => x.text);
      const letters = await widgetArt([...all, ...s.greet, ...s.back, ...cueLines(s.cues), tx('詢問 EYE-WIT'), '›', say], [], pixel, getComputedStyle(document.body).fontFamily, 'pet');
      if (old) return;
      const c = colorsNow(['panel', 'line-strong', 'text', 'solid', 'on-solid']);
      talk.says = { ...s, colors: { panel: c.panel, line: c['line-strong'], text: c.text, accent: c.solid, on: c['on-solid'] } };
      talk.letters = letters;
      if (say) {
        talk.say = say;
        usePhoneSay.setState({ text: '' });
      }
      syncPhonePet();
    };
    // What it is to say now does not wait.
    const t = setTimeout(() => void send(), say ? 50 : 700);
    return () => {
      old = true;
      clearTimeout(t);
    };
  }, [text, say, theme, font, pixel, talk]);
  return null;
}

function Link() {
  const { on, keys, stay } = useQuick();
  useEffect(() => void applyQuick({ on, keys, stay }), [on, keys, stay]);
  const out = useUI((s) => s.pet && s.petDesk);
  const { theme, emojiStyle, font, motion, petDrift, petTalk, petAware, petApps, spaceId } = useUI();
  useEffect(() => {
    desk('show', { on: out }).catch((e) => {
      if (!out) return;
      useUI.getState().setPetDesk(false);
      useUI.getState().showToast(tx('桌寵沒辦法到桌面上：{0}', String(e)));
    });
  }, [out]);
  useEffect(() => {
    if (out) void desk('tell', { looks: { theme, emojiStyle, font, motion, petDrift, petTalk, petAware, petApps, spaceId, lang } satisfies DeskLooks }).catch(() => undefined);
  }, [out, theme, emojiStyle, font, motion, petDrift, petTalk, petAware, petApps, spaceId]);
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
