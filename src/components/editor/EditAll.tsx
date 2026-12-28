// 全域編輯: every one of the selected words on the page, changed together as the new ones are
// typed (as in a code editor), in a small panel (on phones, on the keyboard).
import { useEffect, useRef, useState, type RefObject } from 'react';
import { createPortal } from 'react-dom';
import type { Block, EyesObject } from '../../db/schema';
import { updateObject } from '../../db/repo';
import { findWords, replaceInBlocks, standsAlone, textRuns } from '../../lib/pageWords';
import { useBackClose } from '../../state/backClose';
import { useUI } from '../../state/ui';
import { appAlert } from '../dialogs';
import { Icon } from '../common';
import { rangeOf, textSpan } from './caret';
import { tx } from '../../i18n';

interface Start {
  word: string;
  /** Only where it stands on its own (not when a part of a word was selected). */
  whole: boolean;
  /** The page as it was. */
  base: Block[];
  n: number;
  title: string;
  /** The text it was selected in. */
  from: HTMLElement;
  /** The words' places in each text on the screen, by its data-block-id. */
  places: [string, number[]][];
}

/** The words selected on the page. */
export interface Picked {
  word: string;
  whole: boolean;
  /** The text they are in. */
  host: HTMLElement;
}
export function pickedWord(range: Range): Picked | null {
  const at = range.commonAncestorContainer;
  const host = (at instanceof Element ? at : at.parentElement)?.closest<HTMLElement>('.editable');
  const place = host && textSpan(host, range);
  if (!place) return null;
  const text = host.textContent ?? '';
  return { word: text.slice(...place), whole: standsAlone(text, ...place), host };
}

/** Columns are lists of their own inside the page's: they ask the page's list to begin. */
const BEGIN = 'eyes:edit-all';
export const editAll = (objectId: string, picked: Picked) => window.dispatchEvent(new CustomEvent(BEGIN, { detail: { objectId, ...picked } }));

export function EditAll({ root, blocks, commit, obj }: { root: RefObject<HTMLDivElement | null>; blocks: RefObject<Block[]>; commit: (next: Block[]) => void; obj: EyesObject }) {
  const [on, setOn] = useState<Start | null>(null);
  useEffect(() => {
    const begin = (e: Event) => {
      const d = (e as CustomEvent<Picked & { objectId: string }>).detail;
      if (d.objectId !== obj.id || !root.current) return;
      const { word, whole, host } = d;
      if (/\n/.test(word)) return void appAlert(tx('全域編輯的字詞要在一行裡。'));
      const base = blocks.current;
      const { n } = replaceInBlocks(base, word, word, whole);
      if (!n) return void appAlert(tx('這裡的「{0}」是頁面名稱，要到那個頁面修改。', word));
      const places: Start['places'] = [];
      for (const el of root.current.querySelectorAll<HTMLElement>('.editable[data-block-id]')) {
        const at = textRuns(el, '[data-mention], [data-smart]').flatMap((r) => findWords(r.text, [word], whole).map((h) => r.start + h.from));
        if (at.length) places.push([el.dataset.blockId!, at]);
      }
      window.getSelection()?.removeAllRanges();
      setOn({ word, whole, base, n, title: obj.name, from: host, places });
    };
    window.addEventListener(BEGIN, begin);
    return () => window.removeEventListener(BEGIN, begin);
  }, [obj.id, obj.name, root, blocks]);
  return on && <Panel key={on.word} start={on} root={root} blocks={blocks} commit={commit} objectId={obj.id} close={() => setOn(null)} />;
}

function Panel({ start, root, blocks, commit, objectId, close }: { start: Start; root: RefObject<HTMLDivElement | null>; blocks: RefObject<Block[]>; commit: (next: Block[]) => void; objectId: string; close: () => void }) {
  const { word, whole, base, n, places } = start;
  const showToast = useUI((s) => s.showToast);
  const [to, setTo] = useState(word);
  const inTitle = findWords(start.title, [word], whole).length;
  const [title, setTitle] = useState(false);
  const last = useRef(base);
  const input = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);

  const type = (v: string) => {
    // The page became another meanwhile (from another device): that one is kept.
    if (blocks.current !== last.current) return stop();
    setTo(v);
    last.current = v === word ? base : replaceInBlocks(base, word, v, whole).blocks;
    commit(last.current);
  };
  const stop = () => {
    close();
    showToast(tx('頁面有了其他改動，全域編輯已結束'));
  };
  const cancel = () => {
    if (last.current !== base && blocks.current === last.current) commit(base);
    close();
  };
  const done = () => {
    close();
    if (to === word) return;
    if (title && inTitle) {
      void updateObject(objectId, (cur) => {
        const hits = findWords(cur.name, [word], whole);
        return hits.length ? { name: hits.reduceRight((s, h) => s.slice(0, h.from) + to + s.slice(h.to), cur.name).trim() } : null;
      });
    }
    const all = n + (title ? inTitle : 0);
    showToast(to ? tx('已把 {0} 處「{1}」改成「{2}」', all, word, to) : tx('已刪除 {0} 處「{1}」', all, word));
  };
  useBackClose(true, cancel);

  // Going on in the page itself ends it, as it is.
  const doneRef = useRef(done);
  doneRef.current = done;
  useEffect(() => {
    const el = root.current;
    const onFocus = () => doneRef.current();
    el?.addEventListener('focusin', onFocus);
    return () => el?.removeEventListener('focusin', onFocus);
  }, [root]);

  useEffect(() => {
    input.current?.focus({ preventScroll: true });
    input.current?.select();
    // The one selected stays in sight, above the panel (on phones: and the keyboard, once it is up).
    const show = () => {
      const top = box.current?.getBoundingClientRect().top ?? 0;
      const text = start.from.getBoundingClientRect();
      if (top < window.innerHeight / 3 || text.bottom < top - 8) return;
      let el = start.from.parentElement;
      while (el && !(el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY))) el = el.parentElement;
      el?.scrollBy({ top: text.bottom - top + 24, behavior: 'smooth' });
    };
    const timers = [60, 450].map((ms) => window.setTimeout(show, ms));
    return () => timers.forEach(clearTimeout);
  }, [start]);

  // The words it changes, marked on the page: again whenever their text is drawn (that of
  // columns comes a moment after the rest).
  useEffect(() => {
    const el = root.current;
    const registry = typeof CSS !== 'undefined' && 'highlights' in CSS ? CSS.highlights : null;
    if (!el || !registry) return;
    const by = to.length - word.length;
    const mark = () => {
      const ranges = places.flatMap(([id, at]) => {
        const text = el.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(id)}"]`);
        return text && to ? at.flatMap((from, i) => rangeOf(text, [from + i * by, from + i * by + to.length]) ?? []) : [];
      });
      const marks = new Highlight(...ranges);
      marks.priority = 2;
      registry.set('eyes-edit-all', marks);
    };
    mark();
    const mo = new MutationObserver(mark);
    mo.observe(el, { subtree: true, childList: true, characterData: true });
    return () => {
      mo.disconnect();
      registry.delete('eyes-edit-all');
    };
  }, [to, places, word, root]);

  const count = n + (title ? inTitle : 0);
  return createPortal(
    <div
      className="edit-all"
      ref={box}
      role="dialog"
      aria-label={tx('全域編輯')}
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Enter' && e.target === input.current) done();
        else if (e.key === 'Escape') cancel();
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div className="edit-all-head">
        <Icon name="edit" size={14} />
        <span className="grow ellipsis">{tx('全域編輯「{0}」', word)}</span>
        <span className="edit-all-count">{tx('{0} 處', count)}</span>
      </div>
      <div className="edit-all-row">
        <input ref={input} className="input" aria-label={tx('改成')} placeholder={tx('留空就會全部刪除')} value={to} onChange={(e) => type(e.target.value)} />
        <button className="btn small" onClick={cancel}>
          {tx('取消')}
        </button>
        <button className="btn small primary" onClick={done}>
          {tx('完成')}
        </button>
      </div>
      {inTitle > 0 && (
        <label className="check-line">
          <input type="checkbox" checked={title} onChange={(e) => setTitle(e.target.checked)} /> {tx('連頁面標題一起改')}
        </label>
      )}
    </div>,
    document.body,
  );
}
