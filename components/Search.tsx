import { useRef, useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search as Lens, History, X } from "lucide-react";
import { api, money, usePrefs } from "../lib/client";
import { regions, type Hit, type Row } from "../lib/types";
import { Logo, Select } from "./Shared";
export default function Search({ open }: { open: (r: Row) => void }) {
  const [value, input] = useState(""),
    [q, query] = useState(""),
    [shown, show] = useState(false),
    [index, select] = useState(0),
    [page, go] = useState(1);
  const { currency, recent, set } = usePrefs();
  const [region, filter] = useState(regions[0]);
  const field = useRef<HTMLInputElement>(null),
    box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const t = setTimeout(() => {
      query(value.trim());
      go(1);
      select(0);
    }, 200);
    return () => clearTimeout(t);
  }, [value]);
  useEffect(() => {
    function hotkey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key === "k") {
        e.preventDefault();
        field.current?.focus();
        show(true);
      }
    }
    function outside(e: Event) {
      if (!box.current?.contains(e.target as Node)) show(false);
    }
    document.addEventListener("keydown", hotkey);
    document.addEventListener("pointerdown", outside);
    return () => {
      document.removeEventListener("keydown", hotkey);
      document.removeEventListener("pointerdown", outside);
    };
  }, []);
  const {
    data = [],
    isLoading,
    error,
  } = useQuery({
    queryKey: ["search", q, region, currency, page],
    queryFn: () =>
      api<Hit[]>("search", { q, region, currency, page: String(page) }),
    enabled: shown && !!q,
    refetchInterval: shown ? 10000 : false,
  });
  function choose(hit: Hit) {
    if (!hit?.company) return;
    const term = hit.brand?.brandName || hit.company.name;
    set({ recent: [term, ...recent.filter((v) => v !== term)].slice(0, 5) });
    show(false);
    open(hit.company);
    input("");
    field.current?.blur();
  }
  return (
    <div
      ref={box}
      className="search"
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) show(false);
      }}
    >
      <Lens size={18} />
      <input
        ref={field}
        aria-label="Search companies and brands"
        placeholder="Search stocks, brands, or tickers..."
        value={value}
        onFocus={() => show(true)}
        onClick={() => show(true)}
        onChange={(e) => {
          input(e.target.value);
          show(true);
        }}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={shown}
        aria-controls="results"
        aria-activedescendant={
          shown && data[index] ? "result-" + index : undefined
        }
        onKeyDown={(e) => {
          if (e.key === "Escape") {
            show(false);
            field.current?.blur();
          }
          if (["ArrowUp", "ArrowDown"].includes(e.key) && data.length) {
            e.preventDefault();
            const i =
              (index + (e.key === "ArrowUp" ? -1 : 1) + data.length) %
              data.length;
            select(i);
            document
              .getElementById("result-" + i)
              ?.scrollIntoView({ block: "nearest" });
          }
          if (e.key === "Enter" && data[index] && q === value.trim())
            choose(data[index]);
        }}
      />
      {value ? (
        <button
          aria-label="Clear search"
          onClick={() => {
            input("");
            field.current?.focus();
          }}
        >
          <X size={16} />
        </button>
      ) : (
        <kbd>Ctrl K</kbd>
      )}
      {shown && (
        <div className="results">
          <div className="between">
            <b>
              {q
                ? "Search results"
                : recent.length
                  ? "Recent searches"
                  : "Try a brand or ticker"}
            </b>
            <Select
              label="Search region"
              value={region}
              options={regions}
              onChange={(v) => {
                filter(v);
                go(1);
                select(0);
              }}
            />
          </div>
          <div id="results" role="listbox" aria-label="Search results">
            {!q ? (
              (recent.length
                ? recent
                : ["Jio", "YouTube", "Zudio", "PlayStation"]
              ).map((v) => (
                <button
                  className="recent"
                  key={v}
                  role="option"
                  aria-selected={false}
                  onClick={() => {
                    input(v);
                    field.current?.focus();
                  }}
                >
                  <History size={15} />
                  {v}
                </button>
              ))
            ) : isLoading || q !== value.trim() ? (
              <p>Searching…</p>
            ) : error ? (
              <p>Search unavailable. Try again.</p>
            ) : !data.length ? (
              <p>No matches. Try a different name or region.</p>
            ) : (
              data.map(({ brand: b, company: r }, i) => (
                <button
                  key={b?.id || r!.listing.id}
                  id={"result-" + i}
                  role="option"
                  aria-selected={index === i}
                  className="hit"
                  onMouseEnter={() => select(i)}
                  onClick={() => choose(data[i])}
                >
                  <Logo
                    name={b?.brandName || r!.name}
                    url={b ? b.logoUrl : r?.logoUrl}
                  />
                  <span>
                    <strong>{b?.brandName || r?.name}</strong>{" "}
                    <em>{b?.relationship || "Listed"}</em>
                    {r ? (
                      <>
                        <small>
                          {b ? r.name + " · " : ""}
                          {r.listing.ticker} · {r.listing.exchange}
                        </small>
                        <small>
                          {r.country} · {r.sector}
                        </small>
                      </>
                    ) : (
                      <small>
                        Privately held. No directly associated public stock is
                        available.
                      </small>
                    )}
                  </span>
                  {r && (
                    <span>
                      {money(r.quote?.last, r.listing.unit)}
                      <small>{r.freshness}</small>
                    </span>
                  )}
                </button>
              ))
            )}
          </div>
          {q && (page > 1 || data.length === 10) && (
            <div className="between searchPages">
              <button
                disabled={page === 1}
                onClick={() => {
                  go(page - 1);
                  select(0);
                }}
              >
                Previous
              </button>
              <small>Page {page}</small>
              <button
                disabled={data.length < 10}
                onClick={() => {
                  go(page + 1);
                  select(0);
                }}
              >
                Next
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
