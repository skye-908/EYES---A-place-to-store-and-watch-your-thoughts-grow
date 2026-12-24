// 任務: 每日任務 (open again every day) and 目標 (done once), as cards under their categories.
// A tool of the home page with a page of its own. Every one is a task object: its name,
// icon and description are the card's; see lib/tasks for what else it keeps.
import { useEffect, useMemo, useState } from 'react';
import { create } from 'zustand';
import { createObject, setArchived, setRelationValue, updateObject, updateRelation } from '../db/repo';
import { OPTION_COLORS, type EyesObject, type SelectOption } from '../db/schema';
import { typeId } from '../db/seed';
import { addCategory } from '../db/tasks';
import { dayKey } from '../lib/activity';
import {
  CATEGORY_KEY, DAILY_KEY, EVERY_DAY, REMIND_KEY, categoryOf, dailyDays, didKey, didOn, doneToday, dueOf, isDaily, isDone, isOverdue, isToday, noon, onDay, remindOf, sortTasks, streak,
} from '../lib/tasks';
import { navigate, openObject } from '../state/router';
import { useSpace } from '../state/space';
import { useUI } from '../state/ui';
import { Emo, EmoText, EmojiPicker, Icon, Modal, ObjIcon, formatDate } from './common';
import { appConfirm, appPrompt } from './dialogs';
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

const useCategories = (): SelectOption[] => useSpace().relations.get(CATEGORY_KEY)?.options ?? [];

interface Group {
  id: string;
  cat?: SelectOption;
  tasks: EyesObject[];
}
/** By category, in the categories' order; the rest under 未分類. */
function groupTasks(tasks: EyesObject[], cats: SelectOption[]): Group[] {
  const groups: Group[] = [...cats.map((cat) => ({ id: cat.id, cat, tasks: [] as EyesObject[] })), { id: '', tasks: [] }];
  for (const o of tasks) (groups.find((g) => g.id === categoryOf(o)) ?? groups[groups.length - 1]).tasks.push(o);
  return groups.filter((g) => g.tasks.length);
}

const daysText = (days: string): string =>
  days.length === 7 ? tx('每天') : days === '12345' ? tx('平日') : days === '06' ? tx('週末') : tx('每週{0}', [...days].map((d) => WEEKDAYS[Number(d)]).join(tx('、')));

/** 每天 · 🔥 3 · ⏰ 21:00, or a goal's date. */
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

/** The pixel-cornered box, in the category's colour. */
function Check({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button className={`task-check ${on ? 'on' : ''}`} role="checkbox" aria-checked={on} aria-label={label} onClick={onClick}>
      <span className="task-box">
        {on && (
          <svg viewBox="0 0 9 7" width="18" height="14" shapeRendering="crispEdges" fill="currentColor" aria-hidden>
            <path d="M0 3h2v1h1v1h1V4h1V3h1V2h1V1h1V0h1v2H8v1H7v1H6v1H5v1H4v1H3V6H2V5H1V4H0z" />
          </svg>
        )}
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
      <button className="task-open" {...openProps(obj.id)}>
        {!compact && <span className="task-icon">{obj.icon ? <ObjIcon obj={obj} size={40} /> : <span className="task-emoji"><Emo e={cat?.icon ?? (isDaily(obj) ? '🔁' : '🎯')} /></span>}</span>}
        <span className="task-text">
          <span className="task-name">{name}</span>
          {obj.description && <span className="task-note">{obj.description}</span>}
          {!compact && <Facts obj={obj} />}
        </span>
      </button>
      <Check on={done} label={tx('完成：{0}', name)} onClick={() => void setRelationValue(obj.id, 'done', !done)} />
    </div>
  );
}

function useCollapsed(): [Set<string>, (id: string) => void] {
  const [set, setSet] = useState<Set<string>>(() => {
    try {
      return new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as string[]);
    } catch {
      return new Set();
    }
  });
  const toggle = (id: string) => {
    const next = new Set(set);
    if (!next.delete(id)) next.add(id);
    setSet(next);
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
  };
  return [set, toggle];
}

/** The cards under their categories, each folding. `limit`: at most this many each, the open ones first. */
function TaskGroups({ tasks, limit }: { tasks: EyesObject[]; limit?: number }) {
  const cats = useCategories();
  const [collapsed, toggle] = useCollapsed();
  const [editCat, setEditCat] = useState<string | null>(null);
  const groups = groupTasks(tasks, cats);
  return (
    <>
      {groups.map((g) => {
        const name = g.cat?.label ?? tx('未分類');
        const key = g.id || '__none';
        const open = !collapsed.has(key);
        const left = g.tasks.filter((o) => !isDone(o));
        const shown = !limit || g.tasks.length <= limit ? g.tasks : left.slice(0, limit);
        const more = g.tasks.length - shown.length;
        return (
          <div key={key} className={`task-group c-${g.cat?.color ?? 'none'}`} role="group" aria-label={name}>
            {(cats.length > 0 || g.cat) && (
              <div className="task-group-head">
                <button className="task-group-name" aria-expanded={open} onClick={() => toggle(key)}>
                  <span className={`tree-toggle ${open ? 'open' : ''}`}>
                    <Icon name="chevron" size={12} />
                  </span>
                  {g.cat?.icon ? <Emo e={g.cat.icon} /> : <span className="task-dot" />}
                  <span className="ellipsis">{name}</span>
                  <span className="task-group-count">{`${g.tasks.length - left.length}/${g.tasks.length}`}</span>
                </button>
                {g.cat && (
                  <button className="icon-btn tiny" aria-label={tx('編輯分類 {0}', name)} onClick={() => setEditCat(g.id)}>
                    <Icon name="more" size={14} />
                  </button>
                )}
                <button className="icon-btn tiny" aria-label={tx('在「{0}」新增任務', name)} onClick={() => openTaskDialog({ category: g.id })}>
                  <Icon name="plus" size={14} />
                </button>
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
              <button className="btn small ghost edit-todos-more" onClick={openTasks}>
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

/** What the home page lists: today's daily tasks, the goals still open, and what was done today. */
const onHome = (o: EyesObject) => (isDaily(o) ? isToday(o) : !o.relations.done || doneToday(o));

/** The home page's card. */
export function TasksSection() {
  useToday();
  const tasks = useTasks().filter(onHome);
  const left = tasks.filter((o) => !isDone(o)).length;
  return (
    <section className="edit-todos-section tasks-section" aria-label={tx('任務')}>
      <div className="edit-todos-head">
        <button className="edit-todos-title" onClick={openTasks} title={tx('打開任務')}>
          <EmoText text={tx('✅ 任務')} />
        </button>
        <span className="edit-todos-count">{left}</span>
        <span className="grow" />
        <CompactButton />
        <button className="icon-btn small" aria-label={tx('新增任務')} title={tx('新增任務')} onClick={() => openTaskDialog({})}>
          <Icon name="plus" size={16} />
        </button>
      </div>
      {tasks.length ? <TaskGroups tasks={tasks} limit={PER_CATEGORY} /> : <div className="menu-empty">{tx('今天沒有任務。按 ＋ 新增每日任務或目標。')}</div>}
    </section>
  );
}

type Shelf = 'today' | 'all' | 'daily' | 'goal' | 'done';

/** The 任務 page: shelves on top, then the cards by category. */
export function TasksPage() {
  useToday();
  const tasks = useTasks();
  const cats = useCategories();
  const [shelf, setShelf] = useState<Shelf>('today');
  const [cat, setCat] = useState<string | null>(null);
  const open = (o: EyesObject) => isDaily(o) || !o.relations.done || doneToday(o);
  const shelves: { id: Shelf; icon: string; name: string; has: (o: EyesObject) => boolean }[] = [
    { id: 'today', icon: '☀️', name: tx('今天'), has: (o) => isToday(o) },
    { id: 'daily', icon: '🔁', name: tx('每日任務'), has: isDaily },
    { id: 'goal', icon: '🎯', name: tx('目標'), has: (o) => !isDaily(o) && open(o) },
    { id: 'all', icon: '📋', name: tx('全部'), has: open },
    { id: 'done', icon: '🏆', name: tx('已達成目標'), has: (o) => !isDaily(o) && !!o.relations.done },
  ];
  const chosen = cats.some((c) => c.id === cat) ? cat : null;
  const shown = tasks.filter((o) => shelves.find((s) => s.id === shelf)!.has(o) && (!chosen || categoryOf(o) === chosen));
  const newCategory = async () => {
    const label = (await appPrompt(tx('分類名稱'), '', { title: tx('新增分類') }))?.trim();
    if (label) await addCategory(spaceId, label);
  };
  const spaceId = useSpace().space.id;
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
            <button className="btn primary" onClick={() => openTaskDialog({ category: chosen ?? '', daily: shelf !== 'goal' })}>
              <Icon name="plus" size={14} /> {tx('新增任務')}
            </button>
          </div>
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
              <button className={`chip ${chosen ? '' : 'on'}`} aria-pressed={!chosen} onClick={() => setCat(null)}>
                {tx('所有分類')}
              </button>
            )}
            {cats.map((c) => (
              <button key={c.id} className={`chip c-${c.color} ${chosen === c.id ? 'on' : ''}`} aria-pressed={chosen === c.id} onClick={() => setCat(chosen === c.id ? null : c.id)}>
                {c.icon ? <Emo e={c.icon} /> : <span className="task-dot" />} {c.label}
              </button>
            ))}
            <button className="chip" onClick={() => void newCategory()}>
              <Icon name="plus" size={12} /> {tx('新增分類')}
            </button>
          </div>
          {shown.length ? <TaskGroups tasks={shown} /> : <div className="menu-empty">{tx('這裡沒有任務。')}</div>}
        </div>
      </div>
    </div>
  );
}

/** On a task's page, under its title: what it is, and the way to change that. */
export function TaskBar({ obj }: { obj: EyesObject }) {
  useToday();
  return (
    <button className="task-bar" onClick={() => openTaskDialog({ id: obj.id })} aria-label={tx('編輯任務設定')}>
      <EmoText text={isDaily(obj) ? tx('🔁 每日任務') : tx('🎯 目標')} />
      <Facts obj={obj} plain />
      <Icon name="settings" size={14} />
    </button>
  );
}

// ---------------------------------------------------------------- categories

function CategoryDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const rel = useSpace().relations.get(CATEGORY_KEY);
  const at = rel?.options.findIndex((o) => o.id === id) ?? -1;
  const [picking, setPicking] = useState(false);
  if (!rel || at < 0) return null;
  const cat = rel.options[at];
  const patch = (p: Partial<SelectOption>) => void updateRelation(rel.id, { options: rel.options.map((o) => (o.id === id ? { ...o, ...p } : o)) });
  const move = (dir: -1 | 1) => {
    const next = [...rel.options];
    next.splice(at, 1);
    next.splice(at + dir, 0, cat);
    void updateRelation(rel.id, { options: next });
  };
  const remove = async () => {
    if (!(await appConfirm(tx('刪除分類「{0}」？裡面的任務會保留，移到「未分類」。', cat.label), { ok: tx('刪除'), danger: true }))) return;
    onClose();
    await updateRelation(rel.id, { options: rel.options.filter((o) => o.id !== id) });
  };
  return (
    <Modal title={tx('編輯分類')} onClose={onClose}>
      <div className="dialog task-dialog">
        <div className="task-dialog-top">
          <button className="task-dialog-icon" aria-label={tx('分類圖示')} onClick={() => setPicking(true)}>
            {cat.icon ? <Emo e={cat.icon} /> : <Icon name="plus" />}
          </button>
          <input
            className="input grow"
            aria-label={tx('分類名稱')}
            defaultValue={cat.label}
            onBlur={(e) => {
              const label = e.target.value.trim();
              if (label && label !== cat.label) patch({ label });
            }}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
          />
        </div>
        <div className="color-row">
          {OPTION_COLORS.map((c) => (
            <button key={c} className={`color-dot c-${c} ${cat.color === c ? 'on' : ''}`} title={COLOR_NAMES[c]} aria-label={COLOR_NAMES[c]} onClick={() => patch({ color: c })} />
          ))}
        </div>
        <div className="row gap wrap">
          <button className="btn small" disabled={at === 0} onClick={() => move(-1)}>
            {tx('上移')}
          </button>
          <button className="btn small" disabled={at === rel.options.length - 1} onClick={() => move(1)}>
            {tx('下移')}
          </button>
          <span className="grow" />
          <button className="btn small danger" onClick={() => void remove()}>
            {tx('刪除分類')}
          </button>
        </div>
      </div>
      {picking && (
        <Modal title={tx('分類圖示')} onClose={() => setPicking(false)}>
          <EmojiPicker
            onPick={(icon) => {
              patch({ icon });
              setPicking(false);
            }}
            onRemove={() => {
              patch({ icon: undefined });
              setPicking(false);
            }}
          />
        </Modal>
      )}
    </Modal>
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
  const [picking, setPicking] = useState(false);
  const close = () => useTaskDialog.setState({ ask: null });
  const toggleDay = (d: string) => {
    const next = [...EVERY_DAY].filter((x) => (x === d ? !days.includes(x) : days.includes(x))).join('');
    if (next) setDays(next);
  };
  const newCategory = async () => {
    const label = (await appPrompt(tx('分類名稱'), '', { title: tx('新增分類') }))?.trim();
    if (label) setCategory((await addCategory(spaceId, label)).id);
  };
  const dueAt = due ? noon(new Date(`${due}T12:00`).getTime()) : null;
  const save = async () => {
    const relations: EyesObject['relations'] = {
      [DAILY_KEY]: daily ? days : null,
      [CATEGORY_KEY]: category || null,
      [REMIND_KEY]: remind && (daily || dueAt !== null) ? remind : null,
      ...(daily ? {} : { dueDate: dueAt }),
    };
    const description = note.trim();
    if (relations[REMIND_KEY]) void ensureNotifyPermission();
    if (obj) {
      const featuredKeys = description && !obj.featuredKeys.includes('description') ? [...obj.featuredKeys, 'description'] : obj.featuredKeys;
      // An uploaded picture stays unless another icon was picked.
      await updateObject(obj.id, { name: name.trim(), description, icon, featuredKeys, relations: { ...obj.relations, ...relations } });
    } else {
      await createObject(spaceId, typeId(spaceId, 'task'), {
        name: name.trim(),
        description,
        icon,
        featuredKeys: description ? ['type', 'description'] : ['type'],
        relations: { done: false, ...relations },
      });
    }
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
            {icon ? <ObjIcon obj={{ ...(obj ?? ({} as EyesObject)), icon }} size={34} /> : <Emo e={daily ? '🔁' : '🎯'} />}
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
            {tx('目標')}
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
        <div className="field">
          <span>{tx('分類')}</span>
          <div className="task-cats" role="group" aria-label={tx('選擇分類')}>
            {cats.map((c) => (
              <button key={c.id} type="button" className={`chip c-${c.color} ${category === c.id ? 'on' : ''}`} aria-pressed={category === c.id} onClick={() => setCategory(category === c.id ? '' : c.id)}>
                {c.icon ? <Emo e={c.icon} /> : <span className="task-dot" />} {c.label}
              </button>
            ))}
            <button type="button" className="chip" onClick={() => void newCategory()}>
              <Icon name="plus" size={12} /> {tx('新增分類')}
            </button>
          </div>
        </div>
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
