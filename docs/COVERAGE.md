# Data coverage and operating limits

## What ships

The open directory uses every matched equity in the configured source files, with no capitalization threshold. The [coverage endpoint](http://127.0.0.1:3000/api/v1/coverage) reports current counts, missing venues, stale files, issuer countries, SME series and logo checks. A nonzero count never guarantees complete coverage. The snapshot in [coverage-snapshot.md](coverage-snapshot.md) was generated from the running local database. An issuer can contribute to several exchange totals. Country totals count each issuer once using the supplied metadata, including an unknown bucket.

- [FinanceDatabase](https://github.com/JerBouma/FinanceDatabase) provides active equity reference files, issuer domains, classification and identifiers. See [MIT notice](FinanceDatabase-LICENSE.txt).
- [Stocky](https://github.com/rehanhaider/stocky) provides additional NSE and BSE equity identifiers and symbol aliases. See [GPL notice](Stocky-LICENSE.md). The matching NSE SM and ST series produce SME tags. BSE SME status and complete SME coverage cannot be determined from these files. Snapshot dates can differ from the current trading day.
- [Wikidata](https://www.wikidata.org/wiki/Wikidata:Licensing) provides additional ticker statements and reported parent and brand relationships under CC0. Parent matching requires an unambiguous LEI. Ended or deprecated relationships are skipped when identified. Community claims can lag corporate events. Check the linked source before relying on them.
- [TWSE](https://data.gov.tw/dataset/11549) and [TPEx](https://data.gov.tw/dataset/11371) provide daily exchange files under the [Taiwan Government Open Data License](https://data.gov.tw/license). Issuer sources are [TWSE](https://openapi.twse.com.tw/v1/opendata/t187ap03_L) and [TPEx](https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O). Estimated caps use issued ordinary shares where the issue type and preference share fields allow it. Daily prices and change are taken from the exchange. End-of-day points accumulate as new closes arrive. A TWSE monthly chart requires a matching exchange, ticker, date and last close. Daily FX uses [Frankfurter](https://frankfurter.dev/). Daily FX and quotes are marked stale after four days. Other venues in directory mode have no prices.
- The demo resolves logos using the site metadata in [demo-sites.json](../data/demo-sites.json), the [India API](https://api.dharun.dev/docs/logos), [SharePerks](https://company-logo.shareperks.in/), official sites and [Icon Horse](https://icon.horse/). The [REDMI wordmark](https://commons.wikimedia.org/wiki/File:REDMI_logo.svg) comes from Xiaomi via Wikimedia Commons. Only known identifiers are accepted. The server validates the image, rejects provider fallback tiles and checks the result category on symbol lookups. A browser uses initials when no validated image is available. The local directory's background job can also resolve Indian listings by ISIN, including listings without a website. Directory coverage figures count the stored, verified images and exclude on-demand demo requests.
- [Logo API](https://logoapi.sh/terms) supplies domain images for the app. Only eligible source domains are submitted. Responses must permit caching, pass SVG and image checks and omit generated fallbacks. Images expire after 24 hours and are rechecked. A verified image means a validated provider image for a known website, without a guarantee of trademark ownership or issuer endorsement. Missing domains, ambiguous matches, rate limits and invalid responses leave initials. The single server processes small batches, uses retry backoff and stops requesting images on rate limit responses. Set LOGO_SYNC=0 to disable retrieval.
- The running server checks directory state every 15 minutes and refreshes open snapshots daily. To refresh manually run npm run directory:sync. Stale or missing files are reported, and incomplete refreshes skip removal of old listings. Directory writes use a database transaction. Imports use issuer identifiers, Indian ISIN issuer codes and cross-listing metadata. Incomplete or conflicting identifiers can leave duplicate or unlinked records. The source data and local database are excluded from the source archive.

## Optional simulator

The test catalog has 41 simulated companies, 43 listings, 20 brand records including a private brand, 25 display currencies and 57 exchange entries. The 41 companies are a test universe. Synthetic prices, index levels, FX and outstanding shares can change even during a closed session. The clock uses the exchange's local timezone independently of the simulator. Market-cap weights only cover the eligible issuers in the selected group.

Brand mappings are individually sourced in [brands.json](../data/brands.json). The ownership trail runs from brand through intermediate entities to the listed parent. Entries include [Trent](https://trentlimited.com/pages/fashion-lifestyle), [Titan](https://www.titancompany.in/our-brands/tanishq), [Microsoft](https://www.microsoft.com/investor/reports/ar25/), [Meta](https://www.sec.gov/Archives/edgar/data/1326801/000162828026003942/meta-20251231.htm), [BMW](https://www.bmwgroup.com/en/company/brands-products.html) and [LEGO](https://www.lego.com/en-us/aboutus/lego-group). Recheck the underlying filing and ownership chain after corporate events. The directory only displays the relationships explicitly supplied to it. The [industry records](../data/reports.json) are separate published business metrics from [IDC](https://www.idc.com/tech-market-trends/smartphone-market-share/quarterly-market-share/), including Q2 2025 comparatives released in the Q2 2026 report. Source pages can change.

## Provider review

No exchange entitlement, pricing agreement or external redistribution right is bundled. No vendor-specific feed is enabled by default. The following are vendor references for procurement, checked 2026-12-30.

| Service | Published capabilities and limits | Tickline status |
| --- | --- | --- |
| [Finnhub](https://finnhub.io/pricing-stock-api-market-data) | US quote and WebSocket plans with different symbol limits. Some international markets only have end-of-day access. Confirm commercial terms with [enterprise sales](https://finnhub.io/pricing-startups-and-enterprise). | Disabled |
| [Twelve Data](https://twelvedata.com/pricing-business) | Business plans distinguish external display and distribution. REST and WebSocket credits differ. Exchange approvals and add-ons may apply. | Disabled |
| [Alpha Vantage](https://www.alphavantage.co/documentation/) | REST data with specific delayed and real-time US entitlements. Review [premium pricing](https://www.alphavantage.co/premium/) and obtain commercial terms separately. No native streaming assumed. | Disabled |
| Tickline Simulator | Local formulas, changing every 2.5 seconds, no market connection. | Optional |
| Approved HTTPS gateway | Requires an operator-provided normalized service or a custom implementation of the Provider interface. Uses batch polling and downstream WebSockets. | Only configured exchanges and features |

Check plan price, MIC, available instruments, timestamp delay, batch size, quota weights, streaming authorization, historical data, FX, shares, exchange attribution, cache retention and display or redistribution terms against the signed agreement. Do this before marking an entry approved. The configuration flag records operator approval. It cannot validate a legal agreement. A raw key for a named provider cannot be used as a gateway.

## Connecting a feed

Set DATABASE_URL to a clean PostgreSQL schema. Set DATA_MODE to live or delayed. Set FEEDS to a JSON array using the example below as the shape. The example intentionally fails approval. Keep the bearer token in the named server environment variable. Give each upstream a unique name.

```json
[{
  "name":"Example gateway",
  "mode":"delayed",
  "url":"https://feed.example.org/v1",
  "keyEnv":"MY_FEED_TOKEN",
  "exchanges":["NSE","BSE"],
  "rpm":20,
  "limit":30,
  "features":["directory","quotes","fx"],
  "reviewedAt":"2026-12-30",
  "approved":false
}]
```

Live mode prefers a healthy live route for the exchange, then an approved delayed route. Delayed mode excludes live routes. Use separate entries for distinct latency tiers. Configure rpm conservatively for weighted endpoints. The gateway is polled with at most 100 IDs per batch and no more than the configured limit. Provider-specific socket support can be added through the Provider contract. Neither built-in adapter requires a vendor WebSocket. Only downstream sockets are active in the supplied implementation.

| Gateway GET path | Required behavior |
| --- | --- |
| /directory?cursor= | Return a delta object with cursor, more, companies, removed, brands and removedBrands. The first cursor is empty. Supply complete replacement metadata and the full array of active listings for each changed issuer. The first listing is primary. Use at most 1,000 issuers per page. |
| /quotes?ids= | Return an array of quote objects for the comma-separated listing IDs. |
| /fx | Return an array of base, quote, rate and updated records. A rate is units of quote currency per one base currency. |
| /companies/:id | Return one issuer for the metadata and shares methods. |
| /search?q= | Return a company array for adapter-level discovery. Interactive searches run on the locally synchronized index. |

See [providers.ts](../server/providers.ts) for the validated wire schema. Company, listing and brand structures follow the JSON seeds without the seed price block. Use stable unique issuer and security IDs across all routes. Match the venue codes in [exchanges.json](../data/exchanges.json) and canonical industries in [taxonomy.json](../data/taxonomy.json). Resolve corporate identities upstream. Name matching alone is insufficient to identify a merger. Deliver removals as objects with id and optional successorId. Send acquired brands with their original ID, new verified hierarchy and effective parent. Withdraw invalid brand IDs through removedBrands.

```json
{
  "listingId":"XNSE-EXAMPLE",
  "last":"108.50",
  "previous":"106.25",
  "high":"109.10",
  "low":"104.80",
  "volume":"150000",
  "updated":1798600000000,
  "history":[106.25,105.8,108.5],
  "historyTimes":[1798599400000,1798599700000,1798600000000]
}
```

This quote illustrates the contract using simulated values. The gateway owns timestamp accuracy, corporate-action timing and verification of quote units. Money and ratios are decimal strings. Use ISO codes for currencies. Set unit to GBp only for prices in pence with GBP as the currency. The receipt ratio is underlying shares per receipt. For splits, consolidations, buybacks or issuances, deliver the updated issuer-level share count, effective date and reporting source with an adjusted prior close. For incompatible share classes, supply verified issuerCap in native major currency or leave issuer shares null. Only one eligible listing per issuer contributes to an aggregate. An exchange filter can select a secondary listing. Missing or invalid valuations are excluded.

The optional historyTimes array provides one strictly increasing Unix timestamp in milliseconds per price, ending at or before updated. The chart shows exchange-local times when available and point numbers otherwise. Simulator charts use a synthetic five-minute series ending with the latest simulated tick, independent of exchange hours.

## Freshness and scale

- A live quote older than 60 seconds or a delayed quote older than 20 minutes is marked stale. The delayed threshold assumes a feed with approximately 15 minutes of delay. A restored quote is marked cached until replaced. Old FX is retained with a stale warning after an hour. Missing conversion paths return unavailable.
- Visible or open securities use reference-counted subscriptions up to 30 per connection. Background batches rotate through the directory. Non-mock sync runs every 15 minutes, FX every five minutes and persistent cache flushes every 15 seconds. A large directory can require substantially more quota or a bulk snapshot provider to maintain useful coverage. The UI reports eligible and stale counts.
- Search scans normalized terms across the active directory and provides a fuzzy fallback for unmatched names. Database ingestion and hydration are paged. The complete active directory and latest quotes reside in process memory. Test representative traffic and feed throughput before deploying at scale.
- Only data returned by authorized upstream services is discoverable in provider modes. There is no automatic web crawling or unsourced inference of corporate actions. Open daily prices are limited to the two Taiwan exchanges. The app reports unsupported or unavailable coverage for missing routes.

## Trading calendars

[Exchange schedules](../server/calendar.ts) distinguish holidays, early closes, special openings, breaks and extended hours using IANA timezones. No schedule means Unknown. Where only regular hours are supplied the coverage view says so. The main India, US, London, Tokyo and Euronext Paris/Amsterdam calendars include 2026 and 2027 schedules. Other configured calendars have 2026 exceptions only. Data is a maintained snapshot with no emergency halt feed. Verify annual revisions, one-off trading sessions, closing auctions and venue-specific differences before relying on session badges. India uses a shared cash-equity calendar. The 2027 Diwali special timing is pending.

References include [NSE 2026](https://nsearchives.nseindia.com/content/circulars/CMTR71775.pdf), [NSE 2027](https://nsearchives.nseindia.com/content/circulars/CMTR78111.pdf), [Muhurat trading](https://archives.nseindia.com/content/circulars/CMTR76941.pdf), [January election closure](https://nsearchives.nseindia.com/content/circulars/CMTR72260.pdf), [NYSE](https://www.nyse.com/trade/hours-calendars), [Nasdaq](https://www.nasdaq.com/market-activity/stock-market-holiday-schedule), [JPX](https://www.jpx.co.jp/english/corporate/about-jpx/calendar/), [LSE](https://www.londonstockexchange.com/en/resources/markets-products/business-days), [Euronext](https://www.euronext.com/en/trading/trading-hours-holidays), [HKEX](https://www.hkex.com.hk/-/media/HKEX-Market/Services/Circulars-and-Notices/Participant-and-Members-Circulars/SEHK/2025/ce_SEHK_CT_075_2025.pdf), [Xetra](https://live.deutsche-boerse.com/en/handeln/trading-calendar) and [KRX](https://kind.krx.co.kr/external/2026/12/17/000119/20261216003059/99303.htm).
