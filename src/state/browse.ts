// The list a page was opened from (a set or collection view): the page shows
// previous / next buttons to step through it in the view's order.
import { create } from 'zustand';

interface BrowseState {
  ids: string[];
  /** The set or collection's name. */
  title: string;
  /** The page the list is on (its location hash). */
  from: string;
  set: (ids: string[], title: string) => void;
}

export const useBrowse = create<BrowseState>((set) => ({
  ids: [],
  title: '',
  from: '',
  set: (ids, title) => set({ ids, title, from: location.hash }),
}));
