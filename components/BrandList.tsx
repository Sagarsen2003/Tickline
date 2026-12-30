import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { api } from "../lib/client";
import type { Hit, Row } from "../lib/types";
import { Logo } from "./Shared";
export default function BrandList({ open }: { open: (r: Row) => void }) {
  const [q, set] = useState("");
  const [page, go] = useState(1);
  const { data, error } = useQuery({
    queryKey: ["brands", q, page],
    queryFn: () =>
      api<{ total: number; rows: Hit[] }>("brands", {
        q: q.trim(),
        page: String(page),
      }),
    refetchInterval: 30000,
  });
  return (
    <div className="brandDirectory">
      <input
        type="search"
        maxLength={100}
        value={q}
        placeholder="Find a brand or subsidiary"
        aria-label="Filter brands"
        onChange={(e) => {
          set(e.target.value);
          go(1);
        }}
      />
      {error && <p>Brand directory unavailable</p>}
      {data?.rows.map(
        ({ brand: b, company: c }) =>
          b && (
            <div key={b.id} className="between">
              <button
                onClick={() => c && open(c)}
                disabled={!c}
                className="company"
              >
                <Logo name={b.brandName} url={b.logoUrl} />
                <span>
                  <strong>{b.brandName}</strong>
                  <small>
                    {b.relationship} · {c?.name || "Unlisted"}
                  </small>
                </span>
              </button>
              <a target="_blank" rel="noreferrer" href={b.sourceUrl}>
                Source
              </a>
            </div>
          ),
      )}
      <div className="between">
        <button disabled={page <= 1} onClick={() => go(page - 1)}>
          Previous
        </button>
        <span>
          {data
            ? data.total.toLocaleString("en-US") + " matches"
            : "Searching…"}
        </span>
        <button
          disabled={!data || page * 10 >= data.total}
          onClick={() => go(page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}
