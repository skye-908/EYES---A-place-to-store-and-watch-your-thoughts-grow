// The 桌寵's speech bubble: what it says, and the way to ask it when it was pressed.
import { useEffect, useMemo, useState } from 'react';
import { tx } from '../i18n';
import { pickBack, pickSay, saysOf, type Say, type SayGo, type Says } from '../lib/petSays';
import { useSpace } from '../state/space';
import { useToday } from '../state/today';

/** How long it stays when nobody touches it. */
export const SAY_MS = 10_000;
/** …over a game. */
export const PEEK_MS = 6_000;

export function useSays(): Says {
  const { space, all } = useSpace();
  const today = useToday();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  return useMemo(() => saysOf(space, all), [space, all, today]);
}

let last = '';
/** Something about the space that is open; `back`: the screen was just unlocked. */
export function OwnSay({ back, ...rest }: { back?: boolean; ask?: () => void; go: (to: SayGo) => void; close: () => void }) {
  const says = useSays();
  const [say] = useState(() => (back ? pickBack(says, Math.random, last) : pickSay(says, Date.now(), Math.random, last)));
  last = say.text;
  return <SayBubble say={say} {...rest} />;
}

export function SayBubble({ say, ask, go, close, style, ms = SAY_MS }: { say: Say; ms?: number; ask?: () => void; go?: (to: SayGo) => void; close: () => void; style?: React.CSSProperties }) {
  useEffect(() => {
    const t = setTimeout(close, ms);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [say.text]);
  const to = say.to;
  return (
    <section className="pet-say" role="status" style={style}>
      {to && go ? (
        <button className="pet-say-text" onClick={() => go(to)}>
          {say.text} <span aria-hidden="true">›</span>
        </button>
      ) : (
        <p className="pet-say-text">{say.text}</p>
      )}
      {ask && (
        <button className="btn small primary" onClick={ask}>
          {tx('詢問 EYE-WIT')}
        </button>
      )}
    </section>
  );
}
