# Tickline

**[Open the live demo](https://tickline-sagar.vercel.app)** · [Screenshots](#screenshots) · [Run locally](#run-locally) · [API](docs/API.md)

Tickline is an interactive dashboard for Indian and global stocks. Search for a brand to find its listed parent, inspect a price chart, or compare companies by market capitalization and daily change.

[![Tickline desktop dashboard with index charts, stock comparisons, a market heatmap and market breadth](docs/screenshots/dashboard.png)](https://tickline-sagar.vercel.app)

> The public demo uses **41 sample companies and simulated prices**. It requires no login, broker account or API key. Company and brand relationships and the industry reports link to their sources. The larger PostgreSQL directory runs separately.

## Try the demo

1. Search for **Jio** to open Reliance Industries and switch between NSE and BSE.
2. Move the pointer across a chart, drag on a touchscreen, or focus a chart and use the arrow keys to inspect a price and time.
3. Open **Market explorer**, choose India and NSE, and compare companies within a sector.
4. Expand the heatmap to inspect individual stocks. Tile size tracks market capitalization and color tracks daily change.
5. Open **Industry share** to compare quarterly shipment figures and follow the source link.

## Screenshots

These screenshots were captured in Chrome on the [public Vercel deployment](https://tickline-sagar.vercel.app). Select an image to see it at full resolution.

| Company details and price inspection | Market heatmap in dark mode |
| --- | --- |
| [![Reliance Industries with a hovered chart price, daily range and brand relationships](docs/screenshots/chart.png)](docs/screenshots/chart.png) | [![Expanded market heatmap with stocks sized by market capitalization](docs/screenshots/heatmap.png)](docs/screenshots/heatmap.png) |

| NSE market explorer | Mobile dashboard |
| --- | --- |
| [![Market explorer filtered to India and NSE](docs/screenshots/explorer.png)](docs/screenshots/explorer.png) | <a href="docs/screenshots/mobile.png"><img src="docs/screenshots/mobile.png" alt="Tickline on a phone" width="185"></a> |

## Run locally

Use recent Node 24 LTS or Node 26 with npm. On Windows PowerShell, use `npm.cmd` and `npx.cmd` if script execution is disabled.

### Quick demo

```sh
npm ci
npm run dev:mock
```

Open [localhost on port 3000](http://127.0.0.1:3000). This mode uses the built-in simulator and supports WebSocket updates.

### Open directory

The open directory uses PostgreSQL, daily reference files, exchange closing prices where available and domain-based logo checks.

```sh
npm ci
# Copy .env.example to .env and set DATABASE_URL for an empty PostgreSQL database.
npx prisma db push
npm run directory:sync
npm run dev
```

Keep the server running for automatic refreshes. The first import downloads the open sources to the ignored .cache directory. For the existing Windows workspace, npm start and npm run dev can resume the previously initialized .cache/catalog-pg cluster on 127.0.0.1 port 55479. The script never creates a cluster or changes credentials. A fresh installation requires a PostgreSQL database. Keep .env and the data directory private.

Open [Tickline](http://127.0.0.1:3000). Start the server through these scripts so the custom HTTP and WebSocket handlers run alongside Next.js. Restart after changing files under `server/` or `data/`. Set `PORT` to use another port.

- Press Ctrl+K or Cmd+K and try Jio, Zudio, PlayStation, MSFT or LEGO. Use the arrow keys and Enter to open a match.
- Hover over an available chart, drag on a touchscreen, or focus a chart and use the arrow keys. Each point shows its price, change from the previous close and exchange-local time when available. In company details the headline price follows the crosshair. Move away or tap outside to restore the latest quote.
- Use Market explorer for coverage, SME tags, brands and issuer counts. The directory has no issuer-count cutoff. Region, sector, currency and theme are stored in local browser storage. Global only excludes India.
- Table prices use each listing's native quotation unit. The currency selector converts market capitalizations. Hover over a market cap for the full figure. L Cr means lakh crore, Cr means crore. B, M and T indicate billion, million and trillion.
- Re-sort with a column heading or the refresh button. The heatmap shows a subset by capitalization. Expand it to see up to 30 issuers. Select a row or tile for a detailed quote, listing selector, brands and source links.
- Explore markets by geography, venue and company attributes. Open Exchange coverage to inspect unavailable venues. Data coverage and exchange session are independent.
- Industry share uses [IDC's published Q2 2026 table and its prior-year comparison](https://www.idc.com/tech-market-trends/smartphone-market-share/quarterly-market-share/). The dataset includes three tracked vendors, so shares do not sum to 100%. Other company reports show Data unavailable. An isolated demo is available via npm run dev:mock. Its prices, shares, FX, volumes, indices and calculated capitalization figures are synthetic.

## Layout and data flow

```mermaid
flowchart LR
  A[Open directories, exchange files or configured feeds] --> B[Provider adapters and validation]
  B --> C[Issuer and brand directory]
  B --> D[Quote and FX caches]
  C <--> E[(PostgreSQL with Prisma)]
  D <--> E
  C --> F[Peer groups and decimal valuation]
  D --> F
  F --> G[REST snapshots]
  D --> H[WebSocket subscriptions]
  I[Exchange calendars and industry reports] --> G
  G --> J[Next.js with TanStack Query and Zustand]
  H --> J
  J -->|Visible listing IDs| H
```

- `app/` and `components/` contain the App Router UI, D3 charts and virtualized rows. `lib/` contains shared types, formatting, browser preferences and reconnection logic.
- `server/` contains the Node entry point, REST and socket handling, adapters, cache, directory, exchange calendars, valuation and persistence.
- `data/` contains exchange metadata, the industry taxonomy and mock fixtures. `prisma/schema.prisma` defines production storage. The fixture catalog is never automatically loaded by a licensed feed.
- [HTTP and WebSocket reference](docs/API.md) and [provider contract, data sources and limitations](docs/COVERAGE.md).

## PostgreSQL

The mock runtime uses the JSON files directly. To inspect the equivalent database, point DATABASE_URL at a separate **development** database and run `npm run db:setup`. This pushes the schema and seeds companies, listings, brands, reports and exchanges. Never seed a production database. Non-mock mode refuses a database carrying the development seed marker.

For an empty licensed deployment, set DATABASE_URL, review the generated DDL with `npx prisma migrate diff --from-empty --to-schema-datamodel prisma/schema.prisma --script` and apply the reviewed schema or use `npx prisma db push` on a new database. Use reviewed migrations and backups for subsequent changes. The production directory synchronizes from explicitly approved feeds. Populate IndustryShare with sourced records associated with those issuer IDs.

## Verification

```sh
npm run lint
npm run typecheck
npm test
npx playwright install chromium
npm run test:e2e
npm run build
npm start
```

Set CHROME_CHANNEL=chrome to use installed Chrome. Run the demo tests against a simulator. To test the open directory on a running server, set TEST_URL to its URL, set TEST_DIRECTORY=1 and run `npx playwright test tests/open.spec.ts`. The latter needs access to the external TWSE history endpoint. The Playwright configuration starts a development server unless TEST_URL points to a running instance. Use `npx tsx tests/scale.ts` for an isolated synthetic 100,123-issuer index, lookup and metadata comparison benchmark. This excludes provider latency, full-market valuation, concurrent traffic and database ingestion.

## Vercel demo

Import the repository as a Next.js project. The included `vercel.json` selects `npm run build:demo`. The public route handler creates a simulator and the browser refreshes the market snapshot every five seconds over HTTP. Keep personal credentials, database snapshots and broker data out of the deployment.

To preview the Vercel version locally, run `npm run build:demo` followed by `npx next start`. Use `node tests/capture-demo.mjs` with Playwright Chromium installed to refresh the screenshots from the live site. Set `TEST_URL` to capture a different simulator deployment.

## Containers and self-hosting

For the isolated test simulator set DATA_MODE=mock. For the open directory, copy .env.example to .env, set a strong POSTGRES_PASSWORD, and set DATABASE_URL using the host db and user/database tickline. URL-encode the password in the connection string.

```sh
docker compose --profile database up -d --wait db
docker compose build app
docker compose run --rm app npx prisma db push
docker compose --profile database up -d app
```

Use a persistent Node host with WebSocket support. Terminate TLS at a reverse proxy, set APP_ORIGIN to the exact public HTTPS origin, preserve Host and Origin, and forward Upgrade, Connection and X-Forwarded-Proto. Use an idle timeout above 30 seconds. Keep the app and database on private interfaces. Set BIND_ADDRESS=0.0.0.0 only inside a protected network. Store credentials in the host secret manager. The sample compose file passes MY_FEED_TOKEN. Map any other feed tokens explicitly.

Start one instance. Rate limits, upstream reference counts, snapshot order tokens and the background sync timer are process-local. A proxy sharing a single socket IP will share the 240 requests/minute limit. Review trusted proxy configuration and move fan-out, quota accounting and synchronization leadership into shared infrastructure before scaling horizontally. Verify health, exchange coverage, stale data, latency, pricing and redistribution permissions before public release. The full directory requires a persistent server for background jobs and WebSockets.

## Coverage

See the [local coverage snapshot](docs/coverage-snapshot.md) for import results at verification time. Market explorer and GET /api/v1/coverage show current counts. Background refreshes need the server running. Source availability, reporting delays and unresolved identifiers affect every total.

## Asset notes

The four bundled flags use [flag-icons](https://github.com/lipis/flag-icons) under its [MIT license](public/flag-icons-LICENSE.txt). Company and brand images come from official websites and the logo providers listed in the coverage notes. The app displays initials when it cannot verify an image. See [coverage notes](docs/COVERAGE.md) for licenses and attribution. Brand and exchange names are used for identification. Review trademark, market data and source republication rights before deployment.
