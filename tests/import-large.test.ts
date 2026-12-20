import { it, expect } from 'vitest';
import { strToU8, zipSync } from 'fflate';
import { EyesDB, useDatabase } from '../src/db/db';
import { readExport, writeAnytypeImport } from '../src/db/anytypeImport';
import { convertAnytype } from '../src/lib/anytype';

// Regression: a large import used to outlive the IndexedDB transaction
// ("Transaction committed too early") because the merge loop awaited per object.
it('imports thousands of pages in one transaction, with progress', async () => {
  useDatabase(new EyesDB('big'));
  const files: Record<string, Uint8Array> = {};
  const snap = (sbType: string, details: object, blocks: object[] = []) => strToU8(JSON.stringify({ sbType, snapshot: { data: { blocks, details: { spaceId: 's', createdDate: 1.7e9, lastModifiedDate: 1.7e9, ...details } } } }));
  files['objects/ws.json'] = snap('Workspace', { id: 'ws', name: 'big' });
  files['types/page.json'] = snap('STType', { id: 'tp', uniqueKey: 'ot-page', name: 'Page' });
  for (let i = 0; i < 4000; i++) files[`objects/p${i}.json`] = snap('Page', { id: `p${i}`, name: `p ${i}`, type: 'tp' }, [{ id: `p${i}`, childrenIds: ['t'], smartblock: {} }, { id: 't', text: { text: 'hello' } }]);
  const zip = zipSync(files);
  const c = convertAnytype(await readExport([{ name: 'a.zip', mime: '', data: zip.buffer as ArrayBuffer }]));
  let n = 0;
  const stats = await writeAnytypeImport(c, () => n++);
  expect(stats.added).toBeGreaterThan(4000);
  expect(n).toBeGreaterThan(4000);
}, 120000);
