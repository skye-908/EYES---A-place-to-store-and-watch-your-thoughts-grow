import { newId, now } from '../lib/id';
import type { Block, EyesObject, ObjectType, Relation, RelationFormat, SelectOption, Space, View, Widget } from './schema';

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
  { key: 'name', name: '名稱', format: 'text', readonly: true },
  { key: 'type', name: '類型', format: 'object', readonly: true },
  { key: 'description', name: '描述', format: 'text', readonly: true },
  { key: 'createdAt', name: '建立日期', format: 'date', readonly: true },
  { key: 'updatedAt', name: '修改日期', format: 'date', readonly: true },
  { key: 'lastOpenedAt', name: '最後開啟', format: 'date', readonly: true },
  { key: 'links', name: '連結到', format: 'object', readonly: true },
  { key: 'backlinks', name: '反向連結', format: 'object', readonly: true },
  { key: 'done', name: '完成', format: 'checkbox' },
  {
    key: 'status',
    name: '狀態',
    format: 'select',
    options: [
      ['待辦', 'grey'],
      ['進行中', 'blue'],
      ['完成', 'teal'],
    ],
  },
  {
    key: 'priority',
    name: '優先度',
    format: 'select',
    options: [
      ['高', 'red'],
      ['中', 'orange'],
      ['低', 'lime'],
    ],
  },
  { key: 'tag', name: '標籤', format: 'tag', options: [] },
  { key: 'dueDate', name: '截止日期', format: 'date' },
  { key: 'url', name: '網址', format: 'url' },
  { key: 'email', name: '電子郵件', format: 'email' },
  { key: 'phone', name: '電話', format: 'phone' },
  { key: 'assignee', name: '負責人', format: 'object', objectTypes: ['person'] },
];

type TypeSeed = Pick<ObjectType, 'name' | 'pluralName' | 'icon' | 'layout' | 'relationKeys'> & { key: string };

export const SYSTEM_TYPES: TypeSeed[] = [
  { key: 'page', name: '頁面', pluralName: '頁面', icon: '📄', layout: 'basic', relationKeys: ['tag'] },
  { key: 'note', name: '筆記', pluralName: '筆記', icon: '🗒️', layout: 'note', relationKeys: ['tag'] },
  {
    key: 'task',
    name: '任務',
    pluralName: '任務',
    icon: '☑️',
    layout: 'todo',
    relationKeys: ['done', 'status', 'priority', 'dueDate', 'assignee', 'tag'],
  },
  { key: 'person', name: '人物', pluralName: '人物', icon: '👤', layout: 'profile', relationKeys: ['email', 'phone', 'tag'] },
  { key: 'bookmark', name: '書籤', pluralName: '書籤', icon: '🔖', layout: 'basic', relationKeys: ['url', 'tag'] },
  { key: 'set', name: '集合查詢', pluralName: '集合查詢', icon: '🔎', layout: 'set', relationKeys: [] },
  { key: 'collection', name: '收藏集', pluralName: '收藏集', icon: '🗂️', layout: 'collection', relationKeys: [] },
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
  return { grid: '表格', list: '清單', gallery: '圖庫', kanban: '看板' }[type];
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
    taskSet.name = '我的任務';
    taskSet.icon = '🎯';
    taskSet.setOf = [T('task').id];
    taskSet.isFavorite = true;
    const board: View = {
      id: newId('view'),
      name: '看板',
      type: 'kanban',
      filters: [],
      sorts: [{ key: 'priority', dir: 'asc' }],
      columns: ['priority', 'dueDate'],
      groupBy: 'status',
    };
    const table: View = { ...defaultView('grid', ['status', 'priority', 'dueDate', 'done']), name: '全部任務' };
    taskSet.views = [board, table];
    taskSet.activeViewId = board.id;

    const tasks: [string, string, string, boolean][] = [
      ['整理本週想法', '進行中', '高', false],
      ['讀完一本書並寫心得', '待辦', '中', false],
      ['備份筆記到隨身碟', '完成', '低', true],
    ];
    for (const [title, status, prio, done] of tasks) {
      const o = blankObject(space.id, T('task'), t);
      o.name = title;
      o.relations = { done, status: optionId('status', status), priority: optionId('priority', prio) };
      o.featuredKeys = ['type', 'status'];
      objects.push(o);
    }

    const welcome = blankObject(space.id, T('page'), t);
    welcome.name = '歡迎來到 EYES';
    welcome.icon = '👁️';
    welcome.cover = 'gradient:dawn';
    welcome.isFavorite = true;
    welcome.description = '在這裡存放想法，看著它們長大。';
    welcome.featuredKeys = ['type', 'description'];
    welcome.blocks = [
      p('一切皆物件', 'h2'),
      p('頁面、筆記、任務、人物、書籤都是<b>物件</b>。每個物件有<b>類型</b>與<b>關聯（屬性）</b>，可以在物件之間互相連結。'),
      p('輸入 <code>/</code> 叫出區塊選單：標題、清單、待辦、引言、提示框、程式碼、分隔線，或連結到其他物件。', 'callout', {
        icon: '💡',
      }),
      p('試試看', 'h3'),
      p('按 <b>Ctrl + K</b>（手機點🔍）搜尋與建立物件', 'todo'),
      p('在左側小工具把物件加入<b>我的最愛</b>', 'todo'),
      p('打開「我的任務」切換看板與表格檢視', 'todo'),
      p('在<b>資料庫</b>建立自己的類型與關聯', 'todo'),
      p('', 'divider'),
      p('', 'link', { targetId: taskSet.id }),
      p('所有資料都儲存在這台裝置上，離線也能使用。可在設定中匯出備份，並在另一台裝置合併匯入。', 'quote'),
    ];
    objects.unshift(welcome, taskSet);
  }
  return { space, types, relations, widgets, objects };
}
