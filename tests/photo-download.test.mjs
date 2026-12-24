import test from "node:test";
import assert from "node:assert/strict";
import { fileNamer, savePhotos, splitBatches, usesShareSheet } from "../public/photo-download.js";

const photos = (n) => Array.from({ length: n }, (_, i) => ({ id: i + 1, file_name: "ภาพ.jpg", file_size: 1000 }));
const err = (name) => Object.assign(new Error(name), { name });
const makeUi = () => ({ taps: 0, status() {}, async waitTap() { this.taps++; } });
function mockFetch(t, bad = []) {
  const urls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    urls.push(url);
    return bad.some((id) => url === `/img/${id}/full`) ? new Response("", { status: 502 }) : new Response("x", { headers: { "Content-Type": "image/jpeg" } });
  });
  return urls;
}

test("ใช้แผ่นแชร์เฉพาะ iPhone/iPad ที่แชร์ไฟล์ได้", () => {
  const f = { share() {}, canShare: () => true };
  assert.equal(usesShareSheet({ ...f, userAgent: "iPhone" }), true);
  assert.equal(usesShareSheet({ ...f, userAgent: "Macintosh", maxTouchPoints: 5 }), true);
  assert.equal(usesShareSheet({ ...f, userAgent: "Macintosh", maxTouchPoints: 0 }), false);
  assert.equal(usesShareSheet({ ...f, userAgent: "Android" }), false);
  assert.equal(usesShareSheet({ userAgent: "iPhone" }), false);
});

test("แบ่งชุดตามจำนวนและขนาด และชื่อไฟล์ไม่ซ้ำ", () => {
  assert.deepEqual(splitBatches(photos(65)).map((b) => b.length), [30, 30, 5]);
  assert.deepEqual(splitBatches([{ file_size: 9 }, { file_size: 9 }, { file_size: 99 }], 30, 20).map((b) => b.length), [2, 1]);
  const name = fileNamer();
  assert.deepEqual([name("a.jpg"), name("A.jpg"), name("b", "image/png")], ["a.jpg", "A (2).jpg", "b.png"]);
});

test("เครื่องทั่วไป: บันทึกทีละไฟล์จากภาพต้นฉบับ ข้ามภาพที่โหลดไม่ได้", async (t) => {
  const urls = mockFetch(t, [2]), names = [];
  const r = await savePhotos(photos(3), { ui: makeUi(), share: false, gap: 0, save: (f) => names.push(f.name) });
  assert.deepEqual(r, { saved: 2, failed: 1 });
  assert.deepEqual(urls, ["/img/1/full", "/img/2/full", "/img/3/full"]);
  assert.deepEqual(names, ["ภาพ.jpg", "ภาพ (2).jpg"]);
});

test("iPhone: แชร์ทุกภาพพร้อมกัน ถ้าหมดสิทธิ์แตะหรือปิดแผ่นให้แตะใหม่", async (t) => {
  mockFetch(t);
  const ui = makeUi(), sizes = [], errors = [err("NotAllowedError"), err("AbortError")];
  const nav = { async share({ files }) { if (errors.length) throw errors.shift(); sizes.push(files.length); } };
  assert.deepEqual(await savePhotos(photos(35), { ui, share: true, nav }), { saved: 35, failed: 0 });
  assert.deepEqual(sizes, [30, 5]);
  assert.equal(ui.taps, 2);
});

test("ยกเลิกแล้วหยุดทันที", async (t) => {
  mockFetch(t);
  const c = new AbortController(), saved = [];
  await assert.rejects(savePhotos(photos(3), { ui: makeUi(), signal: c.signal, share: false, gap: 0, save: (f) => { saved.push(f); c.abort(); } }));
  assert.equal(saved.length, 1);
});

test("กดค้าง: รอยกนิ้วก่อนเปิดแผ่นแชร์", async (t) => {
  mockFetch(t);
  let release, shared = 0;
  const released = new Promise((r) => { release = r; });
  const done = savePhotos(photos(1), { ui: makeUi(), share: true, released, nav: { async share() { shared++; } } });
  await new Promise((r) => setTimeout(r, 30));
  assert.equal(shared, 0);
  release();
  assert.deepEqual(await done, { saved: 1, failed: 0 });
  assert.equal(shared, 1);
});
