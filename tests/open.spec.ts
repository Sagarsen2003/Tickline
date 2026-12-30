import { test, expect } from "@playwright/test";

test.skip(
  process.env.TEST_DIRECTORY !== "1",
  "Requires a synced open directory instance",
);

test("directory counts, qualified search, company logos and ownership", async ({
  page,
  request,
}) => {
  const report = await (await request.get("/api/v1/coverage")).json();
  expect(report.total).toBeGreaterThan(0);
  expect(report.logos.verified + report.logos.missing).toBe(report.total);
  expect(
    report.markets.reduce(
      (n: number, m: { listings: number }) => n + m.listings,
      0,
    ),
  ).toBe(report.listings);
  await page.goto("/");
  await expect(page.locator(".directoryCard").first()).toContainText(
    report.total.toLocaleString("en-US"),
  );
  const search = page.getByRole("combobox", {
    name: "Search companies and brands",
  });
  await search.fill("NSE:TCS");
  const hit = page.locator(".hit").first();
  await expect(hit).toContainText("Tata Consultancy");
  const logo = hit.locator("img");
  if (await logo.count())
    await expect
      .poll(() => logo.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
  await hit.click();
  await expect(page.locator(".detail")).toContainText("INE467B01029");
  await page
    .getByLabel("Listing", { exact: true })
    .selectOption({ label: "BSE · TCS" });
  await expect(page.locator(".detail .company").first()).toContainText("BSE");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Market explorer" }).click();
  await page.getByLabel("Listing segment").selectOption("SME");
  await expect(page.locator(".stock").first()).toContainText("SME");
  await page
    .locator("summary")
    .filter({ hasText: "Brands and subsidiaries" })
    .click();
  await page.getByLabel("Filter brands").fill("Jio");
  await expect(page.locator(".brandDirectory")).toContainText("Reliance");
  await page
    .locator("summary")
    .filter({ hasText: "Exchange coverage" })
    .click();
  await expect(page.locator(".exchange")).toHaveCount(report.markets.length);
});

test("open TWSE history follows the pointer using real daily closes", async ({
  page,
}) => {
  test.setTimeout(90000);
  await page.goto("/");
  await page
    .getByRole("combobox", { name: "Search companies and brands" })
    .fill("TWSE:2330");
  await page.locator(".hit").first().click();
  const chart = page.locator(".detailchart .spark");
  await expect(chart).toBeVisible({ timeout: 75000 });
  await chart.hover({ position: { x: 8, y: 16 } });
  const tip = page.getByRole("tooltip");
  await expect(tip).toContainText(/\d{4}-\d{2}-\d{2}/);
  const first = await tip.innerText();
  await chart.hover();
  await expect(tip).not.toHaveText(first);
});
