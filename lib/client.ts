import { create } from "zustand";
import { persist } from "zustand/middleware";
import { useEffect, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { Filters, Quote } from "./types";

export const usePrefs = create<{
  theme: string;
  currency: string;
  region: string;
  sector: string;
  recent: string[];
  set: (
    patch: Partial<{
      theme: string;
      currency: string;
      region: string;
      sector: string;
      recent: string[];
    }>,
  ) => void;
}>()(
  persist(
    (set) => ({
      theme: "light",
      currency: "INR",
      region: "Combined",
      sector: "",
      recent: [],
      set: (patch) => set(patch),
    }),
    { name: "tickline-v1", skipHydration: true },
  ),
);
export function endpoint(path: string, f: Filters = {}) {
  return (
    "/api/v1/" +
    path +
    "?" +
    new URLSearchParams(Object.entries(f).filter(([, v]) => !!v)).toString()
  );
}
export async function api<T>(path: string, f: Filters = {}): Promise<T> {
  const r = await fetch(endpoint(path, f));
  if (!r.ok) throw Error("Unable to load data");
  return r.json();
}
export function useFeed(scope: string, active: string) {
  const client = useQueryClient();
  const demo = process.env.NEXT_PUBLIC_TICKLINE_DEMO === "1";
  const [status, set] = useState(demo ? "Connected" : "Reconnecting");
  useEffect(() => {
    if (demo) {
      function online() {
        set("Connected");
      }
      function offline() {
        set("Offline");
      }
      window.addEventListener("online", online);
      window.addEventListener("offline", offline);
      return () => {
        window.removeEventListener("online", online);
        window.removeEventListener("offline", offline);
      };
    }
    let ws: WebSocket | undefined,
      stopped = false,
      attempt = 0,
      last = 0,
      received = 0,
      retry: ReturnType<typeof setTimeout> | undefined;
    const visible = new Set<Element>(),
      sent = new Set<string>(),
      timestamps = new Map<string, number>();
    const sync = () => {
      if (!ws || ws.readyState !== WebSocket.OPEN) return;
      const ids = new Set(
        [
          active,
          ...[...visible]
            .filter((el) => el.isConnected)
            .map((el) => el.getAttribute("data-symbol") || ""),
        ].filter(Boolean),
      );
      const wanted = new Set([...ids].slice(0, 30));
      const remove = [...sent].filter((id) => !wanted.has(id)),
        add = [...wanted].filter((id) => !sent.has(id));
      if (remove.length)
        ws.send(JSON.stringify({ type: "unsubscribe", symbols: remove }));
      if (add.length)
        ws.send(JSON.stringify({ type: "subscribe", symbols: add }));
      sent.clear();
      wanted.forEach((id) => sent.add(id));
    };
    const observer = new IntersectionObserver((items) => {
      items.forEach((item) => {
        if (item.isIntersecting) visible.add(item.target);
        else visible.delete(item.target);
      });
      sync();
    });
    const elements = new Set<Element>();
    const check = () => {
      for (const el of elements)
        if (!el.isConnected) {
          observer.unobserve(el);
          visible.delete(el);
          elements.delete(el);
        }
      document.querySelectorAll("[data-symbol]").forEach((el) => {
        if (!elements.has(el)) {
          elements.add(el);
          observer.observe(el);
        }
      });
      sync();
    };
    check();
    const observerTimer = setInterval(check, 600);
    function connect() {
      clearTimeout(retry);
      if (stopped || !navigator.onLine) {
        set("Offline");
        return;
      }
      if (ws && ws.readyState < 2) return;
      set(attempt ? "Polling" : "Reconnecting");
      ws = new WebSocket(
        (location.protocol === "https:" ? "wss://" : "ws://") +
          location.host +
          "/api/v1/ws",
      );
      last = Date.now();
      received = last;
      ws.onopen = () => {
        sent.clear();
        sync();
      };
      ws.onmessage = (e) => {
        const m = JSON.parse(e.data);
        last = Date.now();
        attempt = 0;
        if (m.type === "heartbeat") {
          received = last;
          set("Connected");
          return;
        }
        if (m.type !== "quotes") return;
        let changed = false;
        for (const q of m.quotes as Quote[]) {
          if (q.updated > (timestamps.get(q.listingId) || 0)) {
            timestamps.set(q.listingId, q.updated);
            changed = true;
          }
        }
        if (changed) {
          received = Date.now();
          set("Connected");
          void client.invalidateQueries({ queryKey: ["snapshot"] });
          void client.invalidateQueries({ queryKey: ["detail"] });
        }
      };
      ws.onclose = () => {
        if (!stopped) {
          set(navigator.onLine ? "Polling" : "Offline");
          retry = setTimeout(
            connect,
            Math.min(20000, 750 * 2 ** attempt++) + Math.random() * 500,
          );
        }
      };
      ws.onerror = () => ws?.close();
    }
    function offline() {
      set("Offline");
      ws?.close();
    }
    const monitor = setInterval(() => {
      if (ws && Date.now() - last > 30000) ws.close();
      else if (
        ws?.readyState === WebSocket.OPEN &&
        Date.now() - received > 12000
      )
        set("Polling");
    }, 3000);
    window.addEventListener("offline", offline);
    window.addEventListener("online", connect);
    connect();
    return () => {
      stopped = true;
      observer.disconnect();
      clearInterval(observerTimer);
      clearInterval(monitor);
      clearTimeout(retry);
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", connect);
      ws?.close();
    };
  }, [client, scope, active, demo]);
  return status;
}
export const num = (n: number, d = 2, indian = false) =>
  n.toLocaleString(indian ? "en-IN" : "en-US", {
    minimumFractionDigits: d,
    maximumFractionDigits: d,
  });
export const signed = (n: number) => (n > 0 ? "+" : "") + num(n);
export function money(
  value: number | string | null | undefined,
  currency: string,
  compact = false,
  full = false,
) {
  if (value == null) return "—";
  const n = Number(value),
    inr = currency === "INR";
  const symbol =
    (
      { INR: "₹", USD: "$", JPY: "¥", GBP: "£", EUR: "€", GBp: "p" } as Record<
        string,
        string
      >
    )[currency] || currency + " ";
  if (compact) {
    const scales: [number, string, string][] = inr
      ? [
          [1e12, "L Cr", " lakh crore"],
          [1e7, "Cr", " crore"],
          [1e5, "L", " lakh"],
        ]
      : [
          [1e12, "T", " trillion"],
          [1e9, "B", " billion"],
          [1e6, "M", " million"],
        ];
    for (const [v, short, long] of scales)
      if (n >= v)
        return (
          symbol + num(n / v, 2, inr) + (full ? long : (inr ? " " : "") + short)
        );
  }
  return currency === "GBp" ? num(n) + "p" : symbol + num(n, 2, inr);
}
export const clock = (ms: number, zone?: string) =>
  new Date(ms).toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZone: zone,
  });
