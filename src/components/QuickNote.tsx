// 快速記錄: the small window the shortcut brings (src-tauri/src/quick.rs). What is written
// becomes a page in the space that is open in EYES. Put away, it keeps what is not saved yet.
import { useLiveQuery } from 'dexie-react-hooks';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { db } from '../db/db';
import { createQuick } from '../db/shared';
import { hear } from '../lib/desk';
import { quick } from '../lib/quick';
import { useLooks } from '../state/looks';
import { rereadUI, useUI } from '../state/ui';
import { Icon } from './common';
import { tx } from '../i18n';

const DRAFT = 'eyes.quickDraft';
const draft = () => {
  try {
    return localStorage.getItem(DRAFT) ?? '';
  } catch {
    return '';
  }
};
const keep = (text: string) => {
  try {
    if (text) localStorage.setItem(DRAFT, text);
    else localStorage.removeItem(DRAFT);
  } catch {
    /* private mode */
  }
};

export function QuickNote() {
  useLooks();
  const spaceId = useUI((s) => s.spaceId);
  const space = useLiveQuery(async () => (spaceId ? await db.spaces.get(spaceId) : undefined), [spaceId]);
  const [text, setText] = useState(draft);
  const [pictures, setPictures] = useState<File[]>([]);
  const [state, setState] = useState<'' | 'saving' | 'saved' | 'failed'>('');
  const field = useRef<HTMLTextAreaElement>(null);
  const full = !!text.trim() || pictures.length > 0;

  useEffect(
    () =>
      hear<null>('quick-show', () => {
        rereadUI();
        setState('');
        field.current?.focus();
      }),
    [],
  );

  const save = useCallback(
    async (open = false) => {
      if (!full || !space || state === 'saving') return;
      setState('saving');
      try {
        const page = await createQuick(space.id, text, pictures);
        setText('');
        keep('');
        setPictures([]);
        setState('saved');
        if (open) await quick('go', { to: { id: page.id, spaceId: space.id } });
        // (Long enough to be read.)
        else setTimeout(() => void quick('close'), 650);
      } catch {
        setState('failed');
      }
    },
    [full, space, text, pictures, state],
  );

  const add = (list: FileList | null | undefined) => {
    const images = [...(list ?? [])].filter((f) => f.type.startsWith('image/'));
    if (images.length) setPictures((p) => [...p, ...images]);
    return images.length > 0;
  };

  return (
    <div
      className="quick-note"
      onKeyDown={(e) => {
        if (e.nativeEvent.isComposing) return;
        if (e.key === 'Escape') void quick('close');
        else if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          void save(e.shiftKey);
        }
      }}
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        if (add(e.dataTransfer.files)) e.preventDefault();
      }}
    >
      <header data-tauri-drag-region>
        <h1 data-tauri-drag-region>{tx('快速記錄')}</h1>
        <span className="muted small ellipsis grow" data-tauri-drag-region>
          {space?.name}
        </span>
        <button className="icon-btn small" aria-label={tx('關閉')} title="Esc" onClick={() => void quick('close')}>
          <Icon name="close" size={15} />
        </button>
      </header>
      <textarea
        ref={field}
        autoFocus
        aria-label={tx('快速記錄')}
        placeholder={tx('第一行是標題。也可以貼上圖片或連結。')}
        value={text}
        onChange={(e) => {
          setText(e.target.value);
          keep(e.target.value);
          setState('');
        }}
        onPaste={(e) => {
          if (add(e.clipboardData.files)) e.preventDefault();
        }}
      />
      {pictures.length > 0 && (
        <div className="quick-pictures">
          {pictures.map((f, i) => (
            <Picture key={i} file={f} onRemove={() => setPictures((p) => p.filter((_, j) => j !== i))} />
          ))}
        </div>
      )}
      <footer>
        <span className="muted small grow" role="status">
          {state === 'saved' ? tx('已存到「已分享項目」') : state === 'failed' ? tx('沒有存成功，請再試一次') : tx('Ctrl Enter 儲存，Esc 先收起來')}
        </span>
        <button className="btn small ghost" disabled={!full || !space || state === 'saving'} title="Ctrl Shift Enter" onClick={() => void save(true)}>
          {tx('儲存並打開')}
        </button>
        <button className="btn small primary" disabled={!full || !space || state === 'saving'} onClick={() => void save()}>
          {tx('儲存')}
        </button>
      </footer>
    </div>
  );
}

function Picture({ file, onRemove }: { file: File; onRemove: () => void }) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  return (
    <button aria-label={tx('移除圖片')} title={tx('移除圖片')} onClick={onRemove}>
      <img src={url} alt="" />
      <Icon name="close" size={12} />
    </button>
  );
}
