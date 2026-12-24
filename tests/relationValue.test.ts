import { beforeEach, expect, it } from 'vitest';
import { db } from '../src/db/db';
import { ensureHome, setRelationValue } from '../src/db/repo';

beforeEach(async () => {
  await db.objects.clear();
});

it('keeps both of two properties set at the same moment', async () => {
  const page = { ...(await ensureHome('s1')), id: 'p', isHome: false, relations: { c: 3 } };
  await db.objects.put(page);
  await Promise.all([setRelationValue('p', 'a', 1), setRelationValue('p', 'b', 2), setRelationValue('p', 'done', true)]);
  expect((await db.objects.get('p'))?.relations).toMatchObject({ a: 1, b: 2, c: 3, done: true });
});
