// What the 桌寵 says by itself, and when: at what app is in front, how long it has been, and
// when nothing is touched. The phone gets this table and follows it with the app closed
// (scripts/EyesPet.kt: `EyesCues`, the same as `Watcher` here: keep the two in step).
//
// Only the name of the app in front is looked at (in a browser on a computer: the title of
// its window), and only to choose a line: nothing of it is kept or sent.
import { tx } from '../i18n';

export const PLACES = ['social', 'messages', 'discord', 'maps', 'gallery', 'notes', 'daylio', 'game', 'progressbar', 'fenix'] as const;
export type PlaceId = (typeof PLACES)[number];
export interface Place {
  id: PlaceId;
  /** Android packages. */
  apps?: string[];
  /** Names an app goes by on the phone, or its program on a computer (without .exe), in small letters. */
  names?: string[];
  /** Away for less than this (minutes), it is the same visit. */
  away: number;
  /** Not the place for idle talk (at the wheel). */
  hush?: boolean;
}
export interface Cue {
  id: string;
  /** 'eyes': the app itself; watched by the page (PetCues.tsx). */
  place: PlaceId | 'eyes';
  /** Minutes in front; 0: it was opened. */
  after: number;
  /** …and again each time as long. */
  every?: boolean;
  /** How often it does (0 to 1). */
  chance: number;
  /** Not again for this long (minutes). */
  rest: number;
  /** Said over a full screen too: most games have one from the start. */
  over?: boolean;
  lines: string[];
}
/** An app the person put in a place of their choice, by its name. */
export interface OwnApp {
  name: string;
  place: PlaceId;
}
/** …as they were kept (JSON). */
export function ownApps(kept: string | null): OwnApp[] {
  try {
    const list = JSON.parse(kept ?? '[]') as OwnApp[];
    return Array.isArray(list) ? list.filter((a) => typeof a?.name === 'string' && PLACES.includes(a.place)) : [];
  } catch {
    return [];
  }
}
export interface Cues {
  places: Place[];
  cues: Cue[];
  /** Its eye closes; it is poked with its eye closed; it begins to drift; idle; a task was ticked. */
  sleep: string[];
  wake: string[];
  drift: string[];
  idle: string[];
  done: string[];
}

export const placeName = (p: PlaceId): string =>
  ({
    social: tx('社交媒體'),
    messages: tx('訊息'),
    discord: 'Discord',
    maps: tx('地圖'),
    gallery: tx('相簿'),
    notes: tx('筆記／創作'),
    daylio: 'Daylio',
    game: tx('遊戲'),
    progressbar: 'Progressbar95',
    fenix: 'Fenix',
  })[p];

const AWAY = 5;
const PLACE_LIST: Place[] = [
  { id: 'social', away: AWAY, apps: ['com.instagram.android', 'com.instagram.lite', 'com.facebook.katana', 'com.facebook.lite', 'com.twitter.android', 'com.twitter.android.lite', 'com.instagram.barcelona'], names: ['instagram', 'facebook', 'threads', 'x'] },
  { id: 'messages', away: AWAY, apps: ['org.thoughtcrime.securesms', 'com.whatsapp', 'com.whatsapp.w4b', 'org.telegram.messenger', 'org.telegram.messenger.web', 'org.thunderdog.challegram'], names: ['signal', 'whatsapp', 'whatsapp.root', 'telegram'] },
  { id: 'discord', away: AWAY, apps: ['com.discord'], names: ['discord', 'discordptb', 'discordcanary'] },
  { id: 'maps', away: AWAY, hush: true, apps: ['com.google.android.apps.maps', 'com.waze'], names: ['waze'] },
  {
    id: 'gallery',
    away: AWAY,
    apps: ['com.google.android.apps.photos', 'com.google.android.apps.photosgo', 'com.sec.android.gallery3d', 'com.miui.gallery', 'com.coloros.gallery3d', 'com.oneplus.gallery', 'com.vivo.gallery', 'com.huawei.photos', 'com.hihonor.photos', 'com.asus.gallery', 'com.android.gallery3d', 'org.fossify.gallery', 'com.simplemobiletools.gallery.pro'],
    names: ['photos', 'microsoft.photos', '相片', '相簿', 'gallery'],
  },
  {
    id: 'notes',
    away: AWAY,
    apps: ['io.anytype.app', 'notion.id', 'md.obsidian', 'com.evernote', 'com.microsoft.office.onenote', 'com.microsoft.office.word', 'com.google.android.keep', 'com.google.android.apps.docs.editors.docs', 'com.samsung.android.app.notes', 'com.drakeet.purewriter', 'net.cozic.joplin', 'com.logseq.app', 'com.jotterpad.x', 'com.adsk.sketchbook', 'com.canva.editor', 'org.krita', 'jp.ne.ibis.ibispaintx.app', 'com.medibang.android.paint.tablet'],
    names: ['anytype', 'notion', 'obsidian', 'evernote', 'onenote', 'winword', 'joplin', 'logseq', 'scrivener', 'typora', 'purewriter', '純純寫作', 'pure writer', 'goodnotes', 'clipstudiopaint', 'clip studio paint', 'krita', 'photoshop', 'illustrator', 'sai', 'sai2', 'figma', 'blender', 'ibispaint', 'ibis paint x', 'sketchbook', 'procreate', 'canva'],
  },
  { id: 'daylio', away: 0, apps: ['net.daylio'], names: ['daylio'] },
  { id: 'progressbar', away: AWAY, apps: ['com.spookyhousestudios.progressbar95'], names: ['progressbar95', 'progressbar 95'] },
  { id: 'fenix', away: AWAY, names: ['fenix', 'fenix a320', 'fenixsim', 'fenixsystem', 'fenixbootstrapper'] },
  // (On a phone every app that says it is one; on a computer by where it is installed.)
  { id: 'game', away: AWAY },
];

/** Those it knows, as people call them (PLACE_LIST has them as the system does). */
export const KNOWN_APPS: [PlaceId, string][] = [
  ['social', 'Instagram, Facebook, X, Threads'],
  ['messages', 'Signal, WhatsApp, Telegram'],
  ['discord', 'Discord'],
  ['maps', tx('Google 地圖, Waze')],
  ['gallery', tx('Google 相簿、手機內建相簿、Windows 相片')],
  ['notes', 'Anytype, Notion, Obsidian, Evernote, OneNote, Word, Google Keep, Google Docs, Samsung Notes, 純純寫作, Joplin, Logseq, Clip Studio Paint, ibis Paint, Krita, Photoshop, Canva, Figma…'],
  ['daylio', 'Daylio'],
  ['progressbar', 'Progressbar95'],
  ['fenix', 'Fenix'],
  ['game', tx('手機上標示為遊戲的 App；電腦上用 Steam、Epic、GOG、Xbox 等安裝的遊戲')],
];

/** Everything it says by itself, to someone whose space has this name. */
export function cuesOf(name: string): Cues {
  const open = (place: Cue['place'], lines: string[], more: Partial<Cue> = {}): Cue => ({ id: `${place}:0`, place, after: 0, chance: 1, rest: 0, lines, ...more });
  const stay = (place: Cue['place'], after: number, lines: string[], every = false): Cue => ({ id: `${place}:${after}`, place, after, chance: 1, rest: 0, lines, ...(every ? { every } : {}) });
  return {
    places: PLACE_LIST,
    cues: [
      open('social', [tx('這條世界線的事情真的是看不完啊。'), tx('看一下好了，不要太久。'), tx('新鮮事真多呢。')]),
      stay('social', 10, [tx('別doomscrolling了，你還有事要做對吧？'), tx('很有趣呢，等你把事情做完再看。')], true),
      open('eyes', [tx('世界線觀察模式，啟動。'), tx('老大，你又來搞事了嗎？'), tx('歡迎回來資料庫地獄。')]),
      stay('eyes', 20, [tx('{0}，你很勤呢，記得喝水喔？', name)]),
      stay('eyes', 60, [tx('{0}，請注意休息，不要過勞然後又在告人。', name)]),
      open('game', [tx('觀察模組，啟動。'), tx('繼續推進這條世界線吧。'), tx('在這裡遇見，平行時空的自己。')], { over: true }),
      open('progressbar', [tx('虛擬機正在載入...')], { over: true }),
      open('fenix', [tx('飛行訓練模組已載入，來飛一場吧。')], { over: true }),
      open('notes', [tx('看來是有靈感了呢。')]),
      open('messages', [tx('你要找誰呢？'), tx('還有忘記回覆的訊息嗎？')], { chance: 0.35 }),
      open('maps', [tx('這次想去哪？')], { chance: 0.5 }),
      stay('maps', 60, [tx('你已持續駕駛了1小時，請注意休息。')]),
      stay('gallery', 10, [tx('還在品嚐某年某月的回憶嗎？')]),
      open('daylio', [tx('記錄今天走過的路吧。')], { rest: 15 }),
      open('discord', [tx('穿越者加密節點：已連線。')]),
    ],
    sleep: ['Zzz......', tx('*夢到了另一個世界線的自己')],
    wake: [tx('什麼？我才沒有偷睡！'), tx('我只是在閉目養神。')],
    drift: [tx('忘記鎖屏了啊，{0}。', name), 'WEEEEEEEEE', tx('我巡視一下業務。')],
    idle: [tx('連線閒置中...你掉進另一條世界線了嗎？'), tx('休息一下嗎？也不錯啦。')],
    done: [tx('任務完成了，還不錯呢。'), tx('很好，接下來也保持這股幹勁吧。')],
  };
}
/** All of it, for the letters the phone needs. */
export const cueLines = (c: Cues): string[] => [...c.cues.filter((x) => x.place !== 'eyes').flatMap((x) => x.lines), ...c.sleep, ...c.wake, ...c.drift, ...c.idle, ...c.done];

/** One of them, not `last` again when there is another. */
export function oneOf(lines: string[], last = '', random = Math.random): string {
  const other = lines.filter((x) => x !== last);
  const from = other.length ? other : lines;
  return from[Math.floor(random() * from.length)] ?? '';
}

const MIN = 60_000;
/** Longer than this without a look (the screen was off): it was not in front all the while. */
const GAP = MIN;
/** What is said on opening something is not said later than this. */
const LATE = 30_000;

/** Told now and then what is in front, it says when something is to be said. */
export class Watcher {
  private at: string | null = null;
  private asked = 0;
  private visits = new Map<string, { front: number; last: number; opened: boolean; fired: Record<string, number> }>();
  private said = new Map<string, number>();
  private due: { cue: Cue; since: number } | null = null;
  constructor(private random: () => number = Math.random) {}

  /** `free`: it could say this one now; if not, it is kept for a while. */
  see(all: Cues, place: string | null, now: number, free: (c: Cue) => boolean): Cue | null {
    if (now - this.asked > GAP) this.at = null;
    const same = place !== null && place === this.at;
    const passed = same ? now - this.asked : 0;
    this.at = place;
    this.asked = now;
    if (!same) this.due = null;
    if (place === null) return null;
    let v = this.visits.get(place);
    const away = place === 'eyes' ? EYES_AWAY : (all.places.find((p) => p.id === place)?.away ?? 0);
    if (!v || (!same && now - v.last > away * MIN)) this.visits.set(place, (v = { front: 0, last: now, opened: false, fired: {} }));
    v.last = now;
    v.front += passed;
    // (Seen twice: not one that is only passed on the way to another.)
    if (same)
      for (const c of all.cues) {
        if (c.place !== place) continue;
        const n = v.fired[c.id] ?? 0;
        if (c.after ? (n > 0 && !c.every) || v.front < c.after * MIN * (n + 1) : v.opened) continue;
        if (c.after) v.fired[c.id] = n + 1;
        if (now - (this.said.get(c.id) ?? -Infinity) < c.rest * MIN || this.random() >= c.chance) continue;
        this.due = { cue: c, since: now };
      }
    if (same) v.opened = true;
    const d = this.due;
    if (!d) return null;
    if (!d.cue.after && now - d.since > LATE) {
      this.due = null;
      return null;
    }
    if (!free(d.cue)) return null;
    this.due = null;
    this.said.set(d.cue.id, now);
    return d.cue;
  }
}
/** EYES left for longer than this (minutes) is opened anew. */
const EYES_AWAY = 10;

/** Its talk when nothing is touched: when its eye closes, when it begins to drift, and now and then. */
export class Alone {
  private quiet = 0;
  private slept = false;
  private drifted = false;
  private bored = 0;
  private lastSleep = -Infinity;
  constructor(private random: () => number = Math.random) {
    this.bored = this.first();
  }
  private first = () => (4 + this.random() * 5) * MIN;

  /** `quiet`: for how long nothing was touched. */
  see(quiet: number, asleep: boolean, adrift: boolean, now: number): 'sleep' | 'drift' | 'idle' | null {
    // (It is asked of the system, and may come out a little less.)
    if (quiet + 2000 < this.quiet) {
      this.slept = this.drifted = false;
      this.bored = this.first();
    }
    this.quiet = quiet;
    if (asleep) {
      if (this.slept) return null;
      this.slept = true;
      if (now - this.lastSleep < 10 * MIN) return null;
      this.lastSleep = now;
      return 'sleep';
    }
    if (adrift && !this.drifted) {
      this.drifted = true;
      return 'drift';
    }
    if (quiet < this.bored) return null;
    this.bored = quiet + (15 + this.random() * 10) * MIN;
    return 'idle';
  }
}

// ---- on a computer

const BROWSERS = /^(chrome|msedge|firefox|brave|opera|opera_gx|vivaldi|arc|zen|librewolf|chromium|waterfox)$/;
/** The site a browser's window title ends with. */
const SITES: [RegExp, PlaceId][] = [
  [/^(instagram|threads|facebook)\b/i, 'social'],
  [/(^|\/ )x$/i, 'social'],
  [/^(whatsapp|telegram)\b/i, 'messages'],
  [/^(google (maps|地圖)|waze)/i, 'maps'],
  [/^google (photos|相簿)$/i, 'gallery'],
  [/^(google (docs|文件|keep)|notion|canva|figma)$/i, 'notes'],
];
const GAMES = /\\(steamapps\\common|xboxgames|epic games(?!\\launcher)|gog galaxy\\games|gog games|riot games(?!\\riot client)|itch\\apps)\\/i;

/** Where someone is with this program (its path) and window title in front. */
export function placeOf(path: string, title: string, mine: OwnApp[] = []): PlaceId | null {
  const exe = (path.split(/[\\/]/).pop() ?? '').replace(/\.exe$/i, '').toLowerCase();
  if (!exe) return null;
  const browser = BROWSERS.test(exe);
  const name = title.trim().toLowerCase();
  const own = mine.find((m) => m.name.trim() && (exe === m.name.trim().toLowerCase() || name.includes(m.name.trim().toLowerCase())));
  if (own) return own.place;
  if (browser) {
    const parts = title
      .replace(/[\u200b-\u200f\u2060]/g, '')
      .replace(/ [-–—] (Google Chrome|Chromium|Mozilla Firefox|Brave|Opera|Vivaldi|Microsoft Edge)( .*)?$/i, '')
      .replace(/ (和其他|及其他|及另外) \d+ 個頁面.*$| and \d+ more pages?.*$/i, '')
      .split(/ [-–—|•·] /)
      .map((s) => s.replace(/^\(\d+\+?\) /, '').trim());
    if (/^discord$/i.test(parts[0]) || /^discord$/i.test(parts[parts.length - 1])) return 'discord';
    // (Edge may end it with whose window it is.)
    const ends = parts.slice(exe === 'msedge' ? -2 : -1);
    return SITES.find(([r]) => ends.some((s) => r.test(s)))?.[1] ?? null;
  }
  // (An app from the Store stands in a frame of Windows' own: by its title.)
  const by = exe === 'applicationframehost' ? name : exe;
  return PLACE_LIST.find((p) => p.names?.includes(by))?.id ?? (GAMES.test(path) ? 'game' : null);
}
