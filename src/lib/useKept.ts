// A field whose text is saved later (after a pause, or when it loses the focus), and must
// not be lost when it goes away first: a swipe to the next page, the back gesture, the app
// closed or put in the background. None of these takes the focus from it.
import { useEffect, useState } from 'react';

class Kept {
  private save: (() => void) | null = null;
  private timer: number | undefined;
  /** Something was typed: `save` writes it, after `wait` ms at the latest (0: only when flushed). */
  touch(save: () => void, wait = 0): void {
    this.save = save;
    window.clearTimeout(this.timer);
    if (wait) this.timer = window.setTimeout(this.flush, wait);
  }
  flush = (): void => {
    window.clearTimeout(this.timer);
    const save = this.save;
    this.save = null;
    save?.();
  };
  drop(): void {
    window.clearTimeout(this.timer);
    this.save = null;
  }
}

export function useKept(): Kept {
  const [kept] = useState(() => new Kept());
  useEffect(() => {
    const onHide = () => {
      if (document.visibilityState === 'hidden') kept.flush();
    };
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pagehide', kept.flush);
    return () => {
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pagehide', kept.flush);
      kept.flush();
    };
  }, [kept]);
  return kept;
}
