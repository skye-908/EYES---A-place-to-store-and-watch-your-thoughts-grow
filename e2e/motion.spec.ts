import { expect, test, type Page } from "@playwright/test";

/** The set made with a new space, shown as cards. */
async function openCards(page: Page) {
  await page.goto("/");
  await expect(page.locator(".home")).toBeVisible();
  await page
    .locator(".home-body .home-row")
    .filter({ hasText: "我的任務" })
    .first()
    .click();
  await expect(page.locator(".title-input")).toHaveText("我的任務");
  await page
    .getByRole("tab", { name: "清單" })
    .or(page.getByRole("tab", { name: "看板" }))
    .first()
    .click();
}
const nav = (page: Page) =>
  page.evaluate(() => document.documentElement.dataset.nav);
const leftNames = (page: Page) =>
  page.evaluate(
    () =>
      document.querySelectorAll('[style*="view-transition-name: opened"]')
        .length,
  );

test("a card grows into its page, and the page goes back into it", async ({
  page,
}) => {
  await openCards(page);
  const row = page
    .locator(".set :is(.kanban-card, .list-row, tbody tr)")
    .first();
  const name = await row.locator(".name-cell").innerText();
  await row.locator(".name-cell").click();
  await expect(page.locator(".title-input")).toHaveText(name);
  expect(await nav(page)).toBe("open");
  await expect.poll(() => leftNames(page)).toBe(0);
  await page.goBack();
  await expect(page.locator(".title-input")).toHaveText("我的任務");
  expect(await nav(page)).toBe("close");
  await expect.poll(() => leftNames(page)).toBe(0);
});

test("the mark lies under the chosen tab", async ({ page }) => {
  await openCards(page);
  for (const tab of await page.locator(".view-tab").all()) {
    await tab.click();
    await expect(tab).toHaveAttribute("aria-selected", "true");
    await expect
      .poll(async () => {
        const [a, b] = [
          await tab.boundingBox(),
          await page.locator(".view-tabs > .tab-ink").boundingBox(),
        ];
        return Math.abs(a!.x - b!.x) + Math.abs(a!.width - b!.width);
      })
      .toBeLessThan(2);
  }
});

test("終端機 animations are chosen in 設定 and kept; off, nothing is animated", async ({
  page,
}) => {
  await page.goto("/#/settings");
  await page.getByRole("button", { name: "終端機", exact: true }).click();
  const html = page.locator("html");
  await expect(html).toHaveAttribute("data-motion-style", "terminal");
  await page.reload();
  await expect(html).toHaveAttribute("data-motion-style", "terminal");
  // A page is scanned in, not grown out of its row.
  await openCards(page);
  await page.locator(".set .name-cell").first().click();
  await expect(page.locator(".title-input")).not.toHaveText("我的任務");
  expect(await nav(page)).toBe("forward");
  await page.goto("/#/settings");
  await page.getByLabel("介面動畫").uncheck();
  await expect(
    page.getByRole("button", { name: "終端機", exact: true }),
  ).toBeHidden();
  await page.goto("/");
  await expect(page.locator(".home")).toBeVisible();
  await expect(page.locator(".arrive")).toHaveCount(0);
});

test("未來科技: in through the eye; the page's name is decoded and ends as it is; menus and dialogs still work", async ({
  page,
}) => {
  await page.addInitScript(() => {
    localStorage.setItem("eyes.motionStyle", "hud");
    localStorage.setItem("eyes.startScreen", "on");
  });
  await page.goto("/");
  const html = page.locator("html");
  await expect(page.locator(".splash.title")).toBeVisible();
  await expect(html).toHaveAttribute("data-motion-style", "hud");
  await page.locator(".splash.title").click();
  await expect(html).toHaveAttribute("data-launch", "");
  await expect(page.locator(".splash")).toHaveCount(0);
  await expect(html).not.toHaveAttribute("data-launch", "");
  await expect(page.locator(".home-greet")).toHaveText(/，\s*我的空間$/);
  // Noted as it changes: other letters first, then what it says.
  await page.evaluate(() => {
    const w = window as unknown as { read: Set<string> };
    w.read = new Set();
    new MutationObserver(() =>
      w.read.add(document.querySelector(".page-title")?.textContent ?? ""),
    ).observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });
  });
  if ((await page.locator(".sidebar").count()) === 0)
    await page.getByRole("button", { name: "側欄" }).last().click();
  await page.locator(".sidebar").getByRole("button", { name: "設定" }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () => (window as unknown as { read: Set<string> }).read.size,
      ),
    )
    .toBeGreaterThan(2);
  await expect(page.locator(".page-title")).toHaveText("設定");
  await expect(page.locator(".crumb.current")).toHaveText("設定");
  await page.keyboard.press("Control+k");
  await expect(page.locator(".palette")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(page.locator(".palette-layer")).toHaveCount(0);
  // (No other start: that would show the title screen again.)
  await page.evaluate(() => (location.hash = "#/"));
  await page
    .locator(".home-body .home-row")
    .filter({ hasText: "我的任務" })
    .first()
    .click();
  await expect(page.locator(".title-input")).toHaveText("我的任務");
  expect(await nav(page)).toBe("open");
});

test("桌寵 has its settings a level down; back goes up", async ({ page }) => {
  await page.goto("/#/settings");
  await page.locator(".settings-row", { hasText: "桌寵" }).click();
  await expect(page).toHaveURL(/#\/settings\/pet$/);
  await expect(page.getByLabel("顯示桌寵")).toBeVisible();
  // (Not for a browser: nothing to sort there.)
  await page.goto("/#/settings/pet/apps");
  await expect(page).toHaveURL(/#\/settings\/pet$/);
  await page.locator(".settings-up").click();
  await expect(page).toHaveURL(/#\/settings$/);
  // A tab that began there: up to 設定.
  await page.goto("about:blank");
  await page.goto("/#/settings/pet");
  await expect(page.locator(".settings-up")).toBeVisible();
  await page.evaluate(() =>
    (window as unknown as { __eyesBack: () => void }).__eyesBack(),
  );
  await expect(page).toHaveURL(/#\/settings$/);
});

test("a part of the sidebar folds, and the open page is marked in it", async ({
  page,
}) => {
  await openCards(page);
  if ((await page.locator(".sidebar").count()) === 0)
    await page.getByRole("button", { name: "側欄" }).last().click();
  const recent = page.locator(".widget").filter({ hasText: "最近編輯" });
  await expect(
    recent.locator('.widget-link[aria-current="page"]'),
  ).toContainText("我的任務");
  await recent.getByRole("button", { name: "收合" }).click();
  await expect(recent.locator(".widget-link")).toHaveCount(0);
  await recent.getByRole("button", { name: "展開" }).click();
  await expect(recent.locator(".widget-link").first()).toBeVisible();
  // Open again to its whole height.
  await expect
    .poll(() =>
      recent
        .locator(".widget-body")
        .evaluate(
          (e) => e.getAnimations().length + (e.scrollHeight - e.clientHeight),
        ),
    )
    .toBeLessThanOrEqual(0);
});

test("what closes leaves: seen a moment longer, not in the way, then gone", async ({
  page,
}) => {
  await page.goto("/#/tasks");
  await page.getByRole("button", { name: "新增任務" }).first().click();
  await expect(page.locator(".modal")).toBeVisible();
  // Noted at the moment it closes: the one leaving can no longer be pressed.
  await page.evaluate(() => {
    const w = window as unknown as { left: string[] };
    w.left = [];
    new MutationObserver((l) =>
      l.forEach((m) =>
        m.addedNodes.forEach(
          (n) =>
            n instanceof HTMLElement &&
            n.classList.contains("leaving") &&
            w.left.push(`${n.classList[0]} ${n.inert}`),
        ),
      ),
    ).observe(document.body, { childList: true });
  });
  await page.keyboard.press("Escape");
  await expect(page.locator(".modal-layer")).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as unknown as { left: string[] }).left),
  ).toEqual(["modal-layer true"]);
  // Off: gone at once.
  await page.evaluate(() => (document.documentElement.dataset.motion = "off"));
  await page.getByRole("button", { name: "新增任務" }).first().click();
  await page.keyboard.press("Escape");
  await expect(page.locator(".modal-layer")).toHaveCount(0);
  expect(
    await page.evaluate(
      () => (window as unknown as { left: string[] }).left.length,
    ),
  ).toBe(1);
});

test("a theme chosen spreads over the screen, and is on", async ({ page }) => {
  await page.goto("/#/settings");
  await page.locator(".theme-choice", { hasText: "故障訊號" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "glitch");
  await expect.poll(() => nav(page)).toBeUndefined();
  await page.locator(".theme-choice", { hasText: "漠視" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "mint");
});

test("the stars of the properties stand in one column", async ({ page }) => {
  await openCards(page);
  await page.locator(".set .name-cell").first().click();
  await page.getByRole("button", { name: "屬性", exact: true }).first().click();
  await expect
    .poll(() =>
      page.locator(".side-panel").evaluate((e) => e.getAnimations().length),
    )
    .toBe(0);
  const xs = await page
    .locator('.rel-row .icon-btn[aria-label="顯示在標題下方"]')
    .evaluateAll((l) => l.map((e) => Math.round(e.getBoundingClientRect().x)));
  expect(xs.length).toBeGreaterThan(5);
  expect(new Set(xs).size).toBe(1);
});

test("phones: a page picked in the sidebar: the sidebar goes out over it, and the page changes to the end", async ({
  page,
}) => {
  test.skip((page.viewportSize()?.width ?? 0) > 900, "phones only");
  await page.goto("/#/home");
  await page
    .locator(".mobile-nav")
    .getByRole("button", { name: "側欄" })
    .click();
  await expect
    .poll(() =>
      page.locator(".sidebar").evaluate((e) => e.getAnimations().length),
    )
    .toBe(0);
  await page.evaluate(() => {
    const w = window as unknown as { ended: string };
    const start = document.startViewTransition.bind(document);
    document.startViewTransition = ((cb: () => void) => {
      const run = start(cb);
      run.ready.then(
        () => (w.ended = "shown"),
        () => (w.ended = "passed over"),
      );
      return run;
    }) as typeof document.startViewTransition;
  });
  await page.locator(".sidebar").getByRole("button", { name: "設定" }).click();
  await expect(page.locator(".settings")).toBeVisible();
  await expect(page.locator(".sidebar, .scrim")).toHaveCount(0);
  expect(
    await page.evaluate(() => (window as unknown as { ended: string }).ended),
  ).toBe("shown");
});
