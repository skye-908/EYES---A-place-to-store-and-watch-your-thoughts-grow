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
  const input = page.locator('.palette input');
  // The shortcut listener attaches just after the first paint: retry until the palette opens.
  await expect(async () => {
    if (isMobile(page)) await page.getByRole('button', { name: '搜尋', exact: true }).click();
    else await page.keyboard.press('Control+k');
    await expect(input).toBeVisible({ timeout: 1000 });
  }).toPass({ timeout: 10_000 });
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
  await row.getByRole('button', { name: '篩選屬性' }).click();
  await page.getByRole('listbox', { name: '篩選屬性' }).getByRole('option', { name: '完成' }).click();
  await row.getByRole('button', { name: '條件' }).click();
  await page.getByRole('listbox', { name: '條件' }).getByRole('option', { name: '已勾選' }).click();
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
  await page.getByRole('button', { name: '屬性', exact: true }).click();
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
  await expect(page.locator('.home-row', { hasText: '我的任務' }).first()).toBeVisible();
  await expect(page.locator('.home-row', { hasText: '未命名' })).toHaveCount(0);
});

/** Hold a finger on an element (mobile) or right-click it (desktop). */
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

test('an inline collection is created and fully usable inside a page', async ({ page }) => {
  await boot(page);
  await newPage(page);
  await page.locator('.title-input').click();
  await page.keyboard.type('讀書會');
  await page.keyboard.press('Enter');
  await page.keyboard.type('/');
  await page.keyboard.type('新內嵌收藏集', { delay: 30 });
  await expect(page.locator('.slash .menu-item.active, .slash .active')).toContainText('新內嵌收藏集');
  await page.keyboard.press('Enter');

  const inline = page.locator('.inline-set');
  await expect(inline).toBeVisible();
  await inline.getByLabel('內嵌集合名稱').fill('書單');
  await inline.getByLabel('內嵌集合名稱').press('Enter');

  // Every control of the full view is there, including adding a view.
  await expect(inline.getByRole('button', { name: '篩選' })).toBeVisible();
  await expect(inline.getByRole('button', { name: '排序' })).toBeVisible();
  await expect(inline.getByRole('button', { name: '新增', exact: true })).toBeVisible();
  await inline.getByRole('button', { name: '新增檢視' }).click();
  await page.locator('.popover .menu-item').filter({ hasText: '表格' }).click();
  await expect(inline.getByRole('tab')).toHaveCount(2);

  // Add an object from inside the page, then come back: it is listed inline.
  await inline.getByRole('button', { name: '加入' }).click();
  await page.locator('.palette-input input').fill('歡迎');
  await page.locator('.palette-item').first().click();
  await expect(inline.locator('.name-cell')).toHaveCount(1);
  await page.waitForTimeout(500);
  await page.reload();
  await expect(page.locator('.inline-set .inline-set-name')).toHaveValue('書單');
  await expect(page.locator('.inline-set .name-cell')).toHaveCount(1);
});

test('open pages in tabs and switch between them (a drawer on phones, a tab bar on computers)', async ({ page }) => {
  await boot(page);
  await page.locator('.home-card, .home-row').filter({ hasText: '歡迎' }).first().click();
  await expect(page.locator('.title-input')).toContainText('歡迎');

  // Open the task set in a new tab with a long-press (right-click on desktop).
  await page.goto('/#/');
  await expect(page.locator('.home')).toBeVisible();
  await longPress(page, '.home-card:has-text("我的任務"), .home-row:has-text("我的任務")');
  await page.getByRole('menuitem', { name: '在新分頁開啟' }).click();
  await expect(page.locator('.title-input')).toHaveText('我的任務');

  if (!isMobile(page)) {
    // Computer: the tabs are along the top of the window.
    const strip = page.getByRole('tablist', { name: '分頁' });
    await expect(strip.getByRole('tab')).toHaveCount(2);
    await expect(strip.locator('.strip-tab.active')).toContainText('我的任務');
    await expect(page.getByRole('button', { name: /^分頁（\d+）$/ })).toBeHidden();
    await strip.getByRole('tab').first().locator('.strip-tab-main').click();
    await expect(page.locator('.home')).toBeVisible();
    await page.reload();
    await expect(strip.getByRole('tab')).toHaveCount(2);
    await strip.getByRole('tab').filter({ hasText: '我的任務' }).locator('.strip-tab-main').click();
    await expect(page.locator('.title-input')).toHaveText('我的任務');
    await strip.getByRole('button', { name: '關閉分頁 我的任務' }).click();
    await expect(strip.getByRole('tab')).toHaveCount(1);
    await expect(page.locator('.home')).toBeVisible();
    return;
  }

  await expect(page.getByRole('button', { name: /^分頁（\d+）$/ })).toHaveText('2');
  await page.getByRole('button', { name: /^分頁（\d+）$/ }).click();
  const panel = page.getByRole('complementary', { name: '分頁' });
  await expect(panel).toBeVisible();
  await expect(panel.locator('.tab-row')).toHaveCount(2);
  await expect(panel.locator('.tab-row.active')).toContainText('我的任務');

  // Switch to the first tab instantly.
  await panel.locator('.tab-row').first().locator('.tab-main').click();
  await expect(panel).toBeHidden();
  await expect(page.locator('.home')).toBeVisible();

  // Tabs survive a restart of the app.
  await page.reload();
  await page.getByRole('button', { name: '分頁（2）' }).click();
  await expect(panel.locator('.tab-row')).toHaveCount(2);
  await panel.locator('.tab-row').filter({ hasText: '我的任務' }).locator('.tab-main').click();
  await expect(page.locator('.title-input')).toHaveText('我的任務');

  // Closing the active tab moves to its neighbour.
  await page.getByRole('button', { name: '分頁（2）' }).click();
  await panel.getByRole('button', { name: '關閉分頁 我的任務' }).click();
  await expect(panel.locator('.tab-row')).toHaveCount(1);
  await expect(page.locator('.home')).toBeVisible();
});

test('the back button closes open panels and menus before leaving the page', async ({ page }) => {
  await boot(page);
  await page.locator('.home-card, .home-row').filter({ hasText: '我的任務' }).first().click();
  await expect(page.locator('.title-input')).toHaveText('我的任務');

  // Tabs drawer (phones; computers have a tab bar instead).
  if (isMobile(page)) {
    await page.getByRole('button', { name: /^分頁（\d+）$/ }).click();
    const panel = page.getByRole('complementary', { name: '分頁' });
    await expect(panel).toBeVisible();
    await page.goBack();
    await expect(panel).toBeHidden();
    await expect(page.locator('.title-input')).toHaveText('我的任務');
  }

  // A menu.
  await page.locator('.set').getByRole('button', { name: '篩選' }).click();
  await expect(page.locator('.popover')).toBeVisible();
  await page.goBack();
  await expect(page.locator('.popover')).toHaveCount(0);
  await expect(page.locator('.title-input')).toHaveText('我的任務');

  // Search, closed with Escape instead: back then really goes back.
  await page.keyboard.press('Control+k');
  await expect(page.locator('.palette')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.palette')).toHaveCount(0);
  await page.waitForTimeout(100);
  await page.goBack();
  await expect(page.locator('.home')).toBeVisible();
});

test('the app starting anew leaves the page that was open in its tab, with 首頁 in one of its own', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  await page.locator('.quick-btn').first().click();
  await expect(page.locator('.title-input')).toBeVisible();
  await page.locator('.title-input').fill('寫到一半');
  await page.waitForTimeout(700);
  const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem('eyes.tabs') || '{}').tabs.map((t: { hash: string }) => t.hash) as string[]);
  const [written] = await saved();
  expect(written).toContain('#/obj/');
  // (The installed app starts at its own address, without a page in it.)
  const start = async () => {
    await page.goto('about:blank');
    await page.goto('/');
    await expect(page.locator('.home')).toBeVisible();
  };
  await start();
  const toWritten = async () => {
    if (page.viewportSize()!.width > 720) {
      const strip = page.getByRole('tablist', { name: '分頁' });
      await expect(strip.getByRole('tab')).toHaveCount(2);
      await strip.getByRole('tab').filter({ hasText: '寫到一半' }).locator('.strip-tab-main').click();
    } else {
      await page.getByRole('button', { name: '分頁（2）' }).click();
      await page.locator('.tab-row').filter({ hasText: '寫到一半' }).locator('.tab-main').click();
    }
    await expect(page.locator('.title-input')).toHaveText('寫到一半');
  };
  await toWritten();
  // Again and again: still the one tab for it, and the one for 首頁.
  await start();
  await toWritten();
  expect((await saved()).sort()).toEqual(['#/', written].sort());
});

test('words typed right before the app is loaded again are in the page after it', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  await page.locator('.quick-btn').first().click();
  await page.locator('.title-input').click();
  await page.keyboard.type('月光港');
  await page.keyboard.press('Enter');
  await page.keyboard.type('港口的燈塔');
  await page.reload();
  await expect(page.locator('.title-input')).toHaveText('月光港');
  await expect(page.locator('.editor')).toContainText('港口的燈塔');
  // The title alone, not left yet.
  await page.locator('.title-input').click();
  await page.keyboard.press('End');
  await page.keyboard.type('口');
  await page.reload();
  await expect(page.locator('.title-input')).toHaveText('月光港口');
  expect(await page.evaluate(() => localStorage.getItem('eyes.unwritten'))).toBeNull();
});

const fourTabs = async (page: Page) => {
  await boot(page);
  await page.evaluate(() => {
    const tabs = ['#/', '#/graph', '#/tasks', '#/bin'].map((hash, i) => ({ id: `t${i}`, hash, scroll: 0 }));
    localStorage.setItem('eyes.tabs', JSON.stringify({ tabs, activeId: 't0' }));
  });
  await page.reload();
  await expect(page.locator('.home')).toBeVisible();
  await expect(page.locator('.splash')).toHaveCount(0);
};
const savedTabs = (page: Page) => page.evaluate(() => JSON.parse(localStorage.getItem('eyes.tabs')!).tabs.map((t: { hash: string }) => t.hash));

test('tabs are put in order by dragging them, and stay so', async ({ page }, info) => {
  await fourTabs(page);
  if (!isMobile(page)) {
    const tab = (name: string) => page.locator('.strip-tab').filter({ hasText: name });
    const from = (await tab('首頁').boundingBox())!;
    const to = (await tab('任務').boundingBox())!;
    await page.mouse.move(from.x + 60, from.y + 15);
    await page.mouse.down();
    await page.mouse.move(to.x + 90, to.y + 40, { steps: 8 });
    await expect(page.locator('.strip-tab.dragging')).toHaveCount(1);
    await page.waitForTimeout(250);
    await page.screenshot({ path: info.outputPath('drag.png') });
    await page.mouse.up();
    await expect(page.locator('.strip-tab')).toHaveText([/關係圖/, /任務/, /首頁/, /垃圾桶/]);
    expect(await savedTabs(page)).toEqual(['#/graph', '#/tasks', '#/', '#/bin']);
    // Dragging another does not open it; Esc lets it go back; a plain click still opens.
    const bin = (await tab('垃圾桶').boundingBox())!;
    await page.mouse.move(bin.x + 60, bin.y + 15);
    await page.mouse.down();
    await page.mouse.move(from.x + 5, from.y + 15, { steps: 8 });
    await page.keyboard.press('Escape');
    await page.mouse.up();
    expect(await savedTabs(page)).toEqual(['#/graph', '#/tasks', '#/', '#/bin']);
    await expect(page.locator('.home')).toBeVisible();
    await page.keyboard.press('Control+Shift+PageUp');
    expect(await savedTabs(page)).toEqual(['#/graph', '#/', '#/tasks', '#/bin']);
    await tab('垃圾桶').locator('.strip-tab-main').click();
    await expect(tab('垃圾桶')).toHaveClass(/active/);
    return;
  }
  await page.getByRole('button', { name: '分頁（4）' }).click();
  const row = (name: string) => page.locator('.tab-row').filter({ hasText: name });
  await expect(row('垃圾桶')).toBeVisible();
  await page.waitForTimeout(400);
  const cdp = await page.context().newCDPSession(page);
  const finger = (type: 'touchStart' | 'touchMove' | 'touchEnd', x = 0, y = 0) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints: type === 'touchEnd' ? [] : [{ x, y }] });
  const a = (await row('垃圾桶').boundingBox())!;
  const b = (await row('關係圖').boundingBox())!;
  const x = a.x + 80;
  // A swipe moves nothing.
  await finger('touchStart', x, a.y + 20);
  await finger('touchMove', x, a.y - 20);
  await finger('touchMove', x, b.y);
  await finger('touchEnd');
  expect(await savedTabs(page)).toEqual(['#/', '#/graph', '#/tasks', '#/bin']);
  // Held, it goes along.
  await finger('touchStart', x, a.y + 20);
  await page.waitForTimeout(400);
  await expect(page.locator('.tab-row.dragging')).toHaveCount(1);
  for (let i = 1; i <= 8; i++) await finger('touchMove', x, a.y + 20 + ((b.y + 10 - a.y - 20) * i) / 8);
  await page.waitForTimeout(250);
  await page.screenshot({ path: info.outputPath('drag.png') });
  await finger('touchEnd');
  await expect(page.locator('.tab-row')).toHaveText([/首頁/, /垃圾桶/, /關係圖/, /任務/]);
  expect(await savedTabs(page)).toEqual(['#/', '#/bin', '#/graph', '#/tasks']);
  await expect(page.locator('.tabs-panel')).toBeVisible();
  await row('任務').locator('.tab-main').click();
  await expect(page.locator('.tabs-panel')).toHaveCount(0);
  await expect(page.locator('.tasks-page')).toBeVisible();
});

test('computer app: full screen and zoom', async ({ page }, info) => {
  test.skip(isMobile(page), 'computers only');
  await page.addInitScript(() => {
    const w = window as any;
    w.zooms = [];
    w.isFull = false;
    w.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: () => {} };
    w.__TAURI_INTERNALS__ = {
      metadata: { currentWindow: { label: 'main' }, currentWebview: { label: 'main', windowLabel: 'main' } },
      transformCallback: () => 1,
      unregisterCallback: () => undefined,
      invoke: async (cmd: string, args: any) => {
        if (cmd === 'plugin:window|is_fullscreen') return w.isFull;
        if (cmd === 'plugin:window|set_fullscreen') return void (w.isFull = args.value);
        if (cmd === 'plugin:webview|set_webview_zoom') return void w.zooms.push(args.value);
        return null;
      },
    };
  });
  await boot(page);
  const zoomed = () => page.evaluate(() => (window as any).zooms.at(-1));
  await page.keyboard.press('F11');
  await expect.poll(() => page.evaluate(() => (window as any).isFull)).toBe(true);
  await expect(page.locator('.toast')).toContainText('F11');
  await page.getByRole('button', { name: '離開全螢幕' }).click();
  await expect.poll(() => page.evaluate(() => (window as any).isFull)).toBe(false);
  await expect(page.getByRole('button', { name: '全螢幕', exact: true })).toBeVisible();

  await page.keyboard.press('Control+=');
  await expect.poll(zoomed).toBe(1.1);
  await page.mouse.move(700, 400);
  await page.keyboard.down('Control');
  await page.mouse.wheel(0, -50);
  await page.keyboard.up('Control');
  await expect.poll(zoomed).toBe(1.15);
  await page.mouse.wheel(0, 300);
  await page.waitForTimeout(100);
  expect(await zoomed()).toBe(1.15);
  // Remembered, and put back at the next start.
  await page.goto('/#/settings');
  await page.reload();
  await expect.poll(zoomed).toBe(1.15);
  const box = page.locator('.window-settings');
  await box.scrollIntoViewIfNeeded();
  await expect(box.locator('.zoom-now')).toHaveText('115%');
  await box.screenshot({ path: info.outputPath('zoom.png') });
  await box.getByRole('button', { name: '縮小' }).click();
  await expect.poll(zoomed).toBe(1.1);
  await page.keyboard.press('Control+0');
  await expect.poll(zoomed).toBe(1);
});
