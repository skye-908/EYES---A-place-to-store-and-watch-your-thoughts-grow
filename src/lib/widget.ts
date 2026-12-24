// The 任務 and 編輯紀錄 widgets on Android's home screen: the page hands over the tasks, and takes what was
// ticked there. The bridge (scripts/android-widget.mjs) takes nothing, as any frame could
// call it: sync() makes the app fetch the list from here.
import { create } from 'zustand';
import type { EyesObject } from '../db/schema';
import { dayKey } from './activity';
import type { WidgetArt } from './widgetArt';
import { DONE_AT_KEY, dailyDays, didOn, isDaily, noon } from './tasks';

export interface WidgetTask {
  id: string;
  name: string;
  note: string;
  /** Weekdays of a daily task, '' for a to-do. */
  days: string;
  /** Daily: the days done, of those that can still matter. */
  did: string[];
  /** To-do. */
  done: boolean;
  /** To-do: the day it was done (shown until that day ends). */
  doneDay: string;
  /** Of its category; '' = the app's own. */
  color: string;
  /** In the art's icons. */
  icon: string;
}
export interface WidgetTick {
  id: string;
  daily: boolean;
  day: string;
  on: boolean;
  at: number;
  seq: number;
}
export interface WidgetData {
  title: string;
  dailyName: string;
  todoName: string;
  newName: string;
  empty: string;
  allDone: string;
  /** 週日 to 週六, for the date. */
  days: string[];
  colors: { bg: string; panel: string; line: string; text: string; soft: string; accent: string };
  tasks: WidgetTask[];
  /** The 編輯紀錄 widget: `counts` per day; `months` YYYY-MM → its name; {0} in `today` is a number. */
  activity: { title: string; today: string; months: Record<string, string>; week: string[]; counts: Record<string, number> };
}

const w = window as unknown as {
  EyesWidget?: { sync: () => void };
  __eyesWidget?: (ticks: WidgetTick[], want: string, have: string) => unknown;
  __eyesWidgetStatus?: (s: WidgetStatus) => void;
};
export interface WidgetStatus {
  /** The phone lets apps offer a widget. */
  canPin: boolean;
  /** How many are on the home screen. */
  placed: number;
  /** …of the 編輯紀錄 calendar. */
  activity: number;
}
export const useWidgetStatus = create<{ status: WidgetStatus | null }>(() => ({ status: null }));
export const hasWidget = (): boolean => typeof w.EyesWidget?.sync === 'function';

/** As much of a task as the widget shows. `note`: under its name. */
export function widgetTask(o: EyesObject, note: string, color: string, icon: string, now = Date.now()): WidgetTask {
  const daily = isDaily(o);
  const doneAt = Number(o.relations[DONE_AT_KEY]) || 0;
  return {
    id: o.id,
    name: o.name,
    note,
    days: dailyDays(o),
    // Tomorrow too: the phone may have crossed into another time zone.
    did: daily ? [-1, 0, 1].map((i) => dayKey(noon(now, i))).filter((d) => didOn(o, d)) : [],
    done: !daily && !!o.relations.done,
    doneDay: !daily && o.relations.done && doneAt ? dayKey(doneAt) : '',
    color,
    icon,
  };
}

let data: WidgetData | null = null;
let art: WidgetArt | null = null;
let took = 0;
let taking = Promise.resolve();
let pin: '' | 'tasks' | 'activity' = '';

/** Answer the app when it asks. `take` keeps one tick; `open` when the widget opened the app. */
export function startWidget(take: (tick: WidgetTick) => Promise<void>, open: (want: string) => void): () => void {
  if (!hasWidget()) return () => undefined;
  w.__eyesWidgetStatus = (status) => useWidgetStatus.setState({ status });
  let asked = 0;
  w.__eyesWidget = (ticks, want, have) => {
    if (!data) return null; // not loaded yet: asked again with the first list
    const fresh = ticks.filter((t) => t.seq > Math.max(took, asked));
    if (fresh.length) {
      asked = Math.max(...fresh.map((t) => t.seq));
      const upTo = asked;
      taking = taking
        .then(async () => {
          for (const t of fresh) await take(t);
          // The list has them a moment later; until then the app keeps showing its own ticks.
          await new Promise((r) => setTimeout(r, 600));
          took = upTo;
          w.EyesWidget?.sync();
        })
        .catch(() => {
          asked = took; // still kept by the app: at the next sync
        });
    }
    if (want) setTimeout(() => open(want), 0);
    const answer = { ...data, took, pin, ...(art && art.id !== have ? { art } : {}) };
    pin = '';
    return answer;
  };
  const onShow = () => document.visibilityState === 'visible' && w.EyesWidget?.sync();
  document.addEventListener('visibilitychange', onShow);
  return () => {
    document.removeEventListener('visibilitychange', onShow);
    delete w.__eyesWidget;
  };
}

export function setWidget(next: WidgetData, letters: WidgetArt): void {
  data = next;
  art = letters;
  w.EyesWidget?.sync();
}
/** Ask the phone to put the widget on its home screen. */
export function pinWidget(which: 'tasks' | 'activity'): void {
  pin = which;
  w.EyesWidget?.sync();
}
