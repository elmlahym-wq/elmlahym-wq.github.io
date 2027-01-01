// The operations agents can call on this page, as website_<name>. Each one calls the same
// Home object as the page's own forms, so no rule is copied here.
import { home } from "./js/app.js";
import { askText, outsideNeed, POINT } from "./js/ask.js";
import { CATEGORIES, LIMITS } from "./js/planner.js";

const PAGE = "https://mohamedelmalahi.is-a.dev/saat/";
const number = (field, description) => ({ type: field === "count" ? "integer" : "number", minimum: LIMITS[field][0], maximum: LIMITS[field][1], description });
const object = (properties, required = []) => ({ type: "object", additionalProperties: false, properties, required });
const withPlan = (done) => (done.ok ? { ...done, plan: home.state().plan } : done);
const TIME = "Local time, such as 2027-01-02 18:00.";

const ACTIONS = [
  {
    name: "get_home_state",
    description: "Read this home's battery, sun, devices, charged packs and its 24-hour plan: what runs, for how long, when each device first falls short. Call it before any answer about the home, and again in each turn that needs it: the visitor can change the page.",
    effect: "read",
    inputSchema: object({}),
    execute: () => ({ ...home.state(), need: outsideNeed(home), chargingPoint: POINT, page: PAGE }),
  },
  {
    name: "what_if",
    description: "Work out the plan with some figures changed, without saving. Use it for questions such as 'what if the sun is weak' (a lower panelShare) or 'what if I turn off the fan'. Device ids come from website_get_home_state.",
    effect: "read",
    inputSchema: object({
      charge: number("charge", "Battery charge now, percent."),
      panelShare: number("panelShare", "Share of the panel's power that arrives, percent. The usual value is in the home state; a cloudy day is about a third of it."),
      turnOff: { type: "array", items: { type: "string" }, maxItems: 20, description: "Ids of devices to leave off." },
      extraWh: number("packWh", "A charged pack's energy, with extraAt."),
      extraAt: { type: "string", description: `When that pack is home. ${TIME}` },
    }),
    execute: (args) => home.whatIf(args),
  },
  {
    name: "set_power",
    description: "Change the battery, sun or portable pack figures. Call it only when the visitor asks or gives a new figure, with only the fields they gave. Returns the new plan.",
    effect: "write",
    inputSchema: object({
      batteryType: { type: "string", enum: ["lead", "lithium"], description: "Also sets the usual reserve for that type." },
      volts: number("volts", "Battery volts."),
      ampHours: number("ampHours", "Battery amp hours."),
      charge: number("charge", "Charge now, percent."),
      reserve: number("reserve", "Reserve to keep, percent."),
      inverter: number("inverter", "Inverter efficiency, percent."),
      panelWatts: number("panelWatts", "Solar panel watts. 0 means no panel."),
      panelShare: number("panelShare", "Share of panel power that arrives, percent."),
      sunFrom: number("sunFrom", "Clock hour the sun starts."),
      sunTo: number("sunTo", "Clock hour the sun ends."),
      packWh: number("packWh", "Energy of a portable pack the visitor can carry. 0 means none."),
    }),
    execute: (args) => withPlan(home.setPower(args)),
  },
  {
    name: "set_device",
    description: "Add a device, or change one when id is given. Call it only when the visitor asks. A new device needs a name and watts: ask for the watts, never guess them for a medical device. Returns the new plan.",
    effect: "write",
    inputSchema: object({
      id: { type: "string", description: "From website_get_home_state. Leave out to add a device." },
      name: { type: "string", minLength: 1, maxLength: 40 },
      category: { type: "string", enum: CATEGORIES, description: "Sets the priority, in this order." },
      watts: number("watts", "Watts one of them draws."),
      count: number("count", "How many."),
      hours: number("hours", "Hours wanted in 24."),
      from: number("from", "Earliest clock hour."),
      to: number("to", "Latest clock hour. Same as from means any time."),
    }),
    execute: (args) => withPlan(home.setDevice(args)),
  },
  {
    name: "remove_device",
    description: "Remove one device from the home. Call it only when the visitor asks to remove it, not to try a plan without it: that is website_what_if. Returns the new plan.",
    effect: "write",
    inputSchema: object({ id: { type: "string", description: "From website_get_home_state." } }, ["id"]),
    execute: ({ id }) => withPlan(home.removeDevice(id)),
  },
  {
    name: "add_top_up",
    description: "Add a charged pack that comes home at a time. Call it only when the visitor asks, or right after they reserved a charging slot, with that slot's ready time. Returns the new plan.",
    effect: "write",
    inputSchema: object({
      wh: { type: "integer", minimum: 1, maximum: LIMITS.packWh[1], description: "Watt-hours in the pack." },
      readyAt: { type: "string", description: TIME },
      place: { type: "string", maxLength: 40, description: "Where it was charged." },
      code: { type: "string", maxLength: 16, description: "The pickup code, if there is one." },
    }, ["wh", "readyAt"]),
    execute: (args) => withPlan(home.addTopUp(args)),
  },
  {
    name: "clear_home",
    description: "Erase every figure, device and charged pack on this page. Call it only when the visitor asks for that. The browser asks them to confirm, and it cannot be undone.",
    effect: "irreversible",
    inputSchema: object({}),
    execute: () => home.clear(),
  },
  {
    name: "get_outside_ask",
    description: "Get the one sentence this home may send to the charging point. kind find asks which slots fit, reserve holds one slot by its id, cancel frees a slot by its pickup code. Send the text exactly as returned. It changes nothing.",
    effect: "read",
    inputSchema: object({
      kind: { type: "string", enum: ["find", "reserve", "cancel"] },
      slotId: { type: "string", description: "For reserve: the slot id, such as 20270102-1100-A." },
      code: { type: "string", description: "For cancel: the pickup code, such as SH-7K2QPM." },
    }, ["kind"]),
    // Only the sentence: the agent that talks to another site gets no device and no plan.
    execute: (args) => {
      const { ok, text, reason } = askText(home, args);
      return ok ? { ok, text } : { ok, reason };
    },
  },
];

export function registerActions(actions) {
  for (const action of ACTIONS) actions.register(action);
}
