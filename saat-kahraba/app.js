/* app.js: شكل الصفحة فقط (خانات، حفظ، عرض). الحساب كله في calc.js */
(function () {
  "use strict";
  const Calc = self.SaatCalc;
  const KEY = "saat-kahraba-v1";
  const $ = (id) => document.getElementById(id);

  // قيم تقريبية عامة: نقطة بداية فقط، والملصق على الجهاز هو المرجع.
  const PRESETS = [
    { name: "جهاز بخار (تبخيرة)", category: "medical", watts: 100, count: 1, hours: 1 },
    { name: "مولّد أكسجين منزلي", category: "medical", watts: 350, count: 1, hours: 8 },
    { name: "راوتر", category: "internet", watts: 10, count: 1, hours: 12 },
    { name: "لمبة LED", category: "light", watts: 9, count: 1, hours: 6 },
    { name: "شحن جوال", category: "charging", watts: 10, count: 1, hours: 2 },
    { name: "شحن لابتوب", category: "charging", watts: 60, count: 1, hours: 2 },
    { name: "مروحة", category: "other", watts: 45, count: 1, hours: 6 },
    { name: "تلفزيون LED", category: "other", watts: 60, count: 1, hours: 4 },
    { name: "ثلاجة صغيرة", category: "other", watts: 100, count: 1, hours: 8 },
    { name: "جهاز ثاني", category: "other", watts: "", count: 1, hours: 1 }
  ];

  const FIELDS = {
    "battery-fields": [["battery", "volts", "فولت"], ["battery", "ampHours", "أمبير ساعة"], ["battery", "charge", "الشحن الآن %"]],
    "solar-fields": [["solar", "panelWatts", "قدرة اللوح، واط"], ["solar", "sunHours", "ساعات الشمس"]],
    "assumption-fields": [
      ["battery", "safeLimit", "لا تنزل تحت %"],
      ["battery", "inverter", "كفاءة المحوّل %"],
      ["solar", "solarFactor", "اللي بيوصل من اللوح %"]
    ]
  };

  function example() {
    const pick = (i, extra) => Object.assign({ id: "d" + i }, PRESETS[i], extra);
    return {
      touched: false,
      nextId: 100,
      battery: { type: "lead", volts: 12, ampHours: 100, charge: 90, safeLimit: 50, inverter: 85 },
      solar: { enabled: false, panelWatts: 200, sunHours: 4, solarFactor: 65 },
      devices: [pick(2), pick(3, { count: 3 }), pick(4, { count: 4 }), pick(7), pick(6)]
    };
  }

  // نقرأ المحفوظ بحذر: لو ناقص أو خربان نرجع للمثال بدل ما الصفحة توقف.
  function load() {
    const base = example();
    try {
      const saved = JSON.parse(localStorage.getItem(KEY));
      if (!saved || !Array.isArray(saved.devices)) return base;
      return {
        touched: Boolean(saved.touched),
        nextId: Number(saved.nextId) || Date.now(),
        battery: Object.assign(base.battery, saved.battery),
        solar: Object.assign(base.solar, saved.solar),
        devices: saved.devices.filter((d) => d && typeof d === "object" && d.id)
      };
    } catch (e) {
      return base;
    }
  }

  let state = load();
  let result = null;

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* التخزين مقفل: الأداة تشتغل بدون حفظ */ }
  }

  function el(tag, props, ...children) {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  }

  function changed() {
    state.touched = true;
    save();
    update();
  }

  // خانة رقم مربوطة بالحالة مباشرة
  function numberField(target, field, label, scope) {
    const input = el("input", { type: "text", inputMode: "decimal", autocomplete: "off", className: "num", value: target[field] });
    const err = el("span", { className: "err", id: "err-" + scope + "-" + field });
    input.dataset.key = scope + "-" + field;
    input.setAttribute("aria-describedby", err.id);
    input.addEventListener("input", () => { target[field] = input.value; changed(); });
    return el("label", { className: "field" }, el("span", { textContent: label }), input, err);
  }

  function renderInputs() {
    for (const [box, list] of Object.entries(FIELDS)) {
      $(box).replaceChildren(...list.map(([group, field, label]) => numberField(state[group], field, label, "main")));
    }
    $("battery-types").replaceChildren(...Calc.BATTERY_TYPES.map((t) => {
      const radio = el("input", { type: "radio", name: "battery-type", value: t.id, checked: state.battery.type === t.id });
      radio.addEventListener("change", () => {
        state.battery.type = t.id;
        state.battery.safeLimit = t.safeLimit; // كل نوع له حد آمن مختلف
        document.querySelector('[data-key="main-safeLimit"]').value = t.safeLimit;
        changed();
      });
      return el("label", {}, radio, el("span", { textContent: t.label }));
    }));
    $("solar-enabled").checked = state.solar.enabled;
    renderDevices();
  }

  function renderDevices() {
    state.devices = Calc.sortByPriority(state.devices);
    $("devices").replaceChildren(...state.devices.map((d, i) => {
      const name = el("input", { type: "text", value: d.name, maxLength: 40, autocomplete: "off" });
      name.setAttribute("aria-label", "اسم الجهاز");
      name.addEventListener("input", () => { d.name = name.value; changed(); });

      const prev = state.devices[i - 1];
      const up = el("button", { type: "button", className: "icon", textContent: "↑", title: "قدّمه على اللي قبله" });
      up.setAttribute("aria-label", "قدّم " + d.name);
      up.disabled = !prev || prev.category !== d.category;
      up.addEventListener("click", () => {
        state.devices[i - 1] = d;
        state.devices[i] = prev;
        renderDevices();
        changed();
      });

      const remove = el("button", { type: "button", className: "icon", textContent: "✕", title: "احذف" });
      remove.setAttribute("aria-label", "احذف " + d.name);
      remove.addEventListener("click", () => {
        state.devices.splice(i, 1);
        renderDevices();
        changed();
        const next = $("devices").querySelectorAll(".device-head input")[Math.min(i, state.devices.length - 1)];
        (next || $("presets").querySelector("button")).focus({ preventScroll: true });
      });

      const cat = el("select", {}, ...Calc.CATEGORIES.map((c) => el("option", { value: c.id, textContent: c.label })));
      cat.value = d.category;
      cat.addEventListener("change", () => { d.category = cat.value; renderDevices(); changed(); });

      return el("li", { className: "device" },
        el("div", { className: "device-head" }, name, up, remove),
        el("div", { className: "device-grid" },
          numberField(d, "watts", "واط", d.id),
          numberField(d, "count", "العدد", d.id),
          numberField(d, "hours", "كم ساعة بدك؟", d.id),
          el("label", { className: "field cat" }, el("span", { textContent: "الأولوية" }), cat)));
    }));
  }

  function renderPresets() {
    $("presets").replaceChildren(...PRESETS.map((p) => {
      const b = el("button", { type: "button", textContent: "+ " + p.name });
      b.addEventListener("click", () => {
        const id = "d" + state.nextId++;
        state.devices.push(Object.assign({ id }, p));
        renderDevices();
        changed();
        const input = document.querySelector('[data-key="' + id + '-watts"]');
        input.focus();
        input.closest(".device").scrollIntoView({ block: "center" });
      });
      return b;
    }));
  }

  const round = (n) => Math.round(n * 10) / 10;
  const wh = (n) => Math.floor(n + 1e-6) + " واط ساعة";

  function timeText(p) {
    if (p.status === "off") return "خليه مطفي";
    return (p.status === "partial" ? "بس " : "") + Calc.formatDuration(p.runHours);
  }

  function headline(r) {
    if (!r.plan.length) return "أضف أول جهاز";
    if (r.plan.every((p) => p.status === "full")) return "الطاقة بتكفي كل اللي طلبته";
    if (r.plan.every((p) => p.status === "off")) return "ما في طاقة آمنة تشغّل فيها الآن";
    if (r.plan[0].status !== "full") return "ما بتكفي حتى أول جهاز للوقت المطلوب";
    return "بتكفي للأهم، مش لكل شي";
  }

  function hoursStrip(p) {
    const strip = el("div", { className: "hours" });
    strip.setAttribute("aria-hidden", "true");
    for (let h = 0; h < p.wantedHours; h++) {
      const size = Math.min(1, p.wantedHours - h);
      const lit = Math.max(0, Math.min(1, (p.runHours - h) / size));
      const fill = el("b", {});
      fill.style.width = lit * 100 + "%";
      const cell = el("i", {}, fill);
      cell.style.flexGrow = size;
      strip.append(cell);
    }
    return strip;
  }

  function planItem(p) {
    const label = Calc.CATEGORIES.find((c) => c.id === p.category);
    const meta = [label ? label.label : "", round(p.load) + " واط"];
    if (p.status !== "full") meta.push("طلبت " + Calc.formatDuration(p.wantedHours));
    if (p.needsSun) meta.push("بيعتمد على الشمس");
    return el("li", { className: p.status },
      el("div", { className: "row" },
        el("span", { className: "name", textContent: p.name + (p.count > 1 ? " × " + p.count : "") }),
        el("span", { className: "time", textContent: timeText(p) })),
      hoursStrip(p),
      el("div", { className: "meta", textContent: meta.join("، ") }));
  }

  function alerts(r) {
    const list = [];
    if (r.medicalShort) list.push(["alert", "الطاقة ما بتكفي الجهاز الطبي للوقت المطلوب. دبّر مصدر كهرباء ثاني من الآن، قبل ما تخلص البطارية."]);
    else if (r.medicalNeedsSun) list.push(["alert", "الجهاز الطبي معتمد على الشمس في هذه الخطة. البطارية وحدها ما بتكفيه، فجهّز بديل."]);
    if (r.belowSafeLimit) list.push(["alert soft", "شحن البطارية عند الحد الآمن أو تحته. اشحنها قبل ما تشغّل عليها، حتى ما تتلف."]);
    return list.map(([className, textContent]) => el("p", { className, textContent }));
  }

  function renderHow(r) {
    const b = state.battery, s = state.solar, n = Calc.parseNumber;
    const usable = round(Math.max(0, n(b.charge) - n(b.safeLimit)));
    const lines = [
      ["", "طاقة البطارية = فولت × أمبير ساعة × الشحن اللي فوق الحد الآمن × كفاءة المحوّل"],
      ["formula", `${n(b.volts)} × ${n(b.ampHours)} × ${usable}% × ${n(b.inverter)}% = ${wh(r.batteryWh)}`]
    ];
    if (s.enabled) {
      lines.push(["", "طاقة الشمس = واط اللوح × ساعات الشمس × النسبة اللي بتوصل فعلا (بعد خسارة الحرارة والأسلاك والشحن والمحوّل)"]);
      lines.push(["formula", `${n(s.panelWatts)} × ${n(s.sunHours)} × ${n(s.solarFactor)}% = ${wh(r.solarWh)}`]);
      lines.push(["", "طاقة الشمس بتوصل على مدار النهار، مش مرة وحدة. وإذا البطارية مليانة، جزء منها بيضيع."]);
    }
    lines.push(["", "بعدها كل جهاز بياخذ: واط × العدد × الساعات. بنبدأ بالطبي، ثم الإنترنت، الإضاءة، الشحن، والباقي. لما تخلص الطاقة، اللي بعده بيضل مطفي."]);
    $("how-body").replaceChildren(...lines.map(([className, textContent]) => el("p", { className, textContent })));
  }

  function showErrors(errors) {
    document.querySelectorAll("[data-key]").forEach((input) => {
      const [scope, field] = input.dataset.key.split("-");
      const found = errors.find((e) => (e.deviceId || "main") === scope && e.field === field);
      input.setAttribute("aria-invalid", found ? "true" : "false");
      $("err-" + input.dataset.key).textContent = found ? found.message : "";
    });
  }

  function update() {
    $("example-note").hidden = state.touched;
    $("solar-body").hidden = !state.solar.enabled;
    $("status").textContent = "";
    result = Calc.calculate(state);
    showErrors(result.ok ? [] : result.errors);
    $("copy").disabled = !result.ok || !result.plan.length;
    $("how").hidden = !result.ok;

    if (!result.ok) {
      $("output").replaceChildren(
        el("p", { className: "headline", textContent: "في خانة بدها تصليح" }),
        el("p", { className: "subline", textContent: "صلّح الخانات المعلّمة بالأحمر وبتطلع الخطة." }));
      $("bar-text").textContent = "في خانة بدها تصليح";
      // خانات الفرضيات مخفية داخل قائمة: نفتحها إذا الخطأ فيها
      if (result.errors.some((e) => ["safeLimit", "inverter", "solarFactor"].includes(e.field))) {
        document.querySelector("details.panel").open = true;
      }
      return;
    }

    const r = result;
    const nodes = [
      el("p", { className: "headline", textContent: headline(r) }),
      el("p", { className: "subline", textContent: "المتاح " + wh(r.totalWh) + "، والمطلوب " + Math.ceil(r.neededWh - 1e-6) + "." }),
      ...alerts(r),
      el("ul", { className: "plan" }, ...r.plan.map(planItem))
    ];
    if (r.peakWatts > 0) {
      nodes.push(el("p", { className: "hint", textContent: "لو اشتغلوا كلهم مع بعض بيسحبوا " + Math.ceil(r.peakWatts - 1e-6) + " واط. تأكد إن المحوّل بيتحمّلهم." }));
    }
    $("output").replaceChildren(...nodes);
    const full = r.plan.filter((p) => p.status === "full").length;
    $("bar-text").textContent = r.plan.length ? `بتكفي ${full} من ${r.plan.length} كامل، والمتاح ${wh(r.totalWh)}` : "المتاح " + wh(r.totalWh);
    renderHow(r);
  }

  function planText() {
    const lines = result.plan.map((p) => "- " + p.name + (p.count > 1 ? " × " + p.count : "") + ": " + timeText(p) + (p.needsSun ? " (بيعتمد على الشمس)" : ""));
    return ["خطة ساعة كهرباء", "المتاح " + wh(result.totalWh), ...lines, "النتائج تقديرية، والجهاز الطبي بده مصدر بديل."].join("\n");
  }

  async function copyPlan() {
    const text = planText();
    try {
      await navigator.clipboard.writeText(text);
      $("status").textContent = "انتسخت الخطة.";
    } catch (e) {
      // متصفحات قديمة أو إذن مرفوض
      const area = el("textarea", { value: text });
      document.body.append(area);
      area.select();
      const done = document.execCommand("copy");
      area.remove();
      $("status").textContent = done ? "انتسخت الخطة." : "ما قدرنا ننسخها. خذ صورة للشاشة.";
    }
  }

  $("solar-enabled").addEventListener("change", (e) => { state.solar.enabled = e.target.checked; changed(); });
  $("copy").addEventListener("click", copyPlan);
  $("reset").addEventListener("click", () => {
    if (state.touched && !confirm("بدك تمسح أرقامك وترجع للمثال؟")) return;
    state = example();
    save();
    renderInputs();
    update();
  });

  renderPresets();
  renderInputs();
  update();

  // الشريط السفلي يختفي لما الخطة تكون ظاهرة أصلا
  if ("IntersectionObserver" in self) {
    new IntersectionObserver(([entry]) => $("bar").classList.toggle("away", entry.isIntersecting)).observe($("results"));
  }
  if ("serviceWorker" in navigator) {
    navigator.serviceWorker.register("sw.js").catch(() => { /* الأداة تشتغل، بس بدون وضع الأوفلاين */ });
  }
})();
