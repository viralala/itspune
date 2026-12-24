/* I T Solutions — Service Inward Entry (staff app).
   Data lives in Supabase (tables entries, contacts). Row Level Security allows only the shop login. */
(() => {
  "use strict";
  const ACCESSORIES = ["Power cable", "Adapter/Charger", "USB/HDMI cable", "Toner/Cartridge", "Drum unit", "Ink bottles", "Paper tray", "Battery", "Mouse", "Keyboard", "Bag/Cover"];
  const TYPES = ["Printer", "Plotter", "Scanner", "Laptop", "Desktop", "Other"];
  const STATUSES = ["Received", "In Progress", "Ready", "Delivered"];
  const statusClass = s => "s-" + String(s).toLowerCase().replace(/\W/g, "");
  const NEW_TITLE = "New Entry";

  const cfg = window.ITS_CONFIG;
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);

  let editingId = null;
  let editingVersion = null;
  let newId = crypto.randomUUID();
  let saving = false;
  let filterStatus = "All";
  let logStatus = "All";
  let hits = [];

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const makeModel = m => [m.make, m.model].filter(Boolean).join(" ");
  const machineName = m => [m.type, makeModel(m)].filter(Boolean).join(" — ");
  const statusTag = s => `<span class="status ${statusClass(s)}">${esc(s)}</span>`;

  /* ---------- Storage ----------
     The lists are kept in memory for search and rendering; every change is written to Supabase first. */
  let entryList = [], contactList = [];
  const entries = () => entryList;
  const contacts = () => contactList;
  const findEntry = id => entryList.find(e => e.id === id);
  const jobNo = n => "ITS-" + String(n).padStart(4, "0");
  const fromRow = r => ({ ...r, jobNo: jobNo(r.job_no), date: new Date(r.entry_date + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) });
  function check({ data, error }) {
    if (!error) return data;
    throw new Error(/fetch|network/i.test(error.message) ? "No connection. Check the internet and try again." : error.message);
  }
  async function fetchAll(table, order) { // the API returns at most 1000 rows per request
    const rows = [];
    for (;;) {
      let q = sb.from(table).select("*");
      order.forEach(([col, ascending]) => { q = q.order(col, { ascending }); });
      const page = check(await q.range(rows.length, rows.length + 999));
      rows.push(...page);
      if (page.length < 1000) return rows;
    }
  }
  async function refresh() {
    const [e, c] = await Promise.all([fetchAll("entries", [["job_no", false]]), fetchAll("contacts", [["mobile10", true]])]);
    entryList = e.map(fromRow); contactList = c;
    renderLists(); updateContactCount();
  }
  async function saveContacts(list) {
    const rows = list.map(c => ({ mobile10: last10(c.mobile), name: c.name, mobile: c.mobile, email: c.email || "", address: c.address || "" }));
    for (let i = 0; i < rows.length; i += 500) check(await sb.from("contacts").upsert(rows.slice(i, i + 500)));
  }
  // An earlier version kept everything in this browser. Move that online once, then clear it.
  async function moveLocalData() {
    const read = key => JSON.parse(localStorage.getItem(key) || "[]");
    const oldEntries = read("its_entries"), oldContacts = read("its_contacts");
    if (oldEntries.length) {
      oldEntries.forEach(e => { e.uid = e.uid || crypto.randomUUID(); });
      localStorage.setItem("its_entries", JSON.stringify(oldEntries)); // same ids if this has to be retried
      const rows = oldEntries.map(e => ({
        id: e.uid, job_no: Number(String(e.jobNo).replace(/\D/g, "")), created_at: new Date(e.id).toISOString(),
        entry_date: new Date(e.id).toLocaleDateString("en-CA"), name: e.name, mobile: e.mobile, address: e.address || "", email: e.email || "", machines: e.machines
      })).reverse();
      check(await sb.from("entries").upsert(rows, { onConflict: "id", ignoreDuplicates: true }));
      localStorage.removeItem("its_entries"); localStorage.removeItem("its_counter");
    }
    if (oldContacts.length) {
      const known = new Set((await fetchAll("contacts", [["mobile10", true]])).map(c => c.mobile10));
      await saveContacts(oldContacts.filter(c => !known.has(last10(c.mobile))));
      localStorage.removeItem("its_contacts");
    }
    return oldEntries.length + oldContacts.length;
  }

  /* ---------- Status history ----------
     Each machine keeps log: [{ status, at }], oldest first. Entries saved before this existed have none, so
     their history starts at the entry date; a later status is listed without a date (at: null). */
  function history(e, m) {
    if (m.log && m.log.length) return m.log;
    const log = [{ status: "Received", at: e.created_at }];
    return m.status === "Received" ? log : [...log, { status: m.status, at: null }];
  }
  const withStatus = (m, log, status) => ({ ...m, status, log: log.length && log[log.length - 1].status === status ? log : [...log, { status, at: new Date().toISOString() }] });

  /* ---------- UI helpers ---------- */
  function showTab(name) {
    if (name === "new" && $("entryForm").hidden) resetForm(); // the last receipt was showing
    document.querySelectorAll("[data-tab]").forEach(t => {
      t.classList.toggle("on", t.dataset.tab === name);
      if (t.dataset.tab === name) t.setAttribute("aria-current", "page"); else t.removeAttribute("aria-current");
    });
    document.querySelectorAll(".panel").forEach(p => { p.hidden = p.id !== "tab-" + name; });
    window.scrollTo({ top: 0 });
  }
  function showMsg(id, text, ok) { const el = $(id); el.textContent = text; el.className = "msg " + (ok ? "ok" : "err"); }
  function clearMsg(id) { $(id).className = "msg"; $(id).textContent = ""; }
  let toastTimer;
  function toast(text) {
    const t = $("toast"); t.textContent = text; t.classList.add("on");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), 6000);
  }

  /* ---------- Receipt ---------- */
  function normalizeNumber(raw) {
    let d = String(raw || "").replace(/\D/g, "");
    if (d.length === 11 && d[0] === "0") d = d.slice(1);
    if (d.length === 10) d = "91" + d;
    if (d.length === 12 && d.startsWith("91") && /^[6-9]/.test(d.slice(2))) return d;
    if (d.length >= 11 && d.length <= 15 && String(raw || "").trim()[0] === "+") return d;
    return null;
  }
  const last10 = m => String(m || "").replace(/\D/g, "").slice(-10);

  function receiptText(e) {
    const lines = ["*I T Solutions — Inward Receipt*", "Job No: " + e.jobNo, "Date: " + e.date, "Customer: " + e.name, "Mobile: " + e.mobile, "", "Machines received: " + e.machines.length];
    e.machines.forEach((m, i) => {
      lines.push("", "Machine " + (i + 1) + ": " + machineName(m));
      if (m.serial) lines.push("Serial No: " + m.serial);
      lines.push("Problem: " + m.problem);
      if (m.accessories && m.accessories.length) lines.push("Accessories given: " + m.accessories.join(", "));
      lines.push("Status: " + m.status);
    });
    lines.push("", "Checking Charges: Rs. 200", "I T Solutions, 6 Shivam Housing Society, 355 Narpathgiri Chowk, Somwar Peth, Pune 411011", "Phone: 9822331168 | Mon-Sat 10 AM-7 PM", "Thank you!");
    return lines.join("\n");
  }
  function smsText(e) {
    const ms = e.machines.map(m => [m.type, makeModel(m)].filter(Boolean).join(" ")).join(", ");
    return "I T Solutions: Machine received. Job " + e.jobNo + " (" + ms + "). Checking charges Rs.200. Somwar Peth, Pune. Ph 9822331168, Mon-Sat 10-7.";
  }

  /* ---------- WhatsApp ----------
     wa.me shows a "Continue to chat" page first, and that page often loses the typed message.
     So go straight to the chat: the WhatsApp app on phones, WhatsApp Web on computers.
     Browsers only allow this around a click: see holdTab(). */
  const isPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const waQuery = e => "send?phone=" + normalizeNumber(e.mobile) + "&text=" + encodeURIComponent(receiptText(e));
  const waFallbackUrl = e => "https://api.whatsapp.com/" + waQuery(e);
  function openWhatsApp(e, tab) {
    if (!normalizeNumber(e.mobile)) { toast("Invalid mobile number."); return; }
    if (isPhone) { window.location.href = "whatsapp://" + waQuery(e); return; }
    const url = "https://web.whatsapp.com/" + waQuery(e);
    if (tab && !tab.closed) { tab.location.href = url; return; }
    if (!window.open(url, "_blank")) window.location.href = url; // pop-up blocked
  }
  // Saving takes a moment, so on computers the tab is opened during the click and filled in afterwards.
  function holdTab() {
    if (isPhone) return null;
    const tab = window.open("", "_blank");
    if (tab) { tab.opener = null; tab.document.title = "WhatsApp"; tab.document.body.textContent = "Saving… WhatsApp will open in a moment."; }
    return tab;
  }

  function sendButtons(e, label) {
    const n = normalizeNumber(e.mobile);
    let html = "";
    if (n) html += `<button type="button" class="wa" data-act="wa" data-id="${e.id}">${label}</button>`;
    html += `<details><summary>More ways to send</summary><a class="btn ghost" href="sms:${n ? "+" + n : ""}?&body=${encodeURIComponent(smsText(e))}">Send SMS</a>`;
    if (e.email) html += `<a class="btn ghost" href="mailto:${encodeURIComponent(e.email)}?subject=${encodeURIComponent("Inward Receipt - Job " + e.jobNo + " - I T Solutions")}&body=${encodeURIComponent(receiptText(e))}">Send Email</a>`;
    html += `<button type="button" class="ghost" data-act="copy" data-id="${e.id}">Copy Receipt</button></details>`;
    return html;
  }
  function copyReceipt(id) {
    const e = findEntry(id); if (!e) return;
    const text = receiptText(e);
    const done = () => toast("✓ Receipt copied. Paste in WhatsApp and tap Send.");
    const fallback = () => {
      const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
      const ok = document.execCommand("copy"); ta.remove();
      if (ok) done(); else prompt("Copy this receipt:", text);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  }

  /* ---------- Machines form ---------- */
  const options = (list, selected) => list.map(v => `<option${v === selected ? " selected" : ""}>${esc(v)}</option>`).join("");
  function machineHTML(m) {
    return `
      <h3 class="mTitle"></h3>
      <div class="legend">Fill from a photo of the machine's label</div>
      <div class="row pair"><button type="button" class="outline" data-m="camera">Take Photo</button><button type="button" class="outline" data-m="gallery">Choose Photo</button></div>
      <input type="file" class="mCamera" accept="image/*" capture="environment" hidden><input type="file" class="mGallery" accept="image/*" hidden>
      <div class="mPhoto" role="status"></div>
      <label>Machine type<select class="mType">${options(TYPES, m.type)}</select></label>
      <label>Make<input class="mMake" value="${esc(m.make)}" placeholder="HP / Canon / Epson / Dell..."></label>
      <label>Model no.<input class="mModel" value="${esc(m.model)}"></label>
      <label>Serial no.<input class="mSerial" value="${esc(m.serial)}"></label>
      <label>Problem in machine *<textarea class="mProblem" rows="2">${esc(m.problem)}</textarea></label>
      <label>Other details on the sticker<textarea class="mDetails" rows="3" placeholder="Filled from the photo">${esc(m.details)}</textarea></label>
      <div class="legend">Accessories given <span class="small">(tap to select)</span></div>
      <div class="accChips"></div>
      <div class="row"><input class="mAccOther" aria-label="Other accessory" placeholder="Other item"><button type="button" class="ghost smallbtn" data-m="addAcc">Add</button></div>
      <label>Status<select class="mStatus">${options(STATUSES, m.status)}</select></label>
      <button type="button" class="ghost smallbtn" data-m="copy">Copy Machine</button><button type="button" class="danger smallbtn" data-m="remove">Remove</button>`;
  }
  const getAcc = box => JSON.parse(box.dataset.acc || "[]");
  function setAcc(box, acc) {
    box.dataset.acc = JSON.stringify(acc);
    box.querySelector(".accChips").innerHTML = [...new Set([...ACCESSORIES, ...acc])].map(a => `<button type="button" class="chip" data-m="acc" data-v="${esc(a)}" aria-pressed="${acc.includes(a)}">${esc(a)}</button>`).join("");
  }
  function addAcc(box, value) { const acc = getAcc(box); if (value && !acc.includes(value)) acc.push(value); setAcc(box, acc); }
  const machineBoxes = () => [...document.querySelectorAll(".machine")];
  function renumber() { machineBoxes().forEach((b, i) => { b.querySelector(".mTitle").textContent = `Machine ${i + 1}`; }); }
  function addMachine(data) {
    const m = { type: "Printer", make: "", model: "", serial: "", problem: "", accessories: [], status: "Received", details: "", ...data };
    const box = document.createElement("div");
    box.className = "machine";
    box.innerHTML = machineHTML(m);
    box.dataset.log = JSON.stringify(m.log || []);
    $("machines").appendChild(box);
    setAcc(box, m.accessories || []);
    renumber();
    return box;
  }
  function readMachine(box) {
    const val = c => box.querySelector(c).value.trim();
    return { type: val(".mType"), make: val(".mMake"), model: val(".mModel"), serial: val(".mSerial"), problem: val(".mProblem"), details: val(".mDetails"), accessories: getAcc(box), status: val(".mStatus"), log: JSON.parse(box.dataset.log) };
  }

  $("machines").addEventListener("click", ev => {
    const btn = ev.target.closest("[data-m]"); if (!btn) return;
    const box = btn.closest(".machine");
    if (btn.dataset.m === "copy") {
      addMachine({ ...readMachine(box), serial: "", details: "", log: [] }).scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (btn.dataset.m === "remove") {
      if (machineBoxes().length <= 1) { toast("At least one machine is needed."); return; }
      box.remove(); renumber();
    } else if (btn.dataset.m === "camera" || btn.dataset.m === "gallery") {
      box.querySelector(btn.dataset.m === "camera" ? ".mCamera" : ".mGallery").click();
    } else if (btn.dataset.m === "addAcc") {
      const inp = box.querySelector(".mAccOther"); addAcc(box, inp.value.trim()); inp.value = "";
    } else if (btn.dataset.m === "useCode") {
      box.querySelector(".mSerial").value = btn.dataset.code; toast("Serial no. set to " + btn.dataset.code);
    } else if (btn.dataset.m === "acc") {
      const v = btn.dataset.v, acc = getAcc(box);
      setAcc(box, acc.includes(v) ? acc.filter(a => a !== v) : [...acc, v]);
      [...box.querySelectorAll("[data-v]")].find(b => b.dataset.v === v)?.focus({ preventScroll: true });
    }
  });
  $("machines").addEventListener("change", ev => {
    if (!ev.target.matches(".mCamera, .mGallery") || !ev.target.files[0]) return;
    const file = ev.target.files[0]; ev.target.value = ""; // lets the same photo be picked again
    readPhoto(ev.target.closest(".machine"), file);
  });
  let readingPhoto = false;
  async function readPhoto(box, file) {
    if (readingPhoto) { toast("Please wait, another photo is being read."); return; }
    readingPhoto = true;
    const out = box.querySelector(".mPhoto"), url = URL.createObjectURL(file);
    // The photo stays on screen so the serial number can be compared with it. It is not uploaded or saved.
    out.innerHTML = `<img src="${url}" alt="Photo of the machine label"><div class="msg info">Getting the photo reader ready…</div>`;
    const img = out.querySelector("img"), msg = out.querySelector(".msg");
    img.onload = img.onerror = () => URL.revokeObjectURL(url);
    try {
      const found = await window.ITSNameplate.read(file, text => { msg.textContent = text; });
      const filled = [["type", ".mType", "Type"], ["make", ".mMake", "Make"], ["model", ".mModel", "Model"], ["serial", ".mSerial", "Serial no."]].filter(([key, sel]) => {
        if (found[key]) box.querySelector(sel).value = found[key];
        return found[key];
      }).map(([key, , label]) => label + ": " + found[key]);
      if (found.details) box.querySelector(".mDetails").value = found.details;
      msg.className = "msg " + (filled.length ? "ok" : "err");
      msg.textContent = filled.length ? "Filled from photo — " + filled.join(", ") + (found.serial ? "" : ". Serial no. not found") + ". Please check every letter and number with the photo."
        : "Could not find the details. Take the photo closer, straight and in good light, or type them below.";
      if (found.codes.length) out.insertAdjacentHTML("beforeend", `<div class="legend">${found.serial ? "Serial no. wrong?" : "Serial no."} Tap the correct one:</div><div class="accChips">${found.codes.map(c => `<button type="button" class="chip" data-m="useCode" data-code="${esc(c)}">${esc(c)}</button>`).join("")}</div>`);
    } catch (err) { msg.className = "msg err"; msg.textContent = err.message || "The photo could not be read. Please try again."; }
    finally { readingPhoto = false; }
  }
  $("machines").addEventListener("keydown", ev => {
    if (ev.key !== "Enter" || !ev.target.matches(".mAccOther")) return;
    ev.preventDefault(); addAcc(ev.target.closest(".machine"), ev.target.value.trim()); ev.target.value = "";
  });

  /* ---------- Save / edit ---------- */
  // The message sits by the Save button; the toast is seen even after the page jumps up to the field.
  function formError(text) { showMsg("formMsg", text, false); toast(text); }
  async function saveEntry(sendWhatsApp) {
    if (saving) return;
    const name = $("custName").value.trim(), mobile = $("custMobile").value.trim();
    if (!name) { formError("Please enter customer name."); $("custName").focus(); return; }
    if (!normalizeNumber(mobile)) { formError("Invalid mobile number. Please enter a 10-digit number."); $("custMobile").focus(); return; }
    const machines = machineBoxes().map(readMachine).map(m => withStatus(m, m.log, m.status));
    const missing = machines.findIndex(m => !m.problem);
    if (missing >= 0) { formError(`Please enter problem for Machine ${missing + 1}.`); machineBoxes()[missing].querySelector(".mProblem").focus(); return; }

    const details = { name, mobile, address: $("custAddress").value.trim(), email: $("custEmail").value.trim(), machines };
    const tab = sendWhatsApp ? holdTab() : null;
    setSaving(true); clearMsg("formMsg");
    let entry;
    try {
      let rows;
      if (editingId) {
        // Only update the version that was opened, so two devices can't silently overwrite each other.
        rows = check(await sb.from("entries").update(details).eq("id", editingId).eq("updated_at", editingVersion).select());
        if (!rows.length) { await refresh(); throw new Error("This entry was changed or deleted on another device. Open it again from Entries."); }
      } else {
        // newId stays the same until the save succeeds, so retrying after a lost connection can't create two jobs.
        check(await sb.from("entries").upsert({ id: newId, ...details }, { onConflict: "id", ignoreDuplicates: true }));
        rows = check(await sb.from("entries").update(details).eq("id", newId).select());
        if (!rows.length) throw new Error("Please try again.");
      }
      entry = fromRow(rows[0]);
    } catch (err) {
      if (tab) tab.close();
      showMsg("formMsg", "Saving failed: " + err.message, false);
      return;
    } finally { setSaving(false); }

    entryList = [entry, ...entryList.filter(e => e.id !== entry.id)].sort((a, b) => b.job_no - a.job_no);
    resetForm(); // clear the form so a second tap can't save the same job twice
    renderLists();
    showAfterSave(entry);
    if (sendWhatsApp) openWhatsApp(entry, tab);
  }
  function setSaving(on) {
    saving = on;
    ["saveSend", "saveOnly", "cancelEdit"].forEach(id => { $(id).disabled = on; });
    $("entryForm").classList.toggle("is-saving", on);
  }
  function showAfterSave(e) {
    $("afterSave").innerHTML = `<div class="card saved" data-entry="${e.id}">
      <h2>✓ Saved: ${esc(e.jobNo)}</h2>
      <pre>${esc(receiptText(e))}</pre>
      ${sendButtons(e, "Send Receipt on WhatsApp")}
      <button type="button" class="primary" data-act="new">+ New Entry</button>
      <p class="small">WhatsApp did not open? <a href="${esc(waFallbackUrl(e))}" target="_blank" rel="noopener">Try this link</a></p>
    </div>`;
    $("entryForm").hidden = true;
    window.scrollTo({ top: 0 });
  }
  function resetForm() {
    editingId = null; editingVersion = null; newId = crypto.randomUUID();
    ["custName", "custMobile", "custAddress", "custEmail", "contactSearch"].forEach(id => { $(id).value = ""; });
    browsing = false; $("searchResults").innerHTML = ""; $("searchResults").classList.remove("browse"); $("machines").innerHTML = ""; $("afterSave").innerHTML = "";
    $("entryForm").hidden = false;
    addMachine();
    clearMsg("formMsg");
    $("cancelEdit").hidden = true;
    $("formTitle").textContent = NEW_TITLE;
  }
  function editEntry(id) {
    const e = findEntry(id); if (!e || saving) return;
    resetForm();
    editingId = id; editingVersion = e.updated_at;
    $("custName").value = e.name; $("custMobile").value = e.mobile; $("custAddress").value = e.address || ""; $("custEmail").value = e.email || "";
    $("machines").innerHTML = ""; e.machines.forEach(m => addMachine({ ...m, log: history(e, m) }));
    $("formTitle").textContent = "Edit " + e.jobNo;
    $("cancelEdit").hidden = false;
    showTab("new");
  }
  async function deleteEntry(id) {
    if (saving || !confirm("Delete this entry permanently?")) return;
    try { check(await sb.from("entries").delete().eq("id", id)); }
    catch (err) { toast("Not deleted: " + err.message); return; }
    entryList = entryList.filter(e => e.id !== id);
    // The form or the saved receipt may still show the deleted entry. Leave any other entry being typed alone.
    if (editingId === id || $("afterSave").querySelector(`[data-entry="${id}"]`)) resetForm();
    renderLists();
  }

  /* ---------- Status log: one card per machine ---------- */
  const shortDate = at => at ? new Date(at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "no date";
  function renderLog() {
    const all = entryList.flatMap(e => e.machines.map((m, i) => ({ e, m, i })));
    const count = s => s === "All" ? all.length : all.filter(x => x.m.status === s).length;
    $("logTiles").innerHTML = ["All", ...STATUSES].map(s => `<button type="button" class="tile ${statusClass(s)}" data-status="${s}" aria-pressed="${logStatus === s}"><strong>${count(s)}</strong>${s}</button>`).join("");
    const q = $("logSearch").value.trim().toLowerCase();
    const shown = all.filter(({ e, m }) => (logStatus === "All" || m.status === logStatus)
      && (!q || [e.jobNo, e.name, e.mobile, m.type, m.make, m.model, m.serial].join(" ").toLowerCase().includes(q)));
    shown.sort((a, b) => (a.m.status === "Delivered") - (b.m.status === "Delivered")); // machines still in the shop first
    $("logList").innerHTML = shown.map(({ e, m, i }) => `
      <article class="card">
        ${statusTag(m.status)}
        <h2>${esc(machineName(m))}</h2>
        <p><b>${esc(e.name)}</b> · ${esc(e.jobNo)}<br>${esc(e.mobile)}</p>
        <p>Problem: ${esc(m.problem)}</p>
        <ol class="history">${history(e, m).map(h => `<li class="${statusClass(h.status)}"><b>${esc(h.status)}</b><span>${shortDate(h.at)}</span></li>`).join("")}</ol>
        <div class="legend">Change status</div>
        <div class="set-status">${STATUSES.map(s => `<button type="button" data-act="status" data-id="${e.id}" data-i="${i}" data-s="${s}" aria-pressed="${s === m.status}">${s}</button>`).join("")}</div>
      </article>`).join("") || '<p class="small">No machines found.</p>';
  }
  async function setStatus(id, i, status) {
    const e = findEntry(id), m = e && e.machines[i];
    if (!m || saving || m.status === status) return;
    if (editingId === id) { toast("You are editing " + e.jobNo + ". Save or cancel that first."); return; }
    if (!confirm(`${e.jobNo} · ${machineName(m)}\n${e.name}\n\nChange status to "${status}"?`)) return;
    saving = true;
    try {
      const machines = e.machines.map((x, n) => n === i ? withStatus(x, history(e, x), status) : x);
      const rows = check(await sb.from("entries").update({ machines }).eq("id", id).eq("updated_at", e.updated_at).select());
      if (!rows.length) { await refresh(); throw new Error("This entry was changed on another device. Please check it and try again."); }
      entryList = entryList.map(x => x.id === id ? fromRow(rows[0]) : x);
      if ($("afterSave").querySelector(`[data-entry="${id}"]`)) resetForm(); // that receipt shows the old status
      renderLists();
      toast(`✓ ${e.jobNo}: ${status}`);
    } catch (err) { toast("Status not changed: " + err.message); }
    finally { saving = false; }
  }
  const renderLists = () => { renderEntries(); renderLog(); };

  /* ---------- Entry list ---------- */
  function entryStatus(e) {
    const all = (...s) => e.machines.every(m => s.includes(m.status));
    if (all("Delivered")) return "Delivered";
    if (all("Ready", "Delivered")) return "Ready";
    if (e.machines.some(m => m.status === "In Progress" || m.status === "Ready")) return "In Progress";
    return "Received";
  }
  function renderEntries() {
    $("filters").innerHTML = ["All", ...STATUSES].map(s => `<button type="button" data-status="${s}" aria-pressed="${filterStatus === s}">${s}</button>`).join("");
    const q = $("entrySearch").value.trim().toLowerCase(), list = entries();
    $("entryCount").textContent = list.length;
    const shown = list.filter(e => {
      if (filterStatus !== "All" && entryStatus(e) !== filterStatus) return false;
      return !q || [e.jobNo, e.name, e.mobile, ...e.machines.flatMap(m => [m.type, m.make, m.model, m.serial])].join(" ").toLowerCase().includes(q);
    });
    $("entryList").innerHTML = shown.length ? shown.map(e => `
      <article class="card">
        ${statusTag(entryStatus(e))}
        <h2>${esc(e.name)}</h2>
        <p>${esc(e.jobNo)} · ${esc(e.date)}<br>${esc(e.mobile)}</p>
        ${e.machines.map((m, i) => `<div class="entry-machine">
          <b>${i + 1}. ${esc(machineName(m))}</b>${e.machines.length > 1 ? "<br>" + statusTag(m.status) : ""}
          ${m.serial ? `<div>Serial: ${esc(m.serial)}</div>` : ""}
          <div>${esc(m.problem)}</div>
          ${m.details ? `<details><summary>Sticker details</summary><pre>${esc(m.details)}</pre></details>` : ""}
          ${m.accessories && m.accessories.length ? `<div class="small">Accessories: ${esc(m.accessories.join(", "))}</div>` : ""}
        </div>`).join("")}
        ${sendButtons(e, "Send Again on WhatsApp")}
        <div class="row pair"><button type="button" class="outline" data-act="edit" data-id="${e.id}">Edit</button><button type="button" class="danger" data-act="delete" data-id="${e.id}">Delete</button></div>
      </article>`).join("") : '<p class="small">No entries found.</p>';
  }

  /* ---------- Contacts ---------- */
  const usable = c => c.name && last10(c.mobile).length === 10;
  // A person with several numbers gives one contact per number, so every number can be found and chosen.
  const perNumber = (c, numbers) => [...new Map(numbers.map(n => [last10(n), n.replace(/[^\d+]/g, "")])).values()].map(mobile => ({ ...c, mobile })).filter(usable);
  function parseVCF(text) {
    return text.replace(/\r?\n[ \t]/g, "").split(/BEGIN:VCARD/i).slice(1).flatMap(card => {
      // "item1.TEL;type=CELL:..." is how iPhone writes custom-labelled fields
      const fields = key => [...card.matchAll(new RegExp("^(?:[\\w-]+\\.)?" + key + "(?:;[^:\\r\\n]*)?:(.+)$", "gim"))].map(m => m[1].trim());
      const field = key => fields(key)[0] || "";
      let name = field("FN");
      if (!name) { const n = field("N").split(";"); name = ((n[1] || "") + " " + (n[0] || "")).trim(); }
      return perNumber({ name, email: field("EMAIL"), address: field("ADR").split(";").filter(p => p.trim()).join(", ") }, fields("TEL"));
    });
  }
  function csvRows(text) {
    const rows = [[""]]; let q = false;
    for (let i = 0; i < text.length; i++) {
      const c = text[i], row = rows[rows.length - 1];
      if (c === '"') { if (q && text[i + 1] === '"') { row[row.length - 1] += '"'; i++; } else q = !q; }
      else if (c === "," && !q) row.push("");
      else if (c === "\n" && !q) rows.push([""]);
      else if (c !== "\r") row[row.length - 1] += c;
    }
    return rows.map(r => r.map(v => v.trim())).filter(r => r.some(Boolean));
  }
  function parseCSV(text) {
    const rows = csvRows(text.replace(/^\uFEFF/, "")); if (!rows.length) return [];
    const head = rows[0].map(h => h.toLowerCase());
    const columns = (re, not) => head.map((h, i) => re.test(h) && !(not && not.test(h)) ? i : -1).filter(i => i >= 0);
    const skip = /label|type|phonetic/; // Google writes "Phone 1 - Label" beside "Phone 1 - Value"
    let cols = { full: [0], parts: [], phones: [1], emails: [2], addresses: [3] };
    const hasHead = head.some(h => /name|mobile|phone|email|address/.test(h));
    if (hasHead) cols = {
      full: columns(/^(?:full |display |customer |contact )?name$/), parts: columns(/^(?:first|given|middle|additional|last|family) name$|^surname$/),
      phones: columns(/phone|mobile|\btel|whatsapp/, /label|type|phonetic|fax|name/), emails: columns(/e-?mail/, skip), addresses: columns(/address/, /label|type|mail/)
    };
    if (!cols.full.length && !cols.parts.length) cols.full = columns(/name/, /phonetic|organi[sz]ation|company|file/);
    return rows.slice(hasHead ? 1 : 0).flatMap(r => {
      const first = list => list.map(i => r[i]).find(Boolean) || "";
      const name = first(cols.full) || cols.parts.map(i => r[i]).filter(Boolean).join(" ");
      return perNumber({ name, email: first(cols.emails), address: first(cols.addresses).replace(/\s*\n\s*/g, ", ") }, cols.phones.flatMap(i => (r[i] || "").split(/:::|[;,\/|\n]/)));
    });
  }
  async function importContacts() {
    const f = $("contactFile").files[0];
    if (!f) { showMsg("contactMsg", "Please choose a .vcf or .csv file first.", false); return; }
    try {
      const text = await f.text();
      const incoming = /\.csv$/i.test(f.name) ? parseCSV(text) : parseVCF(text);
      if (!incoming.length) throw new Error("No contacts found in file.");
      const map = new Map(contacts().map(c => [last10(c.mobile), c]));
      let added = 0, updated = 0;
      incoming.forEach(c => {
        const k = last10(c.mobile), old = map.get(k);
        if (old) { map.set(k, { name: c.name || old.name, mobile: c.mobile, email: c.email || old.email, address: c.address || old.address }); updated++; }
        else { map.set(k, c); added++; }
      });
      const changed = new Set(incoming.map(c => last10(c.mobile)));
      await saveContacts([...map].filter(([k]) => changed.has(k)).map(([, c]) => c));
      contactList = [...map.values()]; updateContactCount();
      showMsg("contactMsg", `✓ Numbers added: ${added}, Updated: ${updated}, Total numbers: ${map.size}`, true);
    } catch (err) { showMsg("contactMsg", "Import failed: " + err.message, false); }
  }
  function updateContactCount() { $("contactCount").textContent = contacts().length; }

  let browsing = false; // showing the whole saved list, opened with "Choose from Contacts"
  const hitButton = (c, i) => `<button type="button" class="result" data-hit="${i}"><b>${esc(c.name)}</b><span class="small">${esc(c.mobile)}${c.email ? " · " + esc(c.email) : ""}</span></button>`;
  function renderHits() {
    const q = $("contactSearch").value.trim().toLowerCase(), digits = q.replace(/\D/g, ""), seen = new Set();
    const all = q.length < 2 && !browsing ? [] : [...contacts(), ...entries()].filter(c => {
      const k = last10(c.mobile);
      if (seen.has(k) || (q && !(c.name.toLowerCase().includes(q) || (digits && c.mobile.replace(/\D/g, "").includes(digits))))) return false;
      seen.add(k); return true;
    });
    if (browsing) all.sort((a, b) => a.name.localeCompare(b.name));
    hits = all.slice(0, browsing ? 100 : 8);
    $("searchResults").innerHTML = hits.map(hitButton).join("")
      + (browsing && all.length > hits.length ? '<p class="small">Type a name above to see more.</p>' : "")
      + (browsing && !all.length ? (q ? '<p class="small">No matching contact.</p>' : '<p class="msg info">No saved contacts yet. This phone or browser does not let a website open its contact list, so import your contacts once and they will show here.</p><button type="button" class="outline" data-act="contacts">Import Contacts</button>') : "");
    $("searchResults").classList.toggle("browse", browsing && hits.length > 0);
  }
  function fillCustomer(c) {
    $("custName").value = c.name; $("custMobile").value = c.mobile; $("custEmail").value = c.email || ""; $("custAddress").value = c.address || "";
    browsing = false; $("contactSearch").value = c.name; $("searchResults").innerHTML = ""; $("searchResults").classList.remove("browse");
  }
  // Android Chrome can open the phone's own contact list. iPhone and computers can't, so they get the saved list.
  async function chooseContact() {
    if (!(navigator.contacts && navigator.contacts.select)) { browsing = !browsing; $("contactSearch").value = ""; renderHits(); return; }
    try {
      const can = await navigator.contacts.getProperties();
      const [c] = await navigator.contacts.select(["name", "tel", "email", "address"].filter(p => can.includes(p)));
      if (!c) return; // closed without choosing
      const tels = (c.tel || []).map(t => t.replace(/[^\d+]/g, "")), a = (c.address || [])[0];
      const person = {
        name: ((c.name || [])[0] || "").trim(), email: (c.email || [])[0] || "",
        address: a ? [...(a.addressLine || []), a.city, a.region, a.postalCode].filter(Boolean).join(", ") : ""
      };
      const numbers = perNumber(person, tels);
      fillCustomer({ ...person, mobile: (numbers.find(n => normalizeNumber(n.mobile)) || { mobile: tels[0] || "" }).mobile });
      if (numbers.length > 1) { // let staff pick which of this person's numbers to use
        hits = numbers;
        $("searchResults").innerHTML = '<p class="msg info">This contact has more than one number. Tap the one to use:</p>' + hits.map(hitButton).join("");
      }
      if (!tels.length) toast("This contact has no phone number. Please type it.");
    } catch (err) { toast("Could not open contacts: " + err.message); }
  }
  $("pickContact").addEventListener("click", chooseContact);
  $("contactSearch").addEventListener("input", renderHits);
  $("searchResults").addEventListener("click", ev => {
    const btn = ev.target.closest("[data-hit]"); if (btn) fillCustomer(hits[Number(btn.dataset.hit)]);
  });

  /* ---------- Wiring ---------- */
  document.addEventListener("click", ev => {
    const btn = ev.target.closest("[data-act]"); if (!btn) return;
    const id = btn.dataset.id;
    if (btn.dataset.act === "wa") { const e = findEntry(id); if (e) openWhatsApp(e); }
    else if (btn.dataset.act === "status") setStatus(id, Number(btn.dataset.i), btn.dataset.s);
    else if (btn.dataset.act === "new") showTab("new");
    else if (btn.dataset.act === "contacts") showTab("contacts");
    else if (btn.dataset.act === "copy") copyReceipt(id);
    else if (btn.dataset.act === "edit") editEntry(id);
    else if (btn.dataset.act === "delete") deleteEntry(id);
  });
  $("filters").addEventListener("click", ev => { const b = ev.target.closest("[data-status]"); if (b) { filterStatus = b.dataset.status; renderEntries(); } });
  $("tabs").addEventListener("click", ev => { const b = ev.target.closest("[data-tab]"); if (b) showTab(b.dataset.tab); });
  $("logTiles").addEventListener("click", ev => { const b = ev.target.closest("[data-status]"); if (b) { logStatus = b.dataset.status; renderLog(); } });
  $("logSearch").addEventListener("input", renderLog);
  $("entrySearch").addEventListener("input", renderEntries);
  $("entryForm").addEventListener("submit", ev => ev.preventDefault());
  $("addMachineBtn").addEventListener("click", () => addMachine());
  $("saveSend").addEventListener("click", () => saveEntry(true));
  $("saveOnly").addEventListener("click", () => saveEntry(false));
  $("cancelEdit").addEventListener("click", () => { resetForm(); window.scrollTo({ top: 0, behavior: "smooth" }); });
  $("importBtn").addEventListener("click", importContacts);
  // Pick up changes made on other devices when coming back to this page.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !$("appView").hidden) refresh().catch(() => {}); });

  /* ---------- Sign in ---------- */
  const show = id => {
    ["bootView", "authView", "appView"].forEach(v => { $(v).hidden = v !== id; });
    $("signOut").hidden = $("tabs").hidden = id !== "appView";
  };
  async function start() {
    show("bootView");
    try {
      if (!check(await sb.rpc("claim_access"))) {
        await sb.auth.signOut();
        show("authView"); showMsg("authMsg", "This login is not allowed to use the logger.", false);
        return;
      }
      let moved = 0, moveError;
      try { moved = await moveLocalData(); } catch (err) { moveError = err; }
      await refresh();
      show("appView");
      if (moveError) toast("Entries saved in this browser could not be moved online yet: " + moveError.message);
      else if (moved) toast("✓ Data from this browser is now online.");
    } catch (err) { show("authView"); showMsg("authMsg", err.message, false); }
  }
  $("authForm").addEventListener("submit", async ev => {
    ev.preventDefault();
    $("authBtn").disabled = true; clearMsg("authMsg");
    const { error } = await sb.auth.signInWithPassword({ email: $("aEmail").value.trim(), password: $("aPass").value });
    $("authBtn").disabled = false;
    if (error) { showMsg("authMsg", /invalid login/i.test(error.message) ? "Wrong email or password." : error.message, false); return; }
    $("aPass").value = "";
    start();
  });
  $("signOut").addEventListener("click", async () => { await sb.auth.signOut({ scope: "local" }); location.reload(); });

  addMachine();
  sb.auth.getSession().then(({ data }) => { if (data.session) start(); else show("authView"); });
})();
