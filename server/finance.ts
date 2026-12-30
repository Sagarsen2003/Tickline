import Decimal from "decimal.js";
import type { Rate, Quote, Company, Listing, Row } from "../lib/types";
Decimal.set({ precision: 40 });
export function valid(value: unknown) {
  return (
    typeof value === "string" &&
    /^\d{1,32}(\.\d{1,18})?$/.test(value) &&
    new Decimal(value).gt(0)
  );
}
export class FxCache {
  rates = new Map<string, Rate>();
  set(r: Rate) {
    const k = r.base + r.quote;
    if (
      valid(r.rate) &&
      r.updated > (this.rates.get(k)?.updated || 0) &&
      r.updated <= Date.now() + 30000
    )
      this.rates.set(k, r);
  }
  pair(a: string, b: string) {
    const direct = this.rates.get(a + b),
      inverse = this.rates.get(b + a);
    if (direct && (!inverse || direct.updated >= inverse.updated))
      return {
        rate: new Decimal(direct.rate),
        updated: direct.updated,
        daily: direct.provider === "Frankfurter",
      };
    if (inverse)
      return {
        rate: new Decimal(1).div(inverse.rate),
        updated: inverse.updated,
        daily: inverse.provider === "Frankfurter",
      };
  }
  convert(value: Decimal, a: string, b: string, now = Date.now()) {
    if (a === b) return { value, status: "Native", updated: now };
    let best = this.pair(a, b);
    if (!best || best.updated < now - 3600000) {
      const bases = new Set(
        [...this.rates.values()].flatMap((r) => [r.base, r.quote]),
      );
      for (const base of bases) {
        const x = this.pair(a, base),
          y = this.pair(base, b);
        if (x && y) {
          const updated = Math.min(x.updated, y.updated);
          if (!best || updated > best.updated)
            best = {
              updated,
              rate: x.rate.mul(y.rate),
              daily: x.daily && y.daily,
            };
        }
      }
    }
    return best
      ? {
          value: value.mul(best.rate),
          status:
            best.updated < now - (best.daily ? 4 * 86400000 : 3600000)
              ? "Stale FX"
              : best.daily
                ? "Daily FX"
                : "Converted",
          updated: best.updated,
        }
      : null;
  }
}
export function marketCap(
  last: string,
  shares: string | null,
  unit: string,
  ratio = "1",
) {
  if (!valid(last) || !valid(shares) || !valid(ratio)) return null;
  return new Decimal(last)
    .mul(shares!)
    .div(ratio)
    .div(unit === "GBp" ? 100 : 1);
}
export function accepted(q: Quote, prev?: Quote) {
  return (
    (!prev || q.updated > prev.updated) &&
    q.updated <= Date.now() + 30000 &&
    q.updated > 0 &&
    [q.last, q.previous, q.high, q.low].every(valid) &&
    new Decimal(q.low).lte(q.last) &&
    new Decimal(q.high).gte(q.last) &&
    /^\d+$/.test(q.volume) &&
    q.history.every((n) => Number.isFinite(n) && n > 0)
  );
}
export function row(
  c: Company,
  l: Listing,
  q: Quote | undefined,
  fx: FxCache,
  currency: string,
  coverage: string,
  now = Date.now(),
): Row {
  const diff = q ? new Decimal(q.last).minus(q.previous) : null;
  const native =
    q &&
    (valid(q.issuerCap)
      ? new Decimal(q.issuerCap!)
      : marketCap(q.last, c.shares, l.unit, l.ratio));
  const converted = native
    ? fx.convert(native, l.currency, currency, now)
    : null;
  const freshness = !q
    ? "Unavailable"
    : q.mode === "mock"
      ? "Simulated"
      : q.mode === "eod"
        ? now - q.updated > 4 * 86400000
          ? "Stale"
          : "End of day"
        : now - q.updated > (q.mode === "live" ? 60000 : 1200000)
          ? "Stale"
          : q.cached
            ? "Cached"
            : q.mode === "live"
              ? "Real-Time"
              : "Delayed";
  return {
    ...c,
    seed: undefined,
    listing: l,
    quote: q || null,
    change: diff?.toNumber() ?? null,
    pct: q && diff ? diff.div(q.previous).mul(100).toNumber() : null,
    cap: converted?.value.toString() || null,
    weight: null,
    freshness,
    fxStatus: converted?.status || "Unavailable",
    coverage,
  };
}
export function aggregate(input: Row[]) {
  const rows = Array.from(new Map(input.map((r) => [r.id, r])).values());
  const total = rows.reduce(
    (v, r) => (r.cap ? v.plus(r.cap) : v),
    new Decimal(0),
  );
  let eligible = 0,
    check = 0;
  for (const r of rows) {
    r.weight =
      r.cap && total.gt(0)
        ? new Decimal(r.cap).div(total).mul(100).toNumber()
        : null;
    if (r.weight !== null) {
      eligible++;
      check += r.weight;
    }
  }
  if (eligible && Math.abs(check - 100) > 1e-6)
    throw Error("Invalid share total");
  return { rows, sum: total.toString(), eligible, total: rows.length };
}
