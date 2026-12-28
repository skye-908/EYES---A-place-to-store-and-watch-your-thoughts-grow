// What the 桌寵 says of what is done in EYES itself: when it is opened, when it has been in
// front for long, and when a task is ticked. (Of other apps: DeskPet.tsx, scripts/EyesPet.kt.)
import { useEffect, useMemo } from 'react';
import { hasPhonePet } from '../lib/phonePet';
import { cuesOf, Watcher } from '../lib/petCues';
import { short } from '../lib/petSays';
import { useSpace } from '../state/space';
import { isMobile, useUI } from '../state/ui';
import { petSayOne, usePet } from './Pet';

/** (One for as long as the app runs: another space is not another visit.) */
const watcher = new Watcher();
let cheered = -Infinity;

/** In front, past the loading screen. */
const here = () => document.visibilityState === 'visible' && (hasPhonePet() || document.hasFocus()) && !document.querySelector('.splash');
/** Not over what is being typed on a phone, nor in the middle of something it says. */
const free = () => {
  const { open, said } = usePet.getState();
  return !open && !said && !(isMobile() && document.body.classList.contains('editing'));
};

export function PetCues() {
  const on = useUI((s) => s.pet && s.petTalk);
  return on ? <On /> : null;
}
function On() {
  const name = useSpace().space.name;
  const cues = useMemo(() => cuesOf(short(name)), [name]);
  useEffect(() => {
    const t = setInterval(() => {
      const cue = watcher.see(cues, here() ? 'eyes' : null, Date.now(), free);
      if (cue) petSayOne(cue.lines);
    }, 2000);
    const did = () => {
      // (Several ticked one after another: once.)
      if (Date.now() - cheered < 20_000 || usePet.getState().open) return;
      cheered = Date.now();
      petSayOne(cues.done);
    };
    window.addEventListener('eyes:did', did);
    return () => {
      clearInterval(t);
      window.removeEventListener('eyes:did', did);
    };
  }, [cues]);
  return null;
}
