import exchanges from "../data/exchanges.json";
export type Calendar = {
  hours: string[][];
  holidays: string[];
  pre?: string;
  post?: string;
  special: Record<string, string[][]>;
  weekdays?: number[];
};
function dates(s: string) {
  return s.split(" ").map((d) => "2026-" + d.slice(0, 2) + "-" + d.slice(2));
}
function schedule(
  hours: string[][],
  closed: string,
  special: Calendar["special"] = {},
  pre?: string,
  post?: string,
): Calendar {
  return { hours, holidays: dates(closed), special, pre, post };
}
const us = schedule(
  [["09:30", "16:00"]],
  "0101 0119 0216 0403 0525 0619 0703 0907 1126 1225",
  { "2026-11-27": [["09:30", "13:00"]], "2026-12-24": [["09:30", "13:00"]] },
  "04:00",
  "20:00",
);
const india = schedule(
  [["09:15", "15:30"]],
  "0115 0126 0303 0326 0331 0403 0414 0501 0528 0626 0914 1002 1020 1110 1124 1225",
  { "2026-02-01": [["09:15", "15:30"]], "2026-11-08": [["14:15", "15:15"]] },
  "09:00",
);
const eu = schedule([["09:00", "17:30"]], "0101 0403 0406 0501 1225", {
  "2026-12-24": [["09:00", "14:05"]],
  "2026-12-31": [["09:00", "14:05"]],
});
export const calendars: Record<string, Calendar> = {
  NSE: india,
  BSE: india,
  NASDAQ: us,
  NYSE: us,
  "NYSE-American": us,
  TSE: schedule(
    [
      ["09:00", "11:30"],
      ["12:30", "15:30"],
    ],
    "0101 0102 0103 0112 0211 0223 0320 0429 0504 0505 0506 0720 0811 0921 0922 0923 1012 1103 1123 1231",
  ),
  LSE: schedule(
    [["08:00", "16:30"]],
    "0101 0403 0406 0504 0525 0831 1225 1228",
    { "2026-12-24": [["08:00", "12:30"]], "2026-12-31": [["08:00", "12:30"]] },
  ),
  Euronext: eu,
  "Euronext-AMS": eu,
  Xetra: schedule([["09:00", "17:30"]], "0101 0403 0406 0501 1224 1225 1231"),
  HKEX: schedule(
    [
      ["09:30", "12:00"],
      ["13:00", "16:00"],
    ],
    "0101 0217 0218 0219 0403 0406 0407 0501 0525 0619 0701 1001 1019 1225",
    { "2026-12-24": [["09:30", "12:00"]], "2026-12-31": [["09:30", "12:00"]] },
  ),
  KRX: schedule(
    [["09:00", "15:30"]],
    "0101 0216 0217 0218 0302 0501 0505 0525 0603 0817 0924 0925 1005 1009 1225 1231",
  ),
};
function add2027(
  calendar: Calendar,
  closed: string,
  early: Calendar["special"] = {},
) {
  calendar.holidays.push(...dates(closed).map((d) => "2027" + d.slice(4)));
  Object.assign(calendar.special, early);
}
add2027(us, "0101 0118 0215 0326 0531 0618 0705 0906 1125 1224", {
  "2027-11-26": [["09:30", "13:00"]],
});
add2027(india, "0126 0310 0322 0326 0414 0415 0419 0517 0616 1029");
add2027(
  calendars.TSE,
  "0101 0102 0103 0111 0211 0223 0322 0429 0503 0504 0505 0719 0811 0920 0923 1011 1103 1123 1231",
);
add2027(calendars.LSE, "0101 0326 0329 0503 0531 0830 1227 1228", {
  "2027-12-24": [["08:00", "12:30"]],
  "2027-12-31": [["08:00", "12:30"]],
});
add2027(eu, "0101 0326 0329", {
  "2027-12-24": [["09:00", "14:05"]],
  "2027-12-31": [["09:00", "14:05"]],
});
calendars.Xetra.special["2026-12-30"] = [["09:00", "14:00"]];
calendars.HKEX.special["2026-02-16"] = [["09:30", "12:00"]];
const clocks = new Map<string, Intl.DateTimeFormat>();
export function session(code: string, now = new Date()) {
  const zone = exchanges.find((e) => e.code === code)?.timezone || "UTC";
  if (!clocks.has(zone))
    clocks.set(
      zone,
      new Intl.DateTimeFormat("sv-SE", {
        timeZone: zone,
        dateStyle: "short",
        timeStyle: "short",
        hourCycle: "h23",
      }),
    );
  const [date, time] = clocks.get(zone)!.format(now).split(" ");
  const c = calendars[code];
  const calendar = !c
    ? "Unavailable"
    : c.holidays.some((d) => d.startsWith(date.slice(0, 4)))
      ? date.slice(0, 4) + " schedule"
      : "Regular hours only";
  const result = (status: string) => ({ time, status, calendar });
  if (!c) return result("Unknown");
  const special = c.special[date];
  if (!special && c.holidays.includes(date)) return result("Holiday");
  if (
    !special &&
    !(c.weekdays || [1, 2, 3, 4, 5]).includes(new Date(date).getUTCDay())
  )
    return result("Closed");
  const hours = special || c.hours;
  if (hours.some(([a, b]) => time >= a && time < b)) return result("Open");
  if (
    c.pre &&
    time >= (date === "2026-11-08" && c === india ? "14:00" : c.pre) &&
    time < hours[0][0]
  )
    return result("Pre-Market");
  if (c.post && time >= hours.at(-1)![1] && time < (special ? "17:00" : c.post))
    return result("After-Hours");
  return result("Closed");
}
