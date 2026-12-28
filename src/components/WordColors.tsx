// 變色文字: words a set or collection shows in a colour, in it and in the pages it holds.
// Set in the collection's own settings, or from words selected in any of its pages. The text
// itself is not changed: the colour is drawn over it (CSS highlights) wherever they are written.
import { useEffect, useMemo, useState, type RefObject } from 'react';
import { create } from 'zustand';
import { OPTION_COLORS, type EyesObject, type OptionColor } from '../db/schema';
import { setWordColor } from '../db/repo';
import { findWords, MAX_WORD, runRange, setsWith, textRuns, wordColours } from '../lib/pageWords';
import { useSpace } from '../state/space';
import { useUI } from '../state/ui';
import { Emo, Icon, Modal } from './common';
import { COLOR_NAMES } from './RelationValue';
import { Select } from './Select';
import { tx } from '../i18n';

interface Asked {
  /** The page it is asked from, or the set itself. */
  page?: string;
  set?: string;
  word?: string;
}
const useAsked = create<{ asked: Asked | null }>(() => ({ asked: null }));
export const openWordColors = (asked: Asked) => useAsked.setState({ asked });

/** Rendered once by the app shell. */
export function WordColorsHost() {
  const asked = useAsked((s) => s.asked);
  return asked && <WordColors key={JSON.stringify(asked)} asked={asked} />;
}

function WordColors({ asked }: { asked: Asked }) {
  const space = useSpace();
  const showToast = useUI((s) => s.showToast);
  const close = () => useAsked.setState({ asked: null });
  const page = space.objects.get(asked.page ?? '');
  const own = space.objects.get(asked.set ?? '');
  // (A set of every type holds everything: offered only once it has colours.)
  const sets = own ? [own] : page ? setsWith(page, space.all).filter((o) => o.items || o.setOf?.length || o.wordColors || o.id === page.id) : [];
  const [setId, setSetId] = useState<string>();
  const set = sets.find((o) => o.id === setId) ?? sets[0];
  const [text, setText] = useState(asked.word ?? '');
  const word = text.trim();
  const nameOf = (o: EyesObject) => o.name || tx('未命名');
  if (!set)
    return (
      <Modal title={tx('變色文字')} onClose={close}>
        <p className="muted">{tx('這個頁面還不在任何集合或收藏集裡。變色文字是集合自己的設定，先把頁面加入收藏集，就能設定了。')}</p>
      </Modal>
    );
  const words = Object.entries(set.wordColors ?? {});
  const add = async (c: OptionColor) => {
    await setWordColor(set.id, word, c);
    setText('');
    if (!asked.word) return;
    close();
    showToast(tx('「{0}」在「{1}」裡會顯示為{2}色', word, nameOf(set), COLOR_NAMES[c]));
  };
  return (
    <Modal title={tx('變色文字')} onClose={close}>
      <div className="word-colors">
        {sets.length > 1 ? (
          <div className="field">
            <span>{tx('設定在')}</span>
            <Select ariaLabel={tx('設定在哪個集合')} value={set.id} options={sets.map((o) => ({ value: o.id, label: nameOf(o), icon: <span className="menu-emoji"><Emo e={o.icon || '🗂️'} /></span> }))} onChange={setSetId} />
          </div>
        ) : null}
        <p className="muted small">{tx('只在「{0}」和它裡面的頁面有效：打出這些字就會變色，內文本身不會改變。', nameOf(set))}</p>
        <div className="word-color-new">
          <input className="input" value={text} maxLength={MAX_WORD} placeholder={tx('要變色的字詞')} aria-label={tx('要變色的字詞')} onChange={(e) => setText(e.target.value)} />
          <div className="swatches" role="group" aria-label={tx('選顏色')}>
            {OPTION_COLORS.map((c) => (
              <button key={c} className={`swatch fg c-${c} ${set.wordColors?.[word] === c ? 'on' : ''}`} disabled={!word} title={COLOR_NAMES[c]} aria-label={tx('文字{0}', COLOR_NAMES[c])} onClick={() => void add(c)}>
                A
              </button>
            ))}
          </div>
        </div>
        {words.length > 0 && (
          <div className="rel-options word-color-list">
            {words.map(([w, c]) => (
              <div key={w} className="rel-option-row">
                <span className="word-color grow ellipsis" style={{ color: `var(--c-${c})` }}>
                  {w}
                </span>
                <Select
                  ariaLabel={tx('「{0}」的顏色', w)}
                  value={c}
                  options={OPTION_COLORS.map((x) => ({ value: x, label: COLOR_NAMES[x], icon: <span className={`tag-dot c-${x}`} /> }))}
                  onChange={(x) => void setWordColor(set.id, w, x)}
                />
                <button className="icon-btn tiny" aria-label={tx('移除「{0}」的顏色', w)} onClick={() => void setWordColor(set.id, w, null)}>
                  <Icon name="bin" size={13} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>
    </Modal>
  );
}

/** Draws them over the text of a page being shown (`off`: a list inside another, drawn with it). */
export function useWordColors(root: RefObject<HTMLElement | null>, page: EyesObject | null, off: boolean): void {
  const space = useSpace();
  const all = space.all;
  const found = useMemo(() => (off || !page || page.isTemplate || page.isHome ? {} : wordColours(page, all)), [off, page, all]);
  const key = JSON.stringify(found);
  useEffect(() => {
    const colours = JSON.parse(key) as Record<string, OptionColor>;
    const words = Object.keys(colours);
    const el = root.current;
    const registry = typeof CSS !== 'undefined' && 'highlights' in CSS ? CSS.highlights : null;
    if (!words.length || !el || !registry) return;
    const marks = new Map<OptionColor, Highlight>();
    for (const c of new Set(Object.values(colours))) {
      const h = new Highlight();
      h.priority = 1; // over a linked word's own colour
      registry.set(`eyes-word-${c}`, h);
      marks.set(c, h);
    }
    // Each text on its own: only the one being written is looked through again.
    const drawn = new Map<Element, [Highlight, Range][]>();
    const drop = (t: Element) => {
      drawn.get(t)?.forEach(([h, r]) => h.delete(r));
      drawn.delete(t);
    };
    const look = (t: Element) => {
      drop(t);
      if (!t.isConnected || t.classList.contains('b-code')) return;
      const list: [Highlight, Range][] = [];
      // (Coloured by hand: that colour stays. Not in code.)
      for (const run of textRuns(t, '[data-color], code'))
        for (const h of findWords(run.text, words)) {
          const mark = marks.get(colours[h.word])!;
          const r = runRange(run, h.from, h.to);
          mark.add(r);
          list.push([mark, r]);
        }
      if (list.length) drawn.set(t, list);
    };
    el.querySelectorAll('.editable').forEach(look);
    const mo = new MutationObserver((changes) => {
      const again = new Set<Element>();
      for (const c of changes) {
        const at = (c.target instanceof Element ? c.target : c.target.parentElement)?.closest('.editable');
        if (at) again.add(at);
        else c.addedNodes.forEach((n) => n instanceof Element && (n.matches('.editable') ? [n] : n.querySelectorAll('.editable')).forEach((x) => again.add(x)));
      }
      for (const t of drawn.keys()) if (!t.isConnected) drop(t);
      again.forEach(look);
    });
    mo.observe(el, { subtree: true, childList: true, characterData: true });
    return () => {
      mo.disconnect();
      for (const [c, h] of marks) if (registry.get(`eyes-word-${c}`) === h) registry.delete(`eyes-word-${c}`);
    };
  }, [root, key, page?.id]);
}
