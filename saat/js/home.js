// One home's figures, kept in this browser only. The page, the agent's actions and the
// tests all change the home through this class, so they share one set of rules.
// A refused change returns {ok: false, reason} and changes nothing.
import { BATTERY_TYPES, CATEGORIES, LIMITS, SLOT_HOURS, plan, problems } from "./planner.js";

const KEY = "saat.home.v1";
const MAX_DEVICES = 20;
const MAX_TOP_UPS = 6;
const two = (n) => String(n).padStart(2, "0");

/** "2027-01-02 18:00" in this browser's time. */
export function timeText(date) {
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())} ${two(date.getHours())}:${two(date.getMinutes())}`;
}

/** The Date for "2027-01-02 18:00" in this browser's time, or null. */
export function readTime(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(String(text ?? "").trim());
  if (!m) return null;
  const date = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  return timeText(date) === `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}` ? date : null;
}

/** The example a first visitor sees. Typical figures, not a real family's. */
export function exampleHome(arabic = false) {
  const say = (en, ar) => (arabic ? ar : en);
  const device = (id, name, category, watts, count, hours, from, to) => ({ id, name, category, watts, count, hours, from, to });
  return {
    example: true,
    battery: { type: "lead", volts: 12, ampHours: 100, charge: 65, reserve: BATTERY_TYPES.lead, inverter: 85 },
    solar: { panelWatts: 150, sunFrom: 7, sunTo: 16.5, panelShare: 65 },
    devices: [
      device("d1", say("Insulin cooler", "ثلاجة الإنسولين"), "medical", 15, 1, 24, 0, 0),
      device("d2", say("Nebuliser", "جهاز التبخيرة"), "medical", 100, 1, 0.5, 20, 22),
      device("d3", say("Router", "الراوتر"), "internet", 10, 1, 14, 8, 0),
      device("d4", say("LED lamps", "لمبات LED"), "light", 9, 2, 5, 17, 0),
      device("d5", say("Phones", "الجوالات"), "charging", 10, 3, 2, 0, 0),
      device("d6", say("Fan", "المروحة"), "other", 45, 1, 4, 20, 6),
    ],
    packWh: 300,
    topUps: [],
  };
}

function emptyHome() {
  return { ...exampleHome(), example: false, devices: [], topUps: [] };
}

function problemReason(p) {
  return p.min === undefined ? `${p.field} must be one of: ${CATEGORIES.join(", ")}.` : `${p.field} must be ${p.field === "count" ? "a whole number " : ""}from ${p.min} to ${p.max}.`;
}

export class Home {
  /** storage: a localStorage-like object or null. now: returns the current Date. */
  constructor({ storage = null, now = () => new Date(), arabic = false } = {}) {
    this.storage = storage;
    this.now = now;
    this.listeners = [];
    this.data = this.#load() ?? exampleHome(arabic);
  }

  #load() {
    try {
      const saved = JSON.parse(this.storage?.getItem(KEY) ?? "null");
      if (!saved || !Array.isArray(saved.devices) || !Array.isArray(saved.topUps) || problems(saved).length) return null;
      return saved;
    } catch {
      return null;
    }
  }

  onChange(listener) {
    this.listeners.push(listener);
  }

  #commit(next) {
    const bad = problems(next);
    if (bad.length) return { ok: false, reason: problemReason(bad[0]), field: bad[0].field, deviceId: bad[0].deviceId };
    this.data = next;
    try {
      this.storage?.setItem(KEY, JSON.stringify(next));
    } catch { /* Private mode or a full disk. The page still works until it closes. */ }
    for (const listener of this.listeners) listener();
    return { ok: true };
  }

  /** The start of the current half hour. */
  startDate() {
    const date = this.now();
    date.setMinutes(date.getMinutes() < 30 ? 0 : 30, 0, 0);
    return date;
  }

  startHour() {
    const date = this.startDate();
    return date.getHours() + date.getMinutes() / 60;
  }

  /** The slot a time falls in, from now. Negative when it has passed. */
  slotOf(date) {
    return Math.ceil((date - this.startDate()) / (SLOT_HOURS * 3600000));
  }

  slotDate(slot) {
    return new Date(this.startDate().getTime() + slot * SLOT_HOURS * 3600000);
  }

  /** The home as the planner reads it, with each top-up's time as a slot. */
  planInput(data = this.data) {
    return { ...data, topUps: data.topUps.map((t) => ({ ...t, slot: this.slotOf(readTime(t.readyAt)) })) };
  }

  plan(data = this.data) {
    return plan(this.planInput(data), this.startHour());
  }

  /** What the agent reads: figures, and the plan as plain facts. */
  state() {
    return { home: this.#homeFacts(), plan: this.facts(this.plan()) };
  }

  #homeFacts() {
    const { battery, solar, devices, packWh, topUps, example } = this.data;
    return { isExample: Boolean(example), battery, solar, devices, portablePackWh: packWh, topUps };
  }

  facts(result) {
    const at = (slot) => (slot === null ? null : timeText(this.slotDate(slot)));
    const floorAt = result.levels.findIndex((wh, i) => i > 0 && wh <= result.floorWh + 1);
    return {
      from: at(0),
      until: at(48),
      devices: result.devices.map((d) => ({
        id: d.id, name: d.name, category: d.category, runs: d.status,
        hoursWanted: d.wantedHours, hoursPlanned: Number(d.gotHours.toFixed(2)),
        firstShortAt: at(d.firstMissing), shortWh: Math.round(d.missingWh), dependsOnSun: d.needsSun,
      })),
      batteryWhNow: Math.round(result.levels[0]),
      reserveWh: Math.round(result.floorWh),
      sunWhExpected: Math.round(result.sunWh),
      shortWhTotal: Math.round(result.missingWh),
      reserveReachedAt: floorAt < 0 ? null : at(floorAt),
      medicalShort: result.medicalShort,
      medicalDependsOnSun: result.medicalNeedsSun,
    };
  }

  setPower(change) {
    const next = structuredClone(this.data);
    for (const [field, value] of Object.entries(change)) {
      if (field === "batteryType") {
        if (!(value in BATTERY_TYPES)) return { ok: false, reason: "batteryType must be lead or lithium." };
        next.battery.type = value;
        next.battery.reserve = change.reserve ?? BATTERY_TYPES[value];
      } else if (field in next.battery) next.battery[field] = value;
      else if (field in next.solar) next.solar[field] = value;
      else if (field === "packWh") next.packWh = value;
      else return { ok: false, reason: `${field} is not a power figure.` };
    }
    next.example = false;
    return this.#commit(next);
  }

  /** Change the device with this id, or add one when id is missing. */
  setDevice(change) {
    const next = structuredClone(this.data);
    const fields = Object.fromEntries(Object.entries(change).filter(([, value]) => value !== undefined));
    if ("name" in fields) fields.name = String(fields.name).trim().slice(0, 40);
    let device = next.devices.find((d) => d.id === fields.id);
    if (fields.id && !device) return { ok: false, reason: `There is no device with id ${fields.id}.` };
    if (!device) {
      if (next.devices.length >= MAX_DEVICES) return { ok: false, reason: `A home can have up to ${MAX_DEVICES} devices.` };
      if (!fields.name) return { ok: false, reason: "A new device needs a name.", field: "name" };
      if (fields.watts === undefined) return { ok: false, reason: "A new device needs its watts.", field: "watts" };
      const last = Math.max(0, ...next.devices.map((d) => Number(d.id.slice(1)) || 0));
      device = { category: "other", count: 1, hours: 4, from: 0, to: 0 };
      next.devices.push(device);
      fields.id = `d${last + 1}`;
    }
    if (fields.name === "") return { ok: false, reason: "A device needs a name.", field: "name" };
    for (const field of ["id", "name", "category", "watts", "count", "hours", "from", "to"]) {
      if (field in fields) device[field] = fields[field];
    }
    next.example = false;
    const done = this.#commit(next);
    return done.ok ? { ok: true, id: fields.id } : done;
  }

  removeDevice(id) {
    const next = structuredClone(this.data);
    next.devices = next.devices.filter((d) => d.id !== id);
    if (next.devices.length === this.data.devices.length) return { ok: false, reason: `There is no device with id ${id}.` };
    next.example = false;
    return this.#commit(next);
  }

  /** Add a charged pack that comes home at a time. place and code are optional notes. */
  addTopUp({ wh, readyAt, place = "", code = "" }) {
    const date = readTime(readyAt);
    if (!date) return { ok: false, reason: "readyAt must look like 2027-01-02 18:00." };
    if (!Number.isFinite(wh) || wh < 1 || wh > LIMITS.packWh[1]) return { ok: false, reason: `wh must be from 1 to ${LIMITS.packWh[1]}.` };
    const slot = this.slotOf(date);
    if (slot < 0 || slot >= 48) return { ok: false, reason: "That time is outside the next 24 hours, so this plan cannot use it." };
    const next = structuredClone(this.data);
    next.topUps = next.topUps.filter((t) => this.slotOf(readTime(t.readyAt)) >= 0);
    if (next.topUps.length >= MAX_TOP_UPS) return { ok: false, reason: `The plan can hold up to ${MAX_TOP_UPS} charged packs.` };
    next.topUps.push({ wh, readyAt: timeText(date), place: String(place).slice(0, 40), code: String(code).slice(0, 16) });
    return this.#commit(next);
  }

  removeTopUp(index) {
    const next = structuredClone(this.data);
    next.topUps.splice(index, 1);
    return this.#commit(next);
  }

  /** What the plan would be with some figures changed. Saves nothing. */
  whatIf({ charge, panelShare, turnOff = [], extraWh, extraAt }) {
    const data = structuredClone(this.data);
    if (charge !== undefined) data.battery.charge = charge;
    if (panelShare !== undefined) data.solar.panelShare = panelShare;
    const unknown = turnOff.find((id) => !data.devices.some((d) => d.id === id));
    if (unknown) return { ok: false, reason: `There is no device with id ${unknown}.` };
    data.devices = data.devices.filter((d) => !turnOff.includes(d.id));
    if (extraWh !== undefined) {
      const date = readTime(extraAt);
      if (!date) return { ok: false, reason: "extraWh needs extraAt, such as 2027-01-02 18:00." };
      data.topUps.push({ wh: extraWh, readyAt: timeText(date), place: "", code: "" });
    }
    const result = this.plan(data);
    return result.ok ? { ok: true, saved: false, plan: this.facts(result) } : { ok: false, reason: problemReason(result.problems[0]) };
  }

  clear() {
    return this.#commit(emptyHome());
  }

  showExample(arabic) {
    return this.#commit(exampleHome(arabic));
  }
}
