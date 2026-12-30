import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import { WebSocketServer, WebSocket } from "ws";
import { z } from "zod";
import type { Engine } from "./engine";
import { key } from "./providers";
import { ApiError, route } from "./resources";
export { route };
import { serveMark } from "./marks";
import { sendLogo, syncLogos } from "./logos";

export function createApi(
  engine: Engine,
  next?: (req: IncomingMessage, res: ServerResponse) => void,
  upgrade?: (...args: Parameters<import("node:http").Server["emit"]>) => void,
) {
  const limits = new Map<string, { start: number; count: number }>();
  const allow = (req: IncomingMessage) => {
    const origin = req.headers.origin;
    return (
      !origin ||
      origin === (process.env.APP_ORIGIN || "http://" + req.headers.host)
    );
  };
  function quota(req: IncomingMessage) {
    const ip = req.socket.remoteAddress || "";
    let record = limits.get(ip);
    if (!record || Date.now() - record.start > 60000) {
      record = { start: Date.now(), count: 0 };
      limits.set(ip, record);
    }
    return ++record.count <= 240;
  }
  const server = createServer((req, res) => {
    if (!req.url?.startsWith("/api/")) {
      if (next) return next(req, res);
      res.writeHead(404).end();
      return;
    }
    res.setHeader("Content-Type", "application/json");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("Vary", "Origin");
    try {
      if (!allow(req)) throw new ApiError(403, "Origin rejected");
      if (req.headers.origin)
        res.setHeader("Access-Control-Allow-Origin", req.headers.origin);
      const mark = req.url.match(/^\/api\/v1\/marks\/([\w-]+)$/);
      if (mark && req.method === "GET") {
        void serveMark(mark[1])
          .then(async (response) => {
            const bytes = Buffer.from(await response.arrayBuffer());
            res
              .writeHead(response.status, Object.fromEntries(response.headers))
              .end(bytes);
          })
          .catch(() => res.writeHead(503).end());
        return;
      }
      const logo = req.url.match(
        /^\/api\/v1\/logos\/(brand|company)\/([a-zA-Z0-9._:-]{1,80})\?v=(\d+)$/,
      );
      if (logo && req.method === "GET") {
        void sendLogo(res, logo[1], logo[2], logo[3]).catch(() =>
          res.writeHead(503).end(),
        );
        return;
      }
      if (!quota(req)) throw new ApiError(429, "Too many requests");
      if (req.method === "OPTIONS") {
        res.writeHead(204).end();
        return;
      }
      if (req.method !== "GET") throw new ApiError(405, "GET required");
      if (!req.url.startsWith("/api/v1/"))
        throw new ApiError(404, "Unknown version");
      res.end(
        JSON.stringify(route(engine, new URL(req.url, "http://localhost"))),
      );
    } catch (e) {
      const status =
        e instanceof ApiError
          ? e.status
          : e instanceof z.ZodError || e instanceof URIError
            ? 400
            : 500;
      res.writeHead(status).end(
        JSON.stringify({
          error: {
            code: status,
            message:
              e instanceof ApiError
                ? e.message
                : status === 400
                  ? "Invalid parameters"
                  : "Request failed",
          },
        }),
      );
    }
  });
  const ws = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  server.on("upgrade", (req, socket, head) => {
    if (req.url !== "/api/v1/ws") {
      if (upgrade) return upgrade("upgrade", req, socket, head);
      socket.destroy();
      return;
    }
    if (
      !allow(req) ||
      !quota(req) ||
      ws.clients.size >= 500 ||
      (process.env.APP_ORIGIN?.startsWith("https://") &&
        req.headers["x-forwarded-proto"] !== "https")
    ) {
      socket.destroy();
      return;
    }
    ws.handleUpgrade(req, socket, head, (client) =>
      ws.emit("connection", client, req),
    );
  });
  const subs = new Map<WebSocket, Map<string, number>>();
  const alive = new Set<WebSocket>();
  ws.on("connection", (client) => {
    const ids = new Map<string, number>();
    subs.set(client, ids);
    alive.add(client);
    let messages = 0;
    const reset = setInterval(() => {
      messages = 0;
    }, 1000);
    function remove(id: string) {
      if (!ids.delete(id)) return;
      const n = (engine.refs.get(id) || 1) - 1;
      if (n) engine.refs.set(id, n);
      else engine.refs.delete(id);
    }
    client.on("pong", () => alive.add(client));
    client.on("error", () => client.terminate());
    client.on("close", () => {
      clearInterval(reset);
      ids.forEach((_, id) => remove(id));
      subs.delete(client);
      alive.delete(client);
    });
    client.on("message", (data) => {
      try {
        if (++messages > 15) throw Error();
        const m = z
          .strictObject({
            type: z.enum(["subscribe", "unsubscribe"]),
            symbols: z.array(key).max(30),
          })
          .parse(JSON.parse(data.toString()));
        if (m.type === "unsubscribe") m.symbols.forEach(remove);
        else {
          const selected = new Set([...ids.keys(), ...m.symbols]);
          if (
            selected.size > 30 ||
            m.symbols.some((id) => !engine.listings.has(id))
          )
            throw Error();
          for (const id of m.symbols)
            if (!ids.has(id)) {
              ids.set(id, 0);
              engine.refs.set(id, (engine.refs.get(id) || 0) + 1);
            }
        }
        client.send(
          JSON.stringify({ type: "subscribed", symbols: [...ids.keys()] }),
        );
      } catch {
        client.close(1008, "Invalid subscription");
      }
    });
  });
  const refreshLogos = () => {
    if (engine.mode !== "mock")
      void syncLogos((...args) => engine.setLogo(...args));
  };
  refreshLogos();
  const timers = [
    setInterval(refreshLogos, 10000),
    setInterval(() => void engine.fetchChart(), 3000),
    setInterval(() => {
      for (const [client, ids] of subs) {
        if (
          client.readyState !== WebSocket.OPEN ||
          client.bufferedAmount > 256000
        )
          continue;
        const quotes = [];
        for (const [id, last] of ids) {
          const q = engine.quotes.get(id);
          if (q && q.updated > last) {
            quotes.push(q);
            ids.set(id, q.updated);
          }
        }
        if (quotes.length)
          client.send(JSON.stringify({ type: "quotes", quotes }));
      }
    }, 750),
    setInterval(() => {
      for (const client of ws.clients) {
        if (!alive.delete(client)) {
          client.terminate();
          continue;
        }
        client.ping();
        client.send('{"type":"heartbeat"}');
      }
      for (const [ip, r] of limits)
        if (Date.now() - r.start > 60000) limits.delete(ip);
    }, 12000),
    setInterval(() => void engine.poll(), 1000),
    setInterval(
      () => void engine.poll(true),
      engine.mode === "mock" ? 5000 : 15000,
    ),
    setInterval(() => void engine.updateFx(), 300000),
    setInterval(() => void engine.sync(), 900000),
    setInterval(() => void engine.persist(), 15000),
  ];
  server.on("close", () => {
    timers.forEach(clearInterval);
    ws.close();
  });
  return { server, ws };
}
