import next from "next";
import env from "@next/env";
env.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production");
const { createApi } = await import("./api");
const { Engine } = await import("./engine");
const engine = new Engine();
const port = Number(process.env.PORT || 3000);
const hostname = process.env.BIND_ADDRESS || "127.0.0.1";
const app = next({
  dev: process.env.NODE_ENV !== "production",
  port,
  hostname,
  webpack: true,
});
await Promise.all([app.prepare(), engine.init()]);
const handler = app.getRequestHandler();
const handleUpgrade = app.getUpgradeHandler();
const { server, ws } = createApi(engine, handler, (_, req, socket, head) =>
  handleUpgrade(req, socket, head),
);
server.listen(port, hostname, () =>
  console.log("Tickline (" + engine.mode + ") http://" + hostname + ":" + port),
);
function shutdown() {
  for (const client of ws.clients) client.terminate();
  server.close(() => void app.close().then(() => process.exit(0)));
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
