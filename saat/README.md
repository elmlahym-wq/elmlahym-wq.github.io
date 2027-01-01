# Saat (ساعة)

Plan 24 hours on a battery and a solar panel, with medical devices first. When energy falls short, an agent asks a charging point on another website for a slot, without saying why.

**Live:** https://mohamedelmalahi.is-a.dev/saat/ (English and Arabic)
**Partner site:** https://shams-point.higgsfield.app (a demo charging point, source in [`charging-point/`](charging-point/))

![Saat after a charging slot was reserved: the insulin cooler and nebuliser are covered](screenshot.png)

Made for the Open Agentic Web Challenge, on the [Open Agentic Web](https://github.com/cognizant-ai-labs/agentic-web) specification and its browser runtime.

## The idea

"I need 300 Wh by 20:00 because my mother's insulin cooler is running out" is a sentence full of private facts. The charging point needs only the energy and the time.

1. The home's page works out the gap. No AI is needed for that.
2. The visitor asks for a slot. The home's front agent passes only "find" to a second agent, which cannot see the chat or the home's figures.
3. That agent's one tool on this page gives it a ready sentence, such as `Charge 300 Wh, ready by 2027-01-02 20:00 (UTC+02:00). Which slots fit?`
4. [`ask-guard.js`](ask-guard.js) compares what the agent wants to send with that sentence. One extra word, and nothing is sent.
5. The visitor sees the sentence and allows or declines it. The page lists what was sent, declined or stopped.
6. The charging point's own agent answers from its booking server. The reserved pack goes into the home's plan.

Everything also works by hand: change the figures, open the charging point with the numbers filled in, and add the pack yourself.

## Reuse the guard

`ask-guard.js` has no dependencies and works on any site made with the agentify-website skill. Give it the sentences your site allows:

```js
import { AskGuard } from "./ask-guard.js";

const guard = new AskGuard({
  rules: () => [{ name: "find", pattern: /^Table for (\d) on (\d{4}-\d\d-\d\d)\.$/, check: ([, n]) => Number(n) === partySize() }],
  privateWords: () => [customer.name, customer.phone],
  onRecord: (entry) => showInLog(entry),
});
const ask = engine.onConsent;
engine.onConsent = (info) => guard.review(info, ask);
```

"Always allow" counts as one yes, because the runtime would otherwise skip the check from then on.

The guard checks requests that go through the runtime's consent step. It does not limit what the visitor's own AI provider sees: the chat and the home's figures go there, on the visitor's key.

## For other agents

- Network: `https://mohamedelmalahi.is-a.dev/saat/saat_home`. Peers get one shared read, `plan_hours`, which works out a plan from figures in the request. It never reads the visitor's home.
- Charging point network: `https://shams-point.higgsfield.app/shams_point`
- Charging point MCP server: `https://shams-point.higgsfield.app/mcp` with `point_facts`, `find_slots`, `reserve_slot` and `cancel_reservation`

## How the plan is made

The next 24 hours are 48 half hours. Devices are placed in order: medical, internet, light, charging, other. A device gets a half hour only if the battery then stays above its reserve until the end of the plan. The sun is half a sine wave between sunrise and sunset. Each plan is also made with no sun, to show what depends on it.

Limits: these are estimates. Battery age, heat and start-up surges are not counted, and a charged pack counts as energy added to the main battery. Do not rely on the page alone for a medical device.

## Code

| File | What it is |
| --- | --- |
| `js/planner.js` | The calculation |
| `js/home.js` | One home's figures and every rule for changing them |
| `js/ask.js` | The only sentences that may leave |
| `ask-guard.js` | The reusable check |
| `site-actions.js`, `saat_home.hocon` | What agents can call, and how they work together |
| `charging-point/` | The partner site, which anyone can run |

Tests: `npm test`. `tests/two-sites.e2e.mjs` runs both sites in a browser with a scripted model, from the first question to a reservation and a stopped leak.

Build the network: `node <agentify-website skill>/scripts/build_network.mjs saat_home.hocon --manifest agent-manifest.json`

## What is new, and who made it

Saat grew out of [Saat Kahraba](../saat-kahraba/), an Arabic calculator Mohamed Elmalahi published on 31 December 2026 and entered in IMPACT2026. That page adds up one energy total and has no agents. New here, from 1 January 2027: the half-hour planner, the English and Arabic page, the agents, the guard, the shared calculation and the whole charging point site.

Direction by Mohamed Elmalahi. The design, code, tests and texts were made with Claude (Anthropic).

`runtime/` is the Open Agentic Web browser runtime, unchanged, under its own licence. Fonts: Alexandria and IBM Plex Sans Arabic, under the SIL Open Font License.
