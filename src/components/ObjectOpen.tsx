// Opening objects from links, cards and lists.
//  click                      open here
//  Ctrl/⌘-click, middle-click open in a new tab
//  right-click, long-press    menu: open, open in a new tab, favourite

import type { MouseEvent, TouchEvent } from 'react';
import { create } from 'zustand';
import { removeFromCollection, updateObject } from '../db/repo';
import { openObject } from '../state/router';
import { useSpace } from '../state/space';
import { openInNewTab } from '../state/tabs';
import { MenuList, Popover, type MenuItem } from './common';
import { openTaskDialog } from './Tasks';
import { holdWorks } from '../lib/platform';
import { tx } from '../i18n';

type Extra = () => (MenuItem | 'sep')[];
type At = { id: string; x: number; y: number; container?: string; extra?: Extra };
const useObjMenu = create<{ at: At | null; show: (id: string, x: number, y: number, container?: string, extra?: Extra) => void; hide: () => void }>((set) => ({
  at: null,
  show: (id, x, y, container, extra) => set({ at: { id, x, y, container, extra } }),
  hide: () => set({ at: null }),
}));

const LONG_PRESS_MS = 480;
let press: { timer: number; x: number; y: number; fired: boolean } | null = null;
let suppressClickUntil = 0;

/**
 * Props for anything that opens an object. `before` runs first (e.g. closing a drawer).
 * `container`: the collection or set it is shown in (its menu can take it out of a collection).
 */
/** `open`: what a click does in place of opening the page (a task: its dialog). */
export function openProps(id: string, before?: () => void, container?: string, extra?: Extra, open?: () => void) {
  return {
    'data-open': id,
    onClick: (e: MouseEvent) => {
      if (Date.now() < suppressClickUntil) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }
      e.stopPropagation();
      before?.();
      if (e.ctrlKey || e.metaKey) openInNewTab(id);
      else if (open) open();
      else openObject(id, e.currentTarget as Element);
    },
    onAuxClick: (e: MouseEvent) => {
      if (e.button !== 1) return;
      e.preventDefault();
      before?.();
      openInNewTab(id);
    },
    onContextMenu: (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (press?.fired) return; // the long-press already opened it
      if (extra && holdWorks()) return; // a block of a page: held, it is selected (BlockEditor)
      useObjMenu.getState().show(id, e.clientX, e.clientY, container, extra);
    },
    onTouchStart: (e: TouchEvent) => {
      const t = e.touches[0];
      if (!t || e.touches.length > 1 || extra || /Windows NT/.test(navigator.userAgent)) return;
      if (press) clearTimeout(press.timer);
      const p = { x: t.clientX, y: t.clientY, fired: false, timer: 0 };
      p.timer = window.setTimeout(() => {
        p.fired = true;
        suppressClickUntil = Date.now() + 700;
        navigator.vibrate?.(12);
        useObjMenu.getState().show(id, p.x, p.y, container, extra);
      }, LONG_PRESS_MS);
      press = p;
    },
    onTouchMove: (e: TouchEvent) => {
      const t = e.touches[0];
      if (press && t && Math.hypot(t.clientX - press.x, t.clientY - press.y) > 10) {
        clearTimeout(press.timer);
        press = null;
      }
    },
    onTouchEnd: (e: TouchEvent) => {
      if (!press) return;
      clearTimeout(press.timer);
      if (press.fired) e.preventDefault(); // no click after a long-press
      const p = press;
      setTimeout(() => press === p && (press = null), 50);
    },
  };
}

/** The menu shown by right-click or long-press; rendered once by the app shell. */
export function ObjectContextMenu() {
  const { at, hide } = useObjMenu();
  const { objects, types } = useSpace();
  const o = at ? objects.get(at.id) : undefined;
  const coll = at?.container ? objects.get(at.container) : undefined;
  if (!at || !o) return null;
  const inCollection = !!coll?.items?.includes(o.id);
  return (
    <Popover anchor={{ x: at.x, y: at.y }} onClose={hide} width={220} className="obj-menu">
      <MenuList
        onClose={hide}
        items={[
          { label: tx('開啟'), icon: 'forward', onClick: () => openObject(o.id) },
          { label: tx('在新分頁開啟'), icon: 'tabs', onClick: () => openInNewTab(o.id, at.container) },
          ...(types.get(o.typeId)?.layout === 'todo' && !o.isTemplate ? [{ label: tx('編輯任務'), icon: 'settings', onClick: () => openTaskDialog({ id: o.id }) }] : []),
          'sep',
          { label: o.isFavorite ? tx('取消最愛') : tx('加入最愛'), icon: 'star', onClick: () => void updateObject(o.id, { isFavorite: !o.isFavorite }) },
          ...(inCollection && coll ? [{ label: tx('從收藏集移除'), icon: 'close', onClick: () => void removeFromCollection(coll.id, [o.id]) }] : []),
          // A card that is a block of a page: the block's own actions too (select, move, delete).
          ...(at.extra ? (['sep', ...at.extra()] as (MenuItem | 'sep')[]) : []),
        ]}
      />
    </Popover>
  );
}
