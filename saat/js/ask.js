// What this home may ask a charging point, and nothing else. The sentences are built here,
// from the plan, so the model never words them. askRules() is the same list for the guard.
import { timeText } from "./home.js";

export const POINT = { name: "Shams Point", page: "https://shams-point.higgsfield.app/" };

const HOUR = 3600000;
const SLOT_ID = /^\d{8}-\d{4}-[A-Z]$/;
const CODE = /^SH-[A-Z0-9]{4,8}$/;

export function utcOffset(date) {
  const minutes = -date.getTimezoneOffset();
  const size = Math.abs(minutes);
  return `${minutes < 0 ? "-" : "+"}${String(Math.floor(size / 60)).padStart(2, "0")}:${String(size % 60).padStart(2, "0")}`;
}

/** The energy to ask for: {needed, wh, readyBy, coversAll, tight}. */
export function outsideNeed(home) {
  const result = home.plan();
  const short = result.devices.find((d) => d.missingWh > 0.5);
  if (!short) return { needed: false };
  const { packWh, battery } = home.data;
  const all = Math.ceil(result.missingWh / (battery.inverter / 100) / 10) * 10;
  const wh = Math.min(all, Math.floor(packWh));
  const soonest = new Date(home.now().getTime() + 3 * HOUR);
  // The earliest gap among devices as important as the first one that is short.
  const gaps = result.devices.filter((d) => d.category === short.category && d.firstMissing !== null).map((d) => d.firstMissing);
  const gap = home.slotDate(Math.min(...gaps));
  // A slot takes two hours. When the gap is sooner than that, ask for the next few hours.
  const tight = gap < soonest;
  const by = tight ? new Date(home.startDate().getTime() + 5 * HOUR) : gap;
  return { needed: true, wh, totalWh: all, readyBy: timeText(by), coversAll: wh >= all, tight, forDevice: short.id };
}

/** The exact sentence for one ask, or a refusal. */
export function askText(home, { kind, slotId, code }) {
  const need = outsideNeed(home);
  const offset = utcOffset(home.now());
  if (kind === "cancel") {
    if (!CODE.test(code ?? "")) return { ok: false, reason: "A cancel needs the pickup code, such as SH-7K2QPM." };
    return { ok: true, text: `Cancel the slot with pickup code ${code}.` };
  }
  if (!need.needed) return { ok: false, reason: "This home is not short of energy in the next 24 hours, so there is nothing to ask for." };
  if (need.wh < 1) return { ok: false, reason: "The home has no portable pack to charge. Set its size on the page first." };
  if (kind === "reserve") {
    if (!SLOT_ID.test(slotId ?? "")) return { ok: false, reason: "A reservation needs a slot id from the charging point, such as 20270102-1100-A." };
    return { ok: true, text: `Reserve slot ${slotId} for ${need.wh} Wh (UTC${offset}).` };
  }
  return { ok: true, text: `Charge ${need.wh} Wh, ready by ${need.readyBy} (UTC${offset}). Which slots fit?`, need };
}

/** The same sentences as rules for ask-guard.js. */
export function askRules(home) {
  const exact = (kind, extra) => (match) => {
    const made = askText(home, { kind, ...extra?.(match) });
    return made.ok ? made.text === match[0] || "The values are not the ones this page worked out." : made.reason;
  };
  return [
    { name: "find", pattern: /^Charge \d+ Wh, ready by [\d :-]+ \(UTC[+-]\d\d:\d\d\)\. Which slots fit\?$/, check: exact("find") },
    { name: "reserve", pattern: /^Reserve slot (\S+) for \d+ Wh \(UTC[+-]\d\d:\d\d\)\.$/, check: exact("reserve", (m) => ({ slotId: m[1] })) },
    { name: "cancel", pattern: /^Cancel the slot with pickup code (\S+)\.$/, check: exact("cancel", (m) => ({ code: m[1] })) },
  ];
}

/** The charging point's page with the numbers filled in, for booking without an assistant. */
export function pointLink(home) {
  const need = outsideNeed(home);
  if (!need.needed) return POINT.page;
  return `${POINT.page}?wh=${need.wh}&by=${need.readyBy.replace(" ", "T")}`;
}
