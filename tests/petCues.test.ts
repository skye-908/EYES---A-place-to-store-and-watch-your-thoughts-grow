import { describe, expect, it } from 'vitest';
import { Alone, cueLines, cuesOf, oneOf, ownApps, placeOf, Watcher, type Cue } from '../src/lib/petCues';

const MIN = 60_000;
const cues = cuesOf('我的空間');
const yes = () => true;
/** Looks every 4 seconds for some minutes, and tells what was said and when (in minutes). */
function pass(w: Watcher, place: string | null, from: number, minutes: number, free: (c: Cue) => boolean = yes) {
  const out: [string, number][] = [];
  for (let t = from; t < from + minutes * MIN; t += 4000) {
    const c = w.see(cues, place, t, free);
    if (c) out.push([c.id, Math.round((t - from) / MIN)]);
  }
  return out;
}
const at = (minute: number) => 1_000_000_000 + minute * MIN;

describe('when the 桌寵 speaks of the app in front', () => {
  it('says so on opening, then every 10 minutes on social media', () => {
    const w = new Watcher(() => 0);
    expect(pass(w, 'social', at(0), 31)).toEqual([['social:0', 0], ['social:10', 10], ['social:10', 20], ['social:10', 30]]);
  });
  it('takes a short time away as the same visit, and does not count it', () => {
    const w = new Watcher(() => 0);
    pass(w, 'social', at(0), 6);
    expect(pass(w, null, at(6), 4)).toEqual([]);
    // 6 and 4 minutes make the ten.
    expect(pass(w, 'social', at(10), 5)).toEqual([['social:10', 4]]);
    pass(w, null, at(15), 6);
    expect(pass(w, 'social', at(21), 5)).toEqual([['social:0', 0]]);
  });
  it('does not count the time the screen was off', () => {
    const w = new Watcher(() => 0);
    pass(w, 'maps', at(0), 30);
    expect(pass(w, 'maps', at(33), 29)).toEqual([]);
    expect(pass(w, 'maps', at(62), 200).map((x) => x[0])).toEqual(['maps:60']);
  });
  it('is quiet about one only passed by', () => {
    const w = new Watcher(() => 0);
    expect(w.see(cues, 'discord', at(0), yes)).toBeNull();
    expect(w.see(cues, null, at(0) + 4000, yes)).toBeNull();
    expect(w.see(cues, 'game', at(0) + 8000, yes)).toBeNull();
    expect(w.see(cues, 'game', at(0) + 12_000, yes)?.id).toBe('game:0');
  });
  it('says the Daylio line again only after 15 minutes', () => {
    const w = new Watcher(() => 0);
    expect(pass(w, 'daylio', at(0), 2).length).toBe(1);
    pass(w, null, at(2), 1);
    expect(pass(w, 'daylio', at(3), 1)).toEqual([]);
    pass(w, null, at(4), 12);
    expect(pass(w, 'daylio', at(16), 1).length).toBe(1);
  });
  it('speaks only now and then of messages and maps', () => {
    let n = 0;
    for (let i = 0; i < 600; i++) n += pass(new Watcher(), 'messages', at(0), 0.2).length;
    expect(n).toBeGreaterThan(120);
    expect(n).toBeLessThan(300);
    expect(pass(new Watcher(() => 0.99), 'maps', at(0), 59)).toEqual([]);
  });
  it('waits when it cannot speak: a while on opening, longer for the rest', () => {
    const w = new Watcher(() => 0);
    const not = () => false;
    pass(w, 'social', at(0), 1, not);
    expect(pass(w, 'social', at(1), 8)).toEqual([]);
    pass(w, 'social', at(9), 4, not);
    expect(pass(w, 'social', at(13), 1)).toEqual([['social:10', 0]]);
    // Over a full screen only games.
    expect(cues.cues.filter((c) => c.over).map((c) => c.place)).toEqual(['game', 'progressbar', 'fenix']);
  });
  it('knows EYES after 20 and 60 minutes, once each, by the space’s name', () => {
    expect(pass(new Watcher(() => 0), 'eyes', at(0), 150)).toEqual([['eyes:0', 0], ['eyes:20', 20], ['eyes:60', 60]]);
    expect(cues.cues.find((c) => c.id === 'eyes:20')!.lines).toEqual(['我的空間，你很勤呢，記得喝水喔？']);
    expect(cueLines(cues)).toContain('忘記鎖屏了啊，我的空間。');
    expect(cueLines(cues).some((l) => l.includes('喝水'))).toBe(false); // (the page hands those over when it says them)
  });
  it('says another line than last time', () => {
    for (let i = 0; i < 50; i++) expect(oneOf(['a', 'b'], 'a')).toBe('b');
    expect(oneOf(['a'], 'a')).toBe('a');
  });
});

describe('when nothing is touched', () => {
  it('speaks as it falls asleep, as it drifts, and now and then', () => {
    const a = new Alone(() => 0.5);
    const run = (from: number, to: number, asleep: (q: number) => boolean, start = 0) => {
      const out: string[] = [];
      for (let q = from; q < to; q += 1000) {
        const s = a.see(q, asleep(q), q > 5 * MIN, start + q);
        if (s) out.push(`${s} ${Math.round(q / MIN)}`);
      }
      return out;
    };
    const dozes = (q: number) => q > 90_000 && q < 150_000;
    expect(run(0, 30 * MIN, dozes)).toEqual(['sleep 2', 'drift 5', 'idle 7', 'idle 27']);
    // Touched, and left alone again: it has said that it sleeps not long ago.
    expect(run(0, 3 * MIN, dozes, 5 * MIN)).toEqual([]);
    expect(run(0, 3 * MIN, dozes, 40 * MIN)).toEqual(['sleep 2']);
  });
});

describe('which app it is, on a computer', () => {
  const chrome = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
  const edge = 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';
  it.each([
    [chrome, '(2) Instagram - Google Chrome', 'social'],
    [chrome, '首頁 / X - Google Chrome', 'social'],
    [chrome, '某人 (@x) • Threads - Google Chrome', 'social'],
    [edge, 'Facebook 和其他 2 個頁面 - 個人 - Microsoft\u200b Edge', 'social'],
    [edge, 'Home / X and 1 more page - Personal - Microsoft\u200b Edge', 'social'],
    ['C:\\Program Files\\Mozilla Firefox\\firefox.exe', '東京車站 - Google 地圖 — Mozilla Firefox', 'maps'],
    [chrome, 'Discord | #general | 某伺服器 - Google Chrome', 'discord'],
    [chrome, 'Instagram - Google 搜尋 - Google Chrome', null],
    [chrome, 'How to delete Facebook - Some Blog - Google Chrome', null],
    ['C:\\Users\\a\\AppData\\Local\\Discord\\app-1.0\\Discord.exe', '#general', 'discord'],
    ['C:\\Users\\a\\AppData\\Roaming\\Telegram Desktop\\Telegram.exe', 'Telegram', 'messages'],
    ['C:\\Program Files\\Anytype\\Anytype.exe', 'Anytype', 'notes'],
    ['D:\\SteamLibrary\\steamapps\\common\\Progressbar95\\Progressbar95.exe', 'Progressbar95', 'progressbar'],
    ['D:\\SteamLibrary\\steamapps\\common\\Hades\\x64\\Hades.exe', 'Hades', 'game'],
    ['C:\\Program Files\\Epic Games\\Launcher\\Portal\\EpicGamesLauncher.exe', 'Epic Games', null],
    ['C:\\Windows\\System32\\ApplicationFrameHost.exe', '相片', 'gallery'],
    ['C:\\Windows\\explorer.exe', 'Instagram', null],
    ['', '', null],
  ])('%s, %s', (path, title, place) => expect(placeOf(path, title)).toBe(place));
  it('goes by what the person chose first', () => {
    const mine = ownApps('[{"name":"Hades","place":"notes"},{"name":"巴哈姆特","place":"social"},{"name":"x","place":"nowhere"},7]');
    expect(mine.length).toBe(2);
    expect(placeOf('D:\\steamapps\\common\\Hades\\Hades.exe', 'Hades', mine)).toBe('notes');
    expect(placeOf(chrome, '巴哈姆特電玩資訊站 - Google Chrome', mine)).toBe('social');
    expect(ownApps('nonsense')).toEqual([]);
  });
});
