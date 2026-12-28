// What was typed just before the app went away. Writing to the database takes a moment,
// and a window being closed or loaded again does not wait for it: the last words were lost.
// So whatever is still on its way as the window goes is also noted in localStorage (that is
// written at once), and put into its page when the app starts again.

import { stable } from '../lib/merge';
import type { EyesObject, Id } from './schema';

const KEY = 'eyes.unwritten';
const TEXT = ['name', 'description', 'blocks'] as const;
type Text = Partial<Pick<EyesObject, (typeof TEXT)[number]>>;
export interface Unwritten {
  id: Id;
  at: number;
  text: Text;
}

const onTheWay = new Set<Unwritten>();
let leaving = false;
let noted = false;

function note() {
  try {
    if (onTheWay.size) localStorage.setItem(KEY, JSON.stringify([...onTheWay]));
    else if (noted) localStorage.removeItem(KEY);
    noted = onTheWay.size > 0;
  } catch {
    /* private mode, or more than fits */
  }
}

/** The words of a change of an object being written; call what it returns when that is done. */
export function onItsWay(id: Id, change: Partial<EyesObject>): () => void {
  const text = Object.fromEntries(TEXT.filter((k) => change[k] !== undefined).map((k) => [k, change[k]])) as Text;
  if (!Object.keys(text).length) return () => undefined;
  const item: Unwritten = { id, at: Date.now(), text };
  onTheWay.add(item);
  if (leaving) note();
  return () => {
    onTheWay.delete(item);
    if (leaving || noted) note();
  };
}

if (typeof window !== 'undefined') {
  // (Fields write what they hold on the same event, after this: each is noted as it comes.)
  window.addEventListener('pagehide', (e) => {
    if (!e.isTrusted) return; // the 桌寵 asking for a save; the window stays
    leaving = true;
    note();
  });
  window.addEventListener('pageshow', () => (leaving = false));
}

/** What was noted and is not in the object: nothing written later is undone. */
export function missing(cur: EyesObject, notes: Unwritten[]): Text | null {
  if (cur.deletedAt) return null;
  const text: Text = {};
  for (const n of notes)
    for (const k of TEXT) {
      if (n.text[k] === undefined || (cur.clock?.[k] ?? 0) > n.at) continue;
      if (stable(n.text[k]) === stable(cur[k])) delete text[k];
      else Object.assign(text, { [k]: n.text[k] });
    }
  return Object.keys(text).length ? text : null;
}

/** What was noted as the app went away, by object; it is noted no longer. */
export function takeUnwritten(): Map<Id, Unwritten[]> {
  const byId = new Map<Id, Unwritten[]>();
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]') as Unwritten[];
    localStorage.removeItem(KEY);
    for (const u of list) if (typeof u?.id === 'string' && typeof u.at === 'number' && u.text) byId.set(u.id, [...(byId.get(u.id) ?? []), u]);
  } catch {
    /* ignore broken data */
  }
  return byId;
}
