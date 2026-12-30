import { newId, now } from '../lib/id';
import { emptyMap, mapFields } from '../lib/map';
import type { Block, EyesObject, ObjectType, Relation, RelationFormat, SelectOption, Space, View, Widget } from './schema';
import { tx } from '../i18n';

export const relId = (spaceId: string, key: string) => `${spaceId}:${key}`;
export const typeId = (spaceId: string, key: string) => `${spaceId}:type:${key}`;

type RelSeed = {
  key: string;
  name: string;
  format: RelationFormat;
  readonly?: boolean;
  options?: [string, SelectOption['color']][];
  objectTypes?: string[];
};

export const SYSTEM_RELATIONS: RelSeed[] = [
  { key: 'name', name: tx('名稱'), format: 'text', readonly: true },
  { key: 'type', name: tx('類型'), format: 'object', readonly: true },
  { key: 'description', name: tx('描述'), format: 'text', readonly: true },
  { key: 'createdAt', name: tx('建立日期'), format: 'date', readonly: true },
  { key: 'updatedAt', name: tx('修改日期'), format: 'date', readonly: true },
  { key: 'lastOpenedAt', name: tx('最後開啟'), format: 'date', readonly: true },
  { key: 'links', name: tx('連結到'), format: 'object', readonly: true },
  { key: 'backlinks', name: tx('反向連結'), format: 'object', readonly: true },
  { key: 'done', name: tx('完成'), format: 'checkbox' },
  {
    key: 'status',
    name: tx('狀態'),
    format: 'select',
    options: [
      [tx('待辦'), 'grey'],
      [tx('進行中'), 'blue'],
      [tx('完成'), 'teal'],
    ],
  },
  {
    key: 'priority',
    name: tx('優先度'),
    format: 'select',
    options: [
      [tx('高'), 'red'],
      [tx('中'), 'orange'],
      [tx('低'), 'lime'],
    ],
  },
  { key: 'tag', name: tx('標籤'), format: 'tag', options: [] },
  { key: 'dueDate', name: tx('截止日期'), format: 'date' },
  { key: 'url', name: tx('網址'), format: 'url' },
  { key: 'email', name: tx('電子郵件'), format: 'email' },
  { key: 'phone', name: tx('電話'), format: 'phone' },
  { key: 'assignee', name: tx('負責人'), format: 'object', objectTypes: ['person'] },
];

type TypeSeed = Pick<ObjectType, 'name' | 'pluralName' | 'icon' | 'layout' | 'relationKeys'> & { key: string };

export const SYSTEM_TYPES: TypeSeed[] = [
  { key: 'page', name: tx('頁面'), pluralName: tx('頁面'), icon: '📄', layout: 'basic', relationKeys: ['tag'] },
  { key: 'note', name: tx('筆記'), pluralName: tx('筆記'), icon: '🗒️', layout: 'note', relationKeys: ['tag'] },
  {
    key: 'task',
    name: tx('任務'),
    pluralName: tx('任務'),
    icon: '☑️',
    layout: 'todo',
    relationKeys: ['done', 'status', 'priority', 'dueDate', 'assignee', 'tag'],
  },
  { key: 'person', name: tx('人物'), pluralName: tx('人物'), icon: '👤', layout: 'profile', relationKeys: ['email', 'phone', 'tag'] },
  { key: 'bookmark', name: tx('書籤'), pluralName: tx('書籤'), icon: '🔖', layout: 'basic', relationKeys: ['url', 'tag'] },
  { key: 'set', name: tx('集合查詢'), pluralName: tx('集合查詢'), icon: '🔎', layout: 'set', relationKeys: [] },
  { key: 'collection', name: tx('收藏集'), pluralName: tx('收藏集'), icon: '🗂️', layout: 'collection', relationKeys: [] },
  { key: 'map', name: tx('地圖'), pluralName: tx('地圖'), icon: '🗺️', layout: 'map', relationKeys: ['tag'] },
];

export function buildRelations(spaceId: string, t: number): Relation[] {
  return SYSTEM_RELATIONS.map((r, i) => ({
    id: relId(spaceId, r.key),
    spaceId,
    key: r.key,
    name: r.name,
    format: r.format,
    readonly: r.readonly,
    system: true,
    options: (r.options ?? []).map(([label, color]) => ({ id: newId('opt'), label, color })),
    objectTypes: r.objectTypes?.map((k) => typeId(spaceId, k)),
    createdAt: t + i,
    updatedAt: t,
  }));
}

export function buildTypes(spaceId: string, t: number): ObjectType[] {
  return SYSTEM_TYPES.map((s, i) => ({
    id: typeId(spaceId, s.key),
    spaceId,
    name: s.name,
    pluralName: s.pluralName,
    icon: s.icon,
    layout: s.layout,
    relationKeys: [...s.relationKeys],
    system: true,
    // Distinct creation times keep the built-in order stable in lists.
    createdAt: t + i,
    updatedAt: t,
  }));
}

export function defaultView(type: View['type'] = 'grid', columns: string[] = ['type', 'updatedAt']): View {
  return { id: newId('view'), name: viewName(type), type, filters: [], sorts: [{ key: 'updatedAt', dir: 'desc' }], columns };
}

export function viewName(type: View['type']): string {
  return { grid: tx('表格'), list: tx('清單'), gallery: tx('圖庫'), kanban: tx('看板') }[type];
}

export function blankObject(spaceId: string, type: ObjectType, t = now()): EyesObject {
  const base: EyesObject = {
    id: newId('obj'),
    spaceId,
    typeId: type.id,
    name: '',
    icon: '',
    cover: '',
    description: '',
    blocks: [{ id: newId('b'), type: 'text', text: '' }],
    relations: {},
    extraRelationKeys: [],
    featuredKeys: ['type'],
    isFavorite: false,
    isArchived: false,
    links: [],
    createdAt: t,
    updatedAt: t,
    lastOpenedAt: t,
  };
  if (type.layout === 'set') {
    base.setOf = [];
    base.views = [defaultView('grid')];
    base.activeViewId = base.views[0].id;
    base.blocks = [];
  } else if (type.layout === 'collection') {
    base.items = [];
    base.views = [defaultView('list')];
    base.activeViewId = base.views[0].id;
    base.blocks = [];
  } else if (type.layout === 'todo') {
    base.relations.done = false;
  } else if (type.layout === 'map') {
    Object.assign(base, mapFields(emptyMap()));
  }
  return base;
}

export function defaultWidgets(spaceId: string, t: number): Widget[] {
  return (['favorites', 'sets', 'recent'] as const).map((kind, order) => ({
    id: newId('w'),
    spaceId,
    kind,
    layout: kind === 'recent' ? 'compact' : 'list',
    limit: 6,
    order,
    updatedAt: t,
  }));
}

const p = (text: string, type: Block['type'] = 'text', extra: Partial<Block> = {}): Block => ({
  id: newId('b'),
  type,
  text,
  ...extra,
});

/** Build a fresh space with system types, relations, widgets and a welcome page. */
export function buildSpace(name: string, icon: string, withSamples: boolean) {
  const t = now();
  const space: Space = { id: newId('sp'), name, icon, createdAt: t, updatedAt: t };
  const types = buildTypes(space.id, t);
  const relations = buildRelations(space.id, t);
  const widgets = defaultWidgets(space.id, t);
  const objects: EyesObject[] = [];
  const T = (key: string) => types.find((x) => x.id === typeId(space.id, key))!;
  const optionId = (key: string, label: string) =>
    relations.find((r) => r.key === key)!.options.find((o) => o.label === label)!.id;

  if (withSamples) {
    const taskSet = blankObject(space.id, T('set'), t);
    taskSet.name = tx('我的任務');
    taskSet.icon = '🎯';
    taskSet.setOf = [T('task').id];
    taskSet.isFavorite = true;
    const board: View = {
      id: newId('view'),
      name: tx('看板'),
      type: 'kanban',
      filters: [],
      sorts: [{ key: 'priority', dir: 'asc' }],
      columns: ['priority', 'dueDate'],
      groupBy: 'status',
    };
    const table: View = { ...defaultView('grid', ['status', 'priority', 'dueDate', 'done']), name: tx('全部任務') };
    taskSet.views = [board, table];
    taskSet.activeViewId = board.id;

    const tasks: [string, string, string, boolean][] = [
      [tx('整理本週想法'), tx('進行中'), tx('高'), false],
      [tx('讀完一本書並寫心得'), tx('待辦'), tx('中'), false],
      [tx('備份筆記到隨身碟'), tx('完成'), tx('低'), true],
    ];
    for (const [title, status, prio, done] of tasks) {
      const o = blankObject(space.id, T('task'), t);
      o.name = title;
      o.relations = { done, status: optionId('status', status), priority: optionId('priority', prio) };
      o.featuredKeys = ['type', 'status'];
      objects.push(o);
    }

    const welcome = blankObject(space.id, T('page'), t);
    welcome.name = tx('歡迎來到 EYES');
    welcome.icon = '👁️';
    welcome.cover = 'gradient:dawn';
    welcome.isFavorite = true;
    welcome.description = tx('在這裡存放想法，看著它們長大。');
    welcome.featuredKeys = ['type', 'description'];
    welcome.blocks = [
      p(tx('一切皆物件'), 'h2'),
      p(tx('頁面、筆記、任務、人物、書籤都是<b>物件</b>。每個物件有<b>類型</b>與<b>屬性</b>，可以在物件之間互相連結。')),
      p(tx('輸入 <code>/</code> 叫出區塊選單：標題、清單、待辦、引言、提示框、程式碼、分隔線，或連結到其他物件。'), 'callout', {
        icon: '💡',
      }),
      p(tx('試試看'), 'h3'),
      p(tx('按 <b>Ctrl + K</b>（手機點🔍）搜尋與建立物件'), 'todo'),
      p(tx('在左側小工具把物件加入<b>我的最愛</b>'), 'todo'),
      p(tx('打開「我的任務」切換看板與表格檢視'), 'todo'),
      p(tx('在<b>資料庫</b>建立自己的類型與屬性'), 'todo'),
      p('', 'divider'),
      p('', 'link', { targetId: taskSet.id }),
      p(tx('所有資料都儲存在這台裝置上，離線也能使用。可在設定中匯出備份，並在另一台裝置合併匯入。'), 'quote'),
    ];
    objects.unshift(welcome, taskSet);
  }
  return { space, types, relations, widgets, objects };
}
