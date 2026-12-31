import { beforeEach, describe, expect, it } from 'vitest';
import { EyesDB, db, useDatabase } from '../src/db/db';
import * as repo from '../src/db/repo';
import { applyChange, editPoint, ensureMapType, setMapNote } from '../src/db/maps';
import { exportBackup, importBackup, parseBackup, blocksToMarkdown } from '../src/db/backup';
import { typeId } from '../src/db/seed';
import { listVersions } from '../src/db/versions';
import type { EyesObject, MapPoint } from '../src/db/schema';
import {
  acrossFrom, areaSpots, blocked, boxCells, cellAt, deepWall, doorChange, emptyMap, landing, layOut, lineSpots, mapText, paintChange, paintRows,
  passages, pointChange, readMap, removeChange, resizeChange, resizeMap, startSpot, wayBack, wayTo, withMapText, type GameMap,
} from '../src/lib/map';
import { objectText } from '../src/lib/query';
import { exportAnytype } from '../src/lib/anytypeExport';
import { exportNotion } from '../src/lib/notionExport';
import { madeSpace } from './fixtures/space';

const drawn = (rows: string[], points: GameMap['points'] = {}): GameMap => {
  const w = Math.max(...rows.map((r) => r.length));
  return { w, h: rows.length, rows: rows.map((r) => r.padEnd(w)), points, notes: {} };
};
const p = (kind: MapPoint['kind'], x: number, y: number, more: Partial<MapPoint> = {}): MapPoint => ({ kind, x, y, name: '', text: '', ...more });

describe('drawing', () => {
  it('draws lines without gaps, rooms with a box of wall, and joined areas', () => {
    expect(lineSpots({ x: 0, y: 0 }, { x: 3, y: 1 })).toEqual([{ x: 0, y: 0 }, { x: 1, y: 0 }, { x: 2, y: 1 }, { x: 3, y: 1 }]);
    expect(lineSpots({ x: 2, y: 2 }, { x: 2, y: 2 })).toEqual([{ x: 2, y: 2 }]);
    const m = emptyMap(6, 5);
    const rows = paintRows(m.rows, boxCells({ x: 4, y: 3 }, { x: 0, y: 0 }, '#'));
    expect(rows).toEqual(['##### ', '#...# ', '#...# ', '##### ', '      ']);
    const room = { ...m, rows };
    expect(areaSpots(room, 2, 2)).toHaveLength(6);
    expect(areaSpots(room, 5, 4)).toHaveLength(10);
    expect(deepWall(room, 0, 0)).toBe(false);
    expect(deepWall(drawn(['####', '####', '####']), 1, 1)).toBe(true);
  });

  it('fills the largest map at once', () => {
    const m = emptyMap(128, 128);
    const spots = areaSpots(m, 60, 60);
    expect(spots).toHaveLength(128 * 128);
    expect(paintChange('m', m, spots.map((s) => [s.x, s.y, '#'])).cells).toHaveLength(128 * 128);
  });

  it('changes size from any side, and leaves out what no longer fits', () => {
    const m = drawn(['####', '#..#', '#..#', '####'], { a: p('npc', 1, 1), b: p('item', 2, 2) });
    expect(resizeMap(m, { w: 6, h: 4 }, 'end').rows[1]).toBe('  #..#');
    expect(resizeMap(m, { w: 6, h: 4 }, 'end').points.a).toMatchObject({ x: 3, y: 1 });
    expect(Object.keys(resizeMap(m, { w: 2, h: 2 }).points)).toEqual(['a']);
  });

  it('reads what does not fit its size, or is not a cell', () => {
    const m = readMap({ mapSize: { w: 5, h: 999 }, mapRows: { 0: '##x####', 7: '..' } });
    expect([m.w, m.h, m.rows[0], m.rows[7], m.rows[1]]).toEqual([5, 128, '## ##', '..   ', '     ']);
  });
});

describe('walking', () => {
  const m = drawn(['#########', '#...#...#', '#.T.+...#', '#...#..~#', '#########'], { n: p('npc', 6, 1), d: p('exit', 8, 2) });
  it('goes round what is in the way, up to a point, and onto an exit', () => {
    expect(blocked(m, 2, 2)).toBe(true);
    expect(blocked(m, 7, 3)).toBe(true);
    expect(blocked(m, 6, 1)).toBe(true);
    expect(blocked(m, 8, 2)).toBe(false);
    expect(wayTo(m, { x: 1, y: 2 }, { x: 3, y: 2 })).toHaveLength(4);
    expect(wayTo(m, { x: 1, y: 1 }, { x: 6, y: 1 })!.at(-1)).toEqual({ x: 6, y: 1 });
    expect(wayTo(m, { x: 1, y: 1 }, { x: 7, y: 3 })).toBeNull();
    expect(wayTo(m, { x: 1, y: 1 }, { x: 40, y: 3 })).toBeNull();
    expect(startSpot(emptyMap())).toBeNull();
  });
});

describe('text', () => {
  it('writes the map with its points for where there are no maps', () => {
    const m = drawn(['      ', '  ####', '  #..#', '  ##+#', '      '], { n: p('npc', 3, 2, { name: '<接待員>', text: '請問有預約嗎？', targetId: 'who' }), e: p('exit', 4, 3, { name: '正門', cond: '白天', to: { map: 'out' } }) });
    expect(mapText(m)).toBe('####\n#N #\n##>#');
    const o = { id: 'm', mapSize: { w: m.w, h: m.h }, mapRows: Object.fromEntries(m.rows.entries()), mapPoints: m.points, blocks: [] } as unknown as EyesObject;
    const md = blocksToMarkdown(withMapText(o, (id) => ({ who: '林默', out: '街道' })[id]).blocks, (id) => id);
    expect(md).toContain('```\n####\n#N #\n##>#\n```');
    expect(md).toContain('接待員');
    expect(md).toMatch(/請問有預約嗎？.*→ .*林默/);
    expect(md).toMatch(/正門.*條件：白天.*→ .*街道/);
  });
});

it('goes to Anytype and Notion as a picture in letters and a list', () => {
  const data = madeSpace();
  const m = data.objects.find((o) => o.id === 'world')!;
  data.objects.push({ ...m, id: 'hall', typeId: typeId(data.space.id, 'map'), name: '大堂', blocks: [], mapSize: { w: 4, h: 3 }, mapRows: { 0: '####', 1: '#..#', 2: '####' }, mapPoints: { a: p('npc', 1, 1, { name: '接待員', targetId: 'city' }) } });
  const there = exportAnytype(data).texts;
  const page = there.find((t) => t.path.startsWith('objects/hall'))!.text;
  expect(page).toContain('####\\n#N #\\n####');
  expect(page).toContain('接待員');
  expect(there.some((t) => t.path.startsWith('types/') && t.text.includes('"地圖"'))).toBe(true);
  const md = exportNotion(data).texts.find((t) => t.path.startsWith('大堂'))!.text;
  expect(md).toContain('####\n#N #\n####');
  expect(md).toMatch(/接待員.*霧港/);
});

describe('the overview', () => {
  const at = (x: number, y: number, to: string, name = '') => p('exit', x, y, { name, to: { map: to } });
  const size = { w: 20, h: 10 };
  const maps: Pick<EyesObject, 'id' | 'mapSize' | 'mapPoints'>[] = [
    { id: 'hall', mapSize: size, mapPoints: { a: at(19, 5, 'side', '側門'), b: at(10, 0, 'up', '電梯'), x: at(3, 9, 'gone') } },
    { id: 'side', mapSize: size, mapPoints: { c: at(0, 5, 'hall', '側門') } },
    { id: 'up', mapSize: size, mapPoints: {} },
    { id: 'alone', mapSize: size },
  ];
  it('puts maps on the side their door is at, each way once', () => {
    const spots = layOut(maps, 'hall');
    const [h, s, u] = ['hall', 'side', 'up'].map((id) => spots.get(id)!);
    expect([s.x - h.x, s.y - h.y]).toEqual([1, 0]);
    expect([u.x - h.x, u.y - h.y]).toEqual([0, -1]);
    expect(new Set([...spots.values()].map((q) => `${q.x},${q.y}`)).size).toBe(4);
    expect(passages(maps)).toEqual([
      { a: 'hall', b: 'side', names: ['側門'], oneWay: false },
      { a: 'hall', b: 'up', names: ['電梯'], oneWay: true },
    ]);
  });
});

let n = 0;
const fresh = () => new EyesDB(`map-${n++}`);
beforeEach(() => useDatabase(fresh()));
const get = async (id: string) => (await db.objects.get(id))!;
const newMap = async (space: string, name: string, rows: string[]) => {
  const o = await repo.createObject(space, typeId(space, 'map'), { name });
  await repo.updateObject(o.id, { mapSize: { w: Math.max(...rows.map((r) => r.length)), h: rows.length }, mapRows: Object.fromEntries(rows.entries()) });
  return o.id;
};
/** Two maps, with a door on the right of the first. */
async function twoMaps() {
  const space = await repo.ensureFirstSpace();
  const hall = await newMap(space.id, '大堂', ['######', '#....#', '######']);
  const office = await newMap(space.id, '辦公室', ['######', '#....#', '######']);
  await applyChange(pointChange(hall, readMap(await get(hall)), 'd1', p('exit', 0, 0, { name: '電梯' }), { x: 5, y: 1 })!);
  const all = async () => new Map((await db.objects.toArray()).map((o) => [o.id, o]));
  const link = async (at: { x: number; y: number }, twoWay = true, to = office) => {
    const maps = await all();
    const c = doorChange(hall, readMap(maps.get(hall)!), 'd1', { map: to, at, back: twoWay ? { id: 'd2', name: '電梯' } : undefined }, (id) => maps.get(id));
    await applyChange(c);
    return c;
  };
  return { space, hall, office, link, all };
}

describe('doors', () => {
  it('makes the way back by itself, in the wall across', async () => {
    const { hall, office, link } = await twoMaps();
    const at = acrossFrom({ w: 6, h: 3 }, { x: 5, y: 1 }, readMap(await get(office)));
    expect(at).toEqual({ x: 0, y: 1 });
    const c = await link(at);
    const [a, b] = [await get(hall), await get(office)];
    expect(cellAt(readMap(a), 5, 1)).toBe('+');
    expect(cellAt(readMap(b), 0, 1)).toBe('+');
    expect(b.mapPoints!.d2).toMatchObject({ kind: 'exit', name: '電梯', to: { map: hall, point: 'd1' } });
    expect(landing(a.mapPoints!.d1, readMap(b))).toEqual(at);
    expect(a.links).toEqual([office]);
    expect(b.links).toEqual([hall]);
    expect(wayBack(hall, 'd1', a.mapPoints!.d1, b)?.[0]).toBe('d2');
    await applyChange(c, true);
    expect((await get(office)).mapPoints).toBeUndefined();
    expect(cellAt(readMap(await get(office)), 0, 1)).toBe('#');
    expect((await get(hall)).mapPoints!.d1.to).toBeUndefined();
  });

  it('moves the door on the other side with a new landing, takes it away when one way, and when removed', async () => {
    const { hall, office, link, all } = await twoMaps();
    await link({ x: 0, y: 1 });
    await link({ x: 2, y: 0 });
    expect(Object.entries((await get(office)).mapPoints!)).toMatchObject([['d2', { x: 2, y: 0 }]]);
    await link({ x: 2, y: 1 }, false);
    expect((await get(office)).mapPoints).toBeUndefined();
    expect(landing((await get(hall)).mapPoints!.d1, readMap(await get(office)))).toEqual({ x: 2, y: 1 });
    await link({ x: 0, y: 1 });
    const maps = await all();
    const c = removeChange(hall, readMap(maps.get(hall)!), 'd1', (id) => maps.get(id));
    await applyChange(c);
    expect((await get(office)).mapPoints).toBeUndefined();
    await applyChange(c, true);
    expect((await get(office)).mapPoints!.d2.to!.point).toBe('d1');
  });

  it('uses a door that leads nowhere yet, and goes beside what is on the cell', async () => {
    const { office, link } = await twoMaps();
    await applyChange(pointChange(office, readMap(await get(office)), 'old', p('exit', 0, 0, { name: '樓梯' }), { x: 0, y: 1 })!);
    await applyChange(pointChange(office, readMap(await get(office)), 'npc', p('npc', 0, 0), { x: 3, y: 1 })!);
    await link({ x: 0, y: 1 });
    expect((await get(office)).mapPoints!.old).toMatchObject({ name: '樓梯', to: { point: 'd1' } });
    await link({ x: 3, y: 1 });
    const pts = Object.values((await get(office)).mapPoints!).filter((q) => q.kind === 'exit');
    expect(pts).toHaveLength(1);
    expect([pts[0].x, pts[0].y]).not.toEqual([3, 1]);
  });

  it('leads within one map too, and in a copy stays within the copy', async () => {
    const { hall, office, link } = await twoMaps();
    await link({ x: 1, y: 1 }, true, hall);
    expect(Object.keys((await get(hall)).mapPoints!)).toEqual(['d1', 'd2']);
    const copy = (await repo.duplicateObject(hall, '大堂（夜）'))!;
    expect(copy.name).toBe('大堂（夜）');
    expect((await get(copy.id)).mapPoints!.d1.to!.map).toBe(copy.id);
    await link({ x: 0, y: 1 });
    const second = (await repo.duplicateObject(hall, 'x'))!;
    // The copy leads out as the first did; the door there still leads to the first.
    expect((await get(second.id)).mapPoints!.d1.to!.map).toBe(office);
    expect((await get(office)).mapPoints!.d2.to!.map).toBe(hall);
    expect(wayBack(second.id, 'd1', (await get(second.id)).mapPoints!.d1, await get(office))).toBeUndefined();
  });

  it('a smaller map takes the other side of its lost doors with it, and undoing brings all back', async () => {
    const { hall, office, link, all } = await twoMaps();
    await link({ x: 0, y: 1 });
    const maps = await all();
    const m = readMap(maps.get(hall)!);
    const c = resizeChange(hall, m, resizeMap(m, { w: 4, h: 3 }), (id) => maps.get(id));
    await applyChange(c);
    expect((await get(hall)).mapSize).toEqual({ w: 4, h: 3 });
    expect((await get(office)).mapPoints).toBeUndefined();
    await applyChange(c, true);
    expect((await get(hall)).mapRows![1]).toBe('#....+');
    expect((await get(office)).mapPoints!.d2).toBeTruthy();
  });
});

describe('a map as an object', () => {
  it('is searched by its points, links to their pages, and keeps versions', async () => {
    const space = await repo.ensureFirstSpace();
    const who = await repo.createObject(space.id, typeId(space.id, 'page'), { name: '林默' });
    const id = await newMap(space.id, '大堂', ['####', '#..#', '####']);
    await applyChange(pointChange(id, readMap(await get(id)), 'a', p('npc', 0, 0, { name: '接待員' }), { x: 1, y: 1 })!);
    await editPoint(id, 'a', { text: '請問有預約嗎？', targetId: who.id });
    await setMapNote(id, 'f', { x: 2, y: 1, text: '保險箱靠牆', at: 1 });
    const o = await get(id);
    expect(o.links).toEqual([who.id]);
    expect(objectText(o)).toContain('請問有預約嗎？');
    expect(objectText(o)).toContain('保險箱靠牆');
    expect((await listVersions(id))[0].map).toBeTruthy();
    await setMapNote(id, 'f', null);
    expect((await get(id)).mapNotes).toBeUndefined();
    await repo.setArchived([id], true);
    await repo.deleteForever([id]);
    expect(await get(id)).toMatchObject({ mapRows: undefined, mapPoints: undefined });
  });

  it('undoes only the cells that are still as they were drawn', async () => {
    const space = await repo.ensureFirstSpace();
    const id = await newMap(space.id, 'x', ['....', '....', '....', '....']);
    const c = paintChange(id, readMap(await get(id)), [[0, 0, '#'], [1, 0, '#']]);
    await applyChange(c);
    await applyChange(paintChange(id, readMap(await get(id)), [[1, 0, '~']]));
    await applyChange(c, true);
    expect((await get(id)).mapRows![0]).toBe('.~..');
  });

  it('keeps what was written on a point when its move is undone', async () => {
    const space = await repo.ensureFirstSpace();
    const id = await newMap(space.id, 'x', ['....']);
    await applyChange(pointChange(id, readMap(await get(id)), 'a', p('npc', 0, 0), { x: 1, y: 0 })!);
    const m = readMap(await get(id));
    expect(pointChange(id, m, 'b', p('item', 0, 0), { x: 1, y: 0 })).toBeNull();
    const c = pointChange(id, m, 'a', m.points.a, { x: 3, y: 0 })!;
    await applyChange(c);
    await editPoint(id, 'a', { text: '後來寫的' });
    await applyChange(c, true);
    expect((await get(id)).mapPoints!.a).toMatchObject({ x: 1, text: '後來寫的' });
  });

  it('gives spaces from before maps the type once, the same on every device', async () => {
    const space = await repo.ensureFirstSpace();
    const id = typeId(space.id, 'map');
    const made = await db.types.get(id);
    await db.types.delete(id);
    await ensureMapType(space.id);
    expect(await db.types.get(id)).toEqual(made);
    await db.types.update(id, { icon: '🧭' });
    await ensureMapType(space.id);
    expect((await db.types.get(id))!.icon).toBe('🧭');
  });
});

it('keeps what two devices drew: other rows, points and marks one by one, the same row the later', async () => {
  const pc = fresh();
  useDatabase(pc);
  const space = await repo.ensureFirstSpace();
  const id = await newMap(space.id, '大堂', ['....', '....', '....', '....']);
  await applyChange(pointChange(id, readMap(await get(id)), 'a', p('npc', 0, 0, { name: '甲' }), { x: 0, y: 0 })!);
  await applyChange(pointChange(id, readMap(await get(id)), 'b', p('item', 0, 0, { name: '乙' }), { x: 1, y: 0 })!);
  const phone = fresh();
  const send = async (from: EyesDB, to: EyesDB) => {
    useDatabase(from);
    const data = JSON.stringify(await exportBackup());
    useDatabase(to);
    await importBackup(parseBackup(data));
  };
  await send(pc, phone);
  const wait = () => new Promise((r) => setTimeout(r, 4));

  useDatabase(pc);
  await wait();
  await applyChange(paintChange(id, readMap(await get(id)), [[0, 1, '#'], [0, 3, '#']]));
  await editPoint(id, 'a', { text: '電腦寫的' });
  useDatabase(phone);
  await wait();
  await applyChange(paintChange(id, readMap(await get(id)), [[0, 2, '~'], [3, 3, 'T']]));
  await editPoint(id, 'b', { text: '手機寫的' });
  await setMapNote(id, 'f', { x: 0, y: 0, text: '改這裡', at: 1 });

  await send(pc, phone);
  await send(phone, pc);
  for (const d of [pc, phone]) {
    useDatabase(d);
    const o = await get(id);
    expect(o.mapRows).toEqual({ 0: '....', 1: '#...', 2: '~...', 3: '...T' });
    expect(o.mapPoints!.a.text).toBe('電腦寫的');
    expect(o.mapPoints!.b.text).toBe('手機寫的');
    expect(o.mapNotes!.f.text).toBe('改這裡');
  }
});
