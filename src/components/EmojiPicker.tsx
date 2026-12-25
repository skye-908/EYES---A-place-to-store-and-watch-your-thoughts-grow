// The emoji picker: every Unicode emoji, searchable in Chinese and English,
// with recent picks and skin tones. Emoji this device cannot draw are left out.
import { useEffect, useMemo, useRef, useState } from 'react';
import { SearchBox } from './SearchBox';
import { Emo } from './common';
import { tx } from '../i18n';

type Row = [emoji: string, zh: string, tags: string, en: string, group: number, version: number, skins?: string];
interface EmojiData {
  groups: [number, string][];
  emoji: Row[];
}

let dataP: Promise<EmojiData> | null = null;
const loadData = () => (dataP ??= import('../data/emoji.json').then((m) => m.default as unknown as EmojiData));

const GROUP_ICON: Record<number, string> = { 0: '😀', 1: '👋', 3: '🐶', 4: '🍎', 5: '🚗', 6: '⚽', 7: '💡', 8: '❤️', 9: '🏳️' };
const RECENT_KEY = 'eyes.recentEmoji';
const TONE_KEY = 'eyes.emojiTone';
const TONES = ['✋', '✋🏻', '✋🏼', '✋🏽', '✋🏾', '✋🏿'];

const read = (k: string) => {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
};
const write = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* private mode */
  }
};

// ---- which emoji this device can draw

/** True when the emoji is drawn as one colour glyph (not a box, and not split into parts). */
function canDraw(ctx: CanvasRenderingContext2D, emoji: string, refWidth: number): boolean {
  ctx.clearRect(0, 0, 64, 32);
  ctx.fillText(emoji, 0, 26);
  if (ctx.measureText(emoji).width > refWidth * 1.5) return false;
  const px = ctx.getImageData(0, 0, 64, 32).data;
  for (let i = 0; i < px.length; i += 4) {
    const [r, g, b, a] = [px[i], px[i + 1], px[i + 2], px[i + 3]];
    if (a > 0 && (Math.abs(r - g) > 20 || Math.abs(g - b) > 20 || Math.abs(r - b) > 20)) return true;
  }
  return false;
}

interface Support {
  maxVersion: number;
  flags: boolean;
}

/** The newest emoji version this device draws, tested with one emoji of each version. Cached per browser. */
function detectSupport(data: EmojiData): Support {
  const cacheKey = `eyes.emojiSupport2:${navigator.userAgent}:${data.emoji.length}`;
  const cached = read(cacheKey);
  if (cached) {
    try {
      return JSON.parse(cached) as Support;
    } catch {
      /* measure again */
    }
  }
  let result: Support = { maxVersion: 99, flags: true };
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 32;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (ctx) {
      ctx.font = '24px "Segoe UI Emoji", "Apple Color Emoji", "Noto Color Emoji", sans-serif';
      ctx.textBaseline = 'alphabetic';
      const ref = ctx.measureText('😀').width || 24;
      // Test with emoji always drawn in colour (Emoji_Presentation), up to three per version:
      // a version counts when any of them draws. The newest such version is the limit.
      const colourOnly = /^\p{Emoji_Presentation}(\u200d\p{Emoji_Presentation})*$/u;
      const samples = new Map<number, string[]>();
      for (const r of data.emoji) {
        if (r[4] === 9 || !colourOnly.test(r[0])) continue;
        const list = samples.get(r[5]) ?? [];
        if (list.length < 3) samples.set(r[5], [...list, r[0]]);
      }
      let max = 0;
      for (const [v, list] of [...samples].sort((a, b) => a[0] - b[0])) {
        if (list.some((e) => canDraw(ctx, e, ref))) max = Math.max(max, v);
      }
      result = { maxVersion: max, flags: canDraw(ctx, '🇯🇵', ref) };
    }
  } catch {
    /* keep everything */
  }
  write(cacheKey, JSON.stringify(result));
  return result;
}

// ---- picker

export function EmojiPicker({ onPick, onRemove }: { onPick: (e: string) => void; onRemove?: () => void }) {
  const [data, setData] = useState<EmojiData | null>(null);
  const [q, setQ] = useState('');
  const [tone, setTone] = useState(() => Number(read(TONE_KEY) ?? 0) || 0);
  const [recent, setRecent] = useState<string[]>(() => (read(RECENT_KEY) ?? '').split(' ').filter(Boolean));
  const [active, setActive] = useState<number>(-1);
  const scroll = useRef<HTMLDivElement>(null);

  useEffect(() => {
    let live = true;
    void loadData().then((d) => live && setData(d));
    return () => {
      live = false;
    };
  }, []);

  const support = useMemo(() => (data ? detectSupport(data) : null), [data]);
  const rows = useMemo(
    () => (data && support ? data.emoji.filter((r) => r[5] <= support.maxVersion && (support.flags || r[4] !== 9)) : []),
    [data, support],
  );
  const withTone = (r: Row) => (tone > 0 && r[6] ? r[6].split(' ')[tone - 1] : r[0]);

  const pick = (e: string) => {
    const next = [e, ...recent.filter((x) => x !== e)].slice(0, 24);
    setRecent(next);
    write(RECENT_KEY, next.join(' '));
    onPick(e);
  };

  const query = q.trim().toLowerCase();
  const found = useMemo(() => {
    if (!query) return null;
    return rows.filter((r) => r[0] === query || r[1].toLowerCase().includes(query) || r[2].toLowerCase().includes(query) || r[3].includes(query)).slice(0, 200);
  }, [rows, query]);

  const sections = useMemo(() => {
    if (!data) return [];
    const byGroup = new Map<number, Row[]>();
    for (const r of rows) {
      if (!byGroup.has(r[4])) byGroup.set(r[4], []);
      byGroup.get(r[4])!.push(r);
    }
    return data.groups.filter(([g]) => byGroup.has(g)).map(([g, label]) => ({ g, label, rows: byGroup.get(g)! }));
  }, [data, rows]);

  const onScroll = () => {
    const el = scroll.current;
    if (!el) return;
    const top = el.scrollTop + 8;
    let cur = -1;
    for (const s of el.querySelectorAll<HTMLElement>('[data-group]')) if (s.offsetTop - el.offsetTop <= top) cur = Number(s.dataset.group);
    setActive(cur);
  };
  const jump = (g: number) => {
    const el = scroll.current;
    const target = el?.querySelector<HTMLElement>(`[data-group="${g}"]`);
    if (el && target) el.scrollTo({ top: target.offsetTop - el.offsetTop, behavior: 'smooth' });
  };

  const grid = (list: Row[]) => (
    <div className="emoji-grid">
      {list.map((r) => {
        const e = withTone(r);
        return (
          <button key={r[0]} className="emoji" title={r[1]} aria-label={r[1]} onClick={() => pick(e)}>
            <Emo e={e} />
          </button>
        );
      })}
    </div>
  );

  // A single emoji typed or pasted that is not in the list (or anything else) can still be used.
  const typed = Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(q.trim())).map((s) => s.segment);
  const ownEmoji = typed.length === 1 && /\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(typed[0]) ? typed[0] : null;

  return (
    <div className="emoji-picker">
      <div className="emoji-top">
        <SearchBox className="input" placeholder={tx('搜尋表情符號（中文或英文）…')} onSearch={setQ} aria-label={tx('搜尋表情符號')} autoFocus />
        <ToneButton tone={tone} onChange={(t) => (setTone(t), write(TONE_KEY, String(t)))} />
        {onRemove && (
          <button className="btn ghost small" onClick={onRemove}>
            {tx('移除')}
          </button>
        )}
      </div>
      {!found && (
        <div className="emoji-tabs" role="tablist" aria-label={tx('表情符號分類')}>
          {recent.length > 0 && (
            <button className={`emoji-tab ${active === -1 ? 'on' : ''}`} title={tx('最近使用')} aria-label={tx('最近使用')} onClick={() => jump(-1)}>
              🕘
            </button>
          )}
          {sections.map((s) => (
            <button key={s.g} className={`emoji-tab ${active === s.g ? 'on' : ''}`} title={s.label} aria-label={s.label} onClick={() => jump(s.g)}>
              {GROUP_ICON[s.g] ?? '•'}
            </button>
          ))}
        </div>
      )}
      <div className="emoji-scroll" ref={scroll} onScroll={onScroll}>
        {!data && <div className="muted small emoji-empty">{tx('載入中…')}</div>}
        {found && (
          <>
            {ownEmoji && !found.some((r) => r[0] === ownEmoji) && (
              <button className="btn small emoji-own" onClick={() => pick(ownEmoji)}>
                {tx('使用')} {ownEmoji}
              </button>
            )}
            {found.length ? grid(found) : !ownEmoji && <div className="muted small emoji-empty">{tx('找不到符合的表情符號')}</div>}
          </>
        )}
        {!found && (
          <>
            {recent.length > 0 && (
              <section data-group={-1}>
                <div className="emoji-label">{tx('最近使用')}</div>
                <div className="emoji-grid">
                  {recent.map((e) => (
                    <button key={e} className="emoji" onClick={() => pick(e)}>
                      <Emo e={e} />
                    </button>
                  ))}
                </div>
              </section>
            )}
            {sections.map((s) => (
              <section key={s.g} data-group={s.g} className="emoji-section">
                <div className="emoji-label">{s.label}</div>
                {grid(s.rows)}
              </section>
            ))}
          </>
        )}
      </div>
    </div>
  );
}

function ToneButton({ tone, onChange }: { tone: number; onChange: (t: number) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="emoji-tone">
      <button className="icon-btn" title={tx('膚色')} aria-label={tx('膚色')} aria-expanded={open} onClick={() => setOpen(!open)}>
        {TONES[tone]}
      </button>
      {open && (
        <div className="emoji-tone-list" role="listbox" aria-label={tx('選擇膚色')}>
          {TONES.map((t, i) => (
            <button
              key={t}
              role="option"
              aria-selected={i === tone}
              className={`emoji ${i === tone ? 'on' : ''}`}
              onClick={() => {
                onChange(i);
                setOpen(false);
              }}
            >
              {t}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
