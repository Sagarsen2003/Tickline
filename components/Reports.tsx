import { useState } from "react";
import { ExternalLink } from "lucide-react";
import type { Report } from "../lib/types";
import { Select, Logo } from "./Shared";
export default function Reports({ reports }: { reports: Report[] }) {
  const [period, set] = useState("");
  const periods = [...new Set(reports.map((r) => r.periodLabel))];
  const filtered = reports.filter(
    (r) => r.periodLabel === (period || periods[0]),
  );
  const groups = Map.groupBy(filtered, (r) =>
    JSON.stringify([
      r.metricLabel,
      r.metricDefinition,
      r.geography,
      r.periodStart,
      r.periodEnd,
      r.sector,
      r.sourceLabel,
      r.publishedAt,
      r.verifiedAt,
      r.sourceUrl,
      r.status,
    ]),
  );
  return (
    <section className="panel reports">
      <div className="panelhead">
        <h2>Quarterly industry share</h2>
        {periods.length > 0 && (
          <Select
            label="Reporting period"
            value={period || periods[0]}
            options={periods}
            onChange={set}
          />
        )}
      </div>
      {!filtered.length && <p>Data unavailable</p>}
      {[...groups.values()].map((group) => {
        const first = group[0];
        return (
          <article key={first.id}>
            <h3>
              {first.metricLabel} · {first.geography}
            </h3>
            <p>
              {first.sector} · {first.periodLabel} · {first.metricDefinition}
            </p>
            {group.map((r) => (
              <div key={r.id} className="sharebar">
                <Logo name={r.name} url={r.logoUrl} />
                <strong>{r.name}</strong>
                <div className="track">
                  <div style={{ width: r.sharePct + "%" }} />
                </div>
                <b>{r.sharePct}%</b>
              </div>
            ))}
            <div className="sources">
              <a href={first.sourceUrl} target="_blank" rel="noreferrer">
                {first.sourceLabel} <ExternalLink size={13} />
              </a>
              <small>
                {first.status} · Published {first.publishedAt} · Verified{" "}
                {first.verifiedAt}
              </small>
            </div>
          </article>
        );
      })}
    </section>
  );
}
