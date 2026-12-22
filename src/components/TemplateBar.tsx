// The template bar at the top of a new, empty page (like Anytype): start it from
// one of its type's templates, or from a template of another type (which also
// changes its type). Gone once the page has content or a template, or when closed.
import { useState } from 'react';
import type { Block, EyesObject } from '../db/schema';
import { applyTemplate } from '../db/repo';
import { allBlocks } from '../lib/blocks';
import { useSpace } from '../state/space';
import { useUI } from '../state/ui';
import { Emo, Icon } from './common';
import { appChoose } from './dialogs';
import { tx } from '../i18n';

/** Nothing written yet: only empty text lines / headings. */
export function isEmptyPage(blocks: Block[]): boolean {
  return allBlocks(blocks).every((b) => ['text', 'h1', 'h2', 'h3', 'quote'].includes(b.type) && !b.text.trim() && !b.columns);
}

/** Pages whose bar was closed (for this run of the app). */
const closed = new Set<string>();

export function TemplateBar({ obj }: { obj: EyesObject }) {
  const space = useSpace();
  const [, redraw] = useState(0);
  if (closed.has(obj.id) || obj.isTemplate || obj.templateId || obj.isArchived || !isEmptyPage(obj.blocks)) return null;
  const templates = space.all.filter((t) => t.isTemplate && !t.isArchived);
  if (!templates.length) return null;
  const own = templates
    .filter((t) => t.typeId === obj.typeId)
    .sort((a, b) => Number(b.relations.__defaultTemplate === true) - Number(a.relations.__defaultTemplate === true) || a.createdAt - b.createdAt);
  const others = templates.filter((t) => t.typeId !== obj.typeId);
  const typeName = (t: EyesObject) => space.typeOf(t)?.name ?? '';
  const use = async (t: EyesObject) => {
    await applyTemplate(obj.id, t.id);
    useUI.getState().showToast(tx('已套用範本「{0}」', t.name || '未命名範本'));
  };
  return (
    <div className="template-bar" role="group" aria-label={tx('選擇範本')}>
      <span className="template-bar-label">{tx('選擇範本')}</span>
      <div className="template-bar-list">
        {own.map((t) => (
          <button key={t.id} className="template-chip" onClick={() => void use(t)}>
            <Emo e={t.icon || '📄'} />
            <span className="ellipsis">{t.name || tx('未命名範本')}</span>
            {t.relations.__defaultTemplate === true && <span className="muted small">{tx('預設')}</span>}
          </button>
        ))}
        {others.length > 0 && (
          <button
            className="template-chip more"
            onClick={async () => {
              const pick = await appChoose(
                tx('其他類型的範本'),
                others
                  .sort((a, b) => typeName(a).localeCompare(typeName(b)) || (a.name || '').localeCompare(b.name || ''))
                  .map((t) => ({ value: t.id, label: t.name || tx('未命名範本'), icon: t.icon || '📄', hint: typeName(t) })),
                tx('套用後，這個頁面會變成該範本的類型。'),
              );
              const t = others.find((x) => x.id === pick);
              if (t) await use(t);
            }}
          >
            {own.length ? tx('其他範本…') : tx('從範本開始…')}
          </button>
        )}
      </div>
      <button
        className="icon-btn"
        aria-label={tx('不用範本')}
        title={tx('不用範本')}
        onClick={() => {
          closed.add(obj.id);
          redraw((n) => n + 1);
        }}
      >
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}
