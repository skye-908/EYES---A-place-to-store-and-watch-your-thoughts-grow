import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1000) < 720;

async function pickFile(page: Page, button: string, file: { name: string; buffer: Buffer }) {
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: button }).click();
  await (await chooser).setFiles({ ...file, mimeType: 'application/zip' });
}

test('a Notion export becomes a space with its sidebar; that space goes out to Anytype and Notion, and comes back', async ({ page }) => {
  const { htmlFiles, nestedZip } = await import('../tests/fixtures/notionExport');
  await page.goto('/#/settings/transfer');
  await expect(page.getByRole('heading', { name: '匯入與匯出' })).toBeVisible();
  await pickFile(page, '選擇 Notion 匯出檔…', { name: 'Export.zip', buffer: Buffer.from(nestedZip(htmlFiles())) });
  let dialog = page.getByRole('dialog', { name: '匯入 Notion 空間' });
  await dialog.getByRole('button', { name: '匯入', exact: true }).click();
  await expect(page.locator('.home')).toBeVisible();
  if (isMobile(page)) await page.getByRole('button', { name: '側欄', exact: true }).click();
  const world = page.locator('.sidebar .widget').filter({ hasText: '世界觀' }).first();
  await world.getByRole('button', { name: '展開' }).click();
  await expect(world).toContainText('霧港');
  await world.getByRole('button', { name: '世界觀' }).first().click();
  await expect(page.locator('.title-input')).toHaveText('世界觀');
  await expect(page.locator('.editor').first()).toContainText('故事從 這裡 開始，見 霧港');

  for (const app of ['Anytype', 'Notion']) {
    await page.goto('/#/settings/transfer');
    const saved = page.waitForEvent('download');
    await page.getByRole('button', { name: `匯出到 ${app}…` }).click();
    const file = await saved;
    expect(file.suggestedFilename()).toMatch(new RegExp(`-${app}-[\\d-]+\\.zip$`));
    await expect(page.locator('.toast', { hasText: /已匯出 \d+ 個頁面、\d+ 個檔案/ })).toBeVisible();
    await pickFile(page, `選擇 ${app} 匯出檔…`, { name: 'back.zip', buffer: readFileSync(await file.path()) });
    dialog = page.getByRole('dialog', { name: `匯入 ${app} 空間` });
    await expect(dialog).toContainText('個物件');
    await dialog.getByRole('button', { name: '取消' }).click();
  }
});

test('快速記錄: what is jotted down is a page listed on the home page, and an unsaved one is kept', async ({ page, context }) => {
  test.skip(isMobile(page), 'the computer only');
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  const note = await context.newPage();
  await note.setViewportSize({ width: 540, height: 280 });
  await note.goto('/quick.html');
  const field = note.getByRole('textbox', { name: '快速記錄' });
  await expect(field).toBeFocused();
  await expect(note.locator('header')).toContainText('我的空間');
  await expect(note.getByRole('button', { name: '儲存', exact: true })).toBeDisabled();
  await field.fill('買墨水\n深藍色\nhttps://example.org/ink');
  await note.reload();
  await expect(field).toHaveValue('買墨水\n深藍色\nhttps://example.org/ink');
  await field.press('Control+Enter');
  await expect(note.getByRole('status')).toHaveText('已存到「已分享項目」');
  await expect(field).toHaveValue('');
  // Nothing sticks out of the small window.
  expect(await note.evaluate(() => [document.documentElement.scrollHeight <= innerHeight, document.documentElement.scrollWidth <= innerWidth])).toEqual([true, true]);

  await page.goto('/#/shared');
  await page.locator('.shared-item', { hasText: '買墨水' }).locator('.shared-open').click();
  await expect(page.locator('.title-input')).toHaveText('買墨水');
  await expect(page.locator('.editor .editable')).toHaveText(['深藍色', 'https://example.org/ink']);
});

test('turned on its side, a phone is laid out as a computer, with the tabs on top', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  const upright = page.viewportSize()!;
  const inset = (csv: string) => page.evaluate((v) => (window as unknown as { __eyesInsets: (v: string) => void }).__eyesInsets(v), csv);
  await page.goto('/');
  await expect(page.locator('.mobile-nav')).toBeVisible();
  await expect(page.locator('.tab-strip')).toBeHidden();

  await page.setViewportSize({ width: 844, height: 390 });
  await inset('0,30,0,40,0');
  await expect(page.locator('.mobile-nav')).toBeHidden();
  await expect(page.getByRole('tab', { name: /首頁/ })).toBeVisible();
  await expect(page.locator('.sidebar')).toHaveCount(0);
  // Clear of the camera.
  expect((await page.getByRole('button', { name: '開啟側欄' }).boundingBox())!.x).toBeGreaterThanOrEqual(40);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  // What was at the bottom is in the bar.
  await page.locator('.topbar').getByRole('button', { name: '搜尋' }).tap();
  await expect(page.locator('.palette')).toBeVisible();
  await page.keyboard.press('Escape');
  await page.locator('.topbar').getByRole('button', { name: '新增頁面' }).tap();
  const line = page.locator('.editor .editable').first();
  await line.tap();
  await page.keyboard.type('橫著寫');
  // The keyboard takes half: the words and the bar over it are still there.
  await inset('0,30,0,40,190');
  const bar = page.locator('.mobile-kbd-bar');
  await expect(bar).toBeVisible();
  await expect.poll(async () => Math.round((await bar.boundingBox())!.y + (await bar.boundingBox())!.height)).toBe(200);
  await expect(page.locator('.tab-strip')).toBeHidden();
  await expect.poll(async () => { const r = (await line.boundingBox())!; return r.y >= 0 && r.y + r.height <= 200 - 46; }).toBe(true);
  await inset('0,30,0,40,0');
  await page.locator('.title-input').blur();

  // The drawer shuts once something in it is opened.
  await page.getByRole('button', { name: '開啟側欄' }).tap();
  await page.locator('.sidebar .widget-link', { hasText: '歡迎來到 EYES' }).first().tap();
  await expect(page.locator('.sidebar')).toHaveCount(0);

  // A tablet's width: the sidebar stands beside the page.
  await page.setViewportSize({ width: 1180, height: 820 });
  await expect(page.locator('.sidebar')).toBeVisible();
  await page.setViewportSize(upright);
  await expect(page.locator('.mobile-nav')).toBeVisible();
  await expect(page.locator('.sidebar')).toHaveCount(0);
});
