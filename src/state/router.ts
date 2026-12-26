import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { hasOpenLayer, jumpBack, noteEntry, onLayerEntry, topLayerIndex } from './backClose';

export type Route =
  | { name: 'home' }
  | { name: 'object'; id: string }
  | { name: 'type'; id: string }
  | { name: 'library'; tab: 'types' | 'relations' }
  | { name: 'graph' }
  | { name: 'bin' }
  | { name: 'settings' }
  | { name: 'continue' }
  | { name: 'shared' }
  | { name: 'tasks' }
  | { name: 'activity' };

export function parseHash(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').map(decodeURIComponent);
  switch (parts[0]) {
    case 'obj':
      return parts[1] ? { name: 'object', id: parts[1] } : { name: 'home' };
    case 'type':
      return parts[1] ? { name: 'type', id: parts[1] } : { name: 'library', tab: 'types' };
    case 'library':
      return { name: 'library', tab: parts[1] === 'relations' ? 'relations' : 'types' };
    case 'graph':
      return { name: 'graph' };
    case 'bin':
      return { name: 'bin' };
    case 'settings':
      return { name: 'settings' };
    case 'continue':
      return { name: 'continue' };
    case 'shared':
      return { name: 'shared' };
    case 'tasks':
      return { name: 'tasks' };
    case 'activity':
      return { name: 'activity' };
    default:
      return { name: 'home' };
  }
}

export function routeHash(r: Route): string {
  switch (r.name) {
    case 'object':
      return `#/obj/${encodeURIComponent(r.id)}`;
    case 'type':
      return `#/type/${encodeURIComponent(r.id)}`;
    case 'library':
      return `#/library/${r.tab}`;
    case 'home':
      return '#/';
    default:
      return `#/${r.name}`;
  }
}

/**
 * How deep in the app's own history the current entry is (0 = where the app
 * started). Android's back button goes back while it is above 0 (see main.tsx).
 */
export const historyIndex = (): number => Number((history.state as { eyesIdx?: number } | null)?.eyesIdx) || 0;

// The first entry is the app's too (one without a state was made by going to an address).
if (!history.state) history.replaceState({ eyesIdx: 0 }, '', location.href);

/**
 * What each entry of the app's history is, by its depth: a page, or a panel /
 * menu / dialog layer (state/backClose). Android's back jumps straight to the
 * previous page over the layers' entries, in one step.
 */
const kinds: ('page' | 'layer')[] = [];
/** The hash of each entry that is a page. */
const pages: string[] = [location.hash];
export function notePush(idx: number, kind: 'page' | 'layer'): void {
  kinds.length = Math.min(kinds.length, idx);
  kinds[idx] = kind;
  pages.length = Math.min(pages.length, idx);
  if (kind === 'page') pages[idx] = location.hash;
}

/** Navigation uses the browser history, so the Android back button works. */
export function navigate(r: Route, replace = false, dir: 'forward' | 'back' = 'forward'): void {
  const h = routeHash(r);
  if (location.hash === h) return;
  // Opened from a panel, menu or dialog (the sidebar drawer, a search result…), or
  // from the entry one left behind when it closed: the page takes that entry.
  if (replace || onLayerEntry()) {
    history.replaceState({ eyesIdx: historyIndex() }, '', h);
    notePush(historyIndex(), 'page');
  } else {
    history.pushState({ eyesIdx: historyIndex() + 1 }, '', h);
    notePush(historyIndex(), 'page');
  }
  noteEntry();
  direction = dir;
  replacing = replace;
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

/** Back to a page opened from before, where it was scrolled to: over the pages since, when it is among those behind. */
export function returnTo(hash: string): void {
  const cur = historyIndex();
  for (let j = cur - 1; j >= 0; j--) if (pages[j] === hash) return jumpBack(j - cur);
  navigate(parseHash(hash), false, 'back');
}

export const openObject = (id: string) => navigate({ name: 'object', id });

// The route the app shows. It changes inside a view transition (when the
// browser has them and animations are on), so pages slide in instead of
// snapping; the back button slides the other way.
let shown = location.hash;
/** The hash a transition is already moving to (popstate and hashchange both fire for one change). */
let target = shown;
let direction: 'forward' | 'back' = 'back';
let replacing = false;
/** How the shown page was come to (for its tab, see state/tabs). */
let move: Move = { back: true, replace: false };
export interface Move {
  back: boolean;
  /** In place of the page before, not after it. */
  replace: boolean;
}
export const lastMove = (): Move => move;
/** The next change brings its own animation (a swipe): no view transition. */
let instant = false;
const listeners = new Set<() => void>();

// Where each page was scrolled to, so going back returns to the same place
// (a long inline collection, a long page…). Kept for the session.
const scrollMemory = new Map<string, number>();
const scroller = () => document.querySelector<HTMLElement>('.page-area .page-scroll, .main .page-scroll');
let restoring = 0;

function rememberScroll(hash: string) {
  const el = scroller();
  if (el) scrollMemory.set(hash, el.scrollTop);
}

/** Scroll the new page back to where it was; its content may still be loading, so keep trying for a moment. */
function restoreScroll(hash: string) {
  const top = scrollMemory.get(hash);
  const run = ++restoring;
  if (!top) return;
  const until = performance.now() + 2000;
  let stop = false;
  const cancel = () => (stop = true);
  window.addEventListener('wheel', cancel, { once: true, passive: true });
  window.addEventListener('touchstart', cancel, { once: true, passive: true });
  window.addEventListener('keydown', cancel, { once: true });
  const step = () => {
    if (stop || run !== restoring) return;
    const el = scroller();
    if (el) {
      el.scrollTop = top;
      if (Math.abs(el.scrollTop - top) < 2 && el.scrollHeight - el.clientHeight >= top) {
        // Reached; hold it a little longer while late content (images, sets) settles.
        if (performance.now() > until - 1500) return;
      }
    }
    if (performance.now() < until) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

function onLocation() {
  const next = location.hash;
  const dir = direction;
  direction = 'back'; // a popstate is the back (or forward) button
  const replace = replacing;
  replacing = false;
  if (next === target) return;
  move = { back: dir === 'back', replace };
  target = next;
  // A field being edited saves when it loses the focus; going away does not take it by itself.
  const el = document.activeElement;
  if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) el.blur();
  rememberScroll(shown);
  const after = () => (dir === 'back' ? restoreScroll(next) : ++restoring);
  const commit = () => {
    shown = next;
    flushSync(() => listeners.forEach((l) => l()));
    after();
  };
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  const still = document.documentElement.dataset.motion === 'off' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const skip = instant;
  instant = false;
  if (!doc.startViewTransition || still || skip || document.visibilityState !== 'visible') {
    shown = next;
    listeners.forEach((l) => l());
    after();
    return;
  }
  document.documentElement.dataset.nav = dir;
  doc.startViewTransition(commit);
}
window.addEventListener('hashchange', onLocation);
window.addEventListener('popstate', onLocation);

function subscribe(cb: () => void) {
  listeners.add(cb);
  return () => {
    listeners.delete(cb);
  };
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => shown);
  return parseHash(hash);
}

/** Go to a route without the page transition (the caller animates it). */
export function navigateInstant(r: Route, replace = false): void {
  instant = true;
  navigate(r, replace);
}

/** The open tab's own way back (state/tabs registers it): the browser's history is all the tabs' together. */
interface TabWay {
  /** The page before this one in the tab. */
  before: () => string | null;
  /** The page a level above this one, where the tab began at it. */
  above: () => string | null;
}
let way: TabWay = { before: () => null, above: () => null };
export const setTabWay = (w: TabWay) => void (way = w);

/**
 * One page back in the open tab, never to one seen in another tab. Where the tab began at
 * this page: to the one above it (its collection first, see lib/parent), else home. On the
 * home page with nothing before, 'exit'.
 */
export function pageBack(): 'back' | 'home' | 'exit' {
  const to = way.before();
  if (to) {
    // Back in the history when it is just behind, over the entries of layers closed since.
    const cur = historyIndex();
    let j = cur;
    while (j >= 0 && (kinds[j] === 'layer' || pages[j] === location.hash)) j--;
    if (j >= 0 && (pages[j] || '#/') === to) jumpBack(j - cur);
    else navigate(parseHash(to), true, 'back');
    return 'back';
  }
  if (parseHash(location.hash).name === 'home') return 'exit';
  const up = way.above();
  navigate(up ? parseHash(up) : { name: 'home' }, true, 'back');
  return up ? 'back' : 'home';
}

/** What Android's back button does (main.tsx), and the arrows: an open panel, menu or dialog (or selection mode) closes first. */
export function backButton(): 'back' | 'home' | 'exit' {
  if (!hasOpenLayer()) return pageBack();
  // To just under its entry, over any left by panels closed since.
  jumpBack(topLayerIndex() - 1 - historyIndex());
  return 'back';
}
// The end-to-end tests press it.
(window as unknown as { __eyesBack?: typeof backButton }).__eyesBack = backButton;
