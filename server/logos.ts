import sharp from "sharp";
import { isIP } from "node:net";
import { db } from "./store";
import type { ServerResponse } from "node:http";
import { setTimeout as sleep } from "node:timers/promises";

const day = 86400000;
const priority = new Set<string>();
let running = false;
const blockedUntil = new Map<string, number>();
type Target = {
  id: string;
  website: string | null;
  isin?: string | null;
  logoAttempts: number;
  kind: "company" | "brand";
  name: string;
};
export function logoHost(site: string | null | undefined) {
  if (!site) return null;
  try {
    const u = new URL(site);
    const host = u.hostname.replace(/^www\./, "");
    if (
      !/^https?:$/.test(u.protocol) ||
      u.username ||
      u.password ||
      u.port ||
      isIP(host) ||
      host.length > 253 ||
      !/^(?:[a-z0-9][a-z0-9-]*\.)+[a-z]{2,}$/.test(host) ||
      /(?:^|\.)(?:facebook\.com|linkedin\.com|google\.com|wordpress\.com|wixsite\.com|godaddysites\.com|blogspot\.com|example\.com|local|invalid)$/.test(
        host,
      )
    )
      return null;
    return host;
  } catch {
    return null;
  }
}
export function logoPath(kind: string, id: string, verified: Date | null) {
  return verified && verified.getTime() > Date.now() - day
    ? "/api/v1/logos/" + kind + "/" + id + "?v=" + verified.getTime()
    : null;
}
export function prioritizeLogo(id: string) {
  if (db) priority.add(id);
}
export async function validateLogo(bytes: Buffer) {
  if (bytes.length < 75 || bytes.length > 1024 * 1024)
    throw Error("Invalid image size");
  const svg = bytes.toString("utf8");
  if (
    !/<svg[\s>]/i.test(svg) ||
    /<(?:script|foreignObject|iframe|object|embed|audio|video|text|animate|set)\b|<!ENTITY|<!DOCTYPE|\bon\w+\s*=|@import|\b(?:xlink:)?href\s*=\s*["'](?!#|data:image\/(?:png|jpeg|webp);base64,)|url\(\s*['"]?(?:https?:|\/\/)|placeholder|monogram/i.test(
      svg,
    )
  )
    throw Error("Unsupported logo");
  const image = sharp(bytes, { limitInputPixels: 16000000, failOn: "warning" });
  const meta = await image.metadata();
  if (
    meta.format !== "svg" ||
    !meta.width ||
    !meta.height ||
    Math.min(meta.width, meta.height) < 8 ||
    meta.width / meta.height > 24
  )
    throw Error("Not a usable logo");
  const stats = await image.stats();
  if (!stats.channels.some((ch) => ch.max > ch.min)) throw Error("Empty image");
}
async function retrieve(url: string) {
  const provider = new URL(url).hostname;
  if ((blockedUntil.get(provider) || 0) > Date.now())
    throw Error("Provider throttled");
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(9000),
  });
  if (response.status === 429)
    blockedUntil.set(
      provider,
      Date.now() +
        1000 * Math.max(60, Number(response.headers.get("retry-after")) || 60),
    );
  if (
    !response.ok ||
    (response.headers.has("x-logo-fallback") &&
      response.headers.get("x-logo-fallback") !== "favicon") ||
    !response.headers.get("content-type")?.startsWith("image/svg+xml") ||
    !response.body
  )
    throw Error("Missing image");
  const control = response.headers.get("cache-control") || "";
  const ttl = Number(control.match(/(?:^|,\s*)max-age=(\d+)/)?.[1]);
  if (!ttl || ttl < 86400 || /no-store|no-cache|private/.test(control))
    throw Error("No day cache allowed");
  const reader = response.body.getReader(),
    chunks: Uint8Array[] = [];
  let length = 0;
  for (;;) {
    const part = await reader.read();
    if (part.done) break;
    length += part.value.length;
    if (length > 1024 * 1024) {
      await reader.cancel();
      throw Error("Image too large");
    }
    chunks.push(part.value);
  }
  const bytes = Buffer.concat(chunks);
  await validateLogo(bytes);
  return { url, bytes };
}
type Notify = (
  kind: Target["kind"],
  id: string,
  path: string | null,
  verified: Date | null,
  source: string | null,
) => void;
async function resolve(t: Target, ambiguous: Set<string>, notify: Notify) {
  if (!db) return;
  const host = logoHost(t.website);
  let result;
  const urls: string[] = [];
  if (t.isin && /^INE[A-Z0-9]{4}01\d{3}$/.test(t.isin))
    urls.push(
      "https://company-logo.shareperks.in/logo/" + t.isin + "/icon.svg",
    );
  if (host && !ambiguous.has(host))
    urls.push("https://logoapi.sh/" + host + ".svg");
  for (const url of urls) {
    try {
      result = await retrieve(url);
      break;
    } catch {
      /* Try another verified identifier. */
    }
  }
  const verified = result ? new Date() : null;
  const fields = {
    logoUrl: result?.url || null,
    logoSource: result
      ? result.url.startsWith("https://company-logo.")
        ? "SharePerks · ISIN"
        : "Logo API · issuer domain"
      : null,
    logoVerifiedAt: verified,
    logoType: result ? "image/svg+xml" : null,
    logoBytes: result ? new Uint8Array(result.bytes) : null,
    logoAttempts: result ? 0 : t.logoAttempts + 1,
    logoNextAttempt: new Date(
      Date.now() +
        (result
          ? 23 * 3600000
          : Math.min(7 * day, 3600000 * 2 ** Math.min(8, t.logoAttempts))),
    ),
  };
  const where = { id: t.id, website: t.website };
  const saved =
    t.kind === "company"
      ? await db.company.updateMany({ where, data: fields })
      : await db.brand.updateMany({ where, data: fields });
  if (saved.count)
    notify(
      t.kind,
      t.id,
      logoPath(t.kind, t.id, verified),
      verified,
      fields.logoSource,
    );
}
export async function syncLogos(notify: Notify = () => {}) {
  if (!db || running || process.env.LOGO_SYNC === "0") return;
  running = true;
  try {
    const ambiguous = new Set<string>(),
      domains = new Set<string>();
    const companies = await db.company.findMany({
      where: { active: true, website: { not: null } },
      select: { website: true },
    });
    const brands = await db.brand.findMany({ select: { website: true } });
    for (const { website } of companies) {
      const host = logoHost(website);
      if (!host) continue;
      if (domains.has(host)) ambiguous.add(host);
      domains.add(host);
    }
    const ambiguousBrands = new Set<string>(domains);
    for (const { website } of brands) {
      const host = logoHost(website);
      if (!host) continue;
      if (domains.has(host)) {
        ambiguousBrands.add(host);
        ambiguous.add(host);
      }
      domains.add(host);
    }
    // Block ambiguous hosts instead of assigning the same icon to unrelated names.
    const issuerBlocks = new Set(ambiguous);
    const ready = await db.$queryRaw<Target[]>`
 SELECT 'brand' AS kind,id,website,"logoAttempts","brandName" AS name FROM "Brand" WHERE website IS NOT NULL AND ("logoNextAttempt" IS NULL OR "logoNextAttempt" <= NOW()) ORDER BY ("logoVerifiedAt" IS NOT NULL) DESC,"logoNextAttempt" NULLS FIRST,id LIMIT 15`;
    const wanted = Array.from(priority).slice(0, 20);
    wanted.forEach((id) => priority.delete(id));
    const work = await db.$queryRaw<Target[]>`
 SELECT 'company' AS kind,c.id,c.website,c."logoAttempts",c."displayName" AS name, s.isin
 FROM "Company" c LEFT JOIN LATERAL (SELECT isin FROM "Listing" WHERE active AND "companyId"=c.id AND exchange IN ('NSE','BSE') AND isin LIKE 'INE____01%' ORDER BY "isPrimaryListing" DESC LIMIT 1) s ON true WHERE c.active AND (c.website IS NOT NULL OR s.isin IS NOT NULL) AND (c."logoNextAttempt" IS NULL OR c."logoNextAttempt" <= NOW())
 ORDER BY (c.id=ANY(${wanted}::text[])) DESC, (c."logoVerifiedAt" IS NOT NULL) DESC, c."logoNextAttempt" NULLS FIRST,
 EXISTS(SELECT 1 FROM "Brand" b WHERE b."parentCompanyId"=c.id) DESC,
 (SELECT COUNT(*) FROM "Listing" l WHERE l."companyId"=c.id AND l.active) DESC, c.id LIMIT 45`;
    const queue = [
      ...work.filter((c) => wanted.includes(c.id)),
      ...ready,
      ...work.filter((c) => !wanted.includes(c.id)),
    ];
    for (let i = 0; i < queue.length; i += 3) {
      await Promise.all([
        sleep(4500),
        ...queue
          .slice(i, i + 3)
          .map((t) =>
            resolve(
              t,
              t.kind === "company" ? issuerBlocks : ambiguousBrands,
              notify,
            ),
          ),
      ]);
    }
  } catch (e) {
    console.warn("Logo sync deferred", e instanceof Error ? e.name : "");
  } finally {
    running = false;
  }
}
export async function sendLogo(
  res: ServerResponse,
  kind: string,
  id: string,
  version: string,
) {
  const missing = () => res.writeHead(404).end();
  if (!db) return missing();
  const select = { logoBytes: true, logoVerifiedAt: true, logoType: true };
  const record =
    kind === "brand"
      ? await db.brand.findUnique({ where: { id }, select })
      : await db.company.findFirst({ where: { id, active: true }, select });
  const ts = record?.logoVerifiedAt?.getTime();
  if (
    !record?.logoBytes ||
    !ts ||
    String(ts) !== version ||
    Date.now() - ts >= day
  )
    return missing();
  res.writeHead(200, {
    "Content-Type": "image/svg+xml",
    "Content-Security-Policy":
      "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox",
    "X-Content-Type-Options": "nosniff",
    "Cross-Origin-Resource-Policy": "same-origin",
    "Cache-Control":
      "private, max-age=" +
      Math.min(3600, Math.max(0, Math.floor((ts + day - Date.now()) / 1000))),
  });
  res.end(record.logoBytes);
}
