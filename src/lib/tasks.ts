// 每日任務 and 待辦事項: both are task objects. A daily task has its weekdays in `__daily`
// ("0123456", 0 = Sunday) and one mark per day it was done, so that it starts each day
// open, and marks made on several devices add up when they sync. A to-do has the plain
// 完成 checkbox. Everything that shows or sets 完成 goes through isDone / doneChange.
import type { EyesObject, RelationValue } from '../db/schema';
import { dayKey } from './activity';

export const DAILY_KEY = '__daily';
export const REMIND_KEY = '__remind';
export const DONE_AT_KEY = '__doneAt';
export const CATEGORY_KEY = 'taskCategory';
const DID = '__did:';
export const didKey = (day: string) => DID + day;
export const isDidKey = (k: string) => k.startsWith(DID);
export const EVERY_DAY = '0123456';

type Task = Pick<EyesObject, 'relations'>;

/** The weekdays of a daily task ('' = not a daily one). */
export const dailyDays = (o: Task): string => (typeof o.relations[DAILY_KEY] === 'string' ? (o.relations[DAILY_KEY] as string) : '');
export const isDaily = (o: Task): boolean => dailyDays(o) !== '';
export const didOn = (o: Task, day: string): boolean => !!o.relations[didKey(day)];
export const isDone = (o: Task, now = Date.now()): boolean => (isDaily(o) ? didOn(o, dayKey(now)) : !!o.relations.done);
export const dueOf = (o: Task): number | null => (typeof o.relations.dueDate === 'number' ? o.relations.dueDate : null);
/** "HH:mm", or ''. */
export const remindOf = (o: Task): string => (/^\d\d:\d\d$/.test(String(o.relations[REMIND_KEY] ?? '')) ? String(o.relations[REMIND_KEY]) : '');
export const categoryOf = (o: Task): string => {
  const v = o.relations[CATEGORY_KEY];
  return Array.isArray(v) ? (v[0] ?? '') : v ? String(v) : '';
};

/** The relations with 完成 set: today's mark for a daily task. */
export function doneChange(relations: EyesObject['relations'], value: RelationValue, now = Date.now()): EyesObject['relations'] {
  if (isDaily({ relations })) return { ...relations, [didKey(dayKey(now))]: value ? true : null };
  return { ...relations, done: value, [DONE_AT_KEY]: value ? now : null };
}

/** Noon of the day `offset` days from `t` (noon: a change of clocks never moves it to another day). */
export function noon(t: number, offset = 0): number {
  const d = new Date(t);
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return d.getTime();
}
export const onDay = (o: Task, t: number): boolean => dailyDays(o).includes(String(new Date(t).getDay()));

/** The days in a row it was done, of those it is set for. Today counts once done, and breaks nothing before. */
export function streak(o: Task, now = Date.now()): number {
  if (!isDaily(o)) return 0;
  let n = didOn(o, dayKey(now)) ? 1 : 0;
  for (let i = 1; i < 3700; i++) {
    const t = noon(now, -i);
    if (didOn(o, dayKey(t))) n++;
    else if (onDay(o, t)) break;
  }
  return n;
}

/** Listed for today: a daily task of this weekday, a to-do due by today, and what was done today. */
export function isToday(o: Task, now = Date.now()): boolean {
  if (isDaily(o)) return onDay(o, now) || isDone(o, now);
  if (o.relations.done) return doneToday(o, now);
  const due = dueOf(o);
  return due !== null && dayKey(due) <= dayKey(now);
}
export const doneToday = (o: Task, now = Date.now()): boolean => {
  const at = Number(o.relations[DONE_AT_KEY]) || 0;
  return !!o.relations.done && at > 0 && dayKey(at) === dayKey(now);
};
export const isOverdue = (o: Task, now = Date.now()): boolean => {
  const due = dueOf(o);
  return !isDaily(o) && !o.relations.done && due !== null && dayKey(due) < dayKey(now);
};

/** Daily tasks first, then to-dos by their date; the same order done or not. */
export function sortTasks<T extends EyesObject>(list: T[]): T[] {
  return [...list].sort(
    (a, b) => Number(isDaily(b)) - Number(isDaily(a)) || (isDaily(a) ? 0 : (dueOf(a) ?? Infinity) - (dueOf(b) ?? Infinity) || 0) || a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1),
  );
}

/** How many days ahead a daily task's reminders are scheduled (again each time EYES opens). */
const AHEAD = 14;

/** When to remind of a task: a daily one on each of its days not done yet, a to-do on its date. */
export function reminderTimes(o: Task, now = Date.now()): number[] {
  const time = remindOf(o);
  if (!time) return [];
  const [h, m] = time.split(':').map(Number);
  const at = (t: number) => new Date(t).setHours(h, m, 0, 0);
  if (!isDaily(o)) {
    const due = dueOf(o);
    return due === null || o.relations.done || dayKey(due) < dayKey(now) ? [] : [at(due)];
  }
  const out: number[] = [];
  for (let i = 0; i < AHEAD; i++) {
    const t = noon(now, i);
    if (onDay(o, t) && !didOn(o, dayKey(t))) out.push(at(t));
  }
  return out;
}
