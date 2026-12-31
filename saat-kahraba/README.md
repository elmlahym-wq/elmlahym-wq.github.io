# ساعة كهرباء (Saat Kahraba)

**Live:** https://mohamedelmalahi.is-a.dev/saat-kahraba/

An Arabic web page for homes in Gaza that run on a battery or a small solar panel. Enter the battery, the panel and the devices, and it shows what to run, for how many hours, and what to leave off.

![Saat Kahraba showing a battery plan](../assets/saat-kahraba.jpg)

## What it does

- Shares the available energy by priority: medical, internet, lighting, charging, then everything else.
- Warns when the energy does not cover a medical device, or covers it only if the sun comes out.
- Keeps a safe reserve in the battery, different for lead and lithium.
- Works offline after the first visit. Entries stay on the device.
- Shows its working, and every assumption can be changed.

## How it calculates

    battery Wh = volts × amp hours × (charge − safe limit) × inverter efficiency
    solar Wh   = panel watts × sun hours × share that reaches the devices

Each device then takes `watts × hours` in priority order until the energy runs out. Times are rounded down.

Example: a 12 V, 100 Ah lead battery at 90% gives 12 × 100 × 40% × 85% = 408 Wh.

## Limits

Results are estimates. The default figures are general approximations, not measurements. The page does not know a battery's real age and does not model start-up surges from fridges or pumps. Do not rely on it alone for a medical device.

## Code

HTML, CSS and JavaScript, with no libraries and no server.

- `calc.js`: all the calculation, separate from the page
- `app.js`: the page
- `sw.js`: offline support. Raise `VERSION` when a cached file changes.
- `tests/`: 12 tests, run with `node tests/calc.test.js` and `node tests/sw.test.js`

## Credits

By Mohamed Elmalahi, entered in the IMPACT2026 24-hour challenge by NextStep AI. The specification, code and tests were made with Claude and Claude Code.
