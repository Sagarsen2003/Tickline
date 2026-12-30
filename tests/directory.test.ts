import { it, expect } from "vitest";
import { consolidate } from "../server/open-directory";
import { dailyQuote } from "../server/taiwan";
import { logoHost, logoPath, validateLogo } from "../server/logos";
import { markPath, matchedMark, sources, serveMark } from "../server/marks";
import { Engine } from "../server/engine";
const security = {
  venue: "NSE",
  ticker: "TCS",
  symbol: "TCS.NS",
  isin: "INE467B01029",
  name: "Tata Consultancy Services Limited",
  country: "India",
  industry: "",
  sector: "",
  site: "",
  source: "test",
  currency: "INR",
  lei: "",
  figi: "",
  cik: "",
};
it("preserves both exchanges for one ISIN and separates conflicting issuers", () => {
  const grouped = consolidate([
    security,
    { ...security, venue: "BSE", symbol: "TCS.BO" },
  ]);
  expect(grouped).toHaveLength(1);
  expect(grouped[0].listings.map((l) => l.exchange)).toEqual(["NSE", "BSE"]);
  const base = { ...security, isin: "", lei: "shared", cik: "1" };
  expect(consolidate([base, { ...base, cik: "2", venue: "TSX" }])).toHaveLength(
    2,
  );
});
it("validates the issuer domain and rejects placeholders, scripts, invalid images and expired caches", async () => {
  expect(logoHost("https://www.tcs.com/in")).toBe("tcs.com");
  for (const site of [
    "http://127.0.0.1",
    "file:///etc/passwd",
    "https://a@b.com",
    "https://example.com",
  ])
    expect(logoHost(site)).toBeNull();
  expect(logoPath("company", "id", new Date(0))).toBeNull();
  for (const content of [
    "<script/>",
    "<text>A</text>",
    "<image href='https://example.com/a'/>",
    "<rect/>",
  ])
    await expect(
      validateLogo(
        Buffer.from(
          '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40">' +
            content +
            "</svg>",
        ),
      ),
    ).rejects.toThrow();
});
it("validates signed TPEx changes and dates and rejects missing or impossible closes", () => {
  const r = {
    Date: "1151229",
    Close: "9.89",
    High: "10.0",
    Low: "9.78",
    Change: "+0.11 ",
    TradingShares: "5512825",
  };
  expect(dailyQuote(r, "id", "TPEx")).toMatchObject({
    last: "9.89",
    previous: "9.78",
    updated: Date.UTC(2026, 11, 29),
    history: [],
    mode: "eod",
  });
  expect(dailyQuote({ ...r, Change: "--" }, "id", "TPEx")).toBeNull();
  expect(dailyQuote({ ...r, Close: "12" }, "id", "TPEx")).toBeNull();
});
it("uses known issuer and brand identities and blocks arbitrary image lookups", async () => {
  const e = new Engine("mock");
  await e.init();
  for (const c of e.companies.values()) {
    expect(c.logoUrl).toMatch(/^\/api\/v1\/marks\//);
  }
  expect(e.brands.every((b) => b.logoUrl)).toBe(true);
  expect(e.brands.find((b) => b.id === "jio")?.logoUrl).toBe(markPath("jio"));
  expect(sources("XNSE-RELIANCE")[0].url).toContain("INE002A01018");
  expect(sources("XNAS-AAPL")[0].url).toContain("NASDAQ%3AAAPL");
  expect(
    matchedMark("https://example.com", [
      { ticker: "META", exchange: "NASDAQ" },
    ]),
  ).toBeNull();
  expect((await serveMark("not-a-listed-company")).status).toBe(404);
});
it("counts issuers once by country and once per exchange, keeps unsupported venues visible", async () => {
  const engine = new Engine("mock");
  await engine.init();
  const report = engine.directoryReport();
  expect(report.countries.reduce((a, b) => a + b.companies, 0)).toBe(
    engine.companies.size,
  );
  expect(report.listings).toBeGreaterThan(report.total);
  expect(report.logos.missing + report.logos.verified).toBe(report.total);
  expect(report.missing).toEqual(
    engine
      .markets()
      .filter((m) => !m.companies)
      .map((m) => m.code),
  );
  expect(
    engine.search("NASDAQ:AAPL", "Combined", "USD", 1, 1)[0].company?.listing
      .ticker,
  ).toBe("AAPL");
});
