# Shams Point

The demo charging point that [Saat](../) talks to: https://shams-point.higgsfield.app

People book on the page. Agents book through the site's own agent (`/shams_point`) or its MCP server (`/mcp`). All three use the same four tools, so there is one set of rules. It asks for no name and no reason. The bookings are real records, but there is no physical place.

## Run a point of your own

1. Change `CONFIG` in `js/point.js`: name, opening hours, sockets, watts, price and your UTC offset.
2. Put your address in `shams_point.hocon` and `agent-manifest.json`, then build with the agentify-website skill's `build_network.mjs`.
3. Run `./deploy-files.sh public` to collect the public files.
4. Deploy on Cloudflare Workers, or a host that runs them: `server/entry.ts` is the entry, `public` holds the static files, and the D1 database (binding `DB`) gets `migrations/0001_reservations.sql`.
5. To connect it to your copy of Saat, put your network address in `saat_home.hocon` and `allowed_peers`, and your page in `js/ask.js`.

Before real use, add a limit on how many slots one visitor can hold. This demo has none.

Tests: `node --test "tests/*.test.mjs"`
