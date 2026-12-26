// The 桌寵's looks. A stand-in drawn here, until it has its own pictures: whatever
// replaces it only has to show the four moods.
import type { ReactElement } from 'react';

export type PetMood = 'idle' | 'think' | 'happy' | 'sad';

const BODY = [
  '...oo......oo...',
  '..obbo....obbo..',
  '..obbboooobbbo..',
  '.obbbbbbbbbbbbo.',
  '.obbbbbbbbbbbbo.',
  'obbbbbbbbbbbbbbo',
  'obbbbbbbbbbbbbbo',
  'obbbbbbbbbbbbbbo',
  'obbbbbbbbbbbbbbo',
  'obbbbbbbbbbbbbbo',
  'obbbbbbbbbbbbbso',
  '.osbbbbbbbbbsso.',
  '.ossssssssssso..',
  '..oossoooossoo..',
  '....oo....oo....',
];
const EYE: Record<PetMood, string[]> = {
  idle: ['..oooo..', '.owwwwo.', 'owwppwwo', 'owwppwwo', '.owwwwo.', '..oooo..'],
  think: ['..oooo..', '.owppwo.', 'owwppwwo', 'owwwwwwo', '.owwwwo.', '..oooo..'],
  happy: ['..oooo..', '.owppwo.', 'owpwpppo', 'owppppwo', '.oppppo.', '..oooo..'],
  sad: ['........', 'oooooooo', 'owwppwwo', '.owppwo.', '..oooo..', '........'],
};
const FILL: Record<string, string> = { o: 'var(--pet-line)', b: 'var(--pet-body)', s: 'var(--pet-shade)', w: '#fff', p: 'var(--pet-line)' };

function rows(art: string[], dx = 0, dy = 0): ReactElement[] {
  // One rectangle per run of a colour (single pixels would show seams).
  return art.flatMap((row, y) =>
    [...row.matchAll(/([a-z])\1*/g)].map((m) => <rect key={`${dx}-${m.index}-${y}`} x={dx + m.index} y={dy + y} width={m[0].length} height={1} fill={FILL[m[1]]} />),
  );
}

export function PetArt({ mood = 'idle', size = 56 }: { mood?: PetMood; size?: number }) {
  return (
    <svg className={`pet-art ${mood}`} viewBox="0 0 16 15" width={size} height={(size * 15) / 16} shapeRendering="crispEdges" aria-hidden="true">
      {rows(BODY)}
      <g className="pet-eye">{rows(EYE[mood], 4, 4)}</g>
    </svg>
  );
}
