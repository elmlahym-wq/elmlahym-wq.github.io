// Shams Point's rules, with no page code and no database code. The server and the tests use them.
//
// To run your own charging point, change CONFIG. Everything else follows it.

export const CONFIG = {
  name: "Shams Point",
  place: "Demo charging point. It is not a real place.",
  // A real point puts its own zone here, such as "+02:00". "caller" makes the demo follow
  // the clock of whoever asks, so people in any country see daytime slots.
  utcOffset: "caller",
  opens: 7,
  closes: 21,
  slotHours: 2,
  sockets: ["A", "B", "C"],
  socketWatts: 150,
  daysAhead: 2,
  price: "Free at this demo point",
  rules: [
    "Bring a portable battery with its own charger.",
    "No name, phone number or reason is asked for. The pickup code is enough.",
    "Cancel with the code if your plan changes, so someone else can charge.",
  ],
};

export const MAX_WH = CONFIG.socketWatts * CONFIG.slotHours;

const HOUR = 3600000;
const two = (n) => String(n).padStart(2, "0");

/** Minutes east of UTC for "+02:00" or "UTC+02:00", or null when it is not an offset. */
export function offsetMinutes(text) {
  const match = /^(?:UTC)?([+-])(\d{2}):(\d{2})$/i.exec(String(text ?? ""));
  if (!match || Number(match[2]) > 14 || Number(match[3]) > 59) return null;
  return (match[1] === "-" ? -1 : 1) * (Number(match[2]) * 60 + Number(match[3]));
}

// Local times are kept as milliseconds of a UTC clock that shows the local time.
function localNow(now, minutes) {
  return now + minutes * 60000;
}

export function showTime(local) {
  const d = new Date(local);
  return `${d.getUTCFullYear()}-${two(d.getUTCMonth() + 1)}-${two(d.getUTCDate())} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
}

/** Local milliseconds for "2027-01-02 18:00", or null. */
export function readTime(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})$/.exec(String(text ?? "").trim());
  if (!m) return null;
  const local = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  // Date.UTC rolls 2027-02-31 over to March. Refuse it instead.
  return showTime(local) === `${m[1]}-${m[2]}-${m[3]} ${m[4]}:${m[5]}` ? local : null;
}

/** Every slot that has not started yet, in time order. */
export function openSlots(now, minutes) {
  const start = localNow(now, minutes);
  const day = new Date(start);
  const midnight = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate());
  const slots = [];
  for (let d = 0; d <= CONFIG.daysAhead; d += 1) {
    for (let h = CONFIG.opens; h + CONFIG.slotHours <= CONFIG.closes; h += CONFIG.slotHours) {
      const from = midnight + (d * 24 + h) * HOUR;
      if (from < start) continue;
      for (const socket of CONFIG.sockets) {
        const text = showTime(from);
        slots.push({
          id: `${text.slice(0, 10).replaceAll("-", "")}-${text.slice(11).replace(":", "")}-${socket}`,
          socket,
          from: text,
          ready: showTime(from + CONFIG.slotHours * HOUR),
          readyLocal: from + CONFIG.slotHours * HOUR,
        });
      }
    }
  }
  return slots;
}

/** The offset to use: the point's own, or the caller's in the demo. */
function zone(args) {
  const text = CONFIG.utcOffset === "caller" ? args.utcOffset : CONFIG.utcOffset;
  const minutes = offsetMinutes(text);
  return minutes === null ? null : { text: text.replace(/^UTC/i, ""), minutes };
}

const ZONE_REFUSAL = { ok: false, reason: "utcOffset must look like +02:00." };
const plain = ({ id, socket, from, ready }) => ({ id, socket, from, ready });

function whRefusal(wh) {
  if (!Number.isInteger(wh) || wh < 1) return { ok: false, reason: "wh must be a whole number of watt-hours, 1 or more." };
  if (wh > MAX_WH) return { ok: false, reason: `One slot charges at most ${MAX_WH} Wh. Ask for ${MAX_WH} Wh or less.` };
  return null;
}

/** The free slots that finish in time, one socket per time. taken is a Set of slot ids. */
export function findSlots(args, taken, now) {
  const at = zone(args);
  if (!at) return ZONE_REFUSAL;
  const refused = whRefusal(args.wh);
  if (refused) return refused;
  const by = readTime(args.readyBy);
  if (by === null) return { ok: false, reason: "readyBy must look like 2027-01-02 18:00." };
  const times = new Map();
  for (const slot of openSlots(now, at.minutes)) {
    if (!taken.has(slot.id) && !times.has(slot.from)) times.set(slot.from, slot);
  }
  const free = [...times.values()];
  const fits = free.filter((slot) => slot.readyLocal <= by);
  const answer = { ok: true, wh: args.wh, readyBy: showTime(by), utcOffset: at.text, price: CONFIG.price, slots: fits.slice(0, 6).map(plain) };
  if (!fits.length) {
    answer.note = "No free slot finishes in time. These are the next free ones.";
    answer.nextSlots = free.slice(0, 3).map(plain);
  }
  return answer;
}

/** Check a reservation. Returns {ok: true, slot} or a refusal. */
export function checkReservation(args, taken, now) {
  const at = zone(args);
  if (!at) return ZONE_REFUSAL;
  const refused = whRefusal(args.wh);
  if (refused) return refused;
  const slot = openSlots(now, at.minutes).find((s) => s.id === args.slotId);
  if (!slot) return { ok: false, reason: "That slot does not exist or has already started. Look for free slots again." };
  if (taken.has(slot.id)) return { ok: false, reason: "That slot has just been taken. Look for free slots again." };
  return { ok: true, slot: plain(slot) };
}

/** What the point offers, for its page and its agent. */
export function pointFacts(now, args) {
  const at = zone(args);
  return {
    name: CONFIG.name,
    place: CONFIG.place,
    open: `${two(CONFIG.opens)}:00 to ${two(CONFIG.closes)}:00 every day`,
    sockets: CONFIG.sockets.length,
    slotHours: CONFIG.slotHours,
    mostWhPerSlot: MAX_WH,
    daysAhead: CONFIG.daysAhead,
    price: CONFIG.price,
    rules: CONFIG.rules,
    now: at ? `${showTime(localNow(now, at.minutes))} (UTC${at.text})` : null,
    page: "https://shams-point.higgsfield.app/",
  };
}
