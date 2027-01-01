// Shams Point's page. It uses the same MCP tools that agents use, so there is one set of rules.
let rpcId = 0;

/** This browser's UTC offset, such as +02:00. */
function utcOffset() {
  const minutes = -new Date().getTimezoneOffset();
  const size = Math.abs(minutes);
  return `${minutes < 0 ? "-" : "+"}${String(Math.floor(size / 60)).padStart(2, "0")}:${String(size % 60).padStart(2, "0")}`;
}

async function call(name, args) {
  const response = await fetch(new URL("../mcp", import.meta.url), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method: "tools/call", params: { name, arguments: args } }),
  });
  const reply = await response.json();
  if (reply.error) throw new Error(reply.error.message);
  return JSON.parse(reply.result.content[0].text);
}

const $ = (id) => document.getElementById(id);
const el = (tag, text, className = "") => Object.assign(document.createElement(tag), { textContent: text, className });
const day = (text) => new Date(`${text.slice(0, 10)}T12:00`).toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short" });

function localInput(date) {
  const shifted = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return shifted.toISOString().slice(0, 16);
}

async function showSlots() {
  const result = $("result");
  const list = $("slots");
  $("ticket").hidden = true;
  list.replaceChildren();
  try {
    const found = await call("find_slots", { wh: Number($("wh").value), readyBy: $("by").value.replace("T", " "), utcOffset: utcOffset() });
    if (!found.ok) {
      result.textContent = found.reason;
      return;
    }
    const slots = found.slots.length ? found.slots : found.nextSlots;
    result.textContent = found.slots.length
      ? `These slots finish in time for ${found.wh} Wh. ${found.price}.`
      : slots.length ? "No free slot finishes in time. These are the next free ones." : "No free slot in the next days.";
    for (const slot of slots) {
      const item = el("li", "");
      const time = el("span", `${slot.from.slice(11)} to ${slot.ready.slice(11)}`, "time");
      const hold = el("button", "Hold this slot");
      hold.setAttribute("aria-label", `Hold ${day(slot.from)}, ${time.textContent}`);
      hold.addEventListener("click", () => reserve(slot, found.wh, hold));
      item.append(time, el("span", `${day(slot.from)}, socket ${slot.socket}`, "where"), hold);
      list.append(item);
    }
  } catch {
    result.textContent = "The slots could not load. Check your connection, then press Show slots.";
  }
}

async function reserve(slot, wh, button) {
  button.disabled = true;
  try {
    const held = await call("reserve_slot", { slotId: slot.id, wh, utcOffset: utcOffset() });
    if (!held.ok) {
      await showSlots();
      $("result").textContent = held.reason;
      return;
    }
    await showSlots();
    const ticket = $("ticket");
    ticket.replaceChildren(
      el("p", "Your pickup code"),
      el("p", held.code, "code"),
      el("p", `${day(slot.from)}, ${slot.from.slice(11)} to ${slot.ready.slice(11)}, socket ${slot.socket}, ${wh} Wh. Write the code down: it is the only way to cancel.`),
    );
    ticket.hidden = false;
    ticket.scrollIntoView({ block: "nearest" });
  } catch {
    $("result").textContent = "No answer came back, so the slot may or may not be held. Press Show slots to check.";
  }
}

async function start() {
  const asked = new URLSearchParams(location.search);
  const wh = Number(asked.get("wh"));
  if (Number.isInteger(wh) && wh > 0) $("wh").value = wh;
  const by = asked.get("by");
  $("by").value = /^\d{4}-\d\d-\d\dT\d\d:\d\d$/.test(by ?? "") ? by : localInput(new Date(Date.now() + 24 * 3600000));
  $("need").addEventListener("submit", (event) => {
    event.preventDefault();
    showSlots();
  });
  $("cancel").addEventListener("submit", async (event) => {
    event.preventDefault();
    const line = $("cancel-result");
    try {
      const done = await call("cancel_reservation", { code: $("code").value });
      line.textContent = done.ok ? "The slot is free again." : done.reason;
      if (done.ok) showSlots();
    } catch {
      line.textContent = "No answer came back. Try again.";
    }
  });
  showSlots();
  try {
    const facts = await call("point_facts", { utcOffset: utcOffset() });
    const lines = [`Open ${facts.open}. ${facts.sockets} sockets.`, `A slot is ${facts.slotHours} hours and gives up to ${facts.mostWhPerSlot} Wh.`, ...facts.rules];
    $("rules").replaceChildren(...lines.map((line) => el("li", line)));
  } catch {
    $("rules").replaceChildren(el("li", "The rules could not load."));
  }
}

start();
