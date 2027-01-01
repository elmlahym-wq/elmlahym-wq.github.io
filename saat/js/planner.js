// The whole calculation, with no page code, so the page, the agent's tools, other sites
// (through the bridge) and the tests all run the same rules.
//
// The next 24 hours are cut into 48 half-hour slots, starting at the current half hour.
// Devices are placed one by one, the most important first. A device gets a slot only if
// the battery then stays above its reserve in that slot and in every later one, so a less
// important device can never take energy a more important one was given.
// Energy is in watt-hours (Wh).

export const SLOT_HOURS = 0.5;
export const SLOTS = 48;

// Order is priority: the first gets its energy first.
export const CATEGORIES = ["medical", "internet", "light", "charging", "other"];

// Reserve the battery should not go below, as a percent. General approximations.
export const BATTERY_TYPES = { lead: 50, lithium: 20 };

// [smallest, largest] accepted value.
export const LIMITS = {
  volts: [1, 500],
  ampHours: [0.1, 5000],
  charge: [0, 100],
  reserve: [0, 95],
  inverter: [10, 100],
  panelWatts: [0, 20000],
  sunFrom: [0, 24],
  sunTo: [0, 24],
  panelShare: [1, 100],
  watts: [0.1, 10000],
  count: [1, 50],
  hours: [0.25, 24],
  from: [0, 24],
  to: [0, 24],
  packWh: [0, 5000],
};

const EPS = 1e-6;

/** Check numbers against LIMITS. Returns [{field, deviceId, min, max}] for each bad one. */
export function problems(home) {
  const found = [];
  const check = (source, fields, deviceId = null) => {
    for (const field of fields) {
      const value = source?.[field];
      const [min, max] = LIMITS[field];
      const whole = field !== "count" || Number.isInteger(value);
      if (typeof value !== "number" || !Number.isFinite(value) || value < min || value > max || !whole) {
        found.push({ field, deviceId, min, max });
      }
    }
  };
  check(home.battery, ["volts", "ampHours", "charge", "reserve", "inverter"]);
  check(home.solar, ["panelWatts", "sunFrom", "sunTo", "panelShare"]);
  check(home, ["packWh"]);
  for (const device of home.devices) {
    check(device, ["watts", "count", "hours", "from", "to"], device.id);
    if (!CATEGORIES.includes(device.category)) {
      found.push({ field: "category", deviceId: device.id });
    }
  }
  return found;
}

/** Clock hour (0 to 24) at the start of a slot. */
export function clockHour(startHour, slot) {
  return (startHour + slot * SLOT_HOURS) % 24;
}

/** Whether a clock hour is inside from..to. from === to means the whole day. */
export function inWindow(hour, from, to) {
  const start = from % 24;
  const end = to % 24;
  if (start === end) return true;
  return start < end ? hour >= start && hour < end : hour >= start || hour < end;
}

/** Energy the panel brings in one slot: a half sine between sunrise and sunset. */
export function solarWh(solar, startHour, slot) {
  const length = solar.sunTo - solar.sunFrom;
  if (!(solar.panelWatts > 0) || length <= 0) return 0;
  const middle = clockHour(startHour, slot) + SLOT_HOURS / 2;
  if (middle <= solar.sunFrom || middle >= solar.sunTo) return 0;
  const height = Math.sin(Math.PI * (middle - solar.sunFrom) / length);
  return solar.panelWatts * (solar.panelShare / 100) * height * SLOT_HOURS;
}

/** Battery level at each slot's start, plus the end: SLOTS + 1 numbers. */
function levels(model, drawn) {
  const line = [model.level0];
  let level = model.level0;
  let full = model.full;
  for (let slot = 0; slot < SLOTS; slot += 1) {
    full += model.packs[slot];
    level = Math.min(full, level + model.packs[slot] + model.sun[slot]) - drawn[slot];
    line.push(level);
  }
  return line;
}

/** Whether adding energy to a slot keeps every later level above the reserve. */
function fits(model, drawn, current, slot, extra) {
  const next = drawn.slice();
  next[slot] += extra;
  const line = levels(model, next);
  for (let i = slot + 1; i <= SLOTS; i += 1) {
    if (line[i] < model.floor - EPS && line[i] < current[i] - EPS) return false;
  }
  return true;
}

/** The order in which a device tries its slots. Charging follows the sun. */
function slotOrder(device, startHour, sun) {
  const open = [];
  for (let slot = 0; slot < SLOTS; slot += 1) {
    if (inWindow(clockHour(startHour, slot), device.from, device.to)) open.push(slot);
  }
  if (device.category === "charging") {
    open.sort((a, b) => sun[b] - sun[a] || a - b);
  }
  return open;
}

/**
 * Plan the next 24 hours.
 *
 * home: {battery, solar, devices, packWh, topUps}. A top-up is {wh, slot, place}.
 * startHour: the clock hour the plan starts at, a multiple of 0.5.
 */
export function plan(home, startHour) {
  const bad = problems(home);
  if (bad.length) return { ok: false, problems: bad };
  const withSun = allocate(home, startHour, true);
  const noSun = home.solar.panelWatts > 0 ? allocate(home, startHour, false) : withSun;
  withSun.devices.forEach((device, i) => {
    device.needsSun = device.gotHours > noSun.devices[i].gotHours + EPS;
  });
  const medical = withSun.devices.filter((d) => d.category === "medical");
  return {
    ok: true,
    startHour,
    ...withSun,
    medicalShort: medical.some((d) => d.status !== "full"),
    medicalNeedsSun: medical.some((d) => d.status === "full" && d.needsSun),
  };
}

function allocate(home, startHour, useSun) {
  const { battery } = home;
  const full = battery.volts * battery.ampHours;
  const model = {
    full,
    level0: full * battery.charge / 100,
    floor: full * battery.reserve / 100,
    sun: Array.from({ length: SLOTS }, (_, s) => (useSun ? solarWh(home.solar, startHour, s) : 0)),
    packs: new Array(SLOTS).fill(0),
  };
  for (const top of home.topUps || []) {
    if (top.slot >= 0 && top.slot < SLOTS) model.packs[top.slot] += top.wh;
  }
  const keep = battery.inverter / 100;
  const drawn = new Array(SLOTS).fill(0);
  let line = levels(model, drawn);

  const order = home.devices
    .map((device, index) => ({ device, index }))
    .sort((a, b) => CATEGORIES.indexOf(a.device.category) - CATEGORIES.indexOf(b.device.category) || a.index - b.index);

  const devices = order.map(({ device }) => {
    const load = device.watts * device.count;
    const open = slotOrder(device, startHour, model.sun);
    // A window shorter than the hours asked for limits what is possible at all.
    const wanted = Math.min(device.hours, open.length * SLOT_HOURS);
    const slots = {};
    let left = wanted;
    for (const slot of open) {
      if (left <= EPS) break;
      const hours = Math.min(SLOT_HOURS, left);
      const extra = load * hours / keep;
      if (fits(model, drawn, line, slot, extra)) {
        drawn[slot] += extra;
        line = levels(model, drawn);
        slots[slot] = hours;
        left -= hours;
      }
    }
    const gotHours = wanted - left;
    const firstMissing = left > EPS ? open.find((slot) => !(slot in slots)) ?? null : null;
    return {
      id: device.id,
      name: device.name,
      category: device.category,
      load,
      wantedHours: wanted,
      gotHours,
      missingWh: left > EPS ? load * left : 0,
      firstMissing,
      missing: left > EPS ? open.filter((slot) => !(slot in slots)).slice(0, Math.ceil(left / SLOT_HOURS - EPS)).sort((a, b) => a - b) : [],
      status: left <= EPS ? "full" : gotHours > EPS ? "partial" : "off",
      slots: Object.keys(slots).map(Number).sort((a, b) => a - b),
    };
  });

  const busy = new Array(SLOTS).fill(0);
  for (const device of devices) {
    for (const slot of device.slots) busy[slot] += device.load;
  }
  const lowest = line.indexOf(Math.min(...line));
  return {
    devices,
    levels: line,
    sun: model.sun,
    fullWh: full,
    floorWh: model.floor,
    lowestSlot: lowest,
    sunWh: model.sun.reduce((a, b) => a + b, 0),
    missingWh: devices.reduce((sum, d) => sum + d.missingWh, 0),
    peakWatts: Math.max(...busy),
    belowReserve: model.level0 < model.floor - EPS,
  };
}

/** "14:30" for a clock hour. Rounds down to the minute. */
export function clockText(hour) {
  const minutes = Math.floor((((hour % 24) + 24) % 24) * 60 + EPS);
  return `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
}

/** Group slots that touch into [{from, to}] clock times. */
export function runs(slots, startHour) {
  const groups = [];
  for (const slot of slots) {
    const last = groups[groups.length - 1];
    if (last && last.end === slot) last.end = slot + 1;
    else groups.push({ start: slot, end: slot + 1 });
  }
  return groups.map((g) => ({
    from: clockText(startHour + g.start * SLOT_HOURS),
    to: clockText(startHour + g.end * SLOT_HOURS),
  }));
}
