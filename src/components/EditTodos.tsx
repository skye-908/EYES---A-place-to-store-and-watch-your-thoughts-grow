// 繼續編輯...: blocks and words marked 「稍後回來...」, gathered from every page. The home
// page shows three at most: the pinned ones, then the latest; 顯示更多 opens the
// 繼續編輯 page, where they are filed under the sidebar's pages. Ticking one
// off removes the mark.
import { useMemo, useState } from 'react';
import { create } from 'zustand';
import type { EyesObject } from '../db/schema';
import { addWidget, updateObject } from '../db/repo';
import { changedLater, doneLater, laterItems, type LaterItem } from '../lib/blocks';
import { sidebarCategories } from '../lib/categories';
import { navigate, openObject } from '../state/router';
import { useSpace } from '../state/space';
import { useUI } from '../state/ui';
import { EmoText, Icon, ObjIcon } from './common';
import { Fold } from './motion';
import { openReminderSettings } from './Reminders';
import { TopBar } from './TopBar';
import { tx } from '../i18n';

const COLLAPSED_KEY = 'eyes-edit-todos-collapsed';
const PROMPT_KEY = 'eyes-edit-todos-prompt';
/** At most this many can be pinned to the top. */
export const MAX_PINNED = 3;
/** The home page's card shows this many at most, pinned or not. */
const HOME_MOST = 3;

/** 隨機編輯提示 on the home page's card: on unless switched off, kept on this device. */
const usePrompt = create<{ on: boolean }>(() => ({ on: localStorage.getItem(PROMPT_KEY) !== '0' }));
function PromptButton() {
  const on = usePrompt((s) => s.on);
  return (
    <button
      className={`icon-btn small ${on ? 'on' : ''}`}
      aria-label={tx('編輯提示')}
      aria-pressed={on}
      title={on ? tx('關閉編輯提示') : tx('顯示編輯提示')}
      onClick={() => {
        localStorage.setItem(PROMPT_KEY, on ? '0' : '1');
        usePrompt.setState({ on: !on });
      }}
    >
      <Icon name="bulb" size={16} />
    </button>
  );
}

/** After opening a page from the list, the page scrolls to this block (see BlockEditor). */
export const FOCUS_BLOCK_KEY = 'eyes-focus-block';
/** …and shows these words in it (a mark's id). */
export const FOCUS_MARK_KEY = 'eyes-focus-mark';

export interface TodoItem extends LaterItem {
  obj: EyesObject;
}

/** Every 稍後回來 item, the latest first. */
export function useTodoItems(): TodoItem[] {
  const ctx = useSpace();
  return useMemo(
    () =>
      ctx.all
        .filter((o) => !o.isArchived && !o.isTemplate && !o.deletedAt)
        .flatMap((obj) => laterItems(obj).map((x) => ({ obj, ...x })))
        .sort((a, b) => b.t.at - a.t.at),
    [ctx.all],
  );
}

/** The items grouped by page (sidebar widget count). */
export function useEditTodoGroups(): { obj: EyesObject; todos: TodoItem[] }[] {
  const items = useTodoItems();
  const groups = new Map<string, { obj: EyesObject; todos: TodoItem[] }>();
  for (const it of items) (groups.get(it.obj.id) ?? groups.set(it.obj.id, { obj: it.obj, todos: [] }).get(it.obj.id)!).todos.push(it);
  return [...groups.values()];
}

export function openEditTodo(item: TodoItem) {
  sessionStorage.setItem(FOCUS_BLOCK_KEY, item.blockId);
  if (item.id !== item.blockId) sessionStorage.setItem(FOCUS_MARK_KEY, item.id);
  else sessionStorage.removeItem(FOCUS_MARK_KEY);
  openObject(item.obj.id);
}

export const openContinue = () => navigate({ name: 'continue' });

/** Pin or unpin an item (at most three pinned); false when that is already three. */
export async function setTodoPinned(item: TodoItem, pinned: boolean, all: TodoItem[]): Promise<boolean> {
  if (pinned && all.filter((x) => x.t.pinned && !(x.id === item.id && x.obj.id === item.obj.id)).length >= MAX_PINNED) return false;
  const { pinned: _p, ...rest } = item.t;
  await updateObject(item.obj.id, (cur) => changedLater(cur, item.id, pinned ? { ...rest, pinned: true } : rest));
  return true;
}

function useCollapsed(): [Set<string>, (id: string) => void] {
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as string[]));
  const toggle = (id: string) => {
    const next = new Set(collapsed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setCollapsed(next);
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
  };
  return [collapsed, toggle];
}

/** One item: tick it off, open it, pin it. */
function TodoRow({ item, all, compact, showPage, go }: { item: TodoItem; all: TodoItem[]; compact?: boolean; showPage?: boolean; go: (fn: () => void) => void }) {
  const ctx = useSpace();
  const showToast = useUI((s) => s.showToast);
  const { obj, t } = item;
  const done = () => void updateObject(obj.id, (cur) => doneLater(cur, item.id));
  const pin = async () => {
    if (!(await setTodoPinned(item, !t.pinned, all))) showToast(tx('最多釘選 {0} 個', MAX_PINNED));
  };
  return (
    <div className={`edit-todo-item ${t.pinned ? 'pinned' : ''}`}>
      <button className="checkbox" role="checkbox" aria-checked={false} aria-label={tx('完成：{0}', t.name)} title={tx('編輯好了：移除')} onClick={done} />
      <button className="edit-todo-text" onClick={() => go(() => openEditTodo(item))}>
        <span className="edit-todo-name">{t.name}</span>
        {t.note && !compact && <span className="edit-todo-note">{t.note}</span>}
        {showPage && !t.name.startsWith(obj.name || tx('未命名')) && (
          <span className="edit-todo-in">
            <ObjIcon obj={obj} type={ctx.typeOf(obj)} size={14} />
            <span className="ellipsis">{obj.name || tx('未命名')}</span>
          </span>
        )}
      </button>
      {!compact && (
        <button
          className={`icon-btn tiny edit-todo-pin ${t.pinned ? 'on' : ''}`}
          aria-pressed={!!t.pinned}
          aria-label={t.pinned ? tx('取消釘選：{0}', t.name) : tx('釘選：{0}', t.name)}
          title={t.pinned ? tx('取消釘選') : tx('釘選在上方')}
          onClick={() => void pin()}
        >
          <Icon name="pin" size={14} />
        </button>
      )}
    </div>
  );
}

interface CategoryGroup {
  id: string;
  obj?: EyesObject;
  root?: EyesObject;
  items: TodoItem[];
  order: number;
}

/** The items filed under the sidebar's pages (see lib/categories); the rest under 其他. */
function useCategoryGroups(items: TodoItem[]): CategoryGroup[] {
  const ctx = useSpace();
  return useMemo(() => {
    const cats = sidebarCategories(ctx.widgets, ctx.all, [...new Set(items.map((i) => i.obj.id))]);
    const groups = new Map<string, CategoryGroup>();
    for (const it of items) {
      const c = cats.get(it.obj.id);
      const id = c?.id ?? '';
      let g = groups.get(id);
      if (!g) {
        g = { id, obj: c ? ctx.objects.get(c.id) : undefined, root: c?.rootId ? ctx.objects.get(c.rootId) : undefined, items: [], order: c ? c.order : Infinity };
        groups.set(id, g);
      }
      g.items.push(it);
    }
    return [...groups.values()].sort((a, b) => a.order - b.order);
  }, [ctx.widgets, ctx.all, ctx.objects, items]);
}

/** The items by sidebar page, each group folding like a sidebar widget. */
export function EditTodoList({ compact, onNavigate }: { compact?: boolean; onNavigate?: (fn: () => void) => void }) {
  const ctx = useSpace();
  const all = useTodoItems();
  const groups = useCategoryGroups(all);
  const [collapsed, toggle] = useCollapsed();
  const go = (fn: () => void) => (onNavigate ? onNavigate(fn) : fn());
  if (!all.length) return <div className={compact ? 'widget-empty' : 'menu-empty'}>{tx('沒有稍後回來的內容。選取文字或在區塊選單選「稍後回來...」加入。')}</div>;
  return (
    <div className={`edit-todos ${compact ? 'compact' : ''}`}>
      {groups.map((g) => {
        const key = g.id || '__other';
        const name = g.obj ? g.obj.name || tx('未命名') : tx('其他');
        const open = !collapsed.has(key);
        return (
          <div key={key} className="edit-todo-group" role="group" aria-label={name}>
            <div className="edit-todo-page">
              <button className={`tree-toggle ${open ? 'open' : ''}`} aria-label={open ? tx('收合 {0}', name) : tx('展開 {0}', name)} aria-expanded={open} onClick={() => toggle(key)}>
                <Icon name="chevron" size={12} />
              </button>
              <button className="edit-todo-page-name" onClick={() => (g.obj ? go(() => openObject(g.obj!.id)) : toggle(key))}>
                {g.obj ? <ObjIcon obj={g.obj} type={ctx.typeOf(g.obj)} size={16} /> : <span className="menu-emoji">📂</span>}
                <span className="ellipsis">{name}</span>
                {g.root && !compact && <span className="edit-todo-root ellipsis">{g.root.name}</span>}
              </button>
              <span className="count">{g.items.length}</span>
            </div>
            <Fold open={open}>
              {g.items.map((it) => (
                <TodoRow key={`${it.obj.id}:${it.id}`} item={it} all={all} compact={compact} showPage={!compact} go={go} />
              ))}
            </Fold>
          </div>
        );
      })}
    </div>
  );
}

/** The home page's card: always there. */
export function EditTodosSection() {
  const ctx = useSpace();
  const all = useTodoItems();
  const pinnedItems = all.filter((x) => x.t.pinned).slice(0, HOME_MOST);
  const rest = all.filter((x) => !pinnedItems.includes(x));
  const shown = rest.slice(0, HOME_MOST - pinnedItems.length);
  const left = rest.length - shown.length;
  const prompt = usePrompt((s) => s.on);
  const widgetPinned = ctx.widgets.some((w) => w.kind === 'editTodos');
  // 隨機編輯提示: one of the items, picked at random (another one on 換一個).
  const [seed, setSeed] = useState(() => Math.random());
  const pick = prompt && all.length ? all[Math.floor(seed * all.length) % all.length] : null;
  const go = (fn: () => void) => fn();
  return (
    <section className="edit-todos-section" aria-label={tx('繼續編輯...')}>
      <div className="edit-todos-head">
        <button className="edit-todos-title" onClick={openContinue} title={tx('打開繼續編輯')}>
          <EmoText text={tx('🔖 繼續編輯...')} />
        </button>
        <span className={`edit-todos-count ${all.length ? '' : 'none'}`}>{all.length}</span>
        <span className="grow" />
        <PromptButton />
        <button className="icon-btn small" aria-label={tx('提醒設定')} title={tx('提醒設定')} onClick={() => openReminderSettings()}>
          <Icon name="bell" size={16} />
        </button>
        {!widgetPinned && (
          <button className="icon-btn small" aria-label={tx('釘選到側邊欄')} title={tx('釘選到側邊欄')} onClick={() => void addWidget(ctx.space.id, 'editTodos')}>
            <Icon name="pin" size={16} />
          </button>
        )}
      </div>
      {pick && (
        <div className="edit-todo-prompt" role="note">
          <span className="edit-todo-prompt-text">
            {tx('猜你現在想先編輯')}<b>{tx('【')}{pick.t.name}{tx('】')}</b>{tx('？')}
          </span>
          <span className="row gap">
            <button className="btn small primary" onClick={() => openEditTodo(pick)}>
              {tx('去編輯')}
            </button>
            {all.length > 1 && (
              <button className="btn small ghost" onClick={() => setSeed((x) => (x + 1 / all.length + Math.random() * 0.5) % 1)}>
                {tx('換一個')}
              </button>
            )}
          </span>
        </div>
      )}
      {!all.length && <div className="menu-empty">{tx('沒有稍後回來的內容。選取文字或在區塊選單選「稍後回來...」加入。')}</div>}
      {pinnedItems.length > 0 && (
        <div className="edit-todos-pinned" role="group" aria-label={tx('已釘選')}>
          {pinnedItems.map((it) => (
            <TodoRow key={`${it.obj.id}:${it.id}`} item={it} all={all} showPage go={go} />
          ))}
        </div>
      )}
      {shown.length > 0 && (
        <div className="edit-todos-latest" role="group" aria-label={tx('稍後回來')}>
          {shown.map((it) => (
            <TodoRow key={`${it.obj.id}:${it.id}`} item={it} all={all} showPage go={go} />
          ))}
        </div>
      )}
      {left > 0 && (
        <button className="btn small ghost edit-todos-more" onClick={openContinue}>
          {tx('顯示更多（還有')} {left} {tx('個）')}
        </button>
      )}
    </section>
  );
}

/** The 繼續編輯 page: a few numbers, the pinned items, then every item by sidebar page. */
export function ContinueEditing() {
  const all = useTodoItems();
  const groups = useCategoryGroups(all);
  const pinnedItems = all.filter((x) => x.t.pinned);
  const pages = new Set(all.map((x) => x.obj.id)).size;
  const go = (fn: () => void) => fn();
  return (
    <div className="main">
      <TopBar title={tx('繼續編輯...')} />
      <div className="page-scroll">
        <div className="page-inner narrow continue-page">
          <h1 className="page-title"><EmoText text={tx('🔖 繼續編輯...')} /></h1>
          <div className="continue-stats" role="group" aria-label={tx('統計')}>
            <div className="continue-stat main">
              <b>{all.length}</b>
              <span>{tx('待編輯項目')}</span>
            </div>
            <div className="continue-stat">
              <b>{pages}</b>
              <span>{tx('頁面')}</span>
            </div>
            <div className="continue-stat">
              <b>{groups.length}</b>
              <span>{tx('分類')}</span>
            </div>
            <div className="continue-stat">
              <b>
                {pinnedItems.length}/{MAX_PINNED}
              </b>
              <span>{tx('已釘選')}</span>
            </div>
          </div>
          {pinnedItems.length > 0 && (
            <section className="edit-todos-pinned continue-pinned" aria-label={tx('已釘選')}>
              <h2 className="continue-h"><EmoText text={tx('📌 已釘選')} /></h2>
              {pinnedItems.map((it) => (
                <TodoRow key={`${it.obj.id}:${it.id}`} item={it} all={all} showPage go={go} />
              ))}
            </section>
          )}
          <EditTodoList />
        </div>
      </div>
    </div>
  );
}
