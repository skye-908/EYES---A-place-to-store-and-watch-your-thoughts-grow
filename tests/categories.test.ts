import { describe, expect, it } from 'vitest';
import type { Block, EyesObject, Widget } from '../src/db/schema';
import { sidebarCategories } from '../src/lib/categories';

const obj = (id: string, p: Partial<EyesObject> = {}): EyesObject =>
  ({ id, spaceId: 's', typeId: 't', name: id, blocks: [], relations: {}, links: [], isFavorite: false, isArchived: false, createdAt: 0, updatedAt: 0, lastOpenedAt: 0, ...p }) as EyesObject;
const link = (targetId: string): Block => ({ id: `b-${targetId}`, type: 'link', text: '', targetId }) as Block;
const widget = (targetId: string, order = 0): Widget => ({ id: `w-${targetId}`, spaceId: 's', kind: 'object', targetId, layout: 'tree', limit: 6, order, updatedAt: 0 });

describe('sidebarCategories', () => {
  // Sidebar 「書庫」 › 「第六卷」; the 第六卷 page shows 條目補全, whose inline collection 條目一覽 holds 茶點室.
  const all = [
    obj('書庫', { blocks: [link('第五卷'), link('第六卷')] }),
    obj('第五卷'),
    obj('第六卷', { blocks: [link('條目補全')] }),
    obj('條目補全', { blocks: [link('條目一覽')] }),
    obj('條目一覽', { items: ['茶點室', '走廊'] }),
    obj('茶點室'),
    obj('走廊'),
    obj('提到走廊', { links: ['第五卷'] }),
    obj('孤島'),
  ];
  it('files an object under the page right below the sidebar entry', () => {
    const c = sidebarCategories([widget('書庫')], all);
    expect(c.get('茶點室')).toMatchObject({ id: '第六卷', rootId: '書庫' });
    expect(c.get('條目一覽')?.id).toBe('第六卷');
    expect(c.get('第五卷')?.id).toBe('第五卷');
    expect(c.get('書庫')?.id).toBe('書庫');
  });
  it('takes a mentioned object’s category from what links to it, and leaves the rest out', () => {
    const extra = [...all, obj('只被提到'), obj('第五卷x')];
    extra[1] = obj('第五卷', { links: ['只被提到'] });
    const c = sidebarCategories([widget('書庫')], extra, ['只被提到', '孤島']);
    expect(c.get('只被提到')?.id).toBe('第五卷');
    expect(c.has('孤島')).toBe(false);
  });
});
