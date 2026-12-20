import { beforeEach, describe, expect, it } from 'vitest';
import { strToU8 } from 'fflate';
import { T0, exportZip } from './fixtures/anytypeExport';
import { EyesDB, db, useDatabase } from '../src/db/db';
import * as repo from '../src/db/repo';
import { readExport, writeAnytypeImport } from '../src/db/anytypeImport';
import { convertAnytype, marksToHtml } from '../src/lib/anytype';

let n = 0;
beforeEach(() => {
  useDatabase(new EyesDB(`anytype-${n++}`));
});

describe('Anytype import', () => {
  it('converts inline marks, mentions and colours', () => {
    const html = marksToHtml('ab cd', [{ range: { from: 0, to: 2 }, type: 'Bold' }, { range: { from: 3, to: 5 }, type: 'Link', param: 'https://x.org' }], () => null);
    expect(html).toBe('<b>ab</b> <a href="https://x.org" target="_blank" rel="noopener noreferrer">cd</a>');
    expect(marksToHtml('hi', [{ range: { from: 0, to: 2 }, type: 'Mention', param: 'o1' }], (id) => `any_${id}`)).toBe('<span data-mention="any_o1" contenteditable="false">hi</span>');
  });

  it('brings over a whole space: types, relations, blocks, files and per-block views', async () => {
    const zip = exportZip();
    const entries = await readExport([{ name: 'Anytype.zip', mime: 'application/zip', data: zip.buffer as ArrayBuffer }]);
    const c = convertAnytype(entries);
    expect(c.space.name).toBe('我的 Anytype');
    expect(c.space.icon).toBe('🌿');
    expect(c.report.objects).toBe(11);
    expect(c.report.files).toBe(1);
    expect(c.report.missingFiles).toBe(0);

    const book = c.objects.find((o) => o.id === 'any_p_book')!;
    const bookType = c.types.find((t) => t.id === book.typeId)!;
    expect(bookType.name).toBe('書');
    expect(bookType.relationKeys).toEqual(['64abc', '64def', 'tag']);
    expect(book.relations['64abc']).toEqual(['any_p_author']);
    expect(book.relations['64def']).toBe(5);
    expect(book.relations.tag).toEqual(['opt_any_optRead']);
    expect(book.relations.creator).toBeUndefined();
    expect(book.isFavorite).toBe(true);
    expect(book.featuredKeys).toEqual(['type', 'tag']);
    expect(book.createdAt).toBe(T0 * 1000);

    const status = c.relations.find((r) => r.key === 'status')!;
    expect(status.options.map((o) => o.label)).toEqual(['To do', 'Done']);
    expect(c.objects.find((o) => o.id === 'any_p_task')!.relations.status).toBe('opt_any_optTodo');
    expect(c.relations.find((r) => r.key === '64def')!.format).toBe('number');

    const main = c.objects.find((o) => o.id === 'any_p_main')!;
    expect(main.cover).toBe('file:file_any_file1');
    const types = main.blocks.map((b) => b.type);
    expect(types).toEqual(['h1', 'text', 'bullet', 'bullet', 'columns', 'table', 'file', 'set', 'latex', 'embed', 'bookmark', 'link', 'toc', 'todo', 'callout', 'embed']);
    const [h, p, , b2, cols, tbl, img, dv, , mm, , , , chk, cl, yt] = main.blocks;
    expect(h.align).toBe('center');
    expect(p.text).toBe('<b>重讀</b> <span data-mention="any_p_author" contenteditable="false">村上春樹</span> <span data-color="red">的</span>書');
    expect(p.color).toBe('blue');
    expect(p.bg).toBe('yellow');
    expect(b2.indent).toBe(1);
    expect(cols.columns!.map((col) => col.map((x) => x.text))).toEqual([['左邊'], ['右邊']]);
    expect(cols.widths).toEqual([0.3, 0.7]);
    expect(tbl.rows).toEqual([['書名', '進度'], ['<i>挪威的森林</i>', '']]);
    expect(tbl.headerRow).toBe(true);
    expect(img.fileId).toBe('file_any_file1');
    expect(img.width).toBe(50);
    expect(mm.processor).toBe('mermaid');
    expect(chk.checked).toBe(true);
    expect(cl.icon).toBe('⚠️');
    expect(yt.url).toBe('https://www.youtube.com/embed/dQw4w9WgXcQ');

    // The inline set keeps its own views and filters, apart from the set's.
    expect(dv.targetId).toBe('any_p_set');
    expect(dv.views!.map((v) => [v.name, v.type])).toEqual([
      ['依狀態', 'kanban'],
      ['日曆', 'grid'],
    ]);
    const kanban = dv.views![0];
    expect(kanban.groupBy).toBe('status');
    expect(kanban.filters.map((f) => [f.key, f.op, f.value])).toEqual([
      ['done', 'unchecked', undefined],
      ['tag', 'eq', 'opt_any_optRead'],
    ]);
    expect(kanban.sorts).toEqual([{ key: 'name', dir: 'asc' }]);
    expect(kanban.columns).toEqual(['status']);

    const set = c.objects.find((o) => o.id === 'any_p_set')!;
    expect(set.setOf).toEqual([bookType.id]);
    expect(set.views!.map((v) => v.name)).toEqual(['全部', '封面']);
    expect(set.views![0].sorts).toEqual([{ key: '64def', dir: 'desc' }]);
    expect(set.views![1].showCover).toBe(true);
    expect(set.blocks).toEqual([]);
    const coll = c.objects.find((o) => o.id === 'any_p_coll')!;
    expect(coll.items).toEqual(['any_p_book']);
    expect(c.report.notes.some((x) => x.text.includes('行事曆'))).toBe(true);
  });

  it('writes into its own space, and importing again updates instead of copying', async () => {
    const zip = exportZip();
    const entries = await readExport([{ name: 'Anytype.zip', mime: 'application/zip', data: zip.buffer as ArrayBuffer }]);
    const first = await writeAnytypeImport(convertAnytype(entries));
    expect(first.added).toBeGreaterThan(10);
    const main = await db.objects.get('any_p_main');
    expect(main?.links).toEqual(expect.arrayContaining(['any_p_author', 'any_p_set', 'any_p_book']));
    const file = await db.files.get('file_any_file1');
    expect(new Uint8Array(file!.data)).toEqual(new Uint8Array([137, 80, 78, 71, 1, 2, 3]));

    const again = await writeAnytypeImport(convertAnytype(await readExport([{ name: 'Anytype.zip', mime: 'application/zip', data: zip.buffer as ArrayBuffer }])));
    expect(again.added + again.updated).toBe(0);
    expect(await db.objects.where('spaceId').equals(main!.spaceId).count()).toBe(12);
  });

  it('brings over relation blocks, source-less inline sets, the sidebar and default templates', async () => {
    const zip = exportZip();
    const c = convertAnytype(await readExport([{ name: 'Anytype.zip', mime: 'application/zip', data: zip.buffer as ArrayBuffer }]));
    const report = c.objects.find((o) => o.id === 'any_p_report')!;
    expect(report.blocks.map((b) => [b.type, b.relationKey])).toEqual([
      ['relation', '64def'],
      ['relation', 'tag'],
      ['set', undefined],
      ['set', undefined],
    ]);
    const [, , dvc, dvs] = report.blocks;
    // An inline collection with no object and no filters: an empty collection named after its page, not "everything".
    const coll = c.objects.find((o) => o.id === dvc.targetId)!;
    expect(coll.name).toBe('觀察報告・內嵌收藏集');
    expect(coll.items).toEqual([]);
    expect(c.types.find((t) => t.id === coll.typeId)!.layout).toBe('collection');
    expect(coll.updatedAt).toBe(report.updatedAt);
    // An inline set with no source but with filters queries the whole space with them; the filter keeps both tags.
    const set = c.objects.find((o) => o.id === dvs.targetId)!;
    expect(set.name).toBe('觀察報告・內嵌集合查詢');
    expect(set.setOf).toEqual([]);
    expect(dvs.views![0].filters.map((f) => [f.key, f.op, f.value])).toEqual([['tag', 'eq', ['opt_any_optRead', 'opt_any_optRead2']]]);
    // The sidebar as in Anytype, in its order and collapsed; widgets of archived objects stay hidden.
    expect(c.widgets.map((w) => [w.kind, w.layout, w.targetId ?? null, !!w.collapsed])).toEqual([
      ['object', 'tree', 'any_p_set', true],
      ['object', 'link', 'any_p_main', false],
      ['recent', 'compact', null, true],
    ]);
    // The type's default template.
    expect(c.objects.find((o) => o.id === 'any_tpl_book')!.relations.__defaultTemplate).toBe(true);
  });

  it('inline sets of a real collection, folding, relative dates, and objects made from templates', async () => {
    const zip = exportZip();
    const c = convertAnytype(await readExport([{ name: 'Anytype.zip', mime: 'application/zip', data: zip.buffer as ArrayBuffer }]));
    const review = c.objects.find((o) => o.id === 'any_p_review')!;
    const dv = review.blocks.find((b) => b.type === 'set')!;
    expect(dv.targetId).toBe('any_p_coll');
    const [today, lastWeek] = dv.views!;
    expect(today.limit).toBe(5);
    expect(today.newTemplateId).toBe('any_tpl_book');
    expect(today.filters.map((f) => [f.key, f.op, f.date])).toEqual([['createdAt', 'eq', 'today']]);
    expect(lastWeek.filters.map((f) => [f.key, f.op, f.date])).toEqual([['createdAt', 'gte', 'lastWeek']]);
    expect(review.templateId).toBe('any_tpl_book');
    expect(review.blocks.map((b) => b.tpl ?? null)).toEqual(['b_any_th', null, null]);
  });

  it('re-importing replaces the earlier conversion where nothing was edited since, and keeps edits', async () => {
    const zip = exportZip();
    const read = async () => convertAnytype(await readExport([{ name: 'Anytype.zip', mime: 'application/zip', data: zip.buffer as ArrayBuffer }]));
    const first = await read();
    // As an older version converted it: an inline set without its collection.
    const old = first.objects.find((o) => o.id === 'any_p_review')!;
    old.blocks = old.blocks.map((b) => (b.type === 'set' ? { ...b, targetId: 'stale' } : b));
    await writeAnytypeImport(first);
    await repo.setRelationValue('any_p_book', 'name', '我改的名字');
    await writeAnytypeImport(await read());
    const review = await db.objects.get('any_p_review');
    expect(review!.blocks.find((b) => b.type === 'set')!.targetId).toBe('any_p_coll');
    expect((await db.objects.get('any_p_book'))!.name).toBe('我改的名字');
  });

  it('importing again after deleting the space brings it back (deletion marks do not win)', async () => {
    const zip = exportZip();
    const load = async () => convertAnytype(await readExport([{ name: 'Anytype.zip', mime: 'application/zip', data: zip.buffer as ArrayBuffer }]));
    const first = await load();
    await writeAnytypeImport(first);
    await repo.deleteSpace(first.space.id);
    expect((await db.spaces.get(first.space.id))?.deletedAt).toBeTruthy();

    const again = await writeAnytypeImport(await load());
    expect(again.added).toBeGreaterThan(10);
    expect((await db.spaces.get(first.space.id))?.deletedAt).toBeUndefined();
    const main = await db.objects.get('any_p_main');
    expect(main?.deletedAt).toBeUndefined();
    expect(main?.name).toBe('讀書計畫');
    expect(main?.blocks.length).toBeGreaterThan(5);
  });

  it("the export's sidebar replaces the space's default and earlier widgets", async () => {
    const zip = exportZip();
    const c = convertAnytype(await readExport([{ name: 'Anytype.zip', mime: 'application/zip', data: zip.buffer as ArrayBuffer }]));
    // Left from an earlier import: the EYES defaults, and a widget Anytype no longer has.
    await db.widgets.bulkPut([
      { id: `w_${c.space.id}_sets`, spaceId: c.space.id, kind: 'sets', layout: 'list', limit: 6, order: 1, updatedAt: 1 },
      { id: `w_${c.space.id}_any_old`, spaceId: c.space.id, kind: 'recent', layout: 'list', limit: 6, order: 3, updatedAt: 1 },
    ]);
    await writeAnytypeImport(c);
    const alive = (await db.widgets.where('spaceId').equals(c.space.id).toArray()).filter((w) => !w.deletedAt);
    expect(alive.map((w) => w.id).sort()).toEqual(c.widgets.map((w) => w.id).sort());
  });

  it('explains what to do with a wrong export', () => {
    expect(() => convertAnytype([{ path: 'notes.md', data: strToU8('# hi') }])).toThrow(/Any-Block/);
  });
});
