// Shams Point's MCP server: the one door for the page, its own agent and other sites' agents.
// Plain JSON-RPC 2.0 over POST /mcp. It keeps no session, and it stores only
// the slot, the watt-hours and a random code. It never asks who the person is or why.
import { CONFIG, MAX_WH, checkReservation, findSlots, pointFacts } from "../js/point.js";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Accept, MCP-Protocol-Version, Mcp-Session-Id",
  "Access-Control-Max-Age": "86400",
};

const OFFSET = { type: "string", description: "The asker's UTC offset, copied from the request, such as +02:00." };
const WH = { type: "integer", minimum: 1, maximum: 5000, description: `Watt-hours to charge. One slot gives at most ${MAX_WH}.` };

export const TOOLS = [
  {
    name: "point_facts",
    description: "Read this charging point's hours, sockets, most watt-hours per slot, price and rules. Changes nothing.",
    inputSchema: { type: "object", additionalProperties: false, required: ["utcOffset"], properties: { utcOffset: OFFSET } },
    annotations: { readOnlyHint: true },
  },
  {
    name: "find_slots",
    description: "List the free charging slots that finish by a time. When none does, it returns the next free ones in nextSlots. Call it before naming any slot. Changes nothing.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["wh", "readyBy", "utcOffset"],
      properties: {
        wh: WH,
        readyBy: { type: "string", description: "When the charge must be finished, as YYYY-MM-DD HH:MM, copied from the request." },
        utcOffset: OFFSET,
      },
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: "reserve_slot",
    description: "Hold one slot and return its pickup code. Call it only when the request says to reserve and names a slot id, and call it once. It can be undone with cancel_reservation.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["slotId", "wh", "utcOffset"],
      properties: {
        slotId: { type: "string", maxLength: 20, description: "Slot id from find_slots, such as 20270102-0900-A." },
        wh: WH,
        utcOffset: OFFSET,
      },
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
  },
  {
    name: "cancel_reservation",
    description: "Free a reserved slot, given its pickup code. Call it only when the request asks to cancel.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["code"],
      properties: { code: { type: "string", maxLength: 12, description: "The pickup code, such as SH-7K2QPM." } },
    },
    annotations: { readOnlyHint: false, destructiveHint: true },
  },
];

// No 0, O, 1, I or L, which are easy to misread.
const LETTERS = "23456789ABCDEFGHJKMNPQRSTUVWXYZ";

export function newCode() {
  const bytes = crypto.getRandomValues(new Uint8Array(6));
  return `SH-${[...bytes].map((b) => LETTERS[b % LETTERS.length]).join("")}`;
}

/** Reservations in a D1 database. */
export class D1Store {
  constructor(db) {
    this.db = db;
  }

  async taken() {
    const { results } = await this.db.prepare("SELECT slot_id FROM reservations").all();
    return new Set(results.map((row) => row.slot_id));
  }

  /** False when someone else took the slot first: slot_id is the primary key. */
  async add(slotId, code, wh, now) {
    await this.db.prepare("DELETE FROM reservations WHERE created_at < ?").bind(now - 5 * 86400000).run();
    const done = await this.db
      .prepare("INSERT INTO reservations (slot_id, code, wh, created_at) VALUES (?, ?, ?, ?) ON CONFLICT DO NOTHING")
      .bind(slotId, code, wh, now)
      .run();
    return done.meta.changes === 1;
  }

  async remove(code) {
    const done = await this.db.prepare("DELETE FROM reservations WHERE code = ?").bind(code).run();
    return done.meta.changes > 0;
  }
}

/** Run one tool. Refusals come back as {ok: false, reason}. */
export async function callTool(name, args, store, now = Date.now()) {
  if (name === "point_facts") return pointFacts(now, args);
  if (name === "find_slots") return findSlots(args, await store.taken(), now);
  if (name === "reserve_slot") {
    const check = checkReservation(args, await store.taken(), now);
    if (!check.ok) return check;
    const code = newCode();
    if (!(await store.add(check.slot.id, code, args.wh, now))) {
      return { ok: false, reason: "That slot has just been taken. Look for free slots again." };
    }
    return { ok: true, code, slot: check.slot, wh: args.wh, price: CONFIG.price, place: CONFIG.place };
  }
  if (name === "cancel_reservation") {
    const removed = await store.remove(String(args.code ?? "").trim().toUpperCase());
    return removed ? { ok: true, cancelled: true } : { ok: false, reason: "No reservation has that code." };
  }
  return null;
}

/** The JSON-RPC result or error for one message. Null for a notification. */
export async function answer(message, store) {
  const { id, method, params } = message ?? {};
  if (message?.jsonrpc !== "2.0" || typeof method !== "string") {
    return { jsonrpc: "2.0", id: id ?? null, error: { code: -32600, message: "Invalid request" } };
  }
  if (id === undefined) return null;
  const reply = (result) => ({ jsonrpc: "2.0", id, result });
  if (method === "initialize") {
    return reply({
      protocolVersion: "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "shams-point", title: CONFIG.name, version: "1.0.0" },
      instructions: "Charging slots for portable batteries. Never send names or reasons.",
    });
  }
  if (method === "ping") return reply({});
  if (method === "tools/list") return reply({ tools: TOOLS });
  if (method === "tools/call") {
    const args = params?.arguments;
    const value = await callTool(params?.name, args && typeof args === "object" ? args : {}, store);
    if (value === null) return { jsonrpc: "2.0", id, error: { code: -32602, message: "Unknown tool" } };
    return reply({ content: [{ type: "text", text: JSON.stringify(value) }], isError: false });
  }
  return { jsonrpc: "2.0", id, error: { code: -32601, message: "Method not found" } };
}

/** Handle POST /mcp. */
export async function handleMcp(request, store) {
  if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
  if (request.method !== "POST") return new Response("Use POST.", { status: 405, headers: { ...CORS, Allow: "POST, OPTIONS" } });
  const headers = { ...CORS, "Content-Type": "application/json", "Cache-Control": "no-store" };
  let message;
  try {
    const text = await request.text();
    if (text.length > 20000) return new Response("Too large.", { status: 413, headers: CORS });
    message = JSON.parse(text);
  } catch {
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }), { status: 400, headers });
  }
  try {
    const result = await answer(message, store);
    return result ? new Response(JSON.stringify(result), { headers }) : new Response(null, { status: 202, headers: CORS });
  } catch (error) {
    console.error(error);
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: message?.id ?? null, error: { code: -32603, message: "The charging point could not answer. Try again." } }), { status: 500, headers });
  }
}
