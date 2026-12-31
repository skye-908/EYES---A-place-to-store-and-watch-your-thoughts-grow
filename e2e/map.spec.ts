import { expect, test, type Page } from '@playwright/test';

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1000) < 720;
/** The map being worked on: over the whole screen, or in the page. */
const canvas = (page: Page) => page.locator('.map-full .map-canvas, .map-row .map-canvas').first();

/** Where a cell of a map (as large as `w` × `h`, all in view) is on the screen. */
async function cell(page: Page, x: number, y: number, w = 32, h = 20) {
  const c = canvas(page);
  await c.scrollIntoViewIfNeeded();
  const r = (await c.boundingBox())!;
  const k = Math.min(56 / 1.5, (r.width - 20) / w, (r.height - 20) / h);
  return { x: r.x + (r.width - w * k) / 2 + (x + 0.5) * k, y: r.y + (r.height - h * k) / 2 + (y + 0.5) * k };
}
async function tap(page: Page, x: number, y: number) {
  const p = await cell(page, x, y);
  if (isMobile(page)) await page.touchscreen.tap(p.x, p.y);
  else await page.mouse.click(p.x, p.y);
}
/** Drags with one finger or the mouse; `second`: another finger comes down before it is let go; `hold`: held down first, and what that shows. */
async function drag(page: Page, from: [number, number], to: [number, number], second = false, hold?: () => Promise<void>) {
  const [a, b] = [await cell(page, ...from), await cell(page, ...to)];
  if (!isMobile(page)) {
    await page.mouse.move(a.x, a.y);
    await page.mouse.down();
    await hold?.();
    await page.mouse.move(b.x, b.y, { steps: 5 });
    await page.mouse.up();
    await page.waitForTimeout(100); // (kept in the background)
    return;
  }
  const cdp = await page.context().newCDPSession(page);
  const send = (type: string, touchPoints: { x: number; y: number; id: number }[]) => cdp.send('Input.dispatchTouchEvent', { type: type as 'touchStart', touchPoints });
  await send('touchStart', [{ ...a, id: 1 }]);
  await hold?.();
  await send('touchMove', [{ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, id: 1 }]);
  if (second) {
    await send('touchStart', [{ ...b, id: 1 }, { x: b.x + 60, y: b.y, id: 2 }]);
    await send('touchMove', [{ ...b, id: 1 }, { x: b.x + 90, y: b.y, id: 2 }]);
  } else await send('touchMove', [{ ...b, id: 1 }]);
  await send('touchEnd', []);
  await cdp.detach();
}
const maps = (page: Page) =>
  page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r) => {
      const q = indexedDB.open('eyes');
      q.onsuccess = () => r(q.result);
    });
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const all = await new Promise<any[]>((r) => {
      const q = db.transaction('objects').objectStore('objects').getAll();
      q.onsuccess = () => r(q.result);
    });
    db.close();
    return all.filter((o) => o.mapSize && !o.deletedAt).sort((a, b) => a.createdAt - b.createdAt);
  });
const rowsOf = async (page: Page, i = 0) => (await maps(page))[i].mapRows ?? {};

/** A new map called `name`, open for drawing. */
async function newMap(page: Page, name: string) {
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  await page.locator('.home').getByRole('button', { name: /地圖$/ }).click();
  await expect(page.locator('.map-editor')).toBeVisible();
  await page.locator('.title-input').fill(name);
  await page.locator('.title-input').blur();
  await expect(page.locator('.map-blank')).toBeVisible();
}
const toDraw = async (page: Page) => {
  if (isMobile(page)) await page.getByRole('button', { name: '畫地圖' }).click();
};
const tool = (page: Page, name: string) => page.locator('.map-tool:visible', { hasText: new RegExp(`^${name}$`) }).click();
const done = async (page: Page) => {
  if (isMobile(page)) await page.locator('.map-full-head').getByRole('button', { name: '完成' }).click();
};

test('a map: rooms, brush, fill, undo and redo, and a stroke taken back by a second finger', async ({ page }) => {
  await newMap(page, '一樓大堂');
  await page.getByRole('button', { name: '畫第一個房間' }).click();
  await drag(page, [4, 3], [14, 10]);
  await expect.poll(() => rowsOf(page)).toMatchObject({ 3: '    ###########', 4: '    #.........#', 10: '    ###########' });
  await tool(page, '水');
  await tool(page, '筆刷');
  await drag(page, [6, 5], [9, 5]);
  await expect.poll(async () => (await rowsOf(page))[5]).toBe('    #.~~~~....#');
  await tool(page, '復原');
  await expect.poll(async () => (await rowsOf(page))[5]).toBe('    #.........#');
  await tool(page, '重做');
  await expect.poll(async () => (await rowsOf(page))[5]).toBe('    #.~~~~....#');
  await tool(page, '填滿');
  await tool(page, '障礙物');
  await tap(page, 5, 8);
  await expect.poll(async () => (await rowsOf(page))[5]).toBe('    #T~~~~TTTT#');
  await tool(page, '復原');
  await expect.poll(async () => (await rowsOf(page))[5]).toBe('    #.~~~~....#');
  if (isMobile(page)) {
    const was = await rowsOf(page);
    await tool(page, '筆刷');
    await drag(page, [6, 7], [12, 7], true);
    await page.waitForTimeout(400);
    expect(await rowsOf(page)).toEqual(was);
  }
});

test('points say something and open their page; what is to be changed is listed and ticked off', async ({ page }) => {
  await newMap(page, '一樓大堂');
  await page.getByRole('button', { name: '畫第一個房間' }).click();
  await drag(page, [4, 3], [14, 10]);
  await tool(page, 'NPC');
  await tap(page, 8, 6);
  const card = page.locator('.map-point');
  await card.getByLabel('名稱').fill('接待員');
  await card.getByLabel('描述').fill('「請問有預約嗎？」');
  await card.getByRole('button', { name: '連到頁面…' }).click();
  await page.locator('.palette-item', { hasText: '歡迎來到 EYES' }).click();
  await expect(card.getByRole('button', { name: '打開頁面：歡迎來到 EYES' })).toBeVisible();
  await card.getByRole('button', { name: '標記待修改' }).click();
  await page.locator('.modal input').fill('移到門口');
  await page.locator('.modal').getByRole('button', { name: '標記', exact: true }).click();
  await done(page);

  const fix = page.getByRole('checkbox', { name: '改好了：移到門口' });
  await fix.click();
  await expect.poll(async () => (await maps(page))[0].mapNotes).toBeUndefined();
  await fix.click();
  await expect.poll(async () => Object.keys((await maps(page))[0].mapNotes ?? {}).length).toBe(1);

  // Walked up to, it says its words, then opens the page.
  if (await card.isVisible()) await tap(page, 8, 6); // (not chosen, so that `@` begins in the middle)
  await page.locator('.map-bar').getByRole('button', { name: '走走看' }).click();
  const [m] = await maps(page);
  expect(m.links.length).toBe(1);
  await page.locator('.map-canvas').focus();
  // From the floor nearest the middle, along the wall and back to the point's row.
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowRight');
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowUp');
  for (const k of ['ArrowDown', 'ArrowDown']) await page.keyboard.press(k);
  for (let i = 0; i < 12; i++) await page.keyboard.press('ArrowLeft');
  const said = page.locator('.map-said');
  await expect(said).toContainText('接待員');
  await expect(said).toContainText('「請問有預約嗎？」');
  await said.getByRole('button', { name: '打開頁面' }).click();
  await expect(page.locator('.title-input')).toHaveText('歡迎來到 EYES');
});

test('a door leads to a new map and back, both walked through; the overview shows and opens them', async ({ page }) => {
  await newMap(page, '一樓大堂');
  await page.getByRole('button', { name: '畫第一個房間' }).click();
  await drag(page, [4, 3], [14, 10]);
  await tool(page, '出入口');
  await tap(page, 14, 6);
  const dialog = page.locator('.modal', { hasText: '這個出入口通往哪裡？' });
  await dialog.getByRole('button', { name: '新地圖…' }).click();
  await page.locator('.modal').last().locator('input').fill('會議室');
  await page.locator('.modal').last().getByRole('button', { name: '建立' }).click();
  await expect(dialog.locator('.map-canvas')).toBeVisible();
  await dialog.getByRole('button', { name: '完成' }).click();
  await expect.poll(async () => (await maps(page)).map((m) => Object.values<{ to?: object }>(m.mapPoints ?? {}).filter((p) => p.to).length)).toEqual([1, 1]);
  const [hall, room] = await maps(page);
  const [out] = Object.entries<{ to: { map: string; point: string } }>(hall.mapPoints);
  const [back] = Object.entries<{ to: { map: string; point: string } }>(room.mapPoints);
  expect([out[1].to.map, out[1].to.point, back[1].to.map, back[1].to.point]).toEqual([room.id, back[0], hall.id, out[0]]);

  // The new map gets its room, then `@` goes through and back.
  await page.locator('.map-point').getByRole('button', { name: '前往「會議室」' }).click();
  await expect(page.locator('.title-input')).toHaveText('會議室');
  await toDraw(page);
  await tool(page, '空地');
  await tool(page, '方框');
  await drag(page, [11, 14], [17, 18]);
  await expect.poll(async () => Object.keys(await rowsOf(page, 1)).length).toBeGreaterThan(3);
  await done(page);
  await page.locator('.map-bar').getByRole('button', { name: '走走看' }).click();
  if (isMobile(page)) {
    // (Nearer than the whole map, so by its keys: `@` begins at the door.)
    await page.locator('.map-canvas').focus();
    await page.keyboard.press('ArrowUp');
    await page.keyboard.press('ArrowDown');
  } else await tap(page, 14, 19); // (`@` walks to it and through)
  await expect(page.locator('.title-input')).toHaveText('一樓大堂');
  await expect(page.getByRole('button', { name: '停止走動' })).toBeVisible();
  await page.locator('.map-canvas').focus();
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowRight');
  await expect(page.locator('.title-input')).toHaveText('會議室');

  await page.getByRole('button', { name: '停止走動' }).click();
  await page.locator('.map-bar').getByRole('button', { name: '總覽圖' }).click();
  await expect(page.locator('.map-box')).toHaveCount(2);
  await expect(page.locator('.map-box.on')).toContainText('會議室');
  await expect(page.locator('.map-overview line')).toHaveCount(1);
  await page.locator('.map-box', { hasText: '一樓大堂' }).click();
  await expect(page.locator('.title-input')).toHaveText('一樓大堂');

  // Its map in the bin: the door says so.
  await page.locator('.map-line-main', { hasText: '出入口' }).click();
  await page.locator('.map-point').getByRole('button', { name: '前往「會議室」' }).click();
  await expect(page.locator('.title-input')).toHaveText('會議室');
  await page.getByRole('button', { name: '更多', exact: true }).first().click();
  await page.getByRole('menuitem', { name: '移到垃圾桶' }).click();
  await expect(page.locator('.title-input')).toHaveText('一樓大堂');
  await page.locator('.map-line-main', { hasText: '出入口' }).click();
  await expect(page.locator('.map-point')).toContainText('通往的地圖在垃圾桶裡');
});

test('another size keeps the drawing where asked and can be undone; another version is a map of its own', async ({ page }) => {
  await newMap(page, '一樓大堂');
  await page.getByRole('button', { name: '畫第一個房間' }).click();
  await drag(page, [0, 0], [5, 4]);
  await expect.poll(() => rowsOf(page)).toMatchObject({ 0: '######' });
  await page.getByRole('button', { name: '地圖的更多選項' }).last().click();
  await page.getByRole('menuitem', { name: '改大小…' }).click();
  const dialog = page.locator('.modal', { hasText: '地圖大小' });
  await dialog.getByLabel('寬（格）').fill('40');
  await dialog.getByRole('radio', { name: '右下' }).click();
  await dialog.getByRole('button', { name: '套用' }).click();
  await expect.poll(async () => [(await maps(page))[0].mapSize.w, (await rowsOf(page))[0]]).toEqual([40, `${' '.repeat(8)}######`]);
  await tool(page, '復原');
  await expect.poll(async () => [(await maps(page))[0].mapSize.w, (await rowsOf(page))[0]]).toEqual([32, '######']);

  await page.getByRole('button', { name: '地圖的更多選項' }).last().click();
  await page.getByRole('menuitem', { name: '複製成另一個版本…' }).click();
  await page.locator('.modal input').fill('一樓大堂（夜晚）');
  await page.locator('.modal').getByRole('button', { name: '複製' }).click();
  await expect(page.locator('.title-input')).toHaveText('一樓大堂（夜晚）');
  expect(await maps(page)).toHaveLength(2);
});

test('`/新地圖` in a page makes one and links to it; it is all there after a reload', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  if (isMobile(page)) await page.getByRole('button', { name: '新增物件' }).click();
  else await page.locator('.sidebar').getByRole('button', { name: '新增物件' }).click();
  await page.locator('.title-input').click();
  await page.keyboard.type('公司大樓');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/');
  await expect(page.locator('.slash')).toBeVisible();
  await page.keyboard.type('新地圖', { delay: 20 });
  await page.keyboard.press('Enter');
  await expect(page.locator('.map-editor')).toBeVisible();
  await page.locator('.title-input').fill('大堂');
  await page.locator('.title-input').blur();
  await page.getByRole('button', { name: '畫第一個房間' }).click();
  await drag(page, [4, 3], [14, 10]);
  await expect.poll(async () => (await rowsOf(page))[3]).toBe('    ###########');
  const drawn = await rowsOf(page);
  await page.reload();
  await expect(page.locator('.home, .title-input').first()).toBeVisible();
  expect(await rowsOf(page)).toEqual(drawn);
  await page.evaluate(async (id) => (location.hash = `#/obj/${id}`), (await maps(page))[0].id);
  await expect(page.locator('.map-canvas')).toBeVisible();
  await expect(page.locator('.map-blank')).toHaveCount(0);
});

test('one cell is moved by holding it down, several once picked; made one thing, they are one to talk to', async ({ page }) => {
  await newMap(page, '一樓大堂');
  await page.getByRole('button', { name: '畫第一個房間' }).click();
  await drag(page, [4, 3], [14, 10]);
  await tool(page, '筆刷');
  await tool(page, '障礙物');
  await drag(page, [6, 5], [8, 5]);
  await tap(page, 12, 8);
  await expect.poll(async () => (await rowsOf(page))[8]).toBe('    #.......T.#');
  await tool(page, '選取');
  const held = page.locator('.map-held');
  await drag(page, [12, 8], [12, 6], false, async () => expect(held).toHaveText('拿起來了，拖到新的位置再放開'));
  await expect(held).toHaveCount(0);
  await expect.poll(async () => [(await rowsOf(page))[6], (await rowsOf(page))[8]]).toEqual(['    #.......T.#', '    #.........#']);

  // Picked with the floor around them: that stays.
  await drag(page, [5, 4], [9, 5]);
  const card = page.locator('.map-card', { hasText: '選了 10 格' });
  await expect(card).toBeVisible();
  await drag(page, [7, 5], [7, 7]);
  await expect.poll(async () => [(await rowsOf(page))[5], (await rowsOf(page))[7]]).toEqual(['    #.........#', '    #.TTT.....#']);
  await page.getByRole('button', { name: '合併成一個物件' }).click();
  const point = page.locator('.map-point');
  await point.getByLabel('名稱').fill('沙發');
  await point.getByLabel('描述').fill('坐下去會陷進去。');
  await point.getByLabel('描述').blur();
  await expect(point).toContainText('佔 3 格');
  await expect(point.getByRole('button', { name: '連到頁面…' })).toHaveCount(0);
  await expect.poll(async () => Object.values((await maps(page))[0].mapPoints)).toMatchObject([{ kind: 'object', name: '沙發', text: '坐下去會陷進去。', x: 6, y: 7, cells: [[1, 0], [2, 0]] }]);
  await done(page);

  // Its last cell answers as the first does. (`@` begins two rows above it.)
  await page.locator('.map-line-main', { hasText: '沙發' }).click(); // (chosen or not, it is not where `@` begins)
  await page.locator('.map-bar').getByRole('button', { name: '走走看' }).click();
  await expect(page.locator('.map-tip')).toContainText('點一格走過去');
  const press = async (way: '上' | '下' | '左' | '右', key: string, times: number) => {
    for (let i = 0; i < times; i++)
      if (isMobile(page)) await page.getByRole('button', { name: `往${way}走` }).tap();
      else await page.keyboard.press(key);
  };
  await expect(page.locator('.map-pad')).toBeVisible({ visible: isMobile(page) });
  await press('上', 'ArrowUp', 8);
  await expect(page.locator('.map-tip')).toHaveText('');
  await press('左', 'ArrowLeft', 10);
  for (let i = 0; i < 3; i++) await press('右', 'ArrowRight', 1);
  await press('下', 'ArrowDown', 3);
  await expect(page.locator('.map-said')).toContainText('坐下去會陷進去。');
});

test('what can be broken is whole again after the walk; a 塌陷地帶 drops one to the map below', async ({ page }) => {
  await newMap(page, '一樓大堂');
  await page.getByRole('button', { name: '畫第一個房間' }).click();
  await drag(page, [4, 3], [14, 10]);
  await tool(page, '筆刷');
  await tool(page, '可破壞障礙');
  await drag(page, [10, 4], [10, 9]);
  await tool(page, '塌陷地帶');
  await drag(page, [6, 4], [6, 9]);
  await page.locator('.map-cell').getByRole('button', { name: '選擇掉到哪裡…' }).click();
  const dialog = page.locator('.modal', { hasText: '從這裡掉到哪裡？' });
  await dialog.getByRole('button', { name: '新地圖…' }).click();
  await page.locator('.modal').last().locator('input').fill('地下一層');
  await page.locator('.modal').last().getByRole('button', { name: '建立' }).click();
  await expect(dialog.locator('.map-canvas')).toBeVisible();
  await dialog.getByRole('button', { name: '完成' }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(async () => Object.values((await maps(page))[0].mapPoints ?? {})).toMatchObject([{ kind: 'fall', to: { x: 6 } }]);
  expect((await maps(page))[1].mapPoints).toBeUndefined();
  await done(page);
  const rows = await rowsOf(page);

  const walk = () => page.locator('.map-bar').getByRole('button', { name: '走走看' }).click();
  await page.locator('.map-canvas').focus();
  await walk();
  const said = page.locator('.map-said');
  // (`@` begins on the right, the floor nearest the middle.)
  for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowLeft');
  await expect(said).toContainText('可破壞障礙');
  await said.getByRole('button', { name: '打破，走過去' }).click();
  await expect(said).toHaveCount(0);
  await page.waitForTimeout(400);
  expect(await rowsOf(page)).toEqual(rows);
  // Stopped and begun again, it is in the way once more.
  await page.getByRole('button', { name: '停止走動' }).click();
  await walk();
  for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowLeft');
  await said.getByRole('button', { name: '打破，走過去' }).click();
  await page.waitForTimeout(400);
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowLeft');
  await expect(page.locator('.title-input')).toHaveText('地下一層');
  await expect(said).toContainText('掉到「地下一層」');
  await expect(page.getByRole('button', { name: '停止走動' })).toBeVisible();
});
