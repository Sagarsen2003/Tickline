import { test, expect } from "@playwright/test";
test.beforeEach(async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".stock").first()).toBeVisible();
});
test("cursor tracks index and stock prices, with keyboard inspection in details", async ({
  page,
}) => {
  const index = page.locator(".indexcard .spark").first();
  const tooltip = page.locator(".spark-tip");
  await index.hover({ position: { x: 1, y: 10 } });
  await expect(tooltip).toContainText("NIFTY 50");
  await expect(tooltip).toContainText(/\d\d:\d\d/);
  await expect(tooltip).toContainText("Simulated");
  const first = await tooltip.locator(".spark-value").innerText();
  const width = await index.evaluate((el) => el.clientWidth);
  await index.hover({ position: { x: width - 1, y: 8 } });
  await expect(tooltip.locator(".spark-value")).not.toHaveText(first);
  const row = page.locator(".stock").first();
  await row.locator(".spark").hover();
  await expect(tooltip).toContainText("AAPL");
  await expect(tooltip).toContainText("$");
  await row.locator(".company").click();
  const chart = page.locator(".detailchart .spark");
  await chart.focus();
  await chart.press("Home");
  await expect(chart).toHaveAttribute("aria-valuenow", "1");
  const initial = await tooltip.locator(".spark-meta").innerText();
  await chart.press("ArrowRight");
  await expect(chart).toHaveAttribute("aria-valuenow", "2");
  await expect(tooltip.locator(".spark-meta")).not.toHaveText(initial);
  await chart.hover({ position: { x: 180, y: 70 } });
  await expect(chart.locator(".spark-level")).toBeVisible();
  const price = (await tooltip.locator(".spark-value").innerText()).split(
    /\s/,
  )[0];
  await expect(page.locator("dialog .price")).toContainText(price);
  await page.locator("dialog .modalhead").hover();
  await expect(tooltip).toHaveCount(0);
  await page.keyboard.press("Escape");
  const tile = page.locator(".tile").first();
  await tile.hover({ position: { x: 10, y: 12 } });
  await expect(page.locator(".tiletip")).toContainText("Apple");
  const start = await page.locator(".tiletip").boundingBox();
  await tile.hover({ position: { x: 15, y: 42 } });
  await expect
    .poll(async () => (await page.locator(".tiletip").boundingBox())?.y)
    .toBeGreaterThan(start!.y);
});
test.describe("touch charts", () => {
  test.use({ hasTouch: true, viewport: { width: 375, height: 800 } });
  test("tap inspects a price, stays on screen and dismisses outside", async ({
    page,
  }) => {
    await page.locator(".indexcard .spark").nth(1).tap();
    const tip = page.getByRole("tooltip");
    await expect(tip).toContainText("S&P 500");
    await expect(page.locator("dialog")).toHaveCount(0);
    const box = await tip.boundingBox();
    expect(box!.x + box!.width).toBeLessThanOrEqual(375);
    await page.locator("h1").tap();
    await expect(tip).toHaveCount(0);
    await page.locator(".stock .company").first().tap();
    await page.locator("dialog .spark").tap({ position: { x: 2, y: 60 } });
    await expect(tip).toContainText("AAPL");
    expect((await tip.boundingBox())!.x).toBeGreaterThanOrEqual(0);
    const chart = page.locator("dialog .spark");
    const bounds = (await chart.boundingBox())!;
    const session = await page.context().newCDPSession(page);
    const y = bounds.y + bounds.height / 2;
    await session.send("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: bounds.x + 4, y }],
    });
    await session.send("Input.dispatchTouchEvent", {
      type: "touchMove",
      touchPoints: [{ x: bounds.x + bounds.width - 1, y }],
    });
    await session.send("Input.dispatchTouchEvent", {
      type: "touchEnd",
      touchPoints: [],
    });
    await expect(chart).toHaveAttribute("aria-valuenow", "64");
    await expect(tip).toBeVisible();
    await session.detach();
  });
});
test("keyboard search, private brands, details and recent history", async ({
  page,
}) => {
  const field = page.getByRole("combobox", {
    name: "Search companies and brands",
  });
  await field.fill("LEGO");
  await expect(page.getByText(/Privately held/)).toBeVisible();
  await field.fill("Jio");
  await expect(page.locator(".hit").first()).toContainText(
    "Reliance Industries",
  );
  await field.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toContainText("Jio Platforms");
  await dialog.getByLabel("Listing").selectOption("RELIANCE.BO");
  await expect(page.getByRole("dialog")).toContainText("500325");
  await page.keyboard.press("Escape");
  await field.click();
  await expect(page.locator(".recent").first()).toContainText("Jio");
});
test("open dropdowns follow the selected theme", async ({ page }) => {
  const currency = page.getByLabel("Display currency");
  await currency.selectOption("GBP");
  for (const [theme, paper, ink] of [
    ["dark", "rgb(22, 30, 41)", "rgb(241, 245, 250)"],
    ["light", "rgb(255, 255, 255)", "rgb(21, 29, 43)"],
  ]) {
    await page.getByLabel(`Switch to ${theme} theme`).click();
    await currency.click();
    await expect(currency).toHaveCSS("color-scheme", theme);
    const option = currency.locator("option").filter({ hasText: /^EUR$/ });
    await expect(option).toHaveCSS("background-color", paper);
    await expect(option).toHaveCSS("color", ink);
    if (
      await currency.evaluate(
        (el) => getComputedStyle(el).appearance === "base-select",
      )
    ) {
      await expect(option).toBeVisible();
      await option.click();
      await expect(currency).toHaveValue("EUR");
      await currency.selectOption("GBP");
    } else {
      await page.keyboard.press("Escape");
    }
  }
});
test("currency, sorting, geography, sector and theme persist", async ({
  page,
}) => {
  const rows = page.locator(".stock");
  await page.getByLabel("Display currency").selectOption("USD");
  await expect(rows.first().locator(".cell-cap")).toContainText("$");
  await page.getByLabel("Region", { exact: true }).selectOption("India only");
  await page.getByLabel("Sector", { exact: true }).selectOption("Technology");
  await expect(rows).toHaveCount(3);
  await page.getByRole("button", { name: "Company", exact: true }).click();
  await expect(rows.first()).toContainText("Dixon");
  const order = await rows.locator("strong").allTextContents();
  await page.waitForTimeout(3500);
  expect(await rows.locator("strong").allTextContents()).toEqual(order);
  await page.getByLabel("Switch to dark theme").click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(rows).toHaveCount(3);
  await expect(page.getByLabel("Display currency")).toHaveValue("USD");
  await page.getByLabel("Switch to light theme").click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});
test("treemap, source publication and period comparison", async ({ page }) => {
  await expect(page.locator(".tile")).toHaveCount(10);
  await page.getByLabel("Expand heatmap").click();
  await page.locator("dialog .tile").first().click();
  await expect(page.locator("dialog")).toContainText("Shares outstanding");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Industry share" }).click();
  await expect(page.locator(".sources a")).toHaveAttribute("href", /idc\.com/);
  await page.getByLabel("Reporting period").selectOption("Q2 2025");
  await expect(page.locator(".reports")).toContainText("16.3%");
});
test("explorer and virtualized table", async ({ page }) => {
  await page.getByLabel("Rows per page").selectOption("50");
  await expect(page.locator(".stock")).not.toHaveCount(8);
  await page
    .locator(".scroll")
    .evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(page.locator(".stock").last()).toBeVisible();
  await page.getByRole("button", { name: "Market explorer" }).click();
  await page.getByLabel("Continent").selectOption("Asia");
  await page.getByLabel("Country", { exact: true }).selectOption("Japan");
  await page.getByLabel("Exchange", { exact: true }).selectOption("TSE");
  await expect(page.locator(".stock")).toHaveCount(2);
  await page
    .locator("summary")
    .filter({ hasText: "Brands and subsidiaries" })
    .click();
  await page.getByLabel("Filter brands").fill("Jio");
  await expect(page.locator(".brandDirectory .company").first()).toContainText(
    "Reliance",
  );
  await page
    .locator("summary")
    .filter({ hasText: "Exchange coverage" })
    .click();
  await expect(page.locator(".exchange")).toContainText("Tokyo Stock Exchange");
});
test("compact layout and mobile details", async ({ page }) => {
  for (const width of [1024, 768, 390, 360]) {
    await page.setViewportSize({ width, height: 820 });
    expect(
      await page.evaluate(() => document.documentElement.scrollWidth),
    ).toBeLessThanOrEqual(width);
  }
  await page.locator(".stock").first().click();
  await expect(page.locator("dialog")).toContainText("Day range");
});
test("polling fallback and automatic recovery", async ({ page }) => {
  let reject = true,
    requests = 0;
  page.on("request", (req) => {
    if (req.url().includes("/market-cap-share")) requests++;
  });
  await page.routeWebSocket("**/api/v1/ws", (ws) => {
    if (reject) void ws.close();
    else ws.connectToServer();
  });
  await page.reload();
  await expect(page.locator(".updated")).toContainText("Polling");
  await expect.poll(() => requests).toBeGreaterThan(1);
  reject = false;
  await expect(page.locator(".updated")).toContainText("Connected", {
    timeout: 25000,
  });
  await page.context().setOffline(true);
  await expect(page.locator(".updated")).toContainText("Offline");
  await expect(page.locator(".stock").first()).toBeVisible();
  await page.context().setOffline(false);
  await expect(page.locator(".updated")).toContainText("Connected", {
    timeout: 15000,
  });
});
