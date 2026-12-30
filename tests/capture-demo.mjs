import { chromium } from "playwright";
import { mkdir } from "node:fs/promises";
import { strict as assert } from "node:assert";

const url = process.env.TEST_URL || "https://tickline-sagar.vercel.app";
const dir = "docs/screenshots";
await mkdir(dir, { recursive: true });
const browser = await chromium.launch({
  channel: process.env.CHROME_CHANNEL || undefined,
});
try {
  const page = await browser.newPage({
    viewport: { width: 1440, height: 1060 },
    deviceScaleFactor: 1,
  });
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push([r.url(), r.status()]);
  });
  const shot = async (name) => {
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(400);
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll(".logo img")].every(
          (img) =>
            img.closest("details:not([open])") ||
            !img.checkVisibility() ||
            !img.getClientRects().length ||
            img.getBoundingClientRect().top >= innerHeight ||
            img.complete,
        ),
      null,
      { timeout: 15000 },
    );
    await page.screenshot({
      path: dir + "/" + name + ".png",
      animations: "disabled",
    });
    console.log(name);
  };
  await page.goto(url, { waitUntil: "domcontentloaded" });
  await page.locator(".stock").first().waitFor();
  assert.match(await page.locator(".mode").innerText(), /Simulated/);
  const getHealth = await page.request.get(new URL("/api/v1/health", url).href);
  assert.equal((await getHealth.json()).mode, "mock");
  const first = await page.locator(".stock .cell-price").first().innerText();
  await shot("dashboard");
  assert.ok((await page.locator(".stock .logo img").count()) >= 6);
  const search = page.getByLabel("Search companies and brands");
  await search.fill("Jio");
  await page.locator(".hit").first().waitFor();
  assert.match(await page.locator(".hit").first().innerText(), /Reliance/);
  await search.press("Enter");
  const chart = page.locator(".detailchart .spark");
  await chart.waitFor();
  await chart.hover({ position: { x: 260, y: 84 } });
  await page.locator(".spark-tip").waitFor();
  await shot("chart");
  await page.keyboard.press("Escape");
  await page.getByLabel("Switch to dark theme").click();
  await page.getByLabel("Expand heatmap").click();
  await page.locator("dialog .tile").first().waitFor();
  await page.mouse.move(12, 16);
  await shot("heatmap");
  await page.keyboard.press("Escape");
  await page.getByLabel("Switch to light theme").click();
  await page.waitForFunction(
    (previous) =>
      document.querySelector(".stock .cell-price")?.innerText !== previous,
    first,
    { timeout: 22000 },
  );
  await page.getByRole("button", { name: "Market explorer" }).click();
  await page.getByLabel("Country", { exact: true }).selectOption("India");
  await page.getByLabel("Exchange", { exact: true }).selectOption("NSE");
  await page.locator(".stock").first().filter({ hasText: "NSE" }).waitFor();
  await page
    .locator("summary")
    .filter({ hasText: "Exchange coverage" })
    .click();
  await page.mouse.move(4, 4);
  await shot("explorer");
  await page
    .locator("nav")
    .getByRole("button", { name: "Dashboard", exact: true })
    .click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator(".stock").first().waitFor();
  await page.waitForTimeout(600);
  assert.equal(
    await page.evaluate(() => document.documentElement.scrollWidth),
    390,
  );
  await shot("mobile");
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
