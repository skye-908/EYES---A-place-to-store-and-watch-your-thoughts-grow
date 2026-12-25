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
  if (next === target) return;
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

/**
 * What Android's back button does (main.tsx): one step back while there is
 * one, else the home page, and on the home page with nothing before, 'exit'.
 */
export function backButton(): 'back' | 'home' | 'exit' {
  // An open panel, menu or dialog (or selection mode) closes first.
  if (hasOpenLayer()) {
    // To just under its entry, over any left by panels closed since.
    jumpBack(topLayerIndex() - 1 - historyIndex());
    return 'back';
  }
  const cur = historyIndex();
  if (cur > 0) {
    // The previous page, over the entries of layers closed since.
    let j = cur - 1;
    while (j > 0 && kinds[j] === 'layer') j--;
    jumpBack(j - cur);
    return 'back';
  }
  if (parseHash(location.hash).name !== 'home') {
    navigate({ name: 'home' }, true);
    return 'home';
  }
  return 'exit';
}
// The end-to-end tests press it.
(window as unknown as { __eyesBack?: typeof backButton }).__eyesBack = backButton;
