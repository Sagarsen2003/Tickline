import { randomUUID } from "node:crypto";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { DailyFeed, loadCloses } from "./taiwan";
import { markPath, matchedMark } from "./marks";
import { prioritizeLogo } from "./logos";
import Fuse from "fuse.js";
import { z } from "zod";
import seed from "../data/companies.json";
import initialBrands from "../data/brands.json";
import reports from "../data/reports.json";
import exchanges from "../data/exchanges.json";
import taxonomy from "../data/taxonomy.json";
import { session } from "./calendar";
import { providers, indices, type Provider } from "./providers";
import {
  db,
  initExchanges,
  hydrate,
  applyDelta,
  cacheQuotes,
} from "./database";
import { accepted, aggregate, FxCache, row } from "./finance";
import {
  regions,
  type Brand,
  type Company,
  type Listing,
  type Mode,
  type Quote,
  type Row,
  type Summary,
  type Report,
  type Filters,
} from "../lib/types";
const unique = (values: string[]) => [...new Set(values)].sort();
type Entry = {
  c: Company | null;
  l: Listing | null;
  b: Brand | null;
  terms: string[];
};
export class Engine {
  mode: Mode;
  feeds: Provider[];
  companies = new Map<string, Company>();
  listings = new Map<string, { c: Company; l: Listing }>();
  brands: Brand[] = [];
  reports: Report[] = [];
  fx = new FxCache();
  quotes = new Map<string, Quote>();
  refs = new Map<string, number>();
  private entries: Entry[] = [];
  private searchCache = new Map<string, Entry[]>();
  private lookup(query: string) {
    if (!query) return this.entries;
    const q = query.normalize("NFKC").toLowerCase();
    const cached = this.searchCache.get(q);
    if (cached) return cached;
    const exact: Entry[] = [],
      prefix: Entry[] = [],
      other: Entry[] = [];
    for (const e of this.entries) {
      let rank = 3;
      for (const t of e.terms) {
        if (t === q) {
          rank = 0;
          break;
        }
        if (t.startsWith(q)) rank = 1;
        else if (rank > 1 && t.includes(q)) rank = 2;
      }
      if (rank < 3) [exact, prefix, other][rank].push(e);
    }
    const score = (e: Entry) =>
      e.b
        ? e.b.id.startsWith("wd-")
          ? 1
          : 100
        : (e.c?.listings[0] === e.l ? 10 : 0) +
          (e.l?.exchange === "NSE" ? 5 : 0) +
          (e.c?.listings.length || 0) +
          (e.l?.ticker.toLowerCase() === q ? 10 : 0);
    exact.sort((a, b) => score(b) - score(a));
    let result = exact.concat(prefix, other);
    if (!result.length && q.length <= 64)
      result = new Fuse(
        this.entries.filter((e) =>
          e.terms.some(
            (t) => t.includes(q.slice(0, 2)) || t.includes(q.slice(-2)),
          ),
        ),
        { keys: ["terms"], threshold: 0.28, ignoreLocation: true },
      )
        .search(q)
        .map((h) => h.item);
    if (this.searchCache.size >= 50) this.searchCache.clear();
    this.searchCache.set(q, result);
    return result;
  }
  private counts = new Map<
    string,
    { companies: number; listings: number; sme: number }
  >();
  private countries: { country: string; companies: number }[] = [];
  private synced: string | null = null;
  private issues: string[] = [];
  private verified = new Set<string>();
  setLogo(
    kind: "brand" | "company",
    id: string,
    path: string | null,
    verified: Date | null,
    source: string | null = null,
  ) {
    const item =
      kind === "brand"
        ? this.brands.find((b) => b.id === id)
        : this.companies.get(id);
    if (!item) return;
    item.logoUrl =
      path ||
      ("listings" in item
        ? matchedMark(item.website, item.listings)
        : markPath(id));
    item.logoVerifiedAt = verified?.toISOString() || null;
    item.logoSource = source;
    if (kind === "company") {
      if (path) this.verified.add(id);
      else this.verified.delete(id);
    }
  }
  directoryReport() {
    const total = this.companies.size;
    for (const id of this.verified) {
      const c = this.companies.get(id);
      if (
        !c?.logoVerifiedAt ||
        Date.parse(c.logoVerifiedAt) < Date.now() - 86400000
      )
        this.setLogo("company", id, null, null);
    }
    const verified = this.verified.size;
    return {
      total,
      listings: this.listings.size,
      venues: this.counts.size,
      missing: exchanges
        .filter((e) => !this.counts.has(e.code))
        .map((e) => e.code),
      sme: [...this.counts.values()].reduce((n, e) => n + e.sme, 0),
      logos: {
        verified,
        missing: total - verified,
        percentage: total ? Number(((100 * verified) / total).toFixed(2)) : 0,
      },
      brands: {
        total: this.brands.length,
        verified: this.brands.filter(
          (b) =>
            b.logoUrl &&
            Date.parse(b.logoVerifiedAt || "") >= Date.now() - 86400000,
        ).length,
      },
      countries: this.countries,
      synced: this.synced,
      issues: this.issues,
      queued: this.scheduled.size,
    };
  }
  private async directoryStatus() {
    const record = await db?.syncCursor.findUnique({
      where: { provider: "Open directory" },
    });
    if (!record) return;
    const status = JSON.parse(record.cursor);
    this.issues = [
      ...status.failed.map((s: string) => "Missing " + s),
      ...status.stale.map((s: string) => "Cached " + s),
    ];
    this.synced = record.updatedAt.toISOString();
  }
  private cursors = new Map<Provider, number>();
  private lastRequest = new Map<string, number>();
  private syncing = false;
  private polling = false;
  private revision = 0;
  sectors: string[] = [];
  private industries: string[] = [];
  private native: string[] = [];
  currencies() {
    return unique([
      "INR",
      "USD",
      "GBP",
      "EUR",
      "JPY",
      ...(this.mode === "directory" ? ["TWD"] : []),
      ...[...this.fx.rates.values()].flatMap((r) => [r.base, r.quote]),
    ]);
  }
  private orders = new Map<
    string,
    { signature: string; ids: string[]; top: string[]; expires: number }
  >();
  private snapshots = new Map<
    string,
    { revision: number; result: ReturnType<typeof aggregate> }
  >();
  private dirty = new Set<string>();
  private readonly scheduled = new Set<string>();
  private pendingCharts = new Set<string>();
  private chartRetry = new Map<string, number>();
  private loadingChart = false;
  queueChart(id: string, priority = false) {
    const q = this.quotes.get(id);
    if (
      q?.provider !== "TWSE" ||
      q.history.length > 1 ||
      (this.chartRetry.get(id) || 0) > Date.now()
    )
      return;
    if (priority) this.pendingCharts = new Set([id, ...this.pendingCharts]);
    else this.pendingCharts.add(id);
  }
  async fetchChart() {
    if (this.loadingChart || !this.pendingCharts.size) return;
    const id = this.pendingCharts.values().next().value!;
    this.pendingCharts.delete(id);
    const q = this.quotes.get(id),
      l = this.listings.get(id)?.l;
    if (!q || !l) return;
    this.loadingChart = true;
    this.chartRetry.set(id, Date.now() + 3600000);
    try {
      if (await loadCloses(l, q)) this.dirty.add(id);
    } catch {
      /* Keep the verified last close. */
    } finally {
      this.loadingChart = false;
    }
  }
  schedule(id: string) {
    const entry = this.listings.get(id);
    if (!entry) return;
    if (this.mode !== "mock" && !entry.c.logoVerifiedAt)
      prioritizeLogo(entry.c.id);
    if (this.route(entry.l.exchange)) this.scheduled.add(id);
  }
  constructor(
    mode = z
      .enum(["mock", "delayed", "live", "directory"])
      .parse(process.env.DATA_MODE || "directory"),
  ) {
    this.mode = mode;
    this.feeds =
      mode === "directory"
        ? [
            new DailyFeed("TWSE", this.listings),
            new DailyFeed("TPEx", this.listings),
          ]
        : providers(mode);
  }
  private catalog(companies: Company[], brands: Brand[]) {
    this.sectors = unique([
      ...Object.keys(taxonomy),
      ...companies.map((c) => c.sector),
    ]);
    this.industries = unique([
      ...Object.values(taxonomy).flat(),
      ...companies.map((c) => c.industry),
    ]);
    this.native = unique(
      companies.flatMap((c) => c.listings.map((l) => l.currency)),
    );
    this.companies = new Map(companies.map((c) => [c.id, c]));
    this.listings.clear();
    this.entries = [];
    this.counts.clear();
    this.verified.clear();
    const countries = new Map<string, number>();
    for (const c of companies) {
      if (c.logoUrl && c.logoVerifiedAt) this.verified.add(c.id);
      if (!c.logoUrl)
        c.logoUrl =
          this.mode === "mock"
            ? markPath(c.listings[0].id)
            : matchedMark(c.website, c.listings);
      countries.set(c.country, (countries.get(c.country) || 0) + 1);
      const seen = new Set<string>();
      for (const l of c.listings) {
        const totals = this.counts.get(l.exchange) || {
          companies: 0,
          listings: 0,
          sme: 0,
        };
        if (!seen.has(l.exchange)) totals.companies++;
        seen.add(l.exchange);
        totals.listings++;
        if (l.segment === "SME") totals.sme++;
        this.counts.set(l.exchange, totals);
      }
    }
    this.countries = [...countries]
      .map(([country, companies]) => ({ country, companies }))
      .sort((a, b) => b.companies - a.companies);
    for (const c of companies)
      for (const [i, l] of c.listings.entries()) {
        this.listings.set(l.id, { c, l });
        this.entries.push({
          c,
          l,
          b: null,
          terms: [
            l.ticker,
            l.symbol,
            l.id,
            l.exchange + ":" + l.ticker,
            l.isin || "",
            c.id,
            c.lei || "",
            c.cik || "",
            ...(i ? [] : [c.name, c.legalName, ...c.aliases]),
          ],
        });
      }
    this.brands = brands
      .filter(
        (b) => !b.parentCompanyId || this.companies.has(b.parentCompanyId),
      )
      .sort((a, b) => a.brandName.localeCompare(b.brandName));
    for (const b of this.brands) {
      if (!b.logoUrl && (this.mode === "mock" || this.mode === "directory"))
        b.logoUrl = markPath(b.id);
      const c = this.companies.get(b.parentCompanyId || "") || null;
      this.entries.push({
        c,
        l: c?.listings[0] || null,
        b,
        terms: [b.brandName, ...b.hierarchy],
      });
    }
    for (const e of this.entries)
      e.terms = [
        ...new Set(
          e.terms.filter(Boolean).map((t) => t.normalize("NFKC").toLowerCase()),
        ),
      ];
    this.searchCache.clear();
    this.orders.clear();
    this.revision++;
  }
  async init() {
    if (this.mode === "mock") {
      this.catalog(
        seed.map((c) => ({ ...c })),
        initialBrands.map((b) => ({ ...b })),
      );
      this.reports = reports.map((r) => ({
        ...r,
        name: this.companies.get(r.companyId)!.name,
      }));
    } else {
      if (!db)
        throw Error(
          "Set DATABASE_URL for directory storage or run npm run dev:mock for simulated data",
        );
      if (await db.syncCursor.findUnique({ where: { provider: "seed" } }))
        throw Error("Use an unseeded database for licensed data");
      await initExchanges();
      if (this.mode === "directory") await this.directoryStatus();
      const stored = await hydrate();
      this.catalog(stored.companies, stored.brands);
      this.reports = stored.reports;
      for (const r of stored.rates)
        if (
          (this.mode === "directory" && r.provider === "Frankfurter") ||
          this.feeds.some((p) => p.name === r.provider)
        )
          this.fx.set(r);
      for (const q of stored.quotes)
        if (
          this.feeds.some(
            (p) =>
              p.name === q.provider &&
              p.mode === q.mode &&
              p.exchanges.includes(this.listings.get(q.listingId)!.l.exchange),
          )
        )
          this.ingest(q);
      if (this.mode === "directory" && this.companies.size) void this.sync();
      else await this.sync();
    }
    if (this.mode === "directory") {
      void this.updateFx();
      void this.poll(true);
    } else {
      await this.updateFx();
      await this.poll(true);
    }
  }
  async sync() {
    if (!db || this.syncing || this.mode === "mock") return;
    this.syncing = true;
    try {
      if (this.mode === "directory") {
        const last = this.synced;
        await this.directoryStatus();
        if (
          !this.synced ||
          Date.now() - Date.parse(this.synced) >
            (this.issues.length ? 3600000 : 86400000)
        ) {
          await promisify(execFile)(
            process.execPath,
            ["--use-system-ca", "--import", "tsx", "server/import.ts"],
            { windowsHide: true },
          );
          await this.directoryStatus();
        } else if (this.synced === last) return;
      }
      for (const p of this.feeds.filter((p) =>
        p.features.includes("directory"),
      )) {
        let cursor =
          (await db.syncCursor.findUnique({ where: { provider: p.name } }))
            ?.cursor || "";
        const seen = new Set<string>();
        while (!seen.has(cursor)) {
          seen.add(cursor);
          const d = await p.sync(cursor);
          if (
            d.companies.some((c) =>
              c.listings.some((l) => !p.exchanges.includes(l.exchange)),
            )
          )
            throw Error("Directory outside coverage");
          await applyDelta(p.name, d);
          if (!d.more || d.cursor === cursor) break;
          cursor = d.cursor;
        }
      }
      const stored = await hydrate();
      for (const feed of this.feeds)
        if (feed instanceof DailyFeed) feed.invalidate();
      for (const c of stored.companies) {
        const old = this.companies.get(c.id);
        for (const l of c.listings) {
          const previous = this.listings.get(l.id)?.l;
          if (
            (this.mode !== "directory" &&
              (old?.shares !== c.shares || old?.sharesAsOf !== c.sharesAsOf)) ||
            this.listings.get(l.id)?.c.id !== c.id ||
            previous?.ratio !== l.ratio ||
            previous?.currency !== l.currency ||
            previous?.unit !== l.unit
          ) {
            this.quotes.delete(l.id);
            this.dirty.delete(l.id);
          }
        }
      }
      this.catalog(stored.companies, stored.brands);
      this.reports = stored.reports;
      for (const id of this.quotes.keys())
        if (!this.listings.has(id)) {
          this.quotes.delete(id);
          this.dirty.delete(id);
        }
    } catch {
      this.issues = ["Import interrupted. Retrying automatically."];
      console.warn("Directory sync interrupted. Keeping previous snapshot.");
    } finally {
      this.syncing = false;
    }
  }
  async updateFx() {
    for (const p of this.feeds.filter((f) => f.features.includes("fx"))) {
      try {
        for (const rate of await p.fx()) this.fx.set(rate);
        this.revision++;
      } catch {
        p.error = true;
      }
    }
  }
  ingest(q: Quote) {
    if (
      !this.listings.has(q.listingId) ||
      !accepted(q, this.quotes.get(q.listingId))
    )
      return false;
    if (q.mode === "eod" && !q.history.length) {
      const last = this.quotes.get(q.listingId);
      q = {
        ...q,
        history: [...(last?.history || []), Number(q.last)].slice(-260),
        historyTimes: [...(last?.historyTimes || []), q.updated].slice(-260),
      };
    }
    this.quotes.set(q.listingId, q);
    this.revision++;
    if (this.mode !== "mock" && !q.cached) this.dirty.add(q.listingId);
    return true;
  }
  async persist() {
    if (!db || this.mode === "mock") return;
    const ids = [...this.dirty].slice(0, 500);
    ids.forEach((id) => this.dirty.delete(id));
    try {
      await cacheQuotes(
        ids.map((id) => this.quotes.get(id)!),
        [...this.fx.rates.values()],
        new Map(ids.map((id) => [id, this.listings.get(id)!.l.currency])),
      );
    } catch {
      ids.forEach((id) => this.dirty.add(id));
    }
  }
  route(exchange: string) {
    const options = this.feeds.filter(
      (p) => p.features.includes("quotes") && p.exchanges.includes(exchange),
    );
    return options.find((p) => !p.error) || options[0];
  }
  coverage(exchange: string) {
    const p = this.route(exchange);
    return !p
      ? this.counts.has(exchange) ||
        this.feeds.some((f) => f.exchanges.includes(exchange))
        ? "Metadata only"
        : "Unsupported"
      : p.error
        ? "Temporarily unavailable"
        : p.mode === "mock"
          ? "Simulated"
          : p.mode === "live"
            ? "Real-time supported"
            : p.mode === "eod"
              ? "End of day"
              : "Delayed supported";
  }
  markets() {
    return exchanges.map((e) => ({
      ...e,
      ...session(e.code),
      ...(this.counts.get(e.code) || { companies: 0, listings: 0, sme: 0 }),
      coverage: this.coverage(e.code),
      provider: this.route(e.code)?.name || "None",
    }));
  }
  info() {
    return {
      markets: this.markets(),
      total: this.companies.size,
      mode: this.mode,
      sectors: this.sectors,
      industries: this.industries,
      currencies: this.currencies(),
      native: this.native,
      directory: this.directoryReport(),
      reports: this.reports.map((r) => ({
        ...r,
        logoUrl: r.brandId
          ? this.brands.find((b) => b.id === r.brandId)?.logoUrl
          : this.companies.get(r.companyId || "")?.logoUrl,
      })),
    };
  }
  async request(p: Provider, ids: string[]) {
    const due = ids
      .filter(
        (id) =>
          Date.now() - (this.lastRequest.get(id) || 0) >
          (this.mode === "mock" ? 300 : 1800),
      )
      .slice(0, Math.min(p.limit, 100));
    if (!due.length) return;
    due.forEach((id) => this.lastRequest.set(id, Date.now()));
    try {
      for (const q of await p.quotes(due)) this.ingest(q);
    } catch {
      p.error = true;
    }
  }
  async poll(background = false) {
    if (this.polling) return;
    this.polling = true;
    try {
      await Promise.all(
        this.feeds.map(async (p) => {
          const active = [
            ...new Set([...this.scheduled, ...this.refs.keys()]),
          ].filter(
            (id) => this.route(this.listings.get(id)?.l.exchange || "") === p,
          );
          if (background) {
            const ids = [...this.listings.keys()].filter(
              (id) => this.route(this.listings.get(id)!.l.exchange) === p,
            );
            const start = this.cursors.get(p) || 0,
              end = start + Math.min(100, p.limit);
            this.cursors.set(p, end >= ids.length ? 0 : end);
            await this.request(p, ids.slice(start, end));
          } else {
            await this.request(p, active);
            active
              .slice(0, Math.min(p.limit, 100))
              .forEach((id) => this.scheduled.delete(id));
          }
        }),
      );
    } finally {
      this.polling = false;
    }
  }
  getRow(c: Company, l: Listing, currency: string) {
    return row(
      c,
      l,
      this.quotes.get(l.id),
      this.fx,
      currency,
      this.coverage(l.exchange),
    );
  }
  search(
    query: string,
    region: string,
    currency: string,
    page: number,
    limit: number,
  ) {
    const matches = this.lookup(query);
    return matches
      .filter(
        (e) =>
          region === regions[0] ||
          (region === regions[1]
            ? e.c?.country === "India"
            : e.c?.country !== "India"),
      )
      .slice((page - 1) * limit, page * limit)
      .map(({ c, l, b }) => {
        if (l) this.schedule(l.id);
        return {
          company: c && l ? this.getRow(c, l, currency) : null,
          brand: b,
        };
      });
  }
  snapshot(f: Filters): Summary {
    const {
      currency = "INR",
      region,
      exchange,
      sector,
      country,
      continent,
      industry,
      native,
      status,
      segment,
      availability,
      min,
      max,
      sort = "cap",
      dir = "desc",
      page = "1",
      limit = "8",
      order,
    } = f;
    const key = JSON.stringify([
      currency,
      region,
      exchange,
      sector,
      country,
      continent,
      industry,
      native,
      status,
      segment,
      availability,
      min,
      max,
      Math.floor(Date.now() / 15000),
    ]);
    let snapshot = this.snapshots.get(key);
    if (!snapshot || snapshot.revision !== this.revision) {
      const rows: Row[] = [];
      const sessions = status
        ? new Set(
            this.markets()
              .filter((m) => m.status === status)
              .map((m) => m.code),
          )
        : null;
      for (const c of this.companies.values()) {
        if (
          (sector && c.sector !== sector) ||
          (industry && c.industry !== industry) ||
          (country && c.country !== country) ||
          (continent && c.region !== continent) ||
          (region === regions[1] && c.country !== "India") ||
          (region === regions[2] && c.country === "India")
        )
          continue;
        const l = c.listings.find(
          (l) =>
            (!exchange || l.exchange === exchange) &&
            (!segment || l.segment === segment) &&
            (!native || l.currency === native) &&
            (!sessions || sessions.has(l.exchange)),
        );
        if (!l) continue;
        const r = this.getRow(c, l, currency);
        if (
          (availability && r.freshness !== availability) ||
          (min && (!r.cap || +r.cap < +min)) ||
          (max && (!r.cap || +r.cap > +max))
        )
          continue;
        rows.push(r);
      }
      snapshot = { revision: this.revision, result: aggregate(rows) };
      if (
        this.snapshots.size >=
        Math.max(2, Math.floor(80000 / Math.max(this.companies.size, 1000)))
      )
        this.snapshots.clear();
      this.snapshots.set(key, snapshot);
    }
    const { rows, total, eligible, sum } = snapshot.result;
    const signature = JSON.stringify([
      sort,
      dir,
      region,
      exchange,
      sector,
      country,
      continent,
      industry,
      native,
      status,
      segment,
      availability,
      min,
      max,
    ]);
    const byId = new Map(rows.map((r) => [r.id, r]));
    const value = (r: Row) =>
      sort === "name"
        ? r.name
        : sort === "price"
          ? r.quote?.last
          : sort === "volume"
            ? r.quote?.volume
            : sort === "pct"
              ? r.pct
              : r.cap;
    let token = order,
      lock = this.orders.get(token);
    const now = Date.now();
    if (!lock || lock.signature !== signature || lock.expires < now) {
      const sorted = [...rows].sort((a, b) => {
        const x = value(a),
          y = value(b);
        if (x == null && y == null)
          return (
            Number(!!b.quote) - Number(!!a.quote) ||
            a.name.localeCompare(b.name)
          );
        if (x == null || y == null)
          return Number(x == null) - Number(y == null);
        return (
          (dir === "asc" ? 1 : -1) *
          (sort === "name"
            ? String(x).localeCompare(String(y))
            : Number(x) - Number(y))
        );
      });
      token = randomUUID();
      lock = {
        signature,
        ids: sorted.map((r) => r.id),
        top: [...rows]
          .filter((r) => r.cap)
          .sort((a, b) => Number(b.cap) - Number(a.cap))
          .slice(0, 30)
          .map((r) => r.id),
        expires: now + 3600000,
      };
      if (
        this.orders.size >=
        Math.max(12, Math.floor(1000000 / Math.max(total, 1000)))
      )
        this.orders.delete(this.orders.keys().next().value!);
      this.orders.set(token, lock);
    }
    const ids = lock.ids.filter((id) => byId.has(id));
    if (ids.length < total) {
      const known = new Set(ids);
      ids.push(...rows.filter((r) => !known.has(r.id)).map((r) => r.id));
      lock.ids = ids;
    }
    const visible = ids
      .slice((+page - 1) * +limit, +page * +limit)
      .map((id) => byId.get(id)!);
    visible.forEach((r) => {
      this.schedule(r.listing.id);
      if (+limit <= 10) this.queueChart(r.listing.id);
    });
    const top = lock.top.filter((id) => byId.get(id)?.cap);
    if (top.length < Math.min(30, eligible)) {
      top.push(
        ...rows
          .filter((r) => r.cap && !top.includes(r.id))
          .sort((a, b) => Number(b.cap) - Number(a.cap))
          .slice(0, 30 - top.length)
          .map((r) => r.id),
      );
      lock.top = top;
    }
    for (const r of [...visible, ...top.map((id) => byId.get(id)!)]) {
      const c = this.companies.get(r.id)!;
      r.logoUrl = c.logoUrl;
      r.logoSource = c.logoSource;
      r.logoVerifiedAt = c.logoVerifiedAt;
    }
    return {
      rows: visible,
      sum,
      total,
      eligible,
      order: token,
      top: top.map((id) => byId.get(id)!),
      gainers: rows.filter((r) => Number(r.pct) > 0).length,
      losers: rows.filter((r) => Number(r.pct) < 0).length,
      neutral: rows.filter((r) => r.pct === 0).length,
      stale: rows.filter(
        (r) =>
          r.fxStatus === "Stale FX" ||
          ["Stale", "Cached"].includes(r.freshness),
      ).length,
      time: now,
      indices: this.mode === "mock" ? indices(now) : [],
      mode: this.mode,
    };
  }
}
