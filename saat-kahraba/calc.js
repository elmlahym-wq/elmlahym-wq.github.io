/*
 * calc.js: كل حساب «ساعة كهرباء» موجود هنا فقط، بدون أي علاقة بشكل الصفحة.
 *
 * الفكرة بثلاث خطوات:
 *   1) طاقة البطارية = فولت × أمبير ساعة × (نسبة الشحن − الحد الآمن) × كفاءة المحوّل
 *   2) طاقة الشمس    = واط اللوح × ساعات الشمس × نسبة ما يصل فعلا
 *   3) نمشي على الأجهزة من الأهم للأقل أهمية، وكل جهاز يأخذ (واط × ساعات) حتى تخلص الطاقة.
 *
 * وحدة الطاقة في كل الملف: واط ساعة (Wh).
 */
(function (root) {
  "use strict";

  // ترتيب الأولوية: الأول يأخذ طاقته أولا.
  const CATEGORIES = [
    { id: "medical", label: "طبي" },
    { id: "internet", label: "إنترنت" },
    { id: "light", label: "إضاءة" },
    { id: "charging", label: "شحن" },
    { id: "other", label: "باقي الأجهزة" }
  ];

  // الحد الآمن: نسبة الشحن التي لا ننزل تحتها حتى لا تتلف البطارية.
  // أرقام عامة تقريبية، والمستخدم يقدر يغيّرها حسب ورقة بطاريته.
  const BATTERY_TYPES = [
    { id: "lead", label: "رصاص / جل", safeLimit: 50 },
    { id: "lithium", label: "ليثيوم", safeLimit: 20 }
  ];

  // الحدود المقبولة لكل خانة: [أقل قيمة، أكبر قيمة]
  const LIMITS = {
    volts: [1, 500],
    ampHours: [0.1, 5000],
    charge: [0, 100],
    safeLimit: [0, 95],
    inverter: [10, 100],
    panelWatts: [1, 20000],
    sunHours: [0, 14],
    solarFactor: [1, 100],
    watts: [0.1, 10000],
    count: [1, 50],
    hours: [0.1, 24]
  };

  const EPS = 1e-6; // هامش صغير جدا لأخطاء الكسور في الكمبيوتر

  // يحوّل النص إلى رقم، ويقبل الأرقام العربية ٠١٢ والفاصلة العربية. غير المفهوم يرجع NaN.
  function parseNumber(value) {
    if (typeof value === "number") return value;
    const text = String(value == null ? "" : value)
      .trim()
      .replace(/[٠-٩]/g, (d) => "٠١٢٣٤٥٦٧٨٩".indexOf(d))
      .replace(/[۰-۹]/g, (d) => "۰۱۲۳۴۵۶۷۸۹".indexOf(d))
      .replace(/[٫,،]/g, ".");
    return /^-?(\d+\.?\d*|\.\d+)$/.test(text) ? Number(text) : NaN;
  }

  // يفحص خانة واحدة: يرجع الرقم، ويسجل خطأ إذا القيمة فاضية أو خارج الحدود.
  function read(errors, source, field, deviceId) {
    const n = parseNumber(source[field]);
    const [min, max] = LIMITS[field];
    let message = "";
    if (Number.isNaN(n)) message = "اكتب رقم";
    else if (n < min || n > max) message = "لازم يكون بين " + min + " و " + max;
    else if (field === "count" && !Number.isInteger(n)) message = "العدد لازم يكون صحيح";
    if (message) errors.push({ field, deviceId: deviceId || null, message });
    return n;
  }

  function batteryEnergy(volts, ampHours, charge, safeLimit, inverter) {
    // لو الشحن تحت الحد الآمن، المتاح صفر وليس رقما سالبا.
    const usablePercent = Math.max(0, charge - safeLimit);
    return volts * ampHours * (usablePercent / 100) * (inverter / 100);
  }

  function solarEnergy(panelWatts, sunHours, solarFactor) {
    return panelWatts * sunHours * (solarFactor / 100);
  }

  // يرتب الأجهزة حسب الأولوية. داخل نفس الفئة يبقى ترتيب المستخدم كما هو.
  function sortByPriority(devices) {
    const rank = (d) => {
      const i = CATEGORIES.findIndex((c) => c.id === d.category);
      return i < 0 ? CATEGORIES.length : i;
    };
    return devices.slice().sort((a, b) => rank(a) - rank(b));
  }

  // يوزع كمية طاقة على أجهزة مرتبة، ويرجع حصة كل جهاز بالواط ساعة.
  function share(energy, sorted) {
    let left = energy;
    const given = sorted.map((d) => {
      const need = d.watts * d.count * d.hours;
      if (need <= left + EPS) {
        left = Math.max(0, left - need);
        return need;
      }
      const part = left; // ما بكفي كل المطلوب: يأخذ الباقي كله، واللي بعده صفر
      left = 0;
      return part;
    });
    return { given, left };
  }

  function calculate(input) {
    const errors = [];
    const b = input.battery;
    const volts = read(errors, b, "volts");
    const ampHours = read(errors, b, "ampHours");
    const charge = read(errors, b, "charge");
    const safeLimit = read(errors, b, "safeLimit");
    const inverter = read(errors, b, "inverter");

    let panelWatts = 0, sunHours = 0, solarFactor = 0;
    if (input.solar.enabled) {
      panelWatts = read(errors, input.solar, "panelWatts");
      sunHours = read(errors, input.solar, "sunHours");
      solarFactor = read(errors, input.solar, "solarFactor");
    }

    const devices = input.devices.map((d) => ({
      id: d.id,
      name: String(d.name || "").trim() || "جهاز بدون اسم",
      category: d.category,
      watts: read(errors, d, "watts", d.id),
      count: read(errors, d, "count", d.id),
      hours: read(errors, d, "hours", d.id)
    }));

    // مع أي خانة خطأ لا نعطي خطة، حتى لا يعتمد أحد على رقم غلط.
    if (errors.length) return { ok: false, errors };

    const batteryWh = batteryEnergy(volts, ampHours, charge, safeLimit, inverter);
    const solarWh = solarEnergy(panelWatts, sunHours, solarFactor);
    const totalWh = batteryWh + solarWh;

    const sorted = sortByPriority(devices);
    const withSun = share(totalWh, sorted);
    const batteryOnly = share(batteryWh, sorted); // نفس الخطة لو الشمس ما طلعت

    const plan = sorted.map((d, i) => {
      const load = d.watts * d.count;
      const needWh = load * d.hours;
      let givenWh = withSun.given[i];
      let runHours = givenWh / load;
      let status = "partial";
      if (givenWh >= needWh - EPS) {
        status = "full";
        runHours = d.hours;
      } else if (toMinutes(runHours) < 1) {
        status = "off"; // أقل من دقيقة = مطفي
        givenWh = 0;
        runHours = 0;
      }
      return {
        id: d.id, name: d.name, category: d.category, count: d.count,
        load, needWh, givenWh, runHours, wantedHours: d.hours, status,
        needsSun: givenWh > batteryOnly.given[i] + EPS
      };
    });

    return {
      ok: true,
      batteryWh, solarWh, totalWh,
      neededWh: plan.reduce((sum, p) => sum + p.needWh, 0),
      leftWh: withSun.left,
      belowSafeLimit: charge <= safeLimit,
      medicalShort: plan.some((p) => p.category === "medical" && p.status !== "full"),
      medicalNeedsSun: plan.some((p) => p.category === "medical" && p.needsSun),
      // الحمل لو اشتغلت كل الأجهزة المسموحة بنفس اللحظة، لمقارنته بقدرة المحوّل
      peakWatts: plan.reduce((sum, p) => sum + (p.status === "off" ? 0 : p.load), 0),
      plan
    };
  }

  // نقرّب للأسفل دائما: أحسن نوعد بأقل من الموجود، مش بأكثر.
  function toMinutes(hours) {
    return Math.floor(hours * 60 + EPS);
  }

  function countWord(n, one, two, few, many) {
    if (n === 1) return one;
    if (n === 2) return two;
    return n + " " + (n <= 10 ? few : many);
  }

  function formatDuration(hours) {
    const total = toMinutes(hours);
    const h = Math.floor(total / 60);
    const m = total % 60;
    const parts = [];
    if (h) parts.push(countWord(h, "ساعة", "ساعتين", "ساعات", "ساعة"));
    if (m) parts.push(countWord(m, "دقيقة", "دقيقتين", "دقائق", "دقيقة"));
    return parts.join(" و") || "0 دقيقة";
  }

  const api = {
    CATEGORIES, BATTERY_TYPES, LIMITS,
    parseNumber, batteryEnergy, solarEnergy, sortByPriority, calculate, formatDuration
  };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.SaatCalc = api;
})(typeof self !== "undefined" ? self : this);
