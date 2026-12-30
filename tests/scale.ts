// Isolated synthetic directory benchmark. No network or provider credentials.
import { Engine } from "../server/engine";
import seed from "../data/companies.json";
import type { Company, Brand } from "../lib/types";
const count = Number(process.argv[2] || 100_123);
const e = new Engine("mock");
const companies = Array.from({ length: count }, (_, i) => {
  const c = seed[i % seed.length],
    id = "synthetic-" + i;
  return {
    ...c,
    id,
    name: "Test issuer " + i,
    legalName: "Business " + i,
    aliases: [],
    listings: [
      {
        ...c.listings[0],
        id: "XNAS-" + i,
        ticker: "STK" + i,
        symbol: "STK" + i,
      },
    ],
  };
});
console.time("Catalog and fuzzy index");
const harness = e as unknown as {
  catalog: (companies: Company[], brands: Brand[]) => void;
};
harness.catalog(companies, []);
console.timeEnd("Catalog and fuzzy index");
console.time("Fuzzy lookup");
console.log(
  "Result",
  e.search("STK" + (count - 1), "Combined", "INR", 1, 5)[0]?.company?.name,
);
console.timeEnd("Fuzzy lookup");
if (
  e.search("Test issuer", "Combined", "INR", count, 1)[0]?.company?.id !==
  "synthetic-" + (count - 1)
)
  throw Error("Missing tail of paginated search");
console.time("Metadata-only comparison");
console.log("Total issuers", e.snapshot({ page: "2" }).total);
console.timeEnd("Metadata-only comparison");
console.log("RSS in MiB", Math.round(process.memoryUsage().rss / 1024 / 1024));
