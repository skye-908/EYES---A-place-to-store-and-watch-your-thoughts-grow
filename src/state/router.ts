import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';

export type Route =
  | { name: 'home' }
  | { name: 'object'; id: string }
  | { name: 'type'; id: string }
  | { name: 'library'; tab: 'types' | 'relations' }
  | { name: 'graph' }
  | { name: 'bin' }
  | { name: 'settings' }
  | { name: 'continue' };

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

/** Navigation uses the browser history, so the Android back button works. */
export function navigate(r: Route, replace = false): void {
  const h = routeHash(r);
  if (location.hash === h) return;
  if (replace) history.replaceState(null, '', h);
  else history.pushState(null, '', h);
  direction = 'forward';
  window.dispatchEvent(new HashChangeEvent('hashchange'));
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

function onLocation() {
  const next = location.hash;
  const dir = direction;
  direction = 'back'; // a popstate is the back (or forward) button
  if (next === target) return;
  target = next;
  const commit = () => {
    shown = next;
    flushSync(() => listeners.forEach((l) => l()));
  };
  const doc = document as Document & { startViewTransition?: (cb: () => void) => unknown };
  const still = document.documentElement.dataset.motion === 'off' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const skip = instant;
  instant = false;
  if (!doc.startViewTransition || still || skip || document.visibilityState !== 'visible') {
    shown = next;
    listeners.forEach((l) => l());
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
