// 字數: how much is written on a page, asked for in its ⋯ menu.
import { useMemo } from 'react';
import { create } from 'zustand';
import type { EyesObject } from '../db/schema';
import { countText } from '../lib/words';
import { useSpace } from '../state/space';
import { Modal } from './common';
import { lang, tx } from '../i18n';

const useWordCount = create<{ objectId: string | null }>(() => ({ objectId: null }));
export const openWordCount = (objectId: string) => useWordCount.setState({ objectId });

/** Rendered once by the app shell. */
export function WordCountHost() {
  const obj = useSpace().objects.get(useWordCount((s) => s.objectId) ?? '');
  return obj ? <WordCount obj={obj} /> : null;
}

function WordCount({ obj }: { obj: EyesObject }) {
  const n = useMemo(() => countText(obj.blocks), [obj.blocks]);
  const rows = [
    [tx('字數'), n.words],
    [tx('字元數（不含空格）'), n.chars],
    [tx('段落數'), n.paragraphs],
  ] as const;
  return (
    <Modal title={tx('字數')} onClose={() => useWordCount.setState({ objectId: null })}>
      <dl className="word-count">
        {rows.map(([name, value]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{value.toLocaleString(lang === 'en' ? 'en-US' : 'zh-TW')}</dd>
          </div>
        ))}
      </dl>
      <p className="muted small">{tx('中文按字算，英文按單字算，標點只算在字元數裡。頁面標題和連結到的頁面不計算在內。')}</p>
    </Modal>
  );
}
