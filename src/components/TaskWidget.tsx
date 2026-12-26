// Keeps the phone's widgets in step with the tasks and the 編輯紀錄 (rendered once in the app).
import { useEffect, useMemo } from 'react';
import { applyTick } from '../db/tasks';
import { subtasksOf } from '../lib/subtasks';
import { categoryOf, doneToday, dueOf, isDaily } from '../lib/tasks';
import { widgetArt } from '../lib/widgetArt';
import { dayKey, readActivity } from '../lib/activity';
import { noon } from '../lib/tasks';
import { hasWidget, setWidget, startWidget, widgetTask } from '../lib/widget';
import { navigate } from '../state/router';
import { useSpace } from '../state/space';
import { useToday } from '../state/today';
import { useUI } from '../state/ui';
import { formatDate } from './common';
import { openTaskDialog, setTab, useCategories, useTasks } from './Tasks';
import { lang, tx } from '../i18n';

/** The theme's colours as #rrggbb (Android reads nothing else). */
export function colorsNow(names: string[]): Record<string, string> {
  const el = document.createElement('span');
  document.body.appendChild(el);
  const g = document.createElement('canvas').getContext('2d')!;
  const out: Record<string, string> = {};
  for (const n of names) {
    el.style.color = `var(--${n})`;
    g.fillStyle = getComputedStyle(el).color;
    out[n] = String(g.fillStyle).startsWith('#') ? String(g.fillStyle) : '';
  }
  el.remove();
  return out;
}

const MOST = 100;
const DAILY = '🔁';
const TODO = '📝';

/** This month and the two after it: the widget goes on without the app. */
function monthNames(): Record<string, string> {
  const now = new Date();
  return Object.fromEntries(
    [0, 1, 2].map((i) => {
      const d = new Date(now.getFullYear(), now.getMonth() + i, 1);
      return [dayKey(d.getTime()).slice(0, 7), d.toLocaleDateString(lang === 'en' ? 'en-US' : 'zh-TW', { year: 'numeric', month: 'long' })];
    }),
  );
}

export function TaskWidgetSync() {
  return hasWidget() ? <Sync /> : null;
}

function Sync() {
  const today = useToday();
  const all = useTasks();
  const cats = useCategories();
  const theme = useUI((s) => s.theme);
  const font = useUI((s) => s.font);
  const pixel = useUI((s) => s.emojiStyle) === 'pixel';
  const tasks = useMemo(() => {
    const c = colorsNow(cats.map((x) => `c-${x.color}`));
    const order = new Map(cats.map((x, i) => [x.id, i]));
    const at = (id: string) => order.get(id) ?? cats.length;
    const daily = all.filter(isDaily);
    const todos = all.filter((o) => !isDaily(o) && (!o.relations.done || doneToday(o))).sort((a, b) => at(categoryOf(a)) - at(categoryOf(b)));
    return [...daily, ...todos].slice(0, MOST).map((o) => {
      const cat = isDaily(o) ? undefined : cats.find((x) => x.id === categoryOf(o));
      const subs = isDaily(o) ? [] : subtasksOf(o);
      const due = isDaily(o) ? null : dueOf(o);
      const note = [subs.length ? `${subs.filter((s) => s.done).length}/${subs.length}` : '', due === null ? '' : formatDate(due), o.description ?? ''].filter(Boolean).join(' · ');
      return widgetTask({ ...o, name: o.name || tx('未命名') }, note, cat ? c[`c-${cat.color}`] : '', o.icon || cat?.icon || (isDaily(o) ? DAILY : TODO));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, cats, today, theme]);
  const home = useSpace().home;
  // As text: sent again only when it changes.
  const edits = useMemo(() => {
    const first = dayKey(noon(Date.now(), -40));
    return JSON.stringify(Object.fromEntries([...readActivity(home)].filter(([d, a]) => d >= first && a.items > 0).map(([d, a]) => [d, a.items])));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [home, today]);
  useEffect(
    () =>
      startWidget(applyTick, (want) => {
        if (want === 'activity') return navigate({ name: 'activity' });
        // From the widget's own tab: tasks / new, or todo / newtodo.
        const todo = want.endsWith('todo');
        setTab(todo ? 'todo' : 'daily');
        navigate({ name: 'tasks' });
        if (want.startsWith('new')) openTaskDialog({ daily: !todo });
      }),
    [],
  );
  useEffect(() => {
    let old = false;
    const send = async () => {
      const c = colorsNow(['bg', 'panel', 'line-strong', 'text', 'text-3', 'accent']);
      const data = {
        title: tx('任務'),
        dailyName: tx('每日任務'),
        todoName: tx('待辦事項'),
        newName: tx('新增任務'),
        empty: tx('今天沒有任務。'),
        allDone: tx('今天都完成了！'),
        days: [tx('日'), tx('一'), tx('二'), tx('三'), tx('四'), tx('五'), tx('六')].map((d) => tx('週{0}', d)),
        colors: { bg: c.bg, panel: c.panel, line: c['line-strong'], text: c.text, soft: c['text-3'], accent: c.accent },
        tasks,
        activity: {
          title: tx('編輯紀錄'),
          today: tx('今天 {0} 個條目', '{0}'),
          months: monthNames(),
          week: [tx('一'), tx('二'), tx('三'), tx('四'), tx('五'), tx('六'), tx('日')],
          counts: JSON.parse(edits) as Record<string, number>,
        },
      };
      const { title, dailyName, todoName, empty, allDone, days } = data;
      const words = [title, dailyName, todoName, empty, allDone, data.activity.title, data.activity.today, ' · ', ...data.activity.week, ...Object.values(data.activity.months), ...days, ...tasks.flatMap((x) => [x.name, x.note])];
      const art = await widgetArt(words, [DAILY, TODO, ...tasks.map((x) => x.icon)], pixel, getComputedStyle(document.body).fontFamily);
      if (!old) setWidget(data, art);
    };
    const t = setTimeout(() => void send(), 500);
    const dark = window.matchMedia('(prefers-color-scheme: dark)');
    const later = () => setTimeout(() => void send(), 100);
    dark.addEventListener('change', later);
    return () => {
      old = true;
      clearTimeout(t);
      dark.removeEventListener('change', later);
    };
  }, [tasks, edits, theme, font, pixel]);
  return null;
}
