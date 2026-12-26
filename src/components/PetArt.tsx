// The 桌寵's looks: a mechanical eye. Its frames are in assets/pet-eye.webp, 8 to a
// row, each in a cell of 104 by 72, by what the row shows; its colour is the theme's
// (lib/petSheet).
import { useEffect, useState } from 'react';
import { COLS, petSheet, ROWS } from '../lib/petSheet';
import { useThemeName } from '../state/looks';
import { useUI } from '../state/ui';

export type PetMood = 'idle' | 'think' | 'happy' | 'sad' | 'sleep' | 'left' | 'right';
/** Where it looks, an eighth of a turn each: 0 to the right, 2 up, 4 to the left, 6 down. */
export type Look = 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7;

const ROW = { ahead: 0, right: 1, left: 2, blink: 3, happy: 4, sad: 7, sleep: 8, around: 9, look: 10 };
/** The row, the frame in it, and for how long (ms). */
type Frame = [row: number, col: number, ms: number];
const row = (r: number, n: number, ms: number): Frame[] => Array.from({ length: n }, (_, i) => [r, i, ms]);
const PLAY: Record<Exclude<PetMood, 'idle'>, Frame[]> = {
  think: row(ROW.around, 8, 110),
  happy: row(ROW.happy, 5, 140),
  sad: row(ROW.sad, 6, 420),
  sleep: row(ROW.sleep, 6, 700),
  left: row(ROW.left, 8, 110),
  right: row(ROW.right, 8, 110),
};
const BLINK: Frame[] = [
  [ROW.blink, 3, 60],
  [ROW.blink, 1, 50],
  [ROW.blink, 2, 90],
  [ROW.blink, 1, 50],
  [ROW.blink, 3, 60],
];

/** Open for a while (`null`: where it looks), now and then a glance aside, and a blink. */
function idling(glance: boolean): (Frame | [null, null, number])[] {
  const rest = () => 1800 + Math.random() * 2600;
  const aside: Frame[] = glance && Math.random() < 0.4 ? [[ROW.look, Math.floor(Math.random() * 8), 900]] : [];
  return [[null, null, rest()], ...aside, [null, null, rest()], ...BLINK];
}

export function PetArt({ mood = 'idle', look, width = 72 }: { mood?: PetMood; look?: Look | null; width?: number }) {
  const motion = useUI((s) => s.motion);
  const coarse = useUI((s) => s.emojiStyle === 'pixel');
  const theme = useThemeName();
  const [sheet, setSheet] = useState('');
  useEffect(() => {
    let on = true;
    void petSheet(theme, coarse).then((url) => on && setSheet(url));
    return () => {
      on = false;
    };
  }, [theme, coarse]);
  const [at, setAt] = useState<[number, number] | null>(null);
  useEffect(() => {
    const first = mood === 'idle' ? null : PLAY[mood][0];
    setAt(first && [first[0], first[1]]);
    if (!motion || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let t: ReturnType<typeof setTimeout>;
    let list: ReturnType<typeof idling> = [];
    const step = () => {
      if (!list.length) list = mood === 'idle' ? idling(look === undefined) : [...PLAY[mood]];
      const [r, c, ms] = list.shift()!;
      setAt(r === null ? null : [r, c]);
      t = setTimeout(step, ms);
    };
    step();
    return () => clearTimeout(t);
  }, [mood, motion, look === undefined]); // eslint-disable-line react-hooks/exhaustive-deps

  const [r, c] = at ?? (look === undefined || look === null ? [ROW.ahead, 0] : [ROW.look, look]);
  return (
    <span
      className={`pet-art ${mood} ${coarse ? 'coarse' : ''}`}
      aria-hidden="true"
      style={{
        width,
        height: Math.round((width * 72) / 104),
        backgroundImage: sheet && `url("${sheet}")`,
        backgroundSize: `${COLS * 100}% ${ROWS * 100}%`,
        backgroundPosition: `${(c / (COLS - 1)) * 100}% ${(r / (ROWS - 1)) * 100}%`,
      }}
    />
  );
}
