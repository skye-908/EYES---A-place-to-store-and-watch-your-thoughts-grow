// 走走看 without a keyboard: four buttons, held down to go on walking. (Shown where there is a touch screen.)
import { useEffect, useRef } from 'react';
import { Glyph } from './draw';
import { tx } from '../../i18n';

const WAYS = [
  ['up', tx('往上走'), 0, -1],
  ['left', tx('往左走'), -1, 0],
  ['right', tx('往右走'), 1, 0],
  ['down', tx('往下走'), 0, 1],
] as const;
const WAIT_MS = 320;
const EACH_MS = 120;

export function DirectionPad({ step }: { step: (dx: number, dy: number) => void }) {
  const live = useRef(step);
  live.current = step;
  const timer = useRef(0);
  const stop = () => clearTimeout(timer.current);
  useEffect(() => stop, []);
  const go = (dx: number, dy: number, wait: number) => {
    stop();
    live.current(dx, dy);
    timer.current = window.setTimeout(() => go(dx, dy, EACH_MS), wait);
  };
  return (
    <div className="map-pad" role="group" aria-label={tx('方向鍵')}>
      {WAYS.map(([way, label, dx, dy]) => (
        <button
          key={way}
          className={`map-pad-${way}`}
          aria-label={label}
          onPointerDown={(e) => {
            if (e.button) return;
            e.currentTarget.releasePointerCapture?.(e.pointerId); // (sliding off it stops)
            go(dx, dy, WAIT_MS);
          }}
          onPointerUp={stop}
          onPointerLeave={stop}
          onPointerCancel={stop}
          onContextMenu={(e) => e.preventDefault()}
          onClick={(e) => e.detail === 0 && step(dx, dy)}
        >
          <Glyph name="walk" size={22} />
        </button>
      ))}
    </div>
  );
}
