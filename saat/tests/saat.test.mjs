// node --test "tests/*.test.mjs"
import assert from "node:assert/strict";
import test from "node:test";
import { AskGuard } from "../ask-guard.js";
import { askRules, askText, outsideNeed } from "../js/ask.js";
import { Home } from "../js/home.js";
import { planHours } from "../js/plan-hours.js";
import { plan } from "../js/planner.js";
import { registerActions as shared } from "../bridge/bridge-actions.js";

const at = (hour, minute = 10) => () => new Date(2027, 0, 2, hour, minute);
const homeAt = (hour) => new Home({ now: at(hour) });
const bare = (devices, charge = 100) => ({
  battery: { volts: 10, ampHours: 100, charge, reserve: 50, inverter: 100 },
  solar: { panelWatts: 0, sunFrom: 7, sunTo: 17, panelShare: 65 }, devices, packWh: 0, topUps: [],
});
const device = (id, category, watts, hours, from = 0, to = 0) => ({ id, name: id, category, watts, count: 1, hours, from, to });

test("energy above the reserve is shared, medical first", () => {
  // 1000 Wh full, 500 usable. Medical takes 480, so 20 Wh is left for the lamp.
  const result = plan(bare([device("lamp", "light", 20, 5), device("cooler", "medical", 20, 24)]), 12);
  assert.deepEqual(result.devices.map((d) => [d.id, d.gotHours, d.status]), [["cooler", 24, "full"], ["lamp", 1, "partial"]]);
  assert.ok(Math.min(...result.levels) >= result.floorWh - 1e-6);
});

test("the plan says when energy runs out, and how much is missing", () => {
  const { devices, missingWh } = plan(bare([device("cooler", "medical", 50, 24)]), 12);
  assert.equal(devices[0].gotHours, 10);
  assert.equal(devices[0].firstMissing, 20);
  assert.equal(missingWh, 700);
});

test("a bad figure is refused and nothing changes", () => {
  const home = homeAt(13);
  const before = JSON.stringify(home.data);
  for (const done of [home.setPower({ charge: 140 }), home.setPower({ volts: NaN }), home.setDevice({ name: "x" }), home.setDevice({ id: "d99", watts: 5 }), home.addTopUp({ wh: 100, readyAt: "soon" }), home.addTopUp({ wh: 100, readyAt: "2027-01-05 10:00" })]) {
    assert.equal(done.ok, false);
    assert.ok(done.reason);
  }
  assert.equal(JSON.stringify(home.data), before);
});

test("what_if saves nothing", () => {
  const home = homeAt(13);
  const before = JSON.stringify(home.data);
  assert.ok(home.whatIf({ turnOff: ["d6"], panelShare: 20 }).plan.shortWhTotal > 0);
  assert.equal(JSON.stringify(home.data), before);
});

test("the example home is short of medical energy at 13:00, and the pack it asks for fixes that", () => {
  const home = homeAt(13);
  assert.equal(home.plan().medicalShort, true);
  const need = outsideNeed(home);
  assert.ok(need.wh <= home.data.packWh);
  assert.equal(home.addTopUp({ wh: need.wh, readyAt: need.readyBy }).ok, true);
  assert.equal(home.plan().medicalShort, false);
});

test("at every half hour, the ask names no device and passes the guard", () => {
  for (let half = 0; half < 48; half += 1) {
    const home = new Home({ now: at(Math.floor(half / 2), (half % 2) * 30) });
    const guard = new AskGuard({ rules: () => askRules(home), privateWords: () => home.data.devices.map((d) => d.name) });
    if (!outsideNeed(home).needed) continue;
    const made = askText(home, { kind: "find" });
    assert.match(made.text, /^Charge \d+ Wh, ready by 2027-01-0[23] \d\d:\d0 \(UTC[+-]\d\d:\d\d\)\. Which slots fit\?$/);
    assert.ok(made.text.length <= 140, "The consent card shows 140 characters.");
    assert.equal(guard.check(made.text).ok, true);
  }
});

test("the guard stops reasons, changed numbers and other sentences", async () => {
  const home = homeAt(13);
  const log = [];
  const guard = new AskGuard({ rules: () => askRules(home), privateWords: () => ["medical", ...home.data.devices.map((d) => d.name)], onRecord: (e) => log.push(e.result) });
  const { text } = askText(home, { kind: "find" });
  for (const bad of [`${text} It is for an insulin cooler.`, `${text} Urgent.`, text.replace("300", "299"), text.replace("2027", "2028"), "Hello", "", undefined, `Note\n${text}`]) {
    assert.equal(guard.check(bad).ok, false, String(bad));
    await assert.rejects(guard.review({ requestText: bad, peerLabel: "P" }, () => assert.fail("The card opened.")), /Nothing was sent/);
  }
  assert.equal(await guard.review({ requestText: text }, async () => "always"), "allow");
  assert.equal(await guard.review({ requestText: text }, async () => "decline"), "decline");
  assert.deepEqual(log.slice(-2), ["sent", "declined"]);
  assert.equal(guard.check(askText(home, { kind: "reserve", slotId: "20270102-1700-B" }).text).ok, true);
  assert.equal(askText(home, { kind: "reserve", slotId: "for my mother" }).ok, false);
});

test("a saved home loads again, and a broken one is replaced", () => {
  const saved = new Map();
  const storage = { getItem: (k) => saved.get(k) ?? null, setItem: (k, v) => saved.set(k, v) };
  new Home({ storage, now: at(9) }).setPower({ charge: 42 });
  assert.equal(new Home({ storage, now: at(9) }).data.battery.charge, 42);
  saved.set("saat.home.v1", '{"devices":1}');
  assert.equal(new Home({ storage, now: at(9) }).data.example, true);
});

test("other sites get the calculation only, as a read", () => {
  const actions = [];
  shared({ register: (a) => actions.push(a) });
  assert.deepEqual(actions.map((a) => [a.name, a.effect]), [["plan_hours", "read"]]);
  const answer = planHours.run({ startHour: 12, volts: 12, ampHours: 100, charge: 90, devices: [{ name: "Lamp", category: "light", watts: 10, hours: 5 }] });
  assert.equal(answer.devices[0].runs, "full");
});
