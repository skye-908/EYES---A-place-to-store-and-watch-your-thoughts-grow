// A small made-up Anytype "Any-Block" JSON export, shaped like the real one,
// for tests. It holds no personal data.
import { strToU8, zipSync } from 'fflate';

export const T0 = 1_700_000_000; // seconds, as Anytype stores dates
const snap = (sbType: string, details: Record<string, unknown>, blocks: unknown[] = [], extra: Record<string, unknown> = {}) => ({
  sbType,
  snapshot: { data: { blocks, details: { spaceId: 'space1', createdDate: T0, lastModifiedDate: T0 + 10, ...details }, ...extra } },
});
const root = (id: string, children: string[]) => ({ id, childrenIds: ['header', ...children], smartblock: {} });
const header = { id: 'header', childrenIds: ['title'], layout: { style: 'Header' } };
const title = (text: string) => ({ id: 'title', text: { text, style: 'Title' } });

export function exportZip(): Uint8Array {
  const files: Record<string, unknown> = {
    'objects/ws.pb.json': snap('Workspace', { id: 'ws', name: '我的 Anytype', iconEmoji: '🌿' }),
    // types
    'types/page.pb.json': snap('STType', { id: 'tpage', uniqueKey: 'ot-page', name: 'Page', recommendedRelations: ['rtag'] }),
    'types/task.pb.json': snap('STType', { id: 'ttask', uniqueKey: 'ot-task', name: 'Task', recommendedRelations: ['rstatus', 'rdone'] }),
    'types/book.pb.json': snap('STType', { id: 'tbook', uniqueKey: 'ot-abc', name: '書', iconEmoji: '📚', recommendedLayout: 0, recommendedRelations: ['rauthor', 'rrating', 'rtag'], defaultTemplateId: 'tpl_book' }),
    'types/set.pb.json': snap('STType', { id: 'tset', uniqueKey: 'ot-set', name: 'Set' }),
    'types/coll.pb.json': snap('STType', { id: 'tcoll', uniqueKey: 'ot-collection', name: 'Collection' }),
    // relations
    'relations/tag.pb.json': snap('STRelation', { id: 'rtag', relationKey: 'tag', relationFormat: 'tag', name: 'Tag' }),
    'relations/status.pb.json': snap('STRelation', { id: 'rstatus', relationKey: 'status', relationFormat: 'status', name: 'Status' }),
    'relations/done.pb.json': snap('STRelation', { id: 'rdone', relationKey: 'done', relationFormat: 'checkbox', name: 'Done' }),
    'relations/author.pb.json': snap('STRelation', { id: 'rauthor', relationKey: '64abc', relationFormat: 'object', name: '作者' }),
    'relations/rating.pb.json': snap('STRelation', { id: 'rrating', relationKey: '64def', relationFormat: 2, name: '評分' }),
    'relations/creator.pb.json': snap('STRelation', { id: 'rcreator', relationKey: 'creator', relationFormat: 'object', name: 'Creator' }),
    // options
    'relationsOptions/o1.pb.json': snap('STRelationOption', { id: 'optRead', relationKey: 'tag', name: '閱讀', relationOptionColor: 'teal' }),
    'relationsOptions/o2.pb.json': snap('STRelationOption', { id: 'optTodo', relationKey: 'status', name: 'To do', relationOptionColor: 'grey' }),
    'relationsOptions/o3.pb.json': snap('STRelationOption', { id: 'optDone', relationKey: 'status', name: 'Done', relationOptionColor: 'lime' }),
    // a file
    'filesObjects/f1.pb.json': snap('FileObject', { id: 'file1', name: 'cover', fileExt: 'png', fileMimeType: 'image/png', layout: 8 }),
    // objects
    'objects/person.pb.json': snap('Page', { id: 'p_author', name: '村上春樹', type: 'tbook', layout: 0 }, [root('p_author', [])]),
    'objects/book.pb.json': snap(
      'Page',
      { id: 'p_book', name: '挪威的森林', type: 'tbook', iconEmoji: '🌲', '64abc': ['p_author'], '64def': 5, tag: ['optRead'], creator: 'someone', isFavorite: true, featuredRelations: ['type', 'tag'] },
      [root('p_book', ['t1'])],
    ),
    'objects/task.pb.json': snap('Page', { id: 'p_task', name: '寫心得', type: 'ttask', status: 'optTodo', done: false }, [root('p_task', [])]),
    'objects/main.pb.json': snap(
      'Page',
      { id: 'p_main', name: '讀書計畫', type: 'tpage', coverId: 'file1', coverType: 1 },
      [
        root('p_main', ['h', 'p', 'b1', 'row', 'tbl', 'img', 'dv', 'lx', 'mm', 'bm', 'ln', 'toc', 'chk', 'cl', 'emb']),
        header,
        title('讀書計畫'),
        { id: 'h', text: { text: '今年', style: 'Header1' }, align: 'AlignCenter' },
        {
          id: 'p',
          text: {
            text: '重讀 村上春樹 的書',
            style: 'Paragraph',
            color: 'blue',
            marks: { marks: [{ range: { from: 0, to: 2 }, type: 'Bold' }, { range: { from: 3, to: 7 }, type: 'Mention', param: 'p_author' }, { range: { from: 8, to: 9 }, type: 'TextColor', param: 'red' }] },
          },
          backgroundColor: 'yellow',
        },
        { id: 'b1', childrenIds: ['b2'], text: { text: '第一層', style: 'Marked' } },
        { id: 'b2', text: { text: '第二層', style: 'Marked' } },
        { id: 'row', childrenIds: ['c1', 'c2'], layout: { style: 'Row' } },
        { id: 'c1', childrenIds: ['c1t'], layout: { style: 'Column' }, fields: { width: 0.3 } },
        { id: 'c1t', text: { text: '左邊', style: 'Paragraph' } },
        { id: 'c2', childrenIds: ['c2t'], layout: { style: 'Column' }, fields: { width: 0.7 } },
        { id: 'c2t', text: { text: '右邊', style: 'Quote' } },
        { id: 'tbl', childrenIds: ['tcols', 'trows'], table: {} },
        { id: 'tcols', childrenIds: ['col1', 'col2'], layout: { style: 'TableColumns' } },
        { id: 'col1', tableColumn: {} },
        { id: 'col2', tableColumn: {} },
        { id: 'trows', childrenIds: ['row1', 'row2'], layout: { style: 'TableRows' } },
        { id: 'row1', childrenIds: ['row1-col1', 'row1-col2'], tableRow: { isHeader: true } },
        { id: 'row1-col1', text: { text: '書名' } },
        { id: 'row1-col2', text: { text: '進度' } },
        { id: 'row2', childrenIds: ['row2-col1'], tableRow: {} },
        { id: 'row2-col1', text: { text: '挪威的森林', marks: { marks: [{ range: { from: 0, to: 5 }, type: 'Italic' }] } } },
        { id: 'img', file: { type: 'Image', targetObjectId: 'file1', name: 'cover.png' }, fields: { width: 0.5 } },
        {
          id: 'dv',
          dataview: {
            targetObjectId: 'p_set',
            views: [
              {
                id: 'v_inline',
                type: 'Kanban',
                name: '依狀態',
                groupRelationKey: 'status',
                filters: [{ RelationKey: 'done', condition: 'Equal', value: false }, { RelationKey: 'tag', condition: 'In', value: ['optRead'] }],
                sorts: [{ RelationKey: 'name', type: 'Asc' }],
                relations: [{ key: 'name', isVisible: true }, { key: 'status', isVisible: true }, { key: '64def', isVisible: false }],
              },
              { id: 'v_cal', type: 'Calendar', name: '日曆' },
            ],
          },
        },
        { id: 'lx', latex: { text: 'E=mc^2' } },
        { id: 'mm', latex: { text: 'graph TD\n  A-->B', processor: 'Mermaid' } },
        { id: 'bm', bookmark: { url: 'https://example.com', title: '範例', description: '說明' } },
        { id: 'ln', link: { targetBlockId: 'p_book' } },
        { id: 'toc', tableOfContents: {} },
        { id: 'chk', text: { text: '買書', style: 'Checkbox', checked: true } },
        { id: 'cl', text: { text: '注意', style: 'Callout', iconEmoji: '⚠️' } },
        { id: 'emb', latex: { text: '<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>', processor: 'Youtube' } },
      ],
    ),
    'objects/set.pb.json': snap(
      'Page',
      { id: 'p_set', name: '我的書', type: 'tset', layout: 3, setOf: ['tbook'] },
      [root('p_set', ['dataview']), header, title('我的書'), { id: 'dataview', dataview: { views: [{ id: 'v1', type: 'Table', name: '全部', relations: [{ key: '64abc', isVisible: true }], sorts: [{ RelationKey: '64def', type: 'Desc' }] }, { id: 'v2', type: 'Gallery', name: '封面', coverRelationKey: 'iconImage' }] } }],
    ),
    // A page like a report: fields shown in the body, then an inline collection and an inline set with no source.
    'objects/report.pb.json': snap(
      'Page',
      { id: 'p_report', name: '觀察報告', type: 'tbook', '64def': 3 },
      [
        root('p_report', ['fields', 'dvc', 'dvs', 'empty']),
        { id: 'fields', childrenIds: ['r1', 'r2'], layout: { style: 'Div' } },
        { id: 'r1', relation: { key: '64def' } },
        { id: 'r2', relation: { key: 'tag' } },
        { id: 'dvc', dataview: { isCollection: true, source: [], views: [{ id: 'vc', type: 'List', name: '成員' }] } },
        { id: 'dvs', dataview: { source: [], views: [{ id: 'vs', type: 'Table', name: '全部', filters: [{ RelationKey: 'tag', condition: 'AllIn', value: ['optRead', 'optRead2'] }] }] } },
        { id: 'empty', fields: {} },
      ],
    ),
    'relationsOptions/o4.pb.json': snap('STRelationOption', { id: 'optRead2', relationKey: 'tag', name: '重讀', relationOptionColor: 'pink' }),
    // The sidebar: a tree of the set, a link to the main page, and recent pages.
    'objects/widget.pb.json': snap(
      'Widget',
      { id: 'widgets' },
      [
        { id: 'widgets', childrenIds: ['w1', 'w2', 'w4', 'w3'], smartblock: {} },
        { id: 'w1', childrenIds: ['w1l'], widget: { layout: 'Tree', limit: 6 } },
        { id: 'w1l', link: { targetBlockId: 'p_set' } },
        { id: 'w2', childrenIds: ['w2l'], widget: { layout: 'Link', limit: 0 } },
        { id: 'w2l', link: { targetBlockId: 'p_main' } },
        { id: 'w4', childrenIds: ['w4l'], widget: { layout: 'Tree', limit: 6 } },
        { id: 'w4l', link: { targetBlockId: 'p_old' } },
        { id: 'w3', childrenIds: ['w3l'], widget: { layout: 'CompactList', limit: 0 } },
        { id: 'w3l', link: { targetBlockId: 'recent' } },
      ],
    ),
    'templates/tpl.pb.json': snap('Template', { id: 'tpl_book', name: '書的範本', targetObjectType: 'tbook', type: 'tbook' }, [root('tpl_book', ['th']), { id: 'th', text: { text: '讀後感', style: 'Header2' } }]),
    // Made from the template: Anytype keeps the template's block ids. Its inline collection
    // points at the 精選 collection (spelled TargetObjectId, as exports do), folds after 5,
    // and a view shows what was made today.
    'objects/review.pb.json': snap(
      'Page',
      { id: 'p_review', name: '書評', type: 'tbook', sourceObject: 'tpl_book' },
      [
        root('p_review', ['th', 'mine', 'dvt']),
        { id: 'th', text: { text: '讀後感', style: 'Header2' } },
        { id: 'mine', text: { text: '很好看' } },
        {
          id: 'dvt',
          dataview: {
            TargetObjectId: 'p_coll',
            isCollection: true,
            views: [
              { id: 'vt', type: 'List', name: '今天', pageLimit: 5, defaultTemplateId: 'tpl_book', defaultObjectTypeId: 'tbook', filters: [{ RelationKey: 'createdDate', condition: 'Equal', quickOption: 'Today', value: null }] },
              { id: 'vw', type: 'List', name: '上週起', filters: [{ RelationKey: 'createdDate', condition: 'GreaterOrEqual', quickOption: 'LastWeek', value: null }] },
            ],
          },
        },
      ],
    ),
    'objects/old.pb.json': snap('Page', { id: 'p_old', name: '舊資料夾', type: 'tpage', isArchived: true }, [root('p_old', [])]),
    'objects/coll.pb.json': snap('Page', { id: 'p_coll', name: '精選', type: 'tcoll', layout: 14 }, [root('p_coll', ['dataview']), { id: 'dataview', dataview: { views: [{ id: 'cv', type: 'List', name: '清單' }] } }], { collections: { objects: ['p_book', 'p_missing'] } }),
  };
  const zipFiles: Record<string, Uint8Array> = {};
  for (const [path, v] of Object.entries(files)) zipFiles[path] = strToU8(JSON.stringify(v));
  zipFiles['files/cover.png'] = new Uint8Array([137, 80, 78, 71, 1, 2, 3]);
  return zipSync(zipFiles);
}

