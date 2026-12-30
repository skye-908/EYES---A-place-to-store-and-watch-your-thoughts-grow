import { expect, test, type Page } from '@playwright/test';

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1000) < 720;

async function newPageTitled(page: Page, title: string) {
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  if (isMobile(page)) await page.getByRole('button', { name: '新增物件' }).click();
  else await page.locator('.sidebar').getByRole('button', { name: '新增物件' }).click();
  await page.locator('.title-input').click();
  await page.keyboard.type(title);
  await page.keyboard.press('Enter');
}

async function slash(page: Page, query: string) {
  await page.keyboard.type('/');
  await expect(page.locator('.slash')).toBeVisible();
  await page.keyboard.type(query, { delay: 20 });
  await page.keyboard.press('Enter');
  await expect(page.locator('.slash')).toBeHidden();
}

// 1×1 PNG
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

test('tables: type in cells, Tab adds a row, header row; it survives a reload', async ({ page }) => {
  await newPageTitled(page, '表格測試');
  await slash(page, '表格');
  const table = page.locator('.table-block');
  await expect(table.locator('td')).toHaveCount(9);
  await table.locator('.cell').first().click();
  await page.keyboard.type('名稱');
  await page.keyboard.press('Tab');
  await page.keyboard.type('狀態');
  // Tab from the last cell adds a row.
  await table.locator('.cell').nth(8).click();
  await page.keyboard.press('Tab');
  await expect(table.locator('tr')).toHaveCount(4);
  await page.keyboard.type('新列');
  await page.waitForTimeout(600);
  await page.reload();
  const t2 = page.locator('.table-block');
  await expect(t2.locator('tr')).toHaveCount(4);
  await expect(t2.locator('table')).toHaveClass(/has-header/);
  await expect(t2.locator('.cell').nth(0)).toHaveText('名稱');
  await expect(t2.locator('.cell').nth(1)).toHaveText('狀態');
  await expect(t2.locator('.cell').nth(9)).toHaveText('新列');
});

test('columns hold their own blocks, side by side (two stay side by side on a phone too)', async ({ page }) => {
  await newPageTitled(page, '多欄測試');
  await slash(page, '兩欄');
  const cols = page.locator('.columns-block .column');
  await expect(cols).toHaveCount(2);
  await cols.nth(0).locator('.editable').first().click();
  await page.keyboard.type('左欄');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- 項目');
  await cols.nth(1).locator('.editable').first().click();
  await page.keyboard.type('右欄');
  const [a, b] = [await cols.nth(0).boundingBox(), await cols.nth(1).boundingBox()];
  expect(Math.abs(b!.y - a!.y)).toBeLessThan(4);
  await page.waitForTimeout(800);
  await page.reload();
  const c2 = page.locator('.columns-block .column');
  await expect(c2.nth(0).locator('.b-text')).toHaveText('左欄');
  await expect(c2.nth(0).locator('.b-bullet')).toHaveText('項目');
  await expect(c2.nth(1).locator('.b-text')).toHaveText('右欄');
  // Unwrapping keeps the contents.
  await page.locator('.columns-block').hover();
  await page.getByRole('button', { name: '取消分欄' }).click();
  await expect(page.locator('.columns-block')).toHaveCount(0);
  await expect(page.locator('.editor .b-text').filter({ hasText: '右欄' })).toBeVisible();
});

test('LaTeX renders with KaTeX offline-bundled, and images are stored in the vault', async ({ page }) => {
  await newPageTitled(page, '公式與圖片');
  await slash(page, 'latex');
  const tex = page.getByLabel('LaTeX');
  await tex.fill('\\frac{a}{b} + c^2');
  await expect(page.locator('.latex-preview .katex')).toBeVisible();
  await tex.press('Control+Enter');
  await expect(page.locator('.latex-view .katex')).toBeVisible();

  await page.locator('.editor-tail').click();
  await slash(page, '圖片');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '上傳圖片' }).click();
  await (await chooser).setFiles({ name: 'dot.png', mimeType: 'image/png', buffer: PNG });
  const img = page.locator('.file-image img');
  await expect(img).toBeVisible();
  await expect(img).toHaveAttribute('src', /^blob:/);
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('.file-image img')).toHaveAttribute('src', /^blob:/);
  await expect(page.locator('.latex-view .katex')).toBeVisible();
});

test('an inline collection can keep its own views and filters, apart from its source', async ({ page }) => {
  await newPageTitled(page, '獨立檢視');
  await page.keyboard.type('/');
  await page.keyboard.type('新內嵌收藏集', { delay: 20 });
  await page.keyboard.press('Enter');
  const inline = page.locator('.inline-set');
  await expect(inline).toBeVisible();
  await expect(inline.getByRole('tab')).toHaveCount(1);
  await inline.getByRole('button', { name: '此區塊使用獨立檢視' }).click();
  await expect(inline.getByText('獨立檢視', { exact: true })).toBeVisible();
  await inline.getByRole('button', { name: '新增檢視' }).click();
  await page.locator('.popover .menu-item').filter({ hasText: '看板' }).click();
  await expect(inline.getByRole('tab')).toHaveCount(2);
  await page.waitForTimeout(600);

  // The collection's own page still has only its first view.
  await inline.getByRole('button', { name: '開啟完整頁面' }).click();
  await expect(page.locator('.set:not(.embedded)').getByRole('tab')).toHaveCount(1);
  await page.goBack();
  await expect(page.locator('.inline-set').getByRole('tab')).toHaveCount(2);
  await page.reload();
  await expect(page.locator('.inline-set').getByRole('tab')).toHaveCount(2);
});

test('the font can follow the system, and the choice is remembered', async ({ page }) => {
  await page.goto('/#/settings');
  const fonts = page.getByRole('group', { name: '字體' });
  await expect(fonts).toBeVisible();
  const family = () => page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(await family()).toContain('WenKai');
  await fonts.getByRole('button', { name: '跟隨系統' }).click();
  await expect(page.locator('html')).toHaveAttribute('data-font', 'system');
  expect(await family()).not.toContain('WenKai');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-font', 'system');
  await expect(page.getByRole('group', { name: '字體' }).getByRole('button', { name: '跟隨系統' })).toHaveAttribute('aria-pressed', 'true');
});

test('an Anytype export is imported into its own space, inline views included', async ({ page }) => {
  const { exportZip } = await import('../tests/fixtures/anytypeExport');
  await page.goto('/#/settings/transfer');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '選擇 Anytype 匯出檔…' }).click();
  await (await chooser).setFiles({ name: 'Anytype.zip', mimeType: 'application/zip', buffer: Buffer.from(exportZip()) });
  const dialog = page.getByRole('dialog', { name: '匯入 Anytype 空間' });
  await expect(dialog).toContainText('我的 Anytype');
  await expect(dialog).toContainText('11 個物件');
  await dialog.getByRole('button', { name: '匯入', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.home')).toBeVisible();

  await page.goto('/#/obj/any_p_main');
  await expect(page.locator('.title-input')).toHaveText('讀書計畫');
  await expect(page.locator('.editor .b-h1')).toHaveText('今年');
  await expect(page.locator('.columns-block .column')).toHaveCount(2);
  await expect(page.locator('.table-block td')).toHaveCount(4);
  await expect(page.locator('.latex-view .katex')).toBeVisible();
  await expect(page.locator('.cover')).toHaveAttribute('style', /blob:/);
  // The inline set shows its own kanban view, with the set's own views untouched.
  const inline = page.locator('.inline-set');
  await expect(inline.getByText('獨立檢視', { exact: true })).toBeVisible();
  await expect(inline.getByRole('tab')).toHaveText(['依狀態', '日曆']);
  await page.goto('/#/obj/any_p_set');
  await expect(page.locator('.set:not(.embedded)').getByRole('tab')).toHaveText(['全部', '封面']);
});

test('smart fill suggests lines that similar pages have under the same heading', async ({ page }) => {
  const write = async (title: string, line: string) => {
    await newPageTitled(page, title);
    await page.keyboard.type('## 互動地點1');
    await page.keyboard.press('Enter');
    await page.keyboard.type(line);
    await page.waitForTimeout(500);
  };
  await write('咖啡廳', '>預設');
  await write('公園', '>預設');
  await newPageTitled(page, '圖書館');
  await page.keyboard.type('## 互動地點1');
  await page.keyboard.press('Enter');
  await page.keyboard.type('>');
  const menu = page.getByRole('listbox', { name: '智慧填寫建議' });
  await expect(menu).toBeVisible();
  await expect(menu.getByRole('option').first()).toContainText('>預設');
  await expect(menu.getByRole('option').first()).toContainText('2 頁');
  if (isMobile(page)) await menu.getByRole('option').first().click();
  else await page.keyboard.press('Tab');
  await expect(menu).toBeHidden();
  await expect(page.locator('.editor .b-text').last()).toHaveText('>預設');

  // It can be switched off.
  await page.goto('/#/settings');
  await page.getByRole('checkbox', { name: '智慧填寫建議' }).uncheck();
  await newPageTitled(page, '車站');
  await page.keyboard.type('## 互動地點1');
  await page.keyboard.press('Enter');
  await page.keyboard.type('>');
  await page.waitForTimeout(300);
  await expect(page.getByRole('listbox', { name: '智慧填寫建議' })).toHaveCount(0);
});

test('on Android the top bar and bottom bar stay clear of the system bars', async ({ page }) => {
  test.skip(!isMobile(page), 'phone layout only');
  // What MainActivity passes in (see scripts/android-insets.mjs).
  await page.addInitScript(() => {
    (window as unknown as { EyesInsets: { get: () => string } }).EyesInsets = { get: () => '32,0,24,0' };
  });
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  const top = page.locator('.topbar').first();
  await expect(top).toBeVisible();
  expect(await top.evaluate((el) => getComputedStyle(el).paddingTop)).toBe('32px');
  // Content of the top bar starts below the status bar.
  const firstButton = await top.locator('button').first().boundingBox();
  expect(firstButton!.y).toBeGreaterThanOrEqual(32);
});

test('a font file can be chosen for English text, kept on the device', async ({ page }) => {
  await page.goto('/#/settings');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '選擇字型檔…' }).click();
  await (await chooser).setFiles('node_modules/katex/dist/fonts/KaTeX_Main-Regular.ttf');
  await expect(page.locator('html')).toHaveAttribute('data-custom-font', '1');
  await expect(page.getByText('KaTeX_Main-Regular.ttf')).toBeVisible();
  const family = () => page.evaluate(() => getComputedStyle(document.body).fontFamily);
  expect(await family()).toMatch(/^"?EyesCustomFont"?, "?LXGW WenKai/);
  // Chinese still follows the 字體 choice.
  await page.getByRole('group', { name: '字體' }).getByRole('button', { name: '跟隨系統' }).click();
  expect(await family()).toMatch(/^"?EyesCustomFont"?, system-ui/);
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-custom-font', '1');
  expect(await page.evaluate(() => document.fonts.check('16px EyesCustomFont'))).toBe(true);
  // The loading screen's words use it too, shown once it has loaded.
  await expect(page.locator('html')).toHaveClass(/font-ready/);
  expect(
    await page.evaluate(() => {
      const p = document.createElement('p');
      p.className = 'splash-text';
      document.body.appendChild(p);
      const f = getComputedStyle(p).fontFamily;
      p.remove();
      return f;
    }),
  ).toMatch(/^"?EyesCustomFont"?/);
  await page.getByRole('button', { name: '移除', exact: true }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-custom-font', '1');
  await expect(page.getByRole('button', { name: '選擇字型檔…' })).toBeVisible();

  // A file that is not a font is refused.
  const chooser2 = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '選擇字型檔…' }).click();
  await (await chooser2).setFiles({ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('hi') });
  const alert = page.getByRole('alertdialog');
  await expect(alert).toContainText('字型檔');
  await alert.getByRole('button', { name: '好' }).click();
  await expect(page.locator('html')).not.toHaveAttribute('data-custom-font', '1');

  // Android's picker can give a font without its extension (a document id): still a font.
  const fs = await import('node:fs');
  const chooser3 = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '選擇字型檔…' }).click();
  await (await chooser3).setFiles({ name: 'msf:1000082245', mimeType: 'application/octet-stream', buffer: fs.readFileSync('node_modules/katex/dist/fonts/KaTeX_Main-Regular.ttf') });
  await expect(page.locator('html')).toHaveAttribute('data-custom-font', '1');
  await expect(page.getByText('1000082245.ttf')).toBeVisible();
});

test('importing from Anytype shows its progress, in the app and in the notification bar', async ({ page }) => {
  const { exportZip } = await import('../tests/fixtures/anytypeExport');
  // What MainActivity offers on Android (scripts/android-progress.mjs): record the calls.
  await page.addInitScript(() => {
    const calls: unknown[][] = [];
    (window as unknown as { __calls: unknown[][] }).__calls = calls;
    (window as unknown as { EyesProgress: object }).EyesProgress = {
      show: (...a: unknown[]) => calls.push(['show', ...a]),
      done: (...a: unknown[]) => calls.push(['done', ...a]),
      cancel: () => calls.push(['cancel']),
    };
  });
  await page.goto('/#/settings/transfer');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '選擇 Anytype 匯出檔…' }).click();
  await (await chooser).setFiles({ name: 'Anytype.zip', mimeType: 'application/zip', buffer: Buffer.from(exportZip()) });
  const dialog = page.getByRole('dialog', { name: '匯入 Anytype 空間' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: '匯入', exact: true }).click();
  await expect(dialog).toBeHidden();
  const calls = await page.evaluate(() => (window as unknown as { __calls: unknown[][] }).__calls);
  const shows = calls.filter((c) => c[0] === 'show');
  expect(shows.some((c) => String(c[2]).includes('解壓縮'))).toBe(true);
  expect(shows.some((c) => String(c[2]).includes('寫入資料庫'))).toBe(true);
  expect(calls.filter((c) => c[0] === 'done').map((c) => c[2])).toEqual([
    '已讀取「我的 Anytype」，請回到 EYES 確認匯入',
    expect.stringMatching(/^已匯入「我的 Anytype」：新增 \d+、更新 0$/),
  ]);
});

test('the emoji picker has every emoji, searchable in Chinese and English, with recents and skin tones', async ({ page }) => {
  await newPageTitled(page, '表情測試');
  await page.getByRole('button', { name: /新增圖示/ }).click();
  const picker = page.locator('.emoji-picker');
  // The first time it loads the list and tries what the device can draw: slow on a busy machine.
  await expect(picker.locator('.emoji-section').first()).toBeVisible({ timeout: 15_000 });
  // Far more than the old hand-picked list.
  expect(await picker.locator('.emoji-section .emoji').count()).toBeGreaterThan(1000);
  await expect(picker.getByRole('tablist', { name: '表情符號分類' }).getByRole('button')).toHaveCount(9);

  const search = picker.getByLabel('搜尋表情符號');
  await search.fill('融化');
  await expect(picker.getByRole('button', { name: '融化的臉' })).toBeVisible();
  await search.fill('cat');
  await expect(picker.getByRole('button', { name: '融化的臉' })).toHaveCount(0);
  expect(await picker.locator('.emoji').count()).toBeGreaterThan(3);
  await search.fill('讚');
  // Skin tone applies to emoji that have tones.
  await picker.getByRole('button', { name: '膚色' }).click();
  await picker.getByRole('option').nth(3).click();
  await picker.getByRole('button', { name: '讚', exact: true }).click();
  await expect(page.locator('.big-icon')).toContainText('👍🏽');

  // The pick shows up under 最近使用 next time.
  await page.locator('.big-icon').click();
  await expect(page.locator('.emoji-picker [data-group="-1"] .emoji').first()).toHaveText('👍🏽');
});

test('animations can be switched off', async ({ page }) => {
  await page.goto('/#/settings');
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'auto');
  await page.getByLabel('介面動畫').uncheck();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'off');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'off');
  await expect(page.getByLabel('介面動畫')).not.toBeChecked();
});

test('an Anytype space can be deleted and imported again', async ({ page }) => {
  const { exportZip } = await import('../tests/fixtures/anytypeExport');
  const importIt = async () => {
    await page.goto('/#/settings/transfer');
    const chooser = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: '選擇 Anytype 匯出檔…' }).click();
    await (await chooser).setFiles({ name: 'Anytype.zip', mimeType: 'application/zip', buffer: Buffer.from(exportZip()) });
    const dialog = page.getByRole('dialog', { name: '匯入 Anytype 空間' });
    await dialog.getByRole('button', { name: '匯入', exact: true }).click();
    await expect(page.locator('.home')).toBeVisible();
    await expect(page.locator('.home')).toContainText('我的 Anytype');
  };
  await importIt();
  // Delete the imported space from its settings.
  await page.goto('/#/settings');
  await page.getByRole('button', { name: '刪除此空間' }).click();
  // An in-app confirmation (not the system's).
  await page.getByRole('alertdialog').getByRole('button', { name: '刪除空間' }).click();
  await expect(page.locator('.home')).toBeVisible();
  await expect(page.locator('.home')).not.toContainText('我的 Anytype');
  // Importing again opens the space with its pages, instead of waiting forever.
  await importIt();
  await page.goto('/#/obj/any_p_main');
  await expect(page.locator('.title-input')).toHaveText('讀書計畫');
});

test('an H1 and everything under it form a card; H2 headings get a bar; both can be switched off', async ({ page }) => {
  await newPageTitled(page, '章節');
  await page.keyboard.type('前言');
  await page.keyboard.press('Enter');
  await page.keyboard.type('# 第一章');
  await page.keyboard.press('Enter');
  await page.keyboard.type('內容一');
  await page.keyboard.press('Enter');
  await page.keyboard.type('## 小節');
  await page.keyboard.press('Enter');
  await page.keyboard.type('內容二');
  await page.keyboard.press('Enter');
  await page.keyboard.type('# 第二章');
  const rows = page.locator('.editor > .block-row');
  await expect(rows).toHaveCount(6);
  await expect(rows.nth(0)).not.toHaveClass(/\bsec\b/);
  await expect(rows.nth(1)).toHaveClass(/sec-start/);
  // The H2 and its content stay inside the H1's card.
  await expect(rows.nth(3)).toHaveClass(/\bsec\b/);
  await expect(rows.nth(4)).toHaveClass(/sec-end/);
  await expect(rows.nth(5)).toHaveClass(/sec-start/);
  expect(await rows.nth(2).evaluate((el) => getComputedStyle(el).backgroundImage)).toContain('linear-gradient');
  // Only the H2 heading is marked, not the text under it.
  const edge = (sel: string) => page.locator(sel).first().evaluate((el) => getComputedStyle(el).borderLeftWidth);
  expect(await edge('.editor .b-h2')).toBe('4px');
  expect(await rows.nth(4).locator('.editable').evaluate((el) => getComputedStyle(el).borderLeftWidth)).toBe('0px');
  await page.waitForTimeout(500);
  await page.goto('/#/settings');
  await page.getByLabel('標題背景板').uncheck();
  await page.goBack();
  await expect(page.locator('.editor > .block-row').nth(4)).toBeVisible();
  expect(await page.locator('.editor > .block-row').nth(4).evaluate((el) => getComputedStyle(el).backgroundImage)).toBe('none');
  expect(await edge('.editor .b-h2')).toBe('0px');
});

test("dialogs and menus are the app's own, and filters offer the set's own relations", async ({ page }) => {
  // No system dialog anywhere in this flow.
  let systemDialog = false;
  page.on('dialog', (d) => {
    systemDialog = true;
    void d.dismiss();
  });
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  // A new space is named in an in-app prompt.
  if (isMobile(page)) await page.locator('.topbar button').first().click();
  await page.locator('.space-btn').click();
  await page.getByRole('button', { name: '建立空間' }).click();
  const prompt = page.getByRole('alertdialog');
  await expect(prompt.getByRole('textbox')).toHaveValue('新空間');
  await prompt.getByRole('textbox').fill('第二空間');
  await prompt.getByRole('button', { name: '建立' }).click();
  await expect(page.locator('.home')).toContainText('第二空間');

  // Back in the first space: the sample task set's filter picker lists the set's relations.
  // On a phone the drawer closed after creating the space.
  if (isMobile(page)) {
    await expect(page.locator('.sidebar')).toBeHidden();
    await page.locator('.topbar button').first().click();
  }
  await page.locator('.space-btn').click();
  await page.locator('.popover .menu-item').filter({ hasText: '我的空間' }).click();
  await page.locator('.home-card, .home-row').filter({ hasText: '我的任務' }).first().click();
  await page.getByRole('button', { name: '篩選', exact: true }).click();
  await page.getByRole('button', { name: '新增篩選' }).click();
  await page.getByRole('button', { name: '篩選屬性' }).click();
  const list = page.getByRole('listbox', { name: '篩選屬性' });
  await expect(list.getByRole('option', { name: /狀態/ })).toBeVisible();
  await expect(list.getByRole('option', { name: /電子郵件/ })).toHaveCount(0);
  // "Show all" brings in the rest.
  await list.getByRole('button', { name: /顯示所有屬性/ }).click();
  await expect(page.getByRole('listbox', { name: '篩選屬性' }).getByRole('option', { name: /電子郵件/ })).toBeVisible();
  expect(systemDialog).toBe(false);
});
