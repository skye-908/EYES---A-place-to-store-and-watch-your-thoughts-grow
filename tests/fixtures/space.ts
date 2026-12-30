// A made-up space with some of everything, for the exports.
import type { Block, EyesObject, Relation } from '../../src/db/schema';
import { buildRelations, buildTypes, relId, typeId } from '../../src/db/seed';
import type { SpaceData } from '../../src/lib/exportData';

const T = Date.UTC(2026, 0, 2, 3, 4);
const S = 'sp_made';
const b = (id: string, type: Block['type'], text = '', more: Partial<Block> = {}): Block => ({ id, type, text, ...more });

export function madeSpace(): SpaceData {
  const types = buildTypes(S, T);
  const relations = buildRelations(S, T);
  const rel = (key: string, name: string, format: Relation['format'], options: Relation['options'] = []): Relation => ({ id: relId(S, key), spaceId: S, key, name, format, options, createdAt: T, updatedAt: T });
  relations.push(
    rel('side', '陣營', 'select', [{ id: 'opt_a', label: '守望', color: 'blue' }, { id: 'opt_b', label: '旅人', color: 'red' }]),
    rel('marks', '特徵', 'tag', [{ id: 'opt_c', label: '劍', color: 'grey' }, { id: 'opt_d', label: '主角', color: 'pink' }]),
    rel('born', '生日', 'date'),
    rel('friend', '搭檔', 'object'),
    rel('power', '力量', 'progress'),
    rel('__shared', '內部', 'text'),
  );
  const hero = { id: typeId(S, 'hero'), spaceId: S, name: '角色', pluralName: '角色們', icon: '🗡️', layout: 'basic' as const, relationKeys: ['side', 'marks', 'born', 'friend', 'power'], createdAt: T, updatedAt: T };
  types.push(hero);
  const o = (id: string, type: string, name: string, blocks: Block[], more: Partial<EyesObject> = {}): EyesObject => ({
    id, spaceId: S, typeId: typeId(S, type), name, icon: '', cover: '', description: '', blocks, relations: {}, extraRelationKeys: [], featuredKeys: ['type'],
    isFavorite: false, isArchived: false, links: [], createdAt: T, updatedAt: T, lastOpenedAt: T, ...more,
  });
  const objects = [
    o('home', 'page', '', [b('h1', 'recent'), b('h2', 'text')], { isHome: true }),
    o('world', 'page', '世界觀', [
      b('w1', 'text', '從 <b>這裡 </b>開始，見 <span data-mention="city" contenteditable="false">霧港</span>。<span data-color="red">紅<i>字</i></span> <a href="https://example.org/a">外</a> <u>線</u> 3 * 4 &amp; <code>x</code>', { color: 'blue' }),
      b('w2', 'h2', '第一章', { bg: 'yellow', align: 'center' }),
      b('w3', 'bullet', '甲'),
      b('w4', 'bullet', '甲之一', { indent: 1 }),
      b('w5', 'text', '說明', { indent: 2 }),
      b('w6', 'numbered', '先'),
      b('w7', 'numbered', '後'),
      b('w8', 'todo', '寫大綱', { checked: true }),
      b('w9', 'toggle', '秘密'),
      b('w10', 'text', '藏起來', { indent: 1 }),
      b('w11', 'quote', '一<br>二'),
      b('w12', 'callout', '注意', { icon: '⚠️' }),
      b('w13', 'code', 'a &lt; b\nc', { lang: 'python' }),
      b('w14', 'divider'),
      b('w15', 'file', '地圖', { fileId: 'f1', processor: 'image', width: 50 }),
      b('w16', 'table', '', { rows: [['名', '值'], ['A', '<b>1</b>']], headerRow: true }),
      b('w17', 'columns', '', { columns: [[b('c1', 'text', '左')], [b('c2', 'text', '右')]], widths: [0.25, 0.75] }),
      b('w18', 'latex', 'x^2'),
      b('w19', 'bookmark', '範例', { url: 'https://example.org/b' }),
      b('w20', 'embed', '', { url: 'https://www.youtube.com/watch?v=abcdefghijk', processor: 'youtube' }),
      b('w21', 'link', '', { targetId: 'city' }),
      b('w22', 'set', '', { targetId: 'heroes', views: [{ id: 'v9', name: '守望', type: 'gallery', showCover: true, filters: [{ id: 'f9', key: 'side', op: 'eq', value: 'opt_a' }], sorts: [{ key: 'born', dir: 'desc' }], columns: ['side'], limit: 5 }], activeViewId: 'v9' }),
      b('w23', 'toc'),
      b('w24', 'link', '', { targetId: 'gone' }),
    ], { icon: '🌍', cover: 'gradient:sea', description: '一段描述', isFavorite: true }),
    o('city', 'page', '霧港: 海/邊', [b('x1', 'text', '回到 <span data-mention="world" contenteditable="false">世界觀</span>')], { cover: 'file:f1' }),
    o('heroes', 'set', '角色', [], { setOf: [hero.id], views: [{ id: 'v1', name: '表格', type: 'grid', filters: [], sorts: [], columns: ['side', 'marks'] }], activeViewId: 'v1' }),
    o('lin', 'hero', '林默', [b('l1', 'text', '沉默'), b('l2', 'relation', '', { relationKey: 'side' })], { templateId: 'tpl', relations: { side: 'opt_a', marks: ['opt_d', 'opt_c'], born: new Date(2000, 5, 3).getTime(), friend: ['yu'], power: 24, __x: 'y' }, featuredKeys: ['type', 'side'] }),
    o('yu', 'hero', '雨森', [b('y1', 'text', '')], { relations: { side: 'opt_b' } }),
    o('tpl', 'hero', '角色卡', [b('t1', 'h2', '外貌')], { isTemplate: true, relations: { __defaultTemplate: true } }),
    o('picks', 'collection', '精選', [], { items: ['yu', 'city'], views: [{ id: 'v2', name: '清單', type: 'list', filters: [], sorts: [], columns: ['type'] }], activeViewId: 'v2' }),
    o('todo1', 'task', '買紙', [b('k1', 'text', '')], { relations: { done: true } }),
  ];
  return {
    space: { id: S, name: '我的世界', icon: '', createdAt: T, updatedAt: T },
    types,
    relations,
    objects,
    widgets: [
      { id: 'wa', spaceId: S, kind: 'object', targetId: 'world', layout: 'tree', limit: 6, order: 0, updatedAt: T },
      { id: 'wb', spaceId: S, kind: 'type', targetId: hero.id, layout: 'compact', limit: 8, order: 1, updatedAt: T },
      { id: 'wc', spaceId: S, kind: 'recent', layout: 'list', limit: 6, order: 2, updatedAt: T },
    ],
    files: [{ id: 'f1', spaceId: S, name: '地圖 一.png', mime: 'image/png', size: 3, createdAt: T, updatedAt: T }],
  };
}
