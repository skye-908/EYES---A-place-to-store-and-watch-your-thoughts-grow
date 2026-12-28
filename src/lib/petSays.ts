// What the 桌寵 says by itself outside EYES when it is tapped, and when the screen is
// unlocked. On a phone the same is picked by scripts/EyesPet.kt (`EyesSays`), with the app
// closed, from what the page last handed over: keep the two in step.
import { sharedAt } from '../db/shared';
import type { EyesObject, Space } from '../db/schema';
import { tx } from '../i18n';
import { dayKey } from './activity';
import { laterItems } from './blocks';
import { greetingComma, greetingFor, greetingSlot } from './greeting';
import { cuesOf, type Cues } from './petCues';
import { dailyDays, didOn, isDaily, noon } from './tasks';

/** Where a tap on what it says goes. */
export interface SayGo {
  id: string;
  blockId?: string;
  markId?: string;
  /** Not a page: the 任務 page. */
  view?: 'tasks';
}
export interface Say {
  text: string;
  to?: SayGo;
}
export interface Says {
  spaceId: string;
  /** Of the daily tasks: the weekdays each is for, and the days done, of those that can matter. */
  daily: (Say & { id: string; days: string; did: string[] })[];
  later: Say[];
  shared: Say[];
  /** For each of the four times of day. */
  greet: string[];
  /** Back at the phone or computer. */
  back: string[];
  /** …and by what is done there. */
  cues: Cues;
}

const MOST = 20;
const LONG = 60;
export const short = (s: string) => {
  const t = s.replace(/\s+/g, ' ').trim() || tx('未命名');
  return t.length > LONG ? `${t.slice(0, LONG - 1)}…` : t;
};

/** All it could say about a space. */
export function saysOf(space: Pick<Space, 'id' | 'name' | 'greetings'>, all: EyesObject[], now = Date.now()): Says {
  const live = all.filter((o) => !o.isArchived && !o.isTemplate && !o.deletedAt);
  const name = short(space.name);
  return {
    spaceId: space.id,
    daily: live
      .filter(isDaily)
      .slice(0, MOST)
      .map((o) => ({
        id: o.id,
        text: tx('{0}，您今天還沒完成{1}，去看看嗎？', name, short(o.name)),
        to: { id: '', view: 'tasks' },
        days: dailyDays(o),
        // Tomorrow too: the phone may have crossed into another time zone.
        did: [-1, 0, 1].map((i) => dayKey(noon(now, i))).filter((d) => didOn(o, d)),
      })),
    later: live
      .flatMap((o) => laterItems(o).map((x) => ({ o, ...x })))
      .sort((a, b) => b.t.at - a.t.at)
      .slice(0, MOST)
      .map((x) => ({ text: tx('趁還閒著，您要記錄一下{0}嗎？', short(x.t.name)), to: { id: x.o.id, blockId: x.blockId, ...(x.id !== x.blockId ? { markId: x.id } : {}) } })),
    shared: live
      .filter((o) => sharedAt(o))
      .sort((a, b) => sharedAt(b) - sharedAt(a))
      .slice(0, MOST)
      .map((o) => ({ text: tx('檔案{0}已收錄，您要整理這份世界線資訊嗎？', short(o.name)), to: { id: o.id } })),
    greet: [0, 5, 12, 18].map((h) => {
      const g = greetingFor(space, h);
      return `${g}${greetingComma(g)}${name}`;
    }),
    back: [tx('回來了嗎？{0}', name), tx('有什麼新的靈感呢？'), tx('走吧，世界線還沒結束呢。')],
    cues: cuesOf(name),
  };
}
/** What was shared is kept. */
export const savedLine = (name: string): string => tx('{0}已收錄至EYES。', short(name));

/** One of the kinds there is something of, then one of it; not `last` again when there is another. */
export function pickSay(s: Says, now = Date.now(), random = Math.random, last = ''): Say {
  const day = dayKey(now);
  const weekday = String(new Date(now).getDay());
  const kinds: Say[][] = [s.daily.filter((d) => d.days.includes(weekday) && !d.did.includes(day)), s.later, s.shared, [{ text: s.greet[greetingSlot(new Date(now).getHours())] }]];
  return one(kinds, random, last);
}
export const pickBack = (s: Says, random = Math.random, last = ''): Say => one([s.back.map((text) => ({ text }))], random, last);
function one(kinds: Say[][], random: () => number, last: string): Say {
  const some = (list: Say[][]) => list.map((k) => k.filter((x) => x.text !== last)).filter((k) => k.length);
  const from = some(kinds).length ? some(kinds) : kinds.filter((k) => k.length);
  const kind = from[Math.floor(random() * from.length)];
  return kind[Math.floor(random() * kind.length)];
}
