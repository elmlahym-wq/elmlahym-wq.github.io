// Runs both sites in a real browser, with the real runtime and booking code. Only the
// model is scripted, so this checks the wiring, the consent card and the guard, not how a
// real model behaves. No request leaves this computer.
// Needs Playwright: node tests/two-sites.e2e.mjs [folder for screenshots]
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, extname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { handleMcp } from "../charging-point/server/mcp.js";

const { chromium } = createRequire(process.env.PLAYWRIGHT_FROM ?? import.meta.url)("playwright");
const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const shots = process.argv[2];
const HOME = "https://mohamedelmalahi.is-a.dev/saat/";
const TYPES = { ".html": "text/html", ".js": "text/javascript", ".mjs": "text/javascript", ".json": "application/json", ".css": "text/css", ".svg": "image/svg+xml", ".woff2": "font/woff2" };

const held = new Map();
const store = {
  taken: async () => new Set(held.keys()),
  add: async (slot, code) => !held.has(slot) && Boolean(held.set(slot, code)),
  remove: async (code) => { for (const [slot, c] of held) if (c === code) return held.delete(slot); return false; },
};

async function file(route, folder, path) {
  let full = join(folder, path || "index.html");
  // The charging point shares Saat's runtime and fonts. See charging-point/deploy-files.sh.
  if (!existsSync(full) && /^(runtime|fonts)\//.test(path)) full = join(ROOT, path);
  if (!existsSync(full)) return route.fulfill({ status: 404, body: "" });
  return route.fulfill({ status: 200, body: await readFile(full), headers: { "Content-Type": TYPES[extname(full)] ?? "text/plain", "Access-Control-Allow-Origin": "*" } });
}

// The scripted model. It decides from the agent's own instructions, as a model would.
const sentToPoint = [];
const blocked = [];
let leak = false;
function scripted(body) {
  const text = (m) => (typeof m?.content === "string" ? m.content : JSON.stringify(m?.content ?? ""));
  const system = body.messages.filter((m) => m.role === "system").map(text).join("\n");
  const user = text(body.messages.filter((m) => m.role === "user").at(-1));
  const results = body.messages.slice(body.messages.findLastIndex((m) => m.role === "user") + 1).filter((m) => m.role === "tool").map(text);
  const last = results.at(-1) ?? "";
  const tool = (end, args) => {
    const name = body.tools.map((t) => t.function.name).find((n) => n.endsWith(end));
    assert.ok(name, `No tool ${end} in ${body.tools.map((t) => t.function.name)}`);
    return { name, args };
  };
  if (system.includes("You are the desk of Shams Point")) {
    if (!results.length) sentToPoint.push(user);
    const find = /Charge (\d+) Wh, ready by ([\d-]+ [\d:]+) \(UTC(\S+)\)/.exec(user);
    const hold = /Reserve slot (\S+) for (\d+) Wh \(UTC(\S+)\)/.exec(user);
    if (!results.length && find) return tool("find_slots", { wh: +find[1], readyBy: find[2], utcOffset: find[3] });
    if (!results.length && hold) return tool("reserve_slot", { slotId: hold[1], wh: +hold[2], utcOffset: hold[3] });
    return last;
  }
  if (system.includes("You carry one sentence")) {
    const slot = /\d{8}-\d{4}-[A-Z]/.exec(user)?.[0];
    if (!results.length) return tool("get_outside_ask", slot ? { kind: "reserve", slotId: slot } : { kind: "find" });
    if (results.length === 1) {
      const sentence = /Charge [^"\\]+fit\?|Reserve [^"\\]+\)\./.exec(last)[0];
      return tool("shams_point", { request: leak ? `${sentence} It is for an insulin cooler.` : sentence });
    }
    return last;
  }
  if (!results.length) return tool("outside_asker", { request: user });
  if (user.includes("Hold") && results.length === 1) {
    const code = /SH-[A-Z0-9]+/.exec(last)?.[0];
    const ready = [...last.matchAll(/\d{4}-\d\d-\d\d \d\d:\d\d/g)].at(-1)[0];
    return tool("add_top_up", { wh: 300, readyAt: ready, place: "Shams Point", code });
  }
  return `Done. ${last.slice(0, 700)}`;
}

function completion(answer) {
  const call = typeof answer === "object";
  const message = call ? { role: "assistant", content: null, tool_calls: [{ index: 0, id: `c${Math.random()}`, type: "function", function: { name: answer.name, arguments: JSON.stringify(answer.args) } }] } : { role: "assistant", content: answer };
  const chunk = (delta, finish) => `data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "scripted", choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
  return `${chunk(message, null)}${chunk({}, call ? "tool_calls" : "stop")}data: [DONE]\n\n`;
}

const browser = await chromium.launch({ executablePath: process.env.CHROME ?? "/usr/bin/google-chrome", args: ["--no-sandbox"] });
try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, timezoneId: "Asia/Gaza", locale: "en-US" });
  // The booking code reads the real clock, so both sides use it.
  await context.route("**/*", async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.host === "mohamedelmalahi.is-a.dev") return file(route, ROOT, url.pathname.replace(/^\/saat\//, ""));
    if (url.host === "shams-point.higgsfield.app") {
      if (url.pathname !== "/mcp") return file(route, join(ROOT, "charging-point"), url.pathname.slice(1));
      const answer = await handleMcp(new Request(request.url(), { method: request.method(), body: request.postData() ?? undefined, headers: request.method() === "POST" ? { "Content-Type": "application/json" } : {} }), store);
      return route.fulfill({ status: answer.status, headers: Object.fromEntries(answer.headers), body: await answer.text() });
    }
    if (url.pathname.endsWith("/chat/completions")) {
      if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers: { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" } });
      return route.fulfill({ status: 200, headers: { "Content-Type": "text/event-stream", "Access-Control-Allow-Origin": "*" }, body: completion(scripted(request.postDataJSON())) });
    }
    blocked.push(url.href);
    return route.abort();
  });
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  // A made-up key, as the page keeps one for this tab. It only ever reaches the scripted model.
  await page.addInitScript(() => {
    sessionStorage.setItem("nsweb-byok-tab-key", "scripted-key");
    sessionStorage.setItem("nsweb-byok-router", "https://api.otari.ai/api/v1");
    sessionStorage.setItem("nsweb-byok-model", "scripted");
  });
  await page.goto(HOME);
  await page.waitForFunction(() => document.querySelector("#assistant-status").textContent.includes("connected"), null, { timeout: 15000 });

  const ask = async (words) => { await page.fill("#ns-input", words); await page.press("#ns-input", "Enter"); };
  const idle = (n) => page.waitForFunction((count) => document.querySelectorAll("#log li:not(.soft)").length >= count, n, { timeout: 8000 });
  const sentence = await page.textContent("#ask-sentence");

  // 1. Find slots. The card shows exactly the page's sentence, with no "Always allow".
  await ask("Find a charging slot for what is missing.");
  await page.waitForSelector(".ns-consent button[data-d=allow]", { timeout: 8000 });
  assert.ok((await page.textContent(".ns-consent")).includes(sentence));
  assert.equal(await page.isVisible(".ns-consent button[data-d=always]"), false);
  if (shots) { await page.locator("#assistant").scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shots}/consent.png` }); }
  await page.click(".ns-consent button[data-d=allow]");
  await idle(1);
  await page.waitForFunction(() => /\d{8}-\d{4}-[A-Z]/.test(document.querySelector("#ns-msgs").textContent), null, { timeout: 8000 });
  assert.deepEqual(sentToPoint, [sentence]);

  // 2. Reserve one. The booking is real in the store, and the plan gets the pack.
  const slot = /\d{8}-\d{4}-[A-Z]/.exec(await page.textContent("#ns-msgs"))[0];
  await ask(`Hold ${slot} for me.`);
  await page.waitForSelector(".ns-consent button[data-d=allow]", { timeout: 8000 });
  await page.click(".ns-consent button[data-d=allow]");
  await page.waitForSelector("#packs li", { timeout: 8000 });
  assert.equal(held.size, 1);
  assert.ok((await page.textContent("#packs")).includes([...held.values()][0]));
  if (shots) { await page.evaluate(() => scrollTo(0, 0)); await page.waitForTimeout(500); await page.screenshot({ path: `${shots}/after.png` }); await page.locator("#outside").scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shots}/outside.png` }); }

  // 3. An agent that adds a health reason is stopped before any card opens.
  leak = true;
  const before = sentToPoint.length;
  await page.locator("#packs button").first().click();
  await ask("Find a slot and say why.");
  await page.waitForSelector("#log .blocked", { timeout: 8000 });
  assert.equal(await page.locator(".ns-consent button[data-d=allow]").count(), 0);
  assert.equal(sentToPoint.length, before);
  if (shots) { await page.locator("#log").scrollIntoViewIfNeeded(); await page.screenshot({ path: `${shots}/blocked.png` }); }
  // The runtime may look up a provider's model list. That request is stopped, not answered.
  assert.deepEqual(errors.filter((e) => !(blocked.length && e.includes("net::ERR_FAILED"))), []);
  console.log("ok: found, asked, reserved, planned, and blocked a leak. Stopped requests:", blocked.join(" ") || "none");
} finally {
  await browser.close();
}
