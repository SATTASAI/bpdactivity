// ดาวน์โหลดภาพที่เลือกลงเครื่อง
// iPhone/iPad: เปิดแผ่นแชร์ของ iOS ให้แตะ "บันทึกภาพ" ลงแอปรูปภาพ (เว็บบันทึกเองไม่ได้) · เครื่องอื่น: บันทึกทีละไฟล์อัตโนมัติ
const MAX_COUNT = 30, MAX_BYTES = 150 * 1048576; // ต่อการแชร์ 1 ครั้ง กันหน่วยความจำ iPhone เต็ม
const EXT = { "image/jpeg": ".jpg", "image/png": ".png", "image/webp": ".webp", "image/gif": ".gif", "image/heic": ".heic", "image/heif": ".heif" };

export function usesShareSheet(nav = navigator) {
  const ios = /iPhone|iPad|iPod/.test(nav.userAgent) || (/Macintosh/.test(nav.userAgent) && nav.maxTouchPoints > 1);
  if (!ios || !nav.share || !nav.canShare) return false;
  try { return nav.canShare({ files: [new File(["x"], "x.jpg", { type: "image/jpeg" })] }); } catch { return false; }
}

export function splitBatches(photos, maxCount = MAX_COUNT, maxBytes = MAX_BYTES) {
  const out = []; let bytes = 0;
  for (const p of photos) {
    const size = Number(p.file_size) || 5 * 1048576;
    if (!out.length || out.at(-1).length >= maxCount || bytes + size > maxBytes) { out.push([]); bytes = 0; }
    out.at(-1).push(p); bytes += size;
  }
  return out;
}

// ชื่อไฟล์ไม่ซ้ำกันในชุดเดียว และมีนามสกุลเสมอ
export function fileNamer() {
  const used = new Set();
  return (name, type) => {
    let full = String(name || "ภาพ").replace(/[\\/:*?"<>|]/g, "_");
    if (!/\.[a-z0-9]{2,5}$/i.test(full)) full += EXT[type] || ".jpg";
    const dot = full.lastIndexOf("."), base = full.slice(0, dot), ext = full.slice(dot);
    for (let n = 2; used.has(full.toLowerCase()); n++) full = `${base} (${n})${ext}`;
    used.add(full.toLowerCase());
    return full;
  };
}

export async function fetchPhoto(photo, namer, signal) {
  const res = await fetch(`/img/${photo.id}/full`, { credentials: "same-origin", signal });
  if (!res.ok) throw new Error(`โหลดภาพไม่สำเร็จ (${res.status})`);
  const blob = await res.blob();
  const type = blob.type.startsWith("image/") ? blob.type : "image/jpeg";
  return new File([blob], namer(photo.file_name, type), { type });
}

function saveFile(file) {
  const url = URL.createObjectURL(file), a = document.createElement("a");
  a.href = url; a.download = file.name; a.hidden = true;
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

// released: Promise ที่เสร็จเมื่อยกนิ้ว (ใช้กับการกดค้าง)
// ui: { status(text, ratio), waitTap(count) → Promise } · คืน { saved, failed }
export async function savePhotos(photos, { ui, signal, share = usesShareSheet(), nav = navigator, save = saveFile, gap = 400, released }) {
  const namer = fileNamer();
  let saved = 0, failed = 0, loaded = 0;
  const load = async (p) => {
    try { return await fetchPhoto(p, namer, signal); }
    catch (e) { if (signal?.aborted) throw e; failed++; return null; }
    finally { loaded++; ui.status(`กำลังเตรียมภาพ ${loaded}/${photos.length}`, loaded / photos.length); }
  };
  ui.status(`กำลังเตรียมภาพ 0/${photos.length}`, 0);
  if (!share) {
    for (const p of photos) {
      const file = await load(p);
      signal?.throwIfAborted();
      if (!file) continue;
      save(file); saved++;
      await new Promise((r) => setTimeout(r, gap)); // เบราว์เซอร์ทิ้งไฟล์ถ้าสั่งถี่เกินไป
    }
    return { saved, failed };
  }
  const batches = splitBatches(photos);
  for (const [i, batch] of batches.entries()) {
    const files = new Array(batch.length);
    let next = 0;
    const worker = async () => { while (next < batch.length) { const k = next++; files[k] = await load(batch[k]); } };
    await Promise.all([worker(), worker(), worker()]);
    const ready = files.filter(Boolean);
    if (!ready.length) continue;
    ui.status(batches.length > 1 ? `ชุดที่ ${i + 1}/${batches.length} พร้อมบันทึก ${ready.length} ภาพ` : `พร้อมบันทึก ${ready.length} ภาพ`, loaded / photos.length);
    // iOS ให้เปิดแผ่นแชร์ได้เฉพาะหลังแตะไม่นาน: ลองเปิดเลย ถ้าโหลดนานหรือปิดแผ่นไป ให้แตะปุ่มอีกครั้ง
    await released; // กดค้างอยู่: iOS ให้เปิดแผ่นแชร์ได้หลังยกนิ้วเท่านั้น
    for (;;) {
      signal?.throwIfAborted();
      try { await nav.share({ files: ready }); break; }
      catch (e) {
        if (!["NotAllowedError", "AbortError", "InvalidStateError"].includes(e?.name)) throw e;
        await ui.waitTap(ready.length);
      }
    }
    saved += ready.length;
  }
  return { saved, failed };
}
