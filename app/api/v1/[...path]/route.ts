import { ZodError } from "zod";
import { serveMark } from "../../../../server/marks";
import { Engine } from "../../../../server/engine";
import { ApiError, route } from "../../../../server/resources";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// This handler is exclusively for the public demo. The local HTTP server handles
// directory mode before requests reach Next.js.
let ready: Promise<Engine> | undefined;
async function initialize() {
  const engine = new Engine("mock");
  await engine.init();
  return engine;
}

export async function GET(request: Request) {
  const headers = { "Cache-Control": "no-store" };
  try {
    const mark = new URL(request.url).pathname.match(
      /^\/api\/v1\/marks\/([\w-]+)$/,
    );
    if (mark) return await serveMark(mark[1]);
    const engine = await (ready ??= initialize());
    await engine.poll(true);
    return Response.json(route(engine, new URL(request.url)), { headers });
  } catch (error) {
    const status =
      error instanceof ApiError
        ? error.status
        : error instanceof ZodError || error instanceof URIError
          ? 400
          : 500;
    const message =
      error instanceof ApiError
        ? error.message
        : status === 400
          ? "Invalid parameters"
          : "Request failed";
    return Response.json(
      { error: { code: status, message } },
      { status, headers },
    );
  }
}
