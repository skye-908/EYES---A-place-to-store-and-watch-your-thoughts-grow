// Reminders on Android: the page keeps the list, scripts/EyesReminders.kt schedules it with
// the system. The bridge takes nothing (any frame could call it): sync() makes the app
// fetch the list from here, and answer with how it stands.
import { create } from 'zustand';

export interface Reminder {
  id: number;
  /** When (ms). */
  at: number;
  title: string;
  body: string;
  /** The task it is for (its day too, for a daily one): not shown once that is ticked in the widget. */
  key?: string;
}
export interface ReminderList {
  /** The notifications' name in Android's settings. */
  channel: string;
  items: Reminder[];
  /** Every day at this time. */
  daily: { hour: number; minute: number; title: string; body: string } | null;
}
export interface ReminderStatus {
  /** When the next one comes (0: none). */
  next: number;
  /** Notifications are allowed for EYES. */
  allowed: boolean;
  /** Android lets it ring at the exact minute. */
  exact: boolean;
  /** The user (or the phone) stopped EYES from doing anything in the background. */
  restricted: boolean;
}

export const useReminderStatus = create<{ status: ReminderStatus | null }>(() => ({ status: null }));

const w = window as unknown as {
  EyesReminders?: { sync: () => void };
  __eyesReminders?: () => unknown;
  __eyesRemindersStatus?: (s: ReminderStatus) => void;
};
const TEST_ID = 900002;
let list: ReminderList | null = null;
let test: Reminder | null = null;

export const hasNativeReminders = (): boolean => typeof w.EyesReminders?.sync === 'function';

function send(settings = false): void {
  if (!list) return;
  const next = { ...list, items: test ? [...list.items, test] : list.items, settings };
  w.__eyesReminders = () => {
    const once = { ...next };
    next.settings = false;
    return once;
  };
  w.__eyesRemindersStatus = (status) => useReminderStatus.setState({ status });
  w.EyesReminders?.sync();
}

/** Schedule these, in place of the ones before. */
export function setReminders(next: ReminderList): void {
  list = next;
  send();
}
/** One more, soon, scheduled like the real ones: does it come with EYES closed? */
export function testReminder(seconds: number, title: string, body: string): void {
  test = { id: TEST_ID, at: Date.now() + seconds * 1000, title, body };
  send();
}
/** Android's own settings page for EYES. */
export const openAndroidSettings = (): void => send(true);
/** Ask again how it stands (after a visit to Android's settings). */
export const refreshReminderStatus = (): void => send();
