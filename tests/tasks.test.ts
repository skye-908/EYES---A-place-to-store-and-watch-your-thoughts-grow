import { describe, expect, it } from 'vitest';
import type { EyesObject, RelationValue } from '../src/db/schema';
import { mergeObject, stampChanges } from '../src/lib/merge';
import { doneChange, isDone, isToday, reminderTimes, streak } from '../src/lib/tasks';

const at = (d: number, h = 9, m = 0) => new Date(2026, 5, d, h, m).getTime(); // the 10th is a Wednesday
const task = (relations: Record<string, RelationValue>) => ({ relations });

describe('任務', () => {
  it('a daily task is done for the day only', () => {
    const o = task(doneChange({ __daily: '0123456', done: false }, true, at(10, 23, 59)));
    expect(o.relations.done).toBe(false);
    expect(isDone(o, at(10, 0, 1))).toBe(true);
    expect(isDone(o, at(11, 0, 1))).toBe(false);
    expect(isDone(task(doneChange(o.relations, false, at(10))), at(10))).toBe(false);
  });
  it('a goal stays done, and is listed on that day', () => {
    const o = task(doneChange({ done: false }, true, at(10)));
    expect(isDone(o, at(20))).toBe(true);
    expect(isToday(o, at(10, 22))).toBe(true);
    expect(isToday(o, at(11))).toBe(false);
  });
  it('today: its weekdays; goals due or late', () => {
    expect(isToday(task({ __daily: '3' }), at(10))).toBe(true);
    expect(isToday(task({ __daily: '3' }), at(11))).toBe(false);
    expect(isToday(task({ dueDate: at(9, 12) }), at(10))).toBe(true);
    expect(isToday(task({ dueDate: at(11, 12) }), at(10))).toBe(false);
    expect(isToday(task({}), at(10))).toBe(false);
  });
  it('a streak skips the days off, and today does not break it', () => {
    const o = task({ __daily: '12345', '__did:2026-06-04': true, '__did:2026-06-05': true, '__did:2026-06-08': true, '__did:2026-06-09': true });
    expect(streak(o, at(10))).toBe(4); // Thu, Fri, (weekend), Mon, Tue
    expect(streak(task({ ...o.relations, '__did:2026-06-10': true }), at(10))).toBe(5);
    expect(streak(o, at(11))).toBe(0);
  });
  it('reminders: the days not done yet; a goal on its date', () => {
    const daily = reminderTimes(task({ __daily: '0123456', __remind: '21:00', '__did:2026-06-10': true }), at(10));
    expect(daily[0]).toBe(at(11, 21));
    expect(daily).toHaveLength(13);
    expect(reminderTimes(task({ dueDate: at(12, 12), __remind: '08:30' }), at(10))).toEqual([at(12, 8, 30)]);
    expect(reminderTimes(task({ dueDate: at(12, 12), __remind: '08:30', done: true }), at(10))).toEqual([]);
    expect(reminderTimes(task({ __remind: '08:30' }), at(10))).toEqual([]);
  });
  it('days ticked on two devices are both kept', () => {
    const base = { id: 'o', relations: { __daily: '0123456' }, blocks: [], updatedAt: 1, createdAt: 1, clock: {} } as unknown as EyesObject;
    const tick = (day: number, t: number) => {
      const next = { ...base, relations: doneChange(base.relations, true, at(day)), updatedAt: t };
      return { ...next, clock: stampChanges(base, next, t) };
    };
    const both = mergeObject(tick(9, 10), tick(10, 20));
    expect(isDone(both, at(9))).toBe(true);
    expect(isDone(both, at(10))).toBe(true);
  });
});
