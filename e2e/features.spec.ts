import { expect, test, type Locator, type Page } from '@playwright/test';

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

/** What a Chinese phone keyboard does: the text changes, and the input event carries no typed text. */
async function composeText(page: Page, text: string) {
  await page.evaluate((t) => {
    const sel = getSelection()!;
    const r = sel.getRangeAt(0);
    r.insertNode(document.createTextNode(t));
    r.collapse(false);
    sel.removeAllRanges();
    sel.addRange(r);
    (document.activeElement as HTMLElement).dispatchEvent(new InputEvent('input', { inputType: 'insertCompositionText', data: null, bubbles: true }));
  }, text);
}

test('Chinese keyboards: / and @ right after Chinese text open their menus, with no typed text in the event', async ({ page }) => {
  await newPageTitled(page, '中文鍵盤');
  await page.keyboard.insertText('這裡要');
  await page.waitForTimeout(200);
  await composeText(page, '／');
  await expect(page.locator('.slash')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.slash')).toBeHidden();
  await composeText(page, '提到');
  await page.waitForTimeout(200);
  await composeText(page, '@');
  await expect(page.getByRole('dialog', { name: '提及物件' })).toBeVisible();
  await page.keyboard.press('Escape');
  // Not in a date or a link.
  await page.locator('.editor .editable').first().click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('12');
  await page.waitForTimeout(200);
  await composeText(page, '/');
  await page.waitForTimeout(300);
  await expect(page.locator('.slash')).toBeHidden();
});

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
  await expect(home.locator('.objlist-title')).toHaveText(['⭐ 我的最愛', '🕘 最近編輯', '🗓️ 編輯紀錄']);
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
  await row.getByRole('button', { name: '篩選屬性' }).click();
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

test('previous / next step through the objects of the view a page was opened from', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  if (isMobile(page)) await page.getByRole('button', { name: '側欄', exact: true }).click();
  await page.locator('.widget-link', { hasText: '我的任務' }).first().click();
  await page.locator('.set').getByRole('tab', { name: '全部任務' }).click();
  // Read the names once the table is there (allTextContents does not wait).
  await expect(page.locator('.set .grid tbody .name-cell').first()).toBeVisible();
  await expect(page.locator('.set .grid tbody .name-cell')).toHaveCount(3);
  const names = await page.locator('.set .grid tbody .name-cell').allTextContents();
  await page.locator('.set .grid tbody .name-cell').first().click();
  const bar = page.getByRole('navigation', { name: '同一集合的物件' });
  await expect(bar).toContainText(`1/${names.length}`);
  await expect(bar.getByRole('button', { name: '上一個物件' })).toBeDisabled();
  await bar.getByRole('button', { name: '下一個物件' }).click();
  await expect(page.locator('.title-input')).toHaveText(names[1].trim());
  await expect(bar).toContainText(`2/${names.length}`);
  await bar.getByRole('button', { name: '上一個物件' }).click();
  await expect(page.locator('.title-input')).toHaveText(names[0].trim());
  // Back goes through them as they were visited, then to the collection.
  const back = () => page.evaluate(() => void (window as unknown as { __eyesBack: () => void }).__eyesBack());
  await back();
  await expect(page.locator('.title-input')).toHaveText(names[1].trim());
  await expect(bar).toContainText(`2/${names.length}`);
  await back();
  await expect(page.locator('.title-input')).toHaveText(names[0].trim());
  await back();
  await expect(page.locator('.set .grid tbody .name-cell')).toHaveCount(3);
});

/** Opens 稍後回來... on the block with this text (the block menu). */
async function openLater(page: Page, text: string) {
  if (isMobile(page)) {
    await page.locator('.editor .editable', { hasText: text }).click();
    await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).click();
  } else {
    await page.locator('.editor .editable', { hasText: text }).hover();
    await page.locator('.block-row', { has: page.locator('.editable', { hasText: text }) }).getByRole('button', { name: '區塊選單' }).click();
  }
  await page.getByRole('menuitem', { name: '稍後回來...' }).click();
  return page.getByRole('alertdialog');
}

test('稍後回來: mark a block, named after its headings; listed in 繼續編輯 on home; ticked off to remove', async ({ page }) => {
  await newPageTitled(page, '報告A');
  await page.keyboard.type('# 背景');
  await page.keyboard.press('Enter');
  await page.keyboard.type('## 家庭');
  await page.keyboard.press('Enter');
  await page.keyboard.type('這段要重寫');
  await page.waitForTimeout(400);
  const dialog = await openLater(page, '這段要重寫');
  await expect(dialog.getByLabel('條目名稱')).toHaveValue('報告A › 背景 › 家庭');
  await dialog.getByLabel('內容').fill('補上時間線');
  await dialog.getByRole('button', { name: '加入' }).click();
  await expect(page.locator('.block-row.has-edit-todo')).toHaveCount(1);
  await page.waitForTimeout(600);

  await page.goto('/');
  const section = page.getByRole('region', { name: '繼續編輯...' });
  await expect(section.locator('.edit-todos-title')).toHaveText('🔖 繼續編輯...');
  await expect(section.locator('.edit-todo-name')).toHaveText('報告A › 背景 › 家庭');
  await expect(section.locator('.edit-todo-note')).toHaveText('補上時間線');
  await expect(section.locator('.edit-todo-in')).toHaveCount(0); // the name already says 報告A
  // Pinned to the sidebar too.
  await section.getByRole('button', { name: '釘選到側邊欄' }).click();
  if (isMobile(page)) await page.getByRole('button', { name: '側欄', exact: true }).click();
  await expect(page.locator('.sidebar .edit-todo-name')).toHaveText('報告A › 背景 › 家庭');
  if (isMobile(page)) await page.keyboard.press('Escape');
  await page.goto('/');
  // Opening it goes to the block; ticking it off removes it.
  await page.getByRole('region', { name: '繼續編輯...' }).locator('.edit-todo-text').click();
  await expect(page.locator('.title-input')).toHaveText('報告A');
  await page.goto('/');
  await page.getByRole('region', { name: '繼續編輯...' }).getByRole('checkbox', { name: /完成/ }).click();
  await expect(page.getByRole('region', { name: '繼續編輯...' }).locator('.edit-todo-item')).toHaveCount(0);
});

test('稍後回來: three at most on home, pinned or not, 顯示更多 opens the 繼續編輯 page', async ({ page }) => {
  test.setTimeout(90_000);
  await newPageTitled(page, '長篇');
  const lines = ['第一段', '第二段', '第三段', '第四段', '第五段', '第六段', '第七段', '第八段', '第九段', '第十段'];
  for (const [i, l] of lines.entries()) {
    if (i) await page.keyboard.press('Enter');
    await page.keyboard.type(l);
  }
  await page.waitForTimeout(400);
  for (const [i, l] of lines.entries()) {
    const d = await openLater(page, l);
    await d.getByLabel('條目名稱').fill(l);
    // Pin the first four: the fourth can't be (three at most).
    if (i < 3) await d.getByLabel('釘選在上方').check();
    if (i === 3) {
      await expect(d.getByLabel('釘選在上方')).toBeDisabled();
      await expect(d).toContainText('已釘選 3 個（上限）');
    }
    await d.getByRole('button', { name: '加入' }).click();
    await expect(page.locator('.block-row.has-edit-todo')).toHaveCount(i + 1);
  }
  await page.waitForTimeout(600);
  await page.goto('/');
  const section = page.getByRole('region', { name: '繼續編輯...' });
  await expect(section.getByRole('group', { name: '已釘選' }).locator('.edit-todo-name')).toHaveText(['第三段', '第二段', '第一段']);
  await expect(section.locator('.edit-todo-item')).toHaveCount(3);
  await expect(section.locator('.edit-todos-count')).toHaveText('10');
  // 編輯提示: switched off, and stays off.
  await expect(section.locator('.edit-todo-prompt')).toBeVisible();
  await section.getByRole('button', { name: '編輯提示' }).click();
  await expect(section.locator('.edit-todo-prompt')).toHaveCount(0);
  await page.reload();
  await expect(section.getByRole('button', { name: '編輯提示' })).toHaveAttribute('aria-pressed', 'false');
  await expect(section.locator('.edit-todo-prompt')).toHaveCount(0);
  await section.getByRole('button', { name: '編輯提示' }).click();
  await expect(section.locator('.edit-todo-prompt')).toBeVisible();
  // One unpinned: the latest of the rest takes its place.
  await section.getByRole('button', { name: '取消釘選：第一段' }).click();
  await expect(section.locator('.edit-todo-name')).toHaveText(['第三段', '第二段', '第十段']);
  await section.getByRole('button', { name: '釘選：第十段' }).click();
  await section.getByRole('button', { name: '取消釘選：第十段' }).click();
  await section.getByRole('button', { name: /顯示更多（還有 7 個）/ }).click();
  await expect(page).toHaveURL(/#\/continue$/);
  const stats = page.getByRole('group', { name: '統計' });
  await expect(stats).toContainText('10待編輯項目');
  await expect(stats).toContainText('1頁面');
  await expect(stats).toContainText('2/3已釘選');
  // Not under a sidebar page: 其他, folding like a widget.
  const other = page.getByRole('group', { name: '其他' });
  await expect(other.locator('.edit-todo-item')).toHaveCount(10);
  await other.getByRole('button', { name: '收合 其他' }).click();
  await expect(other.locator('.edit-todo-item')).toHaveCount(0);
  await other.getByRole('button', { name: '展開 其他' }).click();
  // Unpin one from the page, pin another.
  await page.getByRole('region', { name: '已釘選' }).getByRole('button', { name: '取消釘選：第二段' }).click();
  await expect(stats).toContainText('1/3已釘選');
  await other.getByRole('button', { name: '釘選：第十段' }).click();
  await expect(stats).toContainText('2/3已釘選');
  await other.getByRole('button', { name: '釘選：第八段' }).click();
  await expect(stats).toContainText('3/3已釘選');
  await other.getByRole('button', { name: '釘選：第九段' }).click();
  await expect(page.getByText('最多釘選 3 個')).toBeVisible();
});

test('the loading screen shows the eye, a bar and the words, then goes', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.splash .splash-text')).toContainText('Connecting to "EYES"...正在連接至 “EYES” 資料庫......');
  await expect(page.locator('.home')).toBeVisible();
  await expect(page.locator('.splash')).toHaveCount(0, { timeout: 4000 });
});

test('數字條 properties: the range is set on the property and shared; pages show the bar', async ({ page }) => {
  test.setTimeout(60_000);
  await newPageTitled(page, '好感度A');
  await page.keyboard.type('/');
  await page.keyboard.type('數字條', { delay: 20 });
  await page.keyboard.press('Enter');
  const prompt = page.getByRole('alertdialog');
  await prompt.getByRole('textbox').fill('好感度');
  await prompt.getByRole('button', { name: '建立' }).click();
  const bar = page.locator('.progress-rel');
  await bar.getByLabel('好感度數值').fill('30');
  await bar.getByLabel('好感度數值').press('Enter');
  await expect(bar.getByRole('meter')).toHaveAttribute('aria-valuenow', '30');
  await bar.getByRole('button', { name: '設定上下限' }).click();
  await bar.getByLabel('上限').fill('60');
  await bar.getByLabel('上限').press('Enter');
  await expect(bar.locator('.progress-fill')).toHaveAttribute('style', /width: 50%/);
  await page.waitForTimeout(500);

  // A second page with the same property: same range.
  await newPageTitled(page, '好感度B');
  await page.keyboard.type('/');
  await page.keyboard.type('數字條', { delay: 20 });
  await page.keyboard.press('Enter');
  await page.getByRole('alertdialog').getByRole('option', { name: /好感度/ }).click();
  await expect(page.locator('.progress-rel').getByRole('meter')).toHaveAttribute('aria-valuemax', '60');
  // Only the number shows, not the upper limit.
  await expect(page.locator('.progress-rel')).not.toContainText('/ 60');
  // The cells style (the property's, so every page follows).
  await page.locator('.progress-rel').getByRole('button', { name: '設定上下限' }).click();
  await page.getByRole('group', { name: '數字條樣式' }).getByRole('button', { name: '格子' }).click();
  await page.locator('.progress-rel').getByLabel('好感度數值').fill('30');
  await page.locator('.progress-rel').getByLabel('好感度數值').press('Enter');
  await expect(page.locator('.progress-rel .progress-cells > span')).toHaveCount(10);
  await expect(page.locator('.progress-rel .progress-cells > span.on')).toHaveCount(5);
  // As it is: 33 of 60 fills five and a half cells.
  await page.locator('.progress-rel').getByLabel('好感度數值').fill('33');
  await page.locator('.progress-rel').getByLabel('好感度數值').press('Enter');
  await expect(page.locator('.progress-rel .progress-cells > span.on')).toHaveCount(5);
  await expect(page.locator('.progress-rel .progress-cells > span.part')).toHaveAttribute('style', /--fill: 50(\.0+\d*)?%/);
  // Decimals: up to three as needed, or a fixed number (zeros too), switched on and off.
  await page.locator('.progress-rel').getByLabel('好感度數值').fill('12.34567');
  await page.locator('.progress-rel').getByLabel('好感度數值').press('Enter');
  await expect(page.locator('.progress-rel').getByLabel('好感度數值')).toHaveValue('12.346');
  await page.getByRole('checkbox', { name: '固定小數位數' }).check();
  await page.getByRole('group', { name: '小數位數' }).getByRole('button', { name: '2 位' }).click();
  await expect(page.locator('.progress-rel').getByLabel('好感度數值')).toHaveValue('12.35');
  await page.locator('.progress-rel').getByLabel('好感度數值').fill('30');
  await page.locator('.progress-rel').getByLabel('好感度數值').press('Enter');
  await expect(page.locator('.progress-rel').getByLabel('好感度數值')).toHaveValue('30.00');
  await page.getByRole('checkbox', { name: '固定小數位數' }).uncheck();
  await expect(page.locator('.progress-rel').getByLabel('好感度數值')).toHaveValue('30');
  await expect(page.getByRole('group', { name: '小數位數' })).toHaveCount(0);
  // A second 數字條 in the same page: both are the page's properties.
  await page.locator('.editor .editable').last().click();
  await page.keyboard.type('/');
  await page.keyboard.type('數字條', { delay: 20 });
  await page.keyboard.press('Enter');
  await page.getByRole('alertdialog').getByRole('option', { name: /新增數字條屬性/ }).click();
  await page.getByRole('alertdialog').getByRole('textbox').fill('體力');
  await page.getByRole('alertdialog').getByRole('button', { name: '建立' }).click();
  await expect(page.locator('.progress-rel')).toHaveCount(2);
  await page.locator('.topbar').getByRole('button', { name: '屬性', exact: true }).click();
  await expect(page.getByRole('button', { name: '編輯屬性 好感度' })).toBeVisible();
  await expect(page.getByRole('button', { name: '編輯屬性 體力' })).toBeVisible();
  if (isMobile(page)) await page.getByRole('button', { name: '關閉屬性面板' }).click();
  // The property's range is in the library too.
  await page.goto('/#/library/relations');
  await expect(page.locator('.rel-table-sub', { hasText: '「好感度」' }).getByLabel('上限')).toHaveValue('60');
});

test('數字條: a number typed shows on the bar at once and is kept without leaving the field', async ({ page }) => {
  await newPageTitled(page, '數值頁');
  for (const [i, name] of ['好感度', '體力'].entries()) {
    if (i) await page.locator('.editor .editable').last().click();
    await slash(page, '數字條');
    const d = page.getByRole('alertdialog');
    await expect(d).toBeVisible();
    if (await d.getByRole('option').count()) await d.getByRole('option', { name: /新增數字條屬性/ }).click();
    await d.getByRole('textbox').fill(name);
    await d.getByRole('button', { name: '建立' }).click();
    await expect(page.locator('.progress-rel')).toHaveCount(i + 1);
  }
  const url = page.url();
  const field = (name: string) => page.getByLabel(`${name}數值`);
  const meter = (i: number) => page.locator('.progress-rel').nth(i).getByRole('meter');
  // Shown while typing; the field keeps the focus and what is typed.
  await field('好感度').click();
  await page.keyboard.type('4');
  await expect(meter(0)).toHaveAttribute('aria-valuenow', '4');
  await page.waitForTimeout(900);
  await page.keyboard.type('2');
  await expect(field('好感度')).toBeFocused();
  await expect(field('好感度')).toHaveValue('42');
  await expect(meter(0)).toHaveAttribute('aria-valuenow', '42');
  // To another page at once, as a swipe or the back gesture does: nothing took the focus away.
  await page.evaluate(() => (location.hash = '#/tasks'));
  await expect(field('好感度')).toHaveCount(0);
  await page.evaluate((u) => (location.hash = new URL(u).hash), url);
  await expect(field('好感度')).toHaveValue('42');
  await expect(meter(0)).toHaveAttribute('aria-valuenow', '42');
  // One right after the other: both are kept, also when the app is closed on the second.
  await field('好感度').fill('55');
  await field('體力').fill('70');
  await page.waitForTimeout(900);
  await page.reload();
  await expect(field('好感度')).toHaveValue('55');
  await expect(field('體力')).toHaveValue('70');
  // Emptied: no value.
  await field('體力').fill('');
  await field('體力').press('Enter');
  await expect(meter(1)).not.toHaveAttribute('aria-valuenow', '70');
});

/** Drag a card by its ⠿ grip onto another card (pointer events, as a finger or the mouse sends them). */
async function dragCard(page: Page, grip: string, onto: string, where: 'above' | 'below') {
  // Where they are once what comes in or goes has come to rest.
  await expect.poll(() => page.evaluate(() => document.getAnimations().filter((x) => x.playState === 'running' && x.effect?.getComputedTiming().iterations !== Infinity).length)).toBe(0);
  const from = (await page.getByLabel(grip).boundingBox())!;
  const to = (await page.getByLabel(onto).boundingBox())!;
  await page.mouse.move(from.x + from.width / 2, from.y + from.height / 2);
  await page.mouse.down();
  const y = where === 'above' ? to.y + 2 : to.y + to.height + 4;
  await page.mouse.move(from.x + from.width / 2, (from.y + y) / 2, { steps: 4 });
  await page.mouse.move(to.x + to.width / 2, y, { steps: 6 });
  await page.mouse.up();
}

test('編輯首頁: widgets are removed, reordered and added back', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.home-body .objlist-title')).toHaveText(['⭐ 我的最愛', '🕘 最近編輯', '🗓️ 編輯紀錄']);
  await page.getByRole('button', { name: '編輯首頁' }).click();
  await page.getByRole('button', { name: '移除 我的最愛' }).click();
  await page.getByRole('button', { name: '移除 繼續編輯...' }).click();
  await expect(page.getByLabel('拖曳 繼續編輯...')).toHaveCount(0);
  await page.locator('.home-editor').getByRole('button', { name: '新增小工具' }).click();
  await page.getByRole('menuitem', { name: '我的最愛' }).click();
  // Dragged (⠿) above 編輯紀錄.
  await dragCard(page, '拖曳 我的最愛', '拖曳 編輯紀錄', 'above');
  await page.getByRole('button', { name: '完成' }).click();
  await expect(page.locator('.home-body .objlist-title')).toHaveText(['🕘 最近編輯', '⭐ 我的最愛', '🗓️ 編輯紀錄']);
  await expect(page.getByRole('region', { name: '繼續編輯...' })).toHaveCount(0);
  await page.getByRole('button', { name: '編輯首頁' }).click();
  await page.getByRole('button', { name: '移除 最近編輯' }).click();
  await page.locator('.home-editor').getByRole('button', { name: '新增小工具' }).click();
  await page.getByRole('menuitem', { name: '繼續編輯...' }).click();
  await page.getByRole('button', { name: '完成' }).click();
  await expect(page.locator('.home-body .objlist-title')).toHaveText(['⭐ 我的最愛', '🗓️ 編輯紀錄']);
  await expect(page.getByRole('region', { name: '繼續編輯...' })).toBeVisible();
});

test('properties: a type gets one from the page panel; its format and options are edited', async ({ page }) => {
  await newPageTitled(page, '屬性測試');
  const panel = page.getByRole('complementary', { name: '屬性' });
  if (!(await panel.isVisible())) await page.locator('.topbar').getByRole('button', { name: '屬性', exact: true }).click();
  await panel.getByRole('button', { name: '編輯類型的屬性' }).click();
  await expect(page.locator('.title-like')).toHaveValue('頁面');
  await page.getByRole('button', { name: '新增屬性' }).click();
  await page.getByPlaceholder('搜尋或建立屬性…').fill('心情');
  await page.getByRole('button', { name: '建立屬性「心情」' }).click();
  await page.locator('.popover .menu-item', { hasText: '單選' }).click();
  await page.getByRole('button', { name: '編輯屬性 心情' }).click();
  const ed = page.getByLabel('編輯屬性 心情');
  await ed.getByLabel('新增選項').fill('開心');
  await ed.getByLabel('新增選項').press('Enter');
  await expect(ed.getByLabel('選項名稱 開心')).toBeVisible();
  await ed.getByLabel('屬性名稱').fill('今日心情');
  await ed.getByLabel('屬性名稱').press('Enter');
  await expect(page.getByRole('button', { name: '編輯屬性 今日心情' })).toBeVisible();
  // 建立副本: next to it in the type, with its options, and ready to be given its name.
  await ed.or(page.getByLabel('編輯屬性 今日心情')).getByRole('button', { name: '建立副本' }).click();
  const copy = page.locator('.rel-editor[aria-label="編輯屬性 今日心情 副本"]');
  await expect(copy.getByLabel('選項名稱 開心')).toBeVisible();
  await expect(copy.getByLabel('屬性名稱')).toBeFocused();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/dup-${test.info().project.name}.png` });
  await page.keyboard.type('昨日心情');
  await page.keyboard.press('Enter');
  await expect(page.locator('.rel-table .rel-name-btn').filter({ hasText: '日心情' })).toHaveText([/今日心情/, /昨日心情/]);
});

test('資料庫 › 屬性: properties are filtered by format, by type and by name', async ({ page }) => {
  await page.goto('/#/library/relations');
  const rows = page.locator('.rel-table > .rel-table-row');
  // Names are editable inputs (or plain text for system ones).
  const names = () => rows.evaluateAll((els) => els.map((e) => (e.querySelector('input') as HTMLInputElement | null)?.value ?? e.querySelector('.grow')?.textContent ?? ''));
  await expect.poll(names).toContain('截止日期');
  const all = (await names()).length;
  const chips = page.getByRole('group', { name: '依格式篩選' });
  await chips.getByRole('button', { name: /單選/ }).click();
  await expect.poll(async () => (await names()).sort()).toEqual(['優先度', '狀態'].sort());
  await chips.getByRole('button', { name: /全部/ }).click();
  await expect.poll(async () => (await names()).length).toBe(all);
  await page.getByLabel('搜尋屬性').fill('日期');
  await expect.poll(names).toContain('截止日期');
  await expect.poll(names).not.toContain('狀態');
  await page.getByLabel('搜尋屬性').fill('');
  await page.getByRole('button', { name: '用在類型' }).click();
  await page.getByRole('option', { name: '人物' }).click();
  await expect.poll(names).toContain('電子郵件');
  await expect.poll(names).not.toContain('優先度');
});

test('the home page has a cover and an avatar, set while editing it', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '編輯首頁' }).click();
  await page.getByRole('button', { name: /新增封面/ }).click();
  await page.locator('.cover-swatch').first().click();
  await expect(page.locator('.home-cover')).toBeVisible();
  await page.getByRole('button', { name: /新增頭像/ }).click();
  await page.locator('.popover .emoji-grid button.emoji').first().click();
  await page.getByRole('button', { name: '完成' }).click();
  await expect(page.locator('.home-cover')).toBeVisible();
  await expect(page.getByRole('button', { name: '首頁頭像' })).toBeVisible();
});

test('template sync: a 數字條 property put in the template appears in the pages made from it', async ({ page }) => {
  // A template for 人物, and a page made from it.
  await page.goto('/#/library/types');
  await page.locator('.type-card', { hasText: '人物' }).click();
  await page.getByRole('button', { name: '新範本' }).click();
  await expect(page.locator('.banner')).toContainText('範本');
  const tplUrl = page.url();
  await page.locator('.title-input').click();
  await page.keyboard.type('人物範本');
  await page.keyboard.press('Enter');
  await page.keyboard.type('## 簡介');
  await page.waitForTimeout(600);
  await page.goto('/');
  await page.locator('.quick-btn', { hasText: '人物' }).click();
  await page.getByRole('alertdialog').getByRole('option', { name: /人物範本/ }).click();
  await page.locator('.title-input').click();
  await page.keyboard.type('麥可爾');
  await page.waitForTimeout(600);
  const objUrl = page.url();

  // Put a 數字條 in the template's body.
  await page.goto(tplUrl);
  await page.locator('.editor .editable', { hasText: '簡介' }).click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/');
  await page.keyboard.type('數字條', { delay: 20 });
  await page.keyboard.press('Enter');
  const dlg = page.getByRole('alertdialog');
  if (await dlg.getByRole('option', { name: /新增數字條屬性/ }).count()) await dlg.getByRole('option', { name: /新增數字條屬性/ }).click();
  await page.getByRole('alertdialog').getByRole('textbox').fill('好感度');
  await page.getByRole('alertdialog').getByRole('button', { name: '建立' }).click();
  await expect(page.locator('.progress-rel')).toBeVisible();
  await page.waitForTimeout(800);

  // The page made from it has it too, and as one of its properties.
  await page.goto(objUrl);
  await expect(page.locator('.title-input')).toHaveText('麥可爾');
  await expect(page.locator('.progress-rel')).toContainText('好感度');
  await page.locator('.topbar').getByRole('button', { name: '屬性', exact: true }).click();
  await expect(page.getByRole('button', { name: '編輯屬性 好感度' })).toBeVisible();
});

test('the on-screen keyboard does not cover the field being edited (Android, edge to edge)', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  await page.goto('/#/library/relations');
  const inputs = page.locator('.rel-table input[aria-label="屬性名稱"]');
  await expect(inputs.first()).toBeVisible();
  // A field near the bottom of the screen.
  const target = inputs.last();
  await target.scrollIntoViewIfNeeded();
  await page.evaluate(() => document.querySelector('.page-scroll')!.scrollBy(0, -10000));
  await page.evaluate(() => {
    const els = [...document.querySelectorAll<HTMLInputElement>('.rel-table input[aria-label="屬性名稱"]')];
    const low = els.find((e) => e.getBoundingClientRect().top > window.innerHeight * 0.7) ?? els[els.length - 1];
    low.focus({ preventScroll: true });
    (window as unknown as { __eyesInsets: (s: string) => void }).__eyesInsets('24,0,24,0,320');
  });
  await page.waitForTimeout(900);
  const { bottom, limit, nav } = await page.evaluate(() => ({
    bottom: document.activeElement!.getBoundingClientRect().bottom,
    limit: window.innerHeight - 320,
    nav: getComputedStyle(document.querySelector('.mobile-nav')!).display,
  }));
  expect(bottom).toBeLessThanOrEqual(limit);
  expect(nav).toBe('none');
  // Keyboard closed: back to full height.
  await page.evaluate(() => (window as unknown as { __eyesInsets: (s: string) => void }).__eyesInsets('24,0,24,0,0'));
  await expect(page.locator('.mobile-nav')).toBeVisible();
});

/** Long-press a row (not being edited), drag to (x, y), let go. Phones. */
async function longPressDrag(page: Page, fromText: string, to: (r: DOMRect) => [number, number], toText: string) {
  await page.evaluate(
    async ([fromText, toText, fn]) => {
      (document.activeElement as HTMLElement | null)?.blur();
      const rows = [...document.querySelectorAll<HTMLElement>('.editor .block-row')];
      const from = rows.find((r) => r.textContent?.includes(fromText))!.querySelector<HTMLElement>('.editable')!;
      const target = rows.find((r) => r.textContent?.includes(toText))!;
      const f = from.getBoundingClientRect();
      const [x, y] = new Function('r', `return (${fn})(r)`)(target.getBoundingClientRect()) as [number, number];
      const touch = (cx: number, cy: number) => new Touch({ identifier: 3, target: from, clientX: cx, clientY: cy });
      const fire = (type: string, cx: number, cy: number) => {
        const t = touch(cx, cy);
        from.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], targetTouches: type === 'touchend' ? [] : [t], changedTouches: [t] }));
      };
      fire('touchstart', f.left + 10, f.top + 5);
      await new Promise((r) => setTimeout(r, 550));
      fire('touchmove', x, (f.top + y) / 2);
      fire('touchmove', x, y);
      fire('touchend', x, y);
    },
    [fromText, toText, to.toString()] as const,
  );
}

test('phones: a block not being edited is moved by long-pressing it', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  await newPageTitled(page, '拖曳測試');
  for (const t of ['第一行', '第二行', '第三行']) {
    await page.keyboard.type(t);
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(500);
  // No grips beside the blocks.
  await expect(page.locator('.editor .block-handles').first()).toBeHidden();
  const texts = () => page.locator('.editor .editable').allTextContents();
  await longPressDrag(page, '第三行', (r) => [r.left + r.width / 2, r.top + 2], '第一行');
  await expect.poll(async () => (await texts()).filter(Boolean).slice(0, 3)).toEqual(['第三行', '第一行', '第二行']);
});

test('a block dropped at the side of another goes beside it (columns)', async ({ page }) => {
  await newPageTitled(page, '並排測試');
  for (const t of ['左邊的段落', '右邊的段落']) {
    await page.keyboard.type(t);
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(500);
  if (isMobile(page)) {
    await longPressDrag(page, '右邊的段落', (r) => [r.right - 6, r.top + r.height / 2], '左邊的段落');
  } else {
    const src = page.locator('.block-row', { has: page.locator('.editable', { hasText: '右邊的段落' }) });
    const dst = page.locator('.block-row', { has: page.locator('.editable', { hasText: '左邊的段落' }) });
    await src.hover();
    const box = (await dst.boundingBox())!;
    await src.getByRole('button', { name: '區塊選單' }).dragTo(dst, { targetPosition: { x: box.width - 8, y: box.height / 2 } });
  }
  await expect(page.locator('.columns-block .column')).toHaveCount(2);
  await expect(page.locator('.columns-block .column').first()).toContainText('左邊的段落');
  await expect(page.locator('.columns-block .column').nth(1)).toContainText('右邊的段落');
});

test('Backspace on an empty line under a 數字條 removes the line, not the 數字條', async ({ page }) => {
  await newPageTitled(page, '退格測試');
  await page.keyboard.type('/');
  await page.keyboard.type('數字條', { delay: 20 });
  await page.keyboard.press('Enter');
  const d = page.getByRole('alertdialog');
  if (await d.getByRole('option', { name: /新增數字條屬性/ }).count()) await d.getByRole('option', { name: /新增數字條屬性/ }).click();
  await page.getByRole('alertdialog').getByRole('textbox').fill('退格度');
  await page.getByRole('alertdialog').getByRole('button', { name: '建立' }).click();
  await expect(page.locator('.progress-rel')).toBeVisible();
  await page.locator('.editor .editable').last().click();
  await page.keyboard.press('Backspace');
  await page.waitForTimeout(400);
  await expect(page.locator('.progress-rel')).toBeVisible();
  await page.keyboard.press('Backspace');
  await expect(page.locator('.progress-rel')).toBeVisible();
});

test('text colour and background: the selection bar on computers, the toolbar on phones', async ({ page }) => {
  await newPageTitled(page, '顏色測試');
  await page.keyboard.type('紅色的字');
  await page.waitForTimeout(300);
  // Select the text.
  await page.locator('.editor .editable', { hasText: '紅色的字' }).evaluate((el) => {
    const r = document.createRange();
    r.selectNodeContents(el);
    const s = window.getSelection()!;
    s.removeAllRanges();
    s.addRange(r);
  });
  if (isMobile(page)) {
    const bar = page.locator('.mobile-kbd-bar');
    // Not on the default toolbar any more: "/", "@" and the indent arrows.
    for (const name of ['指令選單', '提及', '縮排', '取消縮排']) await expect(bar.getByRole('button', { name, exact: true })).toHaveCount(0);
    await bar.getByRole('button', { name: '文字顏色' }).click();
    await page.getByRole('group', { name: '文字顏色' }).getByRole('button', { name: '文字紅' }).click();
  } else {
    await page.locator('.format-bar').getByTitle('文字顏色').click();
    await page.locator('.fmt-palette').getByRole('button', { name: '文字紅' }).click();
  }
  await expect(page.locator('.editor [data-color="red"]')).toHaveText('紅色的字');
  if (isMobile(page)) {
    // Nothing selected: the whole block gets the background.
    await page.locator('.editor .editable', { hasText: '紅色的字' }).click();
    await page.locator('.mobile-kbd-bar').getByRole('button', { name: '背景顏色' }).click();
    await page.getByRole('group', { name: '背景顏色' }).getByRole('button', { name: '背景黃' }).click();
    await expect(page.locator('.editor .block-row.bg-yellow')).toHaveCount(1);
  }
});

test('the / menu stays by what is typed when it opens above the line and gets shorter', async ({ page }) => {
  await newPageTitled(page, '選單位置');
  for (let i = 1; i <= 14; i++) {
    await page.keyboard.type(`第 ${i} 行`);
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(500);
  // A status bar at the top, as on a phone.
  await page.evaluate(() => document.documentElement.style.setProperty('--native-top', '30px'));
  await page.keyboard.type('/');
  const menu = page.locator('.slash');
  await expect(menu).toBeVisible();
  const gap = async () => {
    const line = await page.evaluate(() => document.activeElement!.getBoundingClientRect().top);
    const m = (await menu.boundingBox())!;
    expect(m.y).toBeGreaterThanOrEqual(30);
    return Math.round(line - (m.y + m.height));
  };
  await page.waitForTimeout(250); // it opens with a small movement
  const long = await gap();
  expect(long).toBeGreaterThanOrEqual(-4);
  expect(long).toBeLessThan(24);
  const full = (await menu.boundingBox())!.height;
  await page.keyboard.type('link', { delay: 20 });
  await expect(menu.locator('.slash-item')).toHaveCount(1);
  expect((await menu.boundingBox())!.height).toBeLessThan(full / 2);
  expect(Math.abs((await gap()) - long)).toBeLessThanOrEqual(2);
});

test('the phone toolbar is set in 設定: buttons taken out, put back and reordered', async ({ page }) => {
  await page.goto('/#/settings');
  const card = page.locator('.toolbar-settings');
  await card.getByRole('button', { name: '加入 指令選單' }).click();
  await expect(card.locator('.tool-row').last()).toContainText('指令選單');
  await expect(card.getByRole('button', { name: /上移/ })).toHaveCount(0);
  await dragCard(page, '拖曳 指令選單', '拖曳 收起鍵盤', 'above');
  await card.getByRole('button', { name: '移除 粗體' }).click();
  const names = await card.locator('.tool-row .grow').allTextContents();
  expect(names).toEqual(['待辦', '斜體', '文字顏色', '背景顏色', '區塊選單', '指令選單', '收起鍵盤']);
  if (isMobile(page)) {
    await newPageTitled(page, '工具列測試');
    const bar = page.locator('.mobile-kbd-bar');
    await expect(bar.getByRole('button', { name: '指令選單' })).toBeVisible();
    await expect(bar.getByRole('button', { name: '粗體' })).toHaveCount(0);
  }
});

test('dragging a block sideways on its own row indents or outdents it', async ({ page }) => {
  await newPageTitled(page, '縮排測試');
  await page.keyboard.type('上一行');
  await page.keyboard.press('Enter');
  await page.keyboard.type('要縮排的行');
  await page.waitForTimeout(400);
  const row = page.locator('.block-row', { has: page.locator('.editable', { hasText: '要縮排的行' }) });
  if (isMobile(page)) {
    await longPressDrag(page, '要縮排的行', (r) => [r.left + 110, r.top + r.height / 2], '要縮排的行');
  } else {
    await row.hover();
    const h = (await row.getByRole('button', { name: '區塊選單' }).boundingBox())!;
    const r = (await row.boundingBox())!;
    await row.getByRole('button', { name: '區塊選單' }).dragTo(row, { sourcePosition: { x: 5, y: 5 }, targetPosition: { x: h.x - r.x + 5 + 90, y: r.height / 2 } });
  }
  await expect(row).toHaveAttribute('style', /--indent: 1/);
});

test('phones: the previous / next bar stays above the editing toolbar, and a swipe changes page', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  await page.getByRole('button', { name: '側欄', exact: true }).click();
  await page.locator('.widget-link', { hasText: '我的任務' }).first().click();
  await page.locator('.set').getByRole('tab', { name: '全部任務' }).click();
  await expect(page.locator('.set .grid tbody .name-cell')).toHaveCount(3);
  const names = (await page.locator('.set .grid tbody .name-cell').allTextContents()).map((n) => n.trim());
  await page.locator('.set .grid tbody .name-cell').first().click();
  await expect(page.locator('.title-input')).toHaveText(names[0]);
  // Editing: the bar sits on the toolbar.
  await page.locator('.editor .editable').first().click();
  const bar = page.getByRole('navigation', { name: '同一集合的物件' });
  await expect(page.locator('.mobile-kbd-bar')).toBeVisible();
  await expect(bar).toBeVisible();
  const [b, k] = [await bar.boundingBox(), await page.locator('.mobile-kbd-bar').boundingBox()];
  expect(b!.y + b!.height).toBeLessThanOrEqual(k!.y + 1);
  // The keyboard up or put away: both move together, with no moment where the bar hangs behind.
  const gaps = await page.evaluate(async () => {
    const root = document.documentElement;
    const top = (sel: string) => document.querySelector(sel)!.getBoundingClientRect();
    const out: number[] = [];
    for (const h of ['300px', '0px', '260px', '0px']) {
      root.style.setProperty('--kbd-h', h);
      out.push(Math.round(top('.browse-bar').bottom - top('.mobile-kbd-bar').top));
      await new Promise((r) => setTimeout(r, 600));
      out.push(Math.round(top('.browse-bar').bottom - top('.mobile-kbd-bar').top));
    }
    root.style.removeProperty('--kbd-h');
    return out;
  });
  expect(gaps.map(Math.abs).filter((g) => g > 1)).toEqual([]);
  // A taller toolbar (space for the system's navigation, a bigger font): the bar still sits on top of it.
  await page.evaluate(() => {
    document.documentElement.style.setProperty('--safe-bottom', '40px');
    document.querySelector<HTMLElement>('.mobile-kbd-bar')!.style.height = '64px';
  });
  await expect
    .poll(async () => {
      const [b2, k2] = [await bar.boundingBox(), await page.locator('.mobile-kbd-bar').boundingBox()];
      return Math.round(b2!.y + b2!.height - k2!.y);
    })
    .toBeLessThanOrEqual(1);
  await page.evaluate(() => {
    document.documentElement.style.removeProperty('--safe-bottom');
    document.querySelector<HTMLElement>('.mobile-kbd-bar')!.style.height = '';
  });
  await page.locator('.mobile-kbd-bar').getByRole('button', { name: '收起鍵盤' }).click();
  // A swipe to the left: the next object.
  await page.locator('.page-scroll').evaluate(async (el) => {
    const w = window.innerWidth;
    const y = window.innerHeight / 2;
    const fire = (type: string, x: number) => {
      const t = new Touch({ identifier: 9, target: el, clientX: x, clientY: y });
      el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], targetTouches: type === 'touchend' ? [] : [t], changedTouches: [t] }));
    };
    fire('touchstart', w * 0.8);
    for (const x of [w * 0.75, w * 0.6, w * 0.4, w * 0.3]) {
      fire('touchmove', x);
      await new Promise((r) => setTimeout(r, 16));
    }
    fire('touchend', w * 0.3);
  });
  await expect(page.locator('.title-input')).toHaveText(names[1]);
  await expect(bar).toContainText(`2/3`);
  // Back: the one swiped away from.
  await page.evaluate(() => void (window as unknown as { __eyesBack: () => void }).__eyesBack());
  await expect(page.locator('.title-input')).toHaveText(names[0]);
});

test('going back returns to where the page was scrolled', async ({ page }) => {
  await newPageTitled(page, '長頁面');
  for (let i = 1; i <= 45; i++) {
    await page.keyboard.insertText(`第 ${i} 行`);
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(600);
  const scroller = page.locator('.page-scroll');
  await scroller.evaluate((el) => el.scrollTo(0, 700));
  await expect.poll(() => scroller.evaluate((el) => el.scrollTop)).toBeGreaterThan(600);
  const before = await scroller.evaluate((el) => el.scrollTop);
  // Somewhere else, then back.
  await page.evaluate(() => {
    history.pushState(null, '', '#/settings');
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
  await expect(page.locator('.settings')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.title-input')).toHaveText('長頁面');
  await expect.poll(() => page.locator('.page-scroll').evaluate((el) => el.scrollTop)).toBeGreaterThan(before - 5);
});

/** Change page inside the app (no reload, so saves still under way finish). */
async function go(page: Page, hash: string) {
  await page.evaluate((h) => {
    history.pushState(null, '', h);
    window.dispatchEvent(new HashChangeEvent('hashchange'));
  }, hash);
}

test('空間設定: the home page greeting for each time of day can be changed', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-03-01T20:30:00'));
  await page.goto('/#/settings');
  await page.getByLabel('晚上問候語').fill('辛苦了！');
  await page.getByLabel('晚上問候語').press('Enter');
  await page.getByLabel('早上問候語').fill('早晨');
  await page.getByLabel('早上問候語').press('Enter');
  await go(page, '#/');
  await expect(page.locator('.home-greet')).toContainText('辛苦了！');
  await expect(page.locator('.home-greet')).not.toContainText('辛苦了！，');
  // Emptied: back to the default.
  await go(page, '#/settings');
  await expect(page.getByLabel('晚上問候語')).toHaveValue('辛苦了！');
  await page.getByLabel('晚上問候語').fill('');
  await page.getByLabel('晚上問候語').press('Enter');
  await go(page, '#/');
  await expect(page.locator('.home-greet')).toContainText('晚安，');
});

test('selection mode: several blocks are copied, pasted, cut and deleted together', async ({ page }) => {
  await newPageTitled(page, '多選');
  for (const [i, l] of ['甲段', '乙段', '丙段', '丁段'].entries()) {
    if (i) await page.keyboard.press('Enter');
    await page.keyboard.type(l);
  }
  await page.waitForTimeout(400);
  const row = (t: string) => page.locator('.editor .block-row', { has: page.locator('.editable', { hasText: t }) });
  if (isMobile(page)) {
    await page.locator('.mobile-kbd-bar').getByRole('button', { name: '收起鍵盤' }).click();
    // Held still for a second: selection mode (a shorter hold drags, from 0.42 s on).
    await row('甲段').locator('.editable').evaluate(async (el) => {
      const r = el.getBoundingClientRect();
      const t = new Touch({ identifier: 3, target: el, clientX: r.left + 20, clientY: r.top + 8 });
      el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t], targetTouches: [t], changedTouches: [t] }));
      await new Promise((res) => setTimeout(res, 700));
      if (!document.querySelector('.block-row.dragging')) throw new Error('no drag before a second');
      await new Promise((res) => setTimeout(res, 1000));
      el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t] }));
    });
  } else {
    await row('甲段').hover();
    await row('甲段').getByRole('button', { name: '區塊選單' }).click();
    await page.getByRole('menuitem', { name: '選取多個區塊…' }).click();
  }
  const bar = page.getByRole('toolbar', { name: '已選取的區塊' });
  await expect(bar).toContainText('已選取 1 個');
  await expect(page.locator('.block-row.dragging')).toHaveCount(0);
  await row('乙段').click();
  await expect(bar).toContainText('已選取 2 個');
  await expect(page.locator('.editor .block-row.selected')).toHaveCount(2);
  await bar.getByRole('button', { name: '複製' }).click();
  await expect(bar).toHaveCount(0);
  await expect(page.getByText('已複製 2 個區塊')).toBeVisible();
  // Paste after 丁段.
  await row('丁段').hover();
  if (isMobile(page)) {
    await row('丁段').locator('.editable').click();
    await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).click();
  } else await row('丁段').getByRole('button', { name: '區塊選單' }).click();
  await page.getByRole('menuitem', { name: '選取多個區塊…' }).click();
  await bar.getByRole('button', { name: '貼上' }).click();
  await expect(page.locator('.editor .editable')).toHaveText(['甲段', '乙段', '丙段', '丁段', '甲段', '乙段']);
  // Cut the first two: gone, and pasted back at the end.
  if (isMobile(page)) {
    await row('丙段').locator('.editable').click();
    await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).click();
  } else {
    await row('丙段').hover();
    await row('丙段').getByRole('button', { name: '區塊選單' }).click();
  }
  await page.getByRole('menuitem', { name: '選取多個區塊…' }).click();
  await row('丁段').click();
  await bar.getByRole('button', { name: '剪下' }).click();
  await expect(page.locator('.editor .editable')).toHaveText(['甲段', '乙段', '甲段', '乙段']);
  // Delete all.
  if (isMobile(page)) {
    await page.locator('.editor .editable').first().click();
    await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).click();
  } else {
    await page.locator('.editor .block-row').first().hover();
    await page.locator('.editor .block-row').first().getByRole('button', { name: '區塊選單' }).click();
  }
  await page.getByRole('menuitem', { name: '選取多個區塊…' }).click();
  await bar.getByRole('button', { name: '全選' }).click();
  await expect(bar).toContainText('已選取 4 個');
  await bar.getByRole('button', { name: '刪除' }).click();
  await expect(page.locator('.editor .editable')).toHaveCount(1);
  await expect(page.locator('.editor .editable')).toHaveText('');
  // Paste while typing: the copied blocks come in as blocks.
  await page.locator('.editor .editable').click();
  await page.evaluate(() => {
    const text = JSON.parse(localStorage.getItem('eyes.blockClipboard')!).text as string;
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    document.activeElement!.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
  });
  await expect(page.locator('.editor .editable')).toHaveText(['丙段', '丁段']);
});

test('繼續編輯... is a home block: first on a new home, moved like the others', async ({ page }) => {
  await page.goto('/');
  const order = () =>
    page.locator('.home-body .block-row').evaluateAll((rows) =>
      rows.map((r) => (r.querySelector('.tasks-section') ? '任務' : r.querySelector('.shared-section') ? '已分享項目' : r.querySelector('.edit-todos-section') ? '繼續編輯' : (r.querySelector('.objlist-title, .activity-block')?.textContent ?? '').replace(/[^\p{Script=Han}]/gu, '').slice(0, 4))),
    );
  await expect.poll(order).toEqual(['繼續編輯', '任務', '已分享項目', '我的最愛', '最近編輯', '編輯紀錄']);
  await page.getByRole('button', { name: '編輯首頁' }).click();
  await dragCard(page, '拖曳 繼續編輯...', '拖曳 最近編輯', 'below');
  await page.getByRole('button', { name: '完成' }).click();
  await expect.poll(order).toEqual(['任務', '已分享項目', '我的最愛', '最近編輯', '繼續編輯', '編輯紀錄']);
});

test('a home page from before: 繼續編輯... becomes its first block, once', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByRole('region', { name: '繼續編輯...' })).toBeVisible();
  // As an older version left it: no 繼續編輯 block, no mark.
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open('eyes');
      r.onsuccess = () => res(r.result);
    });
    const all = await new Promise<{ id: string; isHome?: boolean; blocks: { type: string }[]; relations: Record<string, unknown> }[]>((res) => {
      const q = db.transaction('objects').objectStore('objects').getAll();
      q.onsuccess = () => res(q.result);
    });
    const home = all.find((o) => o.isHome)!;
    home.blocks = home.blocks.filter((b) => b.type !== 'editTodos');
    delete home.relations.__editTodosBlock;
    await new Promise((res) => {
      const tx = db.transaction('objects', 'readwrite');
      tx.objectStore('objects').put(home);
      tx.oncomplete = res;
    });
  });
  await page.reload();
  await expect(page.locator('.home-body .block-row').first().locator('.edit-todos-section:not(.shared-section):not(.tasks-section)')).toBeVisible();
  await expect(page.locator('.edit-todos-section:not(.shared-section):not(.tasks-section)')).toHaveCount(1);
  // Taken off: it stays off.
  await page.getByRole('button', { name: '編輯首頁' }).click();
  await page.getByRole('button', { name: '移除 繼續編輯...' }).click();
  await page.getByRole('button', { name: '完成' }).click();
  await page.reload();
  await expect(page.locator('.home-body')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.locator('.edit-todos-section:not(.shared-section):not(.tasks-section)')).toHaveCount(0);
});

test('標題文字底色: a band behind the text of 標題 1, set in 外觀', async ({ page }) => {
  await newPageTitled(page, '標題底色');
  await page.keyboard.type('# 第一章');
  const h1 = page.locator('.editor .b-h1');
  await expect(h1).toHaveText('第一章');
  const deco = () => h1.evaluate((el) => getComputedStyle(el).textDecorationLine + ' ' + getComputedStyle(el).textDecorationThickness);
  expect(await deco()).toMatch(/^underline /);
  const marker = parseFloat((await deco()).split(' ')[1]);
  await page.goto('/#/settings');
  await page.getByRole('group', { name: '標題文字底色' }).getByRole('button', { name: '底色' }).click();
  await page.goBack();
  await expect(h1).toHaveText('第一章');
  expect(parseFloat((await deco()).split(' ')[1])).toBeGreaterThan(marker * 2);
  await page.goto('/#/settings');
  await page.getByRole('group', { name: '標題文字底色' }).getByRole('button', { name: '關閉' }).click();
  await page.goBack();
  await expect(h1).toHaveText('第一章');
  expect(await deco()).toMatch(/^none /);
});

test('目錄: made from the page headings, folded until opened', async ({ page }) => {
  await newPageTitled(page, '目錄測試');
  await slash(page, '目錄');
  await page.keyboard.type('# 第一章');
  await page.keyboard.press('Enter');
  await page.keyboard.type('## 車站');
  await page.keyboard.press('Enter');
  await page.keyboard.type('# 第二章');
  const toc = page.getByRole('navigation', { name: '目錄' });
  await expect(toc.getByRole('button', { name: /目錄/ })).toHaveAttribute('aria-expanded', 'false');
  await expect(toc.locator('.toc-count')).toHaveText('3');
  await expect(toc.locator('.toc-item')).toHaveCount(0);
  await toc.getByRole('button', { name: /目錄/ }).click();
  await expect(toc.locator('.toc-item')).toHaveText(['第一章', '車站', '第二章']);
  await toc.locator('.toc-item', { hasText: '第二章' }).click();
  await expect(page.locator('.editor .b-h1', { hasText: '第二章' })).toBeFocused();
  // Opened again on another visit: folded.
  await page.reload();
  await expect(page.getByRole('navigation', { name: '目錄' }).locator('.toc-item')).toHaveCount(0);
});

test('view tabs are dragged into a new order (mouse, or a finger after a hold)', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  if (isMobile(page)) await page.getByRole('button', { name: '側欄', exact: true }).click();
  await page.locator('.widget-link', { hasText: '我的任務' }).first().click();
  const tabs = page.locator('.set .view-tab');
  await expect(tabs.first()).toBeVisible();
  // Make sure there are three views.
  for (let n = await tabs.count(); n < 3; n++) {
    await page.getByRole('button', { name: '新增檢視' }).click();
    await page.getByRole('menuitem').first().click();
    await expect(tabs).toHaveCount(n + 1);
  }
  const before = (await tabs.allTextContents()).map((t) => t.trim());
  const first = tabs.first();
  const last = tabs.last();
  if (isMobile(page)) {
    // Hold, then move past the last tab, as a finger does.
    await first.evaluate(async (el, toX) => {
      const r = el.getBoundingClientRect();
      const y = r.top + r.height / 2;
      const fire = (type: string, x: number) =>
        (type === 'pointerdown' ? el : document).dispatchEvent(new PointerEvent(type, { pointerType: 'touch', pointerId: 7, isPrimary: true, button: 0, clientX: x, clientY: y, bubbles: true, cancelable: true }));
      fire('pointerdown', r.left + 10);
      await new Promise((res) => setTimeout(res, 450));
      for (let i = 1; i <= 6; i++) {
        fire('pointermove', r.left + 10 + ((toX - r.left - 10) * i) / 6);
        await new Promise((res) => setTimeout(res, 16));
      }
      fire('pointerup', toX);
    }, ((await last.boundingBox())!.x + (await last.boundingBox())!.width - 4));
  } else {
    const a = (await first.boundingBox())!;
    const b = (await last.boundingBox())!;
    await page.mouse.move(a.x + 10, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + 30, a.y + a.height / 2, { steps: 3 });
    await page.mouse.move(b.x + b.width - 4, b.y + b.height / 2, { steps: 8 });
    await page.mouse.up();
  }
  await expect.poll(async () => (await tabs.allTextContents()).map((t) => t.trim())).toEqual([...before.slice(1), before[0]]);
  // A plain tap still opens a tab.
  await tabs.nth(1).click();
  await expect(tabs.nth(1)).toHaveAttribute('aria-selected', 'true');
});

test('phones: the / menu stays above the keyboard and the editing toolbar', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  await newPageTitled(page, '鍵盤與選單');
  for (let i = 1; i <= 14; i++) {
    await page.keyboard.insertText(`第 ${i} 行`);
    await page.keyboard.press('Enter');
  }
  // The keyboard opens (320px), and "/" is typed on a line low on the screen.
  await page.evaluate(() => (window as unknown as { __eyesInsets: (s: string) => void }).__eyesInsets('24,0,24,0,320'));
  await page.waitForTimeout(700);
  await page.keyboard.insertText('/');
  const menu = page.locator('.slash');
  await expect(menu).toBeVisible();
  await page.waitForTimeout(500);
  const box = (await menu.boundingBox())!;
  const bar = (await page.locator('.mobile-kbd-bar').boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(bar.y + 1);
  expect(box.y).toBeGreaterThanOrEqual(0);
  await page.keyboard.press('Escape');
  await page.evaluate(() => (window as unknown as { __eyesInsets: (s: string) => void }).__eyesInsets('24,0,24,0,0'));
});

test('after a / command, the keyboard putting "/" back does not open the menu again', async ({ page }) => {
  await newPageTitled(page, '指令之後');
  await page.keyboard.insertText('一行');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('/');
  await expect(page.locator('.slash')).toBeVisible();
  await page.keyboard.insertText('分隔線');
  await expect(page.locator('.slash .menu-item.active')).toContainText('分隔線');
  // The keyboard is still composing when the command is picked.
  await page.evaluate(() => document.activeElement!.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true })));
  await page.keyboard.press('Enter');
  await expect(page.locator('.slash')).toHaveCount(0);
  await expect(page.locator('.editor .b-divider, .editor .t-divider')).not.toHaveCount(0);
  await page.locator('.editor .editable').first().click();
  await page.keyboard.press('End');
  // What a composing keyboard does once the command has run: "/" comes back, with no typed text.
  await composeText(page, '／');
  await page.waitForTimeout(300);
  await expect(page.locator('.slash')).toHaveCount(0);
  // Typed on purpose a moment later: it opens.
  await page.waitForTimeout(1200);
  await page.keyboard.insertText(' ');
  await page.keyboard.insertText('/');
  await expect(page.locator('.slash')).toBeVisible();
});

test('Enter right after "/…", before the menu shows, does not leave the menu open on the next line', async ({ page }) => {
  await newPageTitled(page, '快打');
  await page.keyboard.insertText('一行');
  await page.keyboard.press('Enter');
  await page.keyboard.insertText('/');
  await page.keyboard.insertText('分隔線');
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  // Either the command ran or the line stayed as text; no menu left over on the new line.
  const open = await page.locator('.slash').count();
  if (open) {
    const active = await page.evaluate(() => (document.activeElement as HTMLElement)?.textContent ?? '');
    expect(active).toContain('/');
  }
});

test('the home cover: an uploaded picture is cropped to the shape of the cover first', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: '編輯首頁' }).click();
  await page.getByRole('button', { name: /新增封面/ }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /從裝置上傳圖片/ }).click();
  await (await chooser).setFiles('public/icon.png');
  const crop = page.getByRole('group', { name: '裁切封面' });
  await expect(crop).toBeVisible();
  const frame = () => crop.getByLabel('裁切範圍').boundingBox();
  // The frame has the cover's shape (3 : 1), and keeps it when resized from a corner.
  await expect.poll(async () => Math.round(((await frame())!.width / (await frame())!.height) * 10) / 10).toBe(3);
  const f = (await frame())!;
  await page.mouse.move(f.x + f.width - 6, f.y + f.height - 6);
  await page.mouse.down();
  await page.mouse.move(f.x + f.width * 0.6, f.y + f.height * 0.2, { steps: 6 });
  await page.mouse.up();
  const g = (await frame())!;
  expect(g.width).toBeLessThan(f.width * 0.8);
  expect(Math.abs(g.width / g.height - 3)).toBeLessThan(0.15);
  await crop.getByRole('button', { name: '完成' }).click();
  await expect(crop).toHaveCount(0);
  const cover = page.locator('.home-cover');
  await expect(cover).toBeVisible();
  const box = (await cover.boundingBox())!;
  expect(Math.abs(box.width / box.height - 3)).toBeLessThan(0.05);
  const bg = await cover.evaluate((el) => getComputedStyle(el).backgroundImage);
  expect(bg).toContain('data:image/jpeg');
});

test('設定: each time of day can have its own home cover', async ({ page }) => {
  await page.clock.setFixedTime(new Date('2026-03-01T20:30:00')); // 晚上
  await page.goto('/#/settings');
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '晚上的封面', exact: true }).click();
  await (await chooser).setFiles('public/icon.png');
  const crop = page.getByRole('group', { name: '晚上的首頁封面' });
  await expect(crop).toBeVisible();
  await crop.getByRole('button', { name: '完成' }).click();
  await expect(page.getByRole('button', { name: '更換晚上的封面' })).toBeVisible();
  await go(page, '#/');
  await expect(page.locator('.home-cover')).toHaveAttribute('style', /blob:/);
  // Another time of day, without its own cover: none here.
  await page.clock.setFixedTime(new Date('2026-03-02T09:00:00'));
  await page.reload();
  await expect(page.locator('.home')).toBeVisible();
  await expect(page.locator('.home-cover')).toHaveCount(0);
  // Taken off again.
  await page.clock.setFixedTime(new Date('2026-03-02T21:00:00'));
  await page.goto('/#/settings');
  await page.getByRole('button', { name: '移除晚上的封面' }).click();
  await expect(page.getByRole('button', { name: '晚上的封面', exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: '移除晚上的封面' })).toHaveCount(0);
});

test('the space avatar: none by default, a picture if chosen, and taken off again', async ({ page }) => {
  await page.goto('/#/settings');
  const btn = page.getByRole('button', { name: '空間頭像' });
  await expect(btn.locator('img')).toHaveCount(0);
  await btn.click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: /上傳圖片作為頭像/ }).click();
  await (await chooser).setFiles('public/icon.png');
  await expect(btn.locator('img.space-icon')).toBeVisible();
  await page.goto('/');
  await expect(page.locator('.home-greet img.space-icon')).toBeVisible();
  await page.goto('/#/settings');
  await page.getByRole('button', { name: '空間頭像' }).click();
  await page.getByRole('button', { name: '移除頭像' }).click();
  await expect(page.getByRole('button', { name: '空間頭像' }).locator('img')).toHaveCount(0);
});

test('tags get an icon, and a view can show them as icons only', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  if (isMobile(page)) await page.getByRole('button', { name: '側欄', exact: true }).click();
  await page.locator('.widget-link', { hasText: '我的任務' }).first().click();
  await page.locator('.set').getByRole('tab', { name: '全部任務' }).click();
  await page.locator('.set .grid tbody .name-cell').first().click();
  const panel = page.getByRole('complementary', { name: '屬性' });
  if (!(await panel.isVisible())) await page.locator('.topbar').getByRole('button', { name: '屬性', exact: true }).click();
  const open = () => panel.locator('.rel-row', { hasText: '狀態' }).locator('.value, .rel-value, button').last().click();
  await open();
  // The option this task has (pick the first if it has none; that closes the list).
  if (!(await page.locator('.option-row.selected').count())) {
    await page.locator('.option-row').first().locator('.menu-item.grow').click();
    await open();
  }
  const row = page.locator('.option-row.selected').first();
  await row.getByRole('button', { name: '編輯選項' }).click();
  await page.getByRole('button', { name: /選項圖示/ }).first().click();
  // The picker is a window of its own; the options list stays open behind it.
  const pick = page.getByRole('dialog', { name: /的圖示/ });
  await expect(pick).toBeVisible();
  await pick.locator('.emoji-grid button.emoji').first().click();
  await expect(pick).toHaveCount(0);
  await expect(row.locator('.tag-icon')).toHaveCount(1);
  await page.keyboard.press('Escape');
  await page.waitForTimeout(400);
  await page.goto('/');
  if (isMobile(page)) await page.getByRole('button', { name: '側欄', exact: true }).click();
  await page.locator('.widget-link', { hasText: '我的任務' }).first().click();
  await page.locator('.set').getByRole('tab', { name: '全部任務' }).click();
  // In the set's view: 狀態 shown as icons only.
  await page.locator('.set').getByRole('button', { name: '檢視設定' }).click();
  await page.locator('.view-settings').getByRole('button', { name: '欄位', exact: true }).click();
  await page.getByRole('button', { name: '狀態 只顯示圖示' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.set .tag-icon-only').first()).toBeVisible();
});

test('版本記錄: an earlier state of a page is shown and put back', async ({ page }) => {
  await newPageTitled(page, '版本測試');
  await page.keyboard.type('第一版的內容');
  await page.waitForTimeout(800);
  await page.locator('.topbar').getByRole('button', { name: '更多' }).click();
  await page.getByRole('menuitem', { name: '版本記錄…' }).click();
  const dlg = page.getByRole('listbox', { name: '版本' });
  await expect(dlg.getByRole('option')).not.toHaveCount(0);
  // The earliest one is the page before anything was written.
  await dlg.getByRole('option').last().click();
  await expect(page.getByLabel('版本內容')).not.toContainText('第一版的內容');
  await page.keyboard.press('Escape');
  // Now restore it: the text goes, and the current text is kept as a version.
  await page.locator('.topbar').getByRole('button', { name: '更多' }).click();
  await page.getByRole('menuitem', { name: '版本記錄…' }).click();
  await page.getByRole('listbox', { name: '版本' }).getByRole('option').last().click();
  await page.getByRole('button', { name: '還原此版本' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: '還原' }).click();
  await expect(page.locator('.editor')).not.toContainText('第一版的內容');
  await page.locator('.topbar').getByRole('button', { name: '更多' }).click();
  await page.getByRole('menuitem', { name: '版本記錄…' }).click();
  await page.getByRole('listbox', { name: '版本' }).getByRole('option').first().click();
  await expect(page.getByLabel('版本內容')).toContainText('第一版的內容');
  await expect(page.getByRole('listbox', { name: '版本' }).getByRole('option').first()).toContainText('還原前');
});

test('表情符號: pixel pictures by default, the standard ones when switched', async ({ page }) => {
  await page.goto('/#/settings');
  const preview = page.locator('.emoji-style-preview');
  // Every one of them in pixel style: the pack's, and Noto made pixel-sized for the rest (👶).
  await expect(preview.locator('.emo-px')).toHaveCount(6);
  await expect(preview.locator('.emo-px[aria-label="👶"]')).toHaveAttribute('style', /notopx/);
  await expect(preview).toContainText('😀'); // the emoji is still in the text
  await page.getByRole('group', { name: '表情符號樣式' }).getByRole('button', { name: '標準' }).click();
  await expect(preview.locator('.emo-px')).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('group', { name: '表情符號樣式' }).getByRole('button', { name: '標準' })).toHaveAttribute('aria-pressed', 'true');
});

test('phones: the colour row shows every colour, and a swipe over it picks none', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  await newPageTitled(page, '顏色列');
  await page.keyboard.type('一段文字');
  await page.locator('.mobile-kbd-bar').getByRole('button', { name: '背景顏色' }).click();
  const row = page.getByRole('group', { name: '背景顏色' });
  await expect(row).toBeVisible();
  const vw = page.viewportSize()!.width;
  for (const b of await row.getByRole('button').all()) {
    const box = (await b.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(vw);
  }
  // A swipe that starts on one colour and ends on another: nothing is picked.
  await row.getByRole('button', { name: '背景紅' }).evaluate(async (el) => {
    const r = el.getBoundingClientRect();
    const t0 = new Touch({ identifier: 5, target: el, clientX: r.left + 5, clientY: r.top + 5 });
    const t1 = new Touch({ identifier: 5, target: el, clientX: r.left + 70, clientY: r.top + 8 });
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t0], targetTouches: [t0], changedTouches: [t0] }));
    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t1] }));
  });
  await page.waitForTimeout(200);
  await expect(row).toBeVisible();
  await expect(page.locator('.editor .block-row').first()).not.toHaveClass(/bg-red/);
  // A tap picks it.
  await row.getByRole('button', { name: '背景紅' }).evaluate((el) => {
    const r = el.getBoundingClientRect();
    const t = new Touch({ identifier: 6, target: el, clientX: r.left + 5, clientY: r.top + 5 });
    el.dispatchEvent(new TouchEvent('touchstart', { bubbles: true, cancelable: true, touches: [t], targetTouches: [t], changedTouches: [t] }));
    el.dispatchEvent(new TouchEvent('touchend', { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t] }));
  });
  await expect(page.locator('.editor .bg-red')).toHaveCount(1);
});

test('home: pinned pages and sets can be squares, side by side', async ({ page }) => {
  // Pin a set and two pages to the home page.
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  if (isMobile(page)) await page.getByRole('button', { name: '側欄', exact: true }).click();
  await page.locator('.widget-link', { hasText: '我的任務' }).first().click();
  const pin = async () => {
    await page.locator('.topbar').getByRole('button', { name: '更多' }).click();
    await page.getByRole('menuitem', { name: '釘選到首頁' }).click();
    await expect(page.getByText('已釘選到首頁')).toBeVisible();
  };
  await pin();
  for (const name of ['甲頁', '乙頁']) {
    await newPageTitled(page, name);
    await page.waitForTimeout(300);
    await pin();
  }
  await page.goto('/');
  await page.getByRole('button', { name: '編輯首頁' }).click();
  for (const n of ['我的任務', '甲頁', '乙頁']) await page.getByRole('group', { name: `${n} 的顯示方式` }).getByRole('button', { name: '方塊' }).click();
  await page.getByRole('button', { name: '完成' }).click();
  const tiles = page.locator('.home-body .tile-card');
  await expect(tiles).toHaveCount(3);
  await expect(tiles.nth(0)).toContainText('個物件');
  const [a, b] = [await tiles.nth(1).boundingBox(), await tiles.nth(2).boundingBox()];
  expect(Math.abs(a!.y - b!.y)).toBeLessThan(2); // same row
  expect(Math.abs(a!.width - a!.height)).toBeLessThan(2); // square
  await tiles.nth(1).click();
  await expect(page.locator('.title-input')).toHaveText('甲頁');
});

test('the back button (Android): one step back, panels and selection first, home, then out', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  const back = () => page.evaluate(() => (window as unknown as { __eyesBack: () => string }).__eyesBack());
  const title = () => page.evaluate(() => (document.querySelector('.title-input')?.textContent ?? document.querySelector('.page-title')?.textContent ?? (document.querySelector('.home') ? 'home' : '?')).trim());
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  await page.getByRole('button', { name: '側欄', exact: true }).click();
  await page.locator('.widget-link', { hasText: '我的任務' }).first().click();
  await expect(page.locator('.title-input')).toHaveText('我的任務');
  await page.locator('.set').getByRole('tab', { name: '全部任務' }).click();
  const second = (await page.locator('.set .grid tbody .name-cell').first().textContent())!.trim();
  await page.locator('.set .grid tbody .name-cell').first().click();
  await expect(page.locator('.title-input')).toHaveText(second);
  // Selection mode: back leaves it, and stays on the page.
  await page.locator('.editor .editable').first().click();
  await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).click();
  await page.getByRole('menuitem', { name: '選取多個區塊…' }).click();
  await expect(page.getByRole('toolbar', { name: '已選取的區塊' })).toBeVisible();
  expect(await back()).toBe('back');
  await expect(page.getByRole('toolbar', { name: '已選取的區塊' })).toHaveCount(0);
  await expect(page.locator('.title-input')).toHaveText(second);
  // Settings, through the sidebar: back returns to the page, then the set, then home.
  await page.getByRole('button', { name: '側欄', exact: true }).click();
  await page.getByRole('button', { name: '設定', exact: true }).click();
  await expect(page.locator('.page-title')).toHaveText('設定');
  expect(await back()).toBe('back');
  await expect.poll(title).toBe(second);
  await back();
  await expect.poll(title).toBe('我的任務');
  await back();
  await expect.poll(title).toBe('home');
  // On the home page with nothing before: out of the app.
  await expect.poll(back).toBe('exit');
  // Opened straight on a page (as after a restart): back goes home first.
  await page.goto('/#/settings');
  await expect(page.locator('.page-title')).toHaveText('設定');
  expect(await back()).toBe('home');
  await expect.poll(title).toBe('home');
  expect(await back()).toBe('exit');
});

test('a block dropped near the text of another goes above or below it, not beside it', async ({ page }) => {
  await newPageTitled(page, '中間放置');
  for (const t of ['第一段', '第二段', '第三段']) {
    await page.keyboard.type(t);
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(500);
  const texts = () => page.locator('.editor .editable').allTextContents();
  if (isMobile(page)) {
    // Over the lower part of 第一段, near its text (the left of the row).
    await longPressDrag(page, '第三段', (r) => [r.left + 30, r.top + r.height * 0.75], '第一段');
  } else {
    const src = page.locator('.block-row', { has: page.locator('.editable', { hasText: '第三段' }) });
    const dst = page.locator('.block-row', { has: page.locator('.editable', { hasText: '第一段' }) });
    await src.hover();
    const box = (await dst.boundingBox())!;
    await src.getByRole('button', { name: '區塊選單' }).dragTo(dst, { targetPosition: { x: 30, y: box.height * 0.75 } });
  }
  await expect.poll(async () => (await texts()).filter(Boolean).slice(0, 3)).toEqual(['第一段', '第三段', '第二段']);
  await expect(page.locator('.columns-block')).toHaveCount(0);
});

test('computers: a box dragged beside the text selects blocks; Delete removes them', async ({ page }) => {
  test.skip(isMobile(page), 'computers only');
  await newPageTitled(page, '框選');
  for (const t of ['一', '二', '三', '四']) {
    await page.keyboard.type(`第${t}段`);
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(500);
  const row = (t: string) => page.locator('.editor > .block-row', { has: page.locator('.editable', { hasText: t }) });
  const a = (await row('第一段').boundingBox())!;
  const c = (await row('第三段').boundingBox())!;
  // From the margin left of the text, down over three blocks.
  await page.mouse.move(a.x - 70, a.y + 4);
  await page.mouse.down();
  await page.mouse.move(a.x - 40, c.y + 6, { steps: 8 });
  await expect(page.locator('.select-marquee')).toBeVisible();
  await page.mouse.up();
  await expect(page.locator('.select-marquee')).toHaveCount(0);
  await expect(page.getByRole('toolbar', { name: '已選取的區塊' })).toContainText('已選取 3 個');
  await page.keyboard.press('Delete');
  await expect.poll(async () => (await page.locator('.editor .editable').allTextContents()).filter(Boolean)).toEqual(['第四段']);
  await expect(page.getByRole('toolbar', { name: '已選取的區塊' })).toHaveCount(0);
});

test('a new page offers its templates at the top, those of other types too', async ({ page }) => {
  // A template for 人物.
  await page.goto('/#/library/types');
  await page.locator('.type-card', { hasText: '人物' }).click();
  await page.getByRole('button', { name: '新範本' }).click();
  await page.locator('.title-input').click();
  await page.keyboard.type('人物範本');
  await page.keyboard.press('Enter');
  await page.keyboard.type('## 簡介');
  await page.waitForTimeout(600);
  // A plain page: 頁面 has no template, but the sheet offers those of other types.
  await page.goto('/');
  const plus = isMobile(page) ? page.locator('.fab') : page.locator('.sidebar').getByRole('button', { name: '新增物件' });
  const sheet = page.getByRole('alertdialog', { name: '選擇範本' });
  await plus.click();
  await sheet.getByRole('button', { name: '人物' }).click();
  await sheet.getByRole('option', { name: /人物範本/ }).click();
  await expect(page.locator('.editor')).toContainText('簡介');
  await expect(page.locator('.page-head')).toContainText('人物');
  // Blank, of the type picked on top; the page's bar opens the sheet again.
  await plus.click();
  await sheet.getByRole('button', { name: '頁面' }).click();
  await sheet.getByRole('option', { name: '空白' }).click();
  const bar = page.getByRole('group', { name: '選擇範本' });
  await expect(bar).toBeVisible();
  await bar.getByRole('button', { name: /選擇範本/ }).click();
  await sheet.getByRole('option', { name: /人物範本/ }).click();
  await expect(page.locator('.editor')).toContainText('簡介');
  await expect(bar).toHaveCount(0);
  await expect(page.locator('.page-head')).toContainText('人物');
  // Closed, the bar stays away.
  await plus.click();
  await sheet.getByRole('button', { name: '頁面' }).click();
  await sheet.getByRole('option', { name: '空白' }).click();
  await bar.getByRole('button', { name: '不用範本' }).click();
  await expect(bar).toHaveCount(0);
});

test('a 純純寫作 backup comes in from the settings: one page, with books, volumes and documents as linked pages', async ({ page }) => {
  await page.goto('/#/settings');
  await page.getByRole('button', { name: /匯入與匯出/ }).click();
  const chooser = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '選擇純純寫作備份檔…' }).click();
  await (await chooser).setFiles('tests/fixtures/pureWriter.pwb');
  // The trash, the deleted book, volume and document stay out.
  const confirm = page.getByRole('alertdialog');
  await expect(confirm).toContainText('2 本書、2 卷、5 篇文件', { timeout: 20000 });
  await confirm.getByRole('button', { name: '匯入' }).click();
  await expect(page.locator('.toast', { hasText: '匯入完成：新增 9' })).toBeVisible();
  const cards = page.locator('.editor .link-card');
  await expect(cards).toHaveText([/海上的燈塔/, /靈感雜記/]);
  await cards.filter({ hasText: '海上的燈塔' }).click();
  await expect(page.locator('.title-input')).toHaveText('海上的燈塔');
  await expect(page.locator('.editor .link-card')).toHaveText([/序章/, /第一卷 啟程/, /第二卷 風暴/]);
  await page.locator('.editor .link-card', { hasText: '第一卷 啟程' }).click();
  await expect(page.locator('.editor .link-card')).toHaveText([/第一章 守望者/, /第二章 霧/]);
  await page.locator('.editor .link-card', { hasText: '第二章 霧' }).click();
  await expect(page.locator('.editor .editable')).toHaveText(['霧從海面升起。', '她數著燈光。']);
  // Importing again adds nothing.
  await page.goto('/#/settings/transfer');
  const again = page.waitForEvent('filechooser');
  await page.getByRole('button', { name: '選擇純純寫作備份檔…' }).click();
  await (await again).setFiles('tests/fixtures/pureWriter.pwb');
  await page.getByRole('alertdialog').getByRole('button', { name: '匯入' }).click();
  await expect(page.locator('.toast', { hasText: '新增 0' })).toBeVisible();
  await expect(page.locator('.title-input')).toHaveText('純純寫作');
  await expect(page.locator('.editor .link-card')).toHaveCount(2);
  // In the sidebar, as a tree.
  if (isMobile(page)) await page.getByRole('button', { name: '側欄', exact: true }).click();
  await expect(page.locator('.sidebar .widget').filter({ has: page.locator('.widget-title', { hasText: '純純寫作' }) })).toContainText('海上的燈塔');
});

test('phones: on a long page reached by a swipe, the 已選取 bar is on the screen', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  await page.getByRole('button', { name: '側欄', exact: true }).click();
  await page.locator('.widget-link', { hasText: '我的任務' }).first().click();
  await page.locator('.set').getByRole('tab', { name: '全部任務' }).click();
  await page.locator('.set .grid tbody .name-cell').first().click();
  await expect(page.locator('.browse-bar')).toBeVisible();
  const first = await page.locator('.title-input').textContent();
  // A swipe to the left: the next one (it slides in).
  await page.locator('.page-scroll').evaluate(async (el) => {
    const w = window.innerWidth;
    const y = window.innerHeight / 2;
    const fire = (type: string, x: number) => {
      const t = new Touch({ identifier: 9, target: el, clientX: x, clientY: y });
      el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], targetTouches: type === 'touchend' ? [] : [t], changedTouches: [t] }));
    };
    fire('touchstart', w * 0.8);
    for (const x of [w * 0.75, w * 0.6, w * 0.4, w * 0.3]) {
      fire('touchmove', x);
      await new Promise((r) => setTimeout(r, 16));
    }
    fire('touchend', w * 0.3);
  });
  await expect(page.locator('.title-input')).not.toHaveText(first!);
  await page.waitForTimeout(500); // the slide-in is over
  await page.locator('.editor .editable').first().click();
  for (let i = 0; i < 30; i++) {
    await page.keyboard.type(`第 ${i} 行`);
    await page.keyboard.press('Enter');
  }
  await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).click();
  await page.getByRole('menuitem', { name: '選取多個區塊…' }).click();
  const bar = page.getByRole('toolbar', { name: '已選取的區塊' });
  await expect(bar).toBeVisible();
  await expect(bar).toBeInViewport({ ratio: 1 });
  await expect(bar.getByRole('button', { name: '複製' })).toBeInViewport();
});

test('Enter in the title makes a new first line; 上方插入 / 下方插入 add a line by the selected block', async ({ page }) => {
  await newPageTitled(page, '插入測試');
  await page.keyboard.type('## 標題下的段落');
  await page.keyboard.press('Enter');
  await page.keyboard.type('第二行');
  await page.waitForTimeout(500);
  const texts = () => page.locator('.editor .editable').allTextContents();
  // Enter at the end of the title: a new line above the heading, with the caret in it.
  await page.locator('.title-input').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('最上面');
  await expect.poll(texts).toEqual(['最上面', '標題下的段落', '第二行']);
  // Again on an empty first line: no second empty line.
  await page.locator('.editor .editable').first().click();
  await page.keyboard.press('Control+a');
  await page.keyboard.press('Backspace');
  await page.locator('.title-input').click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await expect(page.locator('.editor .editable')).toHaveCount(3);
  await page.keyboard.type('又一次');
  await expect.poll(texts).toEqual(['又一次', '標題下的段落', '第二行']);
  // The selection bar: a line above / below the selection.
  const row = page.locator('.editor .block-row', { hasText: '標題下的段落' });
  if (isMobile(page)) {
    await page.locator('.editor .editable', { hasText: '第二行' }).click();
    await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).click();
  } else {
    await row.hover();
    await row.getByRole('button', { name: '區塊選單' }).click();
  }
  await page.getByRole('menuitem', { name: '選取多個區塊…' }).click();
  const bar = page.getByRole('toolbar', { name: '已選取的區塊' });
  if (isMobile(page)) {
    await bar.getByRole('button', { name: '更多' }).click();
    await page.getByRole('menuitem', { name: '下方插入' }).click();
  } else {
    // Computers: every action in the one wide bar.
    await expect(bar.getByRole('button', { name: '更多' })).toHaveCount(0);
    await bar.getByRole('button', { name: '下方插入' }).click();
  }
  await expect(bar).toHaveCount(0);
  await page.keyboard.type('插在下面');
  const after = isMobile(page) ? ['又一次', '標題下的段落', '第二行', '插在下面'] : ['又一次', '標題下的段落', '插在下面', '第二行'];
  await expect.poll(texts).toEqual(after);
  // The block menu: 在上方插入一行.
  const second = page.locator('.editor .block-row', { hasText: '第二行' });
  if (isMobile(page)) {
    await page.locator('.editor .editable', { hasText: '第二行' }).click();
    await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).click();
  } else {
    await second.hover();
    await second.getByRole('button', { name: '區塊選單' }).click();
  }
  await page.getByRole('menuitem', { name: '在上方插入一行' }).click();
  await page.keyboard.type('插在上面');
  await expect.poll(texts).toEqual(isMobile(page) ? ['又一次', '標題下的段落', '插在上面', '第二行', '插在下面'] : ['又一次', '標題下的段落', '插在下面', '插在上面', '第二行']);
});

test('phones: tapping a line the keyboard will cover scrolls it up at once, before the keyboard reports', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  await newPageTitled(page, '鍵盤捲動');
  for (let i = 0; i < 30; i++) {
    await page.keyboard.type(`第 ${i} 行`);
    await page.keyboard.press('Enter');
  }
  const insets = (s: string) => page.evaluate((v) => (window as unknown as { __eyesInsets: (s: string) => void }).__eyesInsets(v), s);
  // The keyboard was up once (320 px), then went down.
  await insets('24,0,24,0,320');
  await page.waitForTimeout(300);
  await insets('24,0,24,0,0');
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await page.evaluate(() => document.querySelector('.page-scroll')!.scrollBy(0, -10000));
  // Tap a line low on the screen; the keyboard has not said anything yet.
  const low = await page.evaluate(() => {
    const els = [...document.querySelectorAll<HTMLElement>('.editor .editable')];
    const el = els.find((e) => e.getBoundingClientRect().top > window.innerHeight * 0.72)!;
    return el.textContent;
  });
  await page.locator('.editor .editable', { hasText: low! }).click();
  await page.waitForTimeout(260);
  const { bottom, limit } = await page.evaluate(() => ({
    bottom: document.activeElement!.getBoundingClientRect().bottom,
    limit: window.innerHeight - 320 - 56,
  }));
  expect(bottom).toBeLessThanOrEqual(limit);
});

test('selection bar (like Anytype): 樣式 and 上移 apply to every selected block; 完成 leaves', async ({ page }) => {
  await newPageTitled(page, '多選樣式');
  for (const t of ['甲', '乙', '丙', '丁']) {
    await page.keyboard.type(t);
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(500);
  const row = (t: string) => page.locator('.editor .block-row').filter({ has: page.locator('.editable', { hasText: new RegExp(`^${t}$`) }) });
  if (isMobile(page)) {
    await page.locator('.editor .editable', { hasText: /^丙$/ }).click();
    await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).click();
  } else {
    await row('丙').hover();
    await row('丙').getByRole('button', { name: '區塊選單' }).click();
  }
  await page.getByRole('menuitem', { name: '選取多個區塊…' }).click();
  await row('丁').click();
  const bar = page.getByRole('toolbar', { name: '已選取的區塊' });
  await expect(bar).toContainText('已選取 2 個');
  // 樣式: both become H3 and red.
  await bar.getByRole('button', { name: '樣式' }).click();
  await page.locator('.popover .select-type', { hasText: '標題 3' }).click();
  await page.locator('.popover').getByRole('button', { name: '文字紅' }).click();
  await page.keyboard.press('Escape');
  await expect(page.locator('.editor .b-h3')).toHaveText(['丙', '丁']);
  await expect(row('丙')).toHaveClass(/fg-red/);
  await expect(row('丁')).toHaveClass(/fg-red/);
  await expect(row('乙')).not.toHaveClass(/fg-red/);
  // Phones: 更多 → 上移: both move up together, still selected (computers drag them).
  if (isMobile(page)) {
    await bar.getByRole('button', { name: '更多' }).click();
    await page.getByRole('menuitem', { name: '上移' }).click();
    await expect.poll(() => page.locator('.editor .editable').allTextContents()).toEqual(['甲', '丙', '丁', '乙', '']);
  } else {
    await expect(bar.getByRole('button', { name: '上移' })).toHaveCount(0);
  }
  await expect(bar).toContainText('已選取 2 個');
  await bar.getByRole('button', { name: '結束選取' }).click();
  await expect(bar).toHaveCount(0);
});

test('across blocks, like Anytype: a text selection dragged out of its block selects whole blocks; on phones a finger slid down the tick boxes', async ({ page }) => {
  await newPageTitled(page, '跨區塊選取');
  for (const t of ['甲行', '乙行', '丙行', '丁行', '戊行']) {
    await page.keyboard.type(t);
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(500);
  const bar = page.getByRole('toolbar', { name: '已選取的區塊' });
  const box = async (t: string) => (await page.locator('.editor .editable', { hasText: new RegExp(`^${t}$`) }).boundingBox())!;
  if (!isMobile(page)) {
    const a = await box('乙行');
    const c = await box('丁行');
    await page.mouse.move(a.x + 4, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + 20, a.y + a.height / 2, { steps: 3 }); // still text, in its block
    await expect(bar).toHaveCount(0);
    await page.mouse.move(c.x + 10, c.y + c.height / 2, { steps: 8 });
    await page.mouse.up();
    await expect(bar).toContainText('已選取 3 個');
    await expect(page.locator('.editor .block-row.selected')).toHaveText(['乙行', '丙行', '丁行']);
    await page.keyboard.press('Delete');
    await expect.poll(() => page.locator('.editor .editable').allTextContents()).toEqual(['甲行', '戊行', '']);
    return;
  }
  // Phones: selection mode, then a finger down the tick boxes from 乙行 to 丁行.
  await page.locator('.editor .editable', { hasText: /^甲行$/ }).click();
  await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).click();
  await page.getByRole('menuitem', { name: '選取多個區塊…' }).click();
  await expect(bar).toContainText('已選取 1 個');
  await page.evaluate(async () => {
    const rows = [...document.querySelectorAll<HTMLElement>('.editor > .block-row')];
    const row = (t: string) => rows.find((r) => r.textContent === t)!;
    const from = row('乙行').getBoundingClientRect();
    const to = row('丁行').getBoundingClientRect();
    const x = from.left + 14;
    const el = row('乙行');
    const fire = (type: string, y: number) => {
      const t = new Touch({ identifier: 5, target: el, clientX: x, clientY: y });
      el.dispatchEvent(new TouchEvent(type, { bubbles: true, cancelable: true, touches: type === 'touchend' ? [] : [t], targetTouches: type === 'touchend' ? [] : [t], changedTouches: [t] }));
    };
    const y0 = from.top + from.height / 2;
    const y1 = to.top + to.height / 2;
    fire('touchstart', y0);
    for (let k = 1; k <= 6; k++) {
      fire('touchmove', y0 + ((y1 - y0) * k) / 6);
      await new Promise((r) => setTimeout(r, 16));
    }
    fire('touchend', y1);
  });
  await expect(bar).toContainText('已選取 4 個');
  await expect(page.locator('.editor .block-row.selected')).toHaveText(['甲行', '乙行', '丙行', '丁行']);
});

test('自動連結: once a word has a main page it is a link wherever it appears (not a backlink); off on one page', async ({ page }) => {
  await newPageTitled(page, '賽琳');
  await page.keyboard.type('掌控企業的上司。');
  await page.waitForTimeout(400);
  await newPageTitled(page, '戰鬥紀錄');
  await page.keyboard.type('今天見到賽琳和她的下屬。');
  await page.waitForTimeout(400);
  const battleUrl = page.url();
  const selectWord = (word: string) =>
    page.evaluate((w) => {
      const el = [...document.querySelectorAll<HTMLElement>('.editor .editable')].find((e) => e.textContent?.includes(w))!;
      el.focus();
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      let n: Node | null;
      while ((n = walker.nextNode())) {
        const i = n.textContent!.indexOf(w);
        if (i >= 0) {
          const r = document.createRange();
          r.setStart(n, i);
          r.setEnd(n, i + w.length);
          getSelection()!.removeAllRanges();
          getSelection()!.addRange(r);
          return;
        }
      }
    }, word);
  const press = async () => {
    if (isMobile(page)) {
      // First in the block's ⋮ menu, while text is selected; nothing appears by itself.
      await expect(page.locator('.mobile-kbd-bar')).not.toContainText('自動連結');
      await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).tap();
      await expect(page.locator('.popover .menu-item').first()).toHaveText(/自動連結|連結選項/);
      await page.locator('.popover .menu-item').first().tap();
      return;
    }
    const b = page.locator('.format-bar .smart-btn');
    await expect(b).toBeVisible();
    await b.dispatchEvent('mousedown');
  };
  /** The words drawn as links on the page. */
  const linked = () => page.evaluate(() => [...((CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights.get('eyes-smart') ?? [])].map((r) => r.toString()));
  await selectWord('賽琳');
  await press();
  const dlg = page.getByRole('alertdialog', { name: '「賽琳」的主頁面' });
  await expect(dlg).toBeVisible();
  await dlg.getByRole('option', { name: /賽琳/ }).first().click();
  await expect.poll(linked).toEqual(['賽琳']);
  // The text itself is unchanged.
  await expect(page.locator('.editor .smart')).toHaveCount(0);
  // Another page, written later: linked too, without asking.
  await newPageTitled(page, '下屬日記');
  await page.keyboard.type('賽琳今天又加班了，賽琳真可怕。');
  await page.locator('.title-input').click();
  await expect.poll(linked).toEqual(['賽琳', '賽琳']);
  expect(await page.locator('.editor .editable').first().evaluate((el) => getComputedStyle(el, '::highlight(eyes-smart)').textDecorationLine)).toBe('underline');
  // A tap on it: the main page; no backlink there.
  const pos = await page.evaluate(() => {
    const r = [...(CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights.get('eyes-smart')!][0].getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (isMobile(page)) await page.touchscreen.tap(pos.x, pos.y);
  else await page.mouse.click(pos.x, pos.y);
  await expect(page.locator('.title-input')).toHaveText('賽琳');
  await expect(page.locator('.backlinks')).toHaveCount(0);
  // Not on its own main page.
  await expect.poll(linked).toEqual([]);
  // Off on one page only.
  await page.goBack();
  await expect(page.locator('.title-input')).toHaveText('下屬日記');
  await expect(page.locator('.editor')).toContainText('賽琳今天又加班了');
  await selectWord('賽琳');
  await press();
  await page.getByRole('alertdialog').getByRole('option', { name: '在此頁取消連結' }).click();
  await expect.poll(linked).toEqual([]);
  await page.goto(battleUrl);
  await expect(page.locator('.title-input')).toHaveText('戰鬥紀錄');
  await expect.poll(linked).toEqual(['賽琳']);
});

test('the title screen: 歡迎回來，(the space) and 點按以開始 once loaded; a key or tap goes in', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('eyes.startScreen', 'on'));
  await page.goto('/');
  const title = page.getByRole('button', { name: '點按以開始' });
  await expect(title).toBeVisible();
  await expect(title.locator('.splash-welcome')).toHaveText('歡迎回來，我的空間');
  await expect(title.locator('.splash-start')).toHaveText('點按以開始');
  // Still there until asked.
  await page.waitForTimeout(1500);
  await expect(title).toBeVisible();
  await page.keyboard.press('Enter');
  await expect(page.locator('.splash')).toHaveCount(0);
  await expect(page.locator('.home')).toBeVisible();
});

/** Hold a finger still on an element (phones). */
async function hold(page: Page, target: Locator, ms: number) {
  const b = (await target.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: b.x + 40, y: b.y + b.height / 2 }] });
  await page.waitForTimeout(ms);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

/** Phones: hold the text being edited, then drag a selection from one block to another (a real drag, as the system does). */
async function selectAcross(page: Page, from: string, a: number, to: string, b: number) {
  const at = (text: string, i: number) =>
    page.evaluate(
      ([t, n]) => {
        const el = [...document.querySelectorAll<HTMLElement>('.editor .editable')].find((e) => e.textContent === t)!;
        const r = document.createRange();
        r.setStart(el.firstChild!, n as number);
        r.setEnd(el.firstChild!, n as number);
        const q = r.getBoundingClientRect();
        return { x: q.left, y: q.top + q.height / 2 };
      },
      [text, i] as const,
    );
  await page.locator('.editor .editable', { hasText: from }).click();
  await hold(page, page.locator('.editor .editable', { hasText: from }), 380);
  await expect(page.locator('.editor[data-span]')).toHaveCount(1);
  const s = await at(from, a);
  const e = await at(to, b);
  await page.waitForTimeout(600); // not the second click of a double click
  await page.mouse.move(s.x, s.y);
  await page.mouse.down();
  await page.mouse.move(e.x, e.y, { steps: 6 });
  await page.mouse.up();
}
const selected = (page: Page) => page.evaluate(() => getSelection()!.toString().replace(/\s+/g, '|'));
const lines = async (page: Page) => (await page.locator('.editor .editable').allTextContents()).filter(Boolean);

test('phones: selected text goes from block to block, no button; copy, delete, type and paste over it', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await newPageTitled(page, '跨區塊文字');
  for (const t of ['第一段文字', '第二段文字', '第三段文字', '第四段文字', '第五段文字']) {
    await page.keyboard.type(t);
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(400);
  await selectAcross(page, '第一段文字', 2, '第三段文字', 3);
  expect(await selected(page)).toBe('段文字|第二段文字|第三段');
  // The keyboard's toolbar is still there: still editing.
  await expect(page.locator('.mobile-kbd-bar')).toBeVisible();
  await page.keyboard.press('Control+c');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('段文字\n第二段文字\n第三段');
  expect(await lines(page)).toHaveLength(5); // copying changes nothing
  // Bold: in every block.
  await page.locator('.mobile-kbd-bar').getByRole('button', { name: '粗體' }).click();
  await expect(page.locator('.editor .editable b')).toHaveCount(3);
  await page.keyboard.press('Backspace');
  await expect.poll(() => lines(page)).toEqual(['第一文字', '第四段文字', '第五段文字']);
  await expect(page.locator('.editor[data-span]')).toHaveCount(0);
  // The caret is where the text was: typing goes on there.
  await page.keyboard.type('改');
  await expect.poll(() => lines(page)).toEqual(['第一改文字', '第四段文字', '第五段文字']);
  // Typed over (a phone keyboard composes).
  await selectAcross(page, '第四段文字', 3, '第五段文字', 3);
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.imeSetComposition', { text: 'ni', selectionStart: 2, selectionEnd: 2 });
  await cdp.send('Input.insertText', { text: '你' });
  await expect.poll(() => lines(page)).toEqual(['第一改文字', '第四段你文字']);
  // Enter over a selection inside one block splits it.
  await selectAcross(page, '第四段你文字', 3, '第四段你文字', 4);
  await page.keyboard.press('Enter');
  await expect.poll(() => lines(page)).toEqual(['第一改文字', '第四段', '文字']);
  // Pasted over.
  await selectAcross(page, '第一改文字', 2, '第四段', 2);
  await page.keyboard.press('Control+v');
  const after = ['第一段文字', '第二段文字', '第三段段', '文字'];
  await expect.poll(() => lines(page)).toEqual(after);
  await page.waitForTimeout(700);
  await page.reload();
  await expect(page.locator('.editor .editable').first()).toBeVisible();
  await expect.poll(() => lines(page)).toEqual(after); // what is seen is what was saved
});

test('phones: a tap ends a selection across blocks and goes on editing there', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  await newPageTitled(page, '點一下');
  for (const t of ['第一段文字', '第二段文字', '第三段文字']) {
    await page.keyboard.type(t);
    await page.keyboard.press('Enter');
  }
  await page.waitForTimeout(400);
  await selectAcross(page, '第一段文字', 2, '第二段文字', 3);
  expect(await selected(page)).toBe('段文字|第二段');
  await page.locator('.editor .editable', { hasText: '第三段文字' }).tap();
  await expect(page.locator('.editor[data-span]')).toHaveCount(0);
  await page.keyboard.press('End');
  await page.keyboard.type('！');
  await expect.poll(() => lines(page)).toEqual(['第一段文字', '第二段文字', '第三段文字！']);
});

test('a page in the bin is gone from the pages it was on, and back in its place when restored', async ({ page }) => {
  await newPageTitled(page, '有卡片');
  await page.keyboard.type('上面一行');
  await page.keyboard.press('Enter');
  await slash(page, '連結到物件');
  await page.locator('.palette-input input').fill('我的任務');
  await page.locator('.palette-item').first().click();
  const card = page.locator('.editor .link-card');
  await expect(card).toBeVisible();
  await page.waitForTimeout(500);
  const archive = (v: boolean) =>
    page.evaluate(async (on) => {
      const req = indexedDB.open('eyes');
      const db: IDBDatabase = await new Promise((r) => (req.onsuccess = () => r(req.result)));
      const st = db.transaction('objects', 'readwrite').objectStore('objects');
      const all: { name: string; isArchived: boolean }[] = await new Promise((r) => {
        const q = st.getAll();
        q.onsuccess = () => r(q.result);
      });
      const o = all.find((x) => x.name === '我的任務')!;
      o.isArchived = on;
      await new Promise((r) => (st.put(o).onsuccess = r));
    }, v);
  await archive(true);
  await page.reload();
  await expect(page.locator('.editor')).toContainText('上面一行');
  await expect(card).toHaveCount(0);
  await expect(page.locator('.editor .block-row.t-link')).toHaveCount(0);
  await archive(false);
  await page.reload();
  await expect(card).toHaveCount(1);
});

test('a page or object card in a page: held (phones) it is selected like any block; right-click has the block actions', async ({ page }) => {
  await newPageTitled(page, '卡片區塊');
  await page.keyboard.type('上面一行');
  await page.keyboard.press('Enter');
  await slash(page, '連結到物件');
  await page.locator('.palette-input input').fill('我的任務');
  await page.locator('.palette-item').first().click();
  await expect(page.locator('.editor .link-card')).toBeVisible();
  await page.waitForTimeout(400);
  const card = page.locator('.editor .link-card');
  const bars = page.getByRole('toolbar', { name: '已選取的區塊' });
  if (isMobile(page)) {
    // With the keyboard up in another block, as when writing.
    await page.locator('.editor .editable', { hasText: '上面一行' }).click();
    await hold(page, card, 1400);
    await expect(bars).toContainText('已選取 1 個');
    await expect(bars.locator('.select-bottom')).toBeVisible();
    await expect(page.locator('.obj-menu')).toHaveCount(0);
    await bars.getByRole('button', { name: '更多' }).click();
    await expect(page.getByRole('menuitem', { name: '在新分頁開啟' })).toBeVisible();
    await page.getByRole('menuitem', { name: '上移' }).click();
    await expect(page.locator('.editor .block-row').first().locator('.link-card')).toHaveCount(1);
    await page.getByRole('button', { name: '結束選取' }).first().click();
    // A shorter hold does too, and a plain tap still opens the page.
    await hold(page, card, 600);
    await expect(bars).toContainText('已選取 1 個');
    await page.getByRole('button', { name: '結束選取' }).first().click();
    await page.waitForTimeout(300);
    await card.tap();
    await expect(page.locator('.title-input')).toHaveText('我的任務');
    return;
  }
  await card.click({ button: 'right' });
  await expect(page.getByRole('menuitem', { name: '開啟', exact: true })).toBeVisible();
  await page.getByRole('menuitem', { name: '上移' }).click();
  await expect(page.locator('.editor .block-row').first().locator('.link-card')).toHaveCount(1);
  await card.click({ button: 'right' });
  await page.getByRole('menuitem', { name: '選取多個區塊…' }).click();
  await expect(bars).toContainText('已選取 1 個');
});

/** The page's blocks: type and text. */
const typed = (page: Page) =>
  page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('.editor > .block-row')]
      .map((r) => `${[...r.classList].find((c) => c.startsWith('t-'))!.slice(2)}:${r.querySelector('.editable')?.textContent ?? ''}`)
      .filter((x) => x !== 'text:'),
  );

test('phones: text copied across blocks keeps headings and lists where it is pasted', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await newPageTitled(page, '來源');
  await page.keyboard.type('## 大綱標題');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- 第一點內容');
  await page.keyboard.press('Enter');
  await page.keyboard.type('第二點內容');
  await page.waitForTimeout(400);
  await selectAcross(page, '大綱標題', 0, '第二點內容', 3);
  await page.keyboard.press('Control+c');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('大綱標題\n• 第一點內容\n• 第二點');
  const html = await page.evaluate(async () => (await (await navigator.clipboard.read())[0].getType('text/html')).text());
  expect(html).toContain('<h2>大綱標題</h2>');
  expect(html).toContain('<li>第一點內容</li>');
  // On another page: a heading and a list again.
  await newPageTitled(page, '目的地');
  await page.keyboard.press('Control+v');
  await expect.poll(() => typed(page)).toEqual(['h2:大綱標題', 'bullet:第一點內容', 'bullet:第二點']);
  await page.keyboard.type('結尾');
  await expect.poll(() => typed(page)).toEqual(['h2:大綱標題', 'bullet:第一點內容', 'bullet:第二點結尾']);
  // From the keyboard's clipboard strip (it types the text, no paste event).
  await newPageTitled(page, '鍵盤貼上');
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('Input.insertText', { text: '大綱標題\n• 第一點內容\n• 第二點' });
  await expect.poll(() => typed(page)).toEqual(['h2:大綱標題', 'bullet:第一點內容', 'bullet:第二點']);
  await page.waitForTimeout(600);
  await page.reload();
  await expect.poll(() => typed(page)).toEqual(['h2:大綱標題', 'bullet:第一點內容', 'bullet:第二點']);
});

test('text copied in one block keeps its formatting; inside a line it joins that line', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await newPageTitled(page, '單行複製');
  await page.keyboard.type('# 標題文字');
  await page.waitForTimeout(400);
  const all = () =>
    page.evaluate(() => {
      const el = document.querySelector<HTMLElement>('.editor .editable')!;
      el.focus();
      getSelection()!.selectAllChildren(el);
    });
  await all();
  await page.waitForTimeout(100);
  await page.keyboard.press('Control+c');
  await newPageTitled(page, '貼到這裡');
  await page.keyboard.press('Control+v');
  await expect.poll(() => typed(page)).toEqual(['h1:標題文字']);
  await page.keyboard.press('Enter');
  await page.keyboard.type('前後');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Control+v');
  await expect.poll(() => typed(page)).toEqual(['h1:標題文字', 'text:前標題文字後']);
  // Cut takes it out.
  await all();
  await page.waitForTimeout(100);
  await page.keyboard.press('Control+x');
  await expect.poll(() => typed(page)).toEqual(['h1:', 'text:前標題文字後']);
});

/** A page with a closed toggle holding two items, and a line after it. */
async function closedToggle(page: Page, title: string) {
  await newPageTitled(page, title);
  await page.keyboard.type('> 折疊標題');
  await page.keyboard.press('Enter');
  await page.keyboard.type('- 裡面一');
  await page.keyboard.press('Enter');
  await page.keyboard.type('裡面二');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await page.keyboard.type('外面');
  await page.getByRole('button', { name: '展開/收合' }).click();
  await expect.poll(() => typed(page)).toEqual(['toggle:折疊標題', 'text:外面']);
  await page.waitForTimeout(400);
}
const openToggle = (page: Page) => page.getByRole('button', { name: '展開/收合' }).last().click();
const WITH_ITEMS = ['toggle:折疊標題', 'bullet:裡面一', 'bullet:裡面二'];

test('a closed toggle is copied with what it holds; cutting its title alone leaves that in it', async ({ page }) => {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await closedToggle(page, '折疊來源');
  // Enter at the end of its title: a line after the toggle, which keeps its items.
  const title = page.locator('.editor .b-toggle .editable, .editor .editable.b-toggle').first();
  await title.click();
  await page.keyboard.press('End');
  await page.keyboard.press('Enter');
  await page.keyboard.type('中間');
  await expect.poll(() => typed(page)).toEqual(['toggle:折疊標題', 'text:中間', 'text:外面']);
  const all = async () => {
    await title.evaluate((el) => {
      (el as HTMLElement).focus();
      getSelection()!.selectAllChildren(el);
    });
    await page.waitForTimeout(100);
  };
  await all();
  await page.keyboard.press('Control+c');
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe('• 折疊標題\n  • 裡面一\n  • 裡面二');
  const src = page.url();
  await page.waitForTimeout(500); // saved
  await newPageTitled(page, '折疊目的地');
  await page.keyboard.press('Control+v');
  await expect.poll(() => typed(page)).toEqual(['toggle:折疊標題']);
  await openToggle(page);
  await expect.poll(() => typed(page)).toEqual(WITH_ITEMS);
  await page.waitForTimeout(500);
  await page.goto(src);
  await expect.poll(() => typed(page)).toEqual(['toggle:折疊標題', 'text:中間', 'text:外面']);
  await all();
  await page.keyboard.press('Control+x');
  await expect.poll(() => typed(page)).toEqual(['toggle:', 'text:中間', 'text:外面']);
  await openToggle(page);
  await expect.poll(() => typed(page)).toEqual(['toggle:', 'bullet:裡面一', 'bullet:裡面二', 'text:中間', 'text:外面']);
});

test('selection mode: a closed toggle is copied and cut with what it holds', async ({ page }) => {
  await closedToggle(page, '折疊多選');
  const select = async (t: string) => {
    const row = page.locator('.editor .block-row', { has: page.locator('.editable', { hasText: t }) }).last();
    if (isMobile(page)) {
      await row.locator('.editable').click();
      await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).click();
    } else {
      await row.hover();
      await row.getByRole('button', { name: '區塊選單' }).click();
    }
    await page.getByRole('menuitem', { name: '選取多個區塊…' }).click();
  };
  const bar = page.getByRole('toolbar', { name: '已選取的區塊' });
  await select('折疊標題');
  await bar.getByRole('button', { name: '複製' }).click();
  await select('外面');
  await bar.getByRole('button', { name: '貼上' }).click();
  await expect.poll(() => typed(page)).toEqual(['toggle:折疊標題', 'text:外面', 'toggle:折疊標題']);
  await openToggle(page);
  await expect.poll(() => typed(page)).toEqual(['toggle:折疊標題', 'text:外面', ...WITH_ITEMS]);
  await openToggle(page);
  await select('折疊標題'); // the last one
  await bar.getByRole('button', { name: '剪下' }).click();
  await expect.poll(() => typed(page)).toEqual(['toggle:折疊標題', 'text:外面']);
  await select('外面');
  await bar.getByRole('button', { name: '貼上' }).click();
  await openToggle(page);
  await expect.poll(() => typed(page)).toEqual(['toggle:折疊標題', 'text:外面', ...WITH_ITEMS]);
});

test('phones: text cut across blocks takes along what a closed toggle holds', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await closedToggle(page, '折疊跨區塊');
  await selectAcross(page, '折疊標題', 0, '外面', 1);
  await page.keyboard.press('Control+c');
  await newPageTitled(page, '折疊跨區塊貼上');
  await page.keyboard.type('開頭');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Control+v');
  await expect.poll(() => typed(page)).toEqual(['text:開頭', 'toggle:折疊標題', 'text:外']);
  // The toggle last: its items go with it, and come back.
  await page.waitForTimeout(400);
  await selectAcross(page, '開頭', 0, '折疊標題', 4);
  await page.keyboard.press('Control+x');
  await expect.poll(() => typed(page)).toEqual(['text:外']);
  await page.keyboard.press('Control+v');
  await expect.poll(() => typed(page)).toEqual(['text:開頭', 'toggle:折疊標題', 'text:外']);
  await openToggle(page);
  await expect.poll(() => typed(page)).toEqual(['text:開頭', ...WITH_ITEMS, 'text:外']);
});

test('a new page from the / button: the menu closes, no sheet; the page offers its templates at the top', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  // The / button, which the toolbar can be set to have.
  await page.addInitScript(() => localStorage.setItem('eyes.mobileToolbar', '["slash","bold","hide"]'));
  await page.goto('/#/library/types');
  await page.locator('.type-card', { hasText: '人物' }).click();
  await page.getByRole('button', { name: '新範本' }).click();
  await page.locator('.title-input').fill('人物範本');
  await page.waitForTimeout(600);
  await page.goto('/');
  await page.locator('.fab').click();
  const sheet = page.getByRole('alertdialog', { name: '選擇範本' });
  await sheet.getByRole('button', { name: '頁面' }).click();
  await sheet.getByRole('option', { name: '空白' }).click();
  await page.locator('.title-input').fill('母頁');
  await page.keyboard.press('Enter');
  // A command that opens something: the menu is gone from over it.
  await page.locator('.mobile-kbd-bar .kbd-tool-slash').click();
  await page.locator('.slash .slash-item', { hasText: '連結到物件' }).click();
  await expect(page.locator('.palette-input input')).toBeVisible();
  await page.waitForTimeout(200);
  await expect(page.locator('.slash')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.locator('.editor .editable').first().click();
  await page.locator('.mobile-kbd-bar .kbd-tool-slash').click();
  await page.locator('.slash .slash-item', { hasText: '新頁面' }).click();
  await expect(page.locator('.slash')).toHaveCount(0);
  await expect(page.locator('.title-input')).toHaveText('');
  await expect(sheet).toHaveCount(0);
  await page.getByRole('group', { name: '選擇範本' }).getByRole('button', { name: /選擇範本/ }).click();
  await expect(sheet).toBeVisible();
});

test('shared to EYES: links, text and pictures become pages listed in the home tool, each taken once', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('eyes.pet', 'on'));
  // What scripts/android-share.mjs adds on Android: shares are kept until the page says it has them.
  await page.addInitScript(() => {
    const w = window as any;
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const get = () => JSON.parse(localStorage.getItem('test.shares') ?? '[]');
    const tell = () => setTimeout(() => get().length && w.__eyesShare?.(get()), 0);
    w.EyesShare = {
      check: tell,
      read: (id: string, i: number, at: number) => {
        // In two pieces.
        const bytes = atob(png).slice(at, at + 40);
        setTimeout(() => w.__eyesSharePart(id, i, at, btoa(bytes)), 0);
      },
      done: (id: string) => localStorage.setItem('test.shares', JSON.stringify(get().filter((s: any) => s.id !== id))),
    };
    w.testShare = (s: any) => {
      localStorage.setItem('test.shares', JSON.stringify([...get(), { subject: '', text: '', files: [], skipped: 0, at: Date.now(), ...s }]));
      tell();
      tell(); // told twice: still taken once
    };
    w.testPngSize = atob(png).length;
  });
  await page.goto('/');
  const tool = page.locator('.home-body').getByRole('region', { name: '已分享項目' });
  await expect(tool).toContainText('還沒有分享任何項目');
  await page.evaluate(() => (window as any).testShare({ id: '1-a', text: '有趣的文章 https://www.example.com/a' }));
  await expect(page).toHaveURL(/#\/shared$/);
  // The 桌寵 says so. (The tests have it off unless asked for.)
  await expect(page.getByText('有趣的文章已收錄至EYES。')).toBeVisible();
  const items = page.locator('.shared-page .shared-item');
  await expect(items).toHaveCount(1);
  await expect(items.first()).toContainText('有趣的文章');
  await expect(items.first()).toContainText('example.com');
  await page.evaluate(() => {
    const w = window as any;
    w.testShare({ id: '2-b', at: Date.now() + 1, text: '第一段靈感\n第二段' });
    w.testShare({ id: '3-c', at: Date.now() + 2, files: [{ name: '草圖.png', mime: 'image/png', size: w.testPngSize }] });
  });
  await expect(items).toHaveCount(3);
  await expect(page.locator('.shared-name')).toHaveText(['草圖', '第一段靈感', '有趣的文章']);
  expect(await items.first().locator('img').evaluate((i: HTMLImageElement) => i.decode().then(() => i.naturalWidth))).toBe(1);
  // Not taken again when the app next starts.
  await page.reload();
  await expect(items).toHaveCount(3);
  // Each one is a page.
  await items.nth(1).locator('.shared-open').click();
  await expect(page.locator('.title-input')).toHaveText('第一段靈感');
  await expect(page.locator('.editor .editable')).toHaveText(['第一段靈感', '第二段']);
  // Another name, here and on the page.
  await page.goto('/#/shared');
  await page.getByRole('button', { name: '草圖 的選單' }).click();
  await page.getByRole('menuitem', { name: '重新命名' }).click();
  await page.getByRole('dialog').getByRole('textbox').fill('港口的草圖');
  await page.getByRole('dialog').getByRole('button', { name: '確定' }).click();
  await expect(page.locator('.shared-name')).toHaveText(['港口的草圖', '第一段靈感', '有趣的文章']);
  // Off the list, the page stays; to the bin, it goes.
  await page.goto('/#/shared');
  await items.nth(1).getByRole('button', { name: '第一段靈感 的選單' }).click();
  await page.getByRole('menuitem', { name: '從這裡移除（保留頁面）' }).click();
  await expect(page.locator('.shared-name')).toHaveText(['港口的草圖', '有趣的文章']);
  await page.getByRole('button', { name: '港口的草圖 的選單' }).click();
  await page.getByRole('menuitem', { name: '移到垃圾桶' }).click();
  await expect(page.locator('.shared-name')).toHaveText(['有趣的文章']);
  await page.goto('/#/');
  await expect(tool.locator('.shared-name')).toHaveText(['有趣的文章']);
  await expect(page.locator('.home-body')).toContainText('第一段靈感'); // 最近編輯
});

test('a home page made before 已分享項目 gets the tool once; taken off, it stays off', async ({ page }) => {
  await page.goto('/');
  const tool = page.locator('.home-body').getByRole('region', { name: '已分享項目' });
  await expect(tool).toBeVisible();
  // As an older version left it.
  await page.evaluate(
    () =>
      new Promise<void>((res, rej) => {
        const open = indexedDB.open('eyes');
        open.onerror = () => rej(open.error);
        open.onsuccess = () => {
          const tx = open.result.transaction('objects', 'readwrite');
          const st = tx.objectStore('objects');
          st.getAll().onsuccess = (e) => {
            const home = (e.target as IDBRequest).result.find((o: any) => o.isHome);
            home.blocks = home.blocks.filter((b: any) => b.type !== 'shared');
            delete home.relations.__sharedBlock;
            st.put(home);
          };
          tx.oncomplete = () => (open.result.close(), res());
        };
      }),
  );
  await page.reload();
  await expect(tool).toBeVisible();
  await page.getByRole('button', { name: '編輯首頁' }).click();
  await page.getByRole('button', { name: '移除 已分享項目' }).click();
  await page.getByRole('button', { name: '完成' }).click();
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.locator('.home-body').getByRole('region', { name: '繼續編輯...' })).toBeVisible();
  await expect(tool).toHaveCount(0);
});

test.describe('updates inside the Windows app', () => {
  // The app's native side (src-tauri/src/updates.rs), pretended.
  const pretend = (page: Page, userAgent: string) =>
    page.addInitScript((ua) => {
      const w = window as any;
      Object.defineProperty(navigator, 'userAgent', { get: () => ua });
      let cb = 0;
      const on: Record<string, number> = {};
      w.updates = { token: sessionStorage.getItem('token'), found: null, calls: [], fail: '' };
      w.__TAURI_INTERNALS__ = {
        metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
        transformCallback: (f: unknown) => ((w[`_cb${++cb}`] = f), cb),
        unregisterCallback: () => undefined,
        invoke: async (cmd: string, a: any) => {
          const u = w.updates;
          if (cmd.startsWith('update_')) u.calls.push(cmd);
          if (cmd === 'plugin:event|listen') return (on[a.event] = a.handler);
          if (cmd === 'update_status') return { ready: true, has_token: !!u.token };
          if (cmd === 'update_set_token') {
            if (a.token === 'bad') throw 'token-expired';
            u.token = a.token;
            return sessionStorage.setItem('token', a.token);
          }
          if (cmd === 'update_check') {
            if (u.fail) throw u.fail;
            return sessionStorage.getItem('found') ? { version: sessionStorage.getItem('found') } : null;
          }
          if (cmd === 'update_install') {
            const tell = (done: number) => w[`_cb${on['update-progress']}`]({ event: 'update-progress', id: 1, payload: { done, total: 100 } });
            tell(40);
            await new Promise((r) => setTimeout(r, 1200));
            tell(100);
            await new Promise((r) => setTimeout(r, 1200));
            throw 'signature mismatch';
          }
          return null;
        },
      };
      w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
    }, userAgent);

  test('a token is checked and kept; a newer version is offered and installed; nothing breaks when it fails', async ({ page }) => {
    await pretend(page, 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140');
    await page.goto('/#/settings');
    const card = page.locator('.update-card');
    await card.getByLabel('更新權杖').fill('bad');
    await card.getByRole('button', { name: '儲存' }).click();
    await expect(page.getByRole('alertdialog')).toContainText('更新權杖無效或已過期');
    await page.getByRole('alertdialog').getByRole('button', { name: '好' }).click();
    await card.getByLabel('更新權杖').fill('github_pat_made_up');
    await card.getByRole('button', { name: '儲存' }).click();
    await expect(page.getByText('權杖可以使用，已儲存在這台電腦')).toBeVisible();
    await card.getByRole('button', { name: '檢查更新' }).click();
    await expect(page.getByText('已經是最新版本')).toBeVisible();
    // Kept natively only.
    expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('made_up');
    // The next time it opens, there is a newer one.
    await page.evaluate(() => sessionStorage.setItem('found', '9.9.9'));
    await page.reload();
    const ask = page.getByRole('alertdialog', { name: '有新版本' });
    await expect(ask).toContainText('EYES 9.9.9 可以安裝了', { timeout: 10_000 });
    await ask.getByRole('button', { name: '稍後' }).click();
    await expect(ask).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).updates.calls)).not.toContain('update_install');
    await card.getByRole('button', { name: '檢查更新' }).click();
    await ask.getByRole('button', { name: '立即更新' }).click();
    const cover = page.getByRole('alertdialog', { name: '正在更新 EYES' });
    await expect(cover).toContainText('正在下載… 40%');
    await expect(cover).toContainText('正在安裝');
    await expect(page.getByRole('alertdialog', { name: '沒有更新成功' })).toContainText('signature mismatch');
    await expect(cover).toHaveCount(0);
  });

  test('not on Android, and not in a browser', async ({ page }) => {
    await page.goto('/#/settings');
    await expect(page.getByRole('heading', { name: '快捷鍵' })).toBeVisible();
    await expect(page.locator('.update-card')).toHaveCount(0);
    await pretend(page, 'Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/140 Mobile');
    await page.reload();
    await expect(page.getByRole('heading', { name: '快捷鍵' })).toBeVisible();
    await page.waitForTimeout(3500);
    await expect(page.locator('.update-card')).toHaveCount(0);
    expect(await page.evaluate(() => (window as any).updates.calls)).toEqual([]);
  });
});

/** A task's page, with its properties beside it. */
async function taskPanel(page: Page) {
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  if (isMobile(page)) await page.getByRole('button', { name: '側欄', exact: true }).click();
  await page.locator('.widget-link', { hasText: '我的任務' }).first().click();
  await page.locator('.set').getByRole('tab', { name: '全部任務' }).click();
  await page.locator('.set .grid tbody .name-cell').first().click();
  const panel = page.getByRole('complementary', { name: '屬性' });
  if (!(await panel.isVisible())) await page.locator('.topbar').getByRole('button', { name: '屬性', exact: true }).click();
  await expect(panel).toBeVisible();
  return panel;
}

test('properties: one choice closes a 單選 list; a 多選 list stays open', async ({ page }) => {
  const panel = await taskPanel(page);
  const value = (name: string) => panel.locator('.rel-row', { hasText: name }).locator('.value').first();
  await value('狀態').click();
  const label = (await page.locator('.option-row:not(.selected) .tag').first().textContent())!;
  await page.locator('.option-row:not(.selected) .menu-item').first().click();
  await expect(page.locator('.options-editor')).toHaveCount(0);
  await expect(value('狀態')).toContainText(label);
  await value('狀態').click();
  await page.getByPlaceholder('搜尋或建立選項…').fill('新的狀態');
  await page.keyboard.press('Enter');
  await expect(page.locator('.options-editor')).toHaveCount(0);
  await expect(value('狀態')).toContainText('新的狀態');
  await value('標籤').click();
  for (const t of ['甲標籤', '乙標籤']) {
    await page.getByPlaceholder('搜尋或建立標籤…').fill(t);
    await page.keyboard.press('Enter');
    await expect(page.locator('.option-row.selected', { hasText: t })).toBeVisible();
  }
  await page.locator('.option-row.selected .menu-item', { hasText: '甲標籤' }).click();
  await expect(page.locator('.option-row.selected', { hasText: '甲標籤' })).toHaveCount(0);
  await expect(page.locator('.options-editor')).toBeVisible();
});

test('phones: a list of options is where it stays before the keyboard comes, clear of it', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  await page.addInitScript(() => localStorage.setItem('eyes.kbdH', '320'));
  const panel = await taskPanel(page);
  await panel.locator('.rel-row', { hasText: '狀態' }).locator('.value').first().click();
  const pop = page.locator('.popover', { has: page.locator('.options-editor') });
  const box = async () => (await pop.boundingBox())!;
  await pop.waitFor();
  await page.waitForTimeout(250); // it fades in
  const first = await box();
  const vh = page.viewportSize()!.height;
  expect(first.y).toBeGreaterThanOrEqual(0);
  expect(first.y + first.height).toBeLessThanOrEqual(vh - 320);
  // The keyboard comes up (as MainActivity tells it), then goes.
  for (const ime of [320, 0]) {
    await page.evaluate((k) => (window as unknown as { __eyesInsets: (s: string) => void }).__eyesInsets(`0,0,0,0,${k}`), ime);
    await page.waitForTimeout(900);
    expect(await box()).toEqual(first);
  }
});

test('phones: a touch whose element goes away meanwhile (a menu closed by it, a redrawn property) does not become a long press', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  await newPageTitled(page, '長按誤觸');
  await page.keyboard.type('一段文字');
  await page.keyboard.press('Enter');
  await slash(page, '屬性');
  await page.locator('.popover .menu-item', { hasText: '標籤' }).first().click();
  const row = page.locator('.block-row', { has: page.locator('.value') }).first();
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: 'touchStart' | 'touchEnd', p?: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] });
  // Outside the open list: it closes under the finger.
  await expect(page.locator('.leaving')).toHaveCount(0);
  await row.locator('.value').first().click();
  await expect(page.locator('.options-editor')).toBeVisible();
  const list = (await page.locator('.popover').boundingBox())!;
  await touch('touchStart', { x: 200, y: list.y + list.height + 40 });
  await page.waitForTimeout(60);
  await touch('touchEnd');
  await expect(page.locator('.options-editor')).toHaveCount(0);
  await page.waitForTimeout(1300);
  await expect(page.locator('.select-bars')).toHaveCount(0);
  // The value is drawn anew while the finger is on it.
  const b = (await row.locator('.value').first().boundingBox())!;
  await touch('touchStart', { x: b.x + 10, y: b.y + b.height / 2 });
  await row.locator('.value').first().evaluate((el) => el.replaceChildren());
  await page.waitForTimeout(60);
  await touch('touchEnd');
  await page.waitForTimeout(1300);
  await expect(page.locator('.select-bars')).toHaveCount(0);
  await expect(page.locator('.touch-dragging')).toHaveCount(0);
});

test('phones: text selected with the keyboard (Gboard arrows) leaves the focus where it is', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  await newPageTitled(page, '鍵盤選字');
  await page.keyboard.type('用箭頭選取文字');
  await page.waitForTimeout(1000);
  await page.evaluate(() => {
    const w = window as unknown as { moves: number };
    w.moves = 0;
    for (const t of ['focusin', 'focusout']) document.addEventListener(t, () => w.moves++);
  });
  const bar = page.locator('.mobile-kbd-bar');
  const before = await bar.innerHTML();
  for (let i = 0; i < 3; i++) await page.keyboard.press('Shift+ArrowLeft');
  await page.waitForTimeout(400);
  expect(await selected(page)).toBe('取文字');
  expect(await page.evaluate(() => (window as unknown as { moves: number }).moves)).toBe(0);
  await expect(page.locator('.editor[data-span]')).toHaveCount(0);
  expect(await bar.innerHTML()).toBe(before);
});

test('Android: reminders go to the system (EyesReminders.kt), with one to try and what stands in their way', async ({ page }) => {
  await page.addInitScript(() => {
    const w = window as any;
    Object.defineProperty(navigator, 'userAgent', { get: () => 'Mozilla/5.0 (Linux; Android 14; Pixel 7) Chrome/140 Mobile' });
    let cb = 0;
    w.sent = [];
    w.state = { next: 0, allowed: true, exact: true, restricted: true };
    w.EyesReminders = {
      sync: () =>
        setTimeout(() => {
          const d = JSON.parse(JSON.stringify(w.__eyesReminders()));
          w.sent.push(d);
          const times = d.items.map((i: any) => i.at).filter((t: number) => t > Date.now());
          w.__eyesRemindersStatus({ ...w.state, next: times.length ? Math.min(...times) : 0 });
        }, 20),
    };
    w.__TAURI_INTERNALS__ = { metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } }, transformCallback: () => ++cb, unregisterCallback: () => undefined, invoke: async (c: string) => (c.includes('is_permission_granted') ? true : null) };
    w.Notification = class { static permission = 'granted'; };
  });
  await newPageTitled(page, '提醒頁');
  await page.keyboard.type('要記得改');
  await page.waitForTimeout(400);
  if (isMobile(page)) await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).tap();
  else {
    const line = page.locator('.block-row', { hasText: '要記得改' });
    await line.hover();
    await line.getByRole('button', { name: '區塊選單' }).click();
  }
  await page.getByRole('menuitem', { name: '稍後回來...' }).click();
  const dlg = page.getByRole('alertdialog', { name: '稍後回來...' });
  await dlg.locator('input[type="datetime-local"]').fill('2099-01-02T03:04');
  await dlg.getByRole('button').last().click();
  const last = () => page.evaluate(() => (window as any).sent.at(-1));
  await expect.poll(async () => (await last())?.items.length, { timeout: 8000 }).toBe(1);
  const d = await last();
  expect(d.items[0].at).toBe(await page.evaluate(() => new Date(2099, 0, 2, 3, 4).getTime()));
  expect(d.daily).toMatchObject({ hour: 21, minute: 0 });
  expect(d.daily.body).toContain('1');
  await page.locator('.page-scroll').first().waitFor();
  await page.goto('/#/');
  await page.getByRole('button', { name: '提醒設定' }).first().click();
  const set = page.locator('.reminder-settings');
  await expect(set).toContainText('下一次提醒：2099-01-02 03:04');
  await expect(set).toContainText('手機限制了 EYES 在背景活動');
  await expect(set).not.toContainText('手機關閉了 EYES 的通知');
  await set.getByRole('button', { name: '30 秒後提醒我' }).click();
  await expect.poll(async () => (await last()).items.length).toBe(2);
  const wait = (await last()).items[1].at - Date.now();
  expect(wait).toBeGreaterThan(20_000);
  expect(wait).toBeLessThanOrEqual(30_000);
  await set.getByRole('button', { name: '手機的 App 設定' }).click();
  await expect.poll(async () => (await last()).settings).toBe(true);
});

test('任務: daily tasks open again each day, to-dos stay done, each on its own tab', async ({ page }) => {
  await page.clock.install({ time: new Date(2026, 5, 10, 9, 0) }); // a Wednesday
  await page.goto('/');
  const card = page.getByRole('region', { name: '任務' });
  const dialog = page.getByRole('dialog', { name: '新增任務' });
  const make = async (name: string, note = '') => {
    await dialog.getByRole('textbox', { name: '任務名稱' }).fill(name);
    if (note) await dialog.getByRole('textbox', { name: '任務說明' }).fill(note);
  };
  // A daily task: no categories.
  await card.getByRole('button', { name: '新增任務', exact: true }).click();
  await make('找時間外出散步', '只有繼續行走，世界線才能繼續下去');
  await expect(dialog.getByRole('group', { name: '選擇分類' })).toHaveCount(0);
  await expect(dialog.getByRole('group', { name: '子任務' })).toHaveCount(0);
  await dialog.getByRole('button', { name: '儲存' }).click();
  await expect(dialog).toHaveCount(0);
  // One for every day but Wednesday: not today.
  await card.getByRole('button', { name: '新增任務', exact: true }).click();
  await make('倒垃圾');
  await dialog.getByRole('button', { name: '星期三' }).click();
  await dialog.getByRole('button', { name: '儲存' }).click();
  // A to-do, due today, in a category made on the way.
  await card.getByRole('button', { name: '新增任務', exact: true }).click();
  await make('整理書櫃');
  await dialog.getByRole('button', { name: '待辦事項' }).click();
  await dialog.getByLabel('截止日期', { exact: true }).fill('2026-06-10');
  await dialog.getByRole('button', { name: '新增分類' }).click();
  const made = page.getByRole('dialog', { name: '新增分類' });
  // Escape closes this one only: what was typed for the task stays.
  await page.keyboard.press('Escape');
  await expect(made).toHaveCount(0);
  await expect(dialog.getByRole('textbox', { name: '任務名稱' })).toHaveValue('整理書櫃');
  await dialog.getByRole('button', { name: '新增分類' }).click();
  await made.getByRole('textbox', { name: '分類名稱' }).fill('生活');
  await made.getByRole('button', { name: '紫', exact: true }).click();
  await page.keyboard.press('Escape');
  await dialog.getByRole('button', { name: '新增分類' }).click();
  await made.getByRole('textbox', { name: '分類名稱' }).fill('生活');
  await made.getByRole('button', { name: '紫', exact: true }).click();
  await made.getByRole('button', { name: '儲存' }).click();
  await expect(dialog.locator('.chip.c-purple')).toHaveText('生活');
  await expect(dialog.getByRole('button', { name: '生活' })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: '儲存' }).click();
  // On the home page too: a tab each, 每日任務 first.
  const dailyTab = card.getByRole('tab', { name: '每日任務' });
  const todoTab = card.getByRole('tab', { name: '待辦事項' });
  await expect(dailyTab).toHaveAttribute('aria-selected', 'true');
  const daily = card.getByRole('group', { name: '每日任務' });
  const life = card.getByRole('group', { name: '生活' });
  await expect(daily.locator('.task-name')).toHaveText(['找時間外出散步']);
  await expect(daily.locator('.task-note')).toHaveText('只有繼續行走，世界線才能繼續下去');
  await expect(life).toHaveCount(0);
  await todoTab.click();
  await expect(life.locator('.task-name')).toHaveText(['整理書櫃']);
  await expect(daily).toHaveCount(0);
  await dailyTab.click();
  // Both ticked.
  const walk = card.getByRole('checkbox', { name: '完成：找時間外出散步' });
  await walk.click();
  await expect(walk).toHaveAttribute('aria-checked', 'true');
  await todoTab.click();
  await card.getByRole('checkbox', { name: '完成：整理書櫃' }).click();
  await expect(life.locator('.task-group-count')).toHaveText('1/1');
  // The next day, without a reload: the daily ones are open, the to-do is gone from the list.
  await page.clock.fastForward(24 * 3600_000);
  await expect(life).toHaveCount(0);
  await dailyTab.click();
  await expect(daily.locator('.task-name')).toHaveText(['找時間外出散步', '倒垃圾']);
  await expect(walk).toHaveAttribute('aria-checked', 'false');
  await walk.click();
  await expect(daily.locator('.task-facts').first()).toContainText('2');
  // The page: a tab each.
  await card.getByRole('button', { name: '✅ 任務' }).click();
  await expect(page).toHaveURL(/#\/tasks$/);
  const names = page.locator('.tasks-page .task-name');
  await expect(names).toHaveText(['找時間外出散步', '倒垃圾']);
  await expect(page.locator('.tasks-page .task-cats')).toHaveCount(0);
  await page.getByRole('tab', { name: '待辦事項' }).click();
  await expect(names).not.toContainText(['找時間外出散步']);
  await page.locator('.task-shelf', { hasText: '已完成' }).click();
  await expect(names).toHaveText(['整理書櫃', '備份筆記到隨身碟']);
  await page.getByRole('tab', { name: '每日任務' }).click();
  // Tapped, its dialog opens over the list, not its page; the page from there.
  await page.locator('.task-open', { hasText: '找時間外出散步' }).click();
  await expect(page.getByRole('dialog', { name: '編輯任務' }).getByRole('textbox', { name: '任務名稱' })).toHaveValue('找時間外出散步');
  await expect(page).toHaveURL(/#\/tasks$/);
  await page.getByRole('dialog', { name: '編輯任務' }).getByRole('button', { name: '開啟頁面' }).click();
  // Its own page has the same checkbox, for today; a past day can be corrected.
  await expect(page.locator('.title-row').getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: '編輯任務設定' }).click();
  const edit = page.getByRole('dialog', { name: '編輯任務' });
  await edit.getByRole('button', { name: '2026-06-09' }).click();
  await expect(edit.getByRole('button', { name: '2026-06-09' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.locator('.task-bar')).toContainText('3');
});

test('任務: a dialog with many subtasks scrolls inside, its buttons always in reach', async ({ page }) => {
  await page.goto('/#/tasks');
  await page.getByRole('tab', { name: '待辦事項' }).click();
  await page.getByRole('button', { name: '新增任務', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新增任務' });
  await dialog.getByRole('textbox', { name: '任務名稱' }).fill('很多子任務');
  const add = dialog.getByRole('textbox', { name: '新增子任務' });
  const foot = dialog.locator('.dialog-actions');
  const height = page.viewportSize()!.height;
  const inside = async () => {
    const d = (await dialog.boundingBox())!;
    const f = (await foot.boundingBox())!;
    const a = (await add.boundingBox())!;
    expect(d.y + d.height).toBeLessThanOrEqual(height);
    expect(f.y + f.height).toBeLessThanOrEqual(d.y + d.height + 1);
    return { above: a.y >= d.y && a.y + a.height <= f.y + 1 };
  };
  await add.click();
  for (let i = 1; i <= 20; i++) {
    await page.keyboard.type(`第 ${i} 篇`);
    await page.keyboard.press('Enter');
  }
  // The field for the next one is still in view above the buttons.
  await expect.poll(async () => (await inside()).above).toBe(true);
  await dialog.locator('.modal-body').evaluate((el) => (el.scrollTop = 0));
  await inside();
  await dialog.getByRole('button', { name: '儲存' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.locator('.task-card', { hasText: '很多子任務' })).toBeVisible();
});

test('任務: subtasks of a to-do are the checkboxes on its page', async ({ page }) => {
  await page.goto('/#/tasks');
  await page.getByRole('tab', { name: '待辦事項' }).click();
  await page.getByRole('button', { name: '新增任務', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新增任務' });
  await dialog.getByRole('textbox', { name: '任務名稱' }).fill('準備展覽');
  const add = dialog.getByRole('textbox', { name: '新增子任務' });
  await add.fill('選畫 <A>');
  await add.press('Enter');
  await add.fill('印海報');
  await add.press('Enter');
  await add.fill('訂場地'); // not entered: saved too
  await dialog.getByRole('button', { name: '儲存' }).click();
  const card = page.locator('.task-card', { hasText: '準備展覽' });
  await expect(card.locator('.task-sub')).toHaveText(['選畫 <A>', '印海報', '訂場地']);
  await card.getByRole('checkbox', { name: '印海報' }).click();
  await expect(card.getByRole('button', { name: '準備展覽 的子任務' })).toContainText('1/3');
  // Ticked on the page itself.
  await card.locator('.task-open').click();
  await page.getByRole('dialog', { name: '編輯任務' }).getByRole('button', { name: '開啟頁面' }).click();
  const boxes = page.locator('.editor .block-row.t-todo');
  await expect(boxes).toHaveCount(3);
  await expect(page.locator('.editor .editable')).toHaveText(['選畫 <A>', '印海報', '訂場地']);
  // Changed in the dialog while the page is open.
  await page.getByRole('button', { name: '編輯任務設定' }).click();
  const edit = page.getByRole('dialog', { name: '編輯任務' });
  await edit.getByRole('textbox', { name: '子任務名稱' }).nth(0).fill('選十張畫');
  await edit.getByRole('button', { name: '刪除子任務 訂場地' }).click();
  await edit.getByRole('button', { name: '儲存' }).click();
  await expect(page.locator('.editor .editable')).toHaveText(['選十張畫', '印海報']);
  await page.goto('/#/tasks');
  await expect(card.locator('.task-sub')).toHaveText(['選十張畫', '印海報']);
  await card.getByRole('button', { name: '準備展覽 的子任務' }).click();
  await expect(card.locator('.task-sub')).toHaveCount(0);
});

test('任務: subtasks are dragged into another order, on the card and in the dialog', async ({ page, isMobile }) => {
  await page.goto('/#/tasks');
  await page.getByRole('tab', { name: '待辦事項' }).click();
  await page.getByRole('button', { name: '新增任務', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新增任務' });
  await dialog.getByRole('textbox', { name: '任務名稱' }).fill('準備展覽');
  const add = dialog.getByRole('textbox', { name: '新增子任務' });
  for (const t of ['甲', '乙', '丙']) {
    await add.fill(t);
    await add.press('Enter');
  }
  await dialog.getByRole('button', { name: '儲存' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('.leaving')).toHaveCount(0); // seen closing
  const card = page.locator('.task-card', { hasText: '準備展覽' });
  const subs = card.locator('.task-sub');
  await expect(subs).toHaveText(['甲', '乙', '丙']);
  await dragCard(page, '拖曳 丙', '拖曳 甲', 'above');
  await expect(subs).toHaveText(['丙', '甲', '乙']);
  await expect(card.getByRole('button', { name: '準備展覽 的子任務' })).toContainText('0/3'); // a drag ticks nothing
  if (isMobile) {
    // With a finger: the page neither scrolls nor swipes away.
    const at = async (n: string) => {
      const r = (await page.getByLabel(n).boundingBox())!;
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    };
    const from = await at('拖曳 丙');
    const to = await at('拖曳 乙');
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: string, p?: { x: number; y: number }) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints: p ? [p] : [] } as never);
    await touch('touchStart', from);
    for (let i = 1; i <= 8; i++) await touch('touchMove', { x: from.x - i * 3, y: from.y + ((to.y + 14 - from.y) * i) / 8 });
    await touch('touchEnd');
    await expect(subs).toHaveText(['甲', '乙', '丙']);
  } else {
    await page.getByLabel('拖曳 丙').press('ArrowDown');
    await expect(subs).toHaveText(['甲', '丙', '乙']);
    await page.getByLabel('拖曳 丙').press('ArrowDown');
    await expect(subs).toHaveText(['甲', '乙', '丙']);
  }
  // In the dialog: kept with 儲存, on the page too.
  await card.locator('.task-open').click();
  const edit = page.getByRole('dialog', { name: '編輯任務' });
  const names = edit.getByRole('textbox', { name: '子任務名稱' });
  await expect(names).toHaveCount(3);
  const grip = (t: string) => edit.getByLabel(`拖曳 ${t}`);
  await grip('甲').scrollIntoViewIfNeeded();
  const a = (await grip('甲').boundingBox())!;
  const c = (await grip('丙').boundingBox())!;
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(c.x + 5, c.y + c.height - 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => names.evaluateAll((l) => l.map((x) => (x as HTMLInputElement).value))).toEqual(['乙', '丙', '甲']);
  await edit.getByRole('button', { name: '儲存' }).click();
  await expect(subs).toHaveText(['乙', '丙', '甲']);
  await page.reload();
  await page.getByRole('tab', { name: '待辦事項' }).click();
  await expect(subs).toHaveText(['乙', '丙', '甲']);
});

test('任務: a category is renamed, coloured and deleted; its tasks stay', async ({ page }) => {
  await page.goto('/#/tasks');
  await page.getByRole('tab', { name: '待辦事項' }).click();
  const chips = page.locator('.tasks-page .task-cats');
  const fresh = page.getByRole('dialog', { name: '新增分類' });
  const cat = page.getByRole('dialog', { name: '編輯分類' });
  const all = page.getByRole('dialog', { name: '管理分類' });
  // Its colour is chosen as it is made.
  for (const [name, color] of [['寫作', '藍'], ['生活', '黃']]) {
    await chips.getByRole('button', { name: '新增分類' }).click();
    await fresh.getByRole('textbox', { name: '分類名稱' }).fill(name);
    await fresh.getByRole('button', { name: color, exact: true }).click();
    await fresh.getByRole('button', { name: '儲存' }).click();
    await expect(fresh).toHaveCount(0);
  }
  await expect(chips.locator('.chip.c-blue')).toHaveText('寫作');
  // With no tasks in it yet: changed all the same.
  await chips.getByRole('button', { name: '管理分類' }).click();
  await all.getByRole('button', { name: '編輯分類 寫作' }).click();
  await cat.getByRole('textbox', { name: '分類名稱' }).fill('生活');
  await expect(cat.getByRole('button', { name: '儲存' })).toBeDisabled();
  await cat.getByRole('textbox', { name: '分類名稱' }).fill('創作');
  await cat.getByRole('button', { name: '紅', exact: true }).click();
  await cat.getByRole('button', { name: '儲存' }).click();
  await expect(all.locator('.category-name')).toHaveText(['創作', '生活']);
  await all.getByRole('button', { name: '下移 創作' }).click();
  await expect(all.locator('.category-name')).toHaveText(['生活', '創作']);
  // …and deleted.
  await all.getByRole('button', { name: '刪除分類 生活' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: '刪除' }).click();
  await expect(all.locator('.category-name')).toHaveText(['創作']);
  await all.getByRole('button', { name: '關閉' }).click();
  await chips.getByRole('button', { name: '創作' }).click();
  await page.getByRole('button', { name: '新增任務', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新增任務' });
  await dialog.getByRole('textbox', { name: '任務名稱' }).fill('撰寫每日報告');
  await dialog.getByRole('button', { name: '儲存' }).click();
  await expect(page.locator('.task-group.c-red')).toHaveAttribute('aria-label', '創作');
  // One with tasks, from its heading: they stay.
  await page.getByRole('button', { name: '編輯分類 創作' }).click();
  await cat.getByRole('button', { name: '刪除分類' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: '刪除' }).click();
  await expect(cat).toHaveCount(0);
  await expect(page.locator('.tasks-page .task-name', { hasText: '撰寫每日報告' })).toBeVisible();
  await expect(page.locator('.tasks-page .task-group')).toHaveCount(1);
});

test('自動連結: a word with no page yet can have one made for it', async ({ page }, info) => {
  await newPageTitled(page, '戰鬥紀錄');
  await page.keyboard.type('今天見到賽琳和伊塔。');
  await page.waitForTimeout(600);
  const url = page.url();
  const press = async (word: string) => {
    await expect(page.locator('.editor')).toContainText(word);
    await page.evaluate((w) => {
      const el = [...document.querySelectorAll<HTMLElement>('.editor .editable')].find((e) => e.textContent?.includes(w))!;
      el.focus();
      const n = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode()!;
      const i = n.textContent!.indexOf(w);
      getSelection()!.setBaseAndExtent(n, i, n, i + w.length);
    }, word);
    if (isMobile(page)) {
      await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).tap();
      await page.locator('.popover .menu-item').first().tap();
    } else await page.locator('.format-bar .smart-btn').dispatchEvent('mousedown');
  };
  const linked = () => page.evaluate(() => [...((CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights.get('eyes-smart') ?? [])].map((r) => r.toString()));
  // Called off: nothing is made.
  await press('賽琳');
  const ask = page.getByRole('alertdialog', { name: '建立「賽琳」？' });
  await ask.getByRole('button', { name: '取消' }).click();
  await expect(ask).toHaveCount(0);
  expect(await linked()).toEqual([]);
  // Made, and linked, without leaving the page.
  await press('賽琳');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/make-${info.project.name}.png` });
  await ask.getByRole('button', { name: '建立頁面' }).click();
  await expect.poll(linked).toEqual(['賽琳']);
  expect(page.url()).toBe(url);
  // A page that only has the word in its name: that one, or a new one.
  await newPageTitled(page, '伊塔的日記');
  await page.waitForTimeout(600);
  await page.goto(url);
  await press('伊塔');
  const dlg = page.getByRole('alertdialog', { name: '「伊塔」的主頁面' });
  await expect(dlg.getByRole('option')).toHaveCount(2);
  await page.waitForTimeout(400);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/make2-${info.project.name}.png` });
  await dlg.getByRole('option', { name: '建立新頁面「伊塔」' }).click();
  await expect.poll(linked).toEqual(['賽琳', '伊塔']);
  const at = await page.evaluate(() => {
    const r = [...(CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights.get('eyes-smart')!][1].getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  });
  if (isMobile(page)) await page.touchscreen.tap(at.x, at.y);
  else await page.mouse.click(at.x, at.y);
  await expect(page.locator('.title-input')).toHaveText('伊塔');
});

test('自動連結: a word can lead to a heading, on another page or this one', async ({ page }) => {
  await newPageTitled(page, '人物誌');
  await page.keyboard.type('賽琳也在這裡');
  for (let i = 0; i < 30; i++) await page.keyboard.press('Enter');
  await page.keyboard.type('## 賽琳');
  await page.waitForTimeout(500);
  const heading = page.locator('.editor .block-row.t-h2');
  await expect(heading).toHaveText('賽琳');
  await newPageTitled(page, '戰鬥紀錄');
  await page.keyboard.type('今天見到賽琳');
  for (let i = 0; i < 2; i++) await page.keyboard.press('Shift+ArrowLeft');
  if (isMobile(page)) {
    await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).tap();
    await page.locator('.popover .menu-item').first().tap();
  } else await page.locator('.format-bar .smart-btn').dispatchEvent('mousedown');
  const option = page.getByRole('alertdialog', { name: '「賽琳」的主頁面' }).getByRole('option');
  await expect(option).toHaveCount(1); // the heading; neither page has it in its title
  await expect(option).toContainText('H2');
  await expect(option).toContainText('人物誌');
  await option.click();
  const linked = () => page.evaluate(() => [...((CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights.get('eyes-smart') ?? [])].map((r) => r.startContainer.textContent));
  const follow = async () => {
    const pos = await page.evaluate(() => {
      const r = [...(CSS as unknown as { highlights: Map<string, Set<Range>> }).highlights.get('eyes-smart')!][0].getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    await page.evaluate(() => getSelection()?.removeAllRanges());
    if (isMobile(page)) await page.touchscreen.tap(pos.x, pos.y);
    else await page.mouse.click(pos.x, pos.y);
  };
  await expect.poll(linked).toEqual(['今天見到賽琳']);
  await follow();
  await expect(page.locator('.title-input')).toHaveText('人物誌');
  await expect(heading).toBeInViewport();
  // On the heading's own page: the rest of the page is linked, the heading itself is not.
  await expect.poll(linked).toEqual(['賽琳也在這裡']);
  await page.locator('.page-scroll').evaluate((el) => (el.scrollTop = 0));
  await expect(heading).not.toBeInViewport();
  await page.waitForTimeout(300);
  await follow();
  await expect(heading).toBeInViewport();
});

test('a computer with a touch screen: holding a block neither drags nor selects it', async ({ browser }, info) => {
  test.skip(info.project.name !== 'desktop');
  const ctx = await browser.newContext({
    baseURL: info.project.use.baseURL,
    locale: 'zh-TW',
    hasTouch: true,
    isMobile: true, // the main pointer is a finger
    viewport: { width: 1200, height: 800 },
    userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0',
  });
  const page = await ctx.newPage();
  await newPageTitled(page, '觸控電腦');
  await page.keyboard.type('一段文字');
  await page.waitForTimeout(400);
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
  await hold(page, page.locator('.editor .block-row').first(), 1500);
  await expect(page.getByRole('toolbar', { name: '已選取的區塊' })).toHaveCount(0);
  await expect(page.locator('.block-row.dragging')).toHaveCount(0);
  await ctx.close();
});

test('反向連結 under the title (pages from Anytype): only how many, until opened', async ({ page }) => {
  await newPageTitled(page, '被連結的頁');
  await page.waitForTimeout(400);
  const id = decodeURIComponent(page.url().split('/obj/')[1]);
  await page.evaluate(async (target) => {
    const db = await new Promise<IDBDatabase>((res) => {
      const r = indexedDB.open('eyes');
      r.onsuccess = () => res(r.result);
    });
    const tx = db.transaction('objects', 'readwrite');
    const s = tx.objectStore('objects');
    s.get(target).onsuccess = (e) => {
      const o = (e.target as IDBRequest).result;
      s.put({ ...o, featuredKeys: ['type', 'backlinks'] });
      for (let i = 1; i <= 12; i++) s.put({ ...o, id: `obj_from${i}`, name: `來源${i}`, featuredKeys: ['type'], links: [target], blocks: [{ id: `l${i}`, type: 'link', text: '', targetId: target }] });
    };
    await new Promise((res) => (tx.oncomplete = res));
    db.close();
  }, id);
  await page.reload();
  const fold = page.locator('.featured').getByRole('button', { name: '反向連結 12' });
  await expect(fold).toHaveAttribute('aria-expanded', 'false');
  await expect(page.locator('.featured')).not.toContainText('來源');
  // The list at the end of the page is still there.
  await expect(page.locator('.backlinks .backlink')).toHaveCount(12);
  await fold.click();
  await expect(page.locator('.featured .chip', { hasText: '來源' })).toHaveCount(12);
  await fold.click();
  await expect(page.locator('.featured')).not.toContainText('來源');
});

test('任務: the compact view shows names and notes only, on the home page and the 任務 page, and stays', async ({ page }) => {
  await page.goto('/#/tasks');
  await page.getByRole('button', { name: '新增任務', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: '新增任務' });
  await dialog.getByRole('textbox', { name: '任務名稱' }).fill('撰寫每日報告');
  await dialog.getByRole('textbox', { name: '任務說明' }).fill('讓自己的記憶不中斷');
  await dialog.getByLabel('提醒我').check();
  await dialog.getByRole('button', { name: '儲存' }).click();
  const card = page.locator('.task-card', { hasText: '撰寫每日報告' });
  await expect(card.locator('.task-icon')).toBeVisible();
  await expect(card).toContainText('21:00');
  await page.getByRole('button', { name: '精簡檢視' }).click();
  await expect(card.locator('.task-icon')).toHaveCount(0);
  await expect(card).not.toContainText('21:00');
  await expect(card).toContainText('讓自己的記憶不中斷');
  await page.goto('/');
  await page.reload();
  await expect(card).toBeVisible();
  await expect(card.locator('.task-icon')).toHaveCount(0);
  await card.getByRole('checkbox').click();
  await expect(card.getByRole('checkbox')).toHaveAttribute('aria-checked', 'true');
  await page.getByRole('button', { name: '顯示完整卡片' }).click();
  await expect(card.locator('.task-icon')).toBeVisible();
});

test('the 任務 widget: gets the tasks, and what is ticked in it is kept', async ({ page }) => {
  // A stand-in for scripts/EyesWidget.kt and its bridge.
  await page.addInitScript(() => {
    const w = window as unknown as Record<string, any>;
    w.ticks = [];
    w.want = '';
    w.EyesWidget = {
      sync: () =>
        setTimeout(() => {
          const a = w.__eyesWidget?.(JSON.parse(JSON.stringify(w.ticks)), w.want, w.art?.id ?? '') ?? null;
          if (!a) return;
          w.want = '';
          w.got = a;
          if (a.art) w.art = a.art;
          if (a.pin) (w.pinned ??= {})[a.pin] = 1;
          w.ticks = w.ticks.filter((t: { seq: number }) => t.seq > a.took);
          w.__eyesWidgetStatus?.({ canPin: true, placed: w.pinned?.tasks ?? 0, activity: w.pinned?.activity ?? 0 });
        }, 0),
    };
  });
  await page.goto('/#/tasks');
  const dialog = page.getByRole('dialog', { name: '新增任務' });
  const add = async (name: string) => {
    await page.getByRole('button', { name: '新增任務', exact: true }).click();
    await dialog.getByRole('textbox', { name: '任務名稱' }).fill(name);
  };
  await add('散步');
  await dialog.getByRole('button', { name: '儲存' }).click();
  await page.getByRole('tab', { name: '待辦事項' }).click();
  await add('準備展覽');
  await dialog.getByRole('textbox', { name: '新增子任務' }).fill('印海報');
  await dialog.getByRole('button', { name: '儲存' }).click();
  type T = { id: string; name: string; note: string; days: string; did: string[]; done: boolean };
  const got = () => page.evaluate(() => (window as unknown as { got?: { tasks: T[]; colors: Record<string, string> } }).got);
  const task = async (name: string) => (await got())?.tasks.find((t) => t.name === name);
  await expect.poll(async () => (await task('準備展覽'))?.note).toBe('0/1');
  expect((await task('散步'))?.days).toBe('0123456');
  for (const c of Object.values((await got())!.colors)) expect(c).toMatch(/^#[0-9a-f]{6}$/);
  // Its letters and icons, in the app's font: a letter has ink, and room for it on the sheet.
  const art = await page.evaluate(async () => {
    const a = (window as unknown as { art: { sheet: string; glyphs: Record<string, number[]>; icons: Record<string, string>; height: number } }).art;
    const img = new Image();
    img.src = `data:image/png;base64,${a.sheet}`;
    await img.decode();
    const c = document.createElement('canvas');
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext('2d')!;
    g.drawImage(img, 0, 0);
    const [x, y, w] = a.glyphs['展'];
    const ink = [...g.getImageData(x, y, w, a.height).data].filter((v, i) => i % 4 === 3 && v > 128).length;
    return { ink, letters: Object.keys(a.glyphs).join(''), icons: Object.keys(a.icons), fits: Object.values(a.glyphs).every(([gx, gy, gw]) => gx + gw <= img.width && gy + a.height <= img.height) };
  });
  expect(art.ink).toBeGreaterThan(200);
  expect(art.fits).toBe(true);
  for (const c of '散步準備展覽週任務0189/…') expect(art.letters).toContain(c);
  expect(art.icons).toEqual(expect.arrayContaining(['🔁', '📝']));
  // Ticked in the widget (the daily one yesterday, before midnight), then the app is opened from it.
  const ids = [(await task('散步'))!.id, (await task('準備展覽'))!.id];
  const day = await page.evaluate(([a, b]) => {
    const w = window as unknown as Record<string, any>;
    const y = new Date(Date.now() - 86400_000);
    const day = `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, '0')}-${String(y.getDate()).padStart(2, '0')}`;
    w.ticks = [
      { id: a, daily: true, day, on: true, at: +y, seq: 1 },
      { id: b, daily: false, day, on: true, at: Date.now(), seq: 2 },
    ];
    w.want = 'newtodo';
    w.EyesWidget.sync();
    return day;
  }, ids);
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole('button', { name: '待辦事項' })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('checkbox', { name: '完成：準備展覽' })).toHaveAttribute('aria-checked', 'true');
  await expect.poll(async () => (await task('散步'))?.did).toEqual([day]);
  await expect.poll(async () => (await task('準備展覽'))?.done).toBe(true);
  expect(await page.evaluate(() => (window as unknown as { ticks: unknown[] }).ticks)).toEqual([]);
  await page.getByRole('tab', { name: '每日任務' }).click();
  await expect(page.getByRole('checkbox', { name: '完成：散步' })).toHaveAttribute('aria-checked', 'false');
  // The 編輯紀錄 calendar: today's count; tapped, it opens the page.
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await page.evaluate(() => {
    const w = window as unknown as Record<string, any>;
    w.want = 'activity';
    w.EyesWidget.sync();
  });
  await expect(page.getByRole('heading', { name: '編輯紀錄', level: 1 })).toBeVisible();
  const act = () => page.evaluate(() => (window as unknown as { got: { activity: { counts: Record<string, number>; months: Record<string, string>; week: string[] } } }).got.activity);
  expect((await act()).week).toHaveLength(7);
  expect(Object.keys((await act()).months)).toHaveLength(3);
  await page.getByRole('button', { name: '把編輯紀錄放到手機桌面' }).click();
  await expect(page.getByRole('button', { name: '把編輯紀錄放到手機桌面' })).toHaveCount(0);
  await page.goto('/#/tasks');
  // Put on the home screen from the page; then no longer offered.
  await page.getByRole('button', { name: '把任務放到手機桌面' }).click();
  await expect(page.getByRole('button', { name: '把任務放到手機桌面' })).toHaveCount(0);
});

test('編輯紀錄: 那年今日 shows the three pages most was written on, a month and a year ago', async ({ page }) => {
  await page.goto('/');
  const block = page.locator('.activity-block');
  await expect(block).toBeVisible();
  await expect(block.getByRole('region', { name: '那年今日' })).toHaveCount(0);
  await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((r) => {
      const q = indexedDB.open('eyes');
      q.onsuccess = () => r(q.result);
    });
    const all = await new Promise<Record<string, any>[]>((r) => {
      db.transaction('objects').objectStore('objects').getAll().onsuccess = (e) => r((e.target as IDBRequest).result);
    });
    const home = all.find((o) => o.isHome)!;
    const before = (months: number) => {
      const n = new Date();
      const last = new Date(n.getFullYear(), n.getMonth() + 1 - months, 0).getDate();
      const d = new Date(n.getFullYear(), n.getMonth() - months, Math.min(n.getDate(), last));
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };
    home.relations = {
      ...home.relations,
      [`__acts:${before(1)}:devA`]: 'p1,p2,p3,p4,gone',
      [`__actc:${before(1)}:devA`]: 'p1=5,p2=300,p3=40,gone=999',
      [`__acts:${before(12)}:devA`]: 'p4',
    };
    const t = db.transaction('objects', 'readwrite');
    t.objectStore('objects').put(home);
    for (const [id, name] of [['p1', '雨天筆記'], ['p2', '第三章'], ['p3', '角色設定'], ['p4', '舊的想法']]) t.objectStore('objects').put({ ...home, id, name, isHome: false, blocks: [], relations: {}, links: [], clock: {}, updatedAt: Date.now() });
    await new Promise((r) => (t.oncomplete = r));
    db.close();
  });
  await page.reload();
  for (const where of ['.activity-block', '.activity-page']) {
    const memory = page.locator(where).getByRole('region', { name: '那年今日' });
    await expect(memory.getByRole('group', { name: '一個月前' }).locator('.home-row')).toHaveText([/第三章.*＋300 字/, /角色設定.*＋40 字/, /雨天筆記.*＋5 字/]);
    await expect(memory.getByRole('group', { name: '一年前' }).locator('.home-row')).toHaveText([/舊的想法$/]);
    if (where === '.activity-block') await page.goto('/#/activity');
  }
  // Only beside this month.
  await page.getByRole('button', { name: '上個月' }).click();
  await expect(page.getByRole('region', { name: '那年今日' })).toHaveCount(0);
  await page.getByRole('button', { name: '下個月' }).click();
  await page.locator('.activity-memory .home-row', { hasText: '第三章' }).click();
  await expect(page.locator('.title-input, h1[contenteditable], [aria-label="標題"]').first()).toBeVisible();
  // 字數, in the page's ⋯ menu.
  await page.getByRole('button', { name: '更多', exact: true }).first().click();
  await page.getByText('字數…').click();
  const count = page.getByRole('dialog', { name: '字數' });
  await expect(count.locator('dd')).toHaveText(['0', '0', '0']);
  await page.keyboard.press('Escape');
  await expect(count).toHaveCount(0);
});

test('編輯紀錄: what was edited each day, in the block and on its page', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.activity-block')).toBeVisible();
  const make = async (name: string) => {
    await page.evaluate(async (name) => {
      const db = await new Promise<IDBDatabase>((r) => {
        const q = indexedDB.open('eyes');
        q.onsuccess = () => r(q.result);
      });
      const all = await new Promise<Record<string, any>[]>((r) => {
        db.transaction('objects').objectStore('objects').getAll().onsuccess = (e) => r((e.target as IDBRequest).result);
      });
      const home = all.find((o) => o.isHome)!;
      const day = (back: number) => {
        const d = new Date(Date.now() - back * 86400_000);
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      };
      const page = (id: string, n: string, extra = {}) => ({ ...home, id, name: n, isHome: false, blocks: [], relations: {}, links: [], clock: {}, updatedAt: Date.now(), ...extra });
      home.relations = {
        ...home.relations,
        [`__act:${day(0)}:devA`]: '2,30',
        [`__acts:${day(0)}:devA`]: 'pageA,pageB',
        [`__act:${day(0)}:devB`]: '2,5',
        [`__acts:${day(0)}:devB`]: 'pageA,pageGone',
      };
      const t = db.transaction('objects', 'readwrite');
      t.objectStore('objects').put(home);
      t.objectStore('objects').put(page('pageA', name));
      t.objectStore('objects').put(page('pageB', '第二頁'));
      await new Promise((r) => (t.oncomplete = r));
      db.close();
    }, name);
    await page.reload();
  };
  await make('第一頁');
  const block = page.locator('.activity-block');
  await expect(block).toBeVisible();
  await expect(block.getByRole('button', { name: '字數', exact: true })).toHaveCount(0);
  await expect(block.locator('.activity-list')).toHaveCount(0);
  // Unfolded: today's pages, each once though edited on two devices.
  await block.getByRole('button', { name: '今天編輯過的條目' }).click();
  await expect(block.locator('.activity-list .home-row')).toHaveCount(2);
  await expect(block.locator('.activity-date')).toContainText('3 個條目');
  await expect(block.locator('.activity-list')).toContainText('另有 1 個已刪除或在垃圾桶。');
  // Its day in the calendar folds it again.
  await block.locator('.activity-day.today').click();
  await expect(block.locator('.activity-list')).toHaveCount(0);
  await block.locator('.activity-day.today').click();
  // Really edited: written down at once when the page is opened.
  await block.getByRole('button', { name: '第二頁' }).click();
  await page.locator('.title-input, h1[contenteditable], [aria-label="標題"]').first().click();
  await page.keyboard.type('改');
  await page.waitForTimeout(800);
  await page.goto('/#/activity');
  const list = page.locator('.activity-page .activity-list').first();
  await expect(list.locator('.home-row').first()).toContainText('改');
  await list.locator('.home-row').nth(1).click();
  await expect(page).toHaveURL(/#\/obj\/pageA/);
});

test('the top bar shows the pages gone through, not the type', async ({ page, isMobile }) => {
  test.skip(isMobile, 'computer only');
  await page.goto('/#/');
  const path = page.getByRole('navigation', { name: '路徑' });
  const go = (hash: string) => page.evaluate((h) => (location.hash = h), hash);
  await go('#/tasks');
  await expect(path.locator('.crumb')).toHaveText([/首頁/, /任務/]);
  await go('#/activity');
  await go('#/graph');
  await go('#/bin');
  await expect(path.locator('.crumb')).toHaveText(['…', /任務/, /編輯紀錄/, /關係圖/, /垃圾桶/]);
  // Back to a page on it: cut there. Kept by a reload.
  await path.getByRole('button', { name: '編輯紀錄' }).click();
  await expect(page).toHaveURL(/#\/activity/);
  await expect(path.locator('.crumb')).toHaveText([/首頁/, /任務/, /編輯紀錄/]);
  await page.reload();
  await expect(path.locator('.crumb')).toHaveText([/首頁/, /任務/, /編輯紀錄/]);
  await go('#/graph');
  await go('#/bin');
  await path.getByRole('button', { name: '更早的頁面' }).click();
  await page.getByRole('menuitem', { name: '首頁' }).click();
  await expect(path.locator('.crumb')).toHaveText([/首頁/]);
});

test('搜尋: Enter right after typing opens what was typed, not what the list showed before', async ({ page }) => {
  await newPageTitled(page, '海邊散步');
  await page.waitForTimeout(500); // saved
  await newPageTitled(page, '山頂日出');
  await page.waitForTimeout(500);
  await page.goto('/#/');
  await page.getByRole('button', { name: '搜尋' }).first().click();
  const box = page.locator('.palette-input input');
  await box.fill('山頂');
  await expect(page.locator('.palette-item').first()).toContainText('山頂日出');
  // Both in one go, before the list can follow.
  await box.evaluate((el: HTMLInputElement) => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(el, '海邊');
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
  });
  await expect(page.locator('.title-input')).toHaveText('海邊散步');
});

test('the name between previous and next lists the collection; back goes to the page before', async ({ page }) => {
  await newPageTitled(page, '總表頁');
  for (let i = 1; i <= 30; i++) {
    await page.keyboard.type(`第 ${i} 行`);
    await page.keyboard.press('Enter');
  }
  await slash(page, '內嵌集合');
  await page.locator('.palette-input input').fill('我的任務');
  await page.locator('.palette-item', { hasText: '我的任務' }).first().click();
  await page.locator('.inline-set').getByRole('tab', { name: '全部任務' }).click();
  const cells = page.locator('.inline-set .grid tbody .name-cell');
  await expect(cells).toHaveCount(3);
  // The view shows two at most.
  await page.locator('.inline-set').getByRole('button', { name: '檢視設定' }).click();
  await page.getByLabel('顯示上限').fill('2');
  await page.getByLabel('顯示上限').press('Enter');
  await page.keyboard.press('Escape');
  await expect(cells).toHaveCount(2);
  const names = (await cells.allTextContents()).map((n) => n.trim());
  await cells.first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const home = page.url();
  const top = await page.locator('.page-scroll').evaluate((e) => e.scrollTop);
  expect(top).toBeGreaterThan(200);
  await cells.first().click();
  const title = page.locator('.title-input');
  await expect(title).toHaveText(names[0]);

  const bar = page.getByRole('navigation', { name: '同一集合的物件' });
  const open = () => bar.getByRole('button', { name: '「我的任務」的條目' }).click();
  const panel = page.getByRole('dialog', { name: '「我的任務」的條目' });
  const items = panel.locator('.browse-panel-item');
  await open();
  await expect(page).not.toHaveURL(home);
  await expect(panel.locator('[aria-current]')).toHaveText(names[0]);
  await expect(items).toHaveCount(2);
  await panel.getByRole('button', { name: /顯示全部（還有 1 個）/ }).click();
  await expect(items).toHaveCount(3);
  const third = (await items.nth(2).textContent())!.trim();
  await items.nth(2).click();
  await expect(panel).toBeHidden();
  await expect(title).toHaveText(third);
  await expect(bar).toContainText('3/3');
  // One past the limit is open: the list shows it.
  await open();
  await expect(panel.locator('[aria-current]')).toHaveText(third);
  await items.nth(1).click();
  await expect(title).toHaveText(names[1]);
  // Back: the entries, as they were visited, then the page the collection is in.
  const back = () => page.evaluate(() => void (window as unknown as { __eyesBack: () => void }).__eyesBack());
  await back();
  await expect(title).toHaveText(third);
  // With the list open, back closes only that.
  await open();
  await expect(panel).toBeVisible();
  await back();
  await expect(panel).toBeHidden();
  await expect(title).toHaveText(third);
  await back();
  await expect(title).toHaveText(names[0]);
  await back();
  await expect(title).toHaveText('總表頁');

  // Another view, chosen at the top: its own filter, and the page's view stays as it was.
  await cells.first().click();
  await expect(title).toHaveText(names[0]);
  await open();
  await panel.getByRole('button', { name: '檢視：全部任務' }).click();
  const other = page.locator('.popover .menu-item').filter({ hasNotText: '全部任務' }).first();
  const otherName = (await other.textContent())!.trim();
  await other.click();
  await expect(panel.getByRole('button', { name: `檢視：${otherName}` })).toBeVisible();
  await expect(panel).toBeVisible();
  // Its head goes back to the collection, where it was.
  await panel.getByRole('button', { name: '回到「我的任務」' }).click();
  await expect(page).toHaveURL(home);
  await expect(panel).toBeHidden();
  await expect(page.locator('.inline-set').getByRole('tab', { name: '全部任務' })).toHaveAttribute('aria-selected', 'true');
  await expect.poll(() => page.locator('.page-scroll').evaluate((e) => e.scrollTop)).toBeGreaterThan(top - 60);
});

/** A page with "看 @歡迎來到 EYES 這裡" on its first line. */
async function lineWithMention(page: Page, title: string) {
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await newPageTitled(page, title);
  await page.keyboard.type('看 ');
  await slash(page, '提及');
  await page.locator('.palette-input input').fill('歡迎');
  await page.locator('.palette-item', { hasText: '歡迎來到 EYES' }).first().click();
  await expect(page.locator('.editor [data-mention]')).toHaveCount(1);
  await page.keyboard.type('這裡');
  await page.waitForTimeout(500);
}
/** The link is there, and opens its page. */
async function mentionWorks(page: Page) {
  const link = page.locator('.editor [data-mention]');
  await expect(link).toHaveCount(1);
  await expect(link).toHaveText(/歡迎來到 EYES/);
  await page.waitForTimeout(500);
  await page.reload();
  await link.click();
  await expect(page.locator('.title-input')).toHaveText('歡迎來到 EYES');
}

test('a link to a page stays one when only it is selected and copied', async ({ page }) => {
  await lineWithMention(page, '連結來源');
  await page.evaluate(() => {
    const t = document.querySelector('.editor [data-mention]')!.firstChild!;
    (t.parentElement!.closest('.editable') as HTMLElement).focus();
    getSelection()!.setBaseAndExtent(t, 0, t, t.textContent!.length); // a long press on it
  });
  await page.keyboard.press('Control+c');
  await newPageTitled(page, '連結目的');
  await page.keyboard.type('前');
  await page.keyboard.press('Control+v');
  await mentionWorks(page);
});

test('a link to a page stays one when its block is copied in selection mode and pasted in a line', async ({ page }) => {
  await lineWithMention(page, '區塊來源');
  if (isMobile(page)) await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).click();
  else {
    await page.locator('.editor .block-row').first().hover();
    await page.locator('.editor .block-row').first().getByRole('button', { name: '區塊選單' }).click();
  }
  await page.getByRole('menuitem', { name: '選取多個區塊…' }).click();
  const bar = page.getByRole('toolbar', { name: '已選取的區塊' });
  await bar.getByRole('button', { name: '複製' }).click();
  await expect(page.getByText('已複製 1 個區塊')).toBeVisible();
  await newPageTitled(page, '區塊目的');
  await page.keyboard.type('前');
  await page.keyboard.press('Control+v');
  await expect(page.locator('.editor .editable').first()).toHaveText(/^前看 .*歡迎來到 EYES.*這裡$/);
  await mentionWorks(page);
});

test('a link to a page stays one when the phone keyboard pastes it (typed in, no paste event)', async ({ page }) => {
  await lineWithMention(page, '鍵盤來源');
  await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('.editor .editable')!;
    el.focus();
    getSelection()!.selectAllChildren(el);
  });
  await page.waitForTimeout(100);
  await page.keyboard.press('Control+c');
  const text = await page.evaluate(() => navigator.clipboard.readText());
  await newPageTitled(page, '鍵盤目的');
  await (await page.context().newCDPSession(page)).send('Input.insertText', { text });
  await mentionWorks(page);
});

test('a page card copied in selection mode is pasted in the text', async ({ page }) => {
  test.skip(!isMobile(page), 'phones only');
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await newPageTitled(page, '卡片來源');
  await slash(page, '連結到物件');
  await page.locator('.palette-input input').fill('我的任務');
  await page.locator('.palette-item', { hasText: '我的任務' }).first().click();
  await expect(page.locator('.editor .link-card')).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement).blur());
  await longPress(page, '.editor .link-card');
  const bar = page.getByRole('toolbar', { name: '已選取的區塊' });
  await bar.getByRole('button', { name: '複製' }).click();
  await expect(page.getByText('已複製 1 個區塊')).toBeVisible();
  await newPageTitled(page, '卡片目的');
  await page.keyboard.press('Control+v');
  await expect(page.locator('.editor .link-card')).toContainText('我的任務');
});

test('a link cut on its own goes, whole, and comes back where it is pasted', async ({ page }) => {
  await lineWithMention(page, '剪下連結');
  await page.evaluate(() => {
    const t = document.querySelector('.editor [data-mention]')!.firstChild!;
    (t.parentElement!.closest('.editable') as HTMLElement).focus();
    getSelection()!.setBaseAndExtent(t, 1, t, 3); // part of it
  });
  await page.keyboard.press('Control+x');
  await expect(page.locator('.editor [data-mention]')).toHaveCount(0);
  await expect(page.locator('.editor .editable').first()).toHaveText(/^看\s+這裡$/);
  await page.keyboard.press('Control+v');
  await mentionWorks(page);
});

test('a link to a page is kept in and out of a table cell', async ({ page }) => {
  await lineWithMention(page, '表格連結');
  await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('.editor .editable')!;
    el.focus();
    getSelection()!.selectAllChildren(el);
  });
  await page.waitForTimeout(100);
  await page.keyboard.press('Control+c');
  await newPageTitled(page, '有表格');
  await slash(page, '表格');
  const cell = page.locator('.editor table .editable').first();
  await cell.click();
  await page.keyboard.press('Control+v');
  await expect(cell.locator('[data-mention]')).toHaveCount(1);
  await cell.evaluate((el: HTMLElement) => {
    el.focus();
    getSelection()!.selectAllChildren(el);
  });
  await page.waitForTimeout(100);
  await page.keyboard.press('Control+c');
  await newPageTitled(page, '從表格來');
  await page.keyboard.press('Control+v');
  await mentionWorks(page);
});

/** Selects these words in the first line that has them. */
async function selectWords(page: Page, words: string) {
  await page.evaluate((w) => {
    for (const ed of document.querySelectorAll<HTMLElement>('.editor .editable')) {
      const walk = document.createTreeWalker(ed, NodeFilter.SHOW_TEXT);
      for (let n = walk.nextNode(); n; n = walk.nextNode()) {
        const i = n.textContent!.indexOf(w);
        if (i < 0) continue;
        ed.focus();
        getSelection()!.setBaseAndExtent(n, i, n, i + w.length);
        return;
      }
    }
    throw new Error(`no ${w}`);
  }, words);
  await page.waitForTimeout(150);
}

/** 稍後回來 on the selected words: the bar over them, or the phone's block menu. */
async function laterOnSelection(page: Page) {
  if (isMobile(page)) {
    await page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }).click();
    await page.getByRole('menuitem', { name: '稍後回來（選取的文字）...' }).click();
  } else await page.locator('.format-bar').getByRole('button', { name: '稍後回來：標記選取的文字' }).click();
  return page.getByRole('alertdialog');
}

test('稍後回來 on selected words: several in a line, each listed, opened and ticked off on its own', async ({ page }) => {
  await newPageTitled(page, '標註頁');
  await page.keyboard.type('開頭要補資料，中間的日期待查，結尾沒問題');
  await page.waitForTimeout(500);
  await selectWords(page, '要補資料');
  let dialog = await laterOnSelection(page);
  await expect(dialog.getByLabel('條目名稱')).toHaveValue('要補資料');
  await dialog.getByLabel('內容').fill('去圖書館');
  await dialog.getByRole('button', { name: '加入' }).click();
  await expect(page.locator('.editor [data-later]')).toHaveText(['要補資料']);
  await selectWords(page, '日期');
  dialog = await laterOnSelection(page);
  await dialog.getByRole('button', { name: '加入' }).click();
  const marks = page.locator('.editor [data-later]');
  await expect(marks).toHaveText(['要補資料', '日期']);
  await expect(page.locator('.block-row.has-edit-todo')).toHaveCount(0); // the words, not the block
  await expect(marks.first()).toHaveCSS('box-shadow', /2px/);
  // The bookmark is beside the text, not over it.
  const line = (await page.locator('.editor .editable').first().boundingBox())!;
  expect((await page.locator('.edit-todo-mark').boundingBox())!.x).toBeGreaterThanOrEqual(line.x + line.width - 1);
  await page.waitForTimeout(700);

  // Selecting inside one edits it.
  await selectWords(page, '補資');
  dialog = await laterOnSelection(page);
  await expect(dialog.getByLabel('內容')).toHaveValue('去圖書館');
  await dialog.getByLabel('條目名稱').fill('補開頭');
  await dialog.getByRole('button', { name: '儲存' }).click();
  await page.waitForTimeout(500);

  await page.goto('/');
  const section = page.getByRole('region', { name: '繼續編輯...' });
  await expect(section.locator('.edit-todo-name')).toHaveText(['日期', '補開頭']);
  await section.getByRole('button', { name: '釘選：補開頭' }).click();
  await expect(section.locator('.edit-todos-pinned .edit-todo-name')).toHaveText('補開頭');
  await section.getByRole('checkbox', { name: '完成：日期' }).click();
  await expect(section.locator('.edit-todo-name')).toHaveText(['補開頭']);
  await section.locator('.edit-todos-pinned .edit-todo-text').click();
  await expect(page.locator('.title-input')).toHaveText('標註頁');
  await expect(marks).toHaveText(['要補資料']);
  await expect(marks).toBeInViewport();
  await expect(page.locator('.editor .editable').first()).toHaveText('開頭要補資料，中間的日期待查，結尾沒問題');

  // Its bookmark takes it off here.
  await page.locator('.edit-todo-mark').click();
  await page.getByRole('menuitem', { name: '移除：補開頭' }).click();
  await expect(marks).toHaveCount(0);
  await expect(page.locator('.edit-todo-mark')).toHaveCount(0);
  await expect(page.locator('.editor .editable').first()).toHaveText('開頭要補資料，中間的日期待查，結尾沒問題');
});

test('稍後回來 on words: copies are plain, deleted words are no longer listed', async ({ page }) => {
  await newPageTitled(page, '刪掉標註');
  await page.keyboard.type('留著這個字');
  await page.waitForTimeout(500);
  await selectWords(page, '這個');
  await (await laterOnSelection(page)).getByRole('button', { name: '加入' }).click();
  await expect(page.locator('.editor [data-later]')).toHaveCount(1);
  await page.evaluate(() => {
    const el = document.querySelector<HTMLElement>('.editor .editable')!;
    el.focus();
    getSelection()!.selectAllChildren(el);
  });
  await page.waitForTimeout(100);
  await page.keyboard.press('Control+c');
  await page.keyboard.press('End');
  await page.keyboard.press('Control+v');
  await expect(page.locator('.editor .editable').first()).toHaveText('留著這個字留著這個字');
  await expect(page.locator('.editor [data-later]')).toHaveCount(1);
  await selectWords(page, '這個');
  await page.keyboard.press('Delete');
  await expect(page.locator('.edit-todo-mark')).toHaveCount(0);
  await page.waitForTimeout(700);
  await page.goto('/');
  await expect(page.getByRole('region', { name: '繼續編輯...' }).locator('.edit-todo-name')).toHaveCount(0);
});

test('稍後回來 on words in a table cell', async ({ page }) => {
  test.skip(isMobile(page), 'the phone has its bar for lines of text only');
  await newPageTitled(page, '表格標註');
  await slash(page, '表格');
  await page.locator('.editor table .editable').first().click();
  await page.keyboard.type('格子裡要改');
  await page.waitForTimeout(500);
  await selectWords(page, '要改');
  await (await laterOnSelection(page)).getByRole('button', { name: '加入' }).click();
  await expect(page.locator('.editor table [data-later]')).toHaveText('要改');
  await expect(page.locator('.edit-todo-mark')).toHaveCount(1);
});

test('pressing what opened a menu again closes it; once more opens it', async ({ page }) => {
  const press = async (x: Locator) => {
    const b = (await x.boundingBox())!;
    const at = [b.x + b.width / 2, b.y + b.height / 2] as const;
    // Where it is on screen, whatever lies over it, as a finger or a mouse does.
    if (isMobile(page)) await page.touchscreen.tap(...at);
    else await page.mouse.click(...at);
    await page.waitForTimeout(350);
  };
  const pop = page.locator('.popover');
  const toggles = async (x: Locator) => {
    for (const n of [1, 0, 1, 0]) {
      await press(x);
      await expect(pop).toHaveCount(n);
    }
  };
  await newPageTitled(page, '開關選單');
  await page.keyboard.type('一行字');
  await page.waitForTimeout(500);
  // A button's menu.
  await toggles(page.getByRole('button', { name: '更多' }).first());
  // The block menu: its place is the block's, not the button's.
  if (isMobile(page)) {
    await page.locator('.editor .editable').first().tap();
    await press(page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }));
    await expect(pop).toHaveCount(1);
    await press(page.locator('.mobile-kbd-bar').getByRole('button', { name: '區塊選單' }));
    await expect(pop).toHaveCount(0);
  }
  // A dropdown.
  await page.goto('/#/library/relations');
  const drop = page.getByRole('button', { name: '用在類型' });
  await expect(drop).toBeVisible();
  await page.waitForTimeout(500);
  await toggles(drop);
  // Then it still chooses.
  await press(drop);
  await page.getByRole('option', { name: '沒有類型使用' }).click();
  await expect(drop).toContainText('沒有類型使用');
  // Something else pressed while it is open still works at once.
  if (isMobile(page)) {
    await press(drop);
    await press(page.getByRole('button', { name: '側欄', exact: true }));
    await expect(pop).toHaveCount(0);
    await expect(page.locator('.sidebar')).toBeInViewport();
  }
});

test('page cards in a page: as a line or as a square, from the menu of a held card (phones) or a right-click', async ({ page }, info) => {
  await newPageTitled(page, '人物表');
  await page.keyboard.type('主要角色');
  await page.keyboard.press('Enter');
  for (const name of ['我的任務', '歡迎來到 EYES', '整理本週想法']) {
    await slash(page, '連結到物件');
    await page.locator('.palette-input input').fill(name);
    await page.locator('.palette-item').first().click();
    await page.waitForTimeout(400);
    await page.locator('.editor .editable').last().click();
  }
  const cards = page.locator('.editor .link-card');
  const tiles = page.locator('.editor .tile-card');
  const bars = page.getByRole('toolbar', { name: '已選取的區塊' });
  const shot = async (n: string) => process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/tiles-${info.project.name}-${n}.png` }));
  await expect(cards).toHaveCount(3);
  if (isMobile(page)) {
    await hold(page, cards.first(), 800);
    for (const n of [1, 2]) await page.locator('.editor .block-row.t-link').nth(n).tap();
    await expect(bars).toContainText('已選取 3 個');
    await bars.getByRole('button', { name: '更多' }).click();
    await page.waitForTimeout(300);
    await shot('1');
    await page.getByRole('menuitem', { name: '以方塊顯示' }).click();
    await page.getByRole('button', { name: '結束選取' }).first().click();
  } else {
    for (let n = 0; n < 3; n++) {
      await cards.first().click({ button: 'right' });
      if (!n) await shot('1');
      await page.getByRole('menuitem', { name: '以方塊顯示' }).click();
    }
  }
  await expect(tiles).toHaveCount(3);
  await expect(cards).toHaveCount(0);
  await page.waitForTimeout(3500); // saved
  if (!isMobile(page)) await tiles.nth(1).hover();
  await page.waitForTimeout(200);
  await shot('2');
  // (One under the mouse stands a little higher.)
  if (!isMobile(page)) await page.mouse.move(2, 2);
  await page.waitForTimeout(300);
  const at = await Promise.all([0, 1, 2].map(async (n) => (await tiles.nth(n).boundingBox())!));
  expect(Math.abs(at[0].width - at[0].height)).toBeLessThan(2);
  for (const n of [1, 2]) expect(Math.abs(at[n].y - at[0].y)).toBeLessThan(2); // side by side
  // Names are whole, on the one with a cover too.
  for (const n of [0, 1, 2]) expect(await tiles.nth(n).evaluate((t) => t.scrollHeight - t.clientHeight)).toBeLessThanOrEqual(1);
  // Kept, and one of them back to a line.
  await page.reload();
  await expect(tiles).toHaveCount(3);
  await page.waitForTimeout(500);
  if (isMobile(page)) {
    await hold(page, tiles.nth(1), 800);
    await bars.getByRole('button', { name: '更多' }).click();
  } else await tiles.nth(1).click({ button: 'right' });
  await page.getByRole('menuitem', { name: '以一行顯示' }).click();
  await expect(tiles).toHaveCount(2);
  await expect(cards).toHaveCount(1);
});

test('/屬性: a property found by name, or made on the spot, sits in the page and is the page\'s own', async ({ page }, info) => {
  await newPageTitled(page, '角色資料');
  // The old name finds it too.
  await page.keyboard.type('/關聯');
  await expect(page.locator('.slash .menu-item').first()).toContainText('屬性');
  for (let i = 0; i < 3; i++) await page.keyboard.press('Backspace');
  await page.waitForTimeout(300);
  // Made here.
  await slash(page, '屬性');
  const pick = page.getByPlaceholder('搜尋或建立屬性…');
  await pick.fill('心情');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/prop-${info.project.name}-1.png` });
  await page.getByRole('button', { name: '建立屬性「心情」' }).click();
  await page.locator('.popover .menu-item', { hasText: '文字' }).first().click();
  const rows = page.locator('.editor .rel-block');
  await expect(rows).toHaveCount(1);
  await expect(rows.first()).toContainText('心情');
  // One there already, by a part of its name.
  await page.waitForTimeout(500);
  await page.locator('.editor .editable').last().click();
  await slash(page, '屬性');
  await pick.fill('標');
  await page.locator('.popover .menu-item', { hasText: '標籤' }).first().click();
  await expect(rows).toHaveCount(2);
  await expect(rows.nth(1)).toContainText('標籤');
  // One the app keeps itself.
  await page.waitForTimeout(500);
  await page.locator('.editor .editable').last().click();
  await slash(page, '屬性');
  await pick.fill('建立');
  await page.locator('.popover .menu-item', { hasText: '建立' }).first().click();
  await expect(rows).toHaveCount(3);
  await page.waitForTimeout(800);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/prop-${info.project.name}-2.png` });
  // Kept, and in the page's 屬性 panel.
  await page.reload();
  await expect(rows).toHaveCount(3);
  const panel = page.getByRole('complementary', { name: '屬性' });
  if (!(await panel.isVisible())) await page.locator('.topbar').getByRole('button', { name: '屬性', exact: true }).click();
  await expect(panel.locator('.rel-row', { hasText: '心情' })).toHaveCount(1);
});

test('a set in a page: in full, as a line or as a square, and back', async ({ page }, info) => {
  const shot = async (n: string) => process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/set-${info.project.name}-${n}.png` }));
  await newPageTitled(page, '放集合');
  await slash(page, '內嵌集合');
  await page.locator('.palette-input input').fill('我的任務');
  await page.locator('.palette-item').first().click();
  const full = page.locator('.editor .inline-set');
  const line = page.locator('.editor .link-card');
  const tile = page.locator('.editor .tile-card');
  await expect(full).toHaveCount(1);
  await page.waitForTimeout(3000);
  // From its own head.
  await full.getByRole('button', { name: '顯示方式' }).click();
  await page.waitForTimeout(300);
  await shot('1');
  await page.getByRole('menuitem', { name: '以一行顯示' }).click();
  await expect(line).toHaveText(/我的任務/);
  await expect(full).toHaveCount(0);
  // From the card's menu.
  const choose = async (card: Locator, how: string) => {
    if (isMobile(page)) {
      await hold(page, card, 800);
      await page.getByRole('toolbar', { name: '已選取的區塊' }).getByRole('button', { name: '更多' }).click();
    } else await card.click({ button: 'right' });
    await page.waitForTimeout(300);
    if (how === '以方塊顯示') await shot('2');
    await page.getByRole('menuitem', { name: how }).click();
    if (isMobile(page)) await page.getByRole('button', { name: '結束選取' }).first().click();
    await page.waitForTimeout(300);
  };
  await choose(line, '以方塊顯示');
  await expect(tile).toHaveCount(1);
  await page.waitForTimeout(700);
  await page.reload();
  await expect(tile).toHaveCount(1);
  await page.waitForTimeout(500);
  await choose(tile, '內嵌顯示');
  await expect(full).toHaveCount(1);
  await expect(full.locator('.set')).toBeVisible();
  // A page's card has no such choice.
  await page.locator('.editor .editable').last().click();
  await slash(page, '連結到物件');
  await page.locator('.palette-input input').fill('歡迎來到');
  await page.locator('.palette-item').first().click();
  await expect(line).toHaveCount(1);
  if (!isMobile(page)) {
    await line.click({ button: 'right' });
    await expect(page.getByRole('menuitem', { name: '以方塊顯示' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: '內嵌顯示' })).toHaveCount(0);
  }
});

test('the five themes: picked in the settings, and kept', async ({ page }) => {
  await page.goto('/#/settings');
  const themes = page.getByRole('group', { name: '主題' });
  await expect(themes.getByRole('button')).toHaveText(['白天世界', 'EYES終端', '故障訊號', '隨機變數', '漠視', '跟隨系統']);
  const bg = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  for (const [name, colour] of [
    ['EYES終端', 'rgb(28, 47, 21)'],
    ['故障訊號', 'rgb(14, 19, 38)'],
    ['隨機變數', 'rgb(111, 48, 4)'],
    ['漠視', 'rgb(243, 250, 247)'],
    ['白天世界', 'rgb(240, 255, 217)'],
  ]) {
    await themes.getByRole('button', { name }).click();
    await expect.poll(bg).toBe(colour);
  }
  await themes.getByRole('button', { name: '故障訊號' }).click();
  await page.waitForTimeout(300);
  await page.reload();
  await expect.poll(bg).toBe('rgb(14, 19, 38)');
  await expect(themes.getByRole('button', { name: '故障訊號' })).toHaveAttribute('aria-pressed', 'true');
});

/** The native side of the Google sign-in, with Google's answers made up. */
async function fakeGoogle(page: Page) {
  await page.route('https://www.googleapis.com/**', (r) =>
    r.fulfill({ json: r.request().method() === 'POST' ? { id: 'x', name: 'x' } : { files: [] }, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }),
  );
  await page.addInitScript(() => {
    const w = window as any;
    const cbs: Record<number, (e: unknown) => void> = {};
    let n = 0;
    let redirect = 0;
    w.google = { opened: [], forms: [] };
    w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => undefined };
    w.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main' } },
      transformCallback: (f: (e: unknown) => void) => ((cbs[++n] = f), n),
      unregisterCallback: () => undefined,
      invoke: async (c: string, a: any) => {
        if (c === 'oauth_listen') return 4321;
        if (c === 'plugin:event|listen' && a.event === 'oauth-redirect') return (redirect = a.handler);
        if (c === 'plugin:opener|open_url') {
          w.google.opened.push(a.url);
          const state = new URL(a.url).searchParams.get('state');
          setTimeout(() => cbs[redirect]({ event: 'oauth-redirect', id: 1, payload: w.google.deny ? `error=access_denied&state=${state}` : `code=abc&state=${state}` }), 50);
          return null;
        }
        if (c === 'google_token') {
          w.google.forms.push(Object.fromEntries(a.form));
          return JSON.stringify({ access_token: 'at', refresh_token: 'rt', expires_in: 3600, scope: 'openid https://www.googleapis.com/auth/drive.appdata', id_token: `x.${btoa('{"email":"someone@example.com"}')}.x` });
        }
        return null;
      },
    };
  });
}

test('Google sign-in: one button with the built-in client; an own client still works', async ({ page }, info) => {
  await fakeGoogle(page);
  await page.goto('/#/settings');
  const card = page.locator('.sync-card');
  const id = () => page.evaluate(() => { const g = (window as any).google; return [new URL(g.opened.at(-1)).searchParams.get('client_id'), g.forms.at(-1)?.client_id, g.forms.at(-1)?.client_secret]; });
  await expect(page.locator('.splash')).toHaveCount(0, { timeout: 15_000 });
  await expect(card.getByLabel('用戶端 ID')).toHaveCount(0);
  await card.scrollIntoViewIfNeeded();
  if (process.env.SHOTS) await card.screenshot({ path: `${process.env.SHOTS}/login-${info.project.name}-1.png` });
  await card.getByRole('button', { name: '用 Google 登入' }).click();
  await expect(card).toContainText('someone@example.com');
  expect(await id()).toEqual(['e2e-built-in.apps.googleusercontent.com', 'e2e-built-in.apps.googleusercontent.com', 'e2e-made-up']);
  await expect(card).toContainText('上次同步');
  if (process.env.SHOTS) await card.screenshot({ path: `${process.env.SHOTS}/login-${info.project.name}-3.png` });

  // Signed out, with a client of one's own.
  await card.getByRole('button', { name: '登出' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: '登出' }).click();
  await card.getByRole('button', { name: '使用自己的用戶端（進階）' }).click();
  await expect(card.getByRole('button', { name: '用 Google 登入' })).toBeDisabled();
  await card.getByLabel('用戶端 ID').fill('mine.apps.googleusercontent.com');
  await card.getByLabel('用戶端密鑰').fill('my-secret');
  if (process.env.SHOTS) await card.screenshot({ path: `${process.env.SHOTS}/login-${info.project.name}-2.png` });
  await card.getByRole('button', { name: '用 Google 登入' }).click();
  await expect(card).toContainText('someone@example.com');
  expect(await id()).toEqual(['mine.apps.googleusercontent.com', 'mine.apps.googleusercontent.com', 'my-secret']);

  // Kept for the next time; giving up a sign-in with the built-in one does not lose it.
  await page.reload();
  await expect(card).toContainText('someone@example.com');
  await card.getByRole('button', { name: '登出' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: '登出' }).click();
  await expect(card.getByLabel('用戶端 ID')).toHaveValue('mine.apps.googleusercontent.com');
  await card.getByRole('button', { name: '改用 EYES 的登入' }).click();
  await page.evaluate(() => ((window as any).google.deny = true));
  await card.getByRole('button', { name: '用 Google 登入' }).click();
  await expect(page.getByRole('alertdialog')).toContainText('已取消登入');
  await page.reload();
  await expect(card.getByLabel('用戶端 ID')).toHaveValue('mine.apps.googleusercontent.com');
});

test('桌寵: asked where something is, it finds the page and the line, and goes there; it can be dragged', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('eyes.pet', 'on'));
  const shot = async (n: string) => process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/pet-${info.project.name}-${n}.png` }));
  await newPageTitled(page, '月光港');
  await page.keyboard.type('港口的燈塔');
  await newPageTitled(page, '遊記');
  for (let i = 0; i < 40; i++) {
    await page.keyboard.type(`第 ${i} 行`);
    await page.keyboard.press('Enter');
  }
  await page.keyboard.type('傍晚走到月光港看燈塔');
  await page.waitForTimeout(600);
  await page.goto('/#/');
  const pet = page.locator('.pet');
  const panel = page.locator('.pet-panel');
  await expect(pet).toBeVisible();
  await expect(page.locator('.splash')).toHaveCount(0, { timeout: 15_000 });
  await page.waitForTimeout(500);
  await shot('1');
  const frame = () => pet.locator('.pet-art').evaluate((el) => getComputedStyle(el).backgroundPosition);
  if (!isMobile(page)) {
    // It looks where the mouse is (left, then up; a blink may come between).
    const b = (await pet.boundingBox())!;
    await page.mouse.move(b.x - 400, b.y + 25);
    await expect.poll(frame).toBe('57.1429% 100%');
    await page.mouse.move(b.x + 36, b.y - 300);
    await expect.poll(frame).toBe('28.5714% 100%');
  }
  await pet.click();
  await shot('2');
  const ask = async (q: string) => {
    await panel.getByLabel('問題').fill(q);
    await panel.getByLabel('問題').press('Enter');
  };
  await ask('有沒有提過月光港？');
  await expect(panel).toContainText('在 2 個頁面找到「月光港」');
  await expect(panel.locator('.pet-hit').first()).toContainText('月光港');
  await shot('3');
  await panel.locator('.pet-place', { hasText: '傍晚走到' }).click();
  await expect(panel).toHaveCount(0);
  await expect(page).toHaveURL(/#\/obj\//);
  await expect(page.locator('.block-row', { hasText: '傍晚走到' })).toBeInViewport();

  // Kept when opened again; the same place once more, on the page already open.
  await page.locator('.page-scroll').evaluate((el) => (el.scrollTop = 0));
  await page.waitForTimeout(2000);
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await pet.click();
  await panel.locator('.pet-place', { hasText: '傍晚走到' }).click();
  await expect(page.locator('.block-row', { hasText: '傍晚走到' })).toBeInViewport();

  await pet.click();
  await ask('有沒有寫過火星');
  await expect(panel).toContainText('沒有找到「火星」');
  await ask('遊記跟月光港有什麼關係？');
  await expect(panel).toContainText('找不到「遊記」跟「月光港」的關聯');
  // Back closes it and stays on the page.
  const url = page.url();
  await page.goBack();
  await expect(panel).toHaveCount(0);
  expect(page.url()).toBe(url);

  // Dragged: it stays where it was put, and a drag is not a tap.
  const from = (await pet.boundingBox())!;
  await page.mouse.move(from.x + 28, from.y + 28);
  await page.mouse.down();
  await page.mouse.move(120, 300, { steps: 6 });
  await page.mouse.up();
  await expect(panel).toHaveCount(0);
  const near = async () => {
    const b = (await pet.boundingBox())!;
    return Math.abs(b.x + 28 - 120) < 8 && Math.abs(b.y + 28 - 300) < 10;
  };
  await expect.poll(near).toBe(true);
  await page.reload();
  await expect(page.locator('.splash')).toHaveCount(0, { timeout: 15_000 });
  await expect.poll(near).toBe(true);
  await pet.click();
  await shot('4');
  await page.keyboard.press('Escape');

  await page.goto('/#/settings/pet');
  await page.getByLabel('顯示桌寵').uncheck();
  await expect(pet).toHaveCount(0);
});

test('桌寵: left alone it falls asleep; a touch wakes it', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('eyes.pet', 'on'));
  await page.clock.install();
  await page.goto('/#/');
  const art = page.locator('.pet .pet-art');
  await expect(art).toBeVisible();
  await page.clock.fastForward(80_000);
  await expect(art).not.toHaveClass(/sleep/);
  await page.clock.fastForward(11_000);
  await expect(art).toHaveClass(/sleep/);
  await page.keyboard.press('Shift');
  await expect(art).not.toHaveClass(/sleep/);
});

test('桌寵 speaks by itself in EYES: opened, asleep, poked, left alone, a task ticked, 20 minutes', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('eyes.pet', 'on'));
  await page.clock.install();
  await page.goto('/#/');
  const says = page.locator('.pet-say');
  const art = page.locator('.pet .pet-art');
  await expect(page.locator('.splash')).toHaveCount(0, { timeout: 15_000 });
  await expect(art).toBeVisible();
  await page.clock.runFor(5000);
  await expect(says).toContainText(/世界線觀察模式，啟動。|老大，你又來搞事了嗎？|歡迎回來資料庫地獄。/);
  // By itself: nothing to press in it, and a press elsewhere leaves it.
  await expect(says.getByRole('button')).toHaveCount(0);
  await page.mouse.click(2, 2);
  await expect(says).toHaveCount(1);
  await page.clock.runFor(11_000);
  await expect(says).toHaveCount(0);
  // Its eye closes, and it talks in its sleep.
  await page.clock.runFor(82_000);
  await expect(art).toHaveClass(/sleep/);
  await expect(says).toContainText(/Zzz|夢到了另一個世界線的自己/);
  await page.locator('.pet').click();
  await expect(says).toContainText(/我才沒有偷睡|閉目養神/);
  await expect(page.locator('.pet-panel')).toHaveCount(0);
  await expect(art).not.toHaveClass(/sleep/);
  // Pressed for that: the way to ask it, and a press elsewhere shuts it.
  await expect(says.getByRole('button', { name: '詢問 EYE-WIT' })).toBeVisible();
  await page.mouse.click(2, 2);
  await expect(says).toHaveCount(0);
  // Awake, a tap asks it.
  await page.clock.runFor(11_000);
  await page.locator('.pet').click();
  await expect(page.locator('.pet-panel')).toBeVisible();
  await page.locator('.pet-panel').getByRole('button', { name: '關閉' }).click();
  // A task ticked.
  await page.goto('/#/tasks');
  await page.getByRole('button', { name: '待辦事項' }).or(page.getByRole('tab', { name: '待辦事項' })).first().click();
  await page.locator('.task-check').first().click();
  await expect(says).toContainText(/任務完成了，還不錯呢。|很好，接下來也保持這股幹勁吧。/);
  await page.clock.runFor(11_000);
  await expect(says).toHaveCount(0);
  // 20 minutes in front, now and then something touched.
  const heard = new Set<string>();
  for (let i = 0; i < 240 && !heard.has('我的空間，你很勤呢，記得喝水喔？'); i++) {
    await page.keyboard.press('Shift');
    await page.clock.runFor(5000);
    for (const t of await says.locator('.pet-say-text').allTextContents()) heard.add(t);
  }
  expect([...heard]).toEqual(['我的空間，你很勤呢，記得喝水喔？']);
  // 自己說話 off.
  await page.goto('/#/settings/pet');
  await page.getByLabel('自己說話').uncheck();
  await page.clock.runFor(120_000);
  await expect(art).toHaveClass(/sleep/);
  await expect(says).toHaveCount(0);
});

test('從 PDF 匯入條目: each heading an entry, its fields in the template, into the collection', async ({ page, browser }, info) => {
  // A made-up PDF, printed by the browser: three entries, one over a page break.
  const maker = await (await browser.newContext()).newPage();
  const card = (t: string, name: string, age: number) =>
    `<h2>${t}</h2><p>${name}<br>(小${name})</p><p>歲數:${age} &nbsp; 性別:男<br>特點:高 身高:16${age % 10}cm</p><p>外表: 藍色頭髮，水藍色的眼睛。</p><p>能力: [飛行] Fly<br>可以在天上飛。</p><p>簡介:<br>${'喜歡到處冒險的人，'.repeat(12)}完。</p>`;
  await maker.setContent(`<style>body{font:14px sans-serif}h1,h2{text-align:center}h2{font-size:17px;margin-top:150px}</style><h1>人物表</h1>${card('一號', '阿明', 14)}${card('二號', '阿華', 19)}${card('三號', '阿美', 21)}`);
  const pdf = await maker.pdf({ format: 'A4' });
  await maker.context().close();

  await page.goto('/#/');
  await expect(page.locator('.home')).toBeVisible();
  // A collection with a template of its own for what is made in it.
  const setId = await page.evaluate(async () => {
    const open = indexedDB.open('eyes');
    const db: IDBDatabase = await new Promise((r) => (open.onsuccess = () => r(open.result)));
    const tx = db.transaction(['spaces', 'objects'], 'readwrite');
    const get = <T,>(q: IDBRequest<T>) => new Promise<T>((r) => (q.onsuccess = () => r(q.result)));
    const space = (await get(tx.objectStore('spaces').getAll()))[0] as any;
    const t = Date.now();
    const base = { spaceId: space.id, description: '', icon: '', cover: '', blocks: [], relations: {}, extraRelationKeys: [], featuredKeys: [], isFavorite: false, isArchived: false, isTemplate: false, links: [], createdAt: t, updatedAt: t, lastOpenedAt: t };
    const b = (id: string, type: string, text: string) => ({ id, type, text });
    tx.objectStore('objects').put({ ...base, id: 'tpl', typeId: `${space.id}:type:page`, name: '角色範本', isTemplate: true, blocks: [b('a', 'h1', '基本資訊'), b('b', 'text', '對象全名：'), b('c', 'quote', ''), b('d', 'text', '性別：'), b('e', 'text', '年齡：'), b('f', 'text', '外表：'), b('g', 'h2', '異能力：'), b('h', 'text', '【異能力描述】'), b('i', 'h1', '簡介'), b('j', 'text', '')] });
    tx.objectStore('objects').put({ ...base, id: 'col', typeId: `${space.id}:type:collection`, name: '角色集', items: [], views: [{ id: 'v', name: '清單', type: 'list', filters: [], sorts: [], columns: [], newTemplateId: 'tpl' }], activeViewId: 'v' });
    await new Promise((r) => (tx.oncomplete = r));
    db.close();
    return 'col';
  });
  await page.goto(`/#/obj/${setId}`);
  await page.reload();
  await page.locator('.set-toolbar').getByRole('button', { name: '選擇範本' }).click();
  const picking = page.waitForEvent('filechooser');
  await page.getByRole('menuitem', { name: '從 PDF 匯入條目…' }).click();
  await (await picking).setFiles({ name: '人物表.pdf', mimeType: 'application/pdf', buffer: pdf });

  const dlg = page.getByRole('dialog', { name: '從 PDF 匯入條目' });
  await expect(dlg.getByRole('button', { name: '匯入 3 個條目' })).toBeVisible({ timeout: 15_000 });
  await expect(dlg.getByLabel('「能力」放到')).toContainText('異能力');
  await expect(dlg.getByLabel('「歲數」放到')).toContainText('年齡');
  await expect(dlg.getByLabel('「身高」放到')).toContainText('放在頁面最後');
  await dlg.getByLabel('「特點」放到').click();
  await page.getByRole('option', { name: '不匯入' }).click();
  await expect(dlg.locator('.pdf-preview')).toContainText('異能力：[飛行] Fly');
  await dlg.getByText('選擇要匯入的條目').click();
  await dlg.getByLabel('三號').uncheck();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/pdf-${info.project.name}.png` });
  await dlg.getByRole('button', { name: '匯入 2 個條目' }).click();
  await expect(dlg).toContainText('已把 2 個條目加進「角色集」');
  await expect(dlg.getByRole('button', { name: /垃圾桶/ })).toHaveCount(0);
  await dlg.getByRole('button', { name: '完成' }).click();
  await page.locator('.view-body').getByText('二號').click();
  await expect(page.locator('.title-input')).toHaveText('二號');
  const rows = page.locator('.block-row');
  await expect(rows.nth(2)).toContainText('阿華');
  await expect(rows.nth(4)).toHaveText(/年齡：19/);
  await expect(rows.nth(7)).toHaveText(/可以在天上飛。/);
  await expect(rows.nth(9)).toHaveText(new RegExp('喜歡到處冒險的人，'.repeat(12) + '完。'));
  await expect(page.locator('.editor, .main').first()).not.toContainText('特點');
  // The words are the ones typed, not look-alikes: a search finds them.
  await expect(rows.nth(5)).toHaveText(/外表：藍色頭髮，水藍色的眼睛。/);
});

test('The loading screen and the 桌寵 are in the theme\'s colours, from the first paint', async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem('eyes.theme', 'glitch');
    localStorage.setItem('eyes.pet', 'on');
  });
  // Before the app runs: index.html alone.
  await page.route('**/assets/index-*.js', (r) => r.abort());
  await page.goto('/#/');
  const colour = (s: string) => page.locator(s).first().evaluate((el) => getComputedStyle(el).backgroundColor);
  expect(await colour('.splash')).toBe('rgb(14, 19, 38)');
  expect(await colour('.splash-eye')).toBe('rgb(74, 210, 255)');
  await page.unroute('**/assets/index-*.js');
  await page.reload();
  await expect(page.locator('.splash')).toHaveCount(0, { timeout: 15_000 });
  // The eye: how blue the middle of its first frame is, and how wide the picture.
  const eye = () =>
    page.locator('.pet .pet-art').evaluate(async (el) => {
      const url = getComputedStyle(el).backgroundImage.slice(5, -2);
      const img = new Image();
      img.src = url;
      await img.decode();
      const c = document.createElement('canvas');
      c.width = img.width;
      c.height = img.height;
      const g = c.getContext('2d')!;
      g.drawImage(img, 0, 0);
      const px = g.getImageData(0, 0, img.width / 8, img.height / 11).data;
      let [r, b] = [0, 0];
      for (let i = 0; i < px.length; i += 4) if (Math.abs(px[i] - px[i + 2]) > 60) (r += px[i]), (b += px[i + 2]);
      return { width: img.width, blue: b > r * 2 };
    });
  await expect.poll(eye).toEqual({ width: 832, blue: true });
  await page.goto('/#/settings');
  await page.locator('.theme-choice', { hasText: 'EYES終端' }).click();
  await expect.poll(eye).toEqual({ width: 832, blue: false });
  // 表情符號 › 標準: as it was drawn.
  await page.getByRole('button', { name: '標準', exact: true }).click();
  await expect.poll(async () => (await eye()).width).toBe(832);
});

test('桌寵 on the desktop: asked in its own window, what it finds opens in the app', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop', 'There is no desktop on a phone.');
  await page.goto('/#/');
  await expect(page.locator('.home')).toBeVisible();
  const pet = await context.newPage();
  await pet.setViewportSize({ width: 396, height: 620 });
  // The native side (src-tauri/src/desk_pet.rs), as far as this page asks it.
  await pet.addInitScript(() => {
    const w = window as any;
    w.calls = [];
    w.heard = {};
    let n = 0;
    w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
    w.__TAURI_INTERNALS__ = {
      transformCallback: (f: unknown) => ((w[`cb${++n}`] = f), n),
      invoke: async (cmd: string, args: any) => {
        if (cmd === 'plugin:event|listen') return (w.heard[args.event] = args.handler);
        if (cmd === 'desk_pet_mouse') return [-500, 40, 100, 100];
        if (cmd === 'desk_pet_rest') return [w.idle ?? 0, !!w.locked, !!w.full];
        if (cmd === 'desk_pet_front') return w.front ?? ['', ''];
        if (cmd === 'desk_pet_inside') return !!w.inside;
        if (cmd === 'desk_pet_back') return true;
        w.calls.push([cmd, args]);
        if (cmd === 'desk_pet_room') return { above: true, left: false, height: 620 };
        return false;
      },
    };
    w.say = (event: string, payload: unknown) => w[`cb${w.heard[event]}`]({ event, id: 0, payload });
  });
  await pet.goto('/pet.html');
  await expect(pet.locator('.pet')).toBeVisible();
  expect(await pet.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  const calls = (name: string) => pet.evaluate((n) => (window as any).calls.filter((c: any) => c[0] === n).map((c: any) => c[1]), name);

  // Dragged: the window is moved, and it does not open.
  const b = (await pet.locator('.pet').boundingBox())!;
  await pet.mouse.move(b.x + 30, b.y + 20);
  await pet.mouse.down();
  await pet.mouse.move(b.x + 10, b.y - 40, { steps: 4 });
  await pet.mouse.up();
  await expect.poll(async () => (await calls('desk_pet_drag')).at(-1)).toEqual({ drop: true });
  // Left alone, it has its window looked at: one of a wrong size would cut the pet off.
  await expect.poll(async () => (await calls('desk_pet_fit'))[0]).toEqual({ width: 396, height: 620, tries: 0 });
  await expect(pet.locator('.pet-panel')).toHaveCount(0);

  await pet.locator('.pet').click({ button: 'right' });
  await expect.poll(async () => (await calls('desk_pet_menu'))[0]?.words.quit).toBe('結束 EYES');

  // Not in EYES: it says something first, with the way to ask.
  await pet.locator('.pet').click();
  const says = pet.locator('.pet-say');
  await expect(says).toContainText('我的空間');
  await expect.poll(async () => (await calls('desk_pet_open')).at(-1)).toEqual({ room: { above: true, left: false, height: 270 }, focus: true });
  await pet.screenshot({ path: info.outputPath('desk-say.png'), omitBackground: true });
  await expect(pet.locator('.pet-panel')).toHaveCount(0);
  await says.getByRole('button', { name: '詢問 EYE-WIT' }).click();
  await expect(says).toHaveCount(0);
  await expect(pet.locator('.pet-panel')).toBeVisible();
  await expect.poll(async () => (await calls('desk_pet_open')).at(-1)).toEqual({ room: { above: true, left: false, height: 620 }, focus: true });
  await pet.getByLabel('問題').fill('歡迎來到 EYES');
  await pet.keyboard.press('Enter');
  await pet.locator('.pet-page').first().click();
  await expect.poll(async () => (await calls('desk_pet_go'))[0]?.to?.id).toBeTruthy();
  await expect(pet.locator('.pet-panel')).toHaveCount(0);
  await expect.poll(async () => (await calls('desk_pet_open')).at(-1)).toEqual({ room: null, focus: false });

  // In EYES: asked at once.
  await pet.evaluate(() => ((window as any).inside = true));
  await pet.locator('.pet').click();
  await expect(pet.locator('.pet-panel')).toBeVisible();
  await pet.locator('.pet').click();
  await expect(pet.locator('.pet-panel')).toHaveCount(0);
  // The screen locked, and unlocked: it is glad to have you back.
  await pet.evaluate(() => ((window as any).locked = true));
  await pet.waitForTimeout(1500);
  await expect(says).toHaveCount(0);
  await pet.evaluate(() => ((window as any).locked = false));
  await expect(says).toContainText(/回來了嗎？|有什麼新的靈感呢？|走吧，世界線還沒結束呢。/);
  await expect.poll(async () => (await calls('desk_pet_open')).at(-1).focus).toBe(false);
  await expect(says.getByRole('button', { name: '詢問 EYE-WIT' })).toHaveCount(0);
  // Pressed while it says that by itself: asked, as when it is quiet.
  await pet.locator('.pet').click();
  await expect(says).toHaveCount(0);
  await expect(pet.locator('.pet-panel')).toBeVisible();
  await pet.locator('.pet').click();
  await expect(pet.locator('.pet-panel')).toHaveCount(0);
  // Nothing touched for five minutes: it drifts, until something is.
  expect(await calls('desk_pet_float')).toEqual([]);
  await pet.evaluate(() => ((window as any).idle = 301));
  await expect.poll(async () => (await calls('desk_pet_float')).length, { timeout: 15_000 }).toBeGreaterThan(5);
  for (const c of await calls('desk_pet_float')) expect(Math.abs(c.dx) + Math.abs(c.dy)).toBeLessThan(6);
  await pet.evaluate(() => ((window as any).idle = 0));
  await pet.waitForTimeout(1500);
  const n = (await calls('desk_pet_float')).length;
  await pet.waitForTimeout(600);
  expect((await calls('desk_pet_float')).length).toBe(n);
  // A video or game over the whole screen: it hides, and is back after.
  await pet.evaluate(() => Object.assign(window as any, { full: true, idle: 400 }));
  await expect(pet.locator('.pet')).toBeHidden();
  await expect.poll(async () => (await calls('desk_pet_shy')).at(-1)).toEqual({ on: true });
  await pet.waitForTimeout(1500);
  expect((await calls('desk_pet_float')).length).toBe(n);
  // 閒置時浮游 off: it stays where it is.
  await pet.evaluate(() => (window as any).say('desk-looks', { theme: 'glitch', emojiStyle: 'pixel', font: 'wenkai', motion: true, petDrift: false, spaceId: localStorage.getItem('eyes.space'), lang: 'zh' }));
  await pet.evaluate(() => ((window as any).full = false));
  await expect(pet.locator('.pet')).toBeVisible();
  await expect.poll(async () => (await calls('desk_pet_shy')).at(-1)).toEqual({ on: false });
  await pet.waitForTimeout(2000);
  expect((await calls('desk_pet_float')).length).toBe(n);

  // The app changes theme: so does the pet.
  await pet.evaluate(() => (window as any).say('desk-looks', { theme: 'glitch', emojiStyle: 'pixel', font: 'wenkai', motion: true, spaceId: localStorage.getItem('eyes.space'), lang: 'zh' }));
  await expect(pet.locator('html')).toHaveAttribute('data-theme', 'glitch');
});

test('桌寵 on the desktop speaks of the app in front, and to itself', async ({ page, context }, info) => {
  test.skip(info.project.name !== 'desktop', 'There is no desktop on a phone.');
  test.setTimeout(90_000); // (each thing it says stays for some seconds)
  await page.goto('/#/');
  await expect(page.locator('.home')).toBeVisible();
  await page.evaluate(() => {
    localStorage.setItem('eyes.petAware', 'on');
    localStorage.setItem('eyes.petApps', JSON.stringify([{ name: '我的日記本', place: 'notes' }]));
  });
  const pet = await context.newPage();
  await pet.setViewportSize({ width: 396, height: 620 });
  await pet.addInitScript(() => {
    const w = window as any;
    Object.assign(w, { heard: {}, opened: [], shy: false, front: ['C:\\Windows\\explorer.exe', ''], idle: 0 });
    let n = 0;
    w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
    w.__TAURI_INTERNALS__ = {
      transformCallback: (f: unknown) => ((w[`cb${++n}`] = f), n),
      invoke: async (cmd: string, args: any) => {
        if (cmd === 'plugin:event|listen') return (w.heard[args.event] = args.handler);
        if (cmd === 'desk_pet_mouse') return [-500, 40, 100, 100];
        if (cmd === 'desk_pet_rest') return [w.idle, false, !!w.full];
        if (cmd === 'desk_pet_front') return w.front;
        if (cmd === 'desk_pet_back') return true;
        if (cmd === 'desk_pet_room') return { above: true, left: false, height: 620 };
        if (cmd === 'desk_pet_shy') w.shy = args.on;
        if (cmd === 'desk_pet_open') w.opened.push(args);
        return false;
      },
    };
    w.say = (event: string, payload: unknown) => w[`cb${w.heard[event]}`]({ event, id: 0, payload });
  });
  await pet.goto('/pet.html');
  await expect(pet.locator('.pet')).toBeVisible();
  const says = pet.locator('.pet-say');
  const front = (path: string, title: string) => pet.evaluate((f) => ((window as any).front = f), [path, title]);
  const hush = () => says.waitFor({ state: 'detached', timeout: 15_000 });
  await front('C:\\Chrome\\chrome.exe', '(1) Instagram - Google Chrome');
  await expect(says).toContainText(/這條世界線的事情真的是看不完啊。|看一下好了，不要太久。|新鮮事真多呢。/, { timeout: 12_000 });
  // It does not take the keyboard.
  expect(await pet.evaluate(() => (window as any).opened.at(-1).focus)).toBe(false);
  await hush();
  // A game over the whole screen: said all the same, clicks go through; then it hides again.
  await pet.evaluate(() => ((window as any).full = true));
  await expect(pet.locator('.pet')).toBeHidden();
  await front('D:\\steamapps\\common\\Progressbar95\\Progressbar95.exe', 'Progressbar95');
  await expect(says).toContainText('虛擬機正在載入...', { timeout: 12_000 });
  await expect(pet.locator('.pet')).toBeVisible();
  expect(await pet.evaluate(() => (window as any).shy)).toBe(true);
  await hush();
  await expect(pet.locator('.pet')).toBeHidden();
  await pet.evaluate(() => ((window as any).full = false));
  await expect(pet.locator('.pet')).toBeVisible();
  // One the person put in its place.
  await front('C:\\App\\diary.exe', '我的日記本 2.0');
  await expect(says).toContainText('看來是有靈感了呢。', { timeout: 12_000 });
  await hush();
  // From the app; and nothing touched for five minutes: adrift.
  await pet.evaluate(() => (window as any).say('desk-say', '任務完成了，還不錯呢。'));
  await expect(says).toContainText('任務完成了，還不錯呢。');
  await expect(says.getByRole('button')).toHaveCount(0);
  // What it says by itself stays when something else is pressed; what a press opened does not.
  await pet.waitForTimeout(400);
  await pet.evaluate(() => window.dispatchEvent(new Event('blur')));
  await pet.waitForTimeout(300);
  await expect(says).toContainText('任務完成了，還不錯呢。');
  // Pressed while it speaks: it answers, in place of that.
  await pet.locator('.pet').click();
  await expect(says).not.toContainText('任務完成了，還不錯呢。');
  await expect(says.getByRole('button', { name: '詢問 EYE-WIT' })).toBeVisible();
  await pet.waitForTimeout(400);
  await pet.evaluate(() => window.dispatchEvent(new Event('blur')));
  await expect(says).toHaveCount(0);
  await pet.evaluate(() => ((window as any).idle = 301));
  await expect(says).toContainText(/忘記鎖屏了啊，我的空間。|WEEEEEEEEE|我巡視一下業務。|Zzz|夢到了/, { timeout: 12_000 });
});

test('back in a tab: its own pages, then up to the collection, never to a page of another tab', async ({ page }) => {
  await page.goto('/#/');
  await page.locator('.home-card, .home-row').filter({ hasText: '我的任務' }).first().click();
  const title = page.locator('.title-input');
  await expect(title).toHaveText('我的任務');
  const set = page.url();
  await page.locator('.set').getByRole('tab', { name: '全部任務' }).click();
  const cells = page.locator('.set .grid tbody .name-cell');
  await expect(cells).toHaveCount(3);
  const names = (await cells.allTextContents()).map((n) => n.trim());
  const newTab = async (i: number) => {
    await longPress(page, `.set .grid tbody tr:nth-child(${i + 1}) .name-cell`);
    await page.getByRole('menuitem', { name: '在新分頁開啟' }).click();
    await expect(title).toHaveText(names[i]);
  };
  const back = () => (isMobile(page) ? page.evaluate(() => void (window as unknown as { __eyesBack: () => void }).__eyesBack()) : page.getByRole('button', { name: '上一頁' }).click());

  await newTab(0);
  // Another tab, showing something else, is the page seen last…
  await page.evaluate(() => (location.hash = '#/graph'));
  await expect(page.locator('.title-input')).toHaveCount(0);
  await page.evaluate((h) => (location.hash = h), new URL(set).hash);
  await expect(title).toHaveText('我的任務');
  await page.locator('.set').getByRole('tab', { name: '全部任務' }).click();
  await newTab(1);
  // …and back goes up to the collection, then on, and out at the home page.
  await back();
  await expect(title).toHaveText('我的任務');
  // Down again and back: as in any tab.
  await page.waitForTimeout(700); // (taps just after a long press are ignored)
  await cells.nth(2).click();
  await expect(title).toHaveText(names[2]);
  await page.getByRole('navigation', { name: '同一集合的物件' }).getByRole('button', { name: '上一個物件' }).click();
  await expect(title).toHaveText(names[1]);
  await back();
  await expect(title).toHaveText(names[2]);
  await back();
  await expect(title).toHaveText('我的任務');
  // Up from where the tab began: not down to the page it came up from.
  if (isMobile(page)) await back();
  else await page.keyboard.press('Alt+ArrowLeft');
  await expect(title.filter({ hasText: '我的任務' })).toHaveCount(0);
  await expect(title.filter({ hasText: names[1] })).toHaveCount(0);
});

test('桌寵: asked how many, it counts, and goes on from there', async ({ page }, info) => {
  await page.addInitScript(() => localStorage.setItem('eyes.pet', 'on'));
  const shot = async (n: string) => process.env.SHOTS && (await page.screenshot({ path: `${process.env.SHOTS}/count-${info.project.name}-${n}.png` }));
  await newPageTitled(page, '月光港');
  await page.keyboard.type('港口的燈塔');
  await page.waitForTimeout(600);
  await newPageTitled(page, '星塵站');
  await page.waitForTimeout(600);
  await page.goto('/#/');
  await expect(page.locator('.splash')).toHaveCount(0, { timeout: 15_000 });
  await page.locator('.pet').click();
  const panel = page.locator('.pet-panel');
  await shot('0');
  const ask = async (q: string) => {
    await panel.getByLabel('問題').fill(q);
    await panel.getByLabel('問題').press('Enter');
  };
  await ask('今天新增了多少個頁面？');
  await expect(panel).toContainText(/今天新增：\d+ 個/);
  await expect(panel).toContainText('星塵站');
  await shot('1');
  await ask('統計全部');
  await expect(panel.locator('.pet-bars').last()).toBeVisible();
  await shot('2');
  // A bar is a question of its own.
  const asked = await panel.locator('.pet-bars').count();
  await panel.locator('.pet-bars').getByRole('button', { name: '頁面' }).click();
  await expect(panel.locator('.pet-a p', { hasText: '頁面：3 個。' })).toBeVisible();
  expect(asked).toBeGreaterThan(0);
  await ask('月光港有多少字？');
  await expect(panel).toContainText('「月光港」有 5 字');
  // Still finds things.
  await ask('月光港在哪裡？');
  await expect(panel.locator('.pet-hit').last()).toContainText('月光港');
});

test('桌寵 over the phone’s apps: turned on after the permission, put away there, and its pages open here', async ({ page }) => {
  // The native side (scripts/android-pet.mjs), as far as the page sees it.
  await page.addInitScript(() => {
    if (window !== top) return;
    localStorage.setItem('eyes.pet', 'on');
    const w = window as any;
    w.phone = { allowed: false, id: '', letters: '', want: '' };
    w.got = [];
    w.EyesPet = {
      sync: () =>
        setTimeout(() => {
          const a = w.__eyesPet?.(JSON.stringify(w.phone));
          if (!a) return;
          w.phone.want = '';
          if (a.sheet) w.phone.id = a.id;
          if (a.letters) w.phone.letters = a.letters.id;
          w.got.push({ ...a, sheet: (a.sheet ?? '').slice(0, 5) });
        }),
      leave: () => {},
    };
  });
  const last = () => page.evaluate(() => (window as any).got.at(-1));
  const say = (o: object) => page.evaluate((x) => (Object.assign((window as any).phone, x), (window as any).EyesPet.sync()), o);
  await newPageTitled(page, '月光港');
  await page.waitForTimeout(600);
  const id = page.url().split('/obj/')[1];
  await page.goto('/#/settings');
  await page.locator('.settings-row', { hasText: '桌寵' }).click();
  const box = page.getByLabel('常駐在手機畫面上');
  await expect(page.locator('.pet')).toBeVisible();
  await box.check();
  // The phone's setting is opened once; the pet waits.
  await expect.poll(async () => (await page.evaluate(() => (window as any).got)).filter((a: any) => a.ask).length).toBe(1);
  await page.waitForTimeout(400);
  await expect(box).toBeChecked();
  // Allowed: it gets its picture and stands there instead of here.
  await say({ allowed: true });
  await expect.poll(async () => (await last()).on).toBe(true);
  expect(await page.evaluate(() => (window as any).got.some((a: any) => a.sheet === 'iVBOR'))).toBe(true);
  await expect(page.locator('.pet')).toHaveCount(0);
  // Another theme, another picture; the same, none.
  const first = (await last()).id;
  await page.getByRole('button', { name: '設定', exact: true }).last().click();
  await expect(page.locator('.settings-row', { hasText: '桌寵' })).toContainText('常駐在手機畫面上');
  await page.evaluate(() => ((window as any).got = []));
  await page.locator('.theme-choice, [data-theme-choice], select').filter({ hasText: '漠視' }).first().evaluate((el) => {
    if (el instanceof HTMLSelectElement) {
      el.value = 'mint';
      el.dispatchEvent(new Event('change', { bubbles: true }));
    } else (Array.from(el.querySelectorAll('button')).find((b) => b.textContent?.includes('漠視')) ?? (el as HTMLElement)).click();
  });
  await expect.poll(() => page.evaluate(() => (window as any).got.some((a: any) => a.sheet === 'iVBOR'))).toBe(true);
  expect((await last()).id).not.toBe(first);
  await say({});
  await expect.poll(async () => (await last()).sheet).toBe('');
  // What it found opens here.
  await say({ want: JSON.stringify({ id, spaceId: '' }) });
  await expect(page).toHaveURL(new RegExp(`#/obj/${id}`));
  // What it can say while the app is closed goes along, in the app's letters (sent once).
  await expect.poll(async () => (await last()).says?.greet?.length).toBe(4);
  const says = (await last()).says;
  expect(says.greet[3]).toBe('晚安，我的空間');
  expect(says.colors.panel).toMatch(/^(#|rgb)/);
  expect(await page.evaluate(() => (window as any).got.filter((a: any) => a.letters).length)).toBeGreaterThan(0);
  await say({});
  await expect.poll(async () => (await last()).letters).toBeUndefined();
  // (For the native side's own check, by hand.)
  if (process.env.EYES_PET_OUT) {
    const sent = await page.evaluate(() => (window as any).got.filter((a: any) => a.letters).at(-1));
    (await import('node:fs')).writeFileSync(process.env.EYES_PET_OUT, JSON.stringify(sent));
  }
  // Put away on the phone, it is only until EYES is opened again: it stays on here.
  await page.goto('/#/settings/pet');
  await expect(box).toBeChecked();
  const drift = page.getByLabel('閒置時浮游');
  await expect(drift).toBeChecked();
  await drift.uncheck();
  await expect.poll(async () => (await last()).drift).toBe(false);
  // 依正在用的 App 說話: the phone's own setting for it is opened once; without it, off again.
  const aware = page.getByLabel('依正在用的 App 說話');
  await expect(aware).not.toBeChecked();
  expect((await last()).talk).toBe(true);
  await page.evaluate(() => ((window as any).got = []));
  await aware.check();
  await expect.poll(async () => (await page.evaluate(() => (window as any).got)).filter((a: any) => a.askUsage).length).toBe(1);
  expect((await last()).aware).toBe(false);
  await say({ usage: true });
  await expect.poll(async () => (await last()).aware).toBe(true);
  if (process.env.SHOTS) await page.locator('.settings').screenshot({ path: `${process.env.SHOTS}/aware.png` });
  await page.locator('.settings-row', { hasText: 'App 分類' }).click();
  await expect(page.locator('.known-apps')).toContainText('Instagram');
  await page.getByLabel('App 名稱').fill('我的日記本');
  await page.getByRole('button', { name: '加入', exact: true }).click();
  await expect.poll(async () => (await last()).mine).toEqual([{ name: '我的日記本', place: 'notes' }]);
  expect((await last()).says.cues.cues.length).toBeGreaterThan(10);
  // Its access taken away: off, and nothing to sort.
  await say({ usage: false });
  await expect(aware).not.toBeChecked();
  await box.uncheck();
  await expect(drift).toHaveCount(0);
  await expect(page.locator('.pet')).toBeVisible();
  await expect.poll(async () => (await last()).on).toBe(false);
});

test('桌寵’s panel over other apps: asked there, it hands the page to the app', async ({ page }, info) => {
  await newPageTitled(page, '月光港');
  await page.keyboard.type('港口的燈塔');
  await page.waitForTimeout(600);
  const id = page.url().split('/obj/')[1];
  await page.addInitScript(() => {
    const w = window as any;
    w.said = [];
    w.EyesPetHost = { ready: () => w.said.push('ready'), close: () => w.said.push('close'), go: (to: string) => w.said.push(to) };
  });
  await page.goto('/pet.html');
  const said = () => page.evaluate(() => (window as any).said as string[]);
  await expect.poll(said).toEqual(['ready']);
  const open = () => page.evaluate(() => (window as any).__petSay('open'));
  const panel = page.locator('.pet-panel');
  await expect(panel).toHaveCount(0);
  await open();
  await panel.getByLabel('問題').fill('燈塔在哪裡？');
  await panel.getByLabel('問題').press('Enter');
  await expect(panel.locator('.pet-hit').first()).toContainText('月光港');
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/panel-${info.project.name}.png` });
  await panel.locator('.pet-place').first().click();
  await expect(panel).toHaveCount(0);
  const to = JSON.parse((await said()).at(-1)!);
  expect(to.id).toBe(id);
  expect(to.blockId).toBeTruthy();
  // A tap beside it shuts it.
  await open();
  await expect(panel).toBeVisible();
  await page.locator('.phone-pet').click({ position: { x: 20, y: 20 } });
  await expect(panel).toHaveCount(0);
  expect((await said()).at(-1)).toBe('close');
});
