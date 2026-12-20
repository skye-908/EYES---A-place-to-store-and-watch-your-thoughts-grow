import { create } from 'zustand';

export type Theme = 'light' | 'dark' | 'system';
export type FontChoice = 'wenkai' | 'system';

interface UIState {
  spaceId: string | null;
  sidebarOpen: boolean;
  searchOpen: boolean;
  /** When the palette is opened to pick an object, the result goes here. */
  pickHandler: ((id: string) => void) | null;
  pickTitle: string;
  relationsPanel: boolean;
  theme: Theme;
  font: FontChoice;
  toast: { text: string; id: number } | null;
  setSpace: (id: string) => void;
  setSidebar: (open: boolean) => void;
  openSearch: () => void;
  pickObject: (title: string, handler: (id: string) => void) => void;
  closeSearch: () => void;
  toggleRelations: () => void;
  setTheme: (t: Theme) => void;
  setFont: (f: FontChoice) => void;
  showToast: (text: string) => void;
}

const stored = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const save = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* private mode */
  }
};

export const useUI = create<UIState>((set) => ({
  spaceId: stored('eyes.space'),
  sidebarOpen: typeof window !== 'undefined' ? window.innerWidth > 900 : true,
  searchOpen: false,
  pickHandler: null,
  pickTitle: '',
  relationsPanel: false,
  theme: (stored('eyes.theme') as Theme) || 'system',
  font: stored('eyes.font') === 'system' ? 'system' : 'wenkai',
  toast: null,
  setSpace: (id) => {
    save('eyes.space', id);
    set({ spaceId: id });
  },
  setSidebar: (open) => set({ sidebarOpen: open }),
  openSearch: () => set({ searchOpen: true, pickHandler: null, pickTitle: '' }),
  pickObject: (title, handler) => set({ searchOpen: true, pickHandler: handler, pickTitle: title }),
  closeSearch: () => set({ searchOpen: false, pickHandler: null }),
  toggleRelations: () => set((s) => ({ relationsPanel: !s.relationsPanel })),
  setTheme: (theme) => {
    save('eyes.theme', theme);
    set({ theme });
  },
  setFont: (font) => {
    save('eyes.font', font);
    set({ font });
  },
  showToast: (text) => {
    const id = Date.now();
    set({ toast: { text, id } });
    setTimeout(() => set((s) => (s.toast?.id === id ? { toast: null } : s)), 2600);
  },
}));

export const isMobile = () => window.matchMedia('(max-width: 720px)').matches;
