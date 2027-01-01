// The one home this page shows. The page, the agent's actions and site.js import it, so
// they all change the same data.
import { AskGuard } from "../ask-guard.js";
import { askRules } from "./ask.js";
import { Home } from "./home.js";

function browserStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null; // Storage blocked by the browser. The page works without saving.
  }
}

const storage = browserStorage();
const savedLanguage = (() => { try { return storage?.getItem("saat.language"); } catch { return null; } })();

export const language = { code: savedLanguage ?? (String(globalThis.navigator?.language).startsWith("ar") ? "ar" : "en") };
export const home = new Home({ storage, arabic: language.code === "ar" });

/** What agents tried to send, newest last. In memory only. */
export const log = [];
const watchers = [];
export const onLog = (watcher) => watchers.push(watcher);
export function record(entry) {
  log.push(entry);
  for (const watcher of watchers) watcher();
}

const MEDICAL = ["medical", "insulin", "nebuli", "oxygen", "patient", "طبي", "مريض", "إنسولين"];

export const guard = new AskGuard({
  rules: () => askRules(home),
  privateWords: () => [...MEDICAL, ...home.data.devices.map((d) => d.name)],
  onRecord: record,
});
