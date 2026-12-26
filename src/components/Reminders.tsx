// 編輯待辦 reminders: a notification at an item's own time, and an evening summary
// ("還有 3 個條目還沒編輯", its words editable). On Android they are scheduled with the
// system, so they come even when the app is closed; on the computer they come while
// EYES is open. Settings are kept on this device.

import { useEffect, useState } from 'react';
import { create } from 'zustand';
import { getMeta, setMeta } from '../db/db';
import { isTauri } from '../lib/platform';
import { Modal } from './common';
import { useUI } from '../state/ui';
import { useEditTodoGroups } from './EditTodos';
import { hasNativeReminders, openAndroidSettings, refreshReminderStatus, setReminders, testReminder, useReminderStatus } from '../lib/reminders';
import { useToday } from '../state/today';
import { useTasks } from './Tasks';
import { dayKey } from '../lib/activity';
import { isDaily, reminderTimes } from '../lib/tasks';
import { tx } from '../i18n';

export interface ReminderSettings {
  summaryOn: boolean;
  /** "HH:mm" */
  time: string;
  /** {n}: how many items are left. */
  message: string;
}

const DEFAULTS: ReminderSettings = { summaryOn: true, time: '21:00', message: tx('還有【{n}】個條目還沒編輯，今天要不要動筆？') };
const KEY = 'reminders';

export const loadReminderSettings = async (): Promise<ReminderSettings> => ({ ...DEFAULTS, ...(await getMeta<Partial<ReminderSettings>>(KEY, {})) });

/** "YYYY-MM-DDTHH:mm" for a datetime-local input. */
export function localInput(t: number): string {
  const d = new Date(t);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

export const summaryText = (s: ReminderSettings, n: number) => s.message.replace(/\{n\}/g, String(n));

const isAndroid = () => /android/i.test(navigator.userAgent);

/** Ask for permission to show notifications (once; Android 13+ asks the user). */
export async function ensureNotifyPermission(): Promise<boolean> {
  if (!isTauri()) {
    if (!('Notification' in window)) return false;
    if (Notification.permission === 'granted') return true;
    return (await Notification.requestPermission()) === 'granted';
  }
  const n = await import('@tauri-apps/plugin-notification');
  if (await n.isPermissionGranted()) return true;
  return (await n.requestPermission()) === 'granted';
}

async function notifyNow(title: string, body: string): Promise<void> {
  if (isTauri()) {
    const n = await import('@tauri-apps/plugin-notification');
    if (await n.isPermissionGranted()) n.sendNotification({ title, body, ...(isAndroid() ? LOOK : {}) });
  } else if ('Notification' in window && Notification.permission === 'granted') new Notification(title, { body });
}

interface Item {
  id: number;
  at: number;
  title: string;
  body: string;
  key?: string;
}

/** Android takes at most 500 alarms from an app. */
const MOST = 300;

const idOf = (s: string) => {
  let h = 7;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return Math.abs(h % 800000) + 1000;
};

let timers: number[] = [];

/**
 * The notifications' small icon (the white eye, ic_notification.png in res/drawable-*)
 * and its tint. Given with each notification: the notification plugin takes no
 * settings in tauri.conf.json (any there stop the app from starting).
 */
const LOOK = { icon: 'ic_notification', iconColor: '#5BA83A' };

/** Schedule this space's reminders (replacing the previous ones). */
async function schedule(items: Item[], left: number): Promise<void> {
  timers.forEach((t) => clearTimeout(t));
  timers = [];
  const s = await loadReminderSettings();
  const now = Date.now();
  const future = items.filter((i) => i.at > now);
  const [h, m] = s.time.split(':').map(Number);
  if (isTauri() && isAndroid() && hasNativeReminders()) {
    // Up to 0.3.39 the notification plugin scheduled them: take its ones back.
    const before = await getMeta<number[]>('reminders.ids', []);
    if (before.length) {
      const n = await import('@tauri-apps/plugin-notification');
      await n.cancel(before).catch(() => {});
      await setMeta('reminders.ids', []);
    }
    setReminders({
      channel: tx('稍後回來的提醒'),
      items: items.map((i) => ({ id: i.id, at: i.at, title: i.title, body: i.body, key: i.key })),
      daily: s.summaryOn && left > 0 ? { hour: h, minute: m, title: tx('EYES 繼續編輯'), body: summaryText(s, left) } : null,
    });
    return;
  }
  // The computer (and the browser): timers while the app is open.
  for (const i of future) {
    if (i.at - now > 2 ** 31 - 1) continue;
    timers.push(window.setTimeout(() => void notifyNow(i.title, i.body), i.at - now));
  }
  if (s.summaryOn && left > 0) {
    const next = new Date();
    next.setHours(h, m, 0, 0);
    if (next.getTime() <= now) next.setDate(next.getDate() + 1);
    timers.push(
      window.setTimeout(() => {
        void notifyNow(tx('EYES 繼續編輯'), summaryText(s, left));
        void schedule(items, left); // tomorrow's
      }, next.getTime() - now),
    );
  }
}

const useReminderUI = create<{ open: boolean; version: number }>(() => ({ open: false, version: 0 }));
export const openReminderSettings = () => useReminderUI.setState({ open: true });

/** Keeps the reminders in step with the 稍後回來 items (rendered once in the app). */
export function ReminderScheduler() {
  const groups = useEditTodoGroups();
  const version = useReminderUI((s) => s.version);
  const tasks = useTasks();
  useToday(); // the daily tasks' next days
  const wanted: Item[] = [
    ...groups.flatMap((g) =>
      g.todos
        .filter((x) => x.t.remindAt)
        .map((x) => ({ id: idOf(`${g.obj.id}:${x.id}`), at: x.t.remindAt!, title: tx('該編輯「{0}」了', x.t.name), body: x.t.note || tx('稍後回來的提醒') })),
    ),
    ...tasks.flatMap((o) =>
      reminderTimes(o).map((at) => ({ key: isDaily(o) ? `${o.id}:${dayKey(at)}` : o.id, id: idOf(`${o.id}:${dayKey(at)}`), at, title: o.name || tx('未命名'), body: o.description || (isDaily(o) ? tx('今天的每日任務還沒完成') : tx('待辦事項今天截止')) })),
    ),
  ].sort((a, b) => a.at - b.at);
  const next = wanted.findIndex((i) => i.at > Date.now());
  const items = next < 0 ? wanted : wanted.slice(0, next + MOST);
  // Two that came to the same number would replace each other.
  const used = new Set<number>();
  for (const i of items) {
    while (used.has(i.id)) i.id++;
    used.add(i.id);
  }
  const left = groups.reduce((n, g) => n + g.todos.length, 0);
  const key = JSON.stringify([items, left, version]);
  useEffect(() => {
    const t = setTimeout(() => void schedule(items, left).catch(() => {}), 1500);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const open = useReminderUI((s) => s.open);
  return open ? <ReminderSettingsDialog left={left} /> : null;
}

function ReminderSettingsDialog({ left }: { left: number }) {
  const [s, setS] = useState<ReminderSettings | null>(null);
  useEffect(() => {
    void loadReminderSettings().then(setS);
  }, []);
  const native = hasNativeReminders();
  const status = useReminderStatus((x) => x.status);
  useEffect(() => {
    if (!native) return;
    refreshReminderStatus();
    // Back from Android's settings.
    const onShow = () => document.visibilityState === 'visible' && refreshReminderStatus();
    document.addEventListener('visibilitychange', onShow);
    return () => document.removeEventListener('visibilitychange', onShow);
  }, [native]);
  const showToast = useUI((x) => x.showToast);
  const close = () => useReminderUI.setState({ open: false });
  if (!s) return null;
  const save = async () => {
    await setMeta(KEY, s);
    if (s.summaryOn) await ensureNotifyPermission();
    useReminderUI.setState((x) => ({ open: false, version: x.version + 1 }));
  };
  return (
    <Modal title={tx('稍後回來的提醒')} onClose={close}>
      <div className="dialog reminder-settings" role="alertdialog" aria-label={tx('稍後回來的提醒')}>
        <label className="check-line">
          <input type="checkbox" checked={s.summaryOn} onChange={(e) => setS({ ...s, summaryOn: e.target.checked })} />
          {tx('每天提醒還有多少條目沒編輯')}
        </label>
        <label className="field">
          <span>{tx('提醒時間')}</span>
          <input className="input" type="time" value={s.time} aria-label={tx('提醒時間')} disabled={!s.summaryOn} onChange={(e) => setS({ ...s, time: e.target.value || '21:00' })} />
        </label>
        <label className="field">
          <span>{tx('提醒內容（')}{'{n}'} {tx('會換成條目數）')}</span>
          <textarea className="input dialog-textarea" rows={2} value={s.message} aria-label={tx('提醒內容')} disabled={!s.summaryOn} onChange={(e) => setS({ ...s, message: e.target.value })} />
        </label>
        <p className="muted small">{tx('預覽：')}{summaryText(s, left)}</p>
        <p className="muted small">{tx('個別條目的提醒時間，在條目的「修改稍後回來…」裡設定。')}{isTauri() && !isAndroid() ? tx('電腦版在 EYES 開著時提醒。') : ''}</p>
        {native && status && (
          <div className="reminder-status">
            <p className="small">{status.next ? tx('下一次提醒：{0}', localInput(status.next).replace('T', ' ')) : tx('目前沒有排定的提醒')}</p>
            {!status.allowed && <p className="small warn">{tx('手機關閉了 EYES 的通知，提醒不會出現。')}</p>}
            {status.restricted && <p className="small warn">{tx('手機限制了 EYES 在背景活動，關掉 App 後提醒不會出現。')}</p>}
            {!status.exact && <p className="small warn">{tx('手機不允許準時提醒，可能會晚一些才出現。')}</p>}
            <p className="muted small">{tx('如果關掉 EYES 後收不到，請在手機的 App 設定把電池用量改為「不受限制」，並允許自動啟動（部分品牌才有）。')}</p>
            <div className="row gap wrap">
              <button
                className="btn small"
                onClick={() =>
                  void ensureNotifyPermission().then((ok) => {
                    if (!ok) return refreshReminderStatus();
                    testReminder(30, tx('EYES 測試提醒'), tx('提醒可以準時出現了。'));
                    showToast(tx('30 秒後會有一個提醒，可以先關掉 EYES 試試'));
                  })
                }
              >
                {tx('30 秒後提醒我')}
              </button>
              <button className="btn small ghost" onClick={openAndroidSettings}>
                {tx('手機的 App 設定')}
              </button>
            </div>
          </div>
        )}
        <div className="row gap end dialog-actions">
          <button className="btn ghost" onClick={() => void ensureNotifyPermission().then((ok) => (ok ? notifyNow(tx('EYES 繼續編輯'), summaryText(s, left)) : undefined))}>
            {tx('測試通知')}
          </button>
          <button className="btn" onClick={close}>
            {tx('取消')}
          </button>
          <button className="btn primary" onClick={() => void save()}>
            {tx('儲存')}
          </button>
        </div>
      </div>
    </Modal>
  );
}
