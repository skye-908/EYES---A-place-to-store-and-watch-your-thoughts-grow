// 設定 › 手機編輯工具列: the buttons of the phone's editing toolbar. Drag (⠿) to
// reorder, ✕ to take out, ＋ to put back.
import { useRef, useState } from 'react';
import { DEFAULT_TOOLS, TOOLS, useToolbar, type ToolId } from './editor/toolbar';
import { Icon } from './common';

export function ToolbarSettings() {
  const { tools, set } = useToolbar();
  const [drag, setDrag] = useState<{ id: ToolId; over: number } | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const unused = (Object.keys(TOOLS) as ToolId[]).filter((t) => !tools.includes(t));
  const move = (from: number, to: number) => {
    const next = [...tools];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    set(next);
  };
  /** Drag with a finger or the mouse (pointer events): the row under the pointer is where it goes. */
  const startDrag = (id: ToolId, e: React.PointerEvent<HTMLElement>) => {
    e.preventDefault();
    const el = e.currentTarget;
    el.setPointerCapture(e.pointerId);
    // Where it goes: how many of the other rows are above the pointer.
    const indexAt = (y: number) =>
      [...(list.current?.querySelectorAll<HTMLElement>('.tool-row:not(.dragging)') ?? [])].filter((r) => {
        const rect = r.getBoundingClientRect();
        return y > rect.top + rect.height / 2;
      }).length;
    setDrag({ id, over: tools.indexOf(id) });
    const onMove = (ev: PointerEvent) => setDrag({ id, over: indexAt(ev.clientY) });
    const onUp = (ev: PointerEvent) => {
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onUp);
      const to = indexAt(ev.clientY);
      const from = tools.indexOf(id);
      if (to !== from) move(from, to); // move() takes it out first, so `to` counts the others
      setDrag(null);
    };
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onUp);
  };
  return (
    <section className="settings-card toolbar-settings">
      <h2>手機編輯工具列</h2>
      <p className="muted">編輯文字時出現在鍵盤上方的按鈕。拖曳 ⠿ 排列順序，✕ 移除，下方 ＋ 加回。</p>
      <div className="toolbar-preview" aria-hidden="true">
        {tools.map((t) => (
          <span key={t} className={`kbd-tool-${t}`}>
            {TOOLS[t].label}
          </span>
        ))}
      </div>
      <div className="tool-list" ref={list} role="list" aria-label="工具列按鈕">
        {tools.map((t, i) => (
          <div key={t} role="listitem" className={`tool-row ${drag?.id === t ? 'dragging' : ''} ${drag && drag.id !== t && drag.over === tools.filter((x) => x !== drag.id).indexOf(t) ? 'drop' : ''}`}>
            <span className="tool-grip" aria-label={`拖曳 ${TOOLS[t].name}`} onPointerDown={(e) => startDrag(t, e)}>
              ⠿
            </span>
            <span className={`tool-label kbd-tool-${t}`}>{TOOLS[t].label}</span>
            <span className="grow">{TOOLS[t].name}</span>
            <button className="icon-btn tiny" aria-label={`上移 ${TOOLS[t].name}`} disabled={i === 0} onClick={() => move(i, i - 1)}>
              ↑
            </button>
            <button className="icon-btn tiny" aria-label={`移除 ${TOOLS[t].name}`} onClick={() => set(tools.filter((x) => x !== t))}>
              <Icon name="close" size={13} />
            </button>
          </div>
        ))}
      </div>
      {unused.length > 0 && (
        <div className="tool-unused">
          {unused.map((t) => (
            <button key={t} className="chip" aria-label={`加入 ${TOOLS[t].name}`} onClick={() => set([...tools, t])}>
              ＋ <span className={`kbd-tool-${t}`}>{TOOLS[t].label}</span> {TOOLS[t].name}
            </button>
          ))}
        </div>
      )}
      <button className="btn small ghost" onClick={() => set(DEFAULT_TOOLS)}>
        還原預設
      </button>
    </section>
  );
}
