// 任務: 每日任務 (open again every day), and 待辦事項 (done once) under their categories, with subtasks.
// A tool of the home page with a page of its own. Every one is a task object: its name,
// icon and description are the card's; see lib/tasks for what else it keeps.
import { useEffect, useMemo, useRef, useState } from 'react';
import { create } from 'zustand';
import { createObject, setArchived, setRelationValue, updateObject } from '../db/repo';
import { OPTION_COLORS, type EyesObject, type OptionColor, type SelectOption } from '../db/schema';
import { typeId } from '../db/seed';
import { addCategory, moveCategory, nextColor, removeCategory, saveSubtasks, reorderSubtask, setSubtask, updateCategory } from '../db/tasks';
import { dayKey } from '../lib/activity';
import {
  CATEGORY_KEY, DAILY_KEY, EVERY_DAY, REMIND_KEY, categoryOf, dailyDays, didKey, didOn, doneToday, dueOf, isDaily, isDone, isOverdue, isToday, noon, onDay, remindOf, sortTasks, streak,
} from '../lib/tasks';
import { moveSubtask, subtasksOf, withChildren, type Subtask } from '../lib/subtasks';
import { useDragOrder } from '../lib/useDragOrder';
import { newId } from '../lib/id';
import { pinWidget, useWidgetStatus } from '../lib/widget';
import { navigate, openObject } from '../state/router';
import { useSpace } from '../state/space';
import { useUI } from '../state/ui';
import { Emo, EmoText, EmojiPicker, Icon, Modal, ObjIcon, formatDate } from './common';
import { appConfirm } from './dialogs';
import { openProps } from './ObjectOpen';
import { COLOR_NAMES } from './RelationValue';
import { ensureNotifyPermission } from './Reminders';
import { TopBar } from './TopBar';
import { tx } from '../i18n';

const PER_CATEGORY = 5;
const COLLAPSED_KEY = 'eyes-tasks-collapsed';
const WEEKDAYS = [tx('日'), tx('一'), tx('二'), tx('三'), tx('四'), tx('五'), tx('六')];
const COMPACT_KEY = 'eyes-tasks-compact';
/** 精簡檢視: names and notes only. For the home page's card and the page alike, kept on this device. */
const useCompact = create<{ on: boolean }>(() => ({ on: localStorage.getItem(COMPACT_KEY) === '1' }));
function CompactButton() {
  const on = useCompact((s) => s.on);
  const label = on ? tx('顯示完整卡片') : tx('精簡檢視');
  return (
    <button
      className="icon-btn small"
      aria-label={label}
      title={label}
      onClick={() => {
        localStorage.setItem(COMPACT_KEY, on ? '0' : '1');
        useCompact.setState({ on: !on });
      }}
    >
      <Icon name={on ? 'gallery' : 'list'} size={16} />
    </button>
  );
}
const openTasks = () => navigate({ name: 'tasks' });

/** Today, as a day key; changes when the day does, also while the app was in the background. */
export function useToday(): string {
  const [day, setDay] = useState(() => dayKey(Date.now()));
  useEffect(() => {
    const check = () => setDay(dayKey(Date.now()));
    const t = window.setInterval(check, 20_000);
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', check);
    };
  }, []);
  return day;
}

/** Every task that is not in the bin nor a template. */
export function useTasks(): EyesObject[] {
  const { all, types } = useSpace();
  return useMemo(() => sortTasks(all.filter((o) => !o.isArchived && !o.isTemplate && types.get(o.typeId)?.layout === 'todo')), [all, types]);
}

const NONE: SelectOption[] = [];
export const useCategories = (): SelectOption[] => useSpace().relations.get(CATEGORY_KEY)?.options ?? NONE;

interface Group {
  /** What it is remembered folded by. */
  key: string;
  name: string;
  icon?: string;
  cat?: SelectOption;
  tasks: EyesObject[];
  /** What a task added here is. */
  add?: Ask;
}
/** To-dos by category, in the categories' order; the rest under 未分類. */
function byCategory(tasks: EyesObject[], cats: SelectOption[]): Group[] {
  const groups: Group[] = [
    ...cats.map((cat): Group => ({ key: cat.id, name: cat.label, icon: cat.icon, cat, tasks: [], add: { category: cat.id, daily: false } })),
    { key: '__none', name: cats.length ? tx('未分類') : tx('待辦事項'), tasks: [], add: { daily: false } },
  ];
  for (const o of tasks) (groups.find((g) => g.cat && g.cat.id === categoryOf(o)) ?? groups[groups.length - 1]).tasks.push(o);
  return groups.filter((g) => g.tasks.length);
}

const daysText = (days: string): string =>
  days.length === 7 ? tx('每天') : days === '12345' ? tx('平日') : days === '06' ? tx('週末') : tx('每週{0}', [...days].map((d) => WEEKDAYS[Number(d)]).join(tx('、')));

/** 每天 · 🔥 3 · ⏰ 21:00, or a to-do's date. */
function Facts({ obj, plain }: { obj: EyesObject; plain?: boolean }) {
  const daily = isDaily(obj);
  const n = streak(obj);
  const due = dueOf(obj);
  const remind = remindOf(obj);
  const facts = [
    daily && (plain || dailyDays(obj).length < 7) ? <span key="d">{daysText(dailyDays(obj))}</span> : null,
    due !== null && !daily ? (
      <span key="due" className={isOverdue(obj) ? 'overdue' : ''}>
        <Emo e="📅" /> {formatDate(due)}
      </span>
    ) : null,
    remind ? (
      <span key="r">
        <Emo e="⏰" /> {remind}
      </span>
    ) : null,
    n > 1 ? (
      <span key="s" title={tx('連續 {0} 天', n)}>
        <Emo e="🔥" /> {n}
      </span>
    ) : null,
  ].filter(Boolean);
  return facts.length ? <span className="task-facts">{facts}</span> : null;
}

const Tick = ({ size }: { size: number }) => (
  <svg viewBox="0 0 9 7" width={size} height={(size * 7) / 9} shapeRendering="crispEdges" fill="currentColor" aria-hidden>
    <path d="M0 3h2v1h1v1h1V4h1V3h1V2h1V1h1V0h1v2H8v1H7v1H6v1H5v1H4v1H3V6H2V5H1V4H0z" />
  </svg>
);

/** The pixel-cornered box, in the category's colour. */
function Check({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button className={`task-check ${on ? 'on' : ''}`} role="checkbox" aria-checked={on} aria-label={label} onClick={onClick}>
      <span className="task-box">
        {on && <Tick size={14} />}
      </span>
    </button>
  );
}

function TaskCard({ obj, cat }: { obj: EyesObject; cat?: SelectOption }) {
  const name = obj.name || tx('未命名');
  const done = isDone(obj);
  const compact = useCompact((s) => s.on);
  return (
    <div className={`task-card c-${cat?.color ?? 'none'} ${done ? 'done' : ''} ${compact ? 'compact' : ''}`} role="listitem">
      <button className="task-open" {...openProps(obj.id, undefined, undefined, undefined, () => openTaskDialog({ id: obj.id }))}>
        {!compact && <span className="task-icon">{obj.icon ? <ObjIcon obj={obj} size={28} /> : <span className="task-emoji"><Emo e={cat?.icon ?? (isDaily(obj) ? '🔁' : '📝')} /></span>}</span>}
        <span className="task-text">
          <span className="task-name">{name}</span>
          {obj.description && <span className="task-note">{obj.description}</span>}
          {!compact && <Facts obj={obj} />}
        </span>
      </button>
      <Check on={done} label={tx('完成：{0}', name)} onClick={() => void setRelationValue(obj.id, 'done', !done)} />
      {!isDaily(obj) && <Subtasks obj={obj} name={name} />}
    </div>
  );
}

/** Under a to-do's card: how many are done, folding, and each with its box. */
/** ⠿: drags its row to another place in the list (or ↑ ↓ on a keyboard). */
function Grip({ name, ...on }: { name: string } & Pick<React.ComponentProps<'button'>, 'onPointerDown' | 'onKeyDown'>) {
  return (
    <button type="button" className="tool-grip task-sub-grip" aria-label={tx('拖曳 {0}', name)} title={tx('拖曳排序')} {...on}>
      ⠿
    </button>
  );
}

function Subtasks({ obj, name }: { obj: EyesObject; name: string }) {
  const [collapsed, toggle] = useCollapsed();
  const subs = subtasksOf(obj);
  const list = useRef<HTMLDivElement>(null);
  const order = useDragOrder(
    list,
    subs.map((s) => s.id),
    (id) => withChildren(subs, id).map((s) => s.id),
    (id, to) => void reorderSubtask(obj.id, id, to),
  );
  if (!subs.length) return null;
  const key = `sub:${obj.id}`;
  const open = !collapsed.has(key);
  return (
    <div className="task-subs" ref={list}>
      <button className="task-subs-head" aria-expanded={open} aria-label={tx('{0} 的子任務', name)} onClick={() => toggle(key)}>
        <span className={`tree-toggle ${open ? 'open' : ''}`}>
          <Icon name="chevron" size={11} />
        </span>
        {tx('子任務')} {subs.filter((s) => s.done).length}/{subs.length}
      </button>
      {open &&
        subs.map((s) => (
          <div key={s.id} data-drag={s.id} className={`task-sub-row ${order.rowClass(s.id)}`}>
            <button className={`task-sub ${s.done ? 'on' : ''}`} style={{ paddingLeft: 14 + s.indent * 18 }} role="checkbox" aria-checked={s.done} onClick={() => void setSubtask(obj.id, s.id, !s.done)}>
              <span className="task-sub-box">{s.done && <Tick size={12} />}</span>
              <span>{s.text}</span>
            </button>
            {subs.length > 1 && <Grip name={s.text} {...order.grip(s.id)} />}
          </div>
        ))}
    </div>
  );
}

const useCollapsedStore = create<{ set: Set<string> }>(() => {
  try {
    return { set: new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as string[]) };
  } catch {
    return { set: new Set<string>() };
  }
});
function toggleCollapsed(key: string): void {
  const next = new Set(useCollapsedStore.getState().set);
  if (!next.delete(key)) next.add(key);
  useCollapsedStore.setState({ set: next });
  localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
}
const useCollapsed = (): [Set<string>, (key: string) => void] => [useCollapsedStore((s) => s.set), toggleCollapsed];

/** The cards in their groups, each folding. `limit`: at most this many each, the open ones first. */
function TaskGroups({ groups, limit, heads = true }: { groups: Group[]; limit?: number; heads?: boolean }) {
  const [collapsed, toggle] = useCollapsed();
  const [editCat, setEditCat] = useState<string | null>(null);
  return (
    <>
      {groups.map((g) => {
        const open = !heads || !collapsed.has(g.key);
        const left = g.tasks.filter((o) => !isDone(o));
        const shown = !limit || g.tasks.length <= limit ? g.tasks : left.slice(0, limit);
        const more = g.tasks.length - shown.length;
        return (
          <div key={g.key} className={`task-group c-${g.cat?.color ?? 'none'}`} role="group" aria-label={g.name}>
            {heads && (
              <div className="task-group-head">
                <button className="task-group-name" aria-expanded={open} onClick={() => toggle(g.key)}>
                  <span className={`tree-toggle ${open ? 'open' : ''}`}>
                    <Icon name="chevron" size={12} />
                  </span>
                  {g.icon ? <Emo e={g.icon} /> : <span className="task-dot" />}
                  <span className="ellipsis">{g.name}</span>
                  <span className="task-group-count">{`${g.tasks.length - left.length}/${g.tasks.length}`}</span>
                </button>
                {g.cat && (
                  <button className="icon-btn tiny" aria-label={tx('編輯分類 {0}', g.name)} onClick={() => setEditCat(g.cat!.id)}>
                    <Icon name="edit" size={14} />
                  </button>
                )}
                {g.add && (
                  <button className="icon-btn tiny" aria-label={tx('在「{0}」新增任務', g.name)} onClick={() => openTaskDialog(g.add!)}>
                    <Icon name="plus" size={14} />
                  </button>
                )}
              </div>
            )}
            {open && (
              <div role="list" className="task-list">
                {shown.map((o) => (
                  <TaskCard key={o.id} obj={o} cat={g.cat} />
                ))}
              </div>
            )}
            {open && more > 0 && (
              <button
                className="btn small ghost edit-todos-more"
                onClick={() => {
                  setTab(g.add?.daily === false ? 'todo' : 'daily');
                  openTasks();
                }}
              >
                {tx('顯示更多（還有 {0} 個）', more)}
              </button>
            )}
          </div>
        );
      })}
      {editCat && <CategoryDialog id={editCat} onClose={() => setEditCat(null)} />}
    </>
  );
}

/** What the home page lists: today's daily tasks, the to-dos still open, and what was done today. */
const onHome = (o: EyesObject) => (isDaily(o) ? isToday(o) : !o.relations.done || doneToday(o));

/** The home page's card. */
export function TasksSection() {
  useToday();
  const tasks = useTasks().filter(onHome);
  const cats = useCategories();
  const left = tasks.filter((o) => !isDone(o)).length;
  const tab = useHomeTab((s) => s.tab);
  const daily = tasks.filter(isDaily);
  const todos = tasks.filter((o) => !isDaily(o));
  const groups: Group[] =
    tab === 'todo' ? byCategory(todos, cats) : daily.length ? [{ key: '__daily', name: tx('每日任務'), icon: '🔁', tasks: daily, add: { daily: true } }] : [];
  return (
    <section className="edit-todos-section tasks-section" aria-label={tx('任務')}>
      <div className="edit-todos-head">
        <button className="edit-todos-title" onClick={() => (setTab(tab), openTasks())} title={tx('打開任務')}>
          <EmoText text={tx('✅ 任務')} />
        </button>
        <span className="edit-todos-count">{left}</span>
        <span className="grow" />
        <CompactButton />
        <button className="icon-btn small" aria-label={tx('新增任務')} title={tx('新增任務')} onClick={() => openTaskDialog({ daily: tab === 'daily' })}>
          <Icon name="plus" size={16} />
        </button>
      </div>
      <TaskTabs tab={tab} onTab={(t) => useHomeTab.setState({ tab: t })} daily={daily} todos={todos} />
      {groups.length ? (
        <TaskGroups groups={groups} limit={PER_CATEGORY} heads={tab === 'todo' && cats.length > 0} />
      ) : (
        <div className="menu-empty">{tab === 'todo' ? tx('沒有待辦事項。') : tx('今天沒有每日任務。')}</div>
      )}
    </section>
  );
}

type Tab = 'daily' | 'todo';
const TAB_KEY = 'eyes-tasks-tab';
const useTab = create<{ tab: Tab }>(() => ({ tab: localStorage.getItem(TAB_KEY) === 'todo' ? 'todo' : 'daily' }));
export function setTab(tab: Tab): void {
  localStorage.setItem(TAB_KEY, tab);
  useTab.setState({ tab });
}

/** The home page's card: 每日任務 each time the app is opened. */
const useHomeTab = create<{ tab: Tab }>(() => ({ tab: 'daily' }));

/** 每日任務 | 待辦事項, each with how many are left. */
function TaskTabs({ tab, onTab, daily, todos }: { tab: Tab; onTab: (tab: Tab) => void; daily: EyesObject[]; todos: EyesObject[] }) {
  const tabs = [
    { id: 'daily' as const, name: tx('🔁 每日任務'), left: daily.filter((o) => isToday(o) && !isDone(o)).length },
    { id: 'todo' as const, name: tx('📝 待辦事項'), left: todos.filter((o) => !isDone(o)).length },
  ];
  return (
    <div className="task-tabs" role="tablist" aria-label={tx('任務種類')}>
      {tabs.map((t) => (
        <button key={t.id} role="tab" aria-selected={tab === t.id} className={tab === t.id ? 'on' : ''} onClick={() => onTab(t.id)}>
          <EmoText text={t.name} />
          {t.left > 0 && <span className="task-tab-count">{t.left}</span>}
        </button>
      ))}
    </div>
  );
}

/** The 任務 page: 每日任務 and 待辦事項, each a tab. */
export function TasksPage() {
  useToday();
  const tasks = useTasks();
  const tab = useTab((s) => s.tab);
  const daily = tasks.filter(isDaily);
  const todos = tasks.filter((o) => !isDaily(o));
  const [cat, setCat] = useState<string | null>(null);
  const chosen = useCategories().some((c) => c.id === cat) ? cat : null;
  return (
    <div className="main">
      <TopBar title={tx('任務')} />
      <div className="page-scroll">
        <div className="page-inner narrow tasks-page">
          <div className="tasks-title">
            <h1 className="page-title">
              <EmoText text={tx('✅ 任務')} />
            </h1>
            <span className="grow" />
            <CompactButton />
            <button className="btn primary" onClick={() => openTaskDialog(tab === 'daily' ? { daily: true } : { daily: false, category: chosen ?? '' })}>
              <Icon name="plus" size={14} /> {tx('新增任務')}
            </button>
          </div>
          <TaskTabs tab={tab} onTab={setTab} daily={daily} todos={todos} />
          {tab === 'daily' ? <DailyTab tasks={daily} /> : <TodoTab tasks={todos} cat={chosen} setCat={setCat} />}
          <WidgetOffer />
        </div>
      </div>
    </div>
  );
}

/** On a phone without the widget: puts it on the home screen. */
function WidgetOffer() {
  const status = useWidgetStatus((s) => s.status);
  if (!status?.canPin || status.placed) return null;
  return (
    <button className="btn small ghost task-widget-offer" onClick={() => pinWidget('tasks')}>
      <EmoText text={tx('📱 把任務放到手機桌面')} />
    </button>
  );
}

/** Today's, then those of other weekdays. */
function DailyTab({ tasks }: { tasks: EyesObject[] }) {
  const today = tasks.filter((o) => isToday(o));
  const rest = tasks.filter((o) => !isToday(o));
  const groups: Group[] = [
    { key: '__today', name: tx('今天'), icon: '☀️', tasks: today },
    { key: '__rest', name: tx('其他日子'), icon: '📅', tasks: rest },
  ].filter((g) => g.tasks.length);
  if (!groups.length) return <div className="menu-empty">{tx('還沒有每日任務。')}</div>;
  return <TaskGroups groups={groups} heads={rest.length > 0} />;
}

/** To-dos: open or done, by category. */
function TodoTab({ tasks, cat, setCat }: { tasks: EyesObject[]; cat: string | null; setCat: (id: string | null) => void }) {
  const cats = useCategories();
  const [shelf, setShelf] = useState<'open' | 'today' | 'done'>('open');
  const shelves = [
    { id: 'open' as const, icon: '📋', name: tx('進行中'), has: (o: EyesObject) => !o.relations.done || doneToday(o) },
    { id: 'today' as const, icon: '☀️', name: tx('今天到期'), has: (o: EyesObject) => isToday(o) && dueOf(o) !== null },
    { id: 'done' as const, icon: '🏆', name: tx('已完成'), has: (o: EyesObject) => !!o.relations.done },
  ];
  const shown = tasks.filter((o) => shelves.find((s) => s.id === shelf)!.has(o) && (!cat || categoryOf(o) === cat));
  return (
    <>
      <div className="task-shelves" role="group" aria-label={tx('顯示')}>
        {shelves.map((s) => (
          <button key={s.id} className={`task-shelf ${shelf === s.id ? 'on' : ''}`} aria-pressed={shelf === s.id} onClick={() => setShelf(s.id)}>
            <span className="task-shelf-icon">
              <Emo e={s.icon} />
            </span>
            <b>{tasks.filter((o) => s.has(o) && (s.id === 'done' || !isDone(o))).length}</b>
            <span>{s.name}</span>
          </button>
        ))}
      </div>
      <div className="task-cats" role="group" aria-label={tx('分類')}>
        {cats.length > 0 && (
          <button className={`chip ${cat ? '' : 'on'}`} aria-pressed={!cat} onClick={() => setCat(null)}>
            {tx('所有分類')}
          </button>
        )}
        {cats.map((c) => (
          <button key={c.id} className={`chip c-${c.color} ${cat === c.id ? 'on' : ''}`} aria-pressed={cat === c.id} onClick={() => setCat(cat === c.id ? null : c.id)}>
            {c.icon ? <Emo e={c.icon} /> : <span className="task-dot" />} {c.label}
          </button>
        ))}
        <CategoryButtons />
      </div>
      {shown.length ? <TaskGroups groups={byCategory(shown, cats)} heads={cats.length > 0} /> : <div className="menu-empty">{tx('這裡沒有任務。')}</div>}
    </>
  );
}

/** On a task's page, under its title: what it is, and the way to change that. */
export function TaskBar({ obj }: { obj: EyesObject }) {
  useToday();
  return (
    <button className="task-bar" onClick={() => openTaskDialog({ id: obj.id })} aria-label={tx('編輯任務設定')}>
      <EmoText text={isDaily(obj) ? tx('🔁 每日任務') : tx('📝 待辦事項')} />
      <Facts obj={obj} plain />
      <Icon name="settings" size={14} />
    </button>
  );
}

// ---------------------------------------------------------------- categories

/** A category's name, icon and colour: a new one (no `id`), or one to change. */
function CategoryDialog({ id, onClose, onMade }: { id?: string; onClose: () => void; onMade?: (id: string) => void }) {
  const spaceId = useSpace().space.id;
  const cats = useCategories();
  const cat = cats.find((c) => c.id === id);
  const [label, setLabel] = useState(cat?.label ?? '');
  const [icon, setIcon] = useState(cat?.icon);
  const [color, setColor] = useState<OptionColor>(() => cat?.color ?? nextColor(cats));
  const [picking, setPicking] = useState(false);
  if (id && !cat) return null;
  const name = label.trim();
  const taken = cats.some((c) => c.id !== id && c.label === name);
  const save = async () => {
    const look = { label: name, icon, color };
    if (id) await updateCategory(spaceId, id, look);
    else {
      const made = await addCategory(spaceId, look);
      onMade?.(made.id);
    }
    onClose();
  };
  return (
    <Modal title={id ? tx('編輯分類') : tx('新增分類')} onClose={onClose}>
      <form
        className="dialog task-dialog"
        onSubmit={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (name && !taken) void save();
        }}
      >
        <div className={`task-dialog-top c-${color}`}>
          <button type="button" className="task-dialog-icon" aria-label={tx('分類圖示')} onClick={() => setPicking(true)}>
            {icon ? <Emo e={icon} /> : <span className="task-dot big" />}
          </button>
          <div className="grow">
            <input className="input" autoFocus={!id} placeholder={tx('分類名稱')} aria-label={tx('分類名稱')} value={label} onChange={(e) => setLabel(e.target.value)} />
            {taken && <span className="small overdue">{tx('已經有這個分類了')}</span>}
          </div>
        </div>
        <div className="field">
          <span>{tx('顏色')}</span>
          <div className="color-row category-colors" role="group" aria-label={tx('顏色')}>
            {OPTION_COLORS.map((c) => (
              <button key={c} type="button" className={`color-dot c-${c} ${color === c ? 'on' : ''}`} title={COLOR_NAMES[c]} aria-label={COLOR_NAMES[c]} aria-pressed={color === c} onClick={() => setColor(c)} />
            ))}
          </div>
        </div>
        <div className="row gap end dialog-actions">
          {cat && (
            <button type="button" className="btn ghost danger" onClick={() => void deleteCategory(spaceId, cat).then((gone) => gone && onClose())}>
              {tx('刪除分類')}
            </button>
          )}
          <button type="submit" className="btn primary" disabled={!name || taken}>
            {tx('儲存')}
          </button>
        </div>
      </form>
      {picking && (
        <Modal title={tx('分類圖示')} onClose={() => setPicking(false)}>
          <EmojiPicker
            onPick={(e) => {
              setIcon(e);
              setPicking(false);
            }}
            onRemove={() => {
              setIcon(undefined);
              setPicking(false);
            }}
          />
        </Modal>
      )}
    </Modal>
  );
}

async function deleteCategory(spaceId: string, cat: SelectOption): Promise<boolean> {
  if (!(await appConfirm(tx('刪除分類「{0}」？裡面的任務會保留，移到「未分類」。', cat.label), { ok: tx('刪除'), danger: true }))) return false;
  await removeCategory(spaceId, cat.id);
  return true;
}

/** Every category, also those with no tasks: change, move, delete. */
function CategoriesDialog({ onClose }: { onClose: () => void }) {
  const spaceId = useSpace().space.id;
  const cats = useCategories();
  const [edit, setEdit] = useState<{ id?: string } | null>(null);
  return (
    <Modal title={tx('管理分類')} onClose={onClose}>
      <div className="dialog task-dialog">
        <div role="list" className="category-list">
          {cats.map((c, i) => (
            <div key={c.id} role="listitem" className={`category-row c-${c.color}`}>
              <button type="button" className="category-name" aria-label={tx('編輯分類 {0}', c.label)} onClick={() => setEdit({ id: c.id })}>
                <span className="task-dot" />
                {c.icon && <Emo e={c.icon} />}
                <span className="ellipsis grow">{c.label}</span>
                <Icon name="edit" size={15} />
              </button>
              <button type="button" className="icon-btn small" aria-label={tx('上移 {0}', c.label)} disabled={i === 0} onClick={() => void moveCategory(spaceId, c.id, -1)}>
                <span className="category-up">
                  <Icon name="down" size={15} />
                </span>
              </button>
              <button type="button" className="icon-btn small" aria-label={tx('下移 {0}', c.label)} disabled={i === cats.length - 1} onClick={() => void moveCategory(spaceId, c.id, 1)}>
                <Icon name="down" size={15} />
              </button>
              <button type="button" className="icon-btn small" aria-label={tx('刪除分類 {0}', c.label)} onClick={() => void deleteCategory(spaceId, c)}>
                <Icon name="bin" size={15} />
              </button>
            </div>
          ))}
          {!cats.length && <div className="menu-empty">{tx('還沒有分類。')}</div>}
        </div>
        <button type="button" className="btn small" onClick={() => setEdit({})}>
          <Icon name="plus" size={13} /> {tx('新增分類')}
        </button>
      </div>
      {edit && <CategoryDialog id={edit.id} onClose={() => setEdit(null)} />}
    </Modal>
  );
}

/** After the categories: a new one, and changing those there are. */
function CategoryButtons({ onMade }: { onMade?: (id: string) => void }) {
  const cats = useCategories();
  const [open, setOpen] = useState<'new' | 'all' | null>(null);
  return (
    <>
      <button type="button" className="chip" onClick={() => setOpen('new')}>
        <Icon name="plus" size={12} /> {tx('新增分類')}
      </button>
      {cats.length > 0 && (
        <button type="button" className="chip" onClick={() => setOpen('all')}>
          <Icon name="edit" size={12} /> {tx('管理分類')}
        </button>
      )}
      {open === 'new' && <CategoryDialog onClose={() => setOpen(null)} onMade={onMade} />}
      {open === 'all' && <CategoriesDialog onClose={() => setOpen(null)} />}
    </>
  );
}

// ---------------------------------------------------------------- making and changing a task

interface Ask {
  /** The task to change; a new one without it. */
  id?: string;
  category?: string;
  daily?: boolean;
}
const useTaskDialog = create<{ ask: Ask | null }>(() => ({ ask: null }));
export const openTaskDialog = (ask: Ask) => useTaskDialog.setState({ ask });

/** Rendered once by the app shell. */
export function TaskDialogHost() {
  const ask = useTaskDialog((s) => s.ask);
  const obj = useSpace().objects.get(ask?.id ?? '');
  if (!ask || (ask.id && !obj)) return null;
  return <TaskDialog key={ask.id ?? 'new'} ask={ask} obj={obj} />;
}

const dateInput = (t: number | null) => (t === null ? '' : dayKey(t));

function TaskDialog({ ask, obj }: { ask: Ask; obj?: EyesObject }) {
  const spaceId = useSpace().space.id;
  const cats = useCategories();
  const showToast = useUI((s) => s.showToast);
  const [name, setName] = useState(obj?.name ?? '');
  const [note, setNote] = useState(obj?.description ?? '');
  const [icon, setIcon] = useState(obj?.icon ?? '');
  const [daily, setDaily] = useState(obj ? isDaily(obj) : (ask.daily ?? true));
  const [days, setDays] = useState((obj && dailyDays(obj)) || EVERY_DAY);
  const [due, setDue] = useState(dateInput(obj ? dueOf(obj) : null));
  const [category, setCategory] = useState(obj ? categoryOf(obj) : (ask.category ?? ''));
  const [remind, setRemind] = useState(obj ? remindOf(obj) : '');
  const [subs, setSubs] = useState<Subtask[]>(() => (obj ? subtasksOf(obj) : []));
  const [before] = useState(subs);
  const [newSub, setNewSub] = useState('');
  // Another subtask pushes the field for the next one down: keep it in view.
  const addRef = useRef<HTMLInputElement>(null);
  const hadSubs = useRef(subs.length);
  useEffect(() => {
    if (subs.length > hadSubs.current) addRef.current?.scrollIntoView({ block: 'nearest' });
    hadSubs.current = subs.length;
  }, [subs.length]);
  const subList = useRef<HTMLDivElement>(null);
  const order = useDragOrder(
    subList,
    subs.map((x) => x.id),
    (id) => withChildren(subs, id).map((x) => x.id),
    (id, to) => setSubs((l) => moveSubtask(l, id, to)),
  );
  const patchSub = (id: string, p: Partial<Subtask>) => setSubs((l) => l.map((x) => (x.id === id ? { ...x, ...p } : x)));
  const withNew = () => (newSub.trim() ? [...subs, { id: newId('b'), text: newSub.trim(), done: false, indent: 0 }] : subs);
  const [picking, setPicking] = useState(false);
  const close = () => useTaskDialog.setState({ ask: null });
  const toggleDay = (d: string) => {
    const next = [...EVERY_DAY].filter((x) => (x === d ? !days.includes(x) : days.includes(x))).join('');
    if (next) setDays(next);
  };
  const dueAt = due ? noon(new Date(`${due}T12:00`).getTime()) : null;
  const save = async () => {
    const relations: EyesObject['relations'] = {
      [DAILY_KEY]: daily ? days : null,
      // A daily task has no category (one it had as a to-do is kept, for when it is one again).
      ...(daily ? {} : { [CATEGORY_KEY]: cats.some((c) => c.id === category) ? category : null }),
      [REMIND_KEY]: remind && (daily || dueAt !== null) ? remind : null,
      ...(daily ? {} : { dueDate: dueAt }),
    };
    const description = note.trim();
    if (relations[REMIND_KEY]) void ensureNotifyPermission();
    let id = obj?.id;
    if (obj) {
      const featuredKeys = description && !obj.featuredKeys.includes('description') ? [...obj.featuredKeys, 'description'] : obj.featuredKeys;
      // An uploaded picture stays unless another icon was picked.
      await updateObject(obj.id, { name: name.trim(), description, icon, featuredKeys, relations: { ...obj.relations, ...relations } });
    } else {
      const made = await createObject(spaceId, typeId(spaceId, 'task'), {
        name: name.trim(),
        description,
        icon,
        featuredKeys: description ? ['type', 'description'] : ['type'],
        relations: { done: false, ...relations },
      });
      id = made.id;
    }
    if (id && !daily) await saveSubtasks(id, before, withNew());
    close();
  };
  const week = Array.from({ length: 7 }, (_, i) => noon(Date.now(), i - 6));
  return (
    <Modal title={obj ? tx('編輯任務') : tx('新增任務')} onClose={close}>
      <form
        className="dialog task-dialog"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim()) void save();
        }}
      >
        <div className="task-dialog-top">
          <button type="button" className="task-dialog-icon" aria-label={tx('任務圖示')} onClick={() => setPicking(true)}>
            {icon ? <ObjIcon obj={{ ...(obj ?? ({} as EyesObject)), icon }} size={34} /> : <Emo e={daily ? '🔁' : '📝'} />}
          </button>
          <div className="grow">
            <input className="input" autoFocus={!obj} placeholder={tx('任務名稱')} aria-label={tx('任務名稱')} value={name} onChange={(e) => setName(e.target.value)} />
            <input className="input" placeholder={tx('說明（顯示在名稱下面）')} aria-label={tx('任務說明')} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </div>
        <div className="seg" role="group" aria-label={tx('任務種類')}>
          <button type="button" className={daily ? 'on' : ''} aria-pressed={daily} onClick={() => setDaily(true)}>
            {tx('每日任務')}
          </button>
          <button type="button" className={daily ? '' : 'on'} aria-pressed={!daily} onClick={() => setDaily(false)}>
            {tx('待辦事項')}
          </button>
        </div>
        {daily ? (
          <div className="task-days" role="group" aria-label={tx('重複')}>
            {WEEKDAYS.map((w, i) => (
              <button key={i} type="button" className={days.includes(String(i)) ? 'on' : ''} aria-pressed={days.includes(String(i))} aria-label={tx('星期{0}', w)} onClick={() => toggleDay(String(i))}>
                {w}
              </button>
            ))}
          </div>
        ) : (
          <label className="field">
            <span>{tx('截止日期')}</span>
            <input className="input" type="date" aria-label={tx('截止日期')} value={due} onChange={(e) => setDue(e.target.value)} />
          </label>
        )}
        {!daily && (
          <div className="field">
            <span>{tx('子任務')}</span>
            <div className="task-sub-edit" ref={subList} role="group" aria-label={tx('子任務')}>
              {subs.map((x) => (
                <div key={x.id} data-drag={x.id} className={`row gap ${order.rowClass(x.id)}`}>
                  {subs.length > 1 && <Grip name={x.text} {...order.grip(x.id)} />}
                  <input type="checkbox" aria-label={tx('完成：{0}', x.text)} checked={x.done} onChange={(e) => patchSub(x.id, { done: e.target.checked })} />
                  <input className="input grow" aria-label={tx('子任務名稱')} value={x.text} onChange={(e) => patchSub(x.id, { text: e.target.value })} onKeyDown={(e) => e.key === 'Enter' && e.preventDefault()} />
                  <button type="button" className="icon-btn tiny" aria-label={tx('刪除子任務 {0}', x.text)} onClick={() => setSubs(subs.filter((y) => y.id !== x.id))}>
                    <Icon name="close" size={13} />
                  </button>
                </div>
              ))}
              <div className="row gap">
                <input
                  ref={addRef}
                  className="input grow"
                  placeholder={tx('新增子任務，按 Enter 加下一個')}
                  aria-label={tx('新增子任務')}
                  value={newSub}
                  onChange={(e) => setNewSub(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter' || e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    setSubs(withNew());
                    setNewSub('');
                  }}
                />
                <button
                  type="button"
                  className="icon-btn small"
                  aria-label={tx('加入子任務')}
                  disabled={!newSub.trim()}
                  onClick={() => {
                    setSubs(withNew());
                    setNewSub('');
                  }}
                >
                  <Icon name="plus" size={15} />
                </button>
              </div>
            </div>
          </div>
        )}
        {!daily && (
          <div className="field">
            <span>{tx('分類')}</span>
            <div className="task-cats" role="group" aria-label={tx('選擇分類')}>
              {cats.map((c) => (
                <button key={c.id} type="button" className={`chip c-${c.color} ${category === c.id ? 'on' : ''}`} aria-pressed={category === c.id} onClick={() => setCategory(category === c.id ? '' : c.id)}>
                  {c.icon ? <Emo e={c.icon} /> : <span className="task-dot" />} {c.label}
                </button>
              ))}
              <CategoryButtons onMade={setCategory} />
            </div>
          </div>
        )}
        <label className="check-line">
          <input type="checkbox" checked={!!remind} disabled={!daily && !due} onChange={(e) => setRemind(e.target.checked ? '21:00' : '')} />
          {daily ? tx('提醒我（當天已完成就不提醒）') : tx('在截止日期提醒我')}
          {remind && (daily || due) && <input className="input task-time" type="time" aria-label={tx('提醒時間')} value={remind} onChange={(e) => setRemind(e.target.value || '21:00')} />}
        </label>
        {obj && isDaily(obj) && (
          <div className="field">
            <span>{tx('最近七天（可以補打勾）')}</span>
            <div className="task-week" role="group" aria-label={tx('最近七天')}>
              {week.map((t) => {
                const k = dayKey(t);
                const on = didOn(obj, k);
                return (
                  <button
                    key={k}
                    type="button"
                    className={`${on ? 'on' : ''} ${onDay(obj, t) ? '' : 'rest'}`}
                    aria-pressed={on}
                    aria-label={k}
                    onClick={() => void updateObject(obj.id, { relations: { ...obj.relations, [didKey(k)]: on ? null : true } })}
                  >
                    <small>{WEEKDAYS[new Date(t).getDay()]}</small>
                    {new Date(t).getDate()}
                  </button>
                );
              })}
            </div>
          </div>
        )}
        <div className="row gap end dialog-actions">
          {obj && (
            <button
              type="button"
              className="btn ghost danger"
              onClick={() => {
                close();
                void setArchived([obj.id], true).then(() => showToast(tx('已移到垃圾桶')));
              }}
            >
              {tx('移到垃圾桶')}
            </button>
          )}
          {obj && (
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                close();
                openObject(obj.id);
              }}
            >
              {tx('開啟頁面')}
            </button>
          )}
          <button type="submit" className="btn primary" disabled={!name.trim()}>
            {tx('儲存')}
          </button>
        </div>
      </form>
      {picking && (
        <Modal title={tx('任務圖示')} onClose={() => setPicking(false)}>
          <EmojiPicker
            onPick={(e) => {
              setIcon(e);
              setPicking(false);
            }}
            onRemove={() => {
              setIcon('');
              setPicking(false);
            }}
          />
        </Modal>
      )}
    </Modal>
  );
}
