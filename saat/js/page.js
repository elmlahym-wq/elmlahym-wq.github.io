// Draws the home and its plan, and turns the page's forms into calls on the same Home
// object the agent's actions use.
import { home, language, log, onLog, record } from "./app.js";
import { askText, outsideNeed, pointLink, POINT } from "./ask.js";
import { readTime, timeText } from "./home.js";
import { CATEGORIES, LIMITS, SLOTS, clockHour, clockText, runs } from "./planner.js";
import { STRINGS } from "./strings.js";

const $ = (id) => document.getElementById(id);
const t = () => STRINGS[language.code];
const SVG = "http://www.w3.org/2000/svg";

function el(tag, className = "", text = "") {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}

function svg(tag, attributes) {
  const node = document.createElementNS(SVG, tag);
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

// The sky over a day: [clock hour, red, green, blue].
const SKY = [[0, 20, 31, 64], [4.5, 27, 42, 84], [6.5, 205, 120, 96], [8, 108, 158, 205], [12, 126, 184, 228], [15.5, 118, 164, 208], [17, 226, 132, 82], [18.5, 74, 56, 104], [20, 24, 36, 74], [24, 20, 31, 64]];

function skyColor(hour) {
  const i = Math.max(1, SKY.findIndex((stop) => stop[0] >= hour));
  const [a, b] = [SKY[i - 1], SKY[i]];
  const part = (hour - a[0]) / (b[0] - a[0]);
  return `rgb(${[1, 2, 3].map((c) => Math.round(a[c] + (b[c] - a[c]) * part)).join(",")})`;
}

const categoryName = (key) => t()[key === "other" ? "other_" : key];
const atSlot = (slot) => clockText(clockHour(home.startHour(), slot));

let shown = null;

function drawChart(result) {
  const width = SLOTS;
  const chart = $("chart");
  const picture = svg("svg", { viewBox: `0 0 ${width} 100`, preserveAspectRatio: "none", role: "img" });
  const label = svg("title", {});
  label.textContent = t().chart;
  const defs = svg("defs", {});
  const sky = svg("linearGradient", { id: "sky", x1: 0, x2: 1, y1: 0, y2: 0 });
  for (let slot = 0; slot <= SLOTS; slot += 1) {
    sky.append(svg("stop", { offset: slot / SLOTS, "stop-color": skyColor(clockHour(result.startHour, slot)) }));
  }
  defs.append(sky);
  const top = Math.max(result.fullWh, ...result.levels);
  const y = (wh) => 96 - Math.max(0, wh) / top * 86;
  const line = result.levels.map((wh, i) => `${i},${y(wh).toFixed(2)}`).join(" ");
  picture.append(
    label, defs,
    svg("rect", { width, height: 100, fill: "url(#sky)" }),
    svg("polygon", { points: `0,100 ${line} ${width},100`, class: "level-area" }),
    svg("line", { x1: 0, x2: width, y1: y(result.floorWh), y2: y(result.floorWh), class: "floor" }),
    svg("polyline", { points: line, class: "level" }),
    svg("line", { x1: 0, x2: 0, y1: 0, y2: 100, class: "cursor", id: "cursor" }),
  );
  const floorText = el("span", "floor-text", t().reserve);
  floorText.style.top = `${y(result.floorWh)}%`;
  chart.replaceChildren(picture, floorText);
  for (const top_ of home.planInput().topUps) {
    if (top_.slot < 0 || top_.slot >= SLOTS) continue;
    const mark = el("span", `pack-mark${top_.slot > SLOTS * .8 ? " end" : ""}`, `+${top_.wh} Wh`);
    mark.style.left = `${top_.slot / SLOTS * 100}%`;
    chart.append(mark);
  }
  const axis = $("axis");
  axis.replaceChildren();
  const first = el("span", "", t().now);
  axis.append(first);
  for (let slot = 1; slot < SLOTS; slot += 1) {
    const hour = clockHour(result.startHour, slot);
    if (hour % 3 || slot < 4) continue;
    const tick = el("span", hour % 6 ? "minor" : "", clockText(hour));
    tick.style.left = `${slot / SLOTS * 100}%`;
    axis.append(tick);
  }
}

function statusText(device) {
  const words = t();
  const hours = (h) => Number(h.toFixed(1));
  if (device.status === "full") return words.full(hours(device.gotHours)) + (device.needsSun ? ` (${words.sun})` : "");
  const time = atSlot(device.firstMissing);
  return device.status === "off" ? words.off(hours(device.wantedHours), time) : words.partial(hours(device.gotHours), hours(device.wantedHours), time);
}

function drawRows(result) {
  const bar = (slots, className) => {
    const nodes = [];
    for (let i = 0; i < slots.length; i += 1) {
      let end = i;
      while (slots[end + 1] === slots[end] + 1) end += 1;
      const node = el("i", className);
      node.style.left = `${slots[i] / SLOTS * 100}%`;
      node.style.width = `${(end - i + 1) / SLOTS * 100}%`;
      nodes.push(node);
      i = end;
    }
    return nodes;
  };
  $("rows").replaceChildren(...result.devices.map((device) => {
    const row = el("li", `row ${device.category === "medical" ? "medical" : ""} ${device.status}`);
    const words = el("div", "row-words");
    words.append(el("b", "", device.name), el("span", "", statusText(device)));
    const track = el("div", "track cells");
    track.dir = "ltr";
    track.setAttribute("aria-hidden", "true");
    track.append(...bar(device.slots, "on"), ...bar(device.missing, "gap"));
    row.title = runs(device.slots, result.startHour).map((r) => `${r.from} to ${r.to}`).join(", ");
    row.append(words, track);
    return row;
  }));
}

function drawHeadline(result) {
  const words = t();
  const short = result.devices.filter((d) => d.status !== "full");
  const medical = short.filter((d) => d.category === "medical").sort((a, b) => a.firstMissing - b.firstMissing);
  const hasMedical = result.devices.some((d) => d.category === "medical");
  let head = words.headAll;
  if (!result.devices.length) head = words.headNone;
  else if (medical.length) head = words.headShort(medical[0].name, atSlot(medical[0].firstMissing));
  else if (result.medicalNeedsSun) head = words.headSun;
  else if (short.length) head = hasMedical ? words.headOthers(short.length) : words.headNoMedical(short.length);
  if ($("headline").textContent !== head) $("headline").textContent = head;
  const floorAt = result.levels.findIndex((wh, i) => i > 0 && wh <= result.floorWh + 1);
  const lines = [];
  if (result.missingWh > 0.5) lines.push(words.subShort(Math.round(result.missingWh)));
  if (result.belowReserve) lines.push(words.belowReserve);
  else if (floorAt > 0) lines.push(words.subReserve(atSlot(floorAt)));
  else if (result.devices.length) lines.push(words.subFine);
  $("sub").textContent = lines.join(" ");
  $("fill").hidden = result.missingWh <= 0.5;
}

function drawDevices() {
  const words = t();
  $("devices").replaceChildren(...home.data.devices.map((device) => {
    const item = el("li", device.category === "medical" ? "medical" : "");
    const text = el("div");
    text.append(el("b", "", device.name), el("span", "soft", `${categoryName(device.category)}. ${words.deviceLine(device)}`));
    const edit = el("button", "quiet", words.edit);
    edit.setAttribute("aria-label", `${words.edit}: ${device.name}`);
    edit.addEventListener("click", () => openDevice(device));
    const remove = el("button", "quiet", words.remove);
    remove.setAttribute("aria-label", `${words.remove}: ${device.name}`);
    remove.addEventListener("click", () => { home.removeDevice(device.id); $("add-device").focus(); });
    for (const button of [edit, remove]) button.type = "button";
    item.append(text, edit, remove);
    return item;
  }));
}

function drawOutside(result) {
  const words = t();
  const need = outsideNeed(home);
  const canAsk = need.needed && need.wh > 0;
  $("ask-box").hidden = !canAsk;
  $("ask-none").hidden = canAsk;
  $("ask-none").textContent = need.needed ? words.outPack : words.outNone;
  if (canAsk) {
    $("ask-sentence").textContent = askText(home, { kind: "find" }).text;
    const names = result.devices.filter((d) => d.status !== "full").map((d) => d.name);
    $("ask-stays").textContent = words.outStays(new Intl.ListFormat(language.code, { type: "unit" }).format(names));
    $("ask-part").textContent = need.coversAll ? "" : words.outPart(need.wh, need.totalWh);
    $("ask-open").href = pointLink(home);
  }
  const pack = $("pack").elements;
  if (!pack.wh.value && need.needed) pack.wh.value = need.wh;
  if (!pack.at.value) pack.at.value = timeText(new Date(home.startDate().getTime() + 4 * 3600000)).replace(" ", "T");
  $("packs").replaceChildren(...home.data.topUps.map((topUp, index) => {
    const item = el("li");
    const remove = el("button", "quiet", words.remove);
    remove.type = "button";
    const line = words.packLine(topUp, topUp.readyAt);
    remove.setAttribute("aria-label", `${words.remove}: ${line}`);
    remove.addEventListener("click", () => home.removeTopUp(index));
    item.append(el("div", "", line), remove);
    return item;
  }));
}

function drawLog() {
  const words = t();
  if (!log.length) {
    $("log").replaceChildren(el("li", "soft", words.logEmpty));
    return;
  }
  $("log").replaceChildren(...log.map((entry) => {
    const item = el("li", entry.result);
    const sentence = el("span", "sentence", entry.text);
    sentence.dir = "ltr";
    item.append(el("b", "", `${words[entry.result]}: ${entry.to}, ${clockText(entry.at.getHours() + entry.at.getMinutes() / 60)}`), sentence);
    if (entry.reason) item.append(el("span", "soft", entry.reason));
    return item;
  }));
}

function fillPower() {
  const { battery, solar, packWh } = home.data;
  const values = { batteryType: battery.type, ...battery, ...solar, packWh };
  for (const input of $("power").elements) {
    if (input.name && input !== document.activeElement) input.value = values[input.name];
  }
}

function draw() {
  const result = home.plan();
  shown = result;
  drawHeadline(result);
  drawChart(result);
  drawRows(result);
  drawDevices();
  drawOutside(result);
  drawLog();
  fillPower();
  $("example").hidden = !home.data.example;
  $("reading").textContent = t().readingHint;
}

function drawWords() {
  const words = t();
  document.documentElement.lang = language.code;
  document.documentElement.dir = language.code === "ar" ? "rtl" : "ltr";
  document.title = words.title;
  for (const node of document.querySelectorAll("[data-t]")) node.textContent = words[node.dataset.t];
  $("language").textContent = words.other;
  $("language").lang = language.code === "ar" ? "en" : "ar";
  $("how").replaceChildren(...words.how.map((line) => el("li", "", line)));
  const select = $("device").elements.category;
  select.replaceChildren(...CATEGORIES.map((key) => { const o = el("option", "", categoryName(key)); o.value = key; return o; }));
}

const numberOf = (input) => (input.value.trim() === "" ? NaN : Number(input.value));

function explain(result) {
  const range = LIMITS[result.field];
  if (result.field === "name") return t().nameMissing;
  return range ? t().limits(...range) : result.reason;
}

let editing = null;

function openDevice(device) {
  editing = device?.id ?? null;
  const form = $("device");
  const values = device ?? { name: "", category: "other", watts: "", count: 1, hours: 4, from: 0, to: 0 };
  for (const input of form.elements) if (input.name) { input.value = values[input.name]; input.removeAttribute("aria-invalid"); }
  $("device-title").textContent = device ? t().editDevice : t().addDevice;
  $("device-error").textContent = "";
  $("device-dialog").showModal();
}

function listen() {
  $("language").addEventListener("click", () => {
    language.code = language.code === "ar" ? "en" : "ar";
    try { localStorage.setItem("saat.language", language.code); } catch { /* Not saved. */ }
    if (home.data.example) home.showExample(language.code === "ar");
    drawWords();
    draw();
    document.dispatchEvent(new CustomEvent("saat:language"));
  });
  $("power").addEventListener("change", (event) => {
    const input = event.target;
    const done = home.setPower({ [input.name]: input.tagName === "SELECT" ? input.value : numberOf(input) });
    input.toggleAttribute("aria-invalid", !done.ok);
    const label = input.closest("label").querySelector("span").textContent;
    $("power-error").textContent = done.ok ? "" : `${label}: ${explain(done)}`;
  });
  $("power").addEventListener("submit", (event) => event.preventDefault());
  $("add-device").addEventListener("click", () => openDevice(null));
  $("device-cancel").addEventListener("click", () => $("device-dialog").close());
  $("device").addEventListener("submit", (event) => {
    event.preventDefault();
    const f = event.target.elements;
    const change = { name: f.name.value, category: f.category.value };
    for (const field of ["watts", "count", "hours", "from", "to"]) change[field] = numberOf(f[field]);
    if (editing) change.id = editing;
    const done = home.setDevice(change);
    for (const input of event.target.elements) if (input.name) input.toggleAttribute("aria-invalid", !done.ok && input.name === done.field);
    if (done.ok) return $("device-dialog").close();
    $("device-error").textContent = `${t()[done.field] ?? ""}: ${explain(done)}`;
    f[done.field]?.focus();
  });
  $("pack").addEventListener("submit", (event) => {
    event.preventDefault();
    const f = event.target.elements;
    const at = readTime(f.at.value);
    const slot = at ? home.slotOf(at) : -1;
    const done = home.addTopUp({ wh: numberOf(f.wh), readyAt: f.at.value });
    $("pack-error").textContent = done.ok ? "" : slot < 0 || slot >= SLOTS ? t().packLate : t().limits(1, LIMITS.packWh[1]);
  });
  $("ask-open").addEventListener("click", () => {
    record({ at: new Date(), to: POINT.name, text: pointLink(home), result: "opened", reason: "" });
  });
  $("start-mine").addEventListener("click", () => { home.clear(); $("home").scrollIntoView(); });
  $("load-example").addEventListener("click", () => { home.showExample(language.code === "ar"); scrollTo(0, 0); });
  $("erase").addEventListener("click", async () => {
    const { AssistantMount } = await import("../site.js");
    if (await AssistantMount.ask("clear_home")) { home.clear(); scrollTo(0, 0); }
  });
  const chart = $("chart");
  chart.addEventListener("pointermove", (event) => {
    const box = chart.getBoundingClientRect();
    const slot = Math.min(SLOTS, Math.max(0, Math.round((event.clientX - box.left) / box.width * SLOTS)));
    const wh = shown.levels[slot];
    for (const end of ["x1", "x2"]) $("cursor").setAttribute(end, slot);
    chart.classList.add("reading-now");
    $("reading").textContent = t().reading(atSlot(slot), Math.round(wh), Math.round(wh / shown.fullWh * 100));
  });
  chart.addEventListener("pointerleave", () => { chart.classList.remove("reading-now"); $("reading").textContent = t().readingHint; });
}

drawWords();
draw();
listen();
home.onChange(draw);
onLog(drawLog);

// The plan starts at the current half hour, so it moves on while the page is open.
let half = home.startHour();
setInterval(() => {
  if (home.startHour() !== half) {
    half = home.startHour();
    draw();
  }
}, 30000);
