// What is on a chosen cell: its name and words, and what can be done with it.
import { useEffect, useRef, useState } from 'react';
import type { EyesObject, Id, MapPoint as Point } from '../../db/schema';
import { editPoint } from '../../db/maps';
import { KIND_NAME, leads } from '../../lib/map';
import { openObject } from '../../state/router';
import { useSpace } from '../../state/space';
import { useUI } from '../../state/ui';
import { Icon } from '../common';
import { displayName } from '../sets/SetView';
import { Glyph } from './draw';
import { tx } from '../../i18n';

/** Words kept a moment after typing, when left, and when it goes away. */
function Words({ value, onSave, label, placeholder, lines, autoFocus, className = '' }: { value: string; onSave: (v: string) => void; label: string; placeholder?: string; lines?: boolean; autoFocus?: boolean; className?: string }) {
  const [text, setText] = useState(value);
  const saved = useRef(value);
  const live = useRef({ text, onSave });
  live.current = { text, onSave };
  const area = useRef<HTMLTextAreaElement>(null);
  const save = () => {
    const t = live.current.text;
    if (t === saved.current) return;
    saved.current = t;
    live.current.onSave(t);
  };
  // Written on another device meanwhile: shown, unless it is being changed here.
  useEffect(() => {
    if (value === saved.current || live.current.text !== saved.current) return;
    saved.current = value;
    setText(value);
  }, [value]);
  useEffect(() => {
    if (text === saved.current) return;
    const t = setTimeout(save, 500);
    return () => clearTimeout(t);
  }, [text]);
  useEffect(() => {
    window.addEventListener('pagehide', save);
    return () => {
      window.removeEventListener('pagehide', save);
      save();
    };
  }, []);
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);
  const same = { value: text, 'aria-label': label, placeholder, autoFocus, onBlur: save, className: `map-words ${className}` };
  return lines ? <textarea ref={area} rows={1} {...same} onChange={(e) => setText(e.target.value)} /> : <input {...same} onChange={(e) => setText(e.target.value)} />;
}

export function MapPoint({
  obj,
  id,
  p,
  fresh,
  onDoor,
  onGo,
  onMove,
  onMark,
  onSplit,
  onRemove,
}: {
  obj: EyesObject;
  id: Id;
  p: Point;
  /** Just put there: its name is asked for. */
  fresh?: boolean;
  onDoor: () => void;
  onGo: () => void;
  onMove: () => void;
  onMark: () => void;
  onSplit: () => void;
  onRemove: () => void;
}) {
  const space = useSpace();
  const pickObject = useUI((s) => s.pickObject);
  const page = p.targetId ? space.objects.get(p.targetId) : undefined;
  const to = p.to ? space.objects.get(p.to.map) : undefined;
  const nameOf = (o: EyesObject) => displayName(o, space.typeOf(o)?.layout);
  return (
    <div className="map-card map-point">
      <div className="map-card-head">
        <Glyph name={p.kind} className={leads(p) ? 'is-exit' : 'is-point'} />
        <Words className="map-name" value={p.name} label={tx('名稱')} placeholder={KIND_NAME[p.kind]} autoFocus={fresh} onSave={(name) => void editPoint(obj.id, id, { name })} />
      </div>
      <Words lines value={p.text} label={tx('描述')} placeholder={p.kind === 'object' ? tx('碰到它時會看到的話…') : p.kind === 'fall' ? tx('掉下去時會看到的話…') : tx('寫一小段描述…')} onSave={(text) => void editPoint(obj.id, id, { text })} />
      {leads(p) ? (
        <>
          {p.kind === 'exit' && <Words value={p.cond ?? ''} label={tx('條件')} placeholder={tx('條件（例如：需要鑰匙）')} className="map-cond" onSave={(cond) => void editPoint(obj.id, id, { cond: cond || undefined })} />}
          <div className="map-card-row">
            {to && !to.isArchived ? (
              <button className="btn primary small" onClick={onGo}>
                {tx('前往「{0}」', nameOf(to))}
              </button>
            ) : (
              p.to && <span className="muted small">{to ? tx('通往的地圖在垃圾桶裡') : tx('通往的地圖已經刪除')}</span>
            )}
            <button className={`btn small ${p.to ? '' : 'primary'}`} onClick={onDoor}>
              {p.kind === 'fall' ? tx('改掉到…') : p.to ? tx('改通往…') : tx('選擇通往哪裡…')}
            </button>
          </div>
        </>
      ) : p.kind === 'object' ? null : (
        <div className="map-card-row">
          {page && !page.isArchived ? (
            <>
              <button className="btn primary small" onClick={(e) => openObject(page.id, e.currentTarget)}>
                {tx('打開頁面：{0}', nameOf(page))}
              </button>
              <button className="icon-btn tiny" aria-label={tx('不再連到這個頁面')} title={tx('不再連到這個頁面')} onClick={() => void editPoint(obj.id, id, { targetId: undefined })}>
                <Icon name="close" size={13} />
              </button>
            </>
          ) : (
            <button className="btn small" onClick={() => pickObject(tx('連到頁面'), (targetId) => void editPoint(obj.id, id, { targetId }))}>
              <Icon name="link" size={14} /> {tx('連到頁面…')}
            </button>
          )}
        </div>
      )}
      {!!p.cells?.length && (
        <div className="map-card-row">
          <span className="muted small grow">{tx('佔 {0} 格', p.cells.length + 1)}</span>
          <button className="btn small" onClick={onSplit}>
            {tx('拆開')}
          </button>
        </div>
      )}
      <div className="map-card-tools">
        {p.kind !== 'fall' && (
          <button className="btn ghost small" onClick={onMove}>
            {tx('移動')}
          </button>
        )}
        <button className="btn ghost small" onClick={onMark}>
          {tx('標記待修改')}
        </button>
        <button className="btn ghost small danger" onClick={onRemove}>
          {p.kind === 'fall' ? tx('不再連到下層') : tx('刪除')}
        </button>
      </div>
    </div>
  );
}
