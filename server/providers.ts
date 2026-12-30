import { z } from "zod";
import type { Company, IndexQuote, Mode, Quote, Rate } from "../lib/types";
import seed from "../data/companies.json";
import rates from "../data/rates.json";
import exchanges from "../data/exchanges.json";
import taxonomy from "../data/taxonomy.json";
import { valid } from "./finance";

export const key = z.string().regex(/^[a-zA-Z0-9._:-]{1,80}$/);
const currencies = new Set(Intl.supportedValuesOf("currency"));
const iso = z
  .string()
  .regex(/^[A-Z]{3}$/)
  .refine((c) => currencies.has(c));
const amount = z.string().refine(valid);
const label = z.string().trim().min(1).max(200);
const listing = z
  .object({
    id: key,
    ticker: label,
    isin: z
      .string()
      .regex(/^[A-Z]{2}[A-Z0-9]{9}\d$/)
      .optional(),
    segment: label.optional(),
    symbol: label,
    currency: iso,
    unit: label,
    exchange: label,
    ratio: amount,
    shareClass: label,
  })
  .refine(
    (l) => l.unit === l.currency || (l.currency === "GBP" && l.unit === "GBp"),
  );
const company = z
  .object({
    id: key,
    name: label,
    legalName: label,
    website: z.url({ protocol: /^https?$/ }).optional(),
    lei: z
      .string()
      .regex(/^[A-Z0-9]{20}$/)
      .optional(),
    cik: z
      .string()
      .regex(/^\d{1,10}$/)
      .optional(),
    description: z.string().max(4000),
    country: label,
    region: label,
    industry: label,
    sector: label,
    shares: amount.nullable(),
    sharesAsOf: z.iso.date().nullable(),
    sharesSource: label.nullable(),
    aliases: z.array(label),
    listings: z.array(listing).min(1),
  })
  .transform((c) => {
    const industry =
      Object.values(taxonomy)
        .flat()
        .find((i) => i.toLowerCase() === c.industry.toLowerCase()) ||
      c.industry;
    const sector =
      Object.entries(taxonomy).find(([, v]) => v.includes(industry))?.[0] ||
      c.sector;
    return {
      ...c,
      sector,
      industry,
      shares: c.sharesSource && c.sharesAsOf ? c.shares : null,
    };
  });
export const delta = z.object({
  cursor: z.string().max(500),
  more: z.boolean(),
  companies: z.array(company),
  removed: z.array(z.object({ id: key, successorId: key.optional() })),
  brands: z
    .array(
      z.object({
        id: key,
        brandName: label,
        website: z.url({ protocol: /^https?$/ }).optional(),
        parentCompanyId: key.nullable(),
        relationship: z.enum([
          "Subsidiary",
          "Product Line",
          "Controlled Brand",
          "Indirect Ownership",
          "Joint Venture",
          "Unlisted",
        ]),
        category: label,
        sourceUrl: z.url({ protocol: /^https$/ }),
        verifiedAt: z.iso.date(),
        hierarchy: z.array(label),
      }),
    )
    .default([]),
  removedBrands: z.array(key).default([]),
});
export type Delta = z.infer<typeof delta>;
const tick = z
  .object({
    listingId: key,
    last: amount,
    previous: amount,
    high: amount,
    low: amount,
    volume: z.string().regex(/^\d{1,24}$/),
    issuerCap: amount.optional(),
    updated: z.number().int(),
    history: z.array(z.number().positive()).max(500),
    historyTimes: z.array(z.number().int().positive()).max(500).optional(),
  })
  .refine(
    ({ history, historyTimes, updated }) =>
      !historyTimes ||
      (historyTimes.length === history.length &&
        historyTimes.every(
          (t, i) => t <= updated && (!i || t > historyTimes[i - 1]),
        )),
    "Expected one chronological timestamp per price",
  );
const config = z.object({
  name: label,
  url: z.url({ protocol: /^https$/ }),
  keyEnv: key,
  mode: z.enum(["live", "delayed"]),
  exchanges: z.array(label).min(1),
  rpm: z.number().int().positive(),
  limit: z.number().int().min(1).max(5000),
  approved: z.literal(true),
  features: z.array(z.enum(["quotes", "fx", "directory"])),
  reviewedAt: z.iso.date(),
});
export interface Provider {
  name: string;
  mode: Mode;
  exchanges: string[];
  features: string[];
  limit: number;
  usage: number;
  error: boolean;
  sync(cursor: string): Promise<Delta>;
  quotes(ids: string[]): Promise<Quote[]>;
  fx(): Promise<Rate[]>;
  search(query: string): Promise<Company[]>;
  metadata(id: string): Promise<Company | undefined>;
  shares(id: string): Promise<string | null>;
  history(id: string): Promise<number[]>;
  stream?: (ids: string[], emit: (q: Quote) => void) => () => void;
}
function codeOf(id: string) {
  return [...id].reduce((v, c) => (v * 31 + c.charCodeAt(0)) >>> 0, 1);
}
function series(id: string, price: number, move: number, step: number) {
  let x = codeOf(id);
  function rand() {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  }
  let v = 0;
  const walk = Array.from({ length: 64 }, () => (v += (rand() - 0.5) * 0.56));
  const delta =
    0.09 * Math.sin(step / 4 + (x % 87)) + 0.04 * Math.cos(step / 2 + (x % 71));
  const prev = price / (1 + move / 100);
  const history = walk.map(
    (y, i) =>
      prev *
      (1 + (y + ((move - walk[63]) * i) / 63 + (rand() - 0.5) * 0.21) / 100),
  );
  const last = price * (1 + delta / 100);
  history[63] = last;
  // Simulated five-minute bars followed by the current, still-changing tick.
  const updated = step * 2500;
  const interval = 5 * 60_000;
  const boundary = Math.floor(updated / interval) * interval;
  const historyTimes = history.map((_, i) =>
    i === history.length - 1
      ? updated
      : boundary - (history.length - 1 - i) * interval,
  );
  return { prev, last, history, historyTimes };
}
export function indices(now: number): IndexQuote[] {
  return (
    [
      ["NIFTY 50", "NSE", "in", 24835.85, 0.84],
      ["S&P 500", "NYSE", "us", 5963.6, 1.16],
      ["Nikkei 225", "TSE", "jp", 38726.4, -0.68],
      ["FTSE 100", "LSE", "gb", 8268.7, 0.52],
    ] as const
  ).map(([name, exchange, flag, value, pct]) => {
    const { prev, last, history, historyTimes } = series(
      name,
      value,
      pct,
      Math.floor(now / 2500),
    );
    return {
      name,
      exchange,
      flag,
      price: last,
      pct: (last / prev - 1) * 100,
      history,
      historyTimes,
    };
  });
}
export class Mock implements Provider {
  name = "Tickline Simulator";
  mode = "mock" as const;
  features = ["directory", "quotes", "fx"];
  exchanges = [
    ...new Set(seed.flatMap((c) => c.listings.map((l) => l.exchange))),
  ];
  limit = 100;
  usage = 0;
  error = false;
  directory = new Map(
    seed.flatMap((c) => c.listings.map((l) => [l.id, c] as const)),
  );
  async sync() {
    return {
      companies: seed,
      removed: [],
      cursor: "seed",
      more: false,
      brands: [],
      removedBrands: [],
    };
  }
  async search(q: string) {
    return seed.filter((c) => c.name.toLowerCase().includes(q.toLowerCase()));
  }
  async metadata(id: string) {
    return seed.find((c) => c.id === id);
  }
  async shares(id: string) {
    return (await this.metadata(id))?.shares ?? null;
  }
  async history(id: string) {
    return (await this.quotes([id]))[0]?.history || [];
  }
  async fx() {
    return Object.entries(rates).map(([quote, rate]) => ({
      base: "USD",
      quote,
      rate: String(rate),
      updated: Date.now(),
      provider: this.name,
    }));
  }
  async quotes(ids: string[], now = Date.now()): Promise<Quote[]> {
    const step = Math.floor(now / 2500);
    return ids.flatMap((id) => {
      const c = this.directory.get(id);
      if (!c) return [];
      const { last, prev, history, historyTimes } = series(
        id,
        c.seed.price,
        c.seed.move,
        step,
      );
      return [
        {
          listingId: id,
          last: last.toFixed(6),
          previous: prev.toFixed(6),
          high: (Math.max(...history) * 1.003).toFixed(6),
          low: (Math.min(...history) * 0.997).toFixed(6),
          history,
          historyTimes,
          provider: this.name,
          mode: this.mode,
          updated: step * 2500,
          volume: String(
            1200000 + (codeOf(id) % 62481527) + (step % 34560) * 392,
          ),
        },
      ];
    });
  }
}
export class Gateway implements Provider {
  name: string;
  mode: Mode;
  exchanges: string[];
  features: string[];
  limit: number;
  usage = 0;
  error = false;
  start = 0;
  count = 0;
  retry = 0;
  private pending = new Map<string, Promise<unknown>>();
  private cfg: z.infer<typeof config>;
  constructor(input: unknown) {
    const c = (this.cfg = config.parse(input));
    if (
      !process.env[c.keyEnv] ||
      c.exchanges.some((code) => !exchanges.some((e) => e.code === code))
    )
      throw Error("Invalid provider configuration");
    this.name = c.name;
    this.mode = c.mode;
    this.exchanges = c.exchanges;
    this.limit = c.limit;
    this.features = c.features;
  }
  private async request(path: string): Promise<unknown> {
    if (this.pending.has(path)) return this.pending.get(path);
    const now = Date.now();
    if (now - this.start >= 60000) {
      this.start = now;
      this.count = 0;
    }
    if (now < this.retry || this.count >= this.cfg.rpm) {
      this.error = true;
      throw Error("Provider quota");
    }
    this.usage++;
    this.count++;
    const task = fetch(this.cfg.url.replace(/\/$/, "") + path, {
      redirect: "error",
      headers: { Authorization: "Bearer " + process.env[this.cfg.keyEnv] },
      signal: AbortSignal.timeout(10000),
    })
      .then((r) => {
        if (r.status === 429)
          this.retry =
            Date.now() + 1000 * (Number(r.headers.get("retry-after")) || 60);
        if (!r.ok) throw Error("Provider unavailable");
        this.error = false;
        return r.json();
      })
      .catch(() => {
        this.error = true;
        throw Error("Feed failed");
      })
      .finally(() => this.pending.delete(path));
    this.pending.set(path, task);
    return task;
  }
  async sync(cursor: string) {
    return delta.parse(
      await this.request("/directory?cursor=" + encodeURIComponent(cursor)),
    );
  }
  async quotes(ids: string[]) {
    return z
      .array(tick)
      .parse(await this.request("/quotes?ids=" + ids.join(",")))
      .filter((q) => ids.includes(q.listingId))
      .map((q) => ({ ...q, provider: this.name, mode: this.mode }));
  }
  async fx() {
    return z
      .array(
        z.object({
          base: iso,
          quote: iso,
          rate: amount,
          updated: z.number().int(),
        }),
      )
      .parse(await this.request("/fx"))
      .map((r) => ({ ...r, provider: this.name }));
  }
  async search(query: string) {
    return z
      .array(company)
      .parse(await this.request("/search?q=" + encodeURIComponent(query)));
  }
  async metadata(id: string) {
    return company.parse(
      await this.request("/companies/" + encodeURIComponent(id)),
    );
  }
  async shares(id: string) {
    return (await this.metadata(id)).shares;
  }
  async history(id: string) {
    return (await this.quotes([id]))[0]?.history || [];
  }
}
export function providers(mode: Mode): Provider[] {
  if (mode === "mock") return [new Mock()];
  if (mode === "directory") return [];
  const configured = z
    .array(z.unknown())
    .parse(JSON.parse(process.env.FEEDS || "[]"))
    .map((c) => new Gateway(c))
    .filter((p) => mode === "live" || p.mode === "delayed");
  if (!configured.length)
    throw Error("No approved providers configured for the requested mode");
  return configured.sort(
    (a, b) => Number(a.mode === "delayed") - Number(b.mode === "delayed"),
  );
}
