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

async function longPress(page: Page, selector: string) {
  if (!isMobile(page)) {
    await page.locator(selector).first().click({ button: 'right' });
    return;
  }
  await page.locator(selector).first().evaluate(async (el) => {
    const r = el.getBoundingClientRect();
    const touch = new Touch({ identifier: 1, target: el, clientX: r.left + 10, clientY: r.top + 10 });
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [touch], targetTouches: [touch], changedTouches: [touch] }));
    await new Promise((res) => setTimeout(res, 650));
    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [touch] }));
  });
}

test('phone keyboards: / and @ open their menus without key events; " and > start a quote and a toggle', async ({ page }) => {
  await newPageTitled(page, '鍵盤測試');
  // insertText sends only the input event, as Android keyboards do (their keydown says "Unidentified").
  await page.keyboard.insertText('/');
  await expect(page.locator('.slash')).toBeVisible();
  await page.keyboard.insertText('引言');
  await expect(page.locator('.slash .menu-item.active')).toContainText('引言');
  await page.keyboard.press('Escape');
  await expect(page.locator('.slash')).toBeHidden();
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('找 ');
  await page.keyboard.insertText('@');
  await expect(page.getByRole('dialog', { name: '提及物件' })).toBeVisible();
  await page.locator('.palette-input input').fill('歡迎');
  await page.locator('.palette-item').first().click();
  await expect(page.locator('.editor [data-mention]')).toBeVisible();
  await expect(page.locator('.editor .editable', { hasText: '找' })).not.toContainText('@');

  await page.keyboard.press('Enter');
  await page.keyboard.insertText('"');
  await page.keyboard.insertText(' ');
  await page.keyboard.type('一句引言');
  await expect(page.locator('.editor .b-quote')).toHaveText('一句引言');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('> 折疊標題');
  await expect(page.locator('.editor .b-toggle')).toContainText('折疊標題');
});

test('數字條: a number between limits, shown with a bar; it survives a reload', async ({ page }) => {
  await newPageTitled(page, '數字條測試');
  await slash(page, '數字條');
  const bar = page.locator('.progress-block');
  await expect(bar.getByRole('meter')).toHaveAttribute('aria-valuenow', '50');
  await bar.getByLabel('數值').fill('30');
  await bar.getByLabel('數值').press('Enter');
  await expect(bar.getByRole('meter')).toHaveAttribute('aria-valuenow', '30');
  await bar.getByRole('button', { name: '設定上下限' }).click();
  await bar.getByLabel('上限').fill('60');
  await bar.getByLabel('上限').press('Enter');
  await expect(bar.locator('.progress-range')).toHaveText('/ 60');
  await expect(bar.locator('.progress-fill')).toHaveAttribute('style', /width: 50%/);
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('.progress-block').getByRole('meter')).toHaveAttribute('aria-valuemax', '60');
  await expect(page.locator('.progress-block').getByRole('meter')).toHaveAttribute('aria-valuenow', '30');
});

test('the home page is edited like a page, with recent edits, and blocks pinned from pages', async ({ page }) => {
  await newPageTitled(page, '釘選來源');
  await page.keyboard.type('要放在首頁的話');
  await page.waitForTimeout(500);
  if (isMobile(page)) {
    // Phones: the keyboard bar opens the block's menu.
    await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).click();
  } else {
    await page.locator('.editor .editable', { hasText: '要放在首頁的話' }).hover();
    await page.locator('.block-row', { has: page.locator('.editable', { hasText: '要放在首頁的話' }) }).getByRole('button', { name: '區塊選單' }).click();
  }
  await page.getByRole('menuitem', { name: '釘選到首頁' }).click();
  await expect(page.getByText('已釘選到首頁')).toBeVisible();
  await page.goto('/');
  const home = page.locator('.home-body');
  await expect(home.locator('.objlist-title')).toHaveText(['⭐ 我的最愛', '🕘 最近編輯']);
  await expect(home.locator('.objlist-block').nth(1).locator('.home-row').first()).toContainText('釘選來源');
  await expect(home.locator('.editable', { hasText: '要放在首頁的話' })).toBeVisible();
  // And it is edited in place.
  await home.locator('.editable', { hasText: '要放在首頁的話' }).click();
  await page.keyboard.press('End');
  await page.keyboard.type('！');
  await page.waitForTimeout(600);
  await page.reload();
  await expect(page.locator('.home-body .editable', { hasText: '要放在首頁的話！' })).toBeVisible();
});

test('inline views fold after a set number; 新增 offers templates; dates filter by today; a card leaves its collection', async ({ page }) => {
  await newPageTitled(page, '集合測試');
  await slash(page, '內嵌集合');
  await page.locator('.palette-input input').fill('我的任務');
  await page.locator('.palette-item').first().click();
  const inline = page.locator('.inline-set');
  await expect(inline).toBeVisible();
  // Folding: show 2, then all.
  await inline.getByRole('tab', { name: '全部任務' }).click();
  await inline.getByRole('button', { name: '檢視設定' }).click();
  await page.getByLabel('顯示上限').fill('2');
  await page.getByLabel('顯示上限').press('Enter');
  // Templates for new objects, editable from the settings.
  await page.locator('.popover').getByRole('button', { name: '新增範本' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: '建立' }).click();
  await expect(page.locator('.banner')).toContainText('範本');
  await expect(page.locator('.tpl-sync')).toContainText('同步修改到使用此範本的');
  await page.goBack();
  const inline2 = page.locator('.inline-set');
  await expect(inline2.locator('.grid tbody tr')).toHaveCount(2);
  await inline2.getByRole('button', { name: /顯示全部/ }).click();
  await expect(inline2.locator('.grid tbody tr')).not.toHaveCount(2);
  await inline2.getByRole('button', { name: '選擇範本' }).click();
  await expect(page.locator('.popover .menu-item', { hasText: '任務範本' })).toBeVisible();
  await expect(page.locator('.popover .menu-item', { hasText: '空白' })).toBeVisible();
  await page.keyboard.press('Escape');

  // A relative date: made today (all the samples were).
  await inline2.getByRole('button', { name: '篩選' }).click();
  await page.getByRole('button', { name: '新增篩選' }).click();
  const row = page.locator('.filter-row').first();
  await row.getByRole('button', { name: '篩選關聯' }).click();
  await page.getByRole('option', { name: '建立日期' }).click();
  await row.getByRole('button', { name: '日期' }).click();
  await page.getByRole('option', { name: '昨天' }).click();
  await page.keyboard.press('Escape');
  await expect(inline2.locator('.set-empty')).toBeVisible();
});

test('a card in a collection can be taken out of it from its menu', async ({ page }) => {
  await newPageTitled(page, '收藏測試');
  await slash(page, '新內嵌收藏集');
  const inline = page.locator('.inline-set');
  await inline.getByRole('button', { name: '加入' }).click();
  await page.locator('.palette-input input').fill('歡迎');
  await page.locator('.palette-item').first().click();
  await inline.getByRole('button', { name: '新增檢視' }).click();
  await page.locator('.popover .menu-item').filter({ hasText: '圖庫' }).click();
  await expect(inline.locator('.card')).toHaveCount(1);
  await longPress(page, '.inline-set .card');
  await page.getByRole('menuitem', { name: '從收藏集移除' }).click();
  await expect(inline.locator('.card')).toHaveCount(0);
});
