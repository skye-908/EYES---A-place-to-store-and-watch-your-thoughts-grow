import { expect, test, type Page } from '@playwright/test';

/** The set made with a new space, shown as cards. */
async function openCards(page: Page) {
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  await page.locator('.home-body .home-row').filter({ hasText: '我的任務' }).first().click();
  await expect(page.locator('.title-input')).toHaveText('我的任務');
  await page.getByRole('tab', { name: '清單' }).or(page.getByRole('tab', { name: '看板' })).first().click();
}
const nav = (page: Page) => page.evaluate(() => document.documentElement.dataset.nav);
const leftNames = (page: Page) => page.evaluate(() => document.querySelectorAll('[style*="view-transition-name: opened"]').length);

test('a card grows into its page, and the page goes back into it', async ({ page }) => {
  await openCards(page);
  const row = page.locator('.set :is(.kanban-card, .list-row, tbody tr)').first();
  const name = await row.locator('.name-cell').innerText();
  await row.locator('.name-cell').click();
  await expect(page.locator('.title-input')).toHaveText(name);
  expect(await nav(page)).toBe('open');
  await expect.poll(() => leftNames(page)).toBe(0);
  await page.goBack();
  await expect(page.locator('.title-input')).toHaveText('我的任務');
  expect(await nav(page)).toBe('close');
  await expect.poll(() => leftNames(page)).toBe(0);
});

test('the mark lies under the chosen tab', async ({ page }) => {
  await openCards(page);
  for (const tab of await page.locator('.view-tab').all()) {
    await tab.click();
    await expect(tab).toHaveAttribute('aria-selected', 'true');
    await expect
      .poll(async () => {
        const [a, b] = [await tab.boundingBox(), await page.locator('.view-tabs > .tab-ink').boundingBox()];
        return Math.abs(a!.x - b!.x) + Math.abs(a!.width - b!.width);
      })
      .toBeLessThan(2);
  }
});

test('終端機 animations are chosen in 設定 and kept; off, nothing is animated', async ({ page }) => {
  await page.goto('/#/settings');
  await page.getByRole('button', { name: '終端機', exact: true }).click();
  const html = page.locator('html');
  await expect(html).toHaveAttribute('data-motion-style', 'terminal');
  await page.reload();
  await expect(html).toHaveAttribute('data-motion-style', 'terminal');
  // A page is scanned in, not grown out of its row.
  await openCards(page);
  await page.locator('.set .name-cell').first().click();
  await expect(page.locator('.title-input')).not.toHaveText('我的任務');
  expect(await nav(page)).toBe('forward');
  await page.goto('/#/settings');
  await page.getByLabel('介面動畫').uncheck();
  await expect(page.getByRole('button', { name: '終端機', exact: true })).toBeHidden();
  await page.goto('/');
  await expect(page.locator('.home')).toBeVisible();
  await expect(page.locator('.arrive')).toHaveCount(0);
});
