import { useSyncExternalStore } from 'react';
import { flushSync } from 'react-dom';
import { hasOpenLayer, jumpBack, noteEntry, onLayerEntry, topLayerIndex } from './backClose';

/** Settings a level down (PetSettings.tsx, Transfer.tsx, QuickNote.tsx). */
export type SettingsPage = 'pet' | 'pet/apps' | 'transfer' | 'quick';

export type Route =
  | { name: 'home' }
  | { name: 'object'; id: string }
  | { name: 'type'; id: string }
  | { name: 'library'; tab: 'types' | 'relations' }
  | { name: 'graph' }
  | { name: 'bin' }
  | { name: 'settings'; page?: SettingsPage }
  | { name: 'continue' }
  | { name: 'shared' }
  | { name: 'tasks' }
  | { name: 'activity' }
  | { name: 'maps' };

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
      if (parts[1] === 'transfer' || parts[1] === 'quick') return { name: 'settings', page: parts[1] };
      return parts[1] === 'pet' ? { name: 'settings', page: parts[2] === 'apps' ? 'pet/apps' : 'pet' } : { name: 'settings' };
    case 'continue':
      return { name: 'continue' };
    case 'shared':
      return { name: 'shared' };
    case 'tasks':
      return { name: 'tasks' };
    case 'activity':
      return { name: 'activity' };
    case 'maps':
      return { name: 'maps' };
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
    case 'settings':
      return r.page ? `#/settings/${r.page}` : '#/settings';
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

/** The card or row an object was opened from: it grows into the page. */
let openedFrom: HTMLElement | null = null;
/** `from`: what was pressed to open it. */
export const openObject = (id: string, from?: Element | null) => {
  openedFrom = cardOf(from);
  navigate({ name: 'object', id });
  openedFrom = null;
};
/** All of the card or row that an opening control is in. */
const cardOf = (el?: Element | null): HTMLElement | null =>
  (el?.closest('.card, .kanban-card, .list-row, .grid tr') ?? el?.closest('.tile-card, .link-card, .home-row') ?? null) as HTMLElement | null;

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
/** True while the page gone back to is first drawn. */
let backing = false;
export const comingBack = (): boolean => backing;
/** How far down the page gone back to was scrolled, while it is first drawn. */
export const comingBackTo = (): number => (backing ? (scrollMemory.get(shown) ?? 0) : 0);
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
  // There at once when it can be: a transition is drawn from where the page is now.
  const now = scroller();
  if (now) now.scrollTop = top;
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
  const left = parseHash(shown);
  const commit = () => {
    shown = next;
    backing = dir === 'back';
    flushSync(() => listeners.forEach((l) => l()));
    backing = false;
    after();
  };
  const doc = document as Document & { startViewTransition?: (cb: () => void) => { ready: Promise<void>; finished: Promise<void> } };
  const still = document.documentElement.dataset.motion === 'off' || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  const skip = instant;
  instant = false;
  if (!doc.startViewTransition || still || skip || document.visibilityState !== 'visible') {
    shown = next;
    listeners.forEach((l) => l());
    after();
    return;
  }
  // 俐落流暢: the card pressed and the page it opens are one thing to the transition
  // ("opened"), which grows from one to the other; going back, the other way.
  const root = document.documentElement;
  const grows = root.dataset.motionStyle !== 'terminal';
  unname();
  named = { el: null };
  const from = grows && dir === 'forward' && openedFrom && inView(openedFrom) ? openedFrom : null;
  const goesBack = grows && dir === 'back' && left.name === 'object' ? left.id : null;
  root.dataset.nav = from ? 'open' : dir;
  if (from) name(from);
  else if (goesBack) name(mainOf());
  const run = doc.startViewTransition(() => {
    unname();
    commit();
    if (from) name(mainOf());
    else if (goesBack) {
      const cards = document.querySelectorAll(`.page-area .page-scroll [data-open="${CSS.escape(goesBack)}"]`);
      const card = [...cards].map(cardOf).find((el) => el && inView(el));
      if (card) {
        root.dataset.nav = 'close';
        name(card);
      }
    }
  });
  const mine = named;
  run.ready.catch(() => undefined); // passed over by the next one
  void run.finished.finally(() => named === mine && unname()).catch(() => undefined);
}

/** What carries the transition's name now (one thing at a time). */
let named: { el: HTMLElement | null } = { el: null };
const name = (el: HTMLElement | null) => {
  named.el = el;
  if (el) el.style.viewTransitionName = 'opened';
};
const unname = () => {
  if (named.el) named.el.style.viewTransitionName = '';
  named.el = null;
};
const mainOf = () => document.querySelector<HTMLElement>('.page-area .main');
/** On screen, at least a good part of it. */
function inView(el: HTMLElement): boolean {
  const r = el.getBoundingClientRect();
  const page = scroller()?.getBoundingClientRect();
  return !!page && r.width > 0 && r.bottom > page.top + 12 && r.top < Math.min(page.bottom, window.innerHeight) - 12;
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
