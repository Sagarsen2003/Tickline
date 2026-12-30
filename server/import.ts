import { db, initExchanges } from "./database";
import {
  downloadSources,
  readDirectory,
  openName,
  relationships,
} from "./open-directory";
import exchanges from "../data/exchanges.json";
import brands from "../data/brands.json";
import reports from "../data/reports.json";
import fixtures from "../data/companies.json";
import { existsSync } from "node:fs";

if (!db) throw Error("Set DATABASE_URL for the directory");
if (await db.syncCursor.findUnique({ where: { provider: "seed" } }))
  throw Error("Use a database separate from the simulator");
await initExchanges();
const status = process.argv.includes("--cached")
  ? { stale: [], failed: [] }
  : await downloadSources();
if (
  !existsSync(".cache/open") ||
  (!existsSync(".cache/stocky.db") && process.argv.includes("--cached"))
)
  throw Error("Incomplete directory download");
const companies = readDirectory();
if (!companies.length) throw Error("Empty directory");
const venues = new Map(exchanges.map((e) => [e.code, e]));
const owners = new Map<string, string>();
const listings = companies.flatMap((c) =>
  c.listings.map((l, i) => {
    const ex = venues.get(l.exchange)!;
    owners.set(l.exchange + ":" + l.symbol, c.id);
    return {
      ...l,
      companyId: c.id,
      mic: ex.mic,
      timezone: ex.timezone,
      primary: i === 0,
    };
  }),
);
// Resolve the existing curated relationships through qualified symbols only.
const parent = new Map(
  fixtures.map((c) => {
    const l = c.listings[0];
    return [c.id, owners.get(l.exchange + ":" + l.symbol)];
  }),
);
const ownership = relationships(companies, brands);
const checked = new Date();
await db.$transaction(
  async (tx) => {
    if (
      !(
        await tx.$queryRaw<
          { locked: boolean }[]
        >`SELECT pg_try_advisory_xact_lock(43915910) AS locked`
      )[0].locked
    )
      throw Error("Another sync is active");
    await tx.$executeRaw`CREATE TEMP TABLE imported_ids (id text PRIMARY KEY) ON COMMIT DROP`;
    for (let i = 0; i < companies.length; i += 1000) {
      const rows = JSON.stringify(
        companies
          .slice(i, i + 1000)
          .map((c) => ({ ...c, listings: undefined })),
      );
      await tx.$executeRaw`
 INSERT INTO "Company" (id,"displayName","legalName",country,region,sector,industry,description,website,aliases,lei,cik,source,"sharesOutstanding","sharesAsOf","sharesSource")
 SELECT id,name,"legalName",country,region,sector,industry,description,website,aliases,lei,cik,source,shares,"sharesAsOf","sharesSource"
 FROM jsonb_to_recordset(${rows}::jsonb) AS r(id text,name text,"legalName" text,country text,region text,sector text,industry text,description text,website text,aliases text[],lei text,cik text,source text,shares numeric,"sharesAsOf" timestamp,"sharesSource" text)
 ON CONFLICT (id) DO UPDATE SET "displayName"=EXCLUDED."displayName","legalName"=EXCLUDED."legalName",
 country=EXCLUDED.country,region=EXCLUDED.region,sector=EXCLUDED.sector,industry=EXCLUDED.industry,
 aliases=EXCLUDED.aliases,lei=EXCLUDED.lei,cik=EXCLUDED.cik,active=true,"sharesOutstanding"=EXCLUDED."sharesOutstanding","sharesAsOf"=EXCLUDED."sharesAsOf","sharesSource"=EXCLUDED."sharesSource",
 "logoUrl"=CASE WHEN "Company".website IS NOT DISTINCT FROM EXCLUDED.website THEN "Company"."logoUrl" END,
 "logoVerifiedAt"=CASE WHEN "Company".website IS NOT DISTINCT FROM EXCLUDED.website THEN "Company"."logoVerifiedAt" END,
 "logoBytes"=CASE WHEN "Company".website IS NOT DISTINCT FROM EXCLUDED.website THEN "Company"."logoBytes" END,
 "logoNextAttempt"=CASE WHEN "Company".website IS NOT DISTINCT FROM EXCLUDED.website THEN "Company"."logoNextAttempt" END, website=EXCLUDED.website
 WHERE "Company".source=${openName} AND ("Company"."displayName","Company"."legalName","Company".country,"Company".region,"Company".sector,"Company".industry,"Company".aliases,"Company".lei,"Company".cik,"Company".active,"Company".website,"Company"."sharesOutstanding","Company"."sharesAsOf") IS DISTINCT FROM (EXCLUDED."displayName",EXCLUDED."legalName",EXCLUDED.country,EXCLUDED.region,EXCLUDED.sector,EXCLUDED.industry,EXCLUDED.aliases,EXCLUDED.lei,EXCLUDED.cik,true,EXCLUDED.website,EXCLUDED."sharesOutstanding",EXCLUDED."sharesAsOf")`;
    }
    // Retire cached prices when a symbol is reused for a different issuer.
    for (let i = 0; i < listings.length; i += 1000) {
      const rows = JSON.stringify(listings.slice(i, i + 1000));
      await tx.$executeRaw`DELETE FROM "Quote" q USING "Listing" l, jsonb_to_recordset(${rows}::jsonb) AS r(id text,"companyId" text)
 WHERE q."listingId"=l.id AND l.id=r.id AND l."companyId"<>r."companyId"`;
      await tx.$executeRaw`INSERT INTO imported_ids SELECT value->>'id' FROM jsonb_array_elements(${rows}::jsonb)`;
      await tx.$executeRaw`
 INSERT INTO "Listing" (id,"companyId",ticker,"providerSymbol",exchange,"exchangeMic","nativeCurrency","quoteUnit",timezone,"isPrimaryListing","shareClass",isin,segment,source)
 SELECT id,"companyId",ticker,symbol,exchange,mic,currency,unit,timezone,"primary","shareClass",isin,segment,source
 FROM jsonb_to_recordset(${rows}::jsonb) AS r(id text,"companyId" text,ticker text,symbol text,exchange text,mic text,currency text,unit text,timezone text,"primary" boolean,"shareClass" text,isin text,segment text,source text)
 ON CONFLICT (id) DO UPDATE SET "companyId"=EXCLUDED."companyId",ticker=EXCLUDED.ticker,"providerSymbol"=EXCLUDED."providerSymbol","nativeCurrency"=EXCLUDED."nativeCurrency","quoteUnit"=EXCLUDED."quoteUnit","isPrimaryListing"=EXCLUDED."isPrimaryListing",isin=EXCLUDED.isin,segment=EXCLUDED.segment,source=EXCLUDED.source,active=true
 WHERE ("Listing"."companyId","Listing".ticker,"Listing"."providerSymbol","Listing"."nativeCurrency","Listing"."quoteUnit","Listing"."isPrimaryListing","Listing".isin,"Listing".segment,"Listing".source,"Listing".active) IS DISTINCT FROM (EXCLUDED."companyId",EXCLUDED.ticker,EXCLUDED."providerSymbol",EXCLUDED."nativeCurrency",EXCLUDED."quoteUnit",EXCLUDED."isPrimaryListing",EXCLUDED.isin,EXCLUDED.segment,EXCLUDED.source,true)`;
    }
    if (!status.failed.length && !status.stale.length) {
      await tx.$executeRaw`UPDATE "Listing" SET active=false WHERE active AND source IN ('Stocky','FinanceDatabase','FinanceDatabase + Stocky','Wikidata','TWSE','TPEx','TWSE + FinanceDatabase','TPEx + FinanceDatabase') AND NOT EXISTS (SELECT 1 FROM imported_ids WHERE imported_ids.id="Listing".id)`;
    }
    await tx.$executeRaw`UPDATE "Company" SET active=false WHERE active AND source=${openName} AND NOT EXISTS (SELECT 1 FROM "Listing" WHERE "companyId"="Company".id AND active)`;
    for (const b of brands) {
      const id = b.parentCompanyId ? parent.get(b.parentCompanyId) : null;
      if (b.parentCompanyId && !id) continue;
      const old = await tx.brand.findUnique({
        where: { id: b.id },
        select: { website: true },
      });
      const data = {
        ...b,
        website: b.website || null,
        ...(old && old.website !== (b.website || null)
          ? {
              logoUrl: null,
              logoBytes: null,
              logoVerifiedAt: null,
              logoNextAttempt: null,
            }
          : {}),
        parentCompanyId: id,
        verifiedAt: new Date(b.verifiedAt),
      };
      await tx.brand.upsert({
        where: { id: b.id },
        create: data,
        update: data,
      });
    }
    if (
      ownership.length &&
      !status.failed
        .concat(status.stale)
        .some((s) => /ownership|brand-ids/.test(s))
    ) {
      const data = JSON.stringify(ownership);
      await tx.$executeRaw`INSERT INTO "Brand" (id,"brandName","parentCompanyId",relationship,category,"sourceUrl",hierarchy,website,"verifiedAt")
 SELECT id,"brandName","parentCompanyId",relationship,category,"sourceUrl",hierarchy,website,${checked}
 FROM jsonb_to_recordset(${data}::jsonb) AS r(id text,"brandName" text,"parentCompanyId" text,relationship text,category text,"sourceUrl" text,hierarchy text[],website text)
 ON CONFLICT (id) DO UPDATE SET "brandName"=EXCLUDED."brandName","parentCompanyId"=EXCLUDED."parentCompanyId",relationship=EXCLUDED.relationship,category=EXCLUDED.category,"verifiedAt"=EXCLUDED."verifiedAt",
 "logoUrl"=CASE WHEN "Brand".website IS NOT DISTINCT FROM EXCLUDED.website THEN "Brand"."logoUrl" END,
 "logoVerifiedAt"=CASE WHEN "Brand".website IS NOT DISTINCT FROM EXCLUDED.website THEN "Brand"."logoVerifiedAt" END,
 "logoBytes"=CASE WHEN "Brand".website IS NOT DISTINCT FROM EXCLUDED.website THEN "Brand"."logoBytes" END,
 "logoNextAttempt"=CASE WHEN "Brand".website IS NOT DISTINCT FROM EXCLUDED.website THEN "Brand"."logoNextAttempt" END,website=EXCLUDED.website`;
      await tx.$executeRaw`DELETE FROM "Brand" WHERE id LIKE 'wd-Q%' AND id NOT IN (SELECT value->>'id' FROM jsonb_array_elements(${data}::jsonb))`;
    }
    for (const r of reports) {
      const companyId = parent.get(r.companyId);
      if (!companyId) continue;
      const data = {
        ...r,
        companyId,
        periodStart: new Date(r.periodStart),
        periodEnd: new Date(r.periodEnd),
        publishedAt: new Date(r.publishedAt),
        verifiedAt: new Date(r.verifiedAt),
      };
      await tx.industryShare.upsert({
        where: { id: r.id },
        create: data,
        update: data,
      });
    }
    const cursor = JSON.stringify(status);
    await tx.syncCursor.upsert({
      where: { provider: openName },
      create: { provider: openName, cursor, updatedAt: checked },
      update: { cursor, updatedAt: checked },
    });
  },
  { timeout: 300000 },
);
console.log({
  companies: companies.length,
  listings: listings.length,
  ownership: ownership.length,
  checked,
  ...status,
});
await db.$disconnect();
