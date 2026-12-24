// Keeps the phone's 任務 widget in step with the tasks (rendered once in the app).
import { useEffect, useMemo } from 'react';
import { applyTick } from '../db/tasks';
import { subtasksOf } from '../lib/subtasks';
import { categoryOf, doneToday, dueOf, isDaily } from '../lib/tasks';
import { hasWidget, setWidget, startWidget, widgetTask } from '../lib/widget';
import { navigate } from '../state/router';
import { useUI } from '../state/ui';
import { formatDate } from './common';
import { openTaskDialog, useCategories, useTasks, useToday } from './Tasks';
import { tx } from '../i18n';

/** The theme's colours as #rrggbb (Android reads nothing else). */
function colorsNow(names: string[]): Record<string, string> {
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

const MOST = 150;

export function TaskWidgetSync() {
  return hasWidget() ? <Sync /> : null;
}

function Sync() {
  const today = useToday();
  const all = useTasks();
  const cats = useCategories();
  const theme = useUI((s) => s.theme);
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
      return widgetTask({ ...o, name: o.name || tx('未命名') }, note, cat ? c[`c-${cat.color}`] : '');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [all, cats, today, theme]);
  useEffect(
    () =>
      startWidget(applyTick, (want) => {
        navigate({ name: 'tasks' });
        if (want === 'new') openTaskDialog({});
      }),
    [],
  );
  useEffect(() => {
    const send = () => {
      const c = colorsNow(['bg', 'text', 'text-3', 'accent']);
      setWidget({
        title: tx('✅ 任務'),
        dailyName: tx('每日任務'),
        todoName: tx('待辦事項'),
        newName: tx('新增任務'),
        empty: tx('今天沒有任務。'),
        colors: { bg: c.bg, text: c.text, soft: c['text-3'], accent: c.accent },
        tasks,
      });
    };
    const t = setTimeout(send, 500);
    const dark = window.matchMedia('(prefers-color-scheme: dark)');
    const later = () => setTimeout(send, 100);
    dark.addEventListener('change', later);
    return () => {
      clearTimeout(t);
      dark.removeEventListener('change', later);
    };
  }, [tasks, theme]);
  return null;
}
