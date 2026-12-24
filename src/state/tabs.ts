// Open pages as tabs. Each tab remembers its page (a hash route) and where it
// was scrolled to; the active tab follows the address bar. Saved on this device.

import { notePush } from './router';
import { noteEntry } from './backClose';
import { create } from 'zustand';
import { newId } from '../lib/id';

export interface Tab {
  id: string;
  hash: string;
  scroll: number;
  /** The pages gone through to this one (hashes), for the path in the top bar. */
  path?: string[];
}

const LONGEST = 20;
/** The path after going to `hash`: back to a page already on it cuts it there; 首頁 begins anew. */
export function stepPath(path: string[], hash: string): string[] {
  if (hash === '#/') return [hash];
  const at = path.indexOf(hash);
  return at >= 0 ? path.slice(0, at + 1) : [...path, hash].slice(-LONGEST);
}
/** A tab's path with its page last (tabs saved before there was one have only the page). */
export const pathOf = (t: Tab): string[] => stepPath(Array.isArray(t.path) ? t.path : [], t.hash);

interface TabsState {
  tabs: Tab[];
  activeId: string;
  panelOpen: boolean;
  setPanel: (open: boolean) => void;
  /** Keep the active tab on the page the address bar shows. */
  follow: (hash: string) => void;
  openInNewTab: (hash: string) => void;
  switchTo: (id: string) => void;
  close: (id: string) => void;
  closeOthers: (id: string) => void;
}

const KEY = 'eyes.tabs';
export const norm = (h: string) => (h && h !== '#' ? h : '#/');

function load(): { tabs: Tab[]; activeId: string } {
  const current = typeof location === 'undefined' ? '#/' : norm(location.hash);
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null') as { tabs: Tab[]; activeId: string } | null;
    if (raw && Array.isArray(raw.tabs) && raw.tabs.length) {
      const tabs = raw.tabs.filter((t) => t && typeof t.id === 'string' && typeof t.hash === 'string');
      const active = tabs.find((t) => t.id === raw.activeId) ?? tabs[0];
      if (active) {
        // The address the app was opened at wins over the saved one.
        active.path = stepPath(pathOf(active), current);
        active.hash = current;
        return { tabs, activeId: active.id };
      }
    }
  } catch {
    /* ignore broken data */
  }
  const first = { id: newId('tab'), hash: current, scroll: 0 };
  return { tabs: [first], activeId: first.id };
}

function persist(s: { tabs: Tab[]; activeId: string }) {
  try {
    localStorage.setItem(KEY, JSON.stringify({ tabs: s.tabs, activeId: s.activeId }));
  } catch {
    /* private mode */
  }
}

const scroller = () => document.querySelector<HTMLElement>('.page-scroll');

function go(hash: string, scroll: number) {
  if (norm(location.hash) !== hash) {
    // Keep the place in the history (for Android's back), not a panel's mark.
    history.replaceState({ eyesIdx: Number((history.state as { eyesIdx?: number } | null)?.eyesIdx) || 0 }, '', hash);
    noteEntry();
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }
  // Restore the tab's scroll once its page has rendered.
  let tries = 0;
  const restore = () => {
    const el = scroller();
    if (el && (el.scrollHeight - el.clientHeight >= scroll || tries > 20)) el.scrollTop = scroll;
    else if (tries++ <= 20) requestAnimationFrame(restore);
  };
  requestAnimationFrame(restore);
}

export const useTabs = create<TabsState>((set, get) => {
  const update = (tabs: Tab[], activeId: string, extra: Partial<TabsState> = {}) => {
    set({ tabs, activeId, ...extra });
    persist({ tabs, activeId });
  };
  /** The tabs with the active one's scroll position saved. */
  const withScroll = () => {
    const { tabs, activeId } = get();
    const top = scroller()?.scrollTop ?? 0;
    return tabs.map((t) => (t.id === activeId ? { ...t, scroll: top } : t));
  };

  return {
    ...load(),
    panelOpen: false,
    setPanel: (open) => set({ panelOpen: open }),
    follow: (hash) => {
      const { tabs, activeId } = get();
      const h = norm(hash);
      const active = tabs.find((t) => t.id === activeId);
      if (!active || active.hash === h) return;
      update(
        tabs.map((t) => (t.id === activeId ? { ...t, hash: h, scroll: 0, path: stepPath(pathOf(t), h) } : t)),
        activeId,
      );
    },
    openInNewTab: (hash) => {
      const tabs = withScroll();
      const { activeId } = get();
      const tab = { id: newId('tab'), hash: norm(hash), scroll: 0 };
      const at = tabs.findIndex((t) => t.id === activeId);
      tabs.splice(at + 1, 0, tab);
      update(tabs, tab.id);
      // A new tab is its own history entry, so back returns to the tab you came from.
      if (norm(location.hash) !== tab.hash) {
        const idx = (Number((history.state as { eyesIdx?: number } | null)?.eyesIdx) || 0) + 1;
        history.pushState({ eyesIdx: idx }, '', tab.hash);
        notePush(idx, 'page');
        noteEntry();
        window.dispatchEvent(new HashChangeEvent('hashchange'));
      }
    },
    switchTo: (id) => {
      const { activeId } = get();
      if (id === activeId) return;
      const tabs = withScroll();
      const tab = tabs.find((t) => t.id === id);
      if (!tab) return;
      update(tabs, id);
      go(tab.hash, tab.scroll);
    },
    close: (id) => {
      const { activeId } = get();
      let tabs = withScroll();
      const i = tabs.findIndex((t) => t.id === id);
      if (i < 0) return;
      tabs = tabs.filter((t) => t.id !== id);
      if (!tabs.length) tabs = [{ id: newId('tab'), hash: '#/', scroll: 0 }];
      if (id !== activeId) return update(tabs, activeId);
      const next = tabs[Math.min(i, tabs.length - 1)];
      update(tabs, next.id);
      go(next.hash, next.scroll);
    },
    closeOthers: (id) => {
      const tabs = withScroll().filter((t) => t.id === id);
      if (!tabs.length) return;
      const wasActive = get().activeId === id;
      update(tabs, id);
      if (!wasActive) go(tabs[0].hash, tabs[0].scroll);
    },
  };
});

export const objectHash = (id: string) => `#/obj/${encodeURIComponent(id)}`;
export const openInNewTab = (id: string) => useTabs.getState().openInNewTab(objectHash(id));
