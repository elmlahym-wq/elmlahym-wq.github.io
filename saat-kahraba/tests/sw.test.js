// يشغّل sw.js مع كاش وشبكة وهميين: node --test tests/sw.test.js
const test = require("node:test"), assert = require("node:assert/strict");
const fs = require("fs"), path = require("path"), vm = require("vm");
const APP = path.join(__dirname, ".."), BASE = "https://example.test/saat/";

test("يخزن كل الملفات، يخدمها بدون شبكة، ولا يمسح كاش غيره", async () => {
  const stores = new Map([["saat-kahraba-0", new Map()], ["other-app-1", new Map()]]);
  let online = true;
  const fetchFile = async (req) => {
    if (!online) throw new TypeError("offline");
    const rel = new URL(req.url).pathname.replace("/saat/", "") || "index.html";
    return new Response(fs.readFileSync(path.join(APP, rel))); // يفشل إذا الملف مش موجود
  };
  const clean = (u) => u.split(/[?#]/)[0];
  const open = async (n) => {
    if (!stores.has(n)) stores.set(n, new Map());
    const m = stores.get(n);
    return {
      addAll: async (rs) => { for (const r of rs) m.set(clean(r.url), await fetchFile(r)); },
      match: async (r) => m.get(clean(r.url))?.clone()
    };
  };
  const on = {};
  const self = { addEventListener: (t, f) => { on[t] = f; }, skipWaiting() {}, clients: { claim() {} }, location: new URL(BASE) };
  class Req extends Request { constructor(u, o) { super(new URL(u, BASE), o); } }
  vm.runInNewContext(fs.readFileSync(path.join(APP, "sw.js"), "utf8"), {
    self, URL, Request: Req, Promise, fetch: fetchFile,
    caches: { open, keys: async () => [...stores.keys()], delete: async (k) => stores.delete(k) }
  });
  const fire = (t) => { let p; on[t]({ waitUntil: (x) => { p = x; } }); return p; };
  await fire("install");
  await fire("activate");
  assert.deepEqual([...stores.keys()].sort(), ["other-app-1", "saat-kahraba-1"]);

  online = false;
  const html = fs.readFileSync(path.join(APP, "index.html"), "utf8");
  const linked = [...html.matchAll(/(?:src|href)="([^"#:]+)"/g)].map((m) => m[1]);
  assert.ok(linked.length >= 6);
  for (const f of ["", "index.html", "?utm=1", ...linked]) {
    let p;
    on.fetch({ request: new Request(BASE + f), respondWith: (x) => { p = x; } });
    const res = await p;
    assert.ok((await res.arrayBuffer()).byteLength > 0, f);
  }
});
