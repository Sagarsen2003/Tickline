import { it, expect, describe, vi } from "vitest";
import Decimal from "decimal.js";
import { FxCache, accepted, marketCap, aggregate } from "../server/finance";
import { session } from "../server/calendar";
import { Engine } from "../server/engine";
import { Mock, Gateway } from "../server/providers";
import issuers from "../data/companies.json";
import { row } from "../server/finance";

it.each(["live", "delayed"] as const)(
  "ingests an approved %s gateway fixture without leaking simulation metadata",
  async (mode) => {
    const now = Date.now();
    const issuer = { ...issuers[0], sharesSource: "Test filing" };
    const listing = issuer.listings[0];
    const q = {
      listingId: listing.id,
      updated: now,
      last: "10",
      previous: "9",
      low: "8",
      high: "11",
      volume: "120",
      history: [8, 9, 10],
      historyTimes: [now - 600000, now - 300000, now],
    };
    vi.stubEnv("FIXTURE_TOKEN", "test-only");
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string) => {
        const path = new URL(url).pathname;
        if (path === "/directory")
          return Response.json({
            cursor: "page1",
            more: false,
            companies: [issuer],
            removed: [],
          });
        if (path === "/fx")
          return Response.json([
            { base: "USD", quote: "INR", rate: "85", updated: now },
          ]);
        return Response.json([q]);
      }),
    );
    try {
      const p = new Gateway({
        approved: true,
        name: "Test fixture",
        mode,
        features: ["quotes", "fx", "directory"],
        exchanges: ["NASDAQ"],
        url: "https://example.org",
        keyEnv: "FIXTURE_TOKEN",
        rpm: 10,
        limit: 10,
        reviewedAt: "2026-12-30",
      });
      const { companies } = await p.sync("");
      expect(companies[0]).not.toHaveProperty("seed");
      const rates = new FxCache();
      rates.set((await p.fx())[0]);
      const quote = (await p.quotes([listing.id]))[0];
      expect(quote.historyTimes).toEqual(q.historyTimes);
      const result = row(
        companies[0],
        listing,
        quote,
        rates,
        "INR",
        "test",
        now,
      );
      expect(result.freshness).toBe(mode === "live" ? "Real-Time" : "Delayed");
      expect(result.cap).toBe("12835000000000");
      q.historyTimes.reverse();
      await expect(p.quotes([listing.id])).rejects.toThrow(
        "chronological timestamp",
      );
      expect(
        row(companies[0], listing, quote, rates, "INR", "test", now + 3600000)
          .freshness,
      ).toBe("Stale");
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
    }
  },
);
const fx = new FxCache(),
  now = Date.now();
for (const [quote, rate] of [
  ["INR", "80"],
  ["EUR", "0.8"],
])
  fx.set({ base: "USD", quote, rate, updated: now, provider: "test" });
describe("money", () => {
  it("direct, inverse and cross rates", () => {
    const n = new Decimal("10.5");
    expect(fx.convert(n, "USD", "INR")?.value.eq(840)).toBe(true);
    expect(fx.convert(n, "INR", "USD")?.value.eq("0.13125")).toBe(true);
    expect(fx.convert(n, "EUR", "INR")?.value.eq(1050)).toBe(true);
  });
  it("missing, old and invalid rates", () => {
    expect(fx.convert(new Decimal(100), "EUR", "JPY")).toBeNull();
    fx.set({
      base: "USD",
      quote: "INR",
      rate: "0",
      updated: now + 1,
      provider: "test",
    });
    expect(
      fx.convert(new Decimal(1), "USD", "INR", now + 7200000),
    ).toMatchObject({ status: "Stale FX" });
    expect(fx.convert(new Decimal(1), "USD", "INR")?.value.toString()).toBe(
      "80",
    );
  });
  it("handles pence, depositary ratios, splits and changes to share counts", () => {
    expect(marketCap("257.4", "100", "GBp")?.toString()).toBe("257.4");
    expect(marketCap("100", "100", "USD", "2")?.toString()).toBe("5000");
    expect(marketCap("20.02", "300", "USD")).toEqual(
      marketCap("10.01", "600", "USD"),
    );
    expect(marketCap("20.02", "200", "USD")?.toString()).toBe("4004");
  });
  it("protects against missing or invalid values", () => {
    for (const p of ["0", "-5", "NaN", "Infinity", ""])
      expect(marketCap(p, "21", "USD")).toBeNull();
    expect(marketCap("2", null, "USD")).toBeNull();
    expect(aggregate([]).sum).toBe("0");
  });
  it("uses one issuer per mixed-currency group including off-page companies", async () => {
    const e = new Engine("mock");
    await e.init();
    const group = e.snapshot({ limit: "100" }),
      smaller = e.snapshot({ limit: "2", currency: "EUR" });
    expect(group.rows.reduce((sum, r) => sum + r.weight!, 0)).toBeCloseTo(
      100,
      9,
    );
    expect(group.total).toBe(41);
    expect(group.rows.filter((r) => r.id === "reliance")).toHaveLength(1);
    expect(smaller.rows[0].weight).toBeCloseTo(group.rows[0].weight!, 9);
    expect(smaller.rows[0].cap).not.toBe(group.rows[0].cap);
    const incomplete = aggregate([
      { ...group.rows[0], cap: null },
      group.rows[1],
      group.rows[1],
    ]);
    expect(incomplete).toMatchObject({ eligible: 1, total: 2 });
    expect(incomplete.rows[1].weight).toBe(100);
  });
});
it("exchange-local wall time, DST, regular holidays, early closes, special openings and lunch", () => {
  const status = (s: string, d: string) =>
    session(s, new Date("2026-" + d + ":00Z")).status;
  expect(status("NSE", "01-26T06:30")).toBe("Holiday");
  expect(status("BSE", "02-01T06:30")).toBe("Open");
  expect(status("NASDAQ", "02-09T14:00")).toBe("Pre-Market");
  expect(status("NASDAQ", "07-09T14:00")).toBe("Open");
  expect(status("NYSE", "11-27T19:00")).toBe("After-Hours");
  expect(status("TSE", "06-12T03:00")).toBe("Closed");
  expect(status("TSE", "06-12T04:00")).toBe("Open");
  expect(status("NSE", "12-30T10:01")).toBe("Closed");
});
it("reproducible ticks reject duplicates, out-of-order and zero closes", async () => {
  const mock = new Mock();
  const [q] = await mock.quotes(["XNAS-AAPL"], now);
  expect((await mock.quotes([q.listingId], now))[0]).toEqual(q);
  expect(accepted(q, q)).toBe(false);
  expect(accepted({ ...q, updated: q.updated - 1000 }, q)).toBe(false);
  expect(accepted({ ...q, previous: "0" })).toBe(false);
});
it("gates feeds, deduplicates requests and respects retry-after", async () => {
  vi.stubEnv("TEST_KEY", "mock");
  const fetcher = vi.fn(
    async () =>
      new Response("", { status: 429, headers: { "retry-after": "30" } }),
  );
  vi.stubGlobal("fetch", fetcher);
  try {
    const config = {
      url: "https://example.org",
      name: "test",
      mode: "live",
      features: ["quotes"],
      keyEnv: "TEST_KEY",
      exchanges: ["NYSE"],
      limit: 10,
      rpm: 10,
      reviewedAt: "2026-12-01",
    };
    expect(() => new Gateway(config)).toThrow();
    const p = new Gateway({ ...config, approved: true });
    await Promise.allSettled([p.quotes(["a"]), p.quotes(["a"])]);
    await expect(p.quotes(["b"])).rejects.toThrow("quota");
    expect(fetcher).toHaveBeenCalledTimes(1);
  } finally {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  }
});
