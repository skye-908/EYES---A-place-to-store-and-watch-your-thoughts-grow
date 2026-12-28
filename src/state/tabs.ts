// Open pages as tabs. Each tab remembers its page (a hash route) and where it
// was scrolled to; the active tab follows the address bar. Saved on this device.

import type { Opener } from '../lib/parent';
import { lastMove, notePush, setTabWay, type Move } from './router';
import { useBrowse } from './browse';
import { noteEntry } from './backClose';
import { create } from 'zustand';
import { newId } from '../lib/id';

export interface Tab {
  id: string;
  hash: string;
  scroll: number;
  /** The pages gone through to this one (hashes), for the path in the top bar. */
  path?: string[];
  /** The pages before this one in the tab, for going back: each visit, the latest last. */
  back?: string[];
  /** Where it was opened from. */
  from?: Opener;
  /** The pages gone up from to this one (not to go round in circles). */
  below?: string[];
}
const DEEPEST = 60;

/** A tab after its page changed. */
export function stepTab(t: Tab, hash: string, move: Move): Tab {
  const next = { ...t, hash, scroll: 0, path: stepPath(pathOf(t), hash) };
  const back = t.back ?? [];
  const at = move.back ? back.lastIndexOf(hash) : -1;
  if (at >= 0) return { ...next, back: back.slice(0, at) };
  // Up from where the tab began.
  if (move.replace && move.back) return { ...next, path: [hash], back, below: [...(t.below ?? []), t.hash] };
  if (move.replace) return { ...next, back };
  return { ...next, back: [...back, t.hash].slice(-DEEPEST), below: [] };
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
  /** `set`: the set or collection it is opened from. */
  openInNewTab: (hash: string, set?: string) => void;
  switchTo: (id: string) => void;
  close: (id: string) => void;
  closeOthers: (id: string) => void;
  /** Put a tab at another place among them (`to`: how many come before it). */
  move: (id: string, to: number) => void;
}

/**
 * The saved tabs as the app starts at `current` (always 首頁, but for a window loaded again
 * in a browser). The page that was open keeps its tab, with what was before it: 首頁 gets
 * a tab of its own, or the one it has.
 */
export function openedAt(saved: Tab[], activeId: string, current: string): { tabs: Tab[]; activeId: string } {
  const was = saved.find((t) => t.id === activeId) ?? saved[0];
  if (was.hash === current && current !== '#/') return { tabs: saved, activeId: was.id };
  const there = was.hash === current ? was : saved.find((t) => t.hash === current);
  const now: Tab = { id: there?.id ?? newId('tab'), hash: current, scroll: 0 };
  if (there) return { tabs: saved.map((t) => (t === there ? now : t)), activeId: now.id };
  // The same page left open time after time is one tab, not one for each start.
  const tabs = saved.filter((t) => t === was || t.hash !== was.hash);
  tabs.splice(tabs.indexOf(was) + 1, 0, now);
  return { tabs, activeId: now.id };
}

/** The tabs with one put at another place (`to`: how many come before it). */
export function movedTab(tabs: Tab[], id: string, to: number): Tab[] {
  const tab = tabs.find((t) => t.id === id);
  if (!tab) return tabs;
  const rest = tabs.filter((t) => t !== tab);
  rest.splice(Math.max(0, Math.min(rest.length, to)), 0, tab);
  return rest;
}

const KEY = 'eyes.tabs';
export const norm = (h: string) => (h && h !== '#' ? h : '#/');

function load(): { tabs: Tab[]; activeId: string } {
  const current = typeof location === 'undefined' ? '#/' : norm(location.hash);
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null') as { tabs: Tab[]; activeId: string } | null;
    if (raw && Array.isArray(raw.tabs) && raw.tabs.length) {
      const tabs = raw.tabs.filter((t) => t && typeof t.id === 'string' && typeof t.hash === 'string');
      if (tabs.length) return openedAt(tabs, raw.activeId, current);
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
    const idx = Number((history.state as { eyesIdx?: number } | null)?.eyesIdx) || 0;
    history.replaceState({ eyesIdx: idx }, '', hash);
    notePush(idx, 'page');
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
        // (An entry the app did not make: opened at an address, as at the start.)
        tabs.map((t) => (t.id !== activeId ? t : { ...stepTab(t, h, lastMove()), ...(history.state ? {} : { back: [], below: [] }) })),
        activeId,
      );
    },
    openInNewTab: (hash, set) => {
      const tabs = withScroll();
      const { activeId } = get();
      const here = norm(location.hash);
      const { from, ids, setId } = useBrowse.getState();
      const id = objectId(hash);
      const tab: Tab = { id: newId('tab'), hash: norm(hash), scroll: 0, from: { page: objectId(here), set: set ?? (id && norm(from) === here && ids.includes(id) ? setId : undefined) } };
      const at = tabs.findIndex((t) => t.id === activeId);
      tabs.splice(at + 1, 0, tab);
      update(tabs, tab.id);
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
    move: (id, to) => {
      const { tabs, activeId } = get();
      update(movedTab(tabs, id, to), activeId);
    },
  };
});

const objectId = (hash: string): string | undefined => {
  const m = hash.match(/^#\/obj\/([^/]+)/);
  return m ? decodeURIComponent(m[1]) : undefined;
};

/** The page above another, by what the space holds (the app shell gives it). */
let above: (id: string, from: Opener, avoid: Set<string>) => string | null = () => null;
export const setAbove = (f: typeof above) => void (above = f);
setTabWay({
  before: () => {
    const { tabs, activeId } = useTabs.getState();
    return tabs.find((t) => t.id === activeId)?.back?.at(-1) ?? null;
  },
  above: () => {
    // Settings a level down.
    const set = location.hash.match(/^(#\/settings.*)\/[^/]+$/);
    if (set) return set[1];
    const { tabs, activeId } = useTabs.getState();
    const t = tabs.find((x) => x.id === activeId);
    const id = objectId(location.hash);
    if (!t || !id) return null;
    const below = (t.below ?? []).map(objectId).filter((x): x is string => !!x);
    // (Where it was opened from says nothing about the pages further up.)
    const up = above(id, below.length ? {} : (t.from ?? {}), new Set(below));
    return up && objectHash(up);
  },
});

export const objectHash = (id: string) => `#/obj/${encodeURIComponent(id)}`;
export const openInNewTab = (id: string, set?: string) => useTabs.getState().openInNewTab(objectHash(id), set);
