// Choosing a template for a new object (like Anytype): a sheet from the bottom with
// a card per template showing a preview of its first lines, and 空白 first.
import { useEffect } from 'react';
import { create } from 'zustand';
import type { Block, EyesObject } from '../db/schema';
import { htmlToText } from '../lib/sanitize';
import { useBackClose } from '../state/backClose';
import { tx } from '../i18n';
import { Emo, EmoText } from './common';

interface Ask {
  templates: EyesObject[];
  typeName: string;
  resolve: (v: string | null) => void;
}
const useSheet = create<{ ask: Ask | null }>(() => ({ ask: null }));

/** The template chosen: its id, '__blank' for none, null when closed. */
export function chooseTemplate(templates: EyesObject[], typeName: string): Promise<string | null> {
  return new Promise((resolve) => useSheet.setState({ ask: { templates, typeName, resolve } }));
}

const LINES = 7;

/** A template's first lines, drawn small, as in the page. */
function Preview({ blocks }: { blocks: Block[] }) {
  const lines: { type: string; text: string }[] = [];
  const walk = (list: Block[]) => {
    for (const b of list) {
      if (lines.length >= LINES) return;
      if (b.columns) b.columns.forEach(walk);
      else if (b.type === 'divider') lines.push({ type: 'divider', text: '' });
      else if (b.type === 'relation' || b.type === 'link' || b.type === 'set') lines.push({ type: 'object', text: '' });
      else {
        const t = htmlToText(b.text).trim();
        if (t || ['todo', 'bullet', 'numbered'].includes(b.type)) lines.push({ type: b.type, text: t });
      }
    }
  };
  walk(blocks);
  if (!lines.length) return <div className="tpl-preview empty">{tx('（空白頁面）')}</div>;
  return (
    <div className="tpl-preview" aria-hidden="true">
      {lines.map((l, i) => (
        <div key={i} className={`tpl-line t-${l.type}`}>
          {l.type === 'todo' && <span className="tpl-box" />}
          {l.type === 'bullet' && <span className="tpl-dot">•</span>}
          {l.text}
        </div>
      ))}
    </div>
  );
}

export function TemplateSheet() {
  const ask = useSheet((s) => s.ask);
  const done = (v: string | null) => {
    if (!ask) return;
    useSheet.setState({ ask: null });
    ask.resolve(v);
  };
  useBackClose(!!ask, () => done(null));
  useEffect(() => {
    if (!ask) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && done(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });
  if (!ask) return null;
  return (
    <div className="sheet-backdrop" onClick={() => done(null)}>
      <div className="tpl-sheet" role="alertdialog" aria-label={tx('選擇範本')} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        <div className="tpl-sheet-head">
          <h2>{tx('選擇範本')}</h2>
          <span className="muted small">{ask.typeName}</span>
        </div>
        <div className="tpl-cards" role="listbox" aria-label={tx('選擇範本')}>
          <button className="tpl-card" role="option" aria-selected={false} aria-label={tx('空白')} onClick={() => done('__blank')}>
            <div className="tpl-preview empty">
              <Emo e="▫️" />
            </div>
            <div className="tpl-card-name">{tx('空白')}</div>
          </button>
          {ask.templates.map((t) => {
            const isDefault = t.relations.__defaultTemplate === true;
            const name = t.name || tx('未命名範本');
            return (
              <button key={t.id} className={`tpl-card ${isDefault ? 'default' : ''}`} role="option" aria-selected={false} aria-label={name} onClick={() => done(t.id)}>
                <Preview blocks={t.blocks} />
                <div className="tpl-card-name">
                  <EmoText text={`${t.icon || '📄'} ${name}`} />
                </div>
                {isDefault && <span className="tpl-card-badge">{tx('預設')}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
