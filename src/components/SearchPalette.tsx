import { useEffect, useMemo, useRef, useState } from 'react';
import { useBackClose } from '../state/backClose';
import { createPortal } from 'react-dom';
import { beginSearch, searchObjects, type SearchHit } from '../lib/query';
import { useSpace } from '../state/space';
import { openObject } from '../state/router';
import { useUI } from '../state/ui';
import { Icon, ObjIcon, relativeTime } from './common';
import { displayName } from './sets/SetView';
import { createWithTemplate } from './newObject';
import { tx } from '../i18n';

export function SearchPalette() {
  const space = useSpace();
  const { closeSearch, pickHandler, pickTitle } = useUI();
  useBackClose(true, closeSearch);
  const [q, setQ] = useState('');
  const [index, setIndex] = useState(0);
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const pool = useMemo(() => space.all.filter((o) => !o.isTemplate && (!typeFilter || o.typeId === typeFilter)), [space.all, typeFilter]);
  // Mostly found at once; when not, aside from typing, the list showing what it did until then.
  const search = useMemo(() => beginSearch(pool, q, 40), [pool, q]);
  const [late, setLate] = useState<{ of: typeof search; hits: SearchHit[] } | null>(null);
  useEffect(() => {
    if (search.hits) return;
    let stop = false;
    void search.rest(() => stop).then((hits) => {
      if (hits && !stop) setLate({ of: search, hits });
    });
    return () => {
      stop = true;
    };
  }, [search]);
  const found = search.hits ?? (late?.of === search ? late.hits : null);
  const before = useRef<SearchHit[]>([]);
  useEffect(() => {
    if (found) before.current = found;
  }, [found]);
  const current = !!found;
  const hits = found ?? before.current;

  const canCreate = q.trim().length > 0;
  const total = hits.length + (canCreate ? 1 : 0);

  useEffect(() => setIndex(0), [q, typeFilter]);
  useEffect(() => {
    listRef.current?.querySelector('.active')?.scrollIntoView({ block: 'nearest' });
  }, [index]);

  const choose = (id: string) => {
    const handler = pickHandler;
    closeSearch();
    if (handler) handler(id);
    else openObject(id);
  };

  const create = async () => {
    const typeId = typeFilter ?? `${space.space.id}:type:page`;
    const o = await createWithTemplate(space.space.id, typeId, { name: q.trim() }, undefined, !typeFilter);
    if (o) choose(o.id);
  };

  const onKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return; // the keyboard's own list of characters
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setIndex((i) => (i + 1) % Math.max(1, total));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setIndex((i) => (i - 1 + total) % Math.max(1, total));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (!current) {
        // Enter before the list caught up: what was typed decides, not the older list.
        const first = searchObjects(pool, q, 1)[0];
        if (first) choose(first.obj.id);
        else void create();
      } else if (index < hits.length) choose(hits[index].obj.id);
      else if (canCreate) void create();
    } else if (e.key === 'Escape') {
      closeSearch();
    }
  };

  const quickTypes = space.typeList.filter((t) => t.layout !== 'collection').slice(0, 6);

  return createPortal(
    <div className="modal-layer palette-layer" onMouseDown={(e) => e.target === e.currentTarget && closeSearch()}>
      <div className="palette" role="dialog" aria-label={pickTitle || tx('搜尋')}>
        {pickTitle && <div className="palette-title">{pickTitle}</div>}
        <div className="palette-input">
          <Icon name="search" />
          <input
            autoFocus
            placeholder={pickHandler ? tx('搜尋物件…') : tx('搜尋或建立物件…')}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={onKey}
            aria-label={tx('搜尋')}
          />
          <button className="icon-btn" onClick={closeSearch} aria-label={tx('關閉')}>
            <Icon name="close" />
          </button>
        </div>
        <div className="palette-filters">
          <button className={`chip ${typeFilter ? '' : 'on'}`} onClick={() => setTypeFilter(null)}>
            {tx('全部')}
          </button>
          {quickTypes.map((t) => (
            <button key={t.id} className={`chip ${typeFilter === t.id ? 'on' : ''}`} onClick={() => setTypeFilter(typeFilter === t.id ? null : t.id)}>
              {t.icon} {t.name}
            </button>
          ))}
        </div>
        <div className="palette-list" ref={listRef}>
          {!q && <div className="menu-header">{tx('最近開啟')}</div>}
          {hits.map((h, i) => {
            const type = space.typeOf(h.obj);
            return (
              <button key={h.obj.id} className={`palette-item ${i === index ? 'active' : ''}`} onMouseEnter={() => setIndex(i)} onClick={() => choose(h.obj.id)}>
                <ObjIcon obj={h.obj} type={type} size={20} />
                <span className="palette-main">
                  <span className="ellipsis">{displayName(h.obj, type?.layout)}</span>
                  {h.snippet && <span className="palette-snippet ellipsis">{h.snippet}</span>}
                </span>
                <span className="palette-meta">
                  {type?.name} · {relativeTime(h.obj.updatedAt)}
                </span>
              </button>
            );
          })}
          {canCreate && (
            <button className={`palette-item create ${index === hits.length ? 'active' : ''}`} onMouseEnter={() => setIndex(hits.length)} onClick={() => void create()}>
              <span className="obj-icon">{tx('＋')}</span>
              <span className="palette-main">
                {tx('建立')}{typeFilter ? space.types.get(typeFilter)?.name : tx('頁面')}{tx('「')}{q.trim()}{tx('」')}
              </span>
            </button>
          )}
          {!canCreate && hits.length === 0 && <div className="menu-empty">{tx('還沒有物件')}</div>}
        </div>
        <div className="palette-foot hide-mobile">
          <span>{tx('↑↓ 選擇')}</span>
          <span>{tx('Enter 開啟')}</span>
          <span>{tx('Esc 關閉')}</span>
        </div>
      </div>
    </div>,
    document.body,
  );
}
