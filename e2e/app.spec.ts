import { expect, test, type Page } from '@playwright/test';

const isMobile = (page: Page) => (page.viewportSize()?.width ?? 1000) < 720;

async function boot(page: Page) {
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
}

async function newPage(page: Page) {
  if (isMobile(page)) await page.getByRole('button', { name: '新增物件' }).click();
  else await page.locator('.sidebar').getByRole('button', { name: '新增物件' }).click();
  await expect(page.locator('.title-input')).toBeVisible();
}

test('write a page with blocks, slash menu and markdown shortcuts; it survives a reload', async ({ page }) => {
  await boot(page);
  await newPage(page);
  const title = page.locator('.title-input');
  await title.click();
  await page.keyboard.type('旅行計畫');
  await page.keyboard.press('Enter');

  await page.keyboard.type('第一段文字');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/');
  await expect(page.locator('.slash')).toBeVisible();
  await page.keyboard.type('todo');
  await page.keyboard.press('Enter');
  await expect(page.locator('.slash')).toBeHidden();
  await page.keyboard.type('訂機票');
  await page.keyboard.press('Enter'); // stays a todo
  await page.keyboard.type('訂旅館');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter'); // empty todo + Enter leaves the list
  await page.keyboard.type('## ');
  await page.keyboard.type('行程');

  const editor = page.locator('.editor');
  await expect(editor.locator('.b-todo')).toHaveCount(2);
  await expect(editor.locator('.b-h2')).toHaveText('行程');
  await expect(editor.locator('.b-text').first()).toHaveText('第一段文字');

  // Check a todo, then reload: everything is stored locally.
  await editor.locator('.block-line .checkbox').first().click();
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('.title-input')).toHaveText('旅行計畫');
  await expect(page.locator('.editor .b-todo')).toHaveCount(2);
  await expect(page.locator('.editor .block-line.checked')).toHaveCount(1);
  await expect(page.locator('.editor .b-h2')).toHaveText('行程');
});

test('backspace merges blocks and @ mentions create backlinks', async ({ page }) => {
  await boot(page);
  await newPage(page);
  await page.locator('.title-input').click();
  await page.keyboard.type('連結測試');
  await page.keyboard.press('Enter');
  await page.keyboard.type('前半');
  await page.keyboard.press('Enter');
  await page.keyboard.type('後半');
  await page.keyboard.press('Home');
  await page.keyboard.press('Backspace');
  await expect(page.locator('.editor .b-text').first()).toHaveText('前半後半');

  await page.keyboard.press('End');
  await page.keyboard.type(' 見 @');
  await expect(page.locator('.palette')).toBeVisible();
  await page.keyboard.type('歡迎');
  await page.keyboard.press('Enter');
  await expect(page.locator('.editor [data-mention]')).toHaveText('歡迎來到 EYES');
  await page.waitForTimeout(600);

  await page.locator('.editor [data-mention]').click();
  await expect(page.locator('.title-input')).toHaveText('歡迎來到 EYES');
  await expect(page.locator('.backlinks')).toContainText('連結測試');
});

test('search palette finds and creates objects', async ({ page }) => {
  await boot(page);
  if (isMobile(page)) await page.getByRole('button', { name: '搜尋', exact: true }).click();
  else await page.keyboard.press('Control+k');
  const input = page.locator('.palette input');
  await input.fill('任務');
  await expect(page.locator('.palette-item').first()).toContainText('我的任務');
  await input.fill('全新的想法');
  await page.keyboard.press('Enter');
  await expect(page.locator('.title-input')).toHaveText('全新的想法');
});

test('set views: kanban, table, new object inherits the group', async ({ page }) => {
  await boot(page);
  await page.goto('/#/');
  if (isMobile(page)) await page.getByRole('button', { name: '側欄', exact: true }).click();
  await page.locator('.widget-link', { hasText: '我的任務' }).first().click();
  await expect(page.locator('.kanban')).toBeVisible();
  await expect(page.locator('.kanban-card')).toHaveCount(3);

  await page.getByRole('tab', { name: '全部任務' }).click();
  await expect(page.locator('table.grid tbody tr')).toHaveCount(3);

  // Filter: only done tasks.
  await page.getByRole('button', { name: '篩選' }).click();
  await page.getByRole('button', { name: '新增篩選' }).click();
  const row = page.locator('.filter-row').first();
  await row.locator('select').first().selectOption({ label: '完成' });
  await row.locator('select').nth(1).selectOption({ label: '已勾選' });
  await page.keyboard.press('Escape');
  await expect(page.locator('table.grid tbody tr')).toHaveCount(1);

  // Kanban "add" in the 進行中 column creates a task with that status.
  await page.getByRole('tab', { name: '看板' }).click();
  await page.locator('.kanban-col', { hasText: '進行中' }).getByRole('button', { name: '新增' }).click();
  await expect(page.locator('.title-input')).toBeVisible();
  await expect(page.locator('.featured')).toContainText('任務');
  await page.locator('.title-input').click();
  await page.keyboard.type('新的進行中任務');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(600);
  await page.goBack();
  await expect(page.locator('.kanban-col', { hasText: '進行中' }).locator('.kanban-card')).toHaveCount(2);
});

test('relations panel edits a select value', async ({ page }) => {
  await boot(page);
  await page.goto('/');
  if (isMobile(page)) await page.getByRole('button', { name: '側欄', exact: true }).click();
  await page.locator('.widget-link', { hasText: '整理本週想法' }).first().click();
  await page.getByRole('button', { name: '關聯', exact: true }).click();
  const panel = page.locator('.side-panel');
  await expect(panel).toBeVisible();
  const priority = panel.locator('.rel-row', { hasText: '優先度' });
  await priority.locator('.value').click();
  await page.locator('.popover').getByRole('button', { name: '低' }).click();
  await page.keyboard.press('Escape');
  await expect(priority).toContainText('低');
});

test('trash, restore and library', async ({ page }) => {
  await boot(page);
  await newPage(page);
  await page.locator('.title-input').click();
  await page.keyboard.type('暫時的頁面');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  await page.getByRole('button', { name: '更多' }).click();
  await page.getByRole('menuitem', { name: '移到垃圾桶' }).click();
  await page.goto('/#/bin');
  await expect(page.locator('.home-row', { hasText: '暫時的頁面' })).toBeVisible();
  await page.getByRole('button', { name: '全部還原' }).click();
  await expect(page.locator('.home-row', { hasText: '暫時的頁面' })).toHaveCount(0);

  await page.goto('/#/library/types');
  await expect(page.locator('.type-card', { hasText: '任務' })).toBeVisible();
  await page.goto('/#/library/relations');
  await expect(page.locator('.rel-table-row').first()).toBeVisible();
});

test('works offline after the first visit', async ({ page, context, browserName }) => {
  test.skip(browserName !== 'chromium');
  await boot(page);
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload(); // let the worker control the page and cache assets
  await expect(page.locator('.home')).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.home')).toBeVisible();
  await expect(page.locator('.status-pill')).toContainText('離線');
  await newPage(page);
  await page.locator('.title-input').click();
  await page.keyboard.type('離線寫的');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.locator('.title-input')).toHaveText('離線寫的');
  await context.setOffline(false);
});

test('leaving a page never clears its title', async ({ page }) => {
  await boot(page);
  if (isMobile(page)) await page.getByRole('button', { name: '側欄', exact: true }).click();
  await page.locator('.widget-link', { hasText: '我的任務' }).first().click();
  await expect(page.locator('.title-input')).toHaveText('我的任務');
  await page.goto('/#/graph');
  await page.waitForTimeout(400);
  await page.goto('/#/');
  await expect(page.locator('.home-row', { hasText: '我的任務' })).toBeVisible();
  await expect(page.locator('.home-row', { hasText: '未命名' })).toHaveCount(0);
});
