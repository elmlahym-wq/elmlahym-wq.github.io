import test from "node:test";
import assert from "node:assert/strict";
import { MAX_WH, findSlots, offsetMinutes, openSlots, readTime } from "../js/point.js";
import { TOOLS, answer, callTool, handleMcp } from "../server/mcp.js";

const NOW = Date.UTC(2027, 0, 2, 8, 30); // 10:30 at +02:00
const Z = "+02:00";

class MemoryStore {
  rows = new Map();
  async taken() { return new Set(this.rows.keys()); }
  async add(slot, code) { if (this.rows.has(slot)) return false; this.rows.set(slot, code); return true; }
  async remove(code) { for (const [s, c] of this.rows) if (c === code) { this.rows.delete(s); return true; } return false; }
}

test("offsets and times are read strictly", () => {
  assert.equal(offsetMinutes("-08:00"), -480);
  assert.equal(offsetMinutes("+05:30"), 330);
  assert.equal(offsetMinutes("UTC+02:00"), 120);
  for (const bad of ["2", "+2:00", "+19:00", undefined]) assert.equal(offsetMinutes(bad), null);
  assert.equal(readTime("2027-02-31 10:00"), null);
  assert.equal(readTime("2027-01-02 25:00"), null);
});

test("no slot that has started is offered, and the last one ends at closing time", () => {
  const slots = openSlots(NOW, 120);
  assert.equal(slots[0].from, "2027-01-02 11:00");
  assert.equal(slots.filter((s) => s.from.startsWith("2027-01-02")).at(-1).ready, "2027-01-02 21:00");
});

test("a slot that ends exactly at the deadline fits, one minute less does not", () => {
  const ask = (readyBy) => findSlots({ wh: 250, readyBy, utcOffset: Z }, new Set(), NOW);
  assert.deepEqual(ask("2027-01-02 13:00").slots.map((s) => s.id), ["20270102-1100-A"]);
  const late = ask("2027-01-02 12:59");
  assert.equal(late.slots.length, 0);
  assert.equal(late.nextSlots[0].id, "20270102-1100-A");
});

test("watt-hours are limited to what one slot can give", () => {
  const ask = (wh) => findSlots({ wh, readyBy: "2027-01-02 18:00", utcOffset: Z }, new Set(), NOW);
  assert.equal(ask(MAX_WH).ok, true);
  assert.equal(ask(MAX_WH + 1).ok, false);
  assert.equal(ask(0).ok, false);
  assert.equal(ask(1.5).ok, false);
});

test("reserve, refuse a second time, offer the next socket, cancel", async () => {
  const store = new MemoryStore();
  const args = { slotId: "20270102-1100-A", wh: 250, utcOffset: Z };
  const first = await callTool("reserve_slot", args, store, NOW);
  assert.match(first.code, /^SH-[2-9A-Z]{6}$/);
  assert.equal((await callTool("reserve_slot", args, store, NOW)).ok, false);
  const free = await callTool("find_slots", { wh: 250, readyBy: "2027-01-02 13:00", utcOffset: Z }, store, NOW);
  assert.equal(free.slots[0].id, "20270102-1100-B");
  assert.equal((await callTool("cancel_reservation", { code: "SH-NOPE22" }, store, NOW)).ok, false);
  assert.equal((await callTool("cancel_reservation", { code: first.code.toLowerCase() }, store, NOW)).ok, true);
  assert.equal(store.rows.size, 0);
});

test("made-up and past slots are refused", async () => {
  for (const slotId of ["20270102-0900-A", "20270102-1100-Z", "x"]) {
    assert.equal((await callTool("reserve_slot", { slotId, wh: 100, utcOffset: Z }, new MemoryStore(), NOW)).ok, false);
  }
});

test("no tool can take a name, a phone number or a reason", () => {
  const fields = new Set(TOOLS.flatMap((t) => Object.keys(t.inputSchema.properties)));
  assert.deepEqual([...fields].sort(), ["code", "readyBy", "slotId", "utcOffset", "wh"]);
  assert.ok(TOOLS.every((t) => t.inputSchema.additionalProperties === false));
});

test("the MCP endpoint answers any site's browser", async () => {
  const call = (body) => handleMcp(new Request("https://p.example/mcp", { method: "POST", body }), new MemoryStore());
  const list = await call(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }));
  assert.equal(list.headers.get("access-control-allow-origin"), "*");
  assert.equal((await list.json()).result.tools.length, 4);
  assert.equal((await call("{")).status, 400);
  assert.equal((await call(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }))).status, 202);
  assert.equal((await answer({ jsonrpc: "2.0", id: 2, method: "nope" }, null)).error.code, -32601);
});
