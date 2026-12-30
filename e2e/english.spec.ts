import { expect, test } from '@playwright/test';

// A system in English: the interface follows it.
test.use({ locale: 'en-US' });

test('English: follows the system language; 繁體中文 in Settings switches back', async ({ page }) => {
  await page.goto('/');
  await expect(page.locator('html')).toHaveAttribute('lang', 'en');
  await expect(page.locator('.home')).toBeVisible();
  // A new install's own content is English too.
  await expect(page.getByText('Welcome to EYES').first()).toBeVisible();
  await page.goto('/#/settings');
  await expect(page.locator('.page-title')).toHaveText('Settings');
  await page.getByRole('button', { name: /Import and export/ }).click();
  await expect(page.getByRole('button', { name: 'Export this space', exact: true })).toBeVisible();
  await page.goto('/#/settings');
  const lang = page.getByRole('group', { name: '語言 / Language' });
  await expect(lang.getByRole('button', { name: 'System' })).toHaveAttribute('aria-pressed', 'true');
  await lang.getByRole('button', { name: '繁體中文' }).click();
  await expect(page.locator('.page-title')).toHaveText('設定');
  await expect(page.locator('html')).toHaveAttribute('lang', 'zh-Hant');
  // Kept: still Chinese after a restart.
  await page.reload();
  await expect(page.locator('.page-title')).toHaveText('設定');
  await page.getByRole('group', { name: '語言 / Language' }).getByRole('button', { name: '跟隨系統' }).click();
  await expect(page.locator('.page-title')).toHaveText('Settings');
});

test('English: a page, its block menu and the selection bar', async ({ page }) => {
  const mobile = (page.viewportSize()?.width ?? 1000) < 720;
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  if (mobile) await page.getByRole('button', { name: 'New object' }).click();
  else await page.locator('.sidebar').getByRole('button', { name: 'New object' }).click();
  await expect(page.locator('.title-input')).toHaveAttribute('data-placeholder', /Untitled/);
  await page.locator('.title-input').click();
  await page.keyboard.type('Field notes');
  await page.keyboard.press('Enter');
  await page.keyboard.type('First line');
  await page.waitForTimeout(400);
  if (mobile) await page.locator('.mobile-kbd-bar').getByRole('button', { name: 'Block menu' }).click();
  else {
    const row = page.locator('.editor .block-row').first();
    await row.hover();
    await row.getByRole('button', { name: 'Block menu' }).click();
  }
  await expect(page.getByRole('menuitem', { name: 'Insert a line above' })).toBeVisible();
  await page.getByRole('menuitem', { name: 'Select blocks…' }).click();
  const bar = page.getByRole('toolbar', { name: 'Selected blocks' });
  await expect(bar).toContainText('1 selected');
  await expect(bar.getByRole('button', { name: 'Copy' })).toBeVisible();
});

test('the title screen in English: Welcome back, the space; -Press Start- blinking; a tap goes in', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('eyes.startScreen', 'on'));
  await page.goto('/');
  const title = page.getByRole('button', { name: 'Press Start' });
  await expect(title).toBeVisible();
  await expect(title.locator('.splash-welcome')).toHaveText('Welcome back, My space');
  await expect(title.locator('.splash-start')).toHaveText('-Press Start-');
  // Connecting to "EYES"... only once while loading (no Chinese line in English).
  await expect(page.locator('.splash-text', { hasText: '正在連接至' })).toHaveCount(0);
  const blink = await title.locator('.splash-start').evaluate((el) => getComputedStyle(el).animationName);
  expect(blink).toBe('splash-start-blink');
  await title.click();
  await expect(page.locator('.splash')).toHaveCount(0);
  await expect(page.locator('.home')).toBeVisible();
});
