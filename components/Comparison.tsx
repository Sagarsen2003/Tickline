import { useRef, useState } from "react";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Globe2,
  Layers3,
  Maximize2,
  Info as InfoIcon,
} from "lucide-react";
import { hierarchy, treemap, treemapSquarify } from "d3";
import { regions, type Summary, type Row, type Info } from "../lib/types";
import { clock, money, num, signed, usePrefs } from "../lib/client";
import { Change, Select, Logo, Modal } from "./Shared";
import { Spark } from "./Spark";
type Props = { data: Summary; open: (r: Row) => void };
const fields = [
  ["name", "Company"],
  ["price", "Price"],
  ["pct", "Change"],
  ["", "Intraday"],
  ["cap", "Market cap"],
  ["weight", "Cap share"],
  ["volume", "Volume"],
];
export function Comparison({
  data,
  open,
  info,
  sort,
  dir,
  page,
  limit,
  update,
  sortBy,
  go,
}: {
  info: Info;
  sort: string;
  dir: string;
  page: number;
  limit: number;
  update: (f: { sector?: string; region?: string }) => void;
  sortBy: (s: string) => void;
  go: (page: number, limit: number) => void;
} & Props) {
  const { currency, sector, region } = usePrefs();
  const scroller = useRef<HTMLDivElement>(null);
  const virtual = useVirtualizer({
    count: data.rows.length,
    getScrollElement: () => scroller.current,
    estimateSize: () => 68,
    overscan: 4,
    enabled: limit > 10,
  });
  const items =
    limit > 10
      ? virtual.getVirtualItems()
      : data.rows.map((_, index) => ({ index, start: 0, end: 0 }));
  const [volume, setVolume] = useState(false);
  const maxPage = Math.ceil(data.total / limit);
  function jump(n: number, size = limit) {
    scroller.current?.scrollTo(0, 0);
    go(n, size);
  }
  return (
    <section className="panel comparison">
      <div className="panelhead">
        <h2>
          Stock comparison <span className="count">{data.total}</span>
        </h2>
        <div className="flex gap-2 filters">
          <Select
            label="Region"
            value={region}
            options={regions}
            icon={<Globe2 size={16} />}
            onChange={(region) => update({ region })}
          />
          <Select
            label="Sector"
            value={sector}
            options={info.sectors}
            placeholder="All sectors"
            icon={<Layers3 size={16} />}
            onChange={(sector) => update({ sector })}
          />
        </div>
      </div>
      <div className="sortmobile">
        <Select
          label="Sort by"
          value={fields.find(([k]) => k === sort)![1]}
          options={fields.filter(([k]) => k).map((f) => f[1])}
          icon={<ArrowUpDown size={15} />}
          onChange={(v) => sortBy(fields.find((f) => f[1] === v)![0])}
        />
        <button
          className="icon"
          aria-label="Reverse sort"
          onClick={() => sortBy(sort)}
        >
          {dir === "asc" ? <ArrowUp size={16} /> : <ArrowDown size={16} />}
        </button>
      </div>
      <div className="scroll" ref={scroller}>
        <table>
          <thead>
            <tr>
              {fields.map(([key, title]) => {
                if ((key === "volume" && !volume) || (key === "" && volume))
                  return null;
                const Icon =
                  key === sort
                    ? dir === "desc"
                      ? ArrowDown
                      : ArrowUp
                    : ArrowUpDown;
                return (
                  <th
                    key={title}
                    className={"cell-" + (key || "trend")}
                    aria-sort={
                      key === sort
                        ? dir === "desc"
                          ? "descending"
                          : "ascending"
                        : undefined
                    }
                  >
                    {key ? (
                      <button
                        title={
                          key === "weight"
                            ? "Market-Cap Share Among Tracked Peers"
                            : title
                        }
                        onClick={() => sortBy(key)}
                      >
                        {title}
                        <Icon size={12} />
                      </button>
                    ) : info.mode === "directory" ? (
                      "Daily / Country"
                    ) : (
                      title
                    )}
                  </th>
                );
              })}
              <th aria-label="Details" />
            </tr>
          </thead>
          <tbody>
            {!!items[0]?.start && (
              <tr style={{ height: items[0].start }}>
                <td colSpan={7} />
              </tr>
            )}
            {items.map(({ index }) => {
              const r = data.rows[index],
                q = r.quote,
                l = r.listing;
              return (
                <tr
                  className="stock"
                  key={r.id}
                  data-symbol={l.id}
                  onClick={() => open(r)}
                >
                  <td className="cell-name">
                    <button
                      className="company"
                      onClick={(e) => {
                        e.stopPropagation();
                        open(r);
                      }}
                    >
                      <Logo name={r.name} url={r.logoUrl} />
                      <span>
                        <strong>{r.name}</strong>
                        <small>
                          {l.ticker} <i>·</i> {l.exchange}
                          {l.segment ? " · " + l.segment : ""}
                        </small>
                      </span>
                    </button>
                  </td>
                  <td className="cell-price">
                    {money(q?.last, l.unit)}
                    {r.freshness !== "Simulated" && (
                      <small>
                        {r.freshness}
                        {r.quote?.mode === "delayed" &&
                        r.freshness !== "Delayed"
                          ? " · Delayed"
                          : ""}
                      </small>
                    )}
                  </td>
                  <td className="cell-pct">
                    <Change n={r.pct} />
                  </td>
                  {!volume && (
                    <td className="cell-trend">
                      {q && q.history.length > 1 ? (
                        <Spark
                          data={q.history}
                          daily={q.mode === "eod"}
                          pct={r.pct!}
                          previous={Number(q.previous)}
                          times={q.historyTimes}
                          zone={
                            info.markets.find((m) => m.code === l.exchange)!
                              .timezone
                          }
                          unit={l.unit}
                          label={l.ticker}
                          freshness={r.freshness}
                        />
                      ) : (
                        <span title={r.country}>{r.country}</span>
                      )}
                    </td>
                  )}
                  <td className="cell-cap" title={money(r.cap, currency)}>
                    {money(r.cap, currency, true)}
                  </td>
                  <td className="cell-weight">
                    <div>{r.weight === null ? "—" : num(r.weight) + "%"}</div>
                    {r.weight !== null && (
                      <div className="track">
                        <div style={{ width: r.weight + "%" }} />
                      </div>
                    )}
                  </td>
                  {volume && (
                    <td className="cell-volume">
                      {q ? num(+q.volume, 0) : "—"}
                    </td>
                  )}
                  <td>
                    <ChevronRight size={15} />
                  </td>
                </tr>
              );
            })}
            {limit > 10 && items.length > 0 && (
              <tr
                style={{ height: virtual.getTotalSize() - items.at(-1)!.end }}
              >
                <td colSpan={7} />
              </tr>
            )}
          </tbody>
        </table>
        {!data.rows.length && (
          <div className="empty">No companies match these filters.</div>
        )}
      </div>
      <div className="pagination">
        <span>
          {data.total ? (page - 1) * limit + 1 : 0}–
          {Math.min(data.total, page * limit)} of {data.total} companies
        </span>
        <div className="inlineflex">
          <button
            className="textbtn"
            onClick={() => {
              setVolume(!volume);
              if (!volume) sortBy("volume");
            }}
          >
            {volume ? "Show trends" : "Sort by volume"}
          </button>
          <Select
            label="Rows per page"
            value={String(limit)}
            options={["8", "10", "25", "50", "100"]}
            onChange={(v) => jump(1, +v)}
          />
          <button
            aria-label="Previous page"
            className="icon"
            disabled={page === 1}
            onClick={() => jump(page - 1)}
          >
            <ChevronLeft size={16} />
          </button>
          <button
            aria-label="Next page"
            className="icon"
            disabled={page >= maxPage}
            onClick={() => jump(page + 1)}
          >
            <ChevronRight size={16} />
          </button>
        </div>
      </div>
      <div className="footnote">
        <InfoIcon size={14} /> Market-Cap Share Among Tracked Peers ·{" "}
        {data.eligible} of {data.total} included
        {data.stale ? " · " + data.stale + " cached or stale" : ""}
      </div>
    </section>
  );
}
function tileColor(r: Row) {
  if (
    r.pct === null ||
    ["Cached", "Stale"].includes(r.freshness) ||
    r.fxStatus === "Stale FX"
  )
    return "#89919d";
  if (r.pct === 0) return "#606976";
  const amount = Math.min(1, Math.abs(r.pct) / 3);
  return r.pct > 0
    ? "hsl(161 74% " + (39 - 14 * amount) + "%)"
    : "hsl(355 72% " + (65 - 17 * amount) + "%)";
}
function Tiles({ data, open, wide }: { wide: boolean } & Props) {
  const currency = usePrefs((s) => s.currency);
  const [hover, set] = useState("");
  const rows = data.top.slice(0, wide ? 30 : 10);
  if (!rows.length)
    return <div className="empty">Market capitalization unavailable</div>;
  const root = hierarchy<{ r?: Row; children?: { r: Row }[] }>({
    children: rows.map((r) => ({ r })),
  }).sum((d) => Number(d.r?.cap || 0));
  const boxes = treemap<{ r?: Row }>()
    .size([480, wide ? 300 : 375])
    .tile(treemapSquarify.ratio(1.08))(root)
    .leaves();
  const detail = rows.find((r) => r.id === hover);
  return (
    <div
      className="tiles"
      onMouseLeave={() => set("")}
      onMouseMove={(event) => {
        const host = event.currentTarget;
        const bounds = host.getBoundingClientRect();
        const y = event.clientY - bounds.top;
        host.style.setProperty("--tile-x", event.clientX - bounds.left + "px");
        host.style.setProperty("--tile-y", y + "px");
        host.style.setProperty(
          "--tile-shift",
          y > bounds.height / 2 ? "calc(-100% - 14px)" : "14px",
        );
      }}
      onFocus={(event) => {
        const host = event.currentTarget;
        host.style.removeProperty("--tile-x");
        host.style.removeProperty("--tile-y");
        host.style.removeProperty("--tile-shift");
      }}
    >
      {boxes.map(({ x0, y0, x1, y1, data: d }) => {
        const r = d.r!,
          w = (x1 - x0) / 4.8,
          h = (y1 - y0) / (wide ? 3 : 3.75);
        return (
          <button
            className="tile"
            key={r.id}
            data-symbol={r.listing.id}
            style={{
              left: x0 / 4.8 + "%",
              top: y0 / (wide ? 3 : 3.75) + "%",
              width: w + "%",
              height: h + "%",
              backgroundColor: tileColor(r),
              fontSize:
                "min(" +
                Math.min(
                  5,
                  (w - 1.75) / Math.max(3.3, r.listing.ticker.length * 0.8),
                  h * 0.29,
                ) +
                "cqw, 22px)",
            }}
            aria-label={r.name + " " + signed(r.pct!) + "%"}
            onMouseEnter={() => set(r.id)}
            onFocus={() => set(r.id)}
            onBlur={() => set("")}
            onClick={() => open(r)}
          >
            {w > 15 && h > 20 && <Logo name={r.name} url={r.logoUrl} />}
            <b>{r.listing.ticker}</b>
            <span>{signed(r.pct!)}%</span>
          </button>
        );
      })}
      {detail && (
        <div className="tiletip" role="tooltip">
          <strong>
            <Logo name={detail.name} url={detail.logoUrl} />
            {detail.name} · {detail.listing.ticker}
          </strong>
          <div>
            {money(detail.quote!.last, detail.listing.unit)} ·{" "}
            {signed(detail.pct!)}%
          </div>
          <div>
            {money(detail.cap, currency, true)} · {num(detail.weight!)}% of
            peers
          </div>
          <div>
            {detail.freshness} ·{" "}
            {detail.quote!.mode === "eod"
              ? new Date(detail.quote!.updated).toISOString().slice(0, 10)
              : clock(detail.quote!.updated)}
          </div>
        </div>
      )}
    </div>
  );
}
export function Heatmap({ data, open }: Props) {
  const [wide, set] = useState(false);
  const legend = (
    <div className="legend">
      <span>−3%</span>
      <div />
      <span>0%</span>
      <div />
      <span>+3%</span>
    </div>
  );
  return (
    <section className="panel heatmap">
      <div className="panelhead">
        <h2>Market heatmap</h2>
        <button
          className="icon"
          title="Expand heatmap"
          aria-label="Expand heatmap"
          onClick={() => set(true)}
        >
          <Maximize2 size={17} />
        </button>
      </div>
      <Tiles data={data} open={open} wide={false} />
      <div className="heatfoot">
        <span>Top {Math.min(10, data.eligible)} by market cap</span>
        {legend}
      </div>
      {wide && (
        <Modal wide title="Market heatmap" close={() => set(false)}>
          <p>
            {data.mode === "mock" ? "Simulated · " : ""}
            {data.top.length} of {data.eligible} eligible peers · Size by market
            cap · Color by daily change
          </p>
          <Tiles
            data={data}
            open={(r) => {
              set(false);
              open(r);
            }}
            wide
          />
          {legend}
        </Modal>
      )}
    </section>
  );
}
export function Breadth({ data }: { data: Summary }) {
  const count = data.gainers + data.losers + data.neutral;
  return (
    <section className="panel breadth">
      <div className="panelhead">
        <h2>Market breadth</h2>
        <small>{count} stocks</small>
      </div>
      <div className="breadthbar">
        {[data.gainers, data.neutral, data.losers].map((v, i) => (
          <div key={i} style={{ flex: v }} />
        ))}
      </div>
      <div className="breadthlabels">
        {["Advancing", "Unchanged", "Declining"].map((label, i) => (
          <span key={label}>
            <b>{[data.gainers, data.neutral, data.losers][i]}</b> {label}
          </span>
        ))}
      </div>
    </section>
  );
}
