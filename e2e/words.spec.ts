// 全域編輯 (the same words all over a page) and 變色文字 (a collection's words in a colour).
import { expect, test, type Page } from '@playwright/test';

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1000) < 720;
const shot = async (page: Page, name: string) => {
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/${isMobile(page) ? 'm' : 'd'}-${name}.png` });
};

/** 賽琳日記 and 港口 in the collection 霧港誌; 局外 in none. */
async function seed(page: Page) {
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  await page.evaluate(async () => {
    const d = await new Promise<IDBDatabase>((r) => {
      const q = indexedDB.open('eyes');
      q.onsuccess = () => r(q.result);
    });
    const t = d.transaction(['objects', 'spaces'], 'readwrite');
    const s = t.objectStore('objects');
    const space = await new Promise<{ id: string }>((r) => {
      const q = t.objectStore('spaces').getAll();
      q.onsuccess = () => r(q.result[0]);
    });
    const put = (id: string, type: string, name: string, lines: object[], more = {}) =>
      s.put({ id, spaceId: space.id, typeId: `${space.id}:type:${type}`, name, icon: '', cover: '', description: '', blocks: lines.map((l, i) => ({ id: `${id}${i}`, type: 'text', text: '', ...l })), relations: {}, extraRelationKeys: [], featuredKeys: [], isFavorite: false, isArchived: false, links: [], createdAt: 1, updatedAt: 1, lastOpenedAt: 1, ...more });
    put('w1', 'page', '賽琳日記', [
      { type: 'h2', text: '賽琳的早晨' },
      { text: '今天<b>賽</b>琳又遲到了，艾達在碼頭等賽琳。' },
      { type: 'quote', text: '「賽琳，你的鐘慢了。」' },
      { type: 'columns', columns: [[{ id: 'c0', type: 'text', text: '左邊的賽琳' }], [{ id: 'c1', type: 'text', text: '右邊沒有人' }]] },
      { type: 'todo', text: '還賽琳的傘' },
    ]);
    put('w2', 'page', '港口', [{ text: '賽琳來過這裡。' }]);
    put('w3', 'page', '局外', [{ text: '賽琳不在這裡。' }]);
    const view = { id: 'v', name: '全部', type: 'list', filters: [], sorts: [], columns: [] };
    put('wc', 'collection', '霧港誌', [], { items: ['w1', 'w2'], views: [view], activeViewId: 'v' });
    await new Promise((r) => (t.oncomplete = r));
    d.close();
  });
  await page.reload();
}
const open = async (page: Page, id: string, name: string) => {
  await page.evaluate((h) => (location.hash = h), `#/obj/${id}`);
  await expect(page.locator('.title-input')).toHaveText(name);
};
const line = (page: Page, id: string) => page.locator(`.editor [data-block-id="${id}"]`);
/** The words drawn in a highlight. */
const drawn = (page: Page, name: string) => page.evaluate((n) => [...((CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights.get(n) ?? [])].map((r) => r.toString()), name);

/** Selects a word of a line, and picks an item for it: in the bar over it, on phones in the block's menu. */
async function onWord(page: Page, id: string, word: string, item: 'edit' | 'colour') {
  const el = line(page, id);
  await el.click();
  await el.evaluate((e, w) => {
    const text = e.textContent!;
    const from = text.indexOf(w);
    const r = document.createRange();
    let at = 0;
    const walk = document.createTreeWalker(e, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const len = n.textContent!.length;
      if (at <= from && from < at + len) r.setStart(n, from - at);
      if (at < from + w.length && from + w.length <= at + len) r.setEnd(n, from + w.length - at);
      at += len;
    }
    getSelection()!.removeAllRanges();
    getSelection()!.addRange(r);
  }, word);
  if (isMobile(page)) {
    await page.locator('.kbd-tool-menu').tap();
    await shot(page, `menu-${item}`);
    await page.getByRole('menuitem', { name: item === 'edit' ? '全域編輯' : '變色文字…' }).or(page.locator('.menu-item', { hasText: item === 'edit' ? '全域編輯' : '變色文字…' })).first().tap();
  } else {
    await expect(page.locator('.format-bar')).toBeVisible();
    await shot(page, `bar-${item}`);
    await page.locator(item === 'edit' ? '.edit-all-btn' : '.word-color-btn').click();
  }
}

test('全域編輯: all of the selected words change as the new ones are typed; 取消 puts them back', async ({ page }) => {
  await seed(page);
  await open(page, 'w1', '賽琳日記');
  await onWord(page, 'w12', '賽琳', 'edit');
  const panel = page.getByRole('dialog', { name: '全域編輯' });
  await expect(panel).toContainText('6 處');
  await expect.poll(() => drawn(page, 'eyes-edit-all')).toEqual(Array(6).fill('賽琳'));
  await expect(panel.getByRole('textbox')).toBeFocused();
  // Typed over the word, straight away.
  await page.keyboard.insertText('賽琳娜');
  await expect(line(page, 'w10')).toHaveText('賽琳娜的早晨');
  await expect(line(page, 'w11')).toHaveText('今天賽琳娜又遲到了，艾達在碼頭等賽琳娜。');
  await expect(line(page, 'w11').locator('b')).toHaveText('賽琳娜');
  await expect(line(page, 'c0')).toHaveText('左邊的賽琳娜');
  await expect.poll(() => drawn(page, 'eyes-edit-all')).toEqual(Array(6).fill('賽琳娜'));
  await page.waitForTimeout(process.env.SHOTS ? 1500 : 0);
  await shot(page, 'edit-all');
  await panel.getByRole('button', { name: '取消' }).click();
  await expect(panel).toBeHidden();
  await expect(line(page, 'w10')).toHaveText('賽琳的早晨');
  await expect(line(page, 'c0')).toHaveText('左邊的賽琳');
  // Again, with the title, and kept.
  await onWord(page, 'w14', '賽琳', 'edit');
  await page.keyboard.insertText('維');
  await panel.getByText('連頁面標題一起改').click();
  await panel.getByRole('textbox').press('Enter');
  await expect(panel).toBeHidden();
  await expect(page.locator('.toast')).toContainText('已把 7 處「賽琳」改成「維」');
  await expect(page.locator('.title-input')).toHaveText('維日記');
  await page.waitForTimeout(600);
  await page.reload();
  await expect(line(page, 'w14')).toHaveText('還維的傘');
  await expect(line(page, 'c0')).toHaveText('左邊的維');
  // Only this page.
  await open(page, 'w2', '港口');
  await expect(line(page, 'w20')).toHaveText('賽琳來過這裡。');
});

test('全域編輯 from inside a column; going on in the page ends it as it is', async ({ page }) => {
  await seed(page);
  await open(page, 'w1', '賽琳日記');
  await onWord(page, 'c0', '賽琳', 'edit');
  const panel = page.getByRole('dialog', { name: '全域編輯' });
  await expect(panel).toContainText('6 處');
  await page.keyboard.insertText('她');
  await expect(line(page, 'w14')).toHaveText('還她的傘');
  await line(page, 'w14').click();
  await expect(panel).toBeHidden();
  await page.keyboard.press('End');
  await page.keyboard.insertText('。');
  await page.waitForTimeout(600);
  await page.reload();
  await expect(line(page, 'w14')).toHaveText('還她的傘。');
  await expect(line(page, 'c0')).toHaveText('左邊的她');
});

test('全域編輯 on a word far down the page: it stays in sight, above the panel', async ({ page }) => {
  await seed(page);
  await open(page, 'w3', '局外');
  await line(page, 'w30').click();
  await page.keyboard.press('End');
  for (let i = 0; i < 24; i++) await page.keyboard.press('Enter');
  await page.keyboard.insertText('最後的賽琳');
  const id = (await page.locator('.editor .editable').last().getAttribute('data-block-id'))!;
  await page.waitForTimeout(500);
  await onWord(page, id, '賽琳', 'edit');
  const panel = page.getByRole('dialog', { name: '全域編輯' });
  await expect(panel).toContainText('2 處');
  await expect
    .poll(async () => {
      const [a, b] = [(await line(page, id).boundingBox())!, (await panel.boundingBox())!];
      return a.y + a.height <= b.y || a.y >= b.y + b.height;
    })
    .toBe(true);
});

test('變色文字: set from a word in a page, drawn as it is typed in every page of the collection and nowhere else', async ({ page }) => {
  await seed(page);
  await open(page, 'w1', '賽琳日記');
  await onWord(page, 'w12', '賽琳', 'colour');
  const dlg = page.getByRole('dialog', { name: '變色文字' });
  await expect(dlg.getByRole('textbox')).toHaveValue('賽琳');
  await expect(dlg).toContainText('只在「霧港誌」和它裡面的頁面有效');
  await dlg.getByRole('button', { name: '文字紅' }).click();
  await expect(dlg).toBeHidden();
  await expect.poll(() => drawn(page, 'eyes-word-red')).toEqual(Array(6).fill('賽琳'));
  // Another page of it: at once, in the line being written; the text itself is plain.
  await open(page, 'w2', '港口');
  await expect.poll(() => drawn(page, 'eyes-word-red')).toEqual(['賽琳']);
  await line(page, 'w20').click();
  await page.keyboard.press('End');
  await page.keyboard.insertText('找賽');
  expect(await drawn(page, 'eyes-word-red')).toEqual(['賽琳']);
  await page.keyboard.insertText('琳');
  expect(await drawn(page, 'eyes-word-red')).toEqual(['賽琳', '賽琳']);
  await page.keyboard.press('Backspace');
  expect(await drawn(page, 'eyes-word-red')).toEqual(['賽琳']);
  expect(await line(page, 'w20').innerHTML()).toBe('賽琳來過這裡。找賽');
  await open(page, 'w3', '局外');
  await page.waitForTimeout(200);
  expect(await drawn(page, 'eyes-word-red')).toEqual([]);
});

test('變色文字 in the settings of the collection: added, changed, taken away', async ({ page }) => {
  await seed(page);
  await open(page, 'wc', '霧港誌');
  await page.locator('.set-toolbar, .set-view').first().getByRole('button', { name: '檢視設定' }).click();
  await page.locator('.view-settings').getByText('變色文字…').click();
  const dlg = page.getByRole('dialog', { name: '變色文字' });
  for (const [word, colour] of [['賽琳', '紅'], ['艾達', '藍'], ['碼頭', '青']]) {
    await dlg.getByRole('textbox').fill(word);
    await dlg.getByRole('button', { name: `文字${colour}`, exact: true }).click();
    await expect(dlg.locator('.word-color', { hasText: word })).toBeVisible();
  }
  await shot(page, 'colours');
  await dlg.getByRole('button', { name: '移除「碼頭」的顏色' }).click();
  await dlg.getByRole('button', { name: '「艾達」的顏色', exact: true }).click();
  await page.getByRole('option', { name: '紫' }).click();
  await dlg.getByRole('button', { name: '關閉' }).click();
  await open(page, 'w1', '賽琳日記');
  await expect.poll(() => drawn(page, 'eyes-word-purple')).toEqual(['艾達']);
  expect(await drawn(page, 'eyes-word-teal')).toEqual([]);
  expect(await line(page, 'w11').evaluate((e) => getComputedStyle(e, '::highlight(eyes-word-purple)').color !== getComputedStyle(e).color)).toBe(true);
  await page.waitForTimeout(500);
  await shot(page, 'coloured');
  // A page in no collection says so.
  await open(page, 'w3', '局外');
  await page.locator('.topbar').getByRole('button', { name: '更多' }).click();
  await page.locator('.menu-item', { hasText: '變色文字…' }).click();
  await expect(dlg).toContainText('還不在任何集合或收藏集裡');
});

test('the bar over selected text: its colour, then its background, what the line is, and the whole menu', async ({ page }) => {
  test.skip(isMobile(page), 'computers');
  await seed(page);
  await open(page, 'w3', '局外');
  const el = line(page, 'w30');
  await el.dblclick({ position: { x: 20, y: 12 } });
  const word = await page.evaluate(() => getSelection()!.toString());
  expect(word).not.toBe('');
  const bar = page.getByRole('toolbar', { name: '選取的文字' });
  await bar.getByRole('button', { name: '文字顏色' }).click();
  // The palette is over the bar or under it, not over the words.
  await page.getByRole('button', { name: '文字紅' }).click();
  await expect(el.locator('[data-color="red"]')).toHaveText(word);
  await bar.getByRole('button', { name: '背景顏色' }).click();
  await page.getByRole('button', { name: '背景黃' }).click();
  await expect(el.locator('[data-bg="yellow"]')).toHaveText(word);
  await bar.getByRole('button', { name: '文字顏色' }).click();
  await expect(page.locator('.fmt-palette .swatch.on')).toHaveAccessibleName('文字紅');
  await page.getByRole('button', { name: '預設文字顏色' }).click();
  await expect(el.locator('[data-color]')).toHaveCount(0);
  await bar.getByRole('button', { name: '更多操作' }).click();
  await expect(page.locator('.popover .menu-item', { hasText: '全域編輯' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.popover')).toHaveCount(0);
  await el.dblclick({ position: { x: 20, y: 12 } });
  await bar.getByRole('button', { name: '轉換為' }).click();
  await page.locator('.popover .menu-item', { hasText: '標題 2' }).click();
  await expect(page.locator('.editor .b-h2')).toHaveText('賽琳不在這裡。');
});
