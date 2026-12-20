// 編輯待辦事項: blocks marked "to edit", gathered from every page and grouped by
// page. Ticking one off removes the mark. Shown on the home page (always) and,
// when pinned, in the sidebar.
import { useState } from 'react';
import type { Block, EyesObject } from '../db/schema';
import { addWidget, updateObject } from '../db/repo';
import { editTodos, withoutEditTodo } from '../lib/blocks';
import { openObject } from '../state/router';
import { useSpace } from '../state/space';
import { Icon, ObjIcon } from './common';
import { openReminderSettings } from './Reminders';

const COLLAPSED_KEY = 'eyes-edit-todos-collapsed';

/** After opening a page from the list, the page scrolls to this block (see BlockEditor). */
export const FOCUS_BLOCK_KEY = 'eyes-focus-block';

export function useEditTodoGroups(): { obj: EyesObject; todos: Block[] }[] {
  const ctx = useSpace();
  return ctx.all
    .filter((o) => !o.isArchived && !o.isTemplate)
    .map((obj) => ({ obj, todos: editTodos(obj.blocks) }))
    .filter((g) => g.todos.length)
    .sort((a, b) => Math.max(...b.todos.map((t) => t.editTodo!.at)) - Math.max(...a.todos.map((t) => t.editTodo!.at)));
}

export function openEditTodo(objId: string, blockId: string) {
  sessionStorage.setItem(FOCUS_BLOCK_KEY, blockId);
  openObject(objId);
}

export function EditTodoList({ compact, onNavigate }: { compact?: boolean; onNavigate?: (fn: () => void) => void }) {
  const ctx = useSpace();
  const groups = useEditTodoGroups();
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set(JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as string[]));
  const toggle = (id: string) => {
    const next = new Set(collapsed);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setCollapsed(next);
    localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
  };
  const go = (fn: () => void) => (onNavigate ? onNavigate(fn) : fn());
  const done = (o: EyesObject, b: Block) => void updateObject(o.id, { blocks: withoutEditTodo(o.blocks, b.id) });
  if (!groups.length) return <div className={compact ? 'widget-empty' : 'menu-empty'}>沒有待編輯的內容。在區塊選單選「設為待編輯…」加入。</div>;
  return (
    <div className={`edit-todos ${compact ? 'compact' : ''}`}>
      {groups.map(({ obj, todos }) => {
        const open = !collapsed.has(obj.id);
        return (
          <div key={obj.id} className="edit-todo-group">
            <div className="edit-todo-page">
              <button className={`tree-toggle ${open ? 'open' : ''}`} aria-label={open ? `收合 ${obj.name}` : `展開 ${obj.name}`} aria-expanded={open} onClick={() => toggle(obj.id)}>
                <Icon name="chevron" size={12} />
              </button>
              <button className="edit-todo-page-name" onClick={() => go(() => openObject(obj.id))}>
                <ObjIcon obj={obj} type={ctx.typeOf(obj)} size={16} />
                <span className="ellipsis">{obj.name || '未命名'}</span>
              </button>
              <span className="count">{todos.length}</span>
            </div>
            {open &&
              todos.map((b) => (
                <div key={b.id} className="edit-todo-item">
                  <button className="checkbox" role="checkbox" aria-checked={false} aria-label={`完成：${b.editTodo!.name}`} title="編輯好了：移除" onClick={() => done(obj, b)} />
                  <button className="edit-todo-text" onClick={() => go(() => openEditTodo(obj.id, b.id))}>
                    <span className="edit-todo-name">{b.editTodo!.name}</span>
                    {b.editTodo!.note && !compact && <span className="edit-todo-note">{b.editTodo!.note}</span>}
                  </button>
                </div>
              ))}
          </div>
        );
      })}
    </div>
  );
}

/** The home page's section: always there. */
export function EditTodosSection() {
  const ctx = useSpace();
  const groups = useEditTodoGroups();
  const all = groups.flatMap((g) => g.todos.map((b) => ({ obj: g.obj, b })));
  const count = all.length;
  const pinned = ctx.widgets.some((w) => w.kind === 'editTodos');
  // 隨機編輯提示: one of the to-dos, picked at random (another one on 換一個).
  const [seed, setSeed] = useState(() => Math.random());
  const pick = all.length ? all[Math.floor(seed * all.length) % all.length] : null;
  return (
    <section className="edit-todos-section" aria-label="編輯待辦事項">
      <div className="edit-todos-head">
        <span className="edit-todos-title">📝 編輯待辦事項</span>
        <span className="edit-todos-count">{count}</span>
        <span className="grow" />
        <button className="icon-btn small" aria-label="提醒設定" title="提醒設定" onClick={() => openReminderSettings()}>
          <Icon name="bell" size={16} />
        </button>
        {!pinned && (
          <button className="icon-btn small" aria-label="釘選到側邊欄" title="釘選到側邊欄" onClick={() => void addWidget(ctx.space.id, 'editTodos')}>
            <Icon name="pin" size={16} />
          </button>
        )}
      </div>
      {pick && (
        <div className="edit-todo-prompt" role="note">
          <span className="edit-todo-prompt-text">
            猜你現在想先編輯<b>【{pick.b.editTodo!.name}】</b>？
          </span>
          <span className="row gap">
            <button className="btn small primary" onClick={() => openEditTodo(pick.obj.id, pick.b.id)}>
              去編輯
            </button>
            {all.length > 1 && (
              <button className="btn small ghost" onClick={() => setSeed((x) => (x + 1 / all.length + Math.random() * 0.5) % 1)}>
                換一個
              </button>
            )}
          </span>
        </div>
      )}
      <EditTodoList />
    </section>
  );
}
