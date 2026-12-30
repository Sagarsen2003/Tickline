import sharp from "sharp";
import sites from "../data/demo-sites.json";
import companies from "../data/companies.json";
import { validateLogo } from "./logos";

type Site = {
  preferDomain?: boolean;
  domain?: string;
  isin?: string;
  icon?: string;
};
type Source = { url: string; set?: string };
const references = new Map<string, Site>(Object.entries(sites));
const listings = new Map(
  companies.map((c) => [c.listings[0].id, c.listings[0]]),
);
// Recognize the same issuer in directory mode only with a matching domain or ISIN.
const byDomain = new Map(
  [...references]
    .filter(([id]) => listings.has(id))
    .map(([id, s]) => [s.domain, id]),
);
const byIsin = new Map(
  [...references].filter(([, s]) => s.isin).map(([id, s]) => [s.isin, id]),
);
export function matchedMark(
  website: string | null | undefined,
  securities: { isin?: string | null; ticker: string; exchange: string }[],
) {
  const code = securities.find((l) => l.isin && byIsin.has(l.isin))?.isin;
  if (code) return markPath(byIsin.get(code)!);
  if (!website) return null;
  try {
    const id = byDomain.get(new URL(website).hostname.replace(/^www\./, ""));
    const l = id && listings.get(id);
    if (
      id &&
      l &&
      securities.some((s) => s.ticker === l.ticker && s.exchange === l.exchange)
    )
      return markPath(id);
  } catch {
    /* Invalid or incomplete site metadata. */
  }
  return null;
}
const day = 86400;
const throttled = new Map<string, number>();
type Asset = { bytes: Uint8Array<ArrayBuffer>; type: string; expiry: number };
const cache = new Map<string, Asset>();
const active = new Map<string, Promise<Asset | null>>();
const retry = new Map<string, number>();

export function markPath(id: string) {
  return references.has(id) ? "/api/v1/marks/" + id : null;
}
export function sources(id: string): Source[] {
  const site = references.get(id);
  if (!site) return [];
  const listing = listings.get(id);
  const list: Source[] = [];
  const ticker = (symbol: string, set: string) => ({
    url:
      "https://api.dharun.dev/v1/logos/" +
      encodeURIComponent(symbol) +
      "?fallback=none",
    set,
  });
  const domain = {
    url: "https://icon.horse/icon/" + site.domain + "?fallback=404",
  };
  if (site.domain && site.preferDomain) list.push(domain);
  if (site.icon) list.push({ url: site.icon });
  if (
    !site.preferDomain &&
    listing &&
    ["NASDAQ", "NYSE"].includes(listing.exchange)
  ) {
    list.push(ticker(listing.exchange + ":" + listing.ticker, "stock"));
  }

  if (site.isin)
    list.push({
      url: "https://company-logo.shareperks.in/logo/" + site.isin + "/icon.svg",
    });
  if (
    !site.preferDomain &&
    listing &&
    ["NASDAQ", "NYSE"].includes(listing.exchange)
  )
    list.push(ticker(listing.ticker, "stock"));
  if (!listing && !site.icon) list.push(ticker(id.toUpperCase(), "brand"));
  if (site.domain && !site.preferDomain) list.push(domain);
  return list;
}

// Only request known demo metadata. URL, ticker and domain are never taken from a query.
async function load(id: string) {
  for (const { url, set } of sources(id)) {
    const host = new URL(url).hostname;
    if ((throttled.get(host) || 0) > Date.now()) continue;
    try {
      const r = await fetch(url, {
        redirect: "error",
        cache: "no-store",
        signal: AbortSignal.timeout(5500),
      });
      if (r.status === 429)
        throttled.set(
          host,
          Date.now() +
            1000 * Math.max(60, Number(r.headers.get("retry-after")) || 60),
        );
      if (
        !r.ok ||
        !r.body ||
        r.headers.get("x-logo-fallback") ||
        r.headers.get("x-icon-fallback") === "true" ||
        (set && r.headers.get("x-logo-set") !== set)
      )
        continue;
      const type = r.headers.get("content-type")?.split(";")[0];
      if (
        !type ||
        !["image/png", "image/svg+xml", "image/webp", "image/jpeg"].includes(
          type,
        )
      )
        continue;
      const chunks = [];
      let total = 0;
      const reader = r.body.getReader();
      for (;;) {
        const { value: chunk, done } = await reader.read();
        if (done) break;
        total += chunk.length;
        if (total > 1048576) {
          await reader.cancel();
          throw Error("Oversized logo");
        }
        chunks.push(chunk);
      }
      const bytes = Buffer.concat(chunks);
      if (type === "image/svg+xml") await validateLogo(bytes);
      else {
        const image = sharp(bytes, { limitInputPixels: 4000000 });
        const m = await image.metadata();
        if ("image/" + m.format !== type || m.width < 16 || m.height < 16)
          continue;
        if (!(await image.stats()).channels.some((c) => c.max > c.min))
          continue;
      }
      const control = r.headers.get("cache-control") || "";
      const ttl = /private|no-cache|no-store/.test(control)
        ? 0
        : Math.min(day, Number(control.match(/\bmax-age=(\d+)/)?.[1] || 0));
      const asset = {
        type,
        bytes: new Uint8Array(bytes),
        expiry: Date.now() + 1000 * ttl,
      };
      if (ttl) cache.set(id, asset);
      return asset;
    } catch {
      /* Try the next known source. */
    }
  }
  retry.set(id, Date.now() + 300000);
  return null;
}
export async function serveMark(id: string) {
  if (!references.has(id)) return new Response(null, { status: 404 });
  let item = cache.get(id);
  if (!item || item.expiry <= Date.now()) {
    if ((retry.get(id) || 0) > Date.now())
      return new Response(null, { status: 404 });
    let request = active.get(id);
    if (!request) {
      request = load(id).finally(() => active.delete(id));
      active.set(id, request);
    }
    item = (await request) || undefined;
  }
  if (!item)
    return new Response(null, {
      status: 404,
      headers: { "Cache-Control": "public, max-age=120" },
    });
  const ttl = Math.max(0, Math.floor((item.expiry - Date.now()) / 1000));
  return new Response(item.bytes, {
    headers: {
      "Content-Type": item.type,
      "Cache-Control": ttl
        ? "public, max-age=" + Math.min(ttl, 3600) + ", s-maxage=" + ttl
        : "no-store",
      "Content-Security-Policy":
        "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
      "X-Content-Type-Options": "nosniff",
      "Cross-Origin-Resource-Policy": "same-origin",
    },
  });
}
