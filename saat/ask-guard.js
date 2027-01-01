// Ask guard: a check, in code, of every sentence an agent wants to send to another site.
//
// The Open Agentic Web runtime shows the visitor a consent card before a partner is asked.
// The card relies on the visitor reading each word, and the model writes those words. This
// guard runs first. It lets through only sentences that match a shape the site allows, with
// the values the site itself worked out. Anything else is refused before the card opens,
// and the agent is told why.
//
// Use it on any site made with the agentify-website skill:
//
//   const guard = new AskGuard({
//     rules: () => [{ name: "find", pattern: /^Table for (\d) on (\d{4}-\d\d-\d\d)\.$/, check: ([, n]) => Number(n) === party() }],
//     privateWords: () => [customer.name, customer.phone],
//   });
//   const ask = engine.onConsent;
//   engine.onConsent = (info) => guard.review(info, ask);
//
// It has no dependencies and never stores or sends anything.

export class AskGuard {
  /**
   * rules: returns [{name, pattern, check}]. pattern must match the whole sentence. check,
   *   optional, gets the match and returns true, or a reason in words.
   * privateWords: returns words that must never leave, such as names on the page.
   * onRecord: called with {at, to, text, result, reason} for the page's own log.
   */
  constructor({ rules, privateWords = () => [], onRecord = () => {} }) {
    this.rules = rules;
    this.privateWords = privateWords;
    this.onRecord = onRecord;
  }

  /** {ok: true, rule} or {ok: false, reason}. */
  check(text) {
    const sentence = String(text ?? "").trim();
    const lower = sentence.toLowerCase();
    // Two letters or fewer would match inside ordinary words.
    if (this.privateWords().some((word) => word.trim().length > 2 && lower.includes(word.trim().toLowerCase()))) {
      return { ok: false, reason: "The request names something that stays on this page." };
    }
    for (const rule of this.rules()) {
      const match = rule.pattern.exec(sentence);
      if (!match || match[0] !== sentence) continue;
      const verdict = rule.check ? rule.check(match) : true;
      return verdict === true ? { ok: true, rule: rule.name } : { ok: false, reason: verdict || "The values are not the ones this page worked out." };
    }
    return { ok: false, reason: "The request is not one of the exact sentences this page allows." };
  }

  /**
   * Check a runtime consent request, then ask the visitor. Throwing is how the runtime
   * lets a site refuse: nothing is sent, and the agent reads the reason.
   * "Always allow" counts once, because the runtime would skip this guard afterwards.
   */
  async review(info, ask) {
    const record = (result, reason = "") => this.onRecord({ at: new Date(), to: info.peerLabel || info.peerOrigin, text: info.requestText ?? "", result, reason });
    const verdict = this.check(info.requestText);
    if (!verdict.ok) {
      record("blocked", verdict.reason);
      throw new Error(`Nothing was sent. ${verdict.reason}`);
    }
    const decision = await ask(info);
    const allowed = decision === "allow" || decision === "always";
    record(allowed ? "sent" : "declined");
    return allowed ? "allow" : "decline";
  }
}
