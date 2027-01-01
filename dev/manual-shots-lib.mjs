// ตัวช่วยถ่ายภาพหน้าจอสำหรับคู่มือ: ใส่กรอบและตัวเลขชี้ปุ่ม แล้วบันทึกเป็น JPG
// ใช้ข้อมูลสมมติเท่านั้น ห้ามต่อฐานจริง (คู่มือเปิดดูได้โดยไม่ล็อกอิน)
import { createRequire } from "node:module";
import { mkdirSync, readFileSync } from "node:fs";
import http from "node:http";
const require = createRequire(process.env.PLAYWRIGHT_DIR || "/opt/npm-tools/node_modules/");
const { chromium } = require("playwright-core");

export const MOBILE = { width: 390, height: 780 };
export const DESKTOP = { width: 1100, height: 720 };

export async function openBrowser(out) {
  mkdirSync(out, { recursive: true });
  const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
  const page = async (viewport = MOBILE, cookies = [], init) => {
    const ctx = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: "th-TH", timezoneId: "Asia/Bangkok", reducedMotion: "reduce", serviceWorkers: "block" });
    if (cookies.length) await ctx.addCookies(cookies);
    if (init) await ctx.addInitScript(init.fn, init.arg);
    const p = await ctx.newPage();
    p.setDefaultTimeout(8000);
    await p.route(/^https?:\/\/(?!localhost|127\.0\.0\.1)/, (r) => r.abort());
    await p.route("**/portal-warp.js", (r) => r.abort());
    p.on("pageerror", (e) => console.log("  pageerror", e.message.slice(0, 160)));
    return p;
  };
  // marks = [selector หรือ locator, ...] เรียงเป็น 1, 2, 3 …  · opt.clipTo = selector ที่จะตัดภาพให้เหลือเฉพาะส่วนนั้น
  const shot = async (p, name, marks = [], opt = {}) => {
    await p.waitForTimeout(opt.wait ?? 450);
    const boxes = [];
    for (const m of marks) {
      const loc = typeof m === "string" ? p.locator(m).locator("visible=true").first() : m.first();
      const b = await loc.boundingBox();
      if (!b) throw new Error(`${name}: หาไม่พบ ${typeof m === "string" ? m : "locator"}`);
      const v = p.viewportSize();
      if (b.y + b.height / 2 > v.height || b.y + b.height / 2 < 0) throw new Error(`${name}: อยู่นอกภาพ ${m}`);
      boxes.push(b);
    }
    let clip;
    if (opt.clipTo) {
      const c = await p.locator(opt.clipTo).locator("visible=true").first().boundingBox(), v = p.viewportSize(), m = opt.pad ?? 20;
      const x = Math.max(c.x - m, 0), y = Math.max(c.y - m, 0);
      clip = { x, y, width: Math.min(c.x + c.width + m, v.width) - x, height: Math.min(c.y + c.height + m, v.height) - y };
    }
    await p.evaluate((bs) => {
      const host = document.createElement("div"); host.id = "manualMarks"; host.popover = "manual";
      host.style.cssText = "position:fixed;inset:0;width:100vw;height:100vh;max-width:none;max-height:none;margin:0;padding:0;border:0;background:transparent;pointer-events:none;overflow:visible;z-index:2147483647";
      bs.forEach((b, i) => {
        const r = document.createElement("div");
        r.style.cssText = `position:absolute;left:${b.x - 4}px;top:${b.y - 4}px;width:${b.width + 8}px;height:${b.height + 8}px;border:3px solid #e0241b;border-radius:10px;box-sizing:border-box`;
        const n = document.createElement("div"); n.textContent = i + 1;
        const left = Math.min(Math.max(b.x + b.width - (b.height < 28 ? -4 : 10), 2), innerWidth - 32), top = Math.max(b.y - 16, 2);
        n.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:28px;height:28px;border-radius:50%;background:#e0241b;color:#fff;font:700 17px/28px Arial,sans-serif;text-align:center;box-shadow:0 0 0 2px #fff`;
        host.append(r, n);
      });
      document.body.append(host); host.showPopover?.();
    }, boxes);
    await p.screenshot({ path: `${out}/${name}.jpg`, type: "jpeg", quality: 78, clip });
    await p.evaluate(() => document.getElementById("manualMarks")?.remove());
    console.log("ถ่ายแล้ว", name);
  };
  return { page, shot, close: () => browser.close() };
}

// ---------- ฐานจำลองในหน่วยความจำ และเซิร์ฟเวอร์ในเครื่องที่รันโค้ด Worker จริง ----------
export function memoryD1(db) {
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a.map((v) => (v === undefined ? null : typeof v === "boolean" ? Number(v) : v instanceof ArrayBuffer ? new Uint8Array(v) : v))),
    _run() {
      const s = db.prepare(sql);
      if (s.columns().length) { const results = s.all(...args); return { results, success: true, meta: { changes: 0 } }; }
      const r = s.run(...args);
      return { results: [], success: true, meta: { changes: Number(r.changes), last_row_id: Number(r.lastInsertRowid) } };
    },
    async first(col) { const r = this._run().results[0] ?? null; return r && col ? r[col] : r; },
    async all() { return this._run(); },
    async run() { return this._run(); },
  });
  return { prepare: (sql) => stmt(sql), exec: async (sql) => db.exec(sql),
    async batch(list) { db.exec("BEGIN"); try { const out = list.map((s) => s._run()); db.exec("COMMIT"); return out; } catch (e) { db.exec("ROLLBACK"); throw e; } } };
}

const TYPES = { html: "text/html; charset=utf-8", js: "text/javascript", mjs: "text/javascript", css: "text/css", png: "image/png", jpg: "image/jpeg", svg: "image/svg+xml", json: "application/json", ttf: "font/ttf", woff2: "font/woff2", webmanifest: "application/manifest+json" };
export const assetsFrom = (dir) => ({ async fetch(r) {
  let f = decodeURIComponent(new URL(r.url).pathname); if (f.endsWith("/")) f += "index.html";
  for (const p of [f, f + ".html"]) try { return new Response(readFileSync(dir + p), { headers: { "content-type": TYPES[p.split(".").pop()] || "application/octet-stream" } }); } catch {}
  return new Response("not found", { status: 404 });
} });

export async function serve(handle, port) {
  const server = http.createServer(async (q, s) => {
    const c = []; for await (const x of q) c.push(x);
    try {
      const r = await handle(new Request(`http://localhost:${port}${q.url}`, { method: q.method, headers: q.headers, redirect: "manual", body: ["GET", "HEAD"].includes(q.method) ? undefined : Buffer.concat(c) }), { waitUntil(x) { x?.catch?.(() => {}); } });
      const h = {}; r.headers.forEach((v, k) => { h[k] = v; }); const sc = r.headers.getSetCookie(); if (sc.length) h["set-cookie"] = sc.map((x) => x.replace(/;\s*Secure/i, "").replace(/;\s*Domain=[^;]+/i, ""));
      if (r.status >= 400) console.log("  ", r.status, q.method, q.url);
      s.writeHead(r.status, h); s.end(Buffer.from(await r.arrayBuffer()));
    } catch (e) { console.log("  ERR", q.url, e.message); s.writeHead(500); s.end(); }
  });
  await new Promise((ok) => server.listen(port, ok));
  return server;
}

// ภาพวาดจำลองแทนภาพถ่ายจริง (ไม่มีบุคคล)
export const fakePhoto = (n) => { const h = (n * 67) % 360; return `<svg xmlns="http://www.w3.org/2000/svg" width="900" height="600" viewBox="0 0 900 600"><defs><linearGradient id="g" x2="0" y2="1"><stop stop-color="hsl(${h} 70% 72%)"/><stop offset="1" stop-color="hsl(${(h + 40) % 360} 80% 90%)"/></linearGradient></defs><rect width="900" height="600" fill="url(#g)"/><circle cx="${180 + (n * 130) % 560}" cy="140" r="58" fill="#fff6c9"/><path d="M0 420Q200 ${250 + (n * 37) % 90} 430 400T900 360V600H0z" fill="hsl(${(h + 110) % 360} 38% 52%)"/><path d="M0 500Q260 400 520 480T900 450V600H0z" fill="hsl(${(h + 120) % 360} 42% 40%)"/><path d="M${300 + (n * 53) % 260} 470v-120h150v120zm-20-120 95-62 95 62z" fill="#fff" opacity=".9"/></svg>`; };
