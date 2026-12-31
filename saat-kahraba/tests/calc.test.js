// التشغيل: node --test tests/calc.test.js   (الأرقام المتوقعة محسوبة باليد في التعليقات)
const test = require("node:test");
const assert = require("node:assert/strict");
const C = require("../calc.js");

const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const dev = (id, category, watts, count, hours) => ({ id, name: id, category, watts, count, hours });
const input = (devices, battery, solar) => ({
  battery: { volts: 12, ampHours: 100, charge: 90, safeLimit: 50, inverter: 85, ...battery },
  solar: { enabled: false, panelWatts: 200, sunHours: 4, solarFactor: 65, ...solar },
  devices
});
const EXAMPLE = [
  dev("tv", "other", 60, 1, 4), dev("router", "internet", 10, 1, 12),
  dev("phones", "charging", 10, 4, 2), dev("lamps", "light", 9, 3, 6), dev("fan", "other", 45, 1, 6)
];

test("المثال: 12×100×40%×85% = 408", () => {
  const r = C.calculate(input(EXAMPLE));
  near(r.batteryWh, 408);
  assert.deepEqual(r.plan.map((p) => p.id), ["router", "lamps", "phones", "tv", "fan"]);
  // 120 + 162 + 80 = 362، يبقى 46 للتلفزيون = 46/60 ساعة = 46 دقيقة، والمروحة مطفية
  assert.deepEqual(r.plan.map((p) => p.status), ["full", "full", "full", "partial", "off"]);
  near(r.plan[3].givenWh, 46);
  assert.equal(C.formatDuration(r.plan[3].runHours), "46 دقيقة");
  near(r.neededWh, 872); // 362 + 240 + 270
  near(r.peakWatts, 137); // 10 + 27 + 40 + 60
});

test("بطارية فاضية: صفر وليس رقم سالب", () => {
  for (const charge of [0, 30, 50]) {
    const r = C.calculate(input(EXAMPLE, { charge }));
    assert.equal(r.totalWh, 0);
    assert.ok(r.belowSafeLimit && r.plan.every((p) => p.status === "off"));
  }
});

test("الطبي وحده أكبر من الطاقة: 350×8 = 2800 مقابل 408", () => {
  const r = C.calculate(input([dev("router", "internet", 10, 1, 12), dev("oxygen", "medical", 350, 1, 8)]));
  assert.equal(r.plan[0].id, "oxygen");
  assert.equal(r.plan[0].status, "partial");
  assert.equal(C.formatDuration(r.plan[0].runHours), "ساعة و9 دقائق"); // 408/350 = 1.1657 ساعة = 69.9 دقيقة
  assert.equal(r.plan[1].status, "off");
  assert.ok(r.medicalShort);
});

test("مع الشمس: 200×4×65% = 520، المجموع 928", () => {
  const r = C.calculate(input(EXAMPLE, {}, { enabled: true }));
  near(r.solarWh, 520);
  near(r.totalWh, 928);
  assert.ok(r.plan.every((p) => p.status === "full"));
  near(r.leftWh, 56); // 928 - 872
  // بدون شمس يكفي أول ثلاثة فقط
  assert.deepEqual(r.plan.map((p) => p.needsSun), [false, false, false, true, true]);
});

test("طبي يعتمد على الشمس يظهر تنبيهه", () => {
  const r = C.calculate(input([dev("m", "medical", 100, 1, 6)], {}, { enabled: true }));
  assert.ok(r.medicalNeedsSun && !r.medicalShort);
});

test("ليثيوم: 24×100×(100-20)%×90% = 1728", () => {
  near(C.calculate(input([], { volts: 24, charge: 100, safeLimit: 20, inverter: 90 })).totalWh, 1728);
});

test("المطلوب يساوي المتاح بالضبط: يكفي", () => {
  const r = C.calculate(input([dev("a", "light", 40.8, 1, 10)]));
  assert.equal(r.plan[0].status, "full");
});

test("مدخلات غلط: لا خطة، والخطأ على الخانة الصحيحة", () => {
  for (const bad of ["", "abc", -5, 0, "1.2.3", "Infinity"]) {
    const r = C.calculate(input(EXAMPLE, { volts: bad }));
    assert.equal(r.ok, false);
    assert.deepEqual(r.errors.map((e) => e.field), ["volts"]);
  }
  assert.equal(C.calculate(input(EXAMPLE, { charge: 101 })).ok, false);
  const r = C.calculate(input([dev("x", "light", 0, 1.5, 25)]));
  assert.deepEqual(r.errors.map((e) => [e.deviceId, e.field]), [["x", "watts"], ["x", "count"], ["x", "hours"]]);
});

test("اللوح المطفي لا يُفحص ولا يُحسب", () => {
  const r = C.calculate(input([], {}, { panelWatts: "" }));
  assert.ok(r.ok && r.solarWh === 0);
});

test("الأرقام العربية", () => {
  assert.equal(C.parseNumber("١٢٫٥"), 12.5);
  assert.equal(C.parseNumber("۱۲"), 12);
  near(C.calculate(input([], { volts: "١٢", ampHours: "١٠٠" })).totalWh, 408);
});

test("صياغة الوقت", () => {
  const cases = [[1, "ساعة"], [2, "ساعتين"], [3, "3 ساعات"], [12, "12 ساعة"], [1.5, "ساعة و30 دقيقة"], [200 / 60, "3 ساعات و20 دقيقة"], [2 / 60, "دقيقتين"]];
  for (const [h, text] of cases) assert.equal(C.formatDuration(h), text);
});
