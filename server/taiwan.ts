import Decimal from "decimal.js";
import type { Listing, Quote, Rate } from "../lib/types";
import type { Provider } from "./providers";
import { accepted } from "./finance";

const endpoints = {
  TWSE: "https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL",
  TPEx: "https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes",
};
type Daily = Record<string, string>;
export function dailyQuote(
  r: Daily,
  listingId: string,
  provider: string,
): Quote | null {
  r = { ...r, Change: r.Change?.trim() };
  if (!/^\d{7}$/.test(r.Date) || !/^[-+]?\d+(\.\d+)?$/.test(r.Change))
    return null;
  const date =
    1911 +
    Number(r.Date.slice(0, 3)) +
    "-" +
    r.Date.slice(3, 5) +
    "-" +
    r.Date.slice(5);
  if (
    !Number.isFinite(Date.parse(date)) ||
    new Date(date).toISOString().slice(0, 10) !== date
  )
    return null;
  const last = r.ClosingPrice || r.Close;
  if (!/^\d+(\.\d+)?$/.test(last)) return null;
  const q: Quote = {
    listingId,
    provider,
    mode: "eod",
    last,
    previous: new Decimal(last).minus(r.Change).toFixed(),
    volume: r.TradeVolume || r.TradingShares,
    high: r.HighestPrice || r.High,
    low: r.LowestPrice || r.Low,
    history: [],
    updated: Date.parse(date),
  };
  return accepted(q) ? q : null;
}
async function read(url: string) {
  const r = await fetch(url, { signal: AbortSignal.timeout(90000) });
  if (!r.ok) throw Error("Daily data unavailable");
  const rows = await r.json();
  if (!Array.isArray(rows) || !rows.length) throw Error("Missing snapshot");
  return rows;
}
// A monthly history is accepted only when it agrees with the issuer, day and closing price.
export async function loadCloses(l: Listing, q: Quote) {
  if (
    l.exchange !== "TWSE" ||
    !/^\d{4}$/.test(l.ticker) ||
    q.provider !== "TWSE"
  )
    return false;
  const month = new Date(q.updated).toISOString().slice(0, 7).replace("-", "");
  const url =
    "https://www.twse.com.tw/exchangeReport/STOCK_DAY?response=json&date=" +
    month +
    "01&stockNo=" +
    l.ticker;
  const res = await fetch(url, { signal: AbortSignal.timeout(15000) });
  if (!res.ok) return false;
  const body = await res.json();
  if (
    body.stat !== "OK" ||
    !body.title?.split(/\s+/).includes(l.ticker) ||
    body.fields?.[6] !== "收盤價" ||
    !Array.isArray(body.data)
  )
    return false;
  const points = new Map(q.historyTimes?.map((t, i) => [t, q.history[i]]));
  let matched = false;
  for (const row of body.data) {
    const m = /^(\d{3})\/(\d\d)\/(\d\d)$/.exec(row[0]);
    const price = Number(row[6]?.replaceAll(",", ""));
    if (!m || !Number.isFinite(price) || price <= 0) continue;
    const at = Date.parse(Number(m[1]) + 1911 + "-" + m[2] + "-" + m[3]);
    if (at === q.updated && price === Number(q.last)) matched = true;
    if (
      at <= q.updated &&
      new Date(at).toISOString().slice(0, 7).replace("-", "") === month
    )
      points.set(at, price);
  }
  if (!matched) return false;
  q.historyTimes = [...points.keys()].sort((a, b) => a - b).slice(-260);
  q.history = q.historyTimes.map((t) => points.get(t)!);
  return true;
}
export class DailyFeed implements Provider {
  readonly mode = "eod";
  exchanges: string[];
  features = ["quotes"];
  limit = 100;
  usage = 0;
  error = false;
  private next = 0;
  private nextFx = 0;
  constructor(
    public name: keyof typeof endpoints,
    private listings: Map<string, { l: Listing }>,
  ) {
    this.exchanges = [name];
    if (name === "TWSE") this.features.push("fx");
  }
  invalidate() {
    this.next = 0;
  }
  async quotes() {
    if (Date.now() < this.next) return [];
    this.next = Date.now() + 300000;
    this.usage++;
    const daily = (await read(endpoints[this.name])) as Daily[];
    const map = new Map(
      daily.map((r) => [r.Code || r.SecuritiesCompanyCode, r]),
    );
    const quotes: Quote[] = [];
    for (const { l } of this.listings.values()) {
      if (
        l.exchange !== this.name ||
        l.currency !== "TWD" ||
        !l.source?.startsWith(this.name)
      )
        continue;
      const r = map.get(l.ticker);
      const q = r && dailyQuote(r, l.id, this.name);
      if (q) quotes.push(q);
    }
    if (!quotes.length) throw Error("No matching daily data");
    this.error = false;
    this.next = Date.now() + 3600000;
    return quotes;
  }
  async fx(): Promise<Rate[]> {
    if (Date.now() < this.nextFx) return [];
    this.nextFx = Date.now() + 3600000;
    try {
      const rates = await read("https://api.frankfurter.dev/v2/rates?base=TWD");
      return rates
        .filter(
          (r) =>
            r.base === "TWD" &&
            ["INR", "USD", "EUR", "JPY", "GBP"].includes(r.quote),
        )
        .map((r) => ({
          base: r.base,
          quote: r.quote,
          rate: String(r.rate),
          updated: Date.parse(r.date),
          provider: "Frankfurter",
        }));
    } catch {
      return [];
    }
  }
  async sync(): Promise<never> {
    throw Error("No directory capability");
  }
  async search() {
    return [];
  }
  async metadata() {
    return undefined;
  }
  async shares() {
    return null;
  }
  async history() {
    return [];
  }
}
