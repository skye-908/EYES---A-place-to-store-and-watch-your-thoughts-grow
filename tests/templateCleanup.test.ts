import { describe, expect, it } from 'vitest';
import { removeTemplateCopies } from '../src/lib/templateCleanup';
import type { Block } from '../src/db/schema';

const h = (id: string, text: string, tpl?: string): Block => ({ id, type: 'h3', text, ...(tpl ? { tpl } : {}) });
const p = (id: string, text: string): Block => ({ id, type: 'text', text });
const template = [h('a', '普通攻擊'), h('b', '異能力技能'), h('c', 'Reaction Burst')];
const texts = (list: Block[]): string[] => list.flatMap((b) => (b.columns ? [`[${b.columns.map((c) => texts(c).join('|')).join(' ‖ ')}]`] : [b.text]));

describe('one-time repair of template copies', () => {
  it('takes out the copies (in columns too) and unwraps what is left, keeping the text written', () => {
    const page: Block[] = [
      h('pa', '普通攻擊', 'a'),
      p('t1', '近身連擊'),
      h('pb', '異能力技能', 'b'),
      p('t2', '【結晶之軀·護盾】'),
      { id: 'cols1', type: 'columns', text: '', columns: [[h('c1', 'Reaction Burst', 'c'), p('t3', '【邊疆防衛】')], [h('c2', 'Reaction Burst', 'c')]] },
      { id: 'cols2', type: 'columns', text: '', columns: [[h('c3', 'Reaction Burst', 'c')], []] },
      h('c4', 'Reaction Burst', 'c'),
    ];
    const r = removeTemplateCopies(page, template);
    expect(r.removed).toBe(3);
    expect(texts(r.blocks)).toEqual(['普通攻擊', '近身連擊', '異能力技能', '【結晶之軀·護盾】', 'Reaction Burst', '【邊疆防衛】']);
  });

  it('keeps an edited heading and drops the untouched copy', () => {
    const page = [h('pa', '普通攻擊', 'a'), h('c1', 'Reaction Burst：裂地衝擊', 'c'), p('t', '說明'), h('c2', 'Reaction Burst', 'c')];
    const r = removeTemplateCopies(page, template);
    expect(texts(r.blocks)).toEqual(['普通攻擊', 'Reaction Burst：裂地衝擊', '說明']);
  });

  it('keeps a heading duplicated on purpose that has text under it', () => {
    const page = [h('c1', 'Reaction Burst', 'c'), p('t1', '第一招'), h('c2', 'Reaction Burst', 'c'), p('t2', '第二招')];
    expect(removeTemplateCopies(page, template).removed).toBe(0);
  });

  it('changes nothing in a page without copies', () => {
    const page = [h('pa', '普通攻擊', 'a'), p('t1', '內文'), h('pb', '異能力技能', 'b')];
    const r = removeTemplateCopies(page, template);
    expect(r.removed).toBe(0);
    expect(r.blocks).toBe(page);
  });
});
