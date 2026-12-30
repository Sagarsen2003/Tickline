import { useEffect, useState, useRef } from "react";
import {
  useQuery,
  useQueryClient,
  keepPreviousData,
} from "@tanstack/react-query";
import dynamic from "next/dynamic";
import {
  Moon,
  Sun,
  RefreshCw,
  FlaskConical,
  Globe2,
  ArrowRight,
  LayoutDashboard,
  ChartPie,
  Radio,
  ChevronDown,
} from "lucide-react";
import type { Info, Summary, Row, Filters } from "../lib/types";
import { useFeed, usePrefs, api, num, money, clock } from "../lib/client";
import { Select, Change, Modal } from "./Shared";
import { Spark } from "./Spark";
import { Comparison, Breadth, Heatmap } from "./Comparison";
import BrandList from "./BrandList";
import Search from "./Search";
const Details = dynamic(() => import("./Details"));
const Reports = dynamic(() => import("./Reports"));
const nav = ["Dashboard", "Market explorer", "Industry share"];
const count = (n: number) => n.toLocaleString("en-US");
function Directory({
  info,
  explore,
}: {
  info: Info;
  explore: (f: Filters) => void;
}) {
  const d = info.directory;
  const cards = [
    [
      "Companies",
      count(d.total),
      count(d.countries.filter((c) => c.country !== "Unknown").length) +
        " countries & territories",
      Globe2,
      {},
    ],
    [
      "Exchange listings",
      count(d.listings),
      count(d.sme) + " tagged SME listings",
      LayoutDashboard,
      { segment: "SME" },
    ],
    [
      "Exchanges",
      d.venues + " / " + info.markets.length,
      d.missing.length
        ? "Missing " + d.missing.join(", ")
        : "See exchange coverage",
      Radio,
      {},
    ],
    [
      "Verified logos",
      count(d.logos.verified),
      d.logos.percentage + "% · " + count(d.logos.missing) + " missing",
      ChartPie,
      {},
    ],
  ] as const;
  return (
    <>
      <div className="indices">
        {cards.map(([title, value, caption, Icon, filter]) => (
          <button
            key={title}
            className="panel directoryCard"
            onClick={() => explore(filter)}
          >
            <span className="between">
              {title}
              <Icon size={17} />
            </span>
            <b>{value}</b>
            <small>{caption}</small>
          </button>
        ))}
      </div>
      <p className="sourceNote">
        Daily closes from TWSE and TPEx only. Market caps use issued ordinary
        shares where available. Other exchanges show directory information.{" "}
        <button onClick={() => explore({})}>
          View coverage <ArrowRight size={13} />
        </button>
      </p>
    </>
  );
}
function CountryCounts({ info }: { info: Info }) {
  const d = info.directory;
  return (
    <section className="panel countries">
      <h2>Companies by country</h2>
      <small>All imported issuers</small>
      <div>
        {d.countries.map((c) => (
          <div key={c.country}>
            <span className="between">
              {c.country}
              <b>{count(c.companies)}</b>
            </span>
            <div className="track">
              <div
                style={{
                  width: (100 * c.companies) / d.countries[0].companies + "%",
                }}
              />
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
function Explorer({
  open,
  info,
  data,
  f,
  change,
}: {
  open: (r: Row) => void;
  info: Info;
  data?: Summary;
  f: Filters;
  change: (f: Filters) => void;
}) {
  const { currency, region } = usePrefs();
  const markets = info.markets.filter(
    (e) =>
      (!f.continent || f.continent === e.region) &&
      (info.mode === "directory" || !f.country || f.country === e.country) &&
      (!f.exchange || f.exchange === e.code) &&
      (region === "Combined" ||
        (region === "India only") === (e.country === "India")),
  );
  const fields: [string, string, string[]][] = [
    ["continent", "Continent", info.markets.map((m) => m.region)],
    [
      "country",
      "Country",
      info.mode === "directory"
        ? info.directory.countries.map((c) => c.country)
        : info.markets
            .filter((m) => !f.continent || m.region === f.continent)
            .map((m) => m.country),
    ],
    [
      "exchange",
      "Exchange",
      info.markets
        .filter(
          (m) =>
            (!f.continent || m.region === f.continent) &&
            (info.mode === "directory" ||
              !f.country ||
              m.country === f.country),
        )
        .map((m) => m.code),
    ],
    ["segment", "Listing segment", ["SME"]],
    ["industry", "Industry", info.industries],
    ["native", "Native currency", info.native],
    [
      "status",
      "Session",
      ["Open", "Closed", "Holiday", "Pre-Market", "After-Hours", "Unknown"],
    ],
    [
      "availability",
      "Availability",
      [
        "Simulated",
        "End of day",
        "Real-Time",
        "Delayed",
        "Stale",
        "Cached",
        "Unavailable",
      ],
    ],
  ];
  return (
    <section className="panel explorer">
      <div className="explorerfilters">
        {fields.map(([key, label, options]) => (
          <Select
            key={key}
            label={label}
            placeholder={label}
            value={f[key] || ""}
            options={[...new Set(options)].sort()}
            onChange={(v) =>
              change({
                ...f,
                ...(key === "continent"
                  ? { country: "", exchange: "" }
                  : key === "country"
                    ? { exchange: "" }
                    : {}),
                [key]: v,
              })
            }
          />
        ))}
        {["min", "max"].map((k) => (
          <input
            key={k}
            aria-label={k + " market cap"}
            placeholder={k + " cap (" + currency + ")"}
            inputMode="numeric"
            value={f[k] || ""}
            onChange={(e) => {
              if (/^\d{0,30}$/.test(e.target.value))
                change({ ...f, [k]: e.target.value });
            }}
          />
        ))}
        <button className="textbtn" onClick={() => change({})}>
          Clear filters
        </button>
      </div>
      <div className="summary">
        {[
          ["Tracked companies", data?.total],
          [
            "Combined market cap",
            data?.eligible ? money(data.sum, currency, true) : "—",
          ],
          ["Exchanges open", markets.filter((m) => m.status === "Open").length],
          [
            "Exchanges closed",
            markets.filter((m) => ["Closed", "Holiday"].includes(m.status))
              .length,
          ],
        ].map(([label, value]) => (
          <div key={label}>
            <small>{label}</small>
            <h2>{value ?? "—"}</h2>
          </div>
        ))}
      </div>
      {info.mode === "directory" && (
        <div className="syncNote">
          <b>Global directory</b> · {count(info.total)} issuers ·{" "}
          {count(info.directory.listings)} listings · Last sync{" "}
          {info.directory.synced
            ? new Date(info.directory.synced).toLocaleString()
            : "pending"}
          <p>
            {count(info.directory.logos.verified)} verified logos (
            {info.directory.logos.percentage}%) ·{" "}
            {count(info.directory.logos.missing)} missing ·{" "}
            {info.directory.brands.verified} of {info.directory.brands.total}{" "}
            brand and subsidiary logos. Verification checks the source domain
            and image file.
          </p>
          <p>
            All exchange counts are partial snapshots. Missing exchanges include{" "}
            {info.directory.missing.join(", ") || "none"}. SME tags cover
            available NSE series only. Country counts use issuer metadata.
          </p>
          {info.directory.issues.map((issue) => (
            <p key={issue}>{issue}</p>
          ))}
        </div>
      )}
      <details>
        <summary>
          Brands and subsidiaries · {count(info.directory.brands.total)}
        </summary>
        <BrandList open={open} />
      </details>
      <details>
        <summary>Company counts by country · Global</summary>
        {info.directory.countries.map((c) => (
          <button
            className="between countryFilter"
            key={c.country}
            onClick={() => change({ country: c.country })}
          >
            {c.country}
            <strong>{count(c.companies)}</strong>
          </button>
        ))}
      </details>
      <details>
        <summary>
          Exchange coverage · {markets.length} in selected region
        </summary>
        {markets.map((m) => (
          <div className="exchange" key={m.code}>
            <strong>
              {m.name} · {m.mic}
              <small>
                {count(m.companies)} companies · {count(m.listings)} listings{" "}
                {m.sme ? " · " + count(m.sme) + " SME" : ""}
              </small>
            </strong>
            <span>
              {m.time} · {m.status} · {m.calendar}
            </span>
            <span>
              {m.provider !== "None" && m.provider + " · "}
              {m.coverage}
            </span>
          </div>
        ))}
      </details>
    </section>
  );
}
export default function Dashboard() {
  const prefs = usePrefs(),
    { currency, theme, region, sector, set } = prefs;
  const [ready, start] = useState(false),
    [page, go] = useState(1),
    [limit, size] = useState(8),
    [sort, sortBy] = useState("cap"),
    [dir, direction] = useState("desc");
  const [tab, navigate] = useState(0),
    [selected, select] = useState<Row | null>(null),
    [market, view] = useState(""),
    [extra, filter] = useState<Filters>({});
  const [revision, refresh] = useState(0),
    [spinning, spin] = useState(false);
  const client = useQueryClient();
  useEffect(() => {
    void usePrefs.persist.rehydrate();
    start(true);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  const status = useFeed("dashboard", selected?.listing.id || "");
  const { data: info, error: infoError } = useQuery({
    queryKey: ["info"],
    queryFn: () => api<Info>("overview"),
    refetchInterval: 30000,
  });
  const lock = useRef({ signature: "", order: "" });
  const f = { region, sector, sort, dir, ...(tab === 1 ? extra : {}) };
  const signature = JSON.stringify([f, revision]);
  const { data, error, refetch } = useQuery({
    queryKey: ["snapshot", signature, page, limit, currency],
    enabled: ready && tab !== 2,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const result = await api<Summary>("market-cap-share", {
        ...f,
        currency,
        page: String(page),
        limit: String(limit),
        order: lock.current.signature === signature ? lock.current.order : "",
      });
      lock.current = { signature, order: result.order };
      return result;
    },
    refetchInterval:
      process.env.NEXT_PUBLIC_TICKLINE_DEMO === "1"
        ? 5000
        : status === "Connected"
          ? 8000
          : 3500,
  });
  function reset() {
    go(1);
    refresh((v) => v + 1);
  }
  function switchTab(i: number) {
    navigate(i);
    reset();
    window.scrollTo(0, 0);
  }
  function update() {
    spin(true);
    setTimeout(() => spin(false), 600);
    reset();
    void client.invalidateQueries({ queryKey: ["info"] });
  }
  const current = info?.markets.find((m) => m.code === market);
  const disconnected = !!error || status === "Offline";
  return (
    <>
      <header>
        <div className="wrap header">
          <button
            className="wordmark"
            onClick={() => switchTab(0)}
            aria-label="Tickline home"
          >
            <svg
              width="35"
              height="34"
              viewBox="0 0 35 34"
              fill="currentColor"
              aria-hidden
            >
              <path d="M1 18 9 13v16l-8 4zm11-8 8-5v24l-8 4zm11 3 8-5v21l-8 4z" />
            </svg>
            Tickline
          </button>
          <nav>
            {nav.map((name, i) => {
              const Icon = [LayoutDashboard, Globe2, ChartPie][i];
              return (
                <button
                  key={name}
                  aria-current={tab === i ? "page" : undefined}
                  onClick={() => switchTab(i)}
                >
                  <Icon size={16} />
                  {name}
                </button>
              );
            })}
          </nav>
          <Search open={select} />
          <div className="rightcontrols">
            <Select
              label="Display currency"
              options={info?.currencies || ["INR"]}
              value={currency}
              icon={
                <b>
                  {(
                    {
                      INR: "₹",
                      USD: "$",
                      EUR: "€",
                      GBP: "£",
                      JPY: "¥",
                    } as Record<string, string>
                  )[currency] || ""}
                </b>
              }
              onChange={(currency) => set({ currency })}
            />
            <button
              aria-label={
                "Switch to " + (theme === "light" ? "dark" : "light") + " theme"
              }
              className="icon"
              onClick={() =>
                set({ theme: theme === "light" ? "dark" : "light" })
              }
            >
              {theme === "light" ? <Moon size={20} /> : <Sun size={20} />}
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        <div className="headline">
          <div className="inlineflex">
            <h1>
              {["Market overview", "Market explorer", "Industry share"][tab]}
            </h1>
            {tab !== 2 && info && (
              <span className="mode">
                {info.mode === "mock" ? (
                  <FlaskConical size={13} />
                ) : (
                  <Radio size={13} />
                )}
                {info.mode === "mock"
                  ? "Simulated data"
                  : info.mode === "delayed"
                    ? "Delayed data"
                    : info.mode === "directory"
                      ? "Open data"
                      : "Provider feeds"}
              </span>
            )}
          </div>
          {tab !== 2 && (
            <div className="updated">
              <span>
                <i
                  className={
                    "dot " + (status === "Connected" && !error ? "active" : "")
                  }
                />
                {error ? "Offline" : status}
              </span>
              {data && (
                <small>
                  {disconnected ? "Cached" : "Updated"} {clock(data.time)}
                </small>
              )}
              <button
                className={"icon " + (spinning ? "spin" : "")}
                onClick={update}
                aria-label="Refresh and re-sort"
              >
                <RefreshCw size={16} />
              </button>
            </div>
          )}
        </div>
        {disconnected && (
          <p role="status">
            Connection interrupted. Cached figures may be stale.
          </p>
        )}
        {((infoError && !info) || (error && !data)) && (
          <div className="panel empty">
            Couldn’t load market data.{" "}
            <button
              className="textbtn"
              onClick={() => {
                void refetch();
                void client.invalidateQueries({ queryKey: ["info"] });
              }}
            >
              Retry
            </button>
          </div>
        )}
        {tab === 2 && info ? (
          <>
            <p>
              Business metrics from published industry reports. Each comparison
              uses the same market, definition and period.
            </p>
            <Reports reports={info.reports} />
          </>
        ) : !info || !data ? (
          <div className="skeleton">
            <div />
            <div />
            <div />
            <div />
            <section />
          </div>
        ) : (
          <>
            {tab === 0 && info.mode === "directory" ? (
              <Directory
                info={info}
                explore={(f) => {
                  filter(f);
                  switchTab(1);
                }}
              />
            ) : tab === 0 ? (
              <div className="indices">
                {(data.indices.length
                  ? data.indices
                  : info.markets
                      .filter((m) => m.provider !== "None")
                      .slice(0, 4)
                      .map((m) => ({
                        flag: "",
                        name: m.code,
                        price: 0,
                        pct: 0,
                        history: [],
                        historyTimes: undefined,
                        exchange: m.code,
                      }))
                ).map((index) => {
                  const m = info.markets.find(
                    (e) => e.code === index.exchange,
                  )!;
                  return (
                    <div
                      className="panel indexcard"
                      key={index.name}
                      onClick={() => view(index.exchange)}
                    >
                      <div className="between">
                        <strong>
                          {index.flag && (
                            <img src={"/" + index.flag + ".svg"} alt="" />
                          )}
                          <button className="index-open">{index.name}</button>
                        </strong>
                        <span className="session">
                          <i
                            className={
                              "dot " + (m.status === "Open" ? "active" : "")
                            }
                          />
                          {m.status}
                        </span>
                      </div>
                      {index.price ? (
                        <div className="indexbottom">
                          <div>
                            <b>{num(index.price)}</b>
                            <Change n={index.pct} />
                          </div>
                          <Spark
                            data={index.history}
                            pct={index.pct}
                            large
                            label={index.name}
                            zone={m.timezone}
                            times={index.historyTimes}
                            freshness="Simulated"
                            previous={index.price / (1 + index.pct / 100)}
                          />
                        </div>
                      ) : (
                        <p>
                          {m.coverage} · {m.time}
                        </p>
                      )}
                    </div>
                  );
                })}
              </div>
            ) : (
              <Explorer
                open={select}
                info={info}
                data={data}
                f={extra}
                change={(e) => {
                  filter(e);
                  reset();
                }}
              />
            )}
            <div className="panels">
              <Comparison
                data={data}
                info={info}
                open={select}
                page={page}
                limit={limit}
                dir={dir}
                sort={sort}
                sortBy={(s) => {
                  direction(
                    s === sort
                      ? dir === "asc"
                        ? "desc"
                        : "asc"
                      : s === "name"
                        ? "asc"
                        : "desc",
                  );
                  sortBy(s);
                  reset();
                }}
                update={(v) => {
                  set(v);
                  reset();
                }}
                go={(p, l) => {
                  go(p);
                  size(l);
                }}
              />
              <aside>
                {info.mode === "directory" && !data.eligible ? (
                  <CountryCounts info={info} />
                ) : (
                  <>
                    <Heatmap data={data} open={select} />
                    <Breadth data={data} />
                  </>
                )}
              </aside>
            </div>
            {tab === 0 && <Reports reports={info.reports} />}
          </>
        )}
        <footer>
          <span>
            {tab === 2
              ? "Source details are listed with each metric."
              : info?.mode === "mock"
                ? "Tickline Simulator · All quotes, indices, FX rates and capitalizations are simulated."
                : info?.mode === "directory"
                  ? "Open directory · Daily prices from TWSE and TPEx · FX by Frankfurter · Logos by Logo API"
                  : "Provider coverage and freshness vary by listing."}
          </span>
          <button onClick={() => switchTab(tab === 1 ? 0 : 1)}>
            {tab === 1 ? "Dashboard" : "Explore markets"}{" "}
            <ArrowRight size={14} />
          </button>
        </footer>
      </main>
      {selected && (
        <Details
          key={selected.id + selected.listing.id}
          selected={selected}
          open={select}
          close={() => select(null)}
        />
      )}
      {current && (
        <Modal title={current.name} close={() => view("")}>
          <div className="detail">
            <h3>
              {current.status} · {current.time} local time
            </h3>
            <p>
              {current.timezone} · {current.calendar}
            </p>
            <p>
              {current.provider} · {current.coverage}
            </p>
            <button
              className="textbtn"
              onClick={() => {
                set({ region: "Combined", sector: "" });
                filter({ exchange: current.code });
                switchTab(1);
                view("");
              }}
            >
              Explore {current.code} <ChevronDown size={14} />
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
