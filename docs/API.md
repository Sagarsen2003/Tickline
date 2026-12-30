# Tickline API v1

The [public demo](https://tickline-sagar.vercel.app/api/v1/health) serves simulated JSON snapshots by HTTP. The WebSocket and database-backed image routes are available on the self-hosted server.

All routes are relative to `/api/v1`. REST uses GET and JSON. Queries accept URL-encoded parameters once each. JSON responses are uncached by HTTP intermediaries. Validated image routes allow time-limited private caching. The browser and server maintain their own caches.

| Route | Query and response |
| --- | --- |
| /health | Mode, issuer count, unique subscriptions, provider capabilities, health and cumulative request counts |
| /overview | Markets, sectors, industries, currencies and published report rows for dashboard initialization |
| /coverage | Unique issuer totals by country, listing and issuer totals per exchange, SME flags, company and brand image coverage, unsupported exchanges, import time and source failures |
| /brands | Optional q, page and limit. Returns matching relationships with parent and logo fields |
| /marks/:id | Known demo company and brand images only. The server validates provider results and returns 404 when no suitable image exists. |
| /logos/:kind/:id | Use the exact versioned logoUrl supplied in the JSON. Returns a validated SVG or 404 for missing or expired images |
| /search | Required q, optional region, currency, page and limit. Returns brand and company pairs. A private brand has a null company. |
| /companies | Paginated peer snapshot with the filters below |
| /companies/:id | Optional currency and listing ID. Returns company, exchange clock, listing coverage, brands, reports and up to 100 leading sector rows including the issuer when eligible. |
| /companies/:id/brands | Mapping records with relationship, hierarchy, verification date and source |
| /quotes | Comma-separated symbols, up to 30. Use exchange-qualified listing IDs to avoid ambiguous ticker matches. Optional currency. |
| /sectors | IDs, sector labels and issuer counts |
| /sectors/:id/peers | Same parameters as companies, restricted to the sector in the path |
| /market-cap-share | Same snapshot as companies, including aggregate coverage |
| /industry-share | Optional company, period, geography, sector and metric filters |
| /fx-rates | Separate currency legs with provider, rate, timestamp and stale flag |
| /exchanges and /exchanges/status | MIC, region, timezone, local wall time, session, calendar and provider coverage |

## Filtering and order

- region accepts Combined, India only or Global only. Additional filters are continent, country, exchange, sector, industry, segment (SME), native, status and availability. Use values returned by overview. Availability refers to quote freshness.
- currency defaults to INR. min and max are whole amounts of normalized market cap in the selected currency.
- page starts at 1. limit is 1–100 and defaults to 8 for comparisons and 10 for search.
- The open directory uses eod for daily closes. updated represents a trading date at UTC midnight. Check freshness, coverage and provider before presenting prices. A listing without a feed returns null. TWSE chart history loads asynchronously when requested.
- sort accepts cap, weight, price, pct, volume or name. dir accepts asc or desc. Price sorting uses native quotes. The default is cap descending.
- Supply the returned order UUID on later requests to retain order across pages and quote changes. Omit it to re-sort. Tokens are in memory and may expire after an hour or under cache pressure.
- rows contain company metadata, the selected listing, quote, change, pct, cap, weight, coverage, fxStatus and freshness. Monetary inputs and cap are decimal strings. Timestamps are Unix milliseconds. Missing values are null. Dates without times are ISO calendar dates.
- sum and eligible cover the entire matched population. total includes issuers with missing prices or capitalization. top contains at most 30 issuers for visualization. A weight of 12.5 means 12.5% of eligible tracked peer capitalization. The detail view uses the issuer's whole sector and the primary listing as the weight denominator.

```sh
curl "http://127.0.0.1:3000/api/v1/search?q=Jio"
curl "http://127.0.0.1:3000/api/v1/quotes?symbols=XNAS-AAPL,RELIANCE.NS"
curl "http://127.0.0.1:3000/api/v1/market-cap-share?currency=USD&sector=Technology&limit=5"
```

Errors have the shape `{"error":{"code":400,"message":"Invalid parameters"}}`. Codes include 400 for invalid input, 403 for disallowed origins, 404 for missing resources, 405 for methods, 429 for request quota and 500 for internal failures. A known security without a quote returns freshness Unavailable. The server caps combined HTTP requests and socket handshakes at 240 per remote socket IP per minute.

## WebSocket

Use `ws://127.0.0.1:3000/api/v1/ws` in development and the same path over WSS in production. Subscription keys are listing IDs from the REST response. Subscriptions are additive and idempotent.

```json
{"type":"subscribe","symbols":["XNAS-AAPL","XNSE-RELIANCE"]}
{"type":"unsubscribe","symbols":["XNSE-RELIANCE"]}
```

The server acknowledges both with type subscribed and the remaining symbols. Frames of type quotes contain a quotes array with listingId, last, previous, high, low, volume, updated, history, mode and provider. The client invalidates the active REST comparison on newer updates so it always receives a server-calculated denominator. The server checks new ticks every 750 ms and pings clients every 12 seconds. Unknown IDs, invalid frames, more than 30 symbols or excessive message rates close the connection. The UI reconnects with exponential backoff and jitter. Snapshot polling continues at a shorter interval when disconnected.
