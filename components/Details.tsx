import { useQuery } from "@tanstack/react-query";
import type { Brand, Report, Row, Market } from "../lib/types";
import { api, clock, money, num, signed, usePrefs } from "../lib/client";
import { Logo, Change, Modal, Select } from "./Shared";
import { Spark } from "./Spark";
import { useState } from "react";
import Reports from "./Reports";
import { ExternalLink } from "lucide-react";
type Details = {
  company: Row;
  market: Market;
  brands: Brand[];
  reports: Report[];
  peers: Row[];
  total: number;
  eligible: number;
  coverage: { id: string; status: string }[];
};
export default function Detail({
  selected,
  close,
  open,
}: {
  selected: Row;
  close: () => void;
  open: (r: Row) => void;
}) {
  const currency = usePrefs((s) => s.currency);
  const [point, setPoint] = useState<number | null>(null);
  const { data, error } = useQuery({
    queryKey: ["detail", selected.id, selected.listing.id, currency],
    queryFn: () =>
      api<Details>("companies/" + selected.id, {
        currency,
        listing: selected.listing.id,
      }),
    refetchInterval: 8000,
  });
  const r = data?.company || selected,
    q = r.quote,
    l = r.listing,
    unit = l.unit;
  const label = (item: Row["listing"]) =>
    item.source ? item.exchange + " · " + item.ticker : item.symbol;
  const inspected = point === null ? undefined : q?.history[point];
  const difference =
    inspected === undefined || !q ? r.change : inspected - Number(q.previous);
  const percent =
    inspected === undefined || !q
      ? r.pct
      : (inspected / Number(q.previous) - 1) * 100;
  const pos =
    q && +q.high > +q.low
      ? (100 * (+q.last - +q.low)) / (+q.high - +q.low)
      : 50;
  return (
    <Modal title="Company details" close={close}>
      <div className="detail">
        <div className="between">
          <div className="company">
            <Logo name={r.name} url={r.logoUrl} />
            <span>
              <h2>{r.name}</h2>
              <small>
                {l.ticker} · {l.exchange} · {r.country} · {r.sector}
              </small>
            </span>
          </div>
          {r.listings.length > 1 && (
            <Select
              label="Listing"
              value={label(l)}
              options={r.listings.map(label)}
              onChange={(symbol) =>
                open({
                  ...r,
                  listing: r.listings.find((x) => label(x) === symbol)!,
                })
              }
            />
          )}
        </div>
        {r.description && <p>{r.description}</p>}
        {l.source && (
          <p>
            {[
              l.source,
              l.segment,
              l.isin && "ISIN " + l.isin,
              r.lei && "LEI " + r.lei,
              r.cik && "CIK " + r.cik,
            ]
              .filter(Boolean)
              .join(" · ")}{" "}
            {r.website && /^https?:\/\//i.test(r.website) && (
              <a href={r.website} rel="noreferrer" target="_blank">
                Website <ExternalLink size={12} />
              </a>
            )}
          </p>
        )}
        {error && <p>Connection interrupted. Showing cached information.</p>}
        {data && (
          <>
            <div className="between">
              <strong className="price">
                {money(inspected ?? q?.last, unit)} <small>{unit}</small>
              </strong>
              <div className="inlineflex">
                {difference !== null && signed(difference)}{" "}
                <Change n={percent} />
              </div>
            </div>
            <p>
              {q?.mode === "delayed" && r.freshness !== "Delayed"
                ? "Delayed · "
                : ""}
              {r.freshness} · {q?.provider || r.coverage} · {data.market.status}{" "}
              · {data.market.time} local
            </p>
            {q && (
              <>
                {q.history.length > 1 && (
                  <div className="detailchart">
                    <Spark
                      data={q.history}
                      daily={q.mode === "eod"}
                      pct={r.pct!}
                      large
                      label={l.ticker}
                      times={q.historyTimes}
                      zone={data.market.timezone}
                      previous={Number(q.previous)}
                      unit={unit}
                      freshness={r.freshness}
                      onInspect={setPoint}
                    />
                  </div>
                )}
                <div className="between">
                  <small>Low {money(q.low, unit)}</small>
                  <strong>Day range</strong>
                  <small>High {money(q.high, unit)}</small>
                </div>
                <div className="range">
                  <i style={{ left: pos + "%" }} />
                </div>
              </>
            )}
            <div className="stats">
              {[
                ["Previous close", money(q?.previous, unit)],
                ["Volume", q ? num(+q.volume, 0) : "—"],
                ["Market cap", money(r.cap, currency, true, true)],
                [
                  r.source === "Open directory"
                    ? "Issued ordinary shares"
                    : "Shares outstanding",
                  r.shares ? num(+r.shares, 0) : "—",
                ],
                [
                  "Share count source",
                  r.sharesSource
                    ? r.sharesSource + " · " + r.sharesAsOf
                    : "Data unavailable",
                ],
                [
                  q?.mode === "eod" ? "Closing date" : "Quote time",
                  q?.mode === "eod"
                    ? new Date(q.updated).toISOString().slice(0, 10)
                    : q
                      ? new Date(q.updated).toLocaleDateString("en-GB", {
                          timeZone: data.market.timezone,
                        }) +
                        " " +
                        clock(q.updated, data.market.timezone)
                      : "—",
                ],
              ].map(([label, val]) => (
                <div key={label}>
                  <small>{label}</small>
                  <strong
                    title={
                      label === "Market cap"
                        ? money(r.cap, currency)
                        : undefined
                    }
                  >
                    {val}
                  </strong>
                </div>
              ))}
            </div>
            <small>
              {r.fxStatus} · {data.market.timezone} · {data.market.calendar}
            </small>
            {data.coverage.map((item) => (
              <small key={item.id}>
                {item.id} · {item.status}
              </small>
            ))}
            <h3>Brand ecosystem</h3>
            {!data.brands.length && <p>Data unavailable</p>}
            {data.brands.map((b) => (
              <div className="brand" key={b.id}>
                <strong className="inlineflex">
                  <Logo name={b.brandName} url={b.logoUrl} />
                  {[b.brandName, ...b.hierarchy, r.name].join(" → ")}
                </strong>
                <small>
                  {b.relationship} ·{" "}
                  {b.id.startsWith("wd-") ? "Wikidata sync" : "Verified"}{" "}
                  {b.verifiedAt} ·{" "}
                  <a href={b.sourceUrl} rel="noreferrer" target="_blank">
                    Source <ExternalLink size={12} />
                  </a>
                </small>
              </div>
            ))}
            <h3>Market-Cap Share Among Tracked Peers</h3>
            <p>
              {r.sector} · {data.eligible} of {data.total} included · Primary
              listings
            </p>
            {[r, ...data.peers].map((peer) => (
              <button
                key={peer.id}
                className="sharebar"
                onClick={() => open(peer)}
              >
                <Logo name={peer.name} url={peer.logoUrl} />
                <strong>{peer.name}</strong>
                <div className="track">
                  <div style={{ width: (peer.weight || 0) + "%" }} />
                </div>
                <b>{peer.weight === null ? "—" : num(peer.weight) + "%"}</b>
              </button>
            ))}
            <Reports reports={data.reports} />
          </>
        )}
      </div>
    </Modal>
  );
}
