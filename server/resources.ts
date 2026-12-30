import { z } from "zod";
import type { Engine } from "./engine";
import { key } from "./providers";
import { regions, sorts } from "../lib/types";

const str = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(/^[^\x00-\x1F<>]+$/);
const filters = z
  .strictObject({
    currency: z.string().regex(/^[A-Z]{3}$/),
    region: z.enum(regions),
    page: z
      .string()
      .regex(/^[1-9]\d*$/)
      .refine((v) => Number.isSafeInteger(+v * 100)),
    limit: z.string().regex(/^(?:[1-9]|[1-9]\d|100)$/),
    sort: z.enum(sorts),
    dir: z.enum(["asc", "desc"]),
    order: z.uuid(),
    sector: str,
    segment: z.enum(["SME"]),
    industry: str,
    country: str,
    exchange: str,
    continent: str,
    native: z.string().regex(/^[A-Z]{3}$/),
    status: z.enum([
      "Open",
      "Closed",
      "Holiday",
      "Pre-Market",
      "After-Hours",
      "Unknown",
    ]),
    availability: z.enum([
      "Simulated",
      "Unavailable",
      "Cached",
      "Delayed",
      "Stale",
      "Real-Time",
      "End of day",
    ]),
    min: z.string().regex(/^\d{1,32}$/),
    max: z.string().regex(/^\d{1,32}$/),
  })
  .partial();
export class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}
export function route(engine: Engine, url: URL) {
  const path = decodeURIComponent(url.pathname.slice(8)).replace(/\/$/, "");
  const raw = Object.fromEntries(url.searchParams);
  if (url.searchParams.size !== Object.keys(raw).length)
    throw new ApiError(400, "Repeated parameter");
  const noQuery = () => z.strictObject({}).parse(raw);
  if (path === "coverage") {
    noQuery();
    return { ...engine.directoryReport(), markets: engine.markets() };
  }
  if (path === "health") {
    noQuery();
    return {
      status: "ok",
      mode: engine.mode,
      companies: engine.companies.size,
      subscriptions: engine.refs.size,
      providers: engine.feeds.map((p) => ({
        name: p.name,
        mode: p.mode,
        features: p.features,
        exchanges: p.exchanges,
        requests: p.usage,
        healthy: !p.error,
      })),
    };
  }
  if (path === "overview") {
    noQuery();
    return engine.info();
  }
  if (path === "exchanges" || path === "exchanges/status") {
    noQuery();
    return engine.markets();
  }
  if (path === "sectors") {
    noQuery();
    return engine.info().sectors.map((name) => ({
      id: name,
      name,
      count: [...engine.companies.values()].filter((c) => c.sector === name)
        .length,
    }));
  }
  if (path === "industry-share") {
    const q = z
      .strictObject({
        company: key,
        period: str,
        sector: str,
        geography: str,
        metric: str,
      })
      .partial()
      .parse(raw);
    return engine
      .info()
      .reports.filter(
        (r) =>
          (!q.company || r.companyId === q.company) &&
          (!q.period || r.periodLabel === q.period) &&
          (!q.sector || r.sector === q.sector) &&
          (!q.geography || r.geography === q.geography) &&
          (!q.metric || r.metricLabel === q.metric),
      );
  }
  if (path === "fx-rates") {
    noQuery();
    return [...engine.fx.rates.values()].map((r) => ({
      ...r,
      stale:
        Date.now() - r.updated >
        (r.provider === "Frankfurter" ? 4 * 86400000 : 3600000),
    }));
  }
  const currency = raw.currency || "INR";
  if (raw.currency && !engine.currencies().includes(currency))
    throw new ApiError(400, "Unsupported currency");
  if (path === "brands") {
    const q = filters
      .pick({ page: true, limit: true })
      .extend({ q: str.optional() })
      .parse(raw);
    const list = engine.brands.filter(
      (b) => !q.q || b.brandName.toLowerCase().includes(q.q.toLowerCase()),
    );
    const page = Number(q.page || 1),
      limit = Number(q.limit || 10);
    return {
      total: list.length,
      rows: list.slice((page - 1) * limit, page * limit).map((b) => {
        const c = engine.companies.get(b.parentCompanyId || "");
        return {
          brand: b,
          company: c ? engine.getRow(c, c.listings[0], currency) : null,
        };
      }),
    };
  }
  if (path === "search") {
    const q = filters
      .pick({ currency: true, region: true, page: true, limit: true })
      .extend({
        q: z
          .string()
          .trim()
          .max(500)
          .regex(/^[^\x00-\x1F<>]*$/),
      })
      .parse(raw);
    return engine.search(
      q.q,
      q.region || regions[0],
      currency,
      Number(q.page || 1),
      Number(q.limit || 10),
    );
  }
  if (path === "quotes") {
    const { symbols } = z
      .strictObject({
        symbols: z
          .string()
          .max(2000)
          .transform((v) => v.split(","))
          .pipe(z.array(str).min(1).max(30)),
        currency: str.optional(),
      })
      .parse(raw);
    return symbols.map((s) => {
      const entry =
        engine.listings.get(s) ||
        [...engine.listings.values()].find(
          ({ l }) => l.exchange + ":" + l.ticker === s,
        ) ||
        [...engine.listings.values()]
          .filter(({ l }) => l.ticker === s || l.symbol === s)
          .sort(
            (a, b) =>
              Number(b.c.listings[0] === b.l) -
                Number(a.c.listings[0] === a.l) ||
              b.c.listings.length - a.c.listings.length,
          )[0];
      if (!entry) throw new ApiError(404, "Unknown security");
      engine.schedule(entry.l.id);
      return engine.getRow(entry.c, entry.l, currency);
    });
  }
  const sector = path.match(/^sectors\/([^/]+)\/peers$/);
  if (path === "companies" || path === "market-cap-share" || sector) {
    const f = filters.parse(raw);
    if (sector) f.sector = sector[1];
    if (f.sector && !engine.sectors.includes(f.sector))
      throw new ApiError(404, "Unknown sector");
    if (f.exchange && !engine.markets().some((e) => e.code === f.exchange))
      throw new ApiError(400, "Unknown exchange");
    return engine.snapshot(f as Record<string, string>);
  }
  const company = path.match(/^companies\/([^/]+)(\/brands)?$/);
  if (company) {
    const { listing } = filters
      .pick({ currency: true })
      .extend({ listing: key.optional() })
      .parse(raw);
    const c = engine.companies.get(key.parse(company[1]));
    if (!c) throw new ApiError(404, "Company not found");
    const brands = engine.brands.filter((b) => b.parentCompanyId === c.id);
    if (company[2]) return brands;
    const l = listing
      ? c.listings.find((l) => l.id === listing)
      : c.listings[0];
    if (!l) throw new ApiError(404, "Listing not found");
    engine.schedule(l.id);
    engine.queueChart(l.id, true);
    const group = engine.snapshot({ sector: c.sector, currency, limit: "100" });
    const r = engine.getRow(c, l, currency);
    const primary = engine.getRow(c, c.listings[0], currency);
    r.weight =
      group.rows.find((x) => x.id === c.id)?.weight ??
      (primary.cap && +group.sum
        ? (Number(primary.cap) / Number(group.sum)) * 100
        : null);
    return {
      company: r,
      brands,
      peers: group.rows.filter((r) => r.id !== c.id),
      total: group.total,
      eligible: group.eligible,
      reports: engine.info().reports.filter((r) => r.companyId === c.id),
      market: engine.markets().find((m) => m.code === l.exchange),
      coverage: c.listings.map((l) => ({
        id:
          l.exchange +
          " · " +
          l.ticker +
          (l.segment ? " · " + l.segment : "") +
          (l.source ? " · " + l.source : ""),
        status: engine.coverage(l.exchange),
      })),
    };
  }
  throw new ApiError(404, "Endpoint not found");
}
