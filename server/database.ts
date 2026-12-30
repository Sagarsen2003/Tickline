import { db } from "./store";
import exchanges from "../data/exchanges.json";
import { calendars } from "./calendar";
import type { Brand, Company, Mode, Quote, Rate, Report } from "../lib/types";
import type { Delta } from "./providers";
import { logoPath } from "./logos";
export { db };
export async function initExchanges() {
  if (!db) return;
  for (const e of exchanges) {
    const data = {
      ...e,
      tradingCalendar: calendars[e.code] || {},
      supportedSessions: calendars[e.code]
        ? [
            "Open",
            "Closed",
            "Holiday",
            ...(calendars[e.code].pre ? ["Pre-Market"] : []),
            ...(calendars[e.code].post ? ["After-Hours"] : []),
          ]
        : [],
    };
    await db.exchange.upsert({
      where: { code: e.code },
      create: data,
      update: data,
    });
  }
}
export async function applyDelta(name: string, d: Delta) {
  if (!db) return;
  await db.$transaction(
    async (tx) => {
      for (const { id, successorId } of d.removed) {
        await tx.company.updateMany({
          where: { id },
          data: { active: false, successorId },
        });
        await tx.listing.updateMany({
          where: { companyId: id },
          data: { active: false },
        });
      }
      for (const c of d.companies) {
        // A replacement share count and the previous pre-action price cannot be combined.
        const old = await tx.company.findUnique({
          where: { id: c.id },
          select: { sharesOutstanding: true, sharesAsOf: true, website: true },
        });
        if (
          old &&
          (old.sharesOutstanding?.toFixed() !== c.shares ||
            old.sharesAsOf?.toISOString().slice(0, 10) !== c.sharesAsOf)
        ) {
          await tx.quote.deleteMany({
            where: { listing: { companyId: c.id } },
          });
        }
        const data = {
          id: c.id,
          displayName: c.name,
          legalName: c.legalName,
          country: c.country,
          region: c.region,
          sector: c.sector,
          industry: c.industry,
          description: c.description,
          aliases: c.aliases,
          website: c.website,
          lei: c.lei,
          cik: c.cik,
          source: name,
          ...(old && c.website !== undefined && old.website !== c.website
            ? {
                logoBytes: null,
                logoUrl: null,
                logoVerifiedAt: null,
                logoNextAttempt: null,
              }
            : {}),
          sharesOutstanding: c.shares,
          sharesAsOf: c.sharesAsOf ? new Date(c.sharesAsOf) : null,
          sharesSource: c.sharesSource,
          active: true,
          successorId: null,
        };
        await tx.company.upsert({
          where: { id: c.id },
          create: data,
          update: data,
        });
        await tx.listing.updateMany({
          where: { companyId: c.id, source: name },
          data: { active: false },
        });
        for (const [i, l] of c.listings.entries()) {
          const ex = exchanges.find((e) => e.code === l.exchange)!;
          const listing = {
            id: l.id,
            companyId: c.id,
            ticker: l.ticker,
            providerSymbol: l.symbol,
            exchange: l.exchange,
            exchangeMic: ex.mic,
            nativeCurrency: l.currency,
            quoteUnit: l.unit,
            timezone: ex.timezone,
            isPrimaryListing: i === 0,
            shareClass: l.shareClass,
            source: name,
            isin: l.isin,
            segment: l.segment,
            depositaryReceiptRatio: l.ratio,
            active: true,
          };
          await tx.listing.upsert({
            where: { id: l.id },
            create: listing,
            update: listing,
          });
        }
      }
      for (const b of d.brands) {
        const old = await tx.brand.findUnique({
          where: { id: b.id },
          select: { website: true },
        });
        const data = {
          ...b,
          ...(old && b.website !== undefined && b.website !== old.website
            ? {
                logoBytes: null,
                logoVerifiedAt: null,
                logoUrl: null,
                logoNextAttempt: null,
              }
            : {}),
          verifiedAt: new Date(b.verifiedAt),
        };
        await tx.brand.upsert({
          where: { id: b.id },
          create: data,
          update: data,
        });
      }
      if (d.removedBrands.length)
        await tx.brand.deleteMany({ where: { id: { in: d.removedBrands } } });
      await tx.syncCursor.upsert({
        where: { provider: name },
        create: { provider: name, cursor: d.cursor },
        update: { cursor: d.cursor },
      });
    },
    { timeout: 120000 },
  );
}
export async function hydrate() {
  if (!db) throw Error("A PostgreSQL database is required");
  const companies: Company[] = [],
    quotes: Quote[] = [];
  let last = "";
  for (;;) {
    const batch = await db.company.findMany({
      omit: { logoBytes: true },
      where: { active: true, id: { gt: last } },
      include: {
        listings: {
          where: { active: true },
          orderBy: { isPrimaryListing: "desc" },
          include: { quote: true },
        },
      },
      orderBy: { id: "asc" },
      take: 1000,
    });
    if (!batch.length) break;
    for (const c of batch) {
      last = c.id;
      if (!c.listings.length) continue;
      companies.push({
        id: c.id,
        name: c.displayName,
        legalName: c.legalName,
        description: c.description,
        website: c.website,
        lei: c.lei,
        cik: c.cik,
        source: c.source,
        logoUrl: logoPath("company", c.id, c.logoVerifiedAt),
        logoVerifiedAt: c.logoVerifiedAt?.toISOString(),
        logoSource: c.logoSource,
        country: c.country,
        region: c.region,
        industry: c.industry,
        sector: c.sector,
        aliases: c.aliases,
        shares: c.sharesOutstanding?.toFixed() || null,
        sharesAsOf: c.sharesAsOf?.toISOString().slice(0, 10) || null,
        sharesSource: c.sharesSource,
        listings: c.listings.map((l) => ({
          id: l.id,
          ticker: l.ticker,
          exchange: l.exchange,
          currency: l.nativeCurrency,
          symbol: l.providerSymbol,
          unit: l.quoteUnit,
          ratio: l.depositaryReceiptRatio?.toFixed() || "1",
          shareClass: l.shareClass || "Ordinary",
          isin: l.isin,
          segment: l.segment,
          source: l.source,
        })),
      });
      for (const l of c.listings) {
        const q = l.quote;
        if (q && q.currency === l.nativeCurrency)
          quotes.push({
            listingId: l.id,
            last: q.lastPrice.toFixed(),
            previous: q.previousClose.toFixed(),
            high: q.dayHigh.toFixed(),
            low: q.dayLow.toFixed(),
            volume: q.volume.toFixed(),
            issuerCap: q.marketCap?.toFixed(),
            provider: q.provider,
            mode: q.dataMode as Mode,
            updated: q.updatedAt.getTime(),
            // Older cache entries contain only the price array.
            ...(Array.isArray(q.history)
              ? { history: q.history as number[] }
              : (q.history as Pick<Quote, "history" | "historyTimes">)),
            cached: true,
          });
      }
    }
  }
  const brands: Brand[] = (
    await db.brand.findMany({ omit: { logoBytes: true } })
  ).map((b) => ({
    id: b.id,
    brandName: b.brandName,
    parentCompanyId: b.parentCompanyId,
    relationship: b.relationship,
    category: b.category,
    hierarchy: b.hierarchy,
    sourceUrl: b.sourceUrl,
    website: b.website,
    logoUrl: logoPath("brand", b.id, b.logoVerifiedAt),
    logoVerifiedAt: b.logoVerifiedAt?.toISOString(),
    logoSource: b.logoSource,
    verifiedAt: b.verifiedAt.toISOString().slice(0, 10),
  }));
  const rates: Rate[] = (await db.fxRate.findMany()).map((r) => ({
    base: r.baseCurrency,
    quote: r.quoteCurrency,
    rate: r.rate.toFixed(),
    provider: r.provider,
    updated: r.updatedAt.getTime(),
  }));
  const reports: Report[] = (
    await db.industryShare.findMany({
      include: {
        company: { select: { displayName: true } },
        brand: { select: { brandName: true } },
      },
      orderBy: { periodEnd: "desc" },
    })
  ).map((r) => ({
    id: r.id,
    name: r.brand?.brandName || r.company?.displayName || "",
    companyId: r.companyId,
    brandId: r.brandId,
    sector: r.sector,
    metricLabel: r.metricLabel,
    metricDefinition: r.metricDefinition,
    geography: r.geography,
    sharePct: r.sharePct.toNumber(),
    periodLabel: r.periodLabel,
    periodStart: r.periodStart.toISOString().slice(0, 10),
    periodEnd: r.periodEnd.toISOString().slice(0, 10),
    sourceLabel: r.sourceLabel,
    sourceUrl: r.sourceUrl,
    publishedAt: r.publishedAt.toISOString().slice(0, 10),
    verifiedAt: r.verifiedAt.toISOString().slice(0, 10),
    status: r.status,
  }));
  return { companies, brands, quotes, rates, reports };
}
export async function cacheQuotes(
  quotes: Quote[],
  rates: Rate[],
  units: Map<string, string>,
) {
  const client = db;
  if (!client) return;
  const writes = quotes.map((q) => {
    const data = {
      listingId: q.listingId,
      lastPrice: q.last,
      previousClose: q.previous,
      dayHigh: q.high,
      dayLow: q.low,
      volume: q.volume,
      marketCap: q.issuerCap || null,
      currency: units.get(q.listingId)!,
      provider: q.provider,
      dataMode: q.mode,
      updatedAt: new Date(q.updated),
      receivedAt: new Date(),
      history: q.historyTimes
        ? { history: q.history, historyTimes: q.historyTimes }
        : q.history,
    };
    return client.quote.upsert({
      where: { listingId: q.listingId },
      create: data,
      update: data,
    });
  });
  const fx = rates.map((r) => {
    const key = { baseCurrency: r.base, quoteCurrency: r.quote },
      data = {
        ...key,
        rate: r.rate,
        provider: r.provider,
        updatedAt: new Date(r.updated),
      };
    return client.fxRate.upsert({
      where: { baseCurrency_quoteCurrency: key },
      create: data,
      update: data,
    });
  });
  await client.$transaction([...writes, ...fx]);
}
