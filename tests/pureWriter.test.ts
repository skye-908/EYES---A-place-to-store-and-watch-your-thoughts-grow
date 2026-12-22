import { beforeEach, describe, expect, it } from 'vitest';
import { EyesDB, db, useDatabase } from '../src/db/db';
import * as repo from '../src/db/repo';
import { typeId } from '../src/db/seed';
import { booksFromRows, countOf, paragraphsOf, type ArticleRow, type CategoryRow, type FolderRow } from '../src/lib/pureWriter';

let n = 0;
beforeEach(() => useDatabase(new EyesDB(`pw-${n++}`)));

const T = 1_700_000_000_000;
const folders: FolderRow[] = [
  { id: 'f1', name: '海上的燈塔', description: '燈塔的故事', rank: 0, createdTime: T, deleted: 0 },
  { id: 'f0', name: '靈感雜記', description: null, rank: 1, createdTime: T, deleted: 0 },
  { id: 'gone', name: '刪了', description: null, rank: 2, createdTime: T, deleted: 1 },
  { id: 'PW_Trash', name: '回收站', description: null, rank: 3, createdTime: T, deleted: 0 },
];
const cats: CategoryRow[] = [
  { id: 'c2', folderId: 'f1', name: '第二卷', description: null, rank: 20000, orderKey: '2', deleted: 0 },
  { id: 'c1', folderId: 'f1', name: '第一卷', description: null, rank: 10000, orderKey: '1', deleted: 0 },
  { id: 'cx', folderId: 'f1', name: '刪掉的卷', description: null, rank: 30000, orderKey: '3', deleted: 1 },
];
const art = (id: string, folderId: string, categoryId: string | null, rank: number, orderKey: string, title = id, content = `${id} 的內容`, deleted = 0): ArticleRow => ({
  id, folderId, categoryId, title, content, rank, orderKey, createTime: T, updateTime: T + rank, deleted,
});
const arts: ArticleRow[] = [
  art('a12', 'f1', 'c1', 10006, '2'),
  art('a11', 'f1', 'c1', 10003, '1'),
  art('pro', 'f1', null, 0, '1'),
  art('a21', 'f1', 'c2', 20003, '1'),
  art('del', 'f1', 'c1', 10009, '3', 'del', 'x', 1),
  art('orphan', 'f1', 'cx', 30003, '1'),
  art('idea', 'f0', null, 0, '1', '', '一隻會說話的貓的想法，牠住在燈塔的地下室裡，每天晚上都會出來散步。\n第二行'),
  art('trash', 'PW_Trash', null, 0, '1'),
];

describe('純純寫作 backup → books', () => {
  it('orders books, loose documents before volumes, volumes and their documents; leaves out deleted ones and the trash', () => {
    const books = booksFromRows(folders, cats, arts);
    expect(books.map((b) => b.name)).toEqual(['海上的燈塔', '靈感雜記']);
    const sea = books[0].items.map((it) => (it.kind === 'doc' ? it.doc.id : `${it.volume.name}[${it.volume.docs.map((d) => d.id).join(',')}]`));
    // A document of a deleted volume is kept, outside any volume.
    expect(sea).toEqual(['pro', 'orphan', '第一卷[a11,a12]', '第二卷[a21]']);
    expect(countOf(books)).toEqual({ books: 2, volumes: 2, docs: 6 });
  });

  it('names an untitled document by its first line, and splits paragraphs dropping blank lines', () => {
    const idea = booksFromRows(folders, cats, arts)[1].items[0];
    expect(idea.kind === 'doc' && idea.doc.title).toBe('一隻會說話的貓的想法，牠住在燈塔的地下室裡，每天晚上都會出來…');
    expect(paragraphsOf('　　第一段。\r\n\r\n\n第二段   \n  \n第三段')).toEqual(['　　第一段。', '第二段', '第三段']);
  });

  it('makes linked pages under a page; importing again updates without copies and keeps edits made in EYES', async () => {
    const space = await repo.ensureFirstSpace();
    const home = await repo.createObject(space.id, typeId(space.id, 'page'), { name: '隨行寫作備份' });
    const books = booksFromRows(folders, cats, [...arts.slice(0, 3)]);
    const first = await repo.importPureWriterBooks(home.id, books);
    expect(first.added).toBe(1 + 1 + 1 + 2 + 1 + 1); // book, its loose doc, 第一卷 and its 2 docs, 第二卷 (empty), the empty second book
    const parent = (await db.objects.get(home.id))!;
    expect(parent.blocks.filter((b) => b.type === 'link').map((b) => b.targetId)).toEqual(['pw_f1', 'pw_f0']);
    const book = (await db.objects.get('pw_f1'))!;
    expect(book.blocks.map((b) => (b.type === 'link' ? b.targetId : b.text))).toEqual(['燈塔的故事', 'pw_pro', 'pw_c1', 'pw_c2']);
    const vol = (await db.objects.get('pw_c1'))!;
    expect(vol.blocks.map((b) => b.targetId)).toEqual(['pw_a11', 'pw_a12']);
    expect(parent.links).toContain('pw_f1');
    // Text is text (no markup slips in).
    const withMarkup = booksFromRows(folders, cats, [art('m', 'f1', null, 5, '9', '<b>粗</b>', 'A & <i>B</i>')]);
    await repo.importPureWriterBooks(home.id, withMarkup);
    expect((await db.objects.get('pw_m'))!.blocks[0].text).toBe('A &amp; &lt;i&gt;B&lt;/i&gt;');

    // Edited in EYES; then 純純寫作 adds a chapter.
    await repo.updateObject('pw_a11', { blocks: [{ id: 'x', type: 'text', text: '在 EYES 改過' }] });
    const again = await repo.importPureWriterBooks(home.id, booksFromRows(folders, cats, arts));
    expect(again.added).toBe(3); // a21, orphan and the untitled idea
    expect((await db.objects.get('pw_a11'))!.blocks[0].text).toBe('在 EYES 改過');
    expect((await db.objects.get('pw_c2'))!.blocks.map((b) => b.targetId)).toEqual(['pw_a21']);
    const parent2 = (await db.objects.get(home.id))!;
    expect(parent2.blocks.filter((b) => b.targetId === 'pw_f1')).toHaveLength(1);
    expect((await db.objects.get('pw_f1'))!.blocks.filter((b) => b.targetId === 'pw_c1')).toHaveLength(1);
  });
});
