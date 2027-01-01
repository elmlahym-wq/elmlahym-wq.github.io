// Cloudflare Worker entry: POST /mcp is the booking desk. Everything else is a static file.
// @ts-ignore plain JavaScript module
import { D1Store, handleMcp } from "./mcp.js";

export default {
  async fetch(request: Request, env: any): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname === "/mcp") return handleMcp(request, new D1Store(env.DB));
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return new Response("Not found", { status: 404 });
  },
};
