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
  // (The look of the style stays, only the moves are off.)
  await expect(html).toHaveAttribute("data-motion-style", "terminal");
  await expect(
    page.getByRole("button", { name: "終端機", exact: true }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.goto("/");
  await expect(page.locator(".home")).toBeVisible();
  expect(
    await page.evaluate(
      () =>
        document
          .getAnimations()
          .filter((a) =>
            (a.effect as KeyframeEffect).target?.closest(".home, .page-area"),
          ).length,
    ),
  ).toBe(0);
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

for (const style of ["smooth", "terminal"])
  test(`going in from the title screen, ${style}`, async ({ page }) => {
    await page.addInitScript((s) => {
      localStorage.setItem("eyes.motionStyle", s);
      localStorage.setItem("eyes.startScreen", "on");
    }, style);
    await page.goto("/");
    const html = page.locator("html");
    await expect(page.locator(".splash.title")).toBeVisible();
    await page.locator(".splash.title").click();
    await expect(html).toHaveAttribute("data-launch", "");
    const log = page.locator(".splash-log");
    if (style === "terminal")
      await expect(log).toContainText(/讀取 \d+ 個條目/);
    else await expect(log).toBeHidden();
    await expect(page.locator(".splash")).toHaveCount(0);
    await expect(html).not.toHaveAttribute("data-launch", "");
    await expect(page.locator(".home-greet")).toBeVisible();
  });

/** How far the drawn caret is from the end of the text before the real one; null when it is not drawn. */
const caretOff = (page: Page) =>
  page.evaluate(() => {
    const mark = document.querySelector(".writing-caret");
    const sel = getSelection()!;
    if (!mark || !("caret" in document.documentElement.dataset)) return null;
    const r = document.createRange();
    r.setStart(sel.focusNode!, sel.focusOffset - 1);
    r.setEnd(sel.focusNode!, sel.focusOffset);
    const [a, b] = [
      mark.getBoundingClientRect(),
      [...r.getClientRects()].pop()!,
    ];
    return Math.abs(a.left - b.right) + Math.abs(a.top - b.top);
  });

for (const style of ["smooth", "terminal", "hud"])
  test(`the caret and the page's looks, ${style}: in its place, and nothing of it in the text`, async ({
    page,
  }) => {
    await page.addInitScript(
      (s) => localStorage.setItem("eyes.motionStyle", s),
      style,
    );
    await openCards(page);
    await page.locator(".set .name-cell").first().click();
    await expect(page.locator(".title-input")).not.toHaveText("我的任務");
    await page.locator(".editor-tail").click();
    const caret = page.locator(".writing-caret");
    await expect(caret).toHaveCount(1); // (in an empty line, too)
    const long =
      "霧散的時候，鐘樓會替每一個沒有回來的人敲一下，直到天亮，或者直到有人回來把它停下，這是守塔人說的，沒有人知道是真是假。".repeat(
        3,
      );
    await page.keyboard.type("## 線索");
    await expect.poll(() => caretOff(page)).toBeLessThan(1.5);
    await page.keyboard.press("Enter");
    await page.keyboard.insertText(long);
    await expect.poll(() => caretOff(page)).toBeLessThan(1.5);
    await page.keyboard.press("Enter");
    await page.keyboard.type('" a quote');
    await expect.poll(() => caretOff(page)).toBeLessThan(1.5);
    await expect(page.locator(".editor .b-h2").last()).toHaveText("線索");
    // What was typed glowed, and is gone.
    await expect(page.locator(".writing-trace")).toHaveCount(0);
    // Selected, or somewhere else: the browser's own.
    await page.keyboard.press("Shift+Home");
    await expect(caret).toHaveCount(0);
    await page.keyboard.press("End");
    await expect(caret).toHaveCount(1);
    await page.evaluate(() => (document.activeElement as HTMLElement).blur());
    await expect(caret).toHaveCount(0);
    await expect(page.locator("html")).not.toHaveAttribute("data-caret", "");
    await page.waitForTimeout(600);
    await page.reload();
    await expect(page.locator(".editor .b-h2").last()).toHaveText("線索");
    await expect(page.locator(".editor .b-quote").last()).toHaveText("a quote");
  });

test("the home page is drawn in the chosen style, and fits", async ({
  page,
}) => {
  await page.goto("/");
  const part = page.locator(".home-body .edit-todos-section").first();
  const look = () => part.evaluate((e) => getComputedStyle(e).borderRadius);
  for (const [style, round] of [
    ["smooth", "12px"],
    ["terminal", "0px"],
    ["hud", "0px"],
  ]) {
    await page.evaluate(
      (s) => localStorage.setItem("eyes.motionStyle", s),
      style,
    );
    await page.reload();
    await expect(part).toBeVisible();
    expect(await look()).toBe(round);
    const wider = await page
      .locator(".page-scroll")
      .evaluate((e) => e.scrollWidth - e.clientWidth);
    expect(wider).toBeLessThanOrEqual(0);
    // Its parts still answer: the name of 任務 on the frame opens the tasks.
    await page.locator(".tasks-section .edit-todos-title").click();
    await expect(page).toHaveURL(/tasks/);
    await page.goBack();
    await expect(part).toBeVisible();
  }
});

test("a long collection comes a screenful first, and all of it is there in the end", async ({
  page,
}) => {
  await openCards(page);
  await page.evaluate(async () => {
    const d = await new Promise<IDBDatabase>((r) => {
      const q = indexedDB.open("eyes");
      q.onsuccess = () => r(q.result);
    });
    const id = location.hash.split("/").pop();
    const t = d.transaction("objects", "readwrite");
    const s = t.objectStore("objects");
    const get = await new Promise<any[]>((r) => {
      const q = s.getAll();
      q.onsuccess = () => r(q.result);
    });
    const base = get.find(
      (o) => o.typeId.endsWith(":type:page") && !o.isTemplate && !o.isHome,
    );
    const items = Array.from({ length: 200 }, (_, i) => `many${i}`);
    items.forEach((k, i) =>
      s.put({ ...base, id: k, name: `條目 ${i}`, blocks: [] }),
    );
    s.put({
      ...get.find((o) => o.id === id),
      id: "manyset",
      typeId: base.typeId.replace(":type:page", ":type:collection"),
      name: "很多條目",
      isFavorite: true,
      items,
      views: [
        { id: "v", name: "全部", type: "list", filters: [], sorts: [], columns: [] },
      ],
      activeViewId: "v",
    });
    await new Promise((r) => (t.oncomplete = r));
    d.close();
  });
  await page.goto("/#/obj/seen-nowhere");
  await page.reload();
  await page.evaluate(() => (location.hash = "#/obj/manyset"));
  const rows = page.locator(".view-body .list-row");
  await expect(rows.first()).toBeVisible();
  await expect(rows).toHaveCount(200);
  await rows.last().scrollIntoViewIfNeeded();
  await rows.last().locator(".name-cell").click();
  await expect(page.locator(".title-input")).toHaveText("條目 199");
  // Back to where it was scrolled to, down at its end.
  await page.goBack();
  await expect(rows.last()).toBeInViewport();
});
