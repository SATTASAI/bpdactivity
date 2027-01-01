// ถ่ายภาพหน้าจอสำหรับคู่มือ: node --no-warnings dev/manual-shots.mjs → public/manual-img/
// รันโค้ดจริงกับฐานจำลองในหน่วยความจำ ไม่ต่อ Google Drive/Facebook ภาพเป็นภาพวาดจำลอง ไม่มีบุคคล
import { DatabaseSync } from "node:sqlite";
import { openBrowser, serve, assetsFrom, memoryD1, fakePhoto, MOBILE } from "./manual-shots-lib.mjs";

globalThis.caches = { default: { match: async () => undefined, put: async () => {}, delete: async () => true } };
const { _handleForTests: handle, ensureSchema } = await import("../src/index.js");
const PUB = new URL("../public", import.meta.url).pathname, PORT = 8805, BASE = `http://localhost:${PORT}`;
const db = new DatabaseSync(":memory:");
db.exec(`CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT, password_hash TEXT, password_salt TEXT, full_name TEXT, role TEXT, status TEXT, session_version INTEGER DEFAULT 1, deleted_at TEXT);
  CREATE TABLE viewer_accounts (user_id INTEGER PRIMARY KEY);
  CREATE TABLE auth_sessions (id TEXT PRIMARY KEY, user_id INTEGER NOT NULL, revoked_at TEXT);
  CREATE TABLE sso_code_parents (code_hash TEXT PRIMARY KEY, parent_sid TEXT NOT NULL, expires_at INTEGER NOT NULL);
  INSERT INTO users VALUES (1,'t@t','x','x','ครูตัวอย่าง','teacher','active',1,NULL); INSERT INTO auth_sessions VALUES ('portal-1',1,NULL);`);
const env = { DB: memoryD1(db), JWT_SECRET: "local-manual-shots-only", GOOGLE_DRIVE_CLIENT_ID: "a", GOOGLE_DRIVE_CLIENT_SECRET: "b", GOOGLE_DRIVE_REFRESH_TOKEN: "c", ACTIVITY_DRIVE_FOLDER_ID: "root", ASSETS: assetsFrom(PUB) };
await ensureSchema(env);
["กีฬาสีภายใน", "วันไหว้ครู", "ปลูกป่าชุมชน", "ค่ายวิชาการ"].forEach((title, i) => {
  db.prepare("INSERT INTO activity_albums (id,title,event_date,folder_name,drive_folder_id,created_by,audience,synced_at) VALUES (?,?,?,?,?,1,'public',datetime('now'))").run(i + 1, title, `2026-12-0${i + 2}`, title, `f${i + 1}`);
  for (let k = 0; k < 6; k++) db.prepare("INSERT INTO activity_photos (album_id,drive_file_id,file_name,mime_type,file_size,width,height,uploaded_by) VALUES (?,?,?,'image/jpeg',200000,900,600,1)").run(i + 1, `p${i}-${k}`, `ภาพที่ ${k + 1}.jpg`);
});
const server = await serve(async (r, c) => { const u = new URL(r.url), m = u.pathname.match(/^\/img\/(\d+)/); return m ? new Response(fakePhoto(Number(m[1])), { headers: { "content-type": "image/svg+xml" } }) : handle(r, env, c); }, PORT);
// เข้าสู่ระบบแบบเดียวกับกดไอคอนใน portal
const { createHash } = await import("node:crypto");
const code = "a".repeat(64), h = createHash("sha256").update(code).digest("hex"), exp = Math.floor(Date.now() / 1000) + 600;
const login = async (p) => { db.prepare("INSERT OR REPLACE INTO activity_sso_codes VALUES (?,1,1,?)").run(h, exp); db.prepare("INSERT OR REPLACE INTO sso_code_parents VALUES (?,'portal-1',?)").run(h, exp); await p.goto(`${BASE}/sso?code=${code}`); await p.waitForTimeout(1200); };
const b = await openBrowser(`${PUB}/manual-img`);
let p = await b.page(MOBILE); await p.goto(BASE); await p.waitForTimeout(1200);
await b.shot(p, "home", [p.getByPlaceholder("ค้นหาชื่องาน"), p.locator('main a[href="#/album/4"]'), "#navAlbums"]);
await p.goto(`${BASE}/#/album/1`); await p.waitForTimeout(1000); await b.shot(p, "album", ["#dlAlbum", "#selectMode"]);
await p.click("#selectMode"); await p.waitForTimeout(300); for (const i of [0, 1]) await p.locator("main .photo, main figure, main [data-id]").nth(i).click({ position: { x: 20, y: 20 } });
await b.shot(p, "select", [p.locator("main .photo, main figure, main [data-id]").first(), "#selDownload"]);
p = await b.page({ width: 390, height: 860 }); await login(p); await p.click("#navUpload"); await p.waitForTimeout(700); await p.fill('#dialogForm [name="title"]', "กีฬาสีภายใน"); await p.evaluate(() => document.activeElement.blur());
await b.shot(p, "upload", ["#dialogForm .seg", '#dialogForm [name="title"]', '#dialogForm [name="audience"]', '#dialogForm [name="files"]', '#dialogForm button[value="ok"]']);
await b.close(); server.close();
