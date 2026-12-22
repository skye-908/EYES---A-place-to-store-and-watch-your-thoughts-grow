import { beforeEach, describe, expect, it } from 'vitest';
import { EyesDB, db, useDatabase } from '../src/db/db';
import * as repo from '../src/db/repo';
import { blocksToMarkdown, exportBackup, importBackup, parseBackup } from '../src/db/backup';
import { typeId } from '../src/db/seed';
import type { Block } from '../src/db/schema';
import { computeLinks, objectText } from '../src/lib/query';
import { sanitizeInline } from '../src/lib/sanitize';
import { embedFrame } from '../src/lib/embeds';
import { fromBase64, toBase64, fileKind } from '../src/lib/files';
import { blockViewStore, copyViews } from '../src/components/sets/viewStore';

let n = 0;
beforeEach(() => {
  useDatabase(new EyesDB(`blocks-${n++}`));
});

const bytes = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

describe('files', () => {
  it('base64 round-trips binary data, including large files', () => {
    const big = new Uint8Array(200_000).map((_, i) => i % 251);
    expect(new Uint8Array(fromBase64(toBase64(big.buffer)))).toEqual(big);
    expect(fileKind('image/png')).toBe('image');
    expect(fileKind('application/pdf')).toBe('pdf');
  });

  it('files travel with a backup and are not duplicated on re-import', async () => {
    const space = await repo.ensureFirstSpace();
    const fileId = await repo.addFile(space.id, 'note.txt', 'text/plain', bytes('hello 你好'));
    await repo.createObject(space.id, typeId(space.id, 'page'), { blocks: [{ id: 'b1', type: 'file', text: '', fileId }] });
    const json = JSON.stringify(await exportBackup());

    useDatabase(new EyesDB(`blocks-b-${n++}`));
    await importBackup(parseBackup(json));
    const f = await db.files.get(fileId);
    expect(f?.name).toBe('note.txt');
    expect(new TextDecoder().decode(f!.data)).toBe('hello 你好');

    const again = await importBackup(parseBackup(json));
    expect(again.added + again.updated).toBe(0);
    expect(await db.files.count()).toBe(1);
  });
});

describe('nested blocks', () => {
  const blocks: Block[] = [
    {
      id: 'c',
      type: 'columns',
      text: '',
      columns: [
        [{ id: 'l', type: 'text', text: 'left <span data-mention="obj_a" contenteditable="false">A</span>' }],
        [{ id: 'r', type: 'link', text: '', targetId: 'obj_b' }],
      ],
    },
    { id: 't', type: 'table', text: '', headerRow: true, rows: [['Name', 'Note'], ['x|y', 'see <span data-mention="obj_c" contenteditable="false">C</span>']] },
  ];

  it('links, search and markdown look inside columns and table cells', () => {
    const obj = { id: 'me', name: 'Page', description: '', blocks, relations: {} } as never;
    expect(computeLinks(obj, new Map()).sort()).toEqual(['obj_a', 'obj_b', 'obj_c']);
    expect(objectText(obj)).toContain('left');
    expect(objectText(obj)).toContain('Note');

    const md = blocksToMarkdown(blocks, (id) => id.toUpperCase());
    expect(md).toContain('left A');
    expect(md).toContain('→ OBJ_B');
    expect(md).toContain('| Name | Note |\n| --- | --- |\n| x\\|y | see C |');
  });

  it('exports latex, mermaid, bookmarks and files as markdown', () => {
    const md = blocksToMarkdown(
      [
        { id: '1', type: 'latex', text: 'E = mc^2' },
        { id: '2', type: 'embed', text: 'graph TD\n  A --&gt; B', processor: 'mermaid' },
        { id: '3', type: 'bookmark', text: 'Site', url: 'https://example.com', desc: 'about' },
        { id: '4', type: 'file', text: '', fileId: 'f1' },
        { id: '5', type: 'file', text: 'Cat', url: 'https://example.com/cat.png', processor: 'image' },
      ],
      () => '',
      (id) => (id === 'f1' ? 'report.pdf' : undefined),
    );
    expect(md).toContain('$$\nE = mc^2\n$$');
    expect(md).toContain('```mermaid\ngraph TD\n  A --> B\n```');
    expect(md).toContain('[Site](https://example.com) — about');
    expect(md).toContain('📎 report.pdf');
    expect(md).toContain('![Cat](https://example.com/cat.png)');
  });
});

describe('sanitizer colours', () => {
  it('keeps palette colour spans and drops unknown colours and styles', () => {
    expect(sanitizeInline('<span data-color="red" style="color:#f00">hi</span>')).toBe('<span data-color="red">hi</span>');
    expect(sanitizeInline('<span data-bg="teal">x</span>')).toBe('<span data-bg="teal">x</span>');
    expect(sanitizeInline('<span data-color="javascript:alert(1)">y</span>')).toBe('y');
    expect(sanitizeInline('<kbd>Ctrl</kbd>')).toBe('<kbd>Ctrl</kbd>');
  });
});

describe('embeds', () => {
  it('turns known links into privacy-friendly frames and ignores the rest', () => {
    expect(embedFrame('https://www.youtube.com/watch?v=dQw4w9WgXcQ')?.src).toBe('https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ');
    expect(embedFrame('https://youtu.be/dQw4w9WgXcQ')?.processor).toBe('youtube');
    expect(embedFrame('https://example.com/page')).toBeNull();
    expect(embedFrame('javascript:alert(1)')).toBeNull();
  });
});

describe('inline block views', () => {
  it('a block keeps its own views apart from the set it shows', () => {
    let block: Block = { id: 'b', type: 'set', text: '', targetId: 'set1' };
    const patch = (fn: (b: Block) => Partial<Block>) => (block = { ...block, ...fn(block) });
    const source = [{ id: 'v1', name: '表格', type: 'grid' as const, filters: [], sorts: [], columns: ['type'] }];
    block = { ...block, ...copyViews(source, 'v1') };
    expect(block.views![0].id).not.toBe('v1');
    expect(block.activeViewId).toBe(block.views![0].id);

    const store = () => blockViewStore(block, patch);
    store().update(block.views![0].id, { filters: [{ id: 'f', key: 'status', op: 'eq', value: 'done' }] });
    expect(block.views![0].filters).toHaveLength(1);
    expect(source[0].filters).toHaveLength(0);

    store().add('kanban');
    expect(block.views).toHaveLength(2);
    expect(block.activeViewId).toBe(block.views![1].id);
    store().remove(block.views![1].id);
    expect(block.views).toHaveLength(1);
    expect(block.activeViewId).toBe(block.views![0].id);
    store().remove(block.views![0].id); // the last view stays
    expect(block.views).toHaveLength(1);
  });
});

import { sanitizeInline as sanitizeSmart } from '../src/lib/sanitize';
import { describe as describeSmart, expect as expectSmart, it as itSmart } from 'vitest';
describeSmart('自動連結 in the text', () => {
  itSmart('keeps the linked word (not an object id: no backlink), and nothing else on it', () => {
    expectSmart(sanitizeSmart('見到<span class="x" data-smart="賽琳" onclick="x()">賽琳</span>了')).toBe('見到<span data-smart="賽琳" class="smart" contenteditable="false">賽琳</span>了');
    // A word too long or with markup is not a link (its text stays).
    expectSmart(sanitizeSmart(`<span data-smart="${'字'.repeat(41)}">很長</span>`)).toBe('很長');
  });
});
