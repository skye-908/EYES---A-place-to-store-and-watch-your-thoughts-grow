// On a new, empty page (like Anytype): how many templates there are, and a tap opens the
// sheet to start from one (a template of another type also changes the page's type).
// Gone once the page has content or a template, or when closed.
import { useState } from 'react';
import type { Block, EyesObject } from '../db/schema';
import { applyTemplate } from '../db/repo';
import { allBlocks } from '../lib/blocks';
import { useSpace } from '../state/space';
import { useUI } from '../state/ui';
import { Icon } from './common';
import { chooseTemplate, templateGroups } from './TemplateSheet';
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
  const groups = templateGroups([...space.types.values()], space.all, obj.typeId);
  const count = groups.reduce((n, g) => n + g.templates.length, 0);
  if (!count) return null;
  const close = () => {
    closed.add(obj.id);
    redraw((n) => n + 1);
  };
  const choose = async () => {
    const pick = await chooseTemplate(groups);
    if (!pick) return;
    const t = pick.templateId ? space.objects.get(pick.templateId) : undefined;
    if (!t) return close();
    await applyTemplate(obj.id, t.id);
    useUI.getState().showToast(tx('已套用範本「{0}」', t.name || tx('未命名範本')));
  };
  return (
    <div className="template-bar" role="group" aria-label={tx('選擇範本')}>
      <button className="template-bar-open" onClick={() => void choose()}>
        {tx('選擇範本')}
        <span className="template-bar-count">{count}</span>
      </button>
      <button className="icon-btn" aria-label={tx('不用範本')} title={tx('不用範本')} onClick={close}>
        <Icon name="close" size={16} />
      </button>
    </div>
  );
}
