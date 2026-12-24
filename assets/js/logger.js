/* I T Solutions — Service Inward Entry (staff app).
   All data lives in this browser's localStorage: its_entries, its_contacts, its_counter. */
(() => {
  "use strict";
  const ACCESSORIES = ["Power cable", "Adapter/Charger", "USB/HDMI cable", "Toner/Cartridge", "Drum unit", "Ink bottles", "Paper tray", "Battery", "Mouse", "Keyboard", "Bag/Cover"];
  const TYPES = ["Printer", "Plotter", "Scanner", "Laptop", "Desktop", "Other"];
  const STATUSES = ["Received", "In Progress", "Ready", "Delivered"];
  const STATUS_CLASS = { "Received": "s-received", "In Progress": "s-repairing", "Ready": "s-ready", "Delivered": "s-delivered" };
  const NEW_TITLE = "नवीन नोंद / New Inward Entry";

  let editingId = null;
  let filterStatus = "All";
  let hits = [];

  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const makeModel = m => [m.make, m.model].filter(Boolean).join(" ");
  const machineName = m => [m.type, makeModel(m)].filter(Boolean).join(" — ");
  const badge = s => `<span class="badge ${STATUS_CLASS[s] || ""}">${esc(s)}</span>`;

  /* ---------- Storage ---------- */
  function load(key, def) { try { const v = localStorage.getItem(key); return v ? JSON.parse(v) : def; } catch { return def; } }
  function store(key, val) { localStorage.setItem(key, JSON.stringify(val)); }
  const entries = () => load("its_entries", []);
  const contacts = () => load("its_contacts", []);
  const findEntry = id => entries().find(e => e.id === id);
  // Ask the browser not to evict the data when the device runs low on space.
  if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

  /* ---------- UI helpers ---------- */
  function showTab(name) {
    document.querySelectorAll(".tab").forEach(t => t.classList.toggle("on", t.dataset.tab === name));
    document.querySelectorAll(".panel").forEach(p => p.classList.toggle("on", p.id === "tab-" + name));
    window.scrollTo({ top: 0 });
  }
  function showMsg(id, text, ok) { const el = $(id); el.textContent = text; el.className = "msg " + (ok ? "ok" : "err"); }
  function clearMsg(id) { $(id).className = "msg"; $(id).textContent = ""; }
  let toastTimer;
  function toast(text) {
    const t = $("toast"); t.textContent = text; t.classList.add("on");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("on"), 3500);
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
     Must be called directly from a click, otherwise browsers block the app/tab from opening. */
  const isPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const waQuery = e => "send?phone=" + normalizeNumber(e.mobile) + "&text=" + encodeURIComponent(receiptText(e));
  const waFallbackUrl = e => "https://api.whatsapp.com/" + waQuery(e);
  function openWhatsApp(e) {
    if (!normalizeNumber(e.mobile)) { toast("मोबाईल क्रमांक चुकीचा आहे / Invalid mobile number."); return; }
    if (isPhone) { window.location.href = "whatsapp://" + waQuery(e); return; }
    const url = "https://web.whatsapp.com/" + waQuery(e);
    if (!window.open(url, "_blank")) window.location.href = url; // pop-up blocked
  }

  function sendButtons(e, label) {
    const n = normalizeNumber(e.mobile);
    let html = '<div class="row-btns">';
    if (n) html += `<button type="button" class="btn btn-wa" data-act="wa" data-id="${e.id}">${label}</button>`;
    html += `<a class="btn btn-ghost" href="sms:${n ? "+" + n : ""}?&body=${encodeURIComponent(smsText(e))}">SMS पाठवा / Send SMS</a>`;
    if (e.email) html += `<a class="btn btn-ghost" href="mailto:${encodeURIComponent(e.email)}?subject=${encodeURIComponent("Inward Receipt - Job " + e.jobNo + " - I T Solutions")}&body=${encodeURIComponent(receiptText(e))}">Email पाठवा / Send Email</a>`;
    html += `<button type="button" class="btn btn-ghost" data-act="copy" data-id="${e.id}">पावती कॉपी करा / Copy Receipt</button></div>`;
    return html;
  }
  function copyReceipt(id) {
    const e = findEntry(id); if (!e) return;
    const text = receiptText(e);
    const done = () => toast("पावती कॉपी झाली ✓ Receipt copied. Paste in WhatsApp and tap Send.");
    const fallback = () => {
      const ta = document.createElement("textarea"); ta.value = text; document.body.appendChild(ta); ta.select();
      const ok = document.execCommand("copy"); ta.remove();
      if (ok) done(); else prompt("Copy करा / Copy this receipt:", text);
    };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(done, fallback);
    else fallback();
  }

  /* ---------- Machines form ---------- */
  const options = (list, selected) => list.map(v => `<option${v === selected ? " selected" : ""}>${esc(v)}</option>`).join("");
  function machineHTML(m) {
    return `
      <div class="machine-head"><h3 class="mTitle"></h3>
        <div class="machine-tools">
          <button type="button" class="btn btn-ghost btn-sm" data-m="copy">कॉपी करा / Copy Machine</button>
          <button type="button" class="btn btn-danger btn-sm" data-m="remove">काढा / Remove</button>
        </div>
      </div>
      <div class="two">
        <label class="field"><span>प्रकार / Machine type</span><select class="mType">${options(TYPES, m.type)}</select></label>
        <label class="field"><span>कंपनी / Make</span><input class="mMake" value="${esc(m.make)}" placeholder="HP / Canon / Epson / Dell..."></label>
        <label class="field"><span>मॉडेल / Model no.</span><input class="mModel" value="${esc(m.model)}"></label>
        <label class="field"><span>अनुक्रमांक / Serial no.</span><input class="mSerial" value="${esc(m.serial)}"></label>
      </div>
      <label class="field"><span>बिघाड / Problem in machine *</span><textarea class="mProblem" rows="2">${esc(m.problem)}</textarea></label>
      <div class="two">
        <label class="field"><span>सोबत दिलेल्या वस्तू / Accessories given with machine</span><select class="mAccSel"><option value="">— वस्तू निवडा / Select accessory —</option>${options(ACCESSORIES)}</select></label>
        <div class="field"><span>इतर वस्तू / Other accessory</span><div class="acc-other"><input class="mAccOther" aria-label="Other accessory"><button type="button" class="btn btn-ghost" data-m="addAcc">जोडा / Add</button></div></div>
      </div>
      <div class="chips accChips"></div>
      <label class="field"><span>स्थिती / Status</span><select class="mStatus">${options(STATUSES, m.status)}</select></label>`;
  }
  const getAcc = box => JSON.parse(box.dataset.acc || "[]");
  function setAcc(box, acc) {
    box.dataset.acc = JSON.stringify(acc);
    box.querySelector(".accChips").innerHTML = acc.map((a, i) => `<button type="button" class="chip on" data-m="delAcc" data-i="${i}" aria-label="Remove ${esc(a)}">${esc(a)} ×</button>`).join("");
  }
  function addAcc(box, value) { const acc = getAcc(box); if (value && !acc.includes(value)) acc.push(value); setAcc(box, acc); }
  const machineBoxes = () => [...document.querySelectorAll(".machine")];
  function renumber() { machineBoxes().forEach((b, i) => { b.querySelector(".mTitle").textContent = `मशीन ${i + 1} / Machine ${i + 1}`; }); }
  function addMachine(data) {
    const m = { type: "Printer", make: "", model: "", serial: "", problem: "", accessories: [], status: "Received", ...data };
    const box = document.createElement("div");
    box.className = "card machine";
    box.innerHTML = machineHTML(m);
    $("machines").appendChild(box);
    setAcc(box, m.accessories || []);
    renumber();
    return box;
  }
  function readMachine(box) {
    const val = c => box.querySelector(c).value.trim();
    return { type: val(".mType"), make: val(".mMake"), model: val(".mModel"), serial: val(".mSerial"), problem: val(".mProblem"), accessories: getAcc(box), status: val(".mStatus") };
  }

  $("machines").addEventListener("click", ev => {
    const btn = ev.target.closest("[data-m]"); if (!btn) return;
    const box = btn.closest(".machine");
    if (btn.dataset.m === "copy") {
      addMachine({ ...readMachine(box), serial: "" }).scrollIntoView({ behavior: "smooth", block: "center" });
    } else if (btn.dataset.m === "remove") {
      if (machineBoxes().length <= 1) { toast("किमान एक मशीन हवे / At least one machine is needed."); return; }
      box.remove(); renumber();
    } else if (btn.dataset.m === "addAcc") {
      const inp = box.querySelector(".mAccOther"); addAcc(box, inp.value.trim()); inp.value = "";
    } else if (btn.dataset.m === "delAcc") {
      const acc = getAcc(box); acc.splice(Number(btn.dataset.i), 1); setAcc(box, acc);
    }
  });
  $("machines").addEventListener("change", ev => {
    if (!ev.target.matches(".mAccSel")) return;
    addAcc(ev.target.closest(".machine"), ev.target.value); ev.target.value = "";
  });
  $("machines").addEventListener("keydown", ev => {
    if (ev.key !== "Enter" || !ev.target.matches(".mAccOther")) return;
    ev.preventDefault(); addAcc(ev.target.closest(".machine"), ev.target.value.trim()); ev.target.value = "";
  });

  /* ---------- Save / edit ---------- */
  function nextJobNo() { const n = load("its_counter", 0) + 1; store("its_counter", n); return "ITS-" + String(n).padStart(4, "0"); }

  function saveEntry(sendWhatsApp) {
    const name = $("custName").value.trim(), mobile = $("custMobile").value.trim();
    if (!name) { showMsg("formMsg", "ग्राहकाचे नाव भरा / Please enter customer name.", false); return; }
    if (!normalizeNumber(mobile)) { showMsg("formMsg", "मोबाईल क्रमांक चुकीचा आहे / Invalid mobile number. 10-digit number भरा.", false); return; }
    const machines = machineBoxes().map(readMachine);
    const missing = machines.findIndex(m => !m.problem);
    if (missing >= 0) { showMsg("formMsg", `मशीन ${missing + 1} चा बिघाड भरा / Please enter problem for Machine ${missing + 1}.`, false); return; }

    const details = { name, mobile, address: $("custAddress").value.trim(), email: $("custEmail").value.trim(), machines };
    let entry;
    try {
      const list = entries();
      entry = editingId && list.find(e => e.id === editingId);
      if (entry) Object.assign(entry, details);
      else {
        entry = { id: Date.now(), jobNo: nextJobNo(), date: new Date().toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }), ...details };
        list.unshift(entry);
      }
      store("its_entries", list);
    } catch (err) { showMsg("formMsg", "Save झाले नाही / Saving failed: " + err.message, false); return; }

    resetForm(); // clear the form so a second tap can't save the same job twice
    renderEntries();
    showAfterSave(entry);
    if (sendWhatsApp) openWhatsApp(entry);
  }
  function showAfterSave(e) {
    $("afterSave").innerHTML = `<div class="card saved">
      <h3>Save झाले / Saved ✓ ${esc(e.jobNo)}</h3>
      <pre>${esc(receiptText(e))}</pre>
      ${sendButtons(e, "Open WhatsApp — Send Receipt")}
      <p class="tiny">WhatsApp उघडले नाही? / WhatsApp did not open? <a href="${esc(waFallbackUrl(e))}" target="_blank" rel="noopener">Try this link</a></p>
    </div>`;
    window.scrollTo({ top: 0, behavior: "smooth" });
  }
  function resetForm() {
    editingId = null;
    ["custName", "custMobile", "custAddress", "custEmail", "contactSearch"].forEach(id => { $(id).value = ""; });
    $("searchResults").innerHTML = ""; $("machines").innerHTML = ""; $("afterSave").innerHTML = "";
    addMachine();
    clearMsg("formMsg");
    $("cancelEdit").hidden = true;
    $("formTitle").textContent = NEW_TITLE;
  }
  function editEntry(id) {
    const e = findEntry(id); if (!e) return;
    resetForm();
    editingId = id;
    $("custName").value = e.name; $("custMobile").value = e.mobile; $("custAddress").value = e.address || ""; $("custEmail").value = e.email || "";
    $("machines").innerHTML = ""; e.machines.forEach(m => addMachine(m));
    $("formTitle").textContent = "नोंद बदला / Edit Entry — " + e.jobNo;
    $("cancelEdit").hidden = false;
    showTab("new");
  }
  function deleteEntry(id) {
    if (!confirm("ही नोंद कायमची काढायची का? / Delete this entry permanently?")) return;
    store("its_entries", entries().filter(e => e.id !== id));
    resetForm(); // the form or the saved receipt may still show the deleted entry
    renderEntries();
  }

  /* ---------- Entry list ---------- */
  function entryStatus(e) {
    const all = (...s) => e.machines.every(m => s.includes(m.status));
    if (all("Delivered")) return "Delivered";
    if (all("Ready", "Delivered")) return "Ready";
    if (e.machines.some(m => m.status === "In Progress" || m.status === "Ready")) return "In Progress";
    return "Received";
  }
  function renderEntries() {
    $("filters").innerHTML = ["All", ...STATUSES].map(s => `<button type="button" class="chip${filterStatus === s ? " on" : ""}" data-status="${s}">${s}</button>`).join("");
    const q = $("entrySearch").value.trim().toLowerCase(), list = entries();
    $("entryCount").textContent = list.length;
    const shown = list.filter(e => {
      if (filterStatus !== "All" && entryStatus(e) !== filterStatus) return false;
      return !q || [e.jobNo, e.name, e.mobile, ...e.machines.flatMap(m => [m.type, m.make, m.model, m.serial])].join(" ").toLowerCase().includes(q);
    });
    $("entryList").innerHTML = shown.length ? shown.map(e => `
      <article class="card entry">
        <div class="entry-head"><div><small>${esc(e.jobNo)}</small><h3>${esc(e.name)}</h3></div>${badge(entryStatus(e))}</div>
        <p class="muted">${esc(e.mobile)} · ${esc(e.date)} · ${e.machines.length} machine(s)</p>
        ${e.machines.map((m, i) => `<div class="entry-machine">
          <div class="entry-head"><b>${i + 1}. ${esc(machineName(m))}</b>${badge(m.status)}</div>
          ${m.serial ? `<small>Serial: ${esc(m.serial)}</small>` : ""}
          <p>${esc(m.problem)}</p>
          ${m.accessories && m.accessories.length ? `<small>Accessories: ${esc(m.accessories.join(", "))}</small>` : ""}
        </div>`).join("")}
        ${sendButtons(e, "पुन्हा WhatsApp वर पाठवा / Send Again on WhatsApp")}
        <div class="row-btns">
          <button type="button" class="btn btn-outline btn-sm" data-act="edit" data-id="${e.id}">बदला / Edit</button>
          <button type="button" class="btn btn-danger btn-sm" data-act="delete" data-id="${e.id}">काढा / Delete</button>
        </div>
      </article>`).join("") : '<p class="empty">नोंदी नाहीत / No entries found.</p>';
  }

  /* ---------- Contacts ---------- */
  const usable = c => c.name && last10(c.mobile).length === 10;
  function parseVCF(text) {
    return text.replace(/\r?\n[ \t]/g, "").split(/BEGIN:VCARD/i).slice(1).map(card => {
      // "item1.TEL;type=CELL:..." is how iPhone writes custom-labelled fields
      const field = key => { const m = card.match(new RegExp("^(?:[\\w-]+\\.)?" + key + "(?:;[^:\\r\\n]*)?:(.+)$", "im")); return m ? m[1].trim() : ""; };
      let name = field("FN");
      if (!name) { const n = field("N").split(";"); name = ((n[1] || "") + " " + (n[0] || "")).trim(); }
      return { name, mobile: field("TEL").replace(/[^\d+]/g, ""), email: field("EMAIL"), address: field("ADR").split(";").filter(p => p.trim()).join(", ") };
    }).filter(usable);
  }
  function parseCSV(text) {
    const rows = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(r => r.trim()); if (!rows.length) return [];
    const splitRow = r => {
      const out = []; let cur = "", q = false;
      for (let i = 0; i < r.length; i++) {
        const c = r[i];
        if (c === '"') { if (q && r[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
        else if (c === "," && !q) { out.push(cur); cur = ""; }
        else cur += c;
      }
      out.push(cur); return out.map(s => s.trim());
    };
    const head = splitRow(rows[0]).map(h => h.toLowerCase());
    const hasHead = head.some(h => /name|mobile|phone|email|address/.test(h));
    const idx = { name: 0, mobile: 1, email: 2, address: 3 };
    if (hasHead) head.forEach((h, i) => { if (/name/.test(h)) idx.name = i; else if (/mobile|phone|tel/.test(h)) idx.mobile = i; else if (/email/.test(h)) idx.email = i; else if (/address/.test(h)) idx.address = i; });
    return rows.slice(hasHead ? 1 : 0).map(r => {
      const c = splitRow(r);
      return { name: c[idx.name] || "", mobile: (c[idx.mobile] || "").replace(/[^\d+]/g, ""), email: c[idx.email] || "", address: c[idx.address] || "" };
    }).filter(usable);
  }
  async function importContacts() {
    const f = $("contactFile").files[0];
    if (!f) { showMsg("contactMsg", "आधी फाइल निवडा / Please choose a .vcf or .csv file first.", false); return; }
    try {
      const text = await f.text();
      const incoming = /\.csv$/i.test(f.name) ? parseCSV(text) : parseVCF(text);
      if (!incoming.length) throw new Error("फाइलमध्ये संपर्क सापडले नाहीत / No contacts found in file.");
      const map = new Map(contacts().map(c => [last10(c.mobile), c]));
      let added = 0, updated = 0;
      incoming.forEach(c => {
        const k = last10(c.mobile), old = map.get(k);
        if (old) { map.set(k, { name: c.name || old.name, mobile: c.mobile, email: c.email || old.email, address: c.address || old.address }); updated++; }
        else { map.set(k, c); added++; }
      });
      store("its_contacts", [...map.values()]); updateContactCount();
      showMsg("contactMsg", `झाले ✓ नवीन / New: ${added}, अद्ययावत / Updated: ${updated}, एकूण / Total: ${map.size}`, true);
    } catch (err) { showMsg("contactMsg", "आयात अयशस्वी / Import failed: " + err.message, false); }
  }
  function updateContactCount() { $("contactCount").textContent = contacts().length; }

  $("contactSearch").addEventListener("input", function () {
    const q = this.value.trim().toLowerCase(), digits = q.replace(/\D/g, ""), seen = new Set();
    hits = q.length < 2 ? [] : [...contacts(), ...entries()].filter(c => {
      const k = last10(c.mobile);
      if (seen.has(k) || !(c.name.toLowerCase().includes(q) || (digits && c.mobile.replace(/\D/g, "").includes(digits)))) return false;
      seen.add(k); return true;
    }).slice(0, 8);
    $("searchResults").innerHTML = hits.map((c, i) => `<button type="button" class="hit" data-hit="${i}"><b>${esc(c.name)}</b><small>${esc(c.mobile)}${c.email ? " · " + esc(c.email) : ""}</small></button>`).join("");
  });
  $("searchResults").addEventListener("click", ev => {
    const btn = ev.target.closest("[data-hit]"); if (!btn) return;
    const c = hits[Number(btn.dataset.hit)];
    $("custName").value = c.name; $("custMobile").value = c.mobile; $("custEmail").value = c.email || ""; $("custAddress").value = c.address || "";
    $("searchResults").innerHTML = ""; $("contactSearch").value = c.name;
  });

  /* ---------- Wiring ---------- */
  document.querySelectorAll(".tab").forEach(t => t.addEventListener("click", () => showTab(t.dataset.tab)));
  document.addEventListener("click", ev => {
    const btn = ev.target.closest("[data-act]"); if (!btn) return;
    const id = Number(btn.dataset.id);
    if (btn.dataset.act === "wa") { const e = findEntry(id); if (e) openWhatsApp(e); }
    else if (btn.dataset.act === "copy") copyReceipt(id);
    else if (btn.dataset.act === "edit") editEntry(id);
    else if (btn.dataset.act === "delete") deleteEntry(id);
  });
  $("filters").addEventListener("click", ev => { const b = ev.target.closest("[data-status]"); if (b) { filterStatus = b.dataset.status; renderEntries(); } });
  $("entrySearch").addEventListener("input", renderEntries);
  $("entryForm").addEventListener("submit", ev => ev.preventDefault());
  $("addMachineBtn").addEventListener("click", () => addMachine());
  $("saveSend").addEventListener("click", () => saveEntry(true));
  $("saveOnly").addEventListener("click", () => saveEntry(false));
  $("cancelEdit").addEventListener("click", () => { resetForm(); window.scrollTo({ top: 0, behavior: "smooth" }); });
  $("importBtn").addEventListener("click", importContacts);
  // Another tab of the logger saved something: keep the list and counts current.
  window.addEventListener("storage", () => { renderEntries(); updateContactCount(); });

  addMachine(); updateContactCount(); renderEntries();
})();
