// The previous / next bar's list: every page of the set or collection this one was opened
// from, from the left, to go straight to another. Its views are chosen at the top; their
// filters, order and 顯示上限 hold here too.
import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { applyView, sourceObjects } from '../lib/query';
import { useBackClose } from '../state/backClose';
import { useBrowse } from '../state/browse';
import { openObject, returnTo } from '../state/router';
import { useSpace } from '../state/space';
import { Icon, MenuList, ObjIcon, Popover, usePopover } from './common';
import { displayName } from './sets/SetView';
import { tx } from '../i18n';

export function BrowsePanel({ id, onClose }: { id: string; onClose: () => void }) {
  const ctx = useSpace();
  const browse = useBrowse();
  const { ids, title, from, setId, views } = browse;
  const [viewId, setViewId] = useState(browse.viewId);
  const [all, setAll] = useState(false);
  const pick = usePopover();
  const list = useRef<HTMLDivElement>(null);
  useBackClose(true, onClose);

  const set = ctx.objects.get(setId);
  const view = views.find((v) => v.id === viewId) ?? views[0];
  const rows = useMemo(() => {
    if (set && view) return applyView(sourceObjects(set, ctx.all), view, ctx, !!set.items);
    return ids.flatMap((x) => ctx.objects.get(x) ?? []);
  }, [set, view, ctx, ids]);
  // The view's own limit; the page now open is always among those shown.
  const cap = view?.limit ?? 0;
  const folded = cap > 0 && !all && rows.length > cap && rows.findIndex((o) => o.id === id) < cap;
  const shown = folded ? rows.slice(0, cap) : rows;

  useEffect(() => {
    list.current?.querySelector('[aria-current]')?.scrollIntoView({ block: 'center' });
  }, [viewId]);

  const go = (to: string) => {
    onClose();
    if (to === id) return;
    // Previous / next go on in the view it was chosen from.
    useBrowse.setState({ ids: rows.map((o) => o.id), viewId: view?.id ?? '' });
    openObject(to); // its own entry: back returns to this page
  };
  const name = title || tx('未命名');
  return createPortal(
    <>
      <div className="scrim browse-scrim" onClick={onClose} />
      <aside className="browse-panel" role="dialog" aria-label={tx('「{0}」的條目', name)}>
        <div className="browse-panel-head">
          <button className="browse-panel-title" aria-label={tx('回到「{0}」', name)} title={tx('回到「{0}」', name)} onClick={() => returnTo(from)}>
            {set && <ObjIcon obj={set} type={ctx.typeOf(set)} size={20} />}
            <span className="ellipsis">{name}</span>
          </button>
          <button className="icon-btn" aria-label={tx('關閉')} onClick={onClose}>
            <Icon name="close" />
          </button>
        </div>
        {views.length > 1 && view && (
          <button className="browse-panel-view" aria-haspopup="menu" aria-label={tx('檢視：{0}', view.name)} onClick={pick.open}>
            <span className="grow ellipsis">{view.name}</span>
            <span className="muted">{rows.length}</span>
            <Icon name="down" size={14} />
          </button>
        )}
        <div className="browse-panel-list" ref={list}>
          {shown.map((o) => {
            const type = ctx.typeOf(o);
            return (
              <button key={o.id} className="browse-panel-item" aria-current={o.id === id ? 'page' : undefined} onClick={() => go(o.id)}>
                <ObjIcon obj={o} type={type} size={18} />
                <span className="ellipsis">{displayName(o, type?.layout)}</span>
              </button>
            );
          })}
          {rows.length === 0 && <div className="menu-empty">{tx('這個檢視沒有物件。')}</div>}
          {folded && (
            <button className="btn ghost full" onClick={() => setAll(true)}>
              {tx('顯示全部（還有 {0} 個）', rows.length - cap)}
            </button>
          )}
        </div>
      </aside>
      {pick.anchor && (
        <Popover anchor={pick.anchor} onClose={pick.close} width={240}>
          <MenuList
            onClose={pick.close}
            items={views.map((v) => ({
              label: v.name,
              checked: v.id === view?.id,
              onClick: () => {
                setAll(false);
                setViewId(v.id);
              },
            }))}
          />
        </Popover>
      )}
    </>,
    document.body,
  );
}
