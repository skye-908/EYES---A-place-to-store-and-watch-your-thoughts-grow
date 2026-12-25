// The list a page was opened from (a set or collection view): the page shows
// previous / next buttons to step through it in the view's order, and the list itself.
import { create } from 'zustand';
import type { View } from '../db/schema';

interface BrowseState {
  ids: string[];
  /** The set or collection's name. */
  title: string;
  /** The page the list is on (its location hash). */
  from: string;
  /** The set or collection, its views there (an inline one can have its own) and the one in use. */
  setId: string;
  views: View[];
  viewId: string;
  set: (list: Pick<BrowseState, 'ids' | 'title' | 'setId' | 'views' | 'viewId'>) => void;
}

export const useBrowse = create<BrowseState>((set) => ({
  ids: [],
  title: '',
  from: '',
  setId: '',
  views: [],
  viewId: '',
  set: (list) => set({ ...list, from: location.hash }),
}));
