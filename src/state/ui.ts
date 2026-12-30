import { create } from 'zustand';

import { ownApps, type OwnApp } from '../lib/petCues';
import type { Theme } from '../lib/themes';

export type { Theme };
export type FontChoice = 'wenkai' | 'system';
/** 表情符號: the pixel pack (where it has the emoji), or the system's. */
export type EmojiStyle = 'pixel' | 'standard';
/** 標題底色: a band behind 標題 1's text (a marker stroke, or the whole line), or none. */
export type HeadingMark = 'marker' | 'band' | 'off';

export const motionStyleOf = (kept: string | null): MotionStyle => (kept === 'terminal' || kept === 'hud' ? kept : 'smooth');
export type MotionStyle = 'smooth' | 'terminal' | 'hud';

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
  /** Suggest lines that other pages from the same template have (smart fill). */
  smartFill: boolean;
  /** Interface animations (also off when the system asks for reduced motion). */
  motion: boolean;
  /** How they look: 俐落流暢, 終端機 or 未來科技 (styles/motion.css). */
  motionStyle: MotionStyle;
  setMotionStyle: (s: MotionStyle) => void;
  /** 桌寵 (Pet.tsx). */
  pet: boolean;
  /** It stands on the desktop, in a window of its own (Windows; DeskPet.tsx). */
  petDesk: boolean;
  /** …and drifts over the screen when nothing is touched for some minutes. */
  petDrift: boolean;
  /** It says things by itself (lib/petCues). */
  petTalk: boolean;
  /** …also by which app is in front (the phone asks for a permission). */
  petAware: boolean;
  /** Apps put in a place by the person. */
  petApps: OwnApp[];
  /** 標題背景板: a heading and its blocks share a panel. */
  headingPanels: boolean;
  headingMark: HeadingMark;
  setHeadingMark: (m: HeadingMark) => void;
  emojiStyle: EmojiStyle;
  setEmojiStyle: (s: EmojiStyle) => void;
  toast: { text: string; id: number } | null;
  setSpace: (id: string) => void;
  setSidebar: (open: boolean) => void;
  openSearch: () => void;
  pickObject: (title: string, handler: (id: string) => void) => void;
  closeSearch: () => void;
  toggleRelations: () => void;
  setTheme: (t: Theme) => void;
  setFont: (f: FontChoice) => void;
  setSmartFill: (on: boolean) => void;
  setMotion: (on: boolean) => void;
  setPet: (on: boolean) => void;
  setPetDesk: (on: boolean) => void;
  setPetDrift: (on: boolean) => void;
  setPetTalk: (on: boolean) => void;
  setPetAware: (on: boolean) => void;
  setPetApps: (apps: OwnApp[]) => void;
  setHeadingPanels: (on: boolean) => void;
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

/** A touch screen this wide has room for the sidebar beside the page; a phone on its side has not. */
export const TABLET = 1000;

export const useUI = create<UIState>((set) => ({
  spaceId: stored('eyes.space'),
  sidebarOpen: typeof window === 'undefined' || window.innerWidth > (window.matchMedia?.('(pointer: coarse)').matches ? TABLET : 900),
  searchOpen: false,
  pickHandler: null,
  pickTitle: '',
  relationsPanel: false,
  theme: (stored('eyes.theme') as Theme) || 'system',
  font: stored('eyes.font') === 'system' ? 'system' : 'wenkai',
  smartFill: stored('eyes.smartFill') !== 'off',
  motion: stored('eyes.motion') !== 'off',
  motionStyle: motionStyleOf(stored('eyes.motionStyle')),
  setMotionStyle: (s) => {
    save('eyes.motionStyle', s);
    document.documentElement.dataset.motionStyle = s;
    set({ motionStyle: s });
  },
  // (Browsers driven by tests have it only when a test asks: it would stand over what they tap.)
  pet: stored('eyes.pet') ? stored('eyes.pet') === 'on' : !(typeof navigator !== 'undefined' && navigator.webdriver),
  petDesk: stored('eyes.petDesk') === 'on',
  petDrift: stored('eyes.petDrift') !== 'off',
  petTalk: stored('eyes.petTalk') !== 'off',
  petAware: stored('eyes.petAware') === 'on',
  petApps: ownApps(stored('eyes.petApps')),
  headingPanels: stored('eyes.headingPanels') !== 'off',
  headingMark: (['marker', 'band', 'off'] as const).find((m) => m === stored('eyes.headingMark')) ?? 'marker',
  emojiStyle: stored('eyes.emojiStyle') === 'standard' ? 'standard' : 'pixel',
  setEmojiStyle: (st) => {
    save('eyes.emojiStyle', st);
    set({ emojiStyle: st });
  },
  setHeadingMark: (m) => {
    save('eyes.headingMark', m);
    document.documentElement.dataset.headingMark = m;
    set({ headingMark: m });
  },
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
  setHeadingPanels: (on) => {
    save('eyes.headingPanels', on ? 'on' : 'off');
    document.documentElement.dataset.headingPanels = on ? 'on' : 'off';
    set({ headingPanels: on });
  },
  setMotion: (on) => {
    save('eyes.motion', on ? 'on' : 'off');
    document.documentElement.dataset.motion = on ? 'auto' : 'off';
    set({ motion: on });
  },
  setPet: (on) => {
    save('eyes.pet', on ? 'on' : 'off');
    set({ pet: on });
  },
  setPetDesk: (on) => {
    save('eyes.petDesk', on ? 'on' : 'off');
    set({ petDesk: on });
  },
  setPetDrift: (on) => {
    save('eyes.petDrift', on ? 'on' : 'off');
    set({ petDrift: on });
  },
  setPetTalk: (on) => {
    save('eyes.petTalk', on ? 'on' : 'off');
    set({ petTalk: on });
  },
  setPetAware: (on) => {
    save('eyes.petAware', on ? 'on' : 'off');
    set({ petAware: on });
  },
  setPetApps: (petApps) => {
    save('eyes.petApps', JSON.stringify(petApps));
    set({ petApps });
  },
  setSmartFill: (on) => {
    save('eyes.smartFill', on ? 'on' : 'off');
    set({ smartFill: on });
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

/** The sidebar lies over the page (app.css), so going somewhere shuts it. */
export const sidebarCovers = () => window.matchMedia('(max-width: 900px)').matches;
export const isMobile = () => window.matchMedia('(max-width: 720px)').matches;

/** What another window of EYES may have changed since this one read it. */
export const rereadUI = (): void =>
  useUI.setState({
    spaceId: stored('eyes.space'),
    theme: (stored('eyes.theme') as Theme) || 'system',
    font: stored('eyes.font') === 'system' ? 'system' : 'wenkai',
    emojiStyle: stored('eyes.emojiStyle') === 'standard' ? 'standard' : 'pixel',
  });
