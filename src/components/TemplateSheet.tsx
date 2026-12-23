// Choosing a template for a new object, after Anytype's own: a sheet from the bottom with
// the object's type on top (a chip per type that has templates) and its templates below,
// each a small page (cover, icon, title, first lines), 空白 first.
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import type { Block, EyesObject, Id, ObjectType } from '../db/schema';
import { htmlToText } from '../lib/sanitize';
import { useBackClose } from '../state/backClose';
import { tx } from '../i18n';
import { Cover, Emo } from './common';

export interface TemplateGroup {
  type: ObjectType;
  templates: EyesObject[];
}
export interface TemplatePick {
  typeId: Id;
  /** null: a blank object. */
  templateId: Id | null;
}
interface Ask {
  groups: TemplateGroup[];
  resolve: (v: TemplatePick | null) => void;
}
const useSheet = create<{ ask: Ask | null }>(() => ({ ask: null }));

/** The type itself first, then every other type that has templates; defaults first in each. */
export function templateGroups(types: ObjectType[], objects: EyesObject[], typeId: Id): TemplateGroup[] {
  const isDefault = (t: EyesObject) => Number(t.relations.__defaultTemplate === true);
  return types
    .map((type) => ({
      type,
      templates: objects
        .filter((o) => o.typeId === type.id && o.isTemplate && !o.isArchived && !o.deletedAt)
        .sort((a, b) => isDefault(b) - isDefault(a) || a.createdAt - b.createdAt),
    }))
    .filter((g) => g.type.id === typeId || g.templates.length)
    .sort((a, b) => Number(b.type.id === typeId) - Number(a.type.id === typeId) || a.type.name.localeCompare(b.type.name));
}

/** What was chosen, or null when closed. */
export function chooseTemplate(groups: TemplateGroup[]): Promise<TemplatePick | null> {
  return new Promise((resolve) => useSheet.setState({ ask: { groups, resolve } }));
}

const LINES = 9;

/** A template's first lines, drawn small, as in the page. */
function Lines({ blocks }: { blocks: Block[] }) {
  const lines: { type: string; text: string }[] = [];
  const walk = (list: Block[]) => {
    for (const b of list) {
      if (lines.length >= LINES) return;
      if (b.columns) b.columns.forEach(walk);
      else if (b.type === 'divider') lines.push({ type: 'divider', text: '' });
      else if (b.type === 'relation' || b.type === 'link' || b.type === 'set') lines.push({ type: 'object', text: '' });
      else {
        const t = htmlToText(b.text).trim();
        if (t) lines.push({ type: b.type, text: t });
      }
    }
  };
  walk(blocks);
  return (
    <>
      {lines.map((l, i) => (
        <span key={i} className={`tpl-line t-${l.type}`}>
          {l.type === 'todo' && <span className="tpl-box" />}
          {l.type === 'bullet' && <span className="tpl-dot">•</span>}
          {l.text}
        </span>
      ))}
    </>
  );
}

export function TemplateSheet() {
  const ask = useSheet((s) => s.ask);
  const [picked, setPicked] = useState<Id | null>(null);
  const done = (v: TemplatePick | null) => {
    if (!ask) return;
    useSheet.setState({ ask: null });
    setPicked(null);
    ask.resolve(v);
  };
  useBackClose(!!ask, () => done(null));
  useEffect(() => {
    if (!ask) return;
    (document.activeElement as HTMLElement | null)?.blur(); // the keyboard makes room for the sheet
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && done(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask]);
  if (!ask) return null;
  // First shown: the type asked for, or (it has no templates) the first that has some.
  const group = ask.groups.find((g) => g.type.id === picked) ?? ask.groups.find((g) => g.templates.length) ?? ask.groups[0];
  return (
    <div className="sheet-backdrop" onClick={() => done(null)}>
      <div className="tpl-sheet" role="alertdialog" aria-label={tx('選擇範本')} onClick={(e) => e.stopPropagation()}>
        <div className="sheet-grip" />
        {ask.groups.length > 1 && (
          <>
            <h2 className="tpl-head">{tx('物件類型')}</h2>
            <div className="tpl-types" role="group" aria-label={tx('物件類型')}>
              {ask.groups.map((g) => (
                <button key={g.type.id} className={`tpl-type ${g === group ? 'on' : ''}`} aria-pressed={g === group} onClick={() => setPicked(g.type.id)}>
                  <Emo e={g.type.icon} />
                  {g.type.name}
                </button>
              ))}
            </div>
          </>
        )}
        <h2 className="tpl-head">{tx('範本')}</h2>
        <div className="tpl-cards" role="listbox" aria-label={tx('選擇範本')} key={group.type.id}>
          <button className="tpl-card" role="option" aria-selected={false} aria-label={tx('空白')} onClick={() => done({ typeId: group.type.id, templateId: null })}>
            <span className="tpl-body">
              <span className="tpl-title">{tx('空白')}</span>
            </span>
          </button>
          {group.templates.map((t) => {
            const isDefault = t.relations.__defaultTemplate === true;
            const name = t.name || tx('未命名範本');
            return (
              <button key={t.id} className={`tpl-card ${t.cover ? 'has-cover' : ''}`} role="option" aria-selected={false} aria-label={name} onClick={() => done({ typeId: group.type.id, templateId: t.id })}>
                {t.cover && <Cover className="tpl-cover" cover={t.cover} />}
                <span className="tpl-body">
                  {t.icon && (
                    <span className="tpl-icon">
                      <Emo e={t.icon} />
                    </span>
                  )}
                  <span className="tpl-title">{name}</span>
                  <Lines blocks={t.blocks} />
                </span>
                {isDefault && <span className="tpl-badge">{tx('預設')}</span>}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
