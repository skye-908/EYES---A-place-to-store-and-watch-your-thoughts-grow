// The 桌寵 over the phone's other apps: what the app and its native side say to each other
// (scripts/EyesPet.kt, scripts/android-pet.mjs). The bridge takes nothing, as any frame could
// call it: sync() makes the app fetch what is wanted from here.
import { create } from 'zustand';
import type { OwnApp } from './petCues';
import type { Says } from './petSays';
import type { WidgetArt } from './widgetArt';

export interface PhonePetStatus {
  /** The phone lets EYES show something over other apps. */
  allowed: boolean;
  /** …and see which app is in front (使用情況存取權). */
  usage?: boolean;
  /** The look of the picture it has, and which letters. */
  id: string;
  letters: string;
  /** A page it found, to show here (DeskGo as JSON), or ''. */
  want: string;
}
export interface PhonePetWant {
  on: boolean;
  /** Take the person to the phone's setting for it. */
  ask?: boolean;
  /** …for seeing which app is in front. */
  askUsage?: boolean;
  id: string;
  /** The frames (base64), when it has others. */
  sheet?: string;
  motion: boolean;
  /** 閒置時浮游. */
  drift: boolean;
  /** It says things by itself; also by which app is in front; the apps put in a place. */
  talk: boolean;
  aware: boolean;
  mine: OwnApp[];
  words: { title: string; text: string; ask: string; away: string; talk: string };
  /** What it can say by itself, with the app closed. */
  says?: Says & { colors: Record<'panel' | 'line' | 'text' | 'accent' | 'on', string> };
  /** The app's letters for that, when it has others. */
  letters?: WidgetArt;
  /** …and to say now, once. */
  say?: string;
}
const w = window as unknown as {
  EyesPet?: { sync: () => void; leave: () => void };
  __eyesPet?: (status: string) => PhonePetWant | null;
};
export const hasPhonePet = (): boolean => typeof w.EyesPet?.sync === 'function';
/** Waiting to be said by the pet over the phone's apps. */
export const usePhoneSay = create<{ text: string }>(() => ({ text: '' }));
export const sayOnPhone = (text: string): void => usePhoneSay.setState({ text });
export const syncPhonePet = (): void => w.EyesPet?.sync();
/** Out of sight, not closed. */
export const leaveToPhone = (): void => w.EyesPet?.leave();
/** Answers the native side until the returned function is called. */
export function answerPhonePet(f: (s: PhonePetStatus) => PhonePetWant | null): () => void {
  w.__eyesPet = (s) => f(JSON.parse(s) as PhonePetStatus);
  const onShow = () => document.visibilityState === 'visible' && syncPhonePet();
  document.addEventListener('visibilitychange', onShow);
  return () => {
    document.removeEventListener('visibilitychange', onShow);
    delete w.__eyesPet;
  };
}

/** In the panel over other apps (pet.html there): its own bridge, on that page only. */
export interface PetHost {
  ready: () => void;
  close: () => void;
  go: (to: string) => void;
}
export const petHost = (): PetHost | undefined => (window as unknown as { EyesPetHost?: PetHost }).EyesPetHost;
