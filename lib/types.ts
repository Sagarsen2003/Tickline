import type companies from "../data/companies.json";
import type reports from "../data/reports.json";
import type brands from "../data/brands.json";
import type exchanges from "../data/exchanges.json";
type Seed = (typeof companies)[number];
export type Identity = {
  website?: string | null;
  logoUrl?: string | null;
  logoSource?: string | null;
  logoVerifiedAt?: string | null;
};
export type Company = Omit<
  Seed,
  "shares" | "sharesAsOf" | "sharesSource" | "seed" | "listings"
> &
  Identity & {
    listings: Listing[];
    lei?: string | null;
    cik?: string | null;
    source?: string | null;
    shares: string | null;
    sharesAsOf: string | null;
    sharesSource: string | null;
    seed?: Seed["seed"];
  };
export type Listing = Seed["listings"][number] & {
  isin?: string | null;
  segment?: string | null;
  source?: string | null;
};
export type Brand = Omit<
  (typeof brands)[number],
  "parentCompanyId" | "website"
> &
  Identity & {
    parentCompanyId: string | null;
  };
export type Report = Omit<(typeof reports)[number], "companyId"> &
  Identity & {
    companyId: string | null;
    brandId?: string | null;
    name: string;
  };
export type Mode = "mock" | "live" | "delayed" | "directory" | "eod";
export type Quote = {
  listingId: string;
  last: string;
  previous: string;
  high: string;
  low: string;
  volume: string;
  provider: string;
  mode: Mode;
  updated: number;
  history: number[];
  historyTimes?: number[];
  issuerCap?: string;
  cached?: boolean;
};
export type Rate = {
  base: string;
  quote: string;
  rate: string;
  updated: number;
  provider: string;
};
export type Exchange = (typeof exchanges)[number];
export type Market = Exchange & {
  companies: number;
  listings: number;
  sme: number;
  time: string;
  status: string;
  coverage: string;
  provider: string;
  calendar: string;
};
export type Row = Company &
  ListingFields & {
    quote: Quote | null;
    change: number | null;
    pct: number | null;
    cap: string | null;
    weight: number | null;
    freshness: string;
    fxStatus: string;
    coverage: string;
  };
type ListingFields = { listing: Listing };
export type Hit = { company: Row | null; brand: Brand | null };
export type IndexQuote = {
  name: string;
  exchange: string;
  flag: string;
  price: number;
  pct: number;
  history: number[];
  historyTimes?: number[];
};
export type Summary = {
  rows: Row[];
  total: number;
  eligible: number;
  sum: string;
  top: Row[];
  gainers: number;
  losers: number;
  neutral: number;
  stale: number;
  order: string;
  time: number;
  indices: IndexQuote[];
  mode: Mode;
};
export type Info = {
  directory: DirectoryReport;
  markets: Market[];
  sectors: string[];
  industries: string[];
  currencies: string[];
  native: string[];
  mode: Mode;
  reports: Report[];
  total: number;
};
export type DirectoryReport = {
  total: number;
  listings: number;
  venues: number;
  missing: string[];
  sme: number;
  logos: { verified: number; missing: number; percentage: number };
  brands: { total: number; verified: number };
  countries: { country: string; companies: number }[];
  synced: string | null;
  issues: string[];
  queued: number;
};
export type Filters = Record<string, string>;
export const regions = ["Combined", "India only", "Global only"];
export const sorts = ["cap", "name", "price", "pct", "weight", "volume"];
