// The stateless calculation that other sites may call. It never touches the saved home.
import { BATTERY_TYPES, clockText, plan } from "./planner.js";

const number = (description, minimum, maximum) => ({ type: "number", minimum, maximum, description });

export const planHours = {
  schema(categories, batteryTypes) {
    return {
      type: "object",
      additionalProperties: false,
      required: ["startHour", "volts", "ampHours", "charge", "devices"],
      properties: {
        startHour: number("Clock hour the plan starts at, such as 17.5 for 17:30.", 0, 23.5),
        batteryType: { type: "string", enum: batteryTypes, description: "Default lead." },
        volts: number("Battery volts.", 1, 500),
        ampHours: number("Battery amp hours.", 0.1, 5000),
        charge: number("Battery charge now, percent.", 0, 100),
        panelWatts: number("Solar panel watts. Default 0.", 0, 20000),
        devices: {
          type: "array",
          minItems: 1,
          maxItems: 20,
          items: {
            type: "object",
            additionalProperties: false,
            required: ["name", "category", "watts", "hours"],
            properties: {
              name: { type: "string", maxLength: 40, description: "A plain label." },
              category: { type: "string", enum: categories, description: "Sets the priority, in this order." },
              watts: number("Watts it draws.", 0.1, 10000),
              hours: number("Hours wanted in the next 24.", 0.25, 24),
              from: number("Earliest clock hour. Default 0.", 0, 24),
              to: number("Latest clock hour. Same as from means all day. Default 0.", 0, 24),
            },
          },
        },
      },
    };
  },

  run(args) {
    const home = {
      battery: { volts: args.volts, ampHours: args.ampHours, charge: args.charge, reserve: BATTERY_TYPES[args.batteryType ?? "lead"], inverter: 85 },
      solar: { panelWatts: args.panelWatts ?? 0, sunFrom: 7, sunTo: 16.5, panelShare: 65 },
      devices: args.devices.map((d, i) => ({ id: `d${i + 1}`, count: 1, from: 0, to: 0, ...d })),
      packWh: 0,
      topUps: [],
    };
    const startHour = Math.floor(args.startHour * 2) / 2;
    const result = plan(home, startHour);
    if (!result.ok) return { ok: false, reason: `Check ${result.problems[0].field}.` };
    return {
      ok: true,
      assumptions: `Inverter 85%, reserve ${home.battery.reserve}%, sun 07:00 to 16:30, 65% of the panel's power reaches the battery.`,
      devices: result.devices.map((d) => ({
        name: d.name, runs: d.status, hoursPlanned: d.gotHours, shortWh: Math.round(d.missingWh),
        firstShortAt: d.firstMissing === null ? null : clockText(startHour + d.firstMissing / 2), dependsOnSun: d.needsSun,
      })),
      shortWhTotal: Math.round(result.missingWh),
      caution: "An estimate. Do not rely on it alone for a medical device.",
      page: "https://mohamedelmalahi.is-a.dev/saat/",
    };
  },
};
