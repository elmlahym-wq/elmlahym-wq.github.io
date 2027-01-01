// What Saat shares with other websites: the calculation, never a home's figures.
// Another site's agent sends figures and gets a plan back. This frame has no page and does
// not open the browser's storage.
import { BATTERY_TYPES, CATEGORIES } from "../js/planner.js";
import { planHours } from "../js/plan-hours.js";

export function registerActions(actions) {
  actions.register({
    name: "plan_hours",
    description: "Plan which devices a battery and a solar panel can run over the next 24 hours, from figures in the request. Medical devices get energy first. Changes nothing and reads no stored home. Ask for any missing battery figure instead of guessing it.",
    effect: "read",
    availability: "bridge",
    callerOrigins: ["*"],
    inputSchema: planHours.schema(CATEGORIES, Object.keys(BATTERY_TYPES)),
    execute: planHours.run,
  });
}
