import { useSyncExternalStore } from 'react';

export type Route =
  | { name: 'home' }
  | { name: 'object'; id: string }
  | { name: 'type'; id: string }
  | { name: 'library'; tab: 'types' | 'relations' }
  | { name: 'graph' }
  | { name: 'bin' }
  | { name: 'settings' };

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
  window.dispatchEvent(new HashChangeEvent('hashchange'));
}

export const openObject = (id: string) => navigate({ name: 'object', id });

function subscribe(cb: () => void) {
  window.addEventListener('hashchange', cb);
  window.addEventListener('popstate', cb);
  return () => {
    window.removeEventListener('hashchange', cb);
    window.removeEventListener('popstate', cb);
  };
}

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  return parseHash(hash);
}
