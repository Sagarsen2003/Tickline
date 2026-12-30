import { DatabaseSync } from "node:sqlite";
import { createHash } from "node:crypto";
import { parse } from "csv-parse/sync";
import {
  readFileSync,
  writeFileSync,
  existsSync,
  mkdirSync,
  renameSync,
} from "node:fs";
import { join } from "node:path";
import exchanges from "../data/exchanges.json";
import type { Company, Listing } from "../lib/types";
import taxonomy from "../data/taxonomy.json";
import { setTimeout as delay } from "node:timers/promises";

const cache = ".cache/open";
const finance =
  "https://raw.githubusercontent.com/JerBouma/FinanceDatabase/main/database/equities/";
const stocky =
  "https://raw.githubusercontent.com/rehanhaider/stocky/main/data/output/stocky.db";
const wikiQuery = `SELECT ?issuer ?name ?exchange ?ticker ?website ?lei WHERE {
 VALUES ?exchange { wd:Q2227403 wd:Q2922455 wd:Q1526647 wd:Q838766 wd:Q4119825 wd:Q108393997 wd:Q2384385 }
 ?issuer p:P414 ?item . ?item ps:P414 ?exchange ; pq:P249 ?ticker .
 FILTER NOT EXISTS { ?item pq:P582 ?end } FILTER NOT EXISTS { ?issuer wdt:P576 ?ended }
 FILTER NOT EXISTS { ?item wikibase:rank wikibase:DeprecatedRank }
 OPTIONAL { ?issuer wdt:P856 ?website } OPTIONAL { ?issuer wdt:P1278 ?lei }
 OPTIONAL { ?issuer rdfs:label ?en FILTER (lang(?en)="en") }
 OPTIONAL { ?issuer rdfs:label ?vi FILTER (lang(?vi)="vi") }
 BIND(COALESCE(?en,?vi) AS ?name)
}`;
const ownershipQuery = `SELECT DISTINCT ?child ?name ?parent ?lei ?site ?relation WHERE {
 ?parent wdt:P1278 ?lei ; wdt:P414 ?venue .
 VALUES (?p ?ps ?relation) { (p:P749 ps:P749 "Parent company") (p:P127 ps:P127 "Owner") }
 ?child ?p ?claim . ?claim ?ps ?parent .
 FILTER NOT EXISTS { ?claim pq:P582 ?end }
 FILTER NOT EXISTS { ?claim wikibase:rank wikibase:DeprecatedRank }
 FILTER NOT EXISTS { ?child wdt:P576 ?ended }
 ?child rdfs:label ?name FILTER(lang(?name)="en")
 ?child wdt:P856 ?site .
}`;
const brandQuery = `SELECT DISTINCT ?child WHERE { ?child wdt:P31 wd:Q431289 ; wdt:P127 ?parent . ?parent wdt:P1278 ?lei }`;
const queryUrl = (query: string) =>
  "https://query.wikidata.org/sparql?" +
  new URLSearchParams({ query, format: "json" });
const wiki =
  "https://query.wikidata.org/sparql?" +
  new URLSearchParams({ query: wikiQuery, format: "json" });
const extra: Record<string, [string, string]> = {
  Q2227403: ["HNX", "VND"],
  Q2922455: ["HOSE", "VND"],
  Q1526647: ["PSE", "PHP"],
  Q838766: ["NGX", "NGN"],
  Q4119825: ["ADX", "AED"],
  Q108393997: ["BSE-CN", "CNY"],
  Q2384385: ["NSE-KE", "KES"],
};
const files =
  "AMS ASE ASX BRU BSE BUE CAI CPH DFM DOH EBS FRA GER HEL HKG IOB ISE IST JKT JNB JPX KLS KOE KSC LIS LSE MCE MEX MIL NAI NCM NGM NMS NSE NSI NYQ NZE OSL PAR SAO SAU SES SET SGO SHH SHZ STO TAI TLV TOR TWO VAN VIE WSE".split(
    " ",
  );
export const openName = "Open directory";
const byCode = new Map(exchanges.map((e) => [e.code, e]));
const byMic = new Map(exchanges.map((e) => [e.mic, e]));
byMic.set("XJPX", byCode.get("TSE")!);
export async function downloadSources() {
  mkdirSync(cache, { recursive: true });
  const jobs: [string, string][] = [
    ...files.map((file): [string, string] => [
      finance + file + ".csv",
      join(cache, file + ".csv"),
    ]),
    [stocky, ".cache/stocky.db"],
    [wiki, ".cache/wiki-listings.json"],
    [queryUrl(ownershipQuery), ".cache/ownership.json"],
    [queryUrl(brandQuery), ".cache/brand-ids.json"],
    [
      "https://openapi.twse.com.tw/v1/opendata/t187ap03_L",
      ".cache/t187ap03_L.json",
    ],
    [
      "https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O",
      ".cache/mopsfin_t187ap03_O.json",
    ],
  ];
  const stale: string[] = [];
  const failed: string[] = [];
  async function worker() {
    while (jobs.length) {
      const [url, path] = jobs.shift()!;
      const etag = path + ".etag";
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          const response = await fetch(url, {
            signal: AbortSignal.timeout(90000),
            headers: {
              "User-Agent": "Tickline/1.0 (open exchange directory)",
              ...(existsSync(path) && existsSync(etag)
                ? { "If-None-Match": readFileSync(etag, "utf8") }
                : {}),
            },
          });
          if (response.status === 304) break;
          if (!response.ok) throw Error(String(response.status));
          const body = Buffer.from(await response.arrayBuffer());
          if (
            path.endsWith(".csv")
              ? !body.subarray(0, 60).toString().startsWith("symbol,name,")
              : path.endsWith(".db")
                ? body.subarray(0, 15).toString() !== "SQLite format 3"
                : /wiki-listings|ownership|brand-ids/.test(path)
                  ? !JSON.parse(body.toString()).results?.bindings?.length
                  : !JSON.parse(body.toString())?.[0]
          )
            throw Error("Unexpected response");
          writeFileSync(path + ".tmp", body);
          renameSync(path + ".tmp", path);
          writeFileSync(etag, response.headers.get("etag") || "");
          break;
        } catch {
          if (attempt === 2) (existsSync(path) ? stale : failed).push(path);
          else await delay(1500 * 2 ** attempt);
        }
      }
    }
  }
  await Promise.all(Array.from({ length: 3 }, worker));
  return { stale, failed };
}

type Security = {
  venue: string;
  ticker: string;
  symbol: string;
  currency: string;
  name: string;
  country: string;
  industry: string;
  sector: string;
  site: string;
  isin: string;
  lei: string;
  cik: string;
  figi: string;
  source: string;
  segment?: string;
  aliases?: string[];
  qid?: string;
  shares?: string;
  asOf?: string;
};
type Fields = Record<string, string>;
function domain(site: string) {
  try {
    const url = new URL(site);
    if (!/^https?:$/.test(url.protocol) || url.username || url.password)
      return "";
    return url.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return "";
  }
}
function identifier(s: string) {
  return createHash("sha256").update(s).digest("hex").slice(0, 24);
}
const normalize = (s: string) =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");
const tickerKey = (s: Security) => s.venue + ":" + s.ticker.toUpperCase();
function indianSecurities() {
  const securities = new Map<string, Security>();
  if (!existsSync(".cache/stocky.db")) return securities;
  const db = new DatabaseSync(".cache/stocky.db", {
    readOnly: true,
    allowExtension: false,
  });
  try {
    db.exec("PRAGMA trusted_schema=OFF;PRAGMA query_only=ON");
    const rows = db
      .prepare(
        `SELECT b.exchange,b.symbol,b.name,b.isin,b.exchange_token,a.symbol AS series
 FROM broker_symbols b LEFT JOIN broker_symbols a ON b.exchange='NSE' AND a.broker='aliceblue' AND a.exchange=b.exchange AND a.exchange_token=b.exchange_token
 WHERE b.exchange in ('NSE','BSE') AND b.isin LIKE 'INE____01%' AND b.broker in ('groww','upstox')
 ORDER BY CASE b.broker WHEN 'upstox' THEN 0 ELSE 1 END`,
      )
      .all() as Fields[];
    const seen = new Map<string, Security>();
    for (const r of rows) {
      if (!r.symbol || !r.name || !/^INE[A-Z0-9]{4}01\d{3}$/.test(r.isin))
        continue;
      const ticker = r.symbol.trim(),
        venue = r.exchange;
      const lookup = venue + r.isin;
      const existing = seen.get(lookup);
      if (existing) {
        existing.aliases?.push(ticker, r.name);
        continue;
      }
      const s: Security = {
        venue,
        ticker,
        symbol: ticker,
        currency: "INR",
        country: "India",
        name: r.name.trim(),
        site: "",
        industry: "",
        sector: "",
        isin: r.isin,
        lei: "",
        cik: "",
        figi: "",
        source: "Stocky",
        aliases: venue === "BSE" ? [r.exchange_token] : [],
      };
      if (
        venue === "NSE" &&
        r.series &&
        [ticker + "-SM", ticker + "-ST"].includes(r.series)
      ) {
        s.segment = "SME";
        s.aliases?.push(r.series);
      }
      securities.set(tickerKey(s), s);
      seen.set(lookup, s);
    }
  } finally {
    db.close();
  }
  return securities;
}
function financeRows() {
  const out = indianSecurities();
  for (const file of files) {
    const path = join(cache, file + ".csv");
    if (!existsSync(path)) continue;
    const rows = parse(readFileSync(path), {
      columns: true,
      bom: true,
      skip_empty_lines: true,
    }) as Fields[];
    for (const r of rows) {
      if (r.delisted !== "False" || !r.name?.trim() || !r.symbol || !r.currency)
        continue;
      const ex = byMic.get(r.mic);
      if (!ex) continue;
      let ticker =
        ex.country === "United States"
          ? r.symbol
          : r.symbol.replace(/\.[A-Z]{1,3}$/, "");
      if (ex.code === "NSE") ticker = ticker.replace(/-(SM|ST)$/, "");
      const s: Security = {
        venue: ex.code,
        ticker,
        symbol: r.symbol,
        currency: r.currency,
        name: r.name.trim(),
        country: r.country || "",
        industry: r.industry,
        sector: r.sector,
        site: r.website,
        isin: r.isin,
        lei: r.lei,
        cik: r.cik,
        figi: r.shareclass_figi,
        source: "FinanceDatabase",
      };
      const old = out.get(tickerKey(s));
      if (old) {
        if (old.isin && s.isin && old.isin !== s.isin) continue;
        if (old.source !== "Stocky") continue;
        s.country ||= old.country;
        s.isin = old.isin;
        s.aliases = [old.name, ...(old.aliases || [])];
        s.segment = old.segment;
        s.source = "FinanceDatabase + Stocky";
      }
      if (ex.code === "NSE" && /-(SM|ST)\.NS$/.test(s.symbol))
        s.segment = "SME";
      out.set(tickerKey(s), s);
    }
  }
  if (existsSync(".cache/wiki-listings.json")) {
    const rows = JSON.parse(readFileSync(".cache/wiki-listings.json", "utf8"))
      .results.bindings as Record<string, { value: string }>[];
    for (const r of rows) {
      const mapping = extra[r.exchange.value.split("/").pop()!];
      if (!mapping || !r.name?.value || !r.ticker?.value) continue;
      const [venue, currency] = mapping;
      const ticker = r.ticker.value.trim();
      const s: Security = {
        venue,
        ticker,
        symbol: ticker,
        name: r.name.value,
        country: byCode.get(venue)!.country,
        currency,
        site: r.website?.value || "",
        lei: r.lei?.value || "",
        sector: "",
        industry: "",
        cik: "",
        isin: "",
        figi: "",
        source: "Wikidata",
        qid: r.issuer.value.split("/").pop(),
      };
      if (!out.has(tickerKey(s))) out.set(tickerKey(s), s);
    }
  }
  for (const [venue, path] of [
    ["TWSE", ".cache/t187ap03_L.json"],
    ["TPEx", ".cache/mopsfin_t187ap03_O.json"],
  ]) {
    if (!existsSync(path)) continue;
    const verified = new Set<string>();
    for (const r of JSON.parse(readFileSync(path, "utf8")) as Fields[]) {
      const ticker = r["公司代號"] || r.SecuritiesCompanyCode,
        name = r["公司名稱"] || r.CompanyName;
      if (!ticker || !name) continue;
      const k = venue + ":" + ticker;
      verified.add(k);
      const site = (r["網址"] || r.WebAddress || "").trim();
      const old = out.get(k);
      const s: Security = old || {
        venue,
        ticker,
        symbol: ticker,
        currency: "TWD",
        country: "Taiwan",
        name,
        site: "",
        industry: "",
        sector: "",
        isin: "",
        lei: "",
        cik: "",
        figi: "",
        source: venue,
      };
      s.source = old ? venue + " + FinanceDatabase" : venue;
      s.aliases = [
        name,
        r["公司簡稱"] || r.CompanyAbbreviation,
        r["英文簡稱"] || r.Symbol,
      ]
        .filter(Boolean)
        .map((v) => v.trim());
      if (site && site.includes("."))
        s.site = /^https?:/i.test(site) ? site : "https://" + site;
      const shares = r["已發行普通股數或TDR原股發行股數"] || r.IssueShares;
      const date = r["出表日期"] || r.Date;
      if (
        /^[1-8]\d{3}$/.test(ticker) &&
        /^\d{7}$/.test(date) &&
        /^\d+$/.test(shares) &&
        +shares > 0 &&
        (r["特別股"] || r["PreferredStock.shares"]) === "0"
      ) {
        s.shares = shares;
        s.asOf =
          1911 +
          Number(date.slice(0, 3)) +
          "-" +
          date.slice(3, 5) +
          "-" +
          date.slice(5);
      }
      out.set(k, s);
    }
    if (!verified.size) throw Error("Empty issuer list");
    for (const [k, s] of out)
      if (s.venue === venue && !verified.has(k)) out.delete(k);
  }
  return Array.from(out.values());
}
const industryMapping: Record<string, string> = {
  "Software - Infrastructure": "Information Technology",
  "Software - Application": "Information Technology",
  "Banks - Regional": "Banking",
  "Banks - Diversified": "Banking",
  "Auto Manufacturers": "Automobiles",
  "Telecom Services": "Telecommunications",
  "Internet Retail": "E-commerce",
  "Drug Manufacturers - General": "Pharmaceuticals",
  "Oil & Gas Integrated": "Oil and Gas",
  "Consumer Electronics": "Consumer Electronics",
};
const sectors = new Map(
  Object.entries(taxonomy).flatMap(([s, values]) =>
    values.map((i) => [i, s] as const),
  ),
);
// A name or ticker alone never establishes a cross-venue relationship.
export function consolidate(input: Security[]) {
  const parents = input.map((_, i) => i);
  function root(i: number): number {
    while (parents[i] !== i) {
      parents[i] = parents[parents[i]];
      i = parents[i];
    }
    return i;
  }
  const owners = new Map<string, number>();
  // A Canadian depositary receipt is another instrument of the underlying company.
  // Require the same official host, ticker and a unique named underlying issuer.
  const underlying = new Map<string, Set<string>>();
  const receipt = /\bCDR\b.*Hedged/i;
  for (const r of input) {
    const host = domain(r.site);
    if (!host || receipt.test(r.name) || !r.isin) continue;
    const key = host + "|" + r.ticker;
    if (!underlying.has(key)) underlying.set(key, new Set());
    underlying.get(key)!.add(r.isin);
  }
  const identifiers = input.map((r) => ({
    lei: r.lei,
    cik: r.cik,
    india: /^INE[A-Z0-9]{4}01\d{3}$/.test(r.isin) ? r.isin.slice(0, 7) : "",
  }));
  for (const [i, r] of input.entries()) {
    const host = domain(r.site);
    const matches =
      receipt.test(r.name) && r.venue === "TSX"
        ? underlying.get(host + "|" + r.ticker)
        : undefined;
    const linked = matches?.size === 1 ? "isin:" + Array.from(matches)[0] : "";
    const indianIssuer = /^INE[A-Z0-9]{4}01\d{3}$/.test(r.isin)
      ? "india:" + r.isin.slice(0, 7)
      : "";
    for (const id of [
      linked,
      r.cik && "cik:" + r.cik,
      r.lei && "lei:" + r.lei,
      r.isin && "isin:" + r.isin,
      indianIssuer,
      r.figi && "figi:" + r.figi,
      r.qid,
      host && "web:" + host + ":" + normalize(r.name),
    ]) {
      if (!id) continue;
      const found = owners.get(id);
      if (found === undefined) {
        owners.set(id, i);
        continue;
      }
      const a = root(i),
        b = root(found);
      if (a === b) continue;
      const left = identifiers[a],
        right = identifiers[b];
      if (left.india && right.india && left.india !== right.india) continue;
      if (
        !(left.india && left.india === right.india) &&
        ((left.lei && right.lei && left.lei !== right.lei) ||
          (left.cik && right.cik && left.cik !== right.cik))
      )
        continue;
      parents[a] = b;
      right.lei ||= left.lei;
      right.cik ||= left.cik;
      right.india ||= left.india;
    }
  }
  const groups = new Map<number, Security[]>();
  input.forEach((r, i) => {
    const k = root(i);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(r);
  });
  const unique = new Map<string, number>();
  for (const key of groups.keys()) {
    const { lei, cik } = identifiers[key];
    for (const value of [lei, cik])
      if (value) unique.set(value, (unique.get(value) || 0) + 1);
  }
  const companies: Company[] = [];
  for (const [key, rows] of groups) {
    const score = (r: Security) =>
      (receipt.test(r.name) ? -200 : 0) +
      (r.shares ? 200 : 0) +
      (byCode.get(r.venue)!.country === r.country ? 100 : 0) +
      (["NSE", "Xetra"].includes(r.venue) ? 12 : 0) +
      (r.industry ? 4 : 0) +
      (r.site ? 2 : 0) +
      (r.source.includes("FinanceDatabase") ? 1 : 0);
    rows.sort(
      (a, b) => score(b) - score(a) || tickerKey(a).localeCompare(tickerKey(b)),
    );
    const r = rows[0];
    const lei =
      unique.get(identifiers[key].lei) === 1 ? identifiers[key].lei : null;
    const cik =
      unique.get(identifiers[key].cik) === 1 ? identifiers[key].cik : null;
    const anchor = identifiers[key].india
      ? "india:" + identifiers[key].india
      : lei
        ? "lei:" + lei
        : cik
          ? "cik:" + cik
          : r.isin
            ? "isin:" + r.isin
            : r.figi
              ? "figi:" + r.figi
              : r.qid || tickerKey(r);
    const industry =
      industryMapping[r.industry] || r.industry || "Unclassified";
    const sector = sectors.get(industry) || r.sector || "Unclassified";
    const aliases = [
      ...new Set(
        rows
          .flatMap((r) => [r.name, r.isin, ...(r.aliases || [])])
          .filter((s) => s && s !== r.name),
      ),
    ];
    const listings: Listing[] = rows.map((l) => {
      const currency =
        ({ ILA: "ILS", ZAC: "ZAR" } as Record<string, string>)[l.currency] ||
        l.currency;
      return {
        id: byCode.get(l.venue)!.mic + "-" + identifier(tickerKey(l)),
        ticker: l.ticker,
        exchange: l.venue,
        symbol: l.symbol,
        currency,
        unit: l.currency,
        ratio: "1",
        shareClass: receipt.test(l.name) ? "CDR" : "Unspecified",
        isin: l.isin || null,
        segment: l.segment || null,
        source: l.source,
      };
    });
    companies.push({
      id: "co-" + identifier(anchor),
      name: r.name,
      legalName: r.name,
      country: r.country || "Unknown",
      region: byCode.get(r.venue)!.region,
      industry,
      sector,
      description: "",
      aliases,
      listings,
      shares: r.shares || null,
      sharesAsOf: r.asOf || null,
      sharesSource: r.shares ? r.venue + " issued ordinary shares" : null,
      source: openName,
      website: domain(r.site) ? r.site : null,
      lei: lei || null,
      cik: cik || null,
    });
  }
  return companies;
}
export function relationships(
  companies: Company[],
  curated: { brandName: string; website?: string }[],
) {
  const read = (path: string) =>
    existsSync(path)
      ? (JSON.parse(readFileSync(path, "utf8")).results.bindings as Record<
          string,
          { value: string }
        >[])
      : [];
  const ids = new Set(read(".cache/brand-ids.json").map((r) => r.child.value));
  const issuers = new Map(
    companies.filter((c) => c.lei).map((c) => [c.lei, c]),
  );
  const existing = new Set(curated.map((r) => normalize(r.brandName)));
  const reserved = new Set(
    [...companies, ...curated]
      .map((c) => domain(c.website || ""))
      .filter(Boolean),
  );
  const groups = new Map<
    string,
    { name: string; parents: Set<string>; sites: Set<string>; brand: boolean }
  >();
  for (const r of read(".cache/ownership.json")) {
    const qid = r.child.value.split("/").pop()!;
    if (
      !/^Q\d+$/.test(qid) ||
      (!ids.has(r.child.value) && r.relation.value !== "Parent company")
    )
      continue;
    const item = groups.get(qid) || {
      name: r.name.value,
      parents: new Set<string>(),
      sites: new Set<string>(),
      brand: ids.has(r.child.value),
    };
    item.parents.add(r.lei.value);
    if (domain(r.site.value)) item.sites.add(r.site.value);
    groups.set(qid, item);
  }
  const rows = [];
  for (const [qid, item] of groups) {
    if (item.parents.size !== 1 || existing.has(normalize(item.name))) continue;
    const parent = issuers.get(Array.from(item.parents)[0]);
    if (!parent || normalize(item.name) === normalize(parent.name)) continue;
    const sites = [...item.sites].filter(
      (s) => !reserved.has(domain(s)) && new URL(s).pathname === "/",
    );
    const website = new Set(sites.map(domain)).size === 1 ? sites[0] : null;
    rows.push({
      id: "wd-" + qid,
      brandName: item.name,
      parentCompanyId: parent.id,
      relationship: item.brand ? "Reported brand owner" : "Reported parent",
      category: item.brand ? "Brand" : "Organization",
      sourceUrl: "https://www.wikidata.org/wiki/" + qid,
      hierarchy: [],
      website,
    });
  }
  return rows;
}
export function readDirectory() {
  return consolidate(financeRows());
}
