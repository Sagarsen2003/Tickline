import { beforeAll, afterAll, it, expect } from "vitest";
import { once } from "node:events";
import { WebSocket } from "ws";
import { Engine } from "../server/engine";
import { createApi } from "../server/api";
const engine = new Engine("mock");
const { server, ws } = createApi(engine);
let base = "";
beforeAll(async () => {
  await engine.init();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  if (typeof address === "object" && address)
    base = "http://127.0.0.1:" + address.port + "/api/v1/";
});
afterAll(() => {
  for (const c of ws.clients) c.terminate();
  server.close();
});
const get = async (path: string) => (await fetch(base + path)).json();
it("serves all REST resources and rejects invalid parameters", async () => {
  for (const path of [
    "companies",
    "companies/reliance",
    "companies/reliance/brands",
    "quotes?symbols=AAPL,RELIANCE.NS",
    "sectors",
    "sectors/Technology/peers",
    "market-cap-share",
    "industry-share",
    "fx-rates",
    "exchanges",
    "exchanges/status",
    "health",
    "brands",
    "coverage",
  ])
    expect((await fetch(base + path)).status, path).toBe(200);
  expect((await get("companies?limit=1000")).error.code).toBe(400);
  expect((await get("companies/nope")).error.code).toBe(404);
  expect((await get("companies?currency=XXX")).error.code).toBe(400);
  expect(
    (
      await fetch(base + "health", {
        headers: { Origin: "https://other.example" },
      })
    ).status,
  ).toBe(403);
});
it("matches brands, private names, secondary listings and typos", async () => {
  for (const [q, id] of [
    ["JiO", "reliance"],
    ["Youtub", "googl"],
    ["500325", "reliance"],
    ["LinkedIn", "msft"],
    ["Zudio", "trent"],
  ])
    expect((await get("search?q=" + q))[0].company.id).toBe(id);
  expect((await get("search?q=LEGO"))[0].company).toBeNull();
  expect((await get("companies?exchange=BSE")).rows[0].listing.exchange).toBe(
    "BSE",
  );
});
it("holds sorted order across ticks until refresh", async () => {
  const before = engine.snapshot({});
  const q = before.rows[0].quote!;
  engine.ingest({ ...q, last: "1", low: "1", updated: q.updated + 1 });
  expect(engine.snapshot({ order: before.order }).rows[0].id).toBe(
    before.rows[0].id,
  );
  expect(engine.snapshot({}).rows[0].id).not.toBe(before.rows[0].id);
});
it("deduplicates reference counts and unsubscribes on close", async () => {
  const a = new WebSocket(base.replace("http", "ws") + "ws"),
    b = new WebSocket(base.replace("http", "ws") + "ws");
  await Promise.all([once(a, "open"), once(b, "open")]);
  const id = "XNAS-MSFT";
  for (const client of [a, b]) {
    client.send(JSON.stringify({ type: "subscribe", symbols: [id, id] }));
    await once(client, "message");
  }
  expect(engine.refs.get(id)).toBe(2);
  expect(
    JSON.parse((await once(a, "message"))[0].toString()).quotes[0].listingId,
  ).toBe(id);
  a.send(JSON.stringify({ type: "unsubscribe", symbols: [id] }));
  await once(a, "message");
  expect(engine.refs.get(id)).toBe(1);
  a.close();
  b.close();
  await expect.poll(() => engine.refs.size).toBe(0);
});
