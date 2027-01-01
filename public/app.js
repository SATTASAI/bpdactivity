import {mountFacebookPicker} from "/facebook-picker.js";
import {savePhotos, usesShareSheet} from "/photo-download.js";
// หน้าเว็บภาพกิจกรรม: #/ = รายการงาน, #/album/:id = ภาพในงาน
const $ = (sel, el = document) => el.querySelector(sel);
const app = $("#app");
$(".skip-link").onclick = (e) => { e.preventDefault(); app.focus(); };
const state = { selecting: false, selected: new Set(), user: null, list: { q: "", audience: "", selecting: false, selected: new Set(), page: 1, albums: [], hasMore: false }, sidebar: { albums: [], page: 1, hasMore: false, loading: false }, album: null, photos: [], viewVersion: 0, listRequest: 0 };

// Feather icons (MIT), served locally without a third-party runtime dependency.
const icon = (name) => `<svg aria-hidden="true"><use href="/icons.svg#${name}"/></svg>`;
const ICON = Object.fromEntries(Object.entries({ search: "search", image: "image", calendar: "calendar", user: "user", plus: "plus", upload: "upload", edit: "edit-2", trash: "trash-2", star: "star", back: "chevron-left", login: "log-in", logout: "log-out", arrow: "arrow-right", download: "download", select: "check-square", folder: "folder", eye: "eye", eyeOff: "eye-off" }).map(([key, name]) => [key, icon(name)]));

const MONTHS = ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."];
const thaiDate = (iso) => { const [y, m, d] = String(iso).split("-").map(Number); return `${d} ${MONTHS[m - 1]} ${y + 543}`; };
// Audience (สิทธิ์การมองเห็นอัลบั้ม)
const AUDIENCE = { public: "สาธารณะ (ทุกคน)", staff: "เฉพาะบุคลากร (ต้องล็อกอิน)", private: "ส่วนตัว (ผู้สร้างและผู้ดูแลระบบ)" };
const AUDIENCE_SHORT = { public: "สาธารณะ", staff: "เฉพาะบุคลากร", private: "ส่วนตัว" };
const audienceSelect = (value = "public") => `<label class="field">ผู้ที่มองเห็น (Audience)<select name="audience">${Object.entries(AUDIENCE)
  .map(([k, v]) => `<option value="${k}"${k === value ? " selected" : ""}>${v}</option>`).join("")}</select></label>`;
const audienceBadge = (a) => a.audience && a.audience !== "public" ? `<span class="aud-badge aud-${a.audience}">${AUDIENCE_SHORT[a.audience] || ""}</span>` : "";
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

async function api(path, options = {}) {
  const init = { credentials: "same-origin", ...options, headers: { ...(options.headers || {}) } };
  if (init.body && !(init.body instanceof FormData)) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(init.body); }
  const res = await fetch(path, init);
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && state.user && path !== "/api/login") { state.user = null; renderTop(); setTimeout(loginDialog); }
  if (!res.ok) { const e = new Error(data.error || `เกิดข้อผิดพลาด (${res.status})`); e.status = res.status; throw e; }
  return data;
}

let toastTimer;
function toast(msg, error = false) {
  const t = $("#toast");
  t.textContent = msg; t.className = "toast" + (error ? " error" : ""); t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, 3500);
}

// ---------- กล่องโต้ตอบ ----------
const dialog = $("#dialog");
function openDialog(html, onSubmit) {
  const form = $("#dialogForm");
  form.innerHTML = html;
  dialog.showModal();
  $("input", form)?.focus();
  form.onsubmit = async (e) => {
    const action = e.submitter?.value;
    if (action === "cancel") return;
    e.preventDefault();
    const btn = e.submitter; if (btn) btn.disabled = true;
    const err = $(".err", form); if (err) err.textContent = "";
    try { await onSubmit(new FormData(form)); dialog.close(); }
    catch (ex) { if (err) err.textContent = ex.message; else toast(ex.message, true); }
    finally { if (btn) btn.disabled = false; }
  };
}
const confirmBox = (title, text, okLabel = "ยืนยัน") => new Promise((resolve) => {
  openDialog(`<h2>${esc(title)}</h2><p class="hint">${esc(text)}</p><p class="err"></p>
    <div class="dlg-actions"><button class="btn ghost" value="cancel" formnovalidate>ยกเลิก</button><button class="btn danger" value="ok">${esc(okLabel)}</button></div>`,
  async () => resolve(true));
  dialog.addEventListener("close", () => resolve(false), { once: true });
});

const SYSTEM_SSO = "https://system.banpadengschool.ac.th/api/activity-sso";
const PORTAL_LOGOUT = "https://system.banpadengschool.ac.th/logout.html";
function loginDialog() {
  // ไม่มีหน้าล็อกอินของระบบนี้แล้ว: ครั้งแรกในแท็บนี้ไปขอ session จาก portal ทันที · ลองแล้วไม่สำเร็จ = ให้กดปุ่มเอง (กันวนซ้ำ)
  try { if (!sessionStorage.getItem("ssoTried")) { sessionStorage.setItem("ssoTried", "1"); location.href = SYSTEM_SSO; return; } } catch { /* */ }
  openDialog(`<h2>เข้าสู่ระบบ</h2><p class="hint">เข้าสู่ระบบที่ portal โรงเรียน (system.banpadengschool.ac.th) ครั้งเดียว ใช้ได้ทุกระบบ</p>
    <a class="btn" id="ssoLogin" href="${SYSTEM_SSO}" style="display:block;text-align:center;margin:0 0 12px">เข้าสู่ระบบผ่าน portal</a>
    <div class="dlg-actions"><button class="btn ghost" value="cancel" formnovalidate>ยกเลิก</button></div>`,
  async () => {});
  $("#ssoLogin").onclick = () => { try { sessionStorage.removeItem("ssoTried"); } catch { /* */ } };
}

function albumDialog(album) {
  const editing = !!album;
  openDialog(`<h2>${editing ? "แก้ไขอัลบั้ม" : "สร้างงานใหม่"}</h2>
    <p class="hint">${editing ? "ชื่อโฟลเดอร์ใน Drive จะเปลี่ยนตามชื่องานและวันที่" : "ระบบสร้างโฟลเดอร์ใน Drive ชื่อ “ชื่องาน (วันที่วันนี้)” ให้อัตโนมัติ"}</p>
    <label class="field">ชื่องาน<input name="title" maxlength="150" required value="${esc(album?.title || "")}" placeholder="เช่น กีฬาสีภายใน"></label>
    ${editing ? `<label class="field">วันที่จัดงาน<input name="event_date" type="date" required value="${esc(album.event_date)}"></label>
    <label class="field">คำอธิบายงาน<textarea name="description" rows="4" maxlength="2000" placeholder="รายละเอียดกิจกรรม (ไม่บังคับ)">${esc(album.description || "")}</textarea></label>` : ""}
    ${audienceSelect(album?.audience)}
    <p class="err"></p>
    <div class="dlg-actions"><button class="btn ghost" value="cancel" formnovalidate>ยกเลิก</button><button class="btn" value="ok">${editing ? "บันทึก" : "สร้างงาน"}</button></div>`,
  async (fd) => {
    const title = String(fd.get("title") || "").trim();
    if (editing) {
      await api(`/api/albums/${album.id}`, { method: "PATCH", body: { title, event_date: fd.get("event_date"), description: fd.get("description"), audience: fd.get("audience") } });
      toast("บันทึกแล้ว"); loadAlbum(album.id); loadSidebar();
    } else {
      const res = await api("/api/albums", { method: "POST", body: { title, audience: fd.get("audience") } });
      toast("สร้างงานแล้ว เลือกภาพเพื่ออัพโหลดได้เลย"); loadSidebar();
      location.hash = `#/album/${res.album.id}`;
    }
  });
}

// เลือกอัลบั้ม (ใช้ตอนอัพโหลดจากหน้ารวม และตอนย้ายภาพ)
async function albumOptionsHtml(excludeId) {
  const { albums } = await api("/api/album-options");
  return albums.filter((a) => a.id !== excludeId)
    .map((a) => `<option value="${a.id}" data-audience="${esc(a.audience||"public")}" data-can-publish="${state.user?.is_admin||Number(a.created_by)===Number(state.user?.id)?"1":"0"}">${esc(a.title)} · ${thaiDate(a.event_date)}${a.audience && a.audience !== "public" ? ` · ${AUDIENCE_SHORT[a.audience]}` : ""}</option>`).join("");
}

// อัพโหลดจากหน้ารวม: เลือกอัลบั้มเดิมหรือสร้างใหม่ + เลือกภาพ (ไม่จำกัดจำนวน)
async function quickUploadDialog() {
  if (!state.user) return loginDialog();
  let options = "";
  try { options = await albumOptionsHtml(); } catch (x) { return toast(x.message, true); }
  openDialog(`<h2>อัพโหลดภาพ</h2><p class="hint">สร้างงานใหม่หรือเลือกอัลบั้มเดิม แล้วเลือกภาพได้ไม่จำกัดจำนวน · งานใหม่จะได้โฟลเดอร์ “ชื่องาน (วันที่วันนี้)” ใน Google Drive</p>
    <div class="seg"><label><input type="radio" name="mode" value="new" checked> สร้างงานใหม่</label><label><input type="radio" name="mode" value="old"> อัลบั้มเดิม</label></div>
    <label class="field" data-mode="new">ชื่องาน<input name="title" maxlength="150" placeholder="เช่น กีฬาสีภายใน"></label>
    <div data-mode="new">${audienceSelect()}</div>
    <label class="field" data-mode="old" hidden>อัลบั้ม<select name="album">${options}</select></label>
    <label class="field">ภาพ<input name="files" type="file" accept="image/*" multiple required></label>
    <div id="quickFacebookPicker"></div>
    <p class="err"></p>
    <div class="dlg-actions"><button class="btn ghost" value="cancel" formnovalidate>ยกเลิก</button><button class="btn" value="ok">${ICON.upload} อัพโหลด</button></div>`,
  async (fd) => {
    const facebook=picker.read();
    const files = fd.getAll("files").filter((f) => f && f.size);
    if (!files.length) throw new Error("กรุณาเลือกภาพ");
    let albumId;
    if (fd.get("mode") === "old") {
      albumId = Number(fd.get("album"));
      if (!albumId) throw new Error("กรุณาเลือกอัลบั้ม");
    } else {
      const title = String(fd.get("title") || "").trim();
      if (!title) throw new Error("กรุณากรอกชื่องาน");
      albumId = (await api("/api/albums", { method: "POST", body: { title, audience: fd.get("audience") } })).album.id;
    }
    location.hash = `#/album/${albumId}`;
    uploadFiles(files, albumId, facebook);
  });
  const form = $("#dialogForm");
  const oldOption=()=>form.querySelector('[name="album"]').selectedOptions[0];
  const picker=mountFacebookPicker($("#quickFacebookPicker"),{api,
    audience:()=>form.querySelector('input[name="mode"]:checked').value==="new"?form.querySelector('[name="audience"]').value:oldOption()?.dataset.audience||"public",
    canPublish:()=>form.querySelector('input[name="mode"]:checked').value==="new"||oldOption()?.dataset.canPublish==="1"});
  form.querySelector('[name="files"]').addEventListener("change",event=>picker.setFiles([...event.target.files]));
  form.addEventListener("change",()=>picker.update());
  dialog.addEventListener("close",()=>picker.dispose(),{once:true});
  form.querySelectorAll('input[name="mode"]').forEach((r) => r.onchange = () => {
    const mode = form.querySelector('input[name="mode"]:checked').value;
    form.querySelectorAll("[data-mode]").forEach((el) => { el.hidden = el.dataset.mode !== mode; });
  });
}

// ---------- แถบบน ----------
function renderTop() {
  const el = $("#topActions");
  if (state.user) {
    el.innerHTML = `<span class="who">${ICON.user} ${esc(state.user.full_name)}</span>
      <button class="btn ghost sm" id="logoutBtn" title="ออกจากระบบ">${ICON.logout}<span class="hide-sm">ออก</span></button>`;
    // session เดียวกับ portal: ออกจากระบบที่นี่ = ออกจาก portal และทุกระบบ
    $("#logoutBtn").onclick = async () => { await api("/api/logout", { method: "POST" }).catch(() => {}); location.href = PORTAL_LOGOUT; };
  } else {
    el.innerHTML = `<button class="btn ghost sm" id="loginBtn">${ICON.login} ครูเข้าสู่ระบบ</button>`;
    $("#loginBtn").onclick = loginDialog;
  }
}

// Mobile navigation uses the same permissions and dialogs as desktop.
function accountDialog() {
  if (!state.user) return loginDialog();
  openDialog(`<h2>บัญชีของฉัน</h2><p class="hint">${esc(state.user.full_name)}</p>
    <div class="account-actions"><a class="btn ghost" href="/passkeys.html">${ICON.user} ตั้งค่า Face ID / Passkey</a>
    <a class="btn ghost" href="/manual.html">คู่มือการใช้งาน</a>
    <button type="button" class="btn ghost" id="accountLogout">${ICON.logout} ออกจากระบบ</button></div>
    <div class="dlg-actions"><button class="btn" value="cancel" formnovalidate>ปิด</button></div>`, async () => {});
  $("#accountLogout").onclick = async () => {
    await api("/api/logout", { method: "POST" }).catch(() => {});
    location.href = PORTAL_LOGOUT;
  };
}
$("#navAccount").onclick = () => { closeMobileMenu(); accountDialog(); };
$("[data-tab=home]").onclick = () => {
  closeMobileMenu();
  if (!routeAlbumId()) window.scrollTo({ top: 0, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" });
};
$("#navUpload").onclick = () => { closeMobileMenu(); quickUploadDialog(); };
$("#navAlbums").onclick = () => $("#mobileMenu").click();

// ---------- เมนูอัลบั้ม ----------
const layout = $("#layout"), sidebar = $("#albumSidebar");
const narrowScreen = window.matchMedia("(max-width: 760px)");
let collapsed = false;
try { collapsed = localStorage.getItem("activity.sidebar.collapsed") === "true"; } catch {}
let mobileOpen = false;
function updateSidebarLayout() {
  layout.classList.toggle("sidebar-collapsed", collapsed && !narrowScreen.matches);
  layout.classList.toggle("sidebar-open", mobileOpen && narrowScreen.matches);
  document.body.classList.toggle("menu-open", mobileOpen && narrowScreen.matches);
  sidebar.inert = narrowScreen.matches && !mobileOpen;
  app.inert = narrowScreen.matches && mobileOpen;
  $("#topActions").inert = narrowScreen.matches && mobileOpen;
  $("#sidebarScrim").hidden = !mobileOpen || !narrowScreen.matches;
  $("#mobileMenu").setAttribute("aria-expanded", String(mobileOpen && narrowScreen.matches));
  $("#navAlbums").setAttribute("aria-expanded", String(mobileOpen && narrowScreen.matches));
  $("#navAlbums").classList.toggle("active", mobileOpen && narrowScreen.matches);
  $("[data-tab=home]").classList.toggle("active", !mobileOpen && !routeAlbumId());
  if (!routeAlbumId()) $("[data-tab=home]").setAttribute("aria-current", "page");
  else $("[data-tab=home]").removeAttribute("aria-current");
  const expanded = narrowScreen.matches ? mobileOpen : !collapsed;
  $("#sidebarToggle").setAttribute("aria-expanded", String(expanded));
  $("#sidebarToggle").setAttribute("aria-label", expanded ? "ยุบเมนูอัลบั้ม" : "ขยายเมนูอัลบั้ม");
  $("#sidebarToggle").title = expanded ? "ยุบเมนูอัลบั้ม" : "ขยายเมนูอัลบั้ม";
  $("#sidebarCollapse").setAttribute("aria-label", expanded ? "ยุบเมนูอัลบั้ม" : "ขยายเมนูอัลบั้ม");
  $("#sidebarCollapse span").textContent = expanded ? "ยุบแถบเมนู" : "ขยายแถบเมนู";
}
function closeMobileMenu(restoreFocus = false) {
  mobileOpen = false; updateSidebarLayout();
  if (restoreFocus && narrowScreen.matches) $("#navAlbums").focus();
}
function toggleSidebar() {
  if (narrowScreen.matches) closeMobileMenu(true);
  else {
    collapsed = !collapsed;
    try { localStorage.setItem("activity.sidebar.collapsed", String(collapsed)); } catch {}
    updateSidebarLayout();
    $("#sidebarToggle").focus();
  }
}
$("#sidebarToggle").onclick = toggleSidebar;
$("#sidebarCollapse").onclick = toggleSidebar;
$("#mobileMenu").onclick = () => {
  mobileOpen = !mobileOpen; updateSidebarLayout();
  if (mobileOpen) $("#sidebarToggle").focus();
};
$("#sidebarScrim").onclick = () => closeMobileMenu(true);
narrowScreen.addEventListener("change", () => { mobileOpen = false; updateSidebarLayout(); });
sidebar.addEventListener("click", (e) => { if (e.target.closest("a")) closeMobileMenu(); });
updateSidebarLayout();

function renderSidebar() {
  const { albums, hasMore, loading } = state.sidebar;
  const selected = routeAlbumId();
  const all = $(".nav-all");
  all.classList.toggle("selected", !selected);
  if (!selected) all.setAttribute("aria-current", "page"); else all.removeAttribute("aria-current");
  $("#sidebarAlbums").innerHTML = albums.map(a => `<a class="sidebar-album${String(a.id) === selected ? " selected" : ""}" href="#/album/${a.id}" ${String(a.id) === selected ? 'aria-current="page"' : ""} title="${esc(a.title)}">
      <span class="sidebar-thumb">${a.cover_id ? `<img src="/img/${a.cover_id}/thumb?v=3" alt="" loading="lazy">` : ICON.image}</span>
      <span class="sidebar-album-info"><b>${esc(a.title)}</b><small>${thaiDate(a.event_date)}</small><small>${ICON.image}${a.photo_count} ภาพ</small></span>
    </a>`).join("") + (!albums.length ? `<p class="sidebar-message">${loading ? "กำลังโหลด…" : "ยังไม่มีอัลบั้ม"}</p>` : "") +
    (hasMore ? `<button class="sidebar-more" id="sidebarMore" ${loading ? "disabled" : ""}>${loading ? "กำลังโหลด…" : "ดูอัลบั้มเพิ่มเติม"}</button>` : "");
  if ($("#sidebarMore")) $("#sidebarMore").onclick = () => loadSidebar(true);
}
let sidebarRequest = 0;
async function loadSidebar(append = false) {
  const request = ++sidebarRequest;
  const page = append ? state.sidebar.page + 1 : 1;
  state.sidebar.loading = true; renderSidebar();
  try {
    const data = await api(`/api/albums?page=${page}`);
    if (request !== sidebarRequest) return;
    state.sidebar.albums = append ? state.sidebar.albums.concat(data.albums) : data.albums;
    state.sidebar.page = page; state.sidebar.hasMore = data.has_more;
    state.sidebar.loading = false; renderSidebar();
  } catch (x) {
    if (request !== sidebarRequest) return;
    state.sidebar.loading = false;
    renderSidebar();
    const error = document.createElement("p"); error.className = "sidebar-message"; error.textContent = x.message;
    const retry = document.createElement("button"); retry.className = "sidebar-more"; retry.textContent = "ลองอีกครั้ง";
    retry.onclick = () => loadSidebar(append);
    if (!state.sidebar.albums.length) $("#sidebarAlbums").replaceChildren();
    $("#sidebarAlbums").append(error, retry);
  }
}

// ---------- หน้ารายการงาน ----------
function albumMeta(a) {
  const open = (a.audience || "public") === "public";
  const eye = canManageListAlbum(a) && !state.list.selecting
    ? `<span class="eye-toggle${open ? "" : " off"}" role="button" tabindex="0" data-eye="${a.id}" aria-pressed="${!open}" title="${open ? "สาธารณะ: กดเพื่อให้เห็นเฉพาะบุคลากร" : `${AUDIENCE_SHORT[a.audience]}: กดเพื่อเปิดเป็นสาธารณะ`}" aria-label="${open ? "ซ่อนจากสาธารณะ" : "เปิดเป็นสาธารณะ"}">${open ? ICON.eye : ICON.eyeOff}</span>` : "";
  return `<div class="meta"><span>${ICON.calendar}${thaiDate(a.event_date)}</span><span>${ICON.image}${a.photo_count} ภาพ</span>${eye}${audienceBadge(a)}</div>`;
}
const canManageListAlbum = (a) => state.user && (state.user.is_admin || state.user.id === a.created_by);
function albumCard(a) {
  const cover = a.cover_id ? `<img src="/img/${a.cover_id}/thumb?v=3" alt="" loading="lazy">` : ICON.image;
  const sel = state.list.selecting, mine = canManageListAlbum(a), picked = state.list.selected.has(a.id);
  return `<a class="album${sel && picked ? " picked" : ""}${sel && !mine ? " locked" : ""}" href="#/album/${a.id}" data-album="${a.id}"${sel ? ` aria-pressed="${picked}"` : ""}>
    <div class="cover">${cover}${sel && mine ? `<span class="tick" aria-hidden="true">${picked ? "✓" : ""}</span>` : ""}</div>
    <div class="album-body"><h3>${esc(a.title)}</h3>${albumMeta(a)}</div></a>`;
}
function featuredAlbum(a) {
  return `<a class="featured" href="#/album/${a.id}">
    <div class="featured-cover">${a.cover_id ? `<img src="/img/${a.cover_id}/thumb?v=3" alt="" fetchpriority="high">` : ICON.image}</div>
    <div class="featured-copy"><span class="eyebrow">อัลบั้มล่าสุด</span><h2>${esc(a.title)}</h2><p>บันทึกภาพกิจกรรมและความทรงจำของโรงเรียนบ้านป่าเด็ง</p>
      <div class="featured-bottom">${albumMeta(a)}<span class="album-open" aria-label="ดูอัลบั้ม">${ICON.arrow}</span></div>
    </div></a>`;
}
async function loadList(append = false) {
  const { q, audience } = state.list;
  const page = append ? state.list.page + 1 : 1;
  const view = state.viewVersion, request = ++state.listRequest;
  const data = await api(`/api/albums?page=${page}${q ? `&q=${encodeURIComponent(q)}` : ""}${audience ? `&audience=${audience}` : ""}`);
  if (view !== state.viewVersion || request !== state.listRequest) return;
  state.list.albums = append ? state.list.albums.concat(data.albums) : data.albums;
  state.list.page = page; state.list.hasMore = data.has_more;
  renderListBody();
}
function renderList(restore = false) {
  state.album = null;
  app.innerHTML = `<section class="hero">
      <div><h1>ภาพกิจกรรมโรงเรียน</h1><p>รวมภาพกิจกรรมของโรงเรียนบ้านป่าเด็ง</p></div>
      <div class="tools"><label class="search">${ICON.search}<input id="q" type="search" aria-label="ค้นหาชื่องาน" placeholder="ค้นหาชื่องาน" value="${esc(state.list.q)}"></label>
        ${state.user ? `<select id="audFilter" class="aud-filter" aria-label="กรองตามผู้ที่มองเห็น"><option value="">ทุก Audience</option>${Object.entries(AUDIENCE_SHORT)
          .map(([k, v]) => `<option value="${k}"${k === state.list.audience ? " selected" : ""}>${v}</option>`).join("")}</select>` : ""}
        ${state.user ? `<button class="btn ghost${state.list.selecting ? " on" : ""}" id="albumSelect">${ICON.select} ${state.list.selecting ? "เลิกเลือก" : "เลือกหลายอัลบั้ม"}</button>` : ""}
        <button class="btn" id="quickUpload">${ICON.upload} อัพโหลดภาพ</button></div>
    </section>
    <div id="listBody" aria-busy="true"><div class="empty" role="status">กำลังโหลด…</div></div>
    <footer class="page-footer">ภาพกิจกรรม · โรงเรียนบ้านป่าเด็ง</footer>`;
  let t;
  const view = state.viewVersion;
  $("#q").oninput = (e) => {
    clearTimeout(t); state.list.q = e.target.value.trim(); ++state.listRequest;
    $("#listBody").setAttribute("aria-busy", "true");
    t = setTimeout(() => { if (view === state.viewVersion) loadList().catch(x => {
      if (view === state.viewVersion) { $("#listBody").setAttribute("aria-busy", "false"); toast(x.message, true); }
    }); }, 300);
  };
  $("#quickUpload").onclick = quickUploadDialog;
  if ($("#albumSelect")) $("#albumSelect").onclick = () => {
    state.list.selecting = !state.list.selecting; state.list.selected.clear();
    const b = $("#albumSelect"); b.classList.toggle("on", state.list.selecting);
    b.innerHTML = `${ICON.select} ${state.list.selecting ? "เลิกเลือก" : "เลือกหลายอัลบั้ม"}`;
    renderListBody();
  };
  const toggleEye = async (btn) => {
    const id = Number(btn.dataset.eye), a = state.list.albums.find((x) => x.id === id);
    if (!a || btn.dataset.busy) return;
    const next = (a.audience || "public") === "public" ? "staff" : "public";
    btn.dataset.busy = "1";
    try { await api(`/api/albums/${id}`, { method: "PATCH", body: { audience: next } }); a.audience = next; renderListBody(); $(`[data-eye="${id}"]`)?.focus(); toast(`ตั้งเป็น “${AUDIENCE_SHORT[next]}” แล้ว`); }
    catch (x) { delete btn.dataset.busy; toast(x.message, true); }
  };
  $("#listBody").addEventListener("keydown", (e) => {
    const btn = e.target.closest?.("[data-eye]");
    if (btn && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); e.stopPropagation(); toggleEye(btn); }
  });
  $("#listBody").addEventListener("click", async (e) => {
    const eyeBtn = e.target.closest("[data-eye]");
    if (eyeBtn) { e.preventDefault(); e.stopPropagation(); return toggleEye(eyeBtn); }
    if (!state.list.selecting) return;
    const card = e.target.closest("[data-album]");
    if (card) {
      e.preventDefault();
      const id = Number(card.dataset.album), a = state.list.albums.find((x) => x.id === id);
      if (!a || !canManageListAlbum(a)) return toast("เลือกได้เฉพาะอัลบั้มที่คุณสร้าง (หรือผู้ดูแลระบบ)", true);
      const set = state.list.selected; set.has(id) ? set.delete(id) : set.add(id);
      renderListBody(); $(`[data-album="${id}"]`)?.focus();
      return;
    }
    if (e.target.closest("#albSelAll")) {
      const mine = state.list.albums.filter(canManageListAlbum), set = state.list.selected;
      if (mine.every((a) => set.has(a.id))) set.clear(); else mine.forEach((a) => set.add(a.id));
      renderListBody();
    }
    if (e.target.closest("#albApply")) {
      const audience = $("#albAudience").value, ids = [...state.list.selected];
      try {
        const r = await api("/api/albums/audience", { method: "POST", body: { ids, audience } });
        toast(`ตั้ง ${r.updated} อัลบั้มเป็น “${AUDIENCE_SHORT[audience]}” แล้ว`);
        state.list.selected.clear(); await loadList(); loadSidebar();
      } catch (x) { toast(x.message, true); }
    }
  });
  if ($("#audFilter")) $("#audFilter").onchange = (e) => {
    state.list.audience = e.target.value; $("#listBody").setAttribute("aria-busy", "true");
    loadList().catch((x) => { if (view === state.viewVersion) { $("#listBody").setAttribute("aria-busy", "false"); toast(x.message, true); } });
  };
  if (restore && state.list.albums.length) {
    renderListBody();
    // Keep loaded pages while refreshing so Back retains its place and updated counts.
    const request = ++state.listRequest;
    const { q, audience, page: pages } = state.list;
    (async () => {
      const albums = []; let hasMore = false;
      for (let page = 1; page <= pages; page++) {
        const data = await api(`/api/albums?page=${page}${q ? `&q=${encodeURIComponent(q)}` : ""}${audience ? `&audience=${audience}` : ""}`);
        if (view !== state.viewVersion || request !== state.listRequest) return;
        albums.push(...data.albums); hasMore = data.has_more;
        if (!hasMore) { state.list.page = page; break; }
      }
      state.list.albums = albums; state.list.hasMore = hasMore;
      renderListBody();
    })().catch(x => { if (view === state.viewVersion) toast(x.message, true); });
    return;
  }
  loadList().catch((x) => {
    if (view !== state.viewVersion) return;
    $("#listBody").setAttribute("aria-busy", "false");
    $("#listBody").innerHTML = `<div class="empty" role="status">${esc(x.message)}<button class="btn ghost" id="retryList">ลองอีกครั้ง</button></div>`;
    $("#retryList").onclick = renderList;
  });
}
function renderListBody() {
  const body = $("#listBody"); if (!body) return;
  const { albums, hasMore, q } = state.list;
  body.setAttribute("aria-busy", "false");
  if (!albums.length) {
    body.innerHTML = `<div class="empty" role="status">${ICON.image}<h2>${q || state.list.audience ? "ไม่พบงานที่ค้นหา" : "ยังไม่มีภาพกิจกรรม"}</h2><p>${q || state.list.audience ? "ลองค้นหาด้วยชื่อหรือตัวกรองอื่น" : "เมื่อครูเพิ่มอัลบั้ม ภาพกิจกรรมจะแสดงที่นี่"}</p></div>`;
    return;
  }
  const filtered = q || state.list.audience || state.list.selecting;
  const sel = state.list.selected;
  const selBar = state.list.selecting ? `<div class="select-bar" role="toolbar" aria-label="จัดการอัลบั้มที่เลือก">
    <span><b>${sel.size}</b> อัลบั้มที่เลือก</span>
    <button class="btn ghost sm" id="albSelAll">เลือก/ไม่เลือกทั้งหมด</button>
    <select id="albAudience" class="aud-filter sm" aria-label="Audience ที่จะตั้ง">${Object.entries(AUDIENCE_SHORT).map(([k, v]) => `<option value="${k}">${v}</option>`).join("")}</select>
    <button class="btn sm" id="albApply" ${sel.size ? "" : "disabled"}>ตั้ง Audience</button></div>` : "";
  const otherAlbums = filtered ? albums : albums.slice(1);
  body.innerHTML = `${selBar}${!filtered ? featuredAlbum(albums[0]) : ""}${otherAlbums.length ? `<section class="album-section" aria-label="${filtered ? "ผลการค้นหา" : "อัลบั้มทั้งหมด"}">
    <h2 class="section-title">${filtered ? "ผลการค้นหา" : "อัลบั้มทั้งหมด"}</h2><div class="grid">${otherAlbums.map(albumCard).join("")}</div></section>` : ""}
    ${hasMore ? `<div class="more"><button class="btn ghost" id="moreBtn">ดูเพิ่มเติม</button></div>` : ""}`;
  if (hasMore) $("#moreBtn").onclick = async (e) => {
    e.currentTarget.disabled = true;
    try { await loadList(true); } catch (x) { if ($("#moreBtn")) $("#moreBtn").disabled = false; toast(x.message, true); }
  };
}

// ---------- หน้างาน ----------
async function loadAlbum(id) {
  const view = state.viewVersion;
  try {
    const data = await api(`/api/albums/${id}`);
    if (view !== state.viewVersion) return;
    state.album = data.album; state.photos = data.photos;
    renderAlbum(); enterPage();
  } catch (x) {
    if (view !== state.viewVersion) return;
    app.innerHTML = `<a class="back" href="#/">${ICON.back} กลับหน้ารวม</a><div class="empty">${esc(x.message)}</div>`;
  }
}

const isAdmin = () => !!state.user?.is_admin;
const canManage = () => state.user && (isAdmin() || state.user.id === state.album.created_by);
const canDelete = () => isAdmin();

function renderAlbum() {
  const a = state.album;
  const manage = canManage();
  const coverId = a.cover_id || a.cover_photo_id || state.photos[0]?.id;
  const selectable = state.photos; // ทุกคนที่ดูอัลบั้มได้เลือกภาพเพื่อดาวน์โหลดได้ · ย้าย/ลบเฉพาะผู้ดูแล
  if (!selectable.length) state.selecting = false;
  const sel = state.selected;
  app.innerHTML = `<a class="back" href="#/">${ICON.back} กลับหน้ารวม</a>
    <section class="album-head">
      <div><h1>${esc(a.title)}</h1>
        <div class="meta"><span>${ICON.calendar}${thaiDate(a.event_date)}</span><span>${ICON.image}${state.photos.length} ภาพ</span>${a.created_by_name ? `<span>${ICON.user}${esc(a.created_by_name)}</span>` : ""}${audienceBadge(a)}</div>
        ${a.description ? `<p class="album-desc">${esc(a.description)}</p>` : ""}</div>
      <div class="tools">
        ${state.photos.length ? `<button class="btn ghost sm" id="dlAlbum">${ICON.download} ดาวน์โหลดอัลบั้ม</button>` : ""}
        ${selectable.length ? `<button class="btn ghost sm${state.selecting ? " on" : ""}" id="selectMode">${ICON.select} ${state.selecting ? "เลิกเลือก" : "เลือกภาพ"}</button>` : ""}
        ${manage ? `<select id="audQuick" class="aud-filter sm" aria-label="ผู้ที่มองเห็นอัลบั้มนี้" title="ผู้ที่มองเห็น (Audience)">${Object.entries(AUDIENCE_SHORT)
          .map(([k, v]) => `<option value="${k}"${k === (a.audience || "public") ? " selected" : ""}>👁 ${v}</option>`).join("")}</select>` : ""}
        ${manage ? `<button class="btn ghost sm" id="editAlbum">${ICON.edit} แก้ไขอัลบั้ม</button>${isAdmin() ? `<button class="btn danger sm" id="delAlbum">${ICON.trash} ลบงาน</button>` : ""}` : ""}
      </div>
    </section>
    ${state.selecting ? `<div class="select-bar" role="toolbar" aria-label="จัดการภาพที่เลือก">
      <span><b id="selCount">${sel.size}</b> ภาพที่เลือก</span>
      <button class="btn ghost sm" id="selAll">${sel.size === selectable.length ? "ไม่เลือกทั้งหมด" : "เลือกทั้งหมด"}</button>
      <button class="btn sm" id="selDownload" ${sel.size ? "" : "disabled"}>${ICON.download} ดาวน์โหลดที่เลือก</button>
      ${canDelete() ? `<button class="btn ghost sm" id="selMove" ${sel.size ? "" : "disabled"}>${ICON.folder} ย้ายไปอัลบั้มอื่น</button>
      <button class="btn danger sm" id="selDelete" ${sel.size ? "" : "disabled"}>${ICON.trash} ลบที่เลือก</button>` : ""}
    </div>` : ""}
    ${state.user ? `<div class="dropzone" id="drop">${ICON.upload}<div><b>เลือกภาพ</b> หรือลากภาพมาวางที่นี่ (เลือกได้ไม่จำกัดจำนวน)</div><small>JPG, PNG, WEBP, HEIC · ไม่เกิน 25 MB ต่อภาพ</small>
      <input id="files" type="file" accept="image/*" multiple hidden></div><div id="progress"></div>` : ""}
    ${manage ? '<section id="facebookJobs" class="facebook-jobs" aria-live="polite"></section>' : ""}
    ${state.photos.length ? `<div class="photos${state.selecting ? " selecting" : ""}">${state.photos.map((p, i) => `
      <div class="photo${sel.has(p.id) ? " picked" : ""}" data-i="${i}" data-id="${p.id}" tabindex="0" role="button" aria-label="${state.selecting ? "เลือก" : "ดู"}ภาพ ${i + 1}: ${esc(p.file_name)}"${state.selecting ? ` aria-pressed="${sel.has(p.id)}"` : ""}>
        <img src="/img/${p.id}/thumb?v=3" alt="${esc(p.file_name)}" loading="lazy">
        ${state.selecting ? `<span class="tick" aria-hidden="true">${sel.has(p.id) ? "✓" : ""}</span>` : ""}
        ${p.id === coverId && !state.selecting ? `<span class="badge">ภาพปก</span>` : ""}
        ${state.user && !state.selecting ? `<div class="ph-actions">
          ${manage && p.id !== coverId ? `<button data-cover="${p.id}" title="ตั้งเป็นภาพปก">${ICON.star}</button>` : ""}
          ${canDelete(p) ? `<button class="del" data-del="${p.id}" title="ลบภาพ">${ICON.trash}</button>` : ""}
        </div>` : ""}
      </div>`).join("")}</div>` : `<div class="empty">ยังไม่มีภาพในงานนี้</div>`}`;

  if(manage)refreshFacebookJobs(a.id);
  if ($("#dlAlbum")) $("#dlAlbum").onclick = () => downloadAlbum(a);
  if ($("#selectMode")) $("#selectMode").onclick = () => { state.selecting = !state.selecting; state.selected.clear(); renderAlbum(); };
  if (state.selecting) {
    $("#selAll").onclick = () => {
      if (sel.size === selectable.length) sel.clear(); else selectable.forEach((p) => sel.add(p.id));
      renderAlbum();
    };
    $("#selDownload").onclick = () => downloadPhotos(state.photos.filter((p) => sel.has(p.id)));
    if (canDelete()) $("#selDelete").onclick = async () => {
      const ids = [...sel];
      if (!await confirmBox(`ลบ ${ids.length} ภาพ?`, "ภาพจะถูกย้ายไปถังขยะใน Drive (กู้คืนได้ภายใน 30 วัน)", "ลบภาพ")) return;
      await bulkAction("/api/photos/delete", { ids }, (r) => `ลบแล้ว ${r.deleted} ภาพ`);
    };
    if (canDelete()) $("#selMove").onclick = () => moveDialog([...sel]);
  }
  if (manage) {
    $("#audQuick").onchange = async (e) => {
      const value = e.target.value;
      try { await api(`/api/albums/${a.id}`, { method: "PATCH", body: { audience: value } }); state.album.audience = value; renderAlbum(); loadSidebar(); toast(`ตั้งเป็น “${AUDIENCE_SHORT[value]}” แล้ว`); }
      catch (x) { e.target.value = a.audience || "public"; toast(x.message, true); }
    };
    $("#editAlbum").onclick = () => albumDialog(a);
    if ($("#delAlbum")) $("#delAlbum").onclick = async () => {
      if (!await confirmBox("ลบงานนี้?", `ภาพทั้งหมด ${state.photos.length} ภาพและโฟลเดอร์ใน Drive จะถูกย้ายไปถังขยะ (กู้คืนใน Drive ได้ภายใน 30 วัน)`, "ลบงาน")) return;
      try { await api(`/api/albums/${a.id}`, { method: "DELETE" }); toast("ลบงานแล้ว"); loadSidebar(); location.hash = "#/"; }
      catch (x) { toast(x.message, true); }
    };
  }
  if (state.user) bindUpload();

  $(".photos")?.addEventListener("click", async (e) => {
    const tile = e.target.closest(".photo");
    if (state.selecting) {
      if (!tile) return;
      const id = Number(tile.dataset.id);
      sel.has(id) ? sel.delete(id) : sel.add(id);
      renderAlbum();
      $(`.photo[data-id="${id}"]`)?.focus();
      return;
    }
    const cover = e.target.closest("[data-cover]"), del = e.target.closest("[data-del]");
    if (cover) {
      e.stopPropagation();
      try { await api(`/api/albums/${a.id}`, { method: "PATCH", body: { cover_photo_id: Number(cover.dataset.cover) } }); state.album.cover_photo_id = Number(cover.dataset.cover); renderAlbum(); loadSidebar(); toast("ตั้งภาพปกแล้ว"); }
      catch (x) { toast(x.message, true); }
      return;
    }
    if (del) {
      e.stopPropagation();
      if (!await confirmBox("ลบภาพนี้?", "ภาพจะถูกย้ายไปถังขยะใน Drive (กู้คืนได้ภายใน 30 วัน)", "ลบภาพ")) return;
      try { await api(`/api/photos/${del.dataset.del}`, { method: "DELETE" }); toast("ลบภาพแล้ว"); loadAlbum(a.id); loadSidebar(); }
      catch (x) { toast(x.message, true); }
      return;
    }
    if (tile) openLightbox(Number(tile.dataset.i));
  });
}

async function bulkAction(path, body, okText) {
  try {
    const r = await api(path, { method: "POST", body });
    toast(r.failed ? `${okText(r)} · ไม่สำเร็จ ${r.failed} ภาพ${r.error ? ` (${r.error})` : ""}` : okText(r), !!r.failed);
  } catch (x) { toast(x.message, true); }
  state.selecting = false; state.selected.clear();
  loadAlbum(state.album.id); loadSidebar();
}

async function moveDialog(ids) {
  let options = "";
  try { options = await albumOptionsHtml(state.album.id); } catch (x) { return toast(x.message, true); }
  if (!options) return toast("ยังไม่มีอัลบั้มอื่นให้ย้ายไป", true);
  openDialog(`<h2>ย้าย ${ids.length} ภาพ</h2><p class="hint">ไฟล์ใน Google Drive จะย้ายไปโฟลเดอร์ของอัลบั้มปลายทางด้วย</p>
    <label class="field">ย้ายไปอัลบั้ม<select name="album" required>${options}</select></label>
    <p class="err"></p>
    <div class="dlg-actions"><button class="btn ghost" value="cancel" formnovalidate>ยกเลิก</button><button class="btn" value="ok">${ICON.folder} ย้ายภาพ</button></div>`,
  async (fd) => { await bulkAction("/api/photos/move", { ids, album_id: Number(fd.get("album")) }, (r) => `ย้ายแล้ว ${r.moved} ภาพ`); });
}

// ดาวน์โหลดเฉพาะภาพที่เลือกลงเครื่อง (ภาพต้นฉบับ)
async function downloadPhotos(photos) {
  if (!photos.length || dialog.open) return;
  const abort = new AbortController();
  openDialog(`<h2>ดาวน์โหลด ${photos.length} ภาพ</h2><p class="hint" id="dlStatus" role="status"></p>
    <div class="progress"><div class="bar"><i id="dlBar" style="width:0%"></i></div></div>
    <div class="dlg-actions"><button class="btn ghost" value="cancel" formnovalidate>ยกเลิก</button><button class="btn" type="button" id="dlSave" hidden></button></div>`, async () => {});
  dialog.addEventListener("close", () => abort.abort(), { once: true });
  const button = $("#dlSave");
  const ui = {
    status: (text, ratio) => { if (abort.signal.aborted) return; $("#dlStatus").textContent = text; $("#dlBar").style.width = `${Math.round(ratio * 100)}%`; },
    waitTap: (count) => new Promise((resolve, reject) => {
      button.innerHTML = `${ICON.download} บันทึก ${count} ภาพ`; button.hidden = false; button.focus();
      button.onclick = () => { button.hidden = true; resolve(); };
      abort.signal.addEventListener("abort", () => reject(abort.signal.reason), { once: true });
    }),
  };
  try {
    const { saved, failed } = await savePhotos(photos, { ui, signal: abort.signal });
    dialog.close();
    if (failed) return toast(saved ? `ดาวน์โหลดแล้ว ${saved} ภาพ · ไม่สำเร็จ ${failed} ภาพ` : "ดาวน์โหลดไม่สำเร็จ ลองอีกครั้ง", true);
    toast(`ดาวน์โหลดแล้ว ${saved} ภาพ`);
    if (state.selecting && state.album) { state.selecting = false; state.selected.clear(); renderAlbum(); }
  } catch (x) {
    if (abort.signal.aborted) return;
    dialog.close(); toast("ดาวน์โหลดไม่สำเร็จ ลองอีกครั้ง", true);
  }
}

// ดาวน์โหลดทั้งอัลบั้มเป็น .zip (อัลบั้มใหญ่แบ่งเป็นหลายไฟล์)
const sizeText = (b) => b >= 1073741824 ? `${(b / 1073741824).toFixed(1)} GB` : `${Math.max(1, Math.round(b / 1048576))} MB`;
async function downloadAlbum(a) {
  try {
    const { parts } = await api(`/api/albums/${a.id}/download`);
    if (!parts.length) return toast("ยังไม่มีภาพในอัลบั้มนี้", true);
    if (parts.length === 1) { location.href = parts[0].url; return toast("เริ่มดาวน์โหลดแล้ว อัลบั้มใหญ่อาจใช้เวลาสักครู่"); }
    openDialog(`<h2>ดาวน์โหลดอัลบั้ม</h2><p class="hint">อัลบั้มนี้ใหญ่ จึงแบ่งเป็น ${parts.length} ไฟล์ — กดดาวน์โหลดทีละไฟล์</p>
      <div class="dl-parts">${parts.map((p) => `<a class="btn ghost" href="${p.url}">${ICON.download} ส่วนที่ ${p.part} · ${p.count} ภาพ · ~${sizeText(p.bytes)}</a>`).join("")}</div>
      <div class="dlg-actions"><button class="btn ghost" value="cancel" formnovalidate>ปิด</button></div>`, async () => {});
  } catch (x) { toast(x.message, true); }
}


function chooseUploadDialog(files,album){
  if(uploading)return toast("กำลังอัปโหลดชุดก่อนหน้า",true);
  openDialog(`<h2>อัปโหลด ${files.length} ภาพ</h2><p class="hint">ภาพทั้งหมดเก็บในอัลบั้ม เลือกเพิ่มได้ว่าจะส่งภาพใดขึ้นเพจ</p><div id="albumFacebookPicker"></div><p class="err"></p><div class="dlg-actions"><button class="btn ghost" value="cancel" formnovalidate>ยกเลิก</button><button class="btn" value="ok">อัปโหลดและบันทึก</button></div>`,async()=>{
    const options=picker.read();uploadFiles(files,album.id,options);
  });
  const picker=mountFacebookPicker($("#albumFacebookPicker"),{api,files,audience:()=>album.audience||"public",canPublish:()=>state.user?.is_admin||Number(album.created_by)===Number(state.user?.id)});
  dialog.addEventListener("close",()=>picker.dispose(),{once:true});
}
async function refreshFacebookJobs(albumId){
  try{
    const data=await api(`/api/albums/${albumId}/facebook`);
    if(state.album?.id!==albumId||!$("#facebookJobs"))return;
    state.facebookPending=data.jobs.some(j=>["queued","uploading","publishing"].includes(j.status));
    const labels={queued:"รอส่ง",uploading:"กำลังส่งภาพ",publishing:"กำลังเผยแพร่",published:"เผยแพร่แล้ว",failed:"ส่งไม่สำเร็จ",needs_review:"ต้องตรวจสอบบนเพจ",cancelled:"ยกเลิกแล้ว"};
    $("#facebookJobs").innerHTML=data.jobs.length?`<h2>การเผยแพร่ Facebook</h2>${data.jobs.map(j=>`<article class="facebook-job"><div><strong>${esc(labels[j.status]||j.status)} · ${j.photo_count} ภาพ</strong>${j.error?`<p class="err">${esc(j.error)}</p>`:""}</div>${j.url?`<a class="btn ghost sm" href="${esc(j.url)}" target="_blank" rel="noopener">ดูโพสต์บนเพจ ↗</a>`:""}${j.status==="failed"?`<button class="btn ghost sm" type="button" data-fb-retry="${j.id}">ลองส่งใหม่</button>`:""}</article>`).join("")}`:"";
    $("#facebookJobs").querySelectorAll("[data-fb-retry]").forEach(button=>button.onclick=async()=>{
      button.disabled=true;try{await api(`/api/albums/${albumId}/facebook/retry`,{method:"POST",body:{job_id:Number(button.dataset.fbRetry)}});await refreshFacebookJobs(albumId);}catch(e){toast(e.message,true);button.disabled=false;}
    });
  }catch{/* Upload and browsing remain available when Facebook status is unavailable. */}
}
setInterval(()=>{if(!document.hidden&&state.facebookPending&&state.album)refreshFacebookJobs(state.album.id);},15000);

// ---------- อัพโหลด (ทีละไฟล์ พร้อมกัน 3 ไฟล์) ----------
function bindUpload() {
  const drop = $("#drop"), input = $("#files");
  drop.onclick = () => input.click();
  input.onchange = () => { chooseUploadDialog([...input.files], state.album); input.value = ""; };
  drop.ondragover = (e) => { e.preventDefault(); drop.classList.add("over"); };
  drop.ondragleave = () => drop.classList.remove("over");
  drop.ondrop = (e) => { e.preventDefault(); drop.classList.remove("over"); chooseUploadDialog([...e.dataTransfer.files], state.album); };
}

function uploadOne(albumId, file, onProgress, batchId, facebookSelected=false) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const fd = new FormData(); fd.append("file", file, file.name); fd.append("batch_id", batchId); if(facebookSelected)fd.append("facebook_selected","1");
    xhr.open("POST", `/api/albums/${albumId}/photos`);
    xhr.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total);
    xhr.onload = () => {
      let data = {}; try { data = JSON.parse(xhr.responseText); } catch {}
      xhr.status < 300 ? resolve(data) : reject(new Error(data.error || `อัพโหลดไม่สำเร็จ (${xhr.status})`));
    };
    xhr.onerror = () => reject(new Error("การเชื่อมต่อขัดข้อง"));
    xhr.send(fd);
  });
}

let uploading = false;
async function uploadFiles(files, albumId, facebook={enabled:false,selected:new Set()}) {
  const images = files.filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
  if (!images.length) return toast("กรุณาเลือกไฟล์ภาพ", true);
  if (uploading) return toast("กำลังอัพโหลดชุดก่อนหน้า กรุณารอสักครู่", true);
  uploading = true;
  const batchId = crypto.randomUUID();
  const progress = new Array(images.length).fill(0);
  let done = 0; const failed = [];
  const paint = () => {
    const pct = Math.round(progress.reduce((s, v) => s + v, 0) / images.length * 100);
    const box = $("#progress"); if (!box || state.album?.id !== albumId) return;
    box.innerHTML = `<div class="progress">กำลังอัพโหลด ${done}/${images.length} ภาพ${failed.length ? ` · ไม่สำเร็จ ${failed.length}` : ""}<div class="bar"><i style="width:${pct}%"></i></div></div>`;
  };
  paint();
  window.onbeforeunload = () => "กำลังอัพโหลดภาพ";
  let next = 0;
  const worker = async () => {
    while (next < images.length) {
      const i = next++;
      try { await uploadOne(albumId, images[i], (p) => { progress[i] = p; paint(); }, batchId, facebook.enabled&&facebook.selected.has(images[i])); }
      catch (x) { failed.push(`${images[i].name}: ${x.message}`); }
      progress[i] = 1; done++; paint();
    }
  };
  await Promise.all([worker(), worker(), worker()]);
  if (failed.length < images.length) {
    const complete=async()=>{
      const result=await api(`/api/albums/${albumId}/upload-complete`,{method:"POST",body:{batch_id:batchId,facebook:{enabled:facebook.enabled,caption:facebook.caption||"",expected_count:facebook.expected_count||0}}});
      if(result.facebook?.status==="blocked")throw Error(result.facebook.error);
      if(facebook.enabled)toast(`อัปโหลดแล้ว · รอส่ง Facebook ${result.facebook.photo_count} ภาพ`);
    };
    try { await complete(); }
    catch(error) {
      facebook.error=error.message;
      if(state.album?.id===albumId){
        const box=$("#progress");
        if(box){box.innerHTML='<p class="err"></p><button class="btn ghost" type="button">ลองยืนยันการเผยแพร่อีกครั้ง</button>';box.querySelector("p").textContent="ภาพยังอยู่ใน bpdactivity · "+error.message;box.querySelector("button").onclick=async()=>{try{await complete();facebook.error=null;box.replaceChildren();refreshFacebookJobs(albumId);}catch(e){box.querySelector("p").textContent=e.message;}};}
      }
    }
  }
  window.onbeforeunload = null; uploading = false;
  if (failed.length) toast(`อัพโหลดไม่สำเร็จ ${failed.length} ภาพ — ${failed[0]}`, true);
  else if(facebook.error)toast("ภาพอัปโหลดแล้ว แต่ยังไม่เผยแพร่ Facebook: "+facebook.error,true);
  else if(!facebook.enabled)toast(`อัพโหลดครบ ${images.length} ภาพแล้ว`);
  if (state.album?.id === albumId && !facebook.error) loadAlbum(albumId);
  loadSidebar();
}

// ---------- ดูภาพขนาดใหญ่ ----------
const lb = $("#lightbox"); let lbIndex = 0, lbOpener = null;
let previousOverflow = "";
function openLightbox(i) {
  if (!state.photos[i]) return;
  lbIndex = i; lbOpener = document.activeElement;
  previousOverflow = document.body.style.overflow;
  lb.hidden = false; document.body.style.overflow = "hidden";
  layout.inert = true; $(".topbar").inert = true; $("#bottomNav").inert = true;
  // รายการประวัติกันชน: ท่าปัดย้อนหน้าที่หลุดมาจะไม่พาออกจากภาพ (ดู onNavigate)
  if (!history.state?.lightbox) history.pushState({ lightbox: true }, "");
  showLb(); $(".lb-close").focus();
}
function closeLightbox() {
  lb.hidden = true;
  const img = $("#lbImg"); img.onload = img.onerror = null; img.removeAttribute("src");
  layout.inert = false; $(".topbar").inert = false; $("#bottomNav").inert = false;
  document.body.style.overflow = previousOverflow;
  if (lbOpener?.isConnected) lbOpener.focus();
  if (history.state?.lightbox) history.back();
}
function showLb() {
  const p = state.photos[lbIndex]; if (!p) return;
  const img = $("#lbImg"), status = $("#lbStatus");
  img.hidden = true; img.alt = p.file_name || `ภาพที่ ${lbIndex + 1}`;
  status.hidden = false; status.textContent = "กำลังโหลดภาพ…";
  lb.setAttribute("aria-busy", "true");
  img.onload = () => { img.hidden = false; status.hidden = true; lb.setAttribute("aria-busy", "false"); };
  img.onerror = () => { status.textContent = "โหลดภาพไม่สำเร็จ ลองเปิดภาพนี้อีกครั้ง"; lb.setAttribute("aria-busy", "false"); };
  img.src = `/img/${p.id}/full`;
  $("#lbCount").textContent = `${lbIndex + 1} / ${state.photos.length}`;
  $("#lbName").textContent = p.file_name;
  $("#lbDownload").href = `/img/${p.id}/full?download=1`;
  $(".lb-prev").hidden = $(".lb-next").hidden = state.photos.length < 2;
}
// iPhone: ปุ่มดาวน์โหลดภาพเดียวเปิดแผ่นแชร์เพื่อบันทึกลงแอปรูปภาพ ไม่เปิดหน้า Safari
$("#lbDownload").addEventListener("click", (e) => {
  if (!usesShareSheet()) return;
  e.preventDefault(); downloadPhotos([state.photos[lbIndex]]);
});
const step = (d) => {
  if (state.photos.length < 2) return;
  lbIndex = (lbIndex + d + state.photos.length) % state.photos.length; showLb();
};
lb.addEventListener("click", (e) => {
  const b = e.target.closest("[data-lb]");
  if (b) ({ close: closeLightbox, prev: () => step(-1), next: () => step(1) })[b.dataset.lb]();
  else if (e.target === lb) closeLightbox();
});
app.addEventListener("keydown", (e) => {
  const tile = e.target.closest(".photo");
  if (tile && e.target === tile && (e.key === "Enter" || e.key === " ")) {
    e.preventDefault(); state.selecting ? tile.click() : openLightbox(Number(tile.dataset.i));
  }
});
function trapTab(e, root) {
  const controls = [...root.querySelectorAll('button, a[href], input, [tabindex="0"]')].filter(el => !el.hidden && !el.disabled && el.getClientRects().length);
  const first = controls[0], last = controls.at(-1);
  if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
  else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
}
document.addEventListener("keydown", (e) => {
  if (lb.hidden) {
    if (mobileOpen && narrowScreen.matches) {
      if (e.key === "Escape") { e.preventDefault(); closeMobileMenu(true); }
      if (e.key === "Tab") trapTab(e, sidebar);
    }
    return;
  }
  if (["Escape", "ArrowLeft", "ArrowRight"].includes(e.key)) e.preventDefault();
  if (e.key === "Escape") closeLightbox();
  if (e.key === "ArrowLeft") step(-1);
  if (e.key === "ArrowRight") step(1);
  if (e.key === "Tab") trapTab(e, lb);
});
// นิ้วที่เริ่มจากขอบจอคือท่าย้อน/ไปหน้าถัดไปของ iOS → ยกเลิกท่านั้น เหลือแค่ปัดเปลี่ยนภาพ
// การยกเลิกทำให้ click ไม่เกิดเอง จึงจำปุ่มที่แตะไว้แล้วสั่งกดให้ตอนยกนิ้ว
const EDGE = 32;
let touch = null;
lb.addEventListener("touchstart", (e) => {
  if (e.touches.length !== 1) { touch = null; return; }
  const { clientX: x, clientY: y } = e.touches[0];
  touch = { x, y, tap: null };
  const zoomed = (window.visualViewport?.scale || 1) > 1.01;
  if (!zoomed && e.cancelable && (x <= EDGE || x >= window.innerWidth - EDGE)) {
    e.preventDefault(); touch.tap = e.target.closest("button, a");
  }
}, { passive: false });
lb.addEventListener("touchend", (e) => {
  if (!touch || e.touches.length) { touch = null; return; }
  const dx = e.changedTouches[0].clientX - touch.x, dy = e.changedTouches[0].clientY - touch.y;
  if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 1.3) step(dx < 0 ? 1 : -1);
  else if (touch.tap && Math.hypot(dx, dy) < 10) touch.tap.click();
  touch = null;
}, { passive: true });
lb.addEventListener("touchcancel", () => { touch = null; }, { passive: true });

// ---------- กดภาพค้างในหน้าอัลบั้ม = ขึ้นตัวเลือกดาวน์โหลด (ไม่โหลดเอง) ----------
// ใช้แทนเมนูกดค้างของเครื่องซึ่งจะได้แค่ภาพย่อ · หน้าดูภาพใหญ่ใช้เมนูของเครื่อง (Save to Photos ได้ต้นฉบับ)
function photoMenu(photo) {
  if (dialog.open) return;
  openDialog(`<h2>ดาวน์โหลดภาพ</h2>
    <div class="dl-parts"><button class="btn" type="button" data-act="one">${ICON.download} ดาวน์โหลดภาพนี้</button>
      <button class="btn ghost" type="button" data-act="many">${ICON.select} เลือกหลายภาพ</button>
      <button class="btn ghost" type="button" data-act="album">${ICON.folder} ดาวน์โหลดทั้งอัลบั้ม (ZIP)</button></div>
    <div class="dlg-actions"><button class="btn ghost" value="cancel" formnovalidate>ยกเลิก</button></div>`, async () => {});
  const actions = {
    one: () => downloadPhotos([photo]),
    many: () => {
      state.selecting = true; state.selected.clear(); state.selected.add(photo.id); renderAlbum();
    },
    album: () => downloadAlbum(state.album),
  };
  // ทำต่อหลังกล่องปิดสนิท เพราะการดาวน์โหลดใช้กล่องเดียวกัน
  $("#dialogForm").querySelectorAll("[data-act]").forEach((b) => { b.onclick = () => {
    dialog.addEventListener("close", actions[b.dataset.act], { once: true }); dialog.close();
  }; });
}
const HOLD_MS = 500;
let hold = null, holdEndedAt = 0;
const endHold = () => { if (!hold) return; clearTimeout(hold.timer); if (hold.fired) holdEndedAt = Date.now(); hold = null; };
document.addEventListener("touchstart", (e) => {
  endHold();
  if (e.touches.length !== 1 || dialog.open) return;
  const tile = e.target.closest(".photo");
  if (!tile || state.selecting || e.target.closest(".ph-actions")) return;
  const photo = state.photos[Number(tile.dataset.i)];
  if (!photo) return;
  const { clientX: x, clientY: y } = e.touches[0];
  const current = hold = { x, y, fired: false };
  current.timer = setTimeout(() => { current.fired = true; photoMenu(photo); }, HOLD_MS);
}, { passive: true });
document.addEventListener("touchmove", (e) => {
  if (hold && !hold.fired && Math.hypot(e.touches[0].clientX - hold.x, e.touches[0].clientY - hold.y) > 10) endHold();
}, { passive: true });
document.addEventListener("touchend", endHold, { passive: true });
document.addEventListener("touchcancel", endHold, { passive: true });
document.addEventListener("contextmenu", (e) => { if (hold) e.preventDefault(); });
// ยกนิ้วหลังกดค้างต้องไม่นับเป็นการแตะเปิดภาพ
document.addEventListener("click", (e) => { if (e.isTrusted && Date.now() - holdEndedAt < 400) { e.preventDefault(); e.stopPropagation(); } }, true);

// Restore the loaded list and its scroll position when returning from an album.
let listScroll = 0;
let currentRoute = "";
function enterPage() {
  if (narrowScreen.matches && !matchMedia("(prefers-reduced-motion: reduce)").matches)
    app.animate([{ opacity: .5, transform: "translateY(8px)" }, { opacity: 1, transform: "translateY(0)" }], { duration: 180, easing: "ease-out" });
}
// ---------- เส้นทาง ----------
// ลิงก์ที่คัดลอกจากแถบที่อยู่เป็น /album/:id (แชร์ลง Facebook แล้วมีภาพตัวอย่าง) — ลิงก์ภายในยังใช้ #/album/:id
function routeAlbumId() {
  if (location.hash && location.hash !== "#") return location.hash.match(/^#\/album\/(\d+)/)?.[1] || null;
  return location.pathname.match(/^\/album\/(\d+)\/?$/)?.[1] || null;
}
function normalizeUrl() {
  const id = routeAlbumId();
  const clean = id ? `/album/${id}` : "/";
  if (location.pathname + location.search + location.hash !== clean) history.replaceState(history.state, "", clean);
  return clean;
}
let lastRouteKey = null;
function onNavigate() {
  if (normalizeUrl() !== lastRouteKey) return route();
  // ย้อนหน้าระหว่างดูภาพ → อยู่ที่ภาพเดิม ออกด้วยปุ่มกากบาท (คำสั่งผู้ใช้ 23 ธ.ค. 2569)
  if (!lb.hidden && !history.state?.lightbox) history.pushState({ lightbox: true }, "");
}
function route() {
  lastRouteKey = normalizeUrl();
  const albumId = routeAlbumId();
  if (currentRoute === "list") listScroll = window.scrollY;
  ++state.viewVersion;
  state.selecting = false; state.selected.clear();
  if (!lb.hidden) closeLightbox();
  const m = albumId ? [null, albumId] : null;
  const returning = !m && currentRoute === "album";
  currentRoute = m ? "album" : "list";
  if (m) { state.album = null; app.innerHTML = `<div class="empty">กำลังโหลด…</div>`; loadAlbum(Number(m[1])); }
  else {
    renderList(returning);
  }
  closeMobileMenu(); renderSidebar(); enterPage();
  window.scrollTo({ top: returning ? listScroll : 0, behavior: "instant" });
}
window.addEventListener("hashchange", onNavigate);
window.addEventListener("popstate", onNavigate);

(async () => {
  try { state.user = (await api("/api/me")).user; } catch {}
  if (state.user) { try { sessionStorage.removeItem("ssoTried"); } catch { /* */ } }
  // กลับมาที่แท็บ → ตรวจ/ต่ออายุ session
  document.addEventListener("visibilitychange", async () => {
    if (document.hidden) return;
    try { const u = (await api("/api/me")).user; if (!!u !== !!state.user) { state.user = u; renderTop(); route(); } } catch {}
  });
  renderTop(); route(); loadSidebar();
})();
