/* I T Solutions — Service Inward Entry (staff app).
   Data lives in Supabase (tables entries, contacts). Row Level Security allows only the shop login. */
(() => {
  "use strict";
  const ACCESSORIES = ["Power cable", "Adapter/Charger", "USB/HDMI cable", "Toner/Cartridge", "Drum unit", "Ink bottles", "Paper tray", "Battery", "Mouse", "Keyboard", "Bag/Cover"];
  const TYPES = ["Printer", "Plotter", "Scanner", "Laptop", "Desktop", "Other"];
  const STATUSES = ["Received", "Estimate Cost", "In Progress", "Ready", "Delivered"];
  const statusClass = s => "s-" + String(s).toLowerCase().replace(/\W/g, "");
  const NEW_TITLE = "New Entry";
  const CHECKING_CHARGES = 250; // rupees
  const PAY_MODES = ["UPI", "Cash", "Bank", "Credit"]; // Credit: nothing received yet, the customer pays later
  const VERSION = (document.currentScript.src.match(/v=(\d+)/) || [])[1];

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
     Each machine keeps log: [{ status, at, delivery, estimate, parts, note, days }], oldest first; delivery is the id of the signed receipt, estimate the price told to the customer in rupees, parts its breakup [{ item, amount }], note the diagnosis and days the repair time. Entries saved before this existed have none, so
     their history starts at the entry date; a later status is listed without a date (at: null). */
  function history(e, m) {
    if (m.log && m.log.length) return m.log;
    const log = [{ status: "Received", at: e.created_at }];
    return m.status === "Received" ? log : [...log, { status: m.status, at: null }];
  }
  const withStatus = (m, log, status, extra) => ({ ...m, status, log: log.length && log[log.length - 1].status === status && !extra ? log : [...log, { status, at: new Date().toISOString(), ...extra }] });

  /* ---------- Drop-down menus ----------
     A menu is <details class="menu"> with real buttons and links inside. A <select> would not do for actions:
     browsers open WhatsApp, the camera, contacts and the share menu only on a real tap. */
  const menu = (label, items, cls = "outline") => `<details class="menu"><summary class="${cls}">${label}</summary><div class="menu-list">${items}</div></details>`;
  const openMenus = () => [...document.querySelectorAll("details.menu[open]")];
  document.addEventListener("click", ev => {
    openMenus().forEach(m => { if (!m.contains(ev.target)) m.open = false; });
    const item = ev.target.closest(".menu-list > button, .menu-list > a");
    if (item) { const m = item.closest(".menu"); m.open = false; m.firstElementChild.focus({ preventScroll: true }); }
  }, true); // before the item's own action, which may move the focus or redraw the list
  document.addEventListener("keydown", ev => { const m = ev.key === "Escape" && !sheet.open && openMenus()[0]; if (m) { m.open = false; m.firstElementChild.focus(); } });
  document.addEventListener("toggle", ev => {
    const m = ev.target; if (!m.matches("details.menu") || !m.open) return;
    openMenus().forEach(x => { if (x !== m) x.open = false; });
    const list = m.lastElementChild, box = m.firstElementChild.getBoundingClientRect(), below = innerHeight - box.bottom, above = box.top - 70;
    m.classList.remove("up"); list.style.maxHeight = "";
    if (m.closest("dialog")) { list.scrollIntoView({ block: "nearest" }); return; } // there the list pushes the rest down
    const up = list.offsetHeight + 12 > below && above > below;
    m.classList.toggle("up", up);
    list.style.maxHeight = Math.max(200, (up ? above : below) - 14) + "px";
  }, true);

  /* ---------- Dates ----------
     Tapping anywhere on a date opens the calendar; dates are not typed. */
  document.addEventListener("click", ev => {
    if (ev.target.matches('input[type="date"]')) try { ev.target.showPicker(); } catch { /* the browser opens its own calendar */ }
  });
  document.addEventListener("keydown", ev => {
    if (!ev.target.matches('input[type="date"]') || ["Tab", "Escape"].includes(ev.key)) return;
    ev.preventDefault();
    if (ev.key === "Enter" || ev.key === " ") try { ev.target.showPicker(); } catch { /* no calendar to open */ }
  });

  /* ---------- UI helpers ---------- */
  function showTab(name) {
    if (name === "new" && $("entryForm").hidden) resetForm(); // the last receipt was showing
    document.querySelectorAll("[data-tab]").forEach(t => {
      if (t.dataset.tab === name) { t.setAttribute("aria-current", "page"); $("tabName").textContent = t.textContent; } else t.removeAttribute("aria-current");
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
  const rupees = n => "₹" + Number(n).toLocaleString("en-IN", { minimumFractionDigits: n % 1 ? 2 : 0 });
  const lastEstimate = m => (m.log || []).filter(h => h.estimate).pop() || { estimate: "", note: "", days: "" };
  const breakup = h => (h.parts || []).map(p => `${p.item}: ${rupees(p.amount)}`);
  const round2 = n => Math.round(n * 100) / 100;
  // "₹ 1,500" and "Rs. 1500/-" are fine too. "" when nothing is typed, 0 when it is not an amount.
  function readAmount(raw) {
    const v = String(raw).replace(/₹|rs\.?|\/-|,|\s/gi, "");
    return !v ? "" : /^\d{1,8}(\.\d{1,2})?$/.test(v) ? Number(v) : 0;
  }
  const linkLines = e => ["Check your repair status any time:", `${cfg.business.site}/track?lot=${e.jobNo}`];

  /* ---------- Payments ----------
     Kept for the whole job in entries.payments: [{ id, mode, amount, discount, date }]. */
  const isoDay = iso => new Date(iso + "T00:00:00").toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  function account(e) {
    const list = e.payments || [], add = (rows, key) => round2(rows.reduce((t, r) => t + (Number(r[key]) || 0), 0));
    const total = add(e.machines.map(lastEstimate), "estimate"), received = add(list, "amount"), discount = add(list, "discount");
    return { list, total, received, discount, balance: total ? round2(total - discount - received) : null };
  }
  const paymentLine = p => [p.mode === "Credit" ? "Credit (to be paid later)" : p.amount ? `${rupees(p.amount)} by ${p.mode}` : "", p.discount ? "Discount " + rupees(p.discount) : "", isoDay(p.date)].filter(Boolean).join(", ");
  const balanceText = b => b === null ? "" : b > 0 ? "Balance to pay: " + rupees(b) : b < 0 ? "Received above the estimate: " + rupees(-b) : "Fully paid";
  function paymentFacts(e) {
    const { list, balance } = account(e);
    if (!list.length) return "";
    return `<div class="facts"><div>Payment${e.machines.length > 1 ? " for the whole job" : ""}:</div>${list.map(p => `<div class="plain">${esc(paymentLine(p))}</div>`).join("")}${balance === null ? "" : `<div>${balanceText(balance)}</div>`}</div>`;
  }
  const paymentButton = e => `<button type="button" data-act="payment" data-id="${e.id}">${(e.payments || []).length ? "Payment Details" : "Add Payment"}</button>`;
  const dayText = n => n + (Number(n) === 1 ? " day" : " days");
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
      lines.push("Problem reported by customer: " + m.problem);
      if (m.accessories && m.accessories.length) lines.push("Accessories given: " + m.accessories.join(", "));
      const est = lastEstimate(m), { estimate, note, days } = est;
      if (note) lines.push("Diagnosis: " + note);
      if (breakup(est).length) lines.push("Estimate breakup:", ...breakup(est).map(l => "- " + l));
      if (estimate) lines.push("Estimate: " + rupees(estimate));
      if (days) lines.push("Estimated repair time: " + dayText(days));
      lines.push("Status: " + m.status);
    });
    lines.push("", `Checking/Investigation/Diagnosis Charges: ₹${CHECKING_CHARGES}/-`, "", ...linkLines(e), "", "I T Solutions, " + cfg.business.address, "Phone: 9822331168 | Mon-Sat 10 AM-7 PM", "Thank you!");
    return lines.join("\n");
  }
  function smsText(e) {
    const ms = e.machines.map(m => [m.type, makeModel(m)].filter(Boolean).join(" ")).join(", ");
    return "I T Solutions: Machine received. Job " + e.jobNo + " (" + ms + "). Checking/Diagnosis charges Rs." + CHECKING_CHARGES + ". Status: " + linkLines(e)[1] + " Address: " + cfg.business.address + ". Ph 9822331168, Mon-Sat 10-7.";
  }

  /* ---------- WhatsApp ----------
     wa.me shows a "Continue to chat" page first, and that page often loses the typed message.
     So go straight to the chat: the WhatsApp app on phones, WhatsApp Web on computers.
     Browsers only allow this around a click: see holdTab(). */
  const isPhone = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1);
  const waQuery = (e, text = receiptText(e)) => "send?phone=" + normalizeNumber(e.mobile) + "&text=" + encodeURIComponent(text);
  const waFallbackUrl = e => "https://api.whatsapp.com/" + waQuery(e);
  function openWhatsApp(e, tab, text) {
    if (!normalizeNumber(e.mobile)) { if (tab) tab.close(); toast("Invalid mobile number."); return; }
    if (isPhone) { window.location.href = "whatsapp://" + waQuery(e, text); return; }
    const url = "https://web.whatsapp.com/" + waQuery(e, text);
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

  // Menu items
  const editDelete = e => `<button type="button" data-act="edit" data-id="${e.id}">Edit Entry</button><button type="button" class="danger" data-act="delete" data-id="${e.id}">Delete Entry</button>`;
  function sendItems(e) {
    const n = normalizeNumber(e.mobile);
    let html = n ? `<button type="button" data-act="wa" data-id="${e.id}">WhatsApp</button>` : "";
    html += `<a href="sms:${n ? "+" + n : ""}?&body=${encodeURIComponent(smsText(e))}">SMS</a>`;
    if (e.email) html += `<a href="mailto:${encodeURIComponent(e.email)}?subject=${encodeURIComponent("Inward Receipt - Job " + e.jobNo + " - I T Solutions")}&body=${encodeURIComponent(receiptText(e))}">Email</a>`;
    return html + `<button type="button" data-act="copy" data-id="${e.id}">Copy Receipt</button>`;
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
      <div class="mHead"><h3 class="mTitle"></h3>${menu("Options", `<button type="button" data-m="add">Add Another Machine</button><button type="button" data-m="copy">Copy Machine</button><button type="button" data-m="clear">Clear Machine</button><button type="button" class="danger" data-m="remove">Remove Machine</button>`)}</div>
      ${menu("Fill from a photo of the label", '<button type="button" data-m="camera">Take Photo</button><button type="button" data-m="gallery">Choose Photo</button>')}
      <input type="file" class="mCamera" accept="image/*" capture="environment" hidden><input type="file" class="mGallery" accept="image/*" hidden>
      <div class="mPhoto" role="status"></div>
      <div class="two">
        <label>Machine type<select class="mType">${options(TYPES, m.type)}</select></label>
        <label>Make<input class="mMake" value="${esc(m.make)}" placeholder="HP, Dell..."></label>
      </div>
      <label>Model no.<input class="mModel" value="${esc(m.model)}"></label>
      <label>Serial no.<input class="mSerial" value="${esc(m.serial)}"></label>
      <div class="legend">Problem reported by customer *</div>
      <div class="mProblem" role="group" aria-label="Problem reported by customer"></div>
      <div class="legend">Accessories given</div>
      <details class="menu pick"><summary class="mAccName"></summary><div class="menu-list">
        <div class="mAcc"></div>
        <div class="row"><input class="mAccOther" aria-label="Other accessory" placeholder="Other item"><button type="button" class="ghost smallbtn" data-m="addAcc">Add</button></div>
        <button type="button" class="done">Done</button>
      </div></details>
      <details class="fold"><summary>Status and sticker details</summary>
        <label>Status<select class="mStatus">${options(STATUSES.filter(s => !["Estimate Cost", "Delivered"].includes(s) || m.status === s), m.status)}</select></label>
        <p class="small">For Estimate Cost and Delivered, use the Status page after saving.</p>
        <label>Other details on the sticker<textarea class="mDetails" rows="3" placeholder="Filled from the photo">${esc(m.details)}</textarea></label>
      </details>`;
  }
  // Puts a × at the end of every text box; the styles show it only when something is typed.
  function addClearButtons(root) {
    root.querySelectorAll("input:not([type=file]), textarea").forEach(el => {
      const name = el.getAttribute("aria-label") || (el.labels[0] ? el.labels[0].firstChild.textContent : "").replace("*", "").trim();
      const wrap = document.createElement("span"), btn = document.createElement("button");
      wrap.className = "clearable"; btn.type = "button"; btn.className = "clear"; btn.textContent = "×";
      btn.setAttribute("aria-label", "Clear " + name); el.setAttribute("aria-label", name);
      el.placeholder = el.placeholder || " "; // :placeholder-shown needs one
      btn.addEventListener("click", () => { el.value = ""; el.dispatchEvent(new Event("input", { bubbles: true })); el.focus(); });
      el.replaceWith(wrap); wrap.append(el, btn);
    });
  }
  const getAcc = box => JSON.parse(box.dataset.acc || "[]");
  function setAcc(box, acc) {
    box.dataset.acc = JSON.stringify(acc);
    box.querySelector(".mAccName").textContent = acc.join(", ") || "None";
    box.querySelector(".mAcc").innerHTML = [...new Set([...ACCESSORIES, ...acc])].map(a => `<button type="button" class="chip" data-m="acc" data-v="${esc(a)}" aria-pressed="${acc.includes(a)}">${esc(a)}</button>`).join("");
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
    box.problem = window.ITSProblems.mount(box.querySelector(".mProblem"), { type: m.type, value: m.problem });
    addClearButtons(box);
    $("machines").appendChild(box);
    setAcc(box, m.accessories || []);
    renumber();
    return box;
  }
  function readMachine(box) {
    const val = c => box.querySelector(c).value.trim();
    return { type: val(".mType"), make: val(".mMake"), model: val(".mModel"), serial: val(".mSerial"), problem: box.problem.value(), details: val(".mDetails"), accessories: getAcc(box), status: val(".mStatus"), log: JSON.parse(box.dataset.log) };
  }

  $("machines").addEventListener("click", ev => {
    const btn = ev.target.closest("[data-m]"); if (!btn) return;
    const box = btn.closest(".machine");
    if (btn.dataset.m === "add") {
      addMachine().scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (btn.dataset.m === "copy") {
      addMachine({ ...readMachine(box), serial: "", details: "", log: [] }).scrollIntoView({ behavior: "smooth", block: "start" });
    } else if (btn.dataset.m === "clear") {
      if (!confirm(`Clear everything filled in for ${box.querySelector(".mTitle").textContent}?`)) return;
      const { status, log } = readMachine(box); // a saved machine keeps its status history
      box.replaceWith(addMachine({ status, log })); renumber();
    } else if (btn.dataset.m === "remove") {
      if (machineBoxes().length <= 1) { toast("At least one machine is needed."); return; }
      box.remove(); renumber();
    } else if (btn.dataset.m === "camera" || btn.dataset.m === "gallery") {
      box.querySelector(btn.dataset.m === "camera" ? ".mCamera" : ".mGallery").click();
    } else if (btn.dataset.m === "addAcc") {
      const inp = box.querySelector(".mAccOther"); addAcc(box, inp.value.trim()); inp.value = "";
    } else if (btn.dataset.m === "acc") {
      const v = btn.dataset.v, acc = getAcc(box);
      setAcc(box, acc.includes(v) ? acc.filter(a => a !== v) : [...acc, v]);
      [...box.querySelectorAll("[data-v]")].find(b => b.dataset.v === v)?.focus({ preventScroll: true });
    }
  });
  $("machines").addEventListener("change", ev => {
    if (ev.target.matches(".mType")) ev.target.closest(".machine").problem.setType(ev.target.value);
    if (ev.target.matches("[data-code-to]") && ev.target.value) {
      const model = ev.target.dataset.codeTo === "model";
      ev.target.closest(".machine").querySelector(model ? ".mModel" : ".mSerial").value = ev.target.value;
      toast((model ? "Model no." : "Serial no.") + " set to " + ev.target.value);
    }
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
      box.problem.setType(box.querySelector(".mType").value);
      if (found.details) box.querySelector(".mDetails").value = found.details;
      msg.className = "msg " + (filled.length ? "ok" : "err");
      msg.textContent = filled.length ? "Filled from photo — " + filled.join(", ") + (found.serial ? "" : ". Serial no. not found") + (found.fromBarcode ? ". Serial no. was read from the barcode." : ".") + " Please check every letter and number with the photo."
        : "Could not find the details. Take the photo closer, straight and in good light, or type them below.";
      const choices = (to, label, now) => {
        const list = found.codes.filter(c => c !== now).slice(0, 10);
        return list.length ? `<label>${label}${now ? " wrong?" : ""} Choose the correct one<select data-code-to="${to}"><option value="">Choose</option>${options(list)}</select></label>` : "";
      };
      out.insertAdjacentHTML("beforeend", choices("serial", "Serial no.", found.serial) + choices("model", "Model no.", found.model));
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
    if (missing >= 0) { formError(`Please enter the problem reported by customer for Machine ${missing + 1}.`); machineBoxes()[missing].problem.focus(); return; }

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
    ["saveSend", "saveOnly", "cancelEdit", "clearForm", "deleteEdit"].forEach(id => { $(id).disabled = on; });
    $("entryForm").classList.toggle("is-saving", on);
  }
  function showAfterSave(e) {
    $("afterSave").innerHTML = `<div class="card saved" data-entry="${e.id}">
      <h2>✓ Saved: ${esc(e.jobNo)}</h2>
      <div class="menus">${menu("Send Receipt", sendItems(e), "wa")}${menu("Actions", `<button type="button" data-act="new">New Entry</button>${editDelete(e)}`)}</div>
      <details class="fold"><summary>See receipt</summary><pre>${esc(receiptText(e))}</pre></details>
      <p class="small">WhatsApp did not open? <a href="${esc(waFallbackUrl(e))}" target="_blank" rel="noopener">Try this link</a></p>
    </div>`;
    $("entryForm").hidden = true;
    window.scrollTo({ top: 0 });
  }
  function resetForm() {
    editingId = null; editingVersion = null; newId = crypto.randomUUID();
    ["custName", "custMobile", "custAddress", "custEmail", "contactSearch"].forEach(id => { $(id).value = ""; });
    closeSearch(); $("entryForm").querySelectorAll("details").forEach(d => { d.open = false; }); $("machines").innerHTML = ""; $("afterSave").innerHTML = "";
    $("entryForm").hidden = false;
    addMachine();
    clearMsg("formMsg");
    $("cancelEdit").hidden = $("deleteEdit").hidden = true; $("clearForm").hidden = false;
    $("formTitle").textContent = NEW_TITLE; $("formTitle").classList.add("vh"); showMoreCustomer();
  }
  function editEntry(id) {
    const e = findEntry(id); if (!e || saving) return;
    resetForm();
    editingId = id; editingVersion = e.updated_at;
    $("custName").value = e.name; $("custMobile").value = e.mobile; $("custAddress").value = e.address || ""; $("custEmail").value = e.email || "";
    $("machines").innerHTML = ""; e.machines.forEach(m => addMachine({ ...m, log: history(e, m) }));
    $("formTitle").textContent = "Edit " + e.jobNo; $("formTitle").classList.remove("vh"); showMoreCustomer();
    $("cancelEdit").hidden = $("deleteEdit").hidden = false; $("clearForm").hidden = true;
    showTab("new");
  }
  async function deleteEntry(id) {
    const e = findEntry(id); if (!e || saving) return;
    const what = e.machines.length > 1 ? `all ${e.machines.length} machines` : machineName(e.machines[0]);
    if (!confirm(`Delete the complete entry ${e.jobNo}?\n\n${e.name}\n${what}\n\nThis cannot be undone.`)) return;
    try { check(await sb.from("entries").delete().eq("id", id)); }
    catch (err) { toast("Not deleted: " + err.message); return; }
    entryList = entryList.filter(e => e.id !== id);
    // The form or the saved receipt may still show the deleted entry. Leave any other entry being typed alone.
    if (editingId === id || $("afterSave").querySelector(`[data-entry="${id}"]`)) resetForm();
    renderLists();
    toast("Deleted " + e.jobNo);
  }

  /* ---------- Status log: one card per machine ---------- */
  const shortDate = at => at ? new Date(at).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "no date";
  const progress = status => { const at = STATUSES.indexOf(status); return `<ol class="steps">${STATUSES.map((s, n) => `<li data-n="${n + 1}" class="${n < at || status === "Delivered" ? "past" : n === at ? "now" : ""}"${n === at ? ' aria-current="step"' : ""}>${s}</li>`).join("")}</ol>`; };
  const filterOptions = (count, now) => ["All", ...STATUSES].map(s => `<option value="${s}"${s === now ? " selected" : ""}>${s} (${count(s)})</option>`).join("");
  function renderLog() {
    const all = entryList.flatMap(e => e.machines.map((m, i) => ({ e, m, i })));
    const count = s => s === "All" ? all.length : all.filter(x => x.m.status === s).length;
    $("logFilter").innerHTML = filterOptions(count, logStatus);
    const q = $("logSearch").value.trim().toLowerCase();
    const shown = all.filter(({ e, m }) => (logStatus === "All" || m.status === logStatus)
      && (!q || [e.jobNo, e.name, e.mobile, m.type, m.make, m.model, m.serial].join(" ").toLowerCase().includes(q)));
    shown.sort((a, b) => (a.m.status === "Delivered") - (b.m.status === "Delivered")); // machines still in the shop first
    $("logList").innerHTML = shown.map(({ e, m, i }) => { const est = lastEstimate(m); return `
      <article class="card">
        <details class="fold head"><summary><span><span class="top"><span class="job">${esc(e.jobNo)}</span></span><b>${esc(machineName(m))}</b><span class="small">${esc(e.name)}</span></span></summary>
        <p>Mobile: ${esc(e.mobile)}${m.serial ? "<br>Serial: " + esc(m.serial) : ""}</p>
        <p>Problem reported by customer: ${esc(m.problem)}</p>
        <div class="facts">
          ${est.note ? `<div>Diagnosis: ${esc(est.note)}</div>` : ""}
          ${breakup(est).length ? `<div>Estimate breakup:</div>${breakup(est).map(l => `<div class="plain">${esc(l)}</div>`).join("")}` : ""}
          ${est.estimate ? `<div class="cost">Estimate: ${rupees(est.estimate)}</div>` : ""}
          ${est.days ? `<div>Estimated repair time: ${dayText(est.days)}</div>` : ""}
          <div>Status: ${esc(m.status)}</div>
        </div>
        <div class="track">${progress(m.status)}<ol class="history">${history(e, m).map(h => `<li class="${statusClass(h.status)}"><b>${esc(h.status)}${h.estimate ? ": " + rupees(h.estimate) : ""}</b><span>${shortDate(h.at)}</span>${h.note && h !== est ? `<p class="note">${esc(h.note)}</p>` : ""}${h.delivery ? `<button type="button" class="outline smallbtn" data-act="signed" data-id="${e.id}" data-delivery="${esc(h.delivery)}">Signed Receipt</button>` : ""}</li>`).join("")}</ol></div>
        ${paymentFacts(e)}
        </details>
        <div class="menus">
          ${menu(`<span class="vh">Change status: </span>${esc(m.status)}`, STATUSES.map(s => `<button type="button" data-act="status" data-id="${e.id}" data-i="${i}" data-s="${s}" aria-pressed="${s === m.status}">${s}</button>`).join(""), "tag " + statusClass(m.status))}
          ${menu("Actions", `<button type="button" data-act="message" data-id="${e.id}" data-i="${i}">Send Status on WhatsApp</button>${paymentButton(e)}${editDelete(e)}`)}
        </div>
      </article>`; }).join("") || '<p class="small">No machines found.</p>';
  }
  // e is the entry as staff saw it: if another device changed it since, nothing is saved.
  async function saveStatus(e, indexes, status, extra) {
    return saveChange(e, { machines: e.machines.map((x, n) => indexes.includes(n) ? withStatus(x, history(e, x), status, extra) : x) });
  }
  async function saveChange(e, change) {
    const rows = check(await sb.from("entries").update(change).eq("id", e.id).eq("updated_at", e.updated_at).select());
    if (!rows.length) { await refresh(); throw new Error("This entry was changed on another device. Close this, check it and try again."); }
    const saved = fromRow(rows[0]);
    entryList = entryList.map(x => x.id === e.id ? saved : x);
    if ($("afterSave").querySelector(`[data-entry="${e.id}"]`)) resetForm(); // that receipt shows the old status
    renderLists();
    return saved;
  }

  /* ---------- Status messages and hand-over (shown in the pop-up sheet) ---------- */
  const sheet = $("sheet");
  let beforeClose = null; // returns false to keep the sheet open
  const sheetBtn = name => sheet.querySelector(`[data-s-act="${name}"]`);
  function openSheet(html) { sheet.innerHTML = html; if (!sheet.open) sheet.showModal(); sheet.scrollTop = 0; }
  const saveMenu = close => `<div class="menus">${menu("Save", '<button type="button" data-s-act="save">Save Only</button><button type="button" data-s-act="send">Save &amp; Send on WhatsApp</button>', "primary")}<button type="button" class="ghost" data-s-act="close">${close}</button></div>`;
  function sheetMsg(text) { showMsg("sheetMsg", text, false); $("sheetMsg").scrollIntoView({ block: "nearest" }); }
  function sheetBusy(on) { saving = on; sheet.classList.toggle("is-saving", on); sheet.querySelectorAll("button").forEach(b => { b.disabled = on; }); }
  // WhatsApp shows *text* in bold, but only within one line.
  const bold = text => String(text).split("\n").map(l => l.replace(/\*/g, "").trim()).filter(Boolean).map(l => `*${l}*`).join("\n");
  // Kept short on purpose. The status link goes only with the inward receipt.
  function statusText(e, ms, status, now) {
    const lines = ["Job No: " + e.jobNo, "Date: " + e.date];
    ms.forEach(m => {
      const est = now || lastEstimate(m), { estimate, note, days } = est;
      if (ms.length > 1) lines.push("");
      lines.push("Machine: " + (makeModel(m) || m.type));
      if (m.serial) lines.push("Serial No: " + m.serial);
      if (note) lines.push(bold("Diagnosis: " + note));
      if (breakup(est).length) lines.push("Estimate breakup:", ...breakup(est).map(l => "- " + l));
      if (estimate || now) lines.push(bold("Estimate: " + (estimate ? rupees(estimate) : "₹____")));
      if (days) lines.push("Estimated repair time: " + dayText(days));
    });
    if (ms.length > 1) lines.push("");
    lines.push(bold("Status: " + (status === "Estimate Cost" ? "Waiting for your approval" : status)));
    return lines.join("\n");
  }

  function setStatus(id, i, status) {
    const e = findEntry(id), m = e && e.machines[i];
    if (!m || saving || (m.status === status && status !== "Estimate Cost")) return; // an estimate can be revised
    if (editingId === id) { toast("You are editing " + e.jobNo + ". Save or cancel that first."); return; }
    if (status === "Delivered") deliverySheet(e, i); else if (status === "Estimate Cost") estimateSheet(e, i); else messageSheet(e, i, status);
  }
  function estimateSheet(e, i) {
    const m = e.machines[i], current = m.status === "Estimate Cost", { estimate: old, note: oldNote = "", days: oldDays = "", parts: oldParts = [] } = lastEstimate(m);
    const USUAL = ["Spare parts", "Service charge"]; // offered on a new estimate; left out when no amount is typed
    const start = oldParts.length ? oldParts : old ? [{ item: "", amount: old }] : USUAL.map(item => ({ item, amount: "" }));
    const rowHTML = p => `<div class="part"><input class="pItem" aria-label="Item" maxlength="80" autocomplete="off" placeholder="Item" value="${esc(p.item)}"><input class="pAmount" aria-label="Amount in rupees" inputmode="decimal" autocomplete="off" placeholder="₹" value="${esc(p.amount)}"><button type="button" class="ghost" data-s-act="removeRow" aria-label="Remove item">×</button></div>`;
    openSheet(`<h2 id="sheetTitle">Estimate Cost</h2>
      <p><b>${esc(e.name)}</b> · ${esc(e.jobNo)}<br>${esc(machineName(m))}<br>Problem reported by customer: ${esc(m.problem)}</p>
      <label class="strong">Diagnosis<textarea id="estNote" rows="2" maxlength="1000" placeholder="What did you find?">${esc(oldNote)}</textarea></label>
      <div class="legend strong">Estimate breakup *</div>
      <div id="estRows">${start.map(rowHTML).join("")}</div>
      <button type="button" class="outline smallbtn" data-s-act="addRow">+ Add Item</button>
      <p class="price" role="status">Total: <span id="estTotal"></span></p>
      <label class="strong">Estimated days to repair<input id="estDays" inputmode="numeric" autocomplete="off" maxlength="3" placeholder="3" value="${esc(oldDays)}"></label>
      <details class="fold"><summary>See or change the message</summary><textarea id="sheetText" rows="11" aria-label="Message to customer"></textarea></details>
      <div id="sheetMsg" class="msg" role="alert"></div>
      ${saveMenu("Cancel")}`);
    const rows = () => [...$("estRows").children].map(row => ({ item: row.querySelector(".pItem").value.trim(), amount: readAmount(row.querySelector(".pAmount").value), row }));
    const filled = () => rows().filter(r => r.amount);
    const price = () => round2(filled().reduce((t, r) => t + r.amount, 0));
    // One amount without a name is just a total, so there is no breakup to show.
    const parts = () => filled().some(r => r.item) ? filled().map(({ item, amount }) => ({ item: item || "Other", amount })) : [];
    const state = () => JSON.stringify([rows().map(r => [r.item, r.amount]), $("estNote").value.trim(), $("estDays").value.trim()]);
    const note = () => $("estNote").value.trim();
    const days = () => { const v = $("estDays").value.replace(/days?|\s/gi, ""); return /^\d{1,3}$/.test(v) && Number(v) ? Number(v) : ""; };
    const flat = s => s.replace(/\*/g, "").replace(/\s+/g, " ").trim();
    let written = "";
    const fill = () => { if ($("sheetText").value === written) $("sheetText").value = written = statusText(e, [m], "Estimate Cost", { estimate: price(), parts: parts(), note: note(), days: days() }); }; // keeps a message staff changed
    const changed = () => { $("estTotal").textContent = rupees(price()); fill(); clearMsg("sheetMsg"); };
    changed(); written = $("sheetText").value;
    const opened = state();
    $("estRows").oninput = $("estNote").oninput = $("estDays").oninput = changed;
    sheetBtn("addRow").onclick = () => { $("estRows").insertAdjacentHTML("beforeend", rowHTML({ item: "", amount: "" })); $("estRows").lastElementChild.querySelector(".pItem").focus(); };
    $("estRows").onclick = ev => { const b = ev.target.closest('[data-s-act="removeRow"]'); if (b) { b.closest(".part").remove(); changed(); } };
    const go = async send => {
      if (saving) return;
      const cost = price(), text = $("sheetText").value;
      const wrong = rows().find(r => r.amount === 0 || (r.amount === "" && r.item && !USUAL.includes(r.item))) || (parts().length && rows().find(r => r.amount && !r.item));
      if (wrong) { const noName = wrong.amount && !wrong.item; sheetMsg(noName ? "Please enter the item name for " + rupees(wrong.amount) + "." : `Please enter the amount${wrong.item ? " for " + wrong.item : ""} in numbers, like 1500.`); wrong.row.querySelector(noName ? ".pItem" : ".pAmount").focus(); return; }
      if (!cost) { sheetMsg("Please enter the amount in numbers, like 1500."); $("estRows").querySelector(".pAmount")?.focus(); return; }
      if ($("estDays").value.trim() && !days()) { sheetMsg("Please enter the days in numbers, like 3."); $("estDays").focus(); return; }
      if (send && text !== written && !text.replace(/,/g, "").includes(String(cost))) { sheetMsg(`Your message does not have the price ${rupees(cost)}. Please check it.`); $("sheetText").closest("details").open = true; return; }
      if (send && text !== written && !flat(text).includes(flat(note()))) { sheetMsg("You changed the message, so it does not have the full diagnosis. Please add it there."); $("sheetText").closest("details").open = true; return; }
      const tab = send ? holdTab() : null;
      if (!current || cost !== old || note() !== oldNote || days() !== oldDays || JSON.stringify(parts()) !== JSON.stringify(oldParts)) {
        sheetBusy(true);
        try { await saveStatus(e, [i], "Estimate Cost", { estimate: cost, ...(parts().length && { parts: parts() }), note: note(), ...(days() && { days: days() }) }); }
        catch (err) { if (tab) tab.close(); sheetBusy(false); sheetMsg("Estimate not saved: " + err.message); return; }
        sheetBusy(false);
      }
      sheet.close();
      toast(`✓ ${e.jobNo}: Estimate ${rupees(cost)}`);
      if (send) openWhatsApp(e, tab, text);
    };
    sheetBtn("send").onclick = () => go(true);
    sheetBtn("save").onclick = () => go(false);
    beforeClose = () => state() === opened || confirm("Close without saving? What you typed will be lost.");
  }
  function messageSheet(e, i, status) {
    const m = e.machines[i], change = status !== m.status;
    openSheet(`<h2 id="sheetTitle" tabindex="-1" autofocus>${change ? "Change to" : "Status:"} ${esc(status)}</h2>
      <p><b>${esc(e.name)}</b> · ${esc(e.jobNo)}<br>${esc(machineName(m))}</p>
      <details class="fold"><summary>See or change the message</summary><textarea id="sheetText" rows="9" aria-label="Message to customer">${esc(statusText(e, [m], status))}</textarea></details>
      <div id="sheetMsg" class="msg" role="alert"></div>
      ${change ? saveMenu("Cancel") : '<div class="menus"><button type="button" class="wa" data-s-act="send">Send on WhatsApp</button><button type="button" class="ghost" data-s-act="close">Close</button></div>'}`);
    const go = async send => {
      if (saving) return;
      const text = $("sheetText").value, tab = send && change ? holdTab() : null;
      if (change) {
        sheetBusy(true);
        try { await saveStatus(e, [i], status); }
        catch (err) { if (tab) tab.close(); sheetBusy(false); sheetMsg("Status not changed: " + err.message); return; }
        sheetBusy(false);
      }
      sheet.close();
      if (change) toast(`✓ ${e.jobNo}: ${status}`);
      if (send) openWhatsApp(e, tab, text);
    };
    sheetBtn("send").onclick = () => go(true);
    if (change) sheetBtn("save").onclick = () => go(false);
    beforeClose = null;
  }

  /* ---------- Payment ---------- */
  const paymentText = e => {
    const { list, total, balance } = account(e);
    return ["Job No: " + e.jobNo, "Date: " + e.date, ...(total ? ["Estimate: " + rupees(total)] : []), "Payment:", ...list.map(p => "- " + paymentLine(p)), ...(balance === null ? [] : [bold(balanceText(balance))]), "Thank you!"].join("\n");
  };
  function paymentSheet(e) {
    const now = account(e);
    let mode = "";
    openSheet(`<h2 id="sheetTitle" tabindex="-1" autofocus>Payment: ${esc(e.jobNo)}</h2>
      <p><b>${esc(e.name)}</b><br>${e.machines.map(m => esc(machineName(m))).join("<br>")}</p>
      <div class="facts"><div>Estimate: ${now.total ? rupees(now.total) : "not added yet"}</div>${now.list.length && now.balance !== null ? `<div>${balanceText(now.balance)}</div>` : ""}</div>
      ${now.list.map(p => `<div class="plain">${esc(paymentLine(p))}</div>`).join("")}
      ${now.list.length ? menu("Saved payments", `<button type="button" data-s-act="resend">Send Payment Details on WhatsApp</button>${now.list.map(p => `<button type="button" class="danger" data-remove="${esc(p.id)}">Remove: ${esc(paymentLine(p))}</button>`).join("")}`) + "<h3>Add another payment</h3>" : ""}
      <label>How was it received? *<select id="payMode"><option value="">Choose</option>${options(PAY_MODES)}</select></label>
      <p class="small" id="payHint" hidden>Credit means the customer will pay later. When the money comes, add it here as UPI, Cash or Bank.</p>
      <div class="two"><label id="payAmountBox">Received (₹) *<input id="payAmount" inputmode="decimal" autocomplete="off" placeholder="1500"></label>
      <label>Discount (₹)<input id="payDiscount" inputmode="decimal" autocomplete="off" placeholder="0"></label></div>
      <label><span id="payDateName">Payment date</span> *<input id="payDate" type="date" max="${today()}" value="${today()}"></label>
      <p class="strong" id="payLeft" role="status"></p>
      <div id="sheetMsg" class="msg" role="alert"></div>
      ${saveMenu("Close")}`);
    const amount = () => mode === "Credit" ? "" : readAmount($("payAmount").value), discount = () => readAmount($("payDiscount").value);
    const left = () => { $("payLeft").textContent = now.balance === null ? "" : "After this: " + balanceText(round2(now.balance - (amount() || 0) - (discount() || 0))); clearMsg("sheetMsg"); };
    left();
    $("payAmount").oninput = $("payDiscount").oninput = left;
    $("payMode").onchange = () => {
      mode = $("payMode").value;
      $("payAmountBox").hidden = mode === "Credit"; $("payHint").hidden = mode !== "Credit";
      $("payDateName").textContent = mode === "Credit" ? "Date" : "Payment date";
      left();
    };
    const store = async payments => {
      sheetBusy(true);
      try { return await saveChange(e, { payments }); }
      catch (err) { sheetMsg("Payment not saved: " + err.message); return null; }
      finally { sheetBusy(false); }
    };
    const go = async send => {
      if (saving) return;
      if (!mode) { sheetMsg("Please choose UPI, Cash, Bank or Credit."); $("payMode").focus(); return; }
      if (mode !== "Credit" && !amount()) { sheetMsg("Please enter the amount received in numbers, like 1500."); $("payAmount").focus(); return; }
      if (discount() === 0 && !/^[₹\s0.]+$/.test($("payDiscount").value)) { sheetMsg("Please enter the discount in numbers, like 100."); $("payDiscount").focus(); return; }
      const date = $("payDate").value;
      if (!date || date > today()) { sheetMsg("Please choose the payment date. It cannot be after today."); $("payDate").focus(); return; }
      const tab = send ? holdTab() : null;
      const saved = await store([...now.list, { id: crypto.randomUUID(), mode, amount: amount() || 0, discount: discount() || 0, date }]);
      if (!saved) { if (tab) tab.close(); return; }
      sheet.close();
      toast(`✓ ${e.jobNo}: Payment saved`);
      if (send) openWhatsApp(saved, tab, paymentText(saved));
    };
    sheetBtn("send").onclick = () => go(true);
    sheetBtn("save").onclick = () => go(false);
    if (sheetBtn("resend")) sheetBtn("resend").onclick = () => openWhatsApp(e, null, paymentText(e));
    sheet.querySelectorAll("[data-remove]").forEach(b => { b.onclick = async () => {
      const p = now.list.find(x => x.id === b.dataset.remove);
      if (saving || !confirm(`Remove this payment?\n\n${paymentLine(p)}`)) return;
      const saved = await store(now.list.filter(x => x !== p));
      if (saved) { paymentSheet(saved); toast("Payment removed"); }
    }; });
    beforeClose = () => !($("payAmount").value.trim() || $("payDiscount").value.trim()) || confirm("Close without saving? What you typed will be lost.");
  }
  function openPayment(id) {
    const e = findEntry(id); if (!e || saving) return;
    if (editingId === id) { toast("You are editing " + e.jobNo + ". Save or cancel that first."); return; }
    paymentSheet(e);
  }

  function deliverySheet(e, i) {
    const open = e.machines.map((m, n) => ({ m, n })).filter(x => x.m.status !== "Delivered");
    openSheet(`<h2 id="sheetTitle" tabindex="-1" autofocus>Deliver ${esc(e.jobNo)}</h2>
      <p><b>${esc(e.name)}</b>${open.length > 1 ? "" : "<br>" + esc(machineName(e.machines[i]))}</p>
      ${open.length > 1 ? `<div class="legend">Machines being handed over</div>${open.map(x => `<label class="tick"><input type="checkbox" value="${x.n}"${x.n === i ? " checked" : ""}>${esc(machineName(x.m))}${x.m.serial ? " (" + esc(x.m.serial) + ")" : ""}</label>`).join("")}` : ""}
      ${menu("Add photo (optional)", '<button type="button" data-s-act="camera">Take Photo</button><button type="button" data-s-act="gallery">Choose Photo</button>')}
      <input type="file" id="dCamera" accept="image/*" capture="environment" hidden><input type="file" id="dGallery" accept="image/*" hidden>
      <div id="dPhoto" class="mPhoto"></div>
      <label>Name of person receiving *<input id="dName" autocomplete="off" value="${esc(e.name)}"></label>
      <div class="legend">Signature * <span class="small">(sign with a finger)</span></div>
      <canvas id="dSign" class="sign" role="img" aria-label="Signature box. Sign here with a finger."></canvas>
      <button type="button" class="ghost smallbtn" data-s-act="clear">Clear Signature</button>
      <div id="sheetMsg" class="msg" role="alert"></div>
      ${saveMenu("Cancel")}`);
    const pad = window.ITSDelivery.signaturePad($("dSign"));
    let photo = Promise.resolve(""), hasPhoto = false;
    beforeClose = () => (pad.isEmpty() && !hasPhoto) || confirm("Close without saving? The photo and signature will be lost.");
    sheetBtn("clear").onclick = () => pad.clear();
    sheetBtn("camera").onclick = () => $("dCamera").click();
    sheetBtn("gallery").onclick = () => $("dGallery").click();
    $("dCamera").onchange = $("dGallery").onchange = async ev => {
      const file = ev.target.files[0]; ev.target.value = "";
      if (!file) return;
      const box = $("dPhoto"), mine = photo = window.ITSDelivery.compressPhoto(file);
      box.innerHTML = '<div class="msg info">Preparing the photo…</div>';
      try {
        const url = await mine;
        if (mine !== photo) return; // another photo was chosen meanwhile
        hasPhoto = true;
        box.innerHTML = `<img src="${url}" alt="Photo for the receipt"><button type="button" class="ghost smallbtn">Remove Photo</button>`;
        box.querySelector("button").onclick = () => { photo = Promise.resolve(""); hasPhoto = false; box.innerHTML = ""; };
      } catch (err) {
        if (mine !== photo) return;
        photo = Promise.resolve(""); hasPhoto = false;
        box.innerHTML = `<div class="msg err">${esc(err.message)}</div>`;
      }
    };
    const go = async send => {
      if (saving) return;
      const indexes = open.length > 1 ? [...sheet.querySelectorAll(".tick input:checked")].map(b => Number(b.value)) : [i];
      const receiver = $("dName").value.trim();
      if (!indexes.length) { sheetMsg("Please tick at least one machine."); return; }
      if (!receiver) { sheetMsg("Please enter the receiver's name."); $("dName").focus(); return; }
      if (pad.isEmpty()) { sheetMsg("Please take the receiver's signature."); return; }
      sheetBusy(true); clearMsg("sheetMsg");
      let tab = null, row, made, stored = false;
      try {
        row = {
          id: crypto.randomUUID(), entry_id: e.id, receiver, signature: pad.toDataURL(), photo: await photo, signed_at: new Date().toISOString(),
          receipt: { jobNo: e.jobNo, customer: e.name, mobile: e.mobile, machines: indexes.map(n => e.machines[n]).map(({ type, make, model, serial, problem, accessories }) => ({ type, make, model, serial, problem, accessories })) }
        };
        made = await receiptFile(row);
        if (send && !canShare(made)) { await copyImage(made); tab = holdTab(); } // copying only works before the new tab takes over
        check(await sb.from("deliveries").insert(row)); stored = true;
        await saveStatus(e, indexes, "Delivered", { delivery: row.id });
      } catch (err) {
        if (tab) tab.close();
        if (stored) await sb.from("deliveries").delete().eq("id", row.id); // the job was not marked delivered, so drop its receipt
        sheetBusy(false); sheetMsg("Not saved: " + err.message); return;
      }
      sheetBusy(false);
      signedSheet(e, row, made, true);
      if (send) sendSigned(e, row, made, tab, true);
    };
    sheetBtn("send").onclick = () => go(true);
    sheetBtn("save").onclick = () => go(false);
  }

  /* ---------- Signed receipt ----------
     WhatsApp links can carry text only. So phones share the receipt picture through the share menu, and on
     computers the picture is copied, ready to paste into the customer's chat. */
  async function receiptFile(row) {
    const blob = await window.ITSDelivery.renderReceipt({ ...row.receipt, receiver: row.receiver, signedAt: row.signed_at, signature: row.signature, photo: row.photo });
    return new File([blob], `Receipt-${row.receipt.jobNo}.jpg`, { type: "image/jpeg" });
  }
  const deliveredText = (e, row) => {
    const now = findEntry(e.id) || e, ms = now.machines.filter(m => (m.log || []).some(h => h.delivery === row.id));
    return statusText(now, ms.length ? ms : row.receipt.machines, "Delivered");
  };
  const canShare = file => isPhone && !!navigator.canShare && navigator.canShare({ files: [file] });
  function downloadFile(file) {
    const a = document.createElement("a"), url = URL.createObjectURL(file);
    a.href = url; a.download = file.name; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
  let copied = false;
  async function copyImage(file) {
    copied = false;
    try {
      const png = createImageBitmap(file).then(img => {
        const c = document.createElement("canvas"); c.width = img.width; c.height = img.height;
        c.getContext("2d").drawImage(img, 0, 0);
        return new Promise(ok => c.toBlob(ok, "image/png"));
      });
      await navigator.clipboard.write([new ClipboardItem({ "image/png": png })]);
      copied = true;
    } catch { downloadFile(file); }
  }
  async function sendSigned(e, row, file, tab, ready) {
    const text = deliveredText(e, row);
    if (canShare(file)) {
      try { await navigator.share({ files: [file], text }); }
      catch (err) { if (err.name !== "AbortError") showMsg("sheetMsg", "Open Receipt Options and choose Send Signed Receipt.", false); }
      return;
    }
    if (!ready) await copyImage(file);
    showMsg("sheetMsg", copied ? "Receipt picture copied. In the WhatsApp chat, paste it (Ctrl + V) and press Send." : "Receipt picture downloaded. In the WhatsApp chat, attach it and press Send.", true);
    openWhatsApp(e, tab, text);
  }
  function signedSheet(e, row, file, fresh) {
    const url = URL.createObjectURL(file);
    beforeClose = null;
    openSheet(`<h2 id="sheetTitle" tabindex="-1" autofocus>${fresh ? "✓ Delivered: " : "Signed Receipt: "}${esc(e.jobNo)}</h2>
      <div id="sheetMsg" class="msg" role="status"></div>
      <div class="menus">${menu("Receipt Options", `<button type="button" data-s-act="send">Send Signed Receipt on WhatsApp</button>${canShare(file) ? `<button type="button" data-s-act="chat">Send Only a Message to ${esc(e.name)}</button>` : ""}${fresh ? '<button type="button" data-s-act="pay">Add Payment</button>' : ""}<button type="button" data-s-act="download">Download Receipt</button>`, "wa")}<button type="button" class="ghost" data-s-act="close">Close</button></div>
      ${canShare(file) ? `<p class="small">To send it, choose WhatsApp, then ${esc(e.name)}.</p>` : ""}
      <img class="receipt" src="${url}" alt="Signed receipt for ${esc(e.jobNo)}">`);
    sheet.querySelector(".receipt").onload = () => URL.revokeObjectURL(url);
    sheetBtn("send").onclick = () => sendSigned(e, row, file);
    if (sheetBtn("chat")) sheetBtn("chat").onclick = () => openWhatsApp(e, null, deliveredText(e, row));
    if (fresh) sheetBtn("pay").onclick = () => openPayment(e.id);
    sheetBtn("download").onclick = () => downloadFile(file);
  }
  async function viewSigned(id, deliveryId) {
    const e = findEntry(id); if (!e || saving) return;
    toast("Opening the signed receipt…");
    try {
      const rows = check(await sb.from("deliveries").select("*").eq("id", deliveryId));
      if (!rows.length) throw new Error("It was not found.");
      signedSheet(e, rows[0], await receiptFile(rows[0]), false);
    } catch (err) { toast("Could not open the signed receipt: " + err.message); }
  }
  function closeSheet() { if (!saving && (!beforeClose || beforeClose())) sheet.close(); }
  sheet.addEventListener("click", ev => { if (ev.target.closest('[data-s-act="close"]')) closeSheet(); });
  sheet.addEventListener("cancel", ev => { ev.preventDefault(); const m = sheet.querySelector("details.menu[open]"); if (m) m.open = false; else closeSheet(); }); // Esc or the phone's Back button
  sheet.addEventListener("close", () => { if (!sheet.open) sheet.innerHTML = ""; }); // it may have been opened again already
  const renderLists = () => { renderEntries(); renderLog(); renderReport(); };

  /* ---------- Entry list ---------- */
  function entryStatus(e) {
    const all = (...s) => e.machines.every(m => s.includes(m.status));
    if (all("Delivered")) return "Delivered";
    if (all("Ready", "Delivered")) return "Ready";
    if (e.machines.some(m => m.status === "In Progress" || m.status === "Ready")) return "In Progress";
    if (e.machines.some(m => m.status === "Estimate Cost")) return "Estimate Cost";
    return "Received";
  }
  function renderEntries() {
    const q = $("entrySearch").value.trim().toLowerCase(), list = entries();
    $("entryFilter").innerHTML = filterOptions(s => s === "All" ? list.length : list.filter(e => entryStatus(e) === s).length, filterStatus);
    const shown = list.filter(e => {
      if (filterStatus !== "All" && entryStatus(e) !== filterStatus) return false;
      return !q || [e.jobNo, e.name, e.mobile, ...e.machines.flatMap(m => [m.type, m.make, m.model, m.serial])].join(" ").toLowerCase().includes(q);
    });
    $("entryList").innerHTML = shown.length ? shown.map(e => `
      <article class="card">
        <details class="fold head"><summary><span><span class="top"><span class="job">${esc(e.jobNo)}</span>${statusTag(entryStatus(e))}</span><b>${esc(e.name)}</b><span class="small">${esc(e.date)}</span></span></summary>
        <p>Mobile: ${esc(e.mobile)}</p>
        ${e.machines.map((m, i) => `<div class="entry-machine">
          <b>${i + 1}. ${esc(machineName(m))}</b>${e.machines.length > 1 ? "<br>" + statusTag(m.status) : ""}
          ${m.serial ? `<div>Serial: ${esc(m.serial)}</div>` : ""}
          <div>${esc(m.problem)}</div>
          ${m.details ? `<details><summary>Sticker details</summary><pre>${esc(m.details)}</pre></details>` : ""}
          ${m.accessories && m.accessories.length ? `<div class="small">Accessories: ${esc(m.accessories.join(", "))}</div>` : ""}
        </div>`).join("")}
        ${paymentFacts(e)}
        </details>
        <div class="menus">${menu("Send Receipt", sendItems(e), "wa")}${menu("Actions", paymentButton(e) + editDelete(e))}</div>
      </article>`).join("") : '<p class="small">No entries found.</p>';
  }

  /* ---------- Reports (assets/js/reports.js makes the files) ---------- */
  const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" }); // 2026-12-31
  function currentReport() {
    const from = $("rFrom").value, to = $("rTo").value, client = $("rClient").value.trim().toLowerCase(), serial = $("rSerial").value.trim().toLowerCase();
    const status = $("rStatus").value, type = $("rType").value, digits = client.replace(/\D/g, "");
    const rows = entries().flatMap(e => e.machines.map(m => {
      const est = lastEstimate(m), { estimate, note, days } = est, paid = account(e);
      return { job: e.job_no, jobNo: e.jobNo, iso: e.entry_date, date: e.date, client: e.name, mobile: e.mobile, clientKey: last10(e.mobile), type: m.type, makeModel: makeModel(m), make: m.make || "", serial: m.serial || "", problem: m.problem, diagnosis: note || "", estimate: Number(estimate) || 0, days: days || "", status: m.status, breakup: breakup(est).join("\n"),
        received: paid.received, discount: paid.discount, balance: paid.list.length ? paid.balance : null, payment: [...paid.list.map(paymentLine), paid.list.length ? balanceText(paid.balance) : ""].filter(Boolean).join("\n") };
    })).filter(r => (!from || r.iso >= from) && (!to || r.iso <= to) && (!status || r.status === status) && (!type || r.type === type)
      && (!client || r.client.toLowerCase().includes(client) || (/^[\d\s+-]+$/.test(client) && digits && r.mobile.replace(/\D/g, "").includes(digits)))
      && (!serial || r.serial.toLowerCase().includes(serial)));
    const day = iso => iso ? fromRow({ job_no: 0, entry_date: iso }).date : "";
    const filters = [
      from && from === to ? "Date: " + day(from) : from && to ? `Date: ${day(from)} to ${day(to)}` : from ? "From " + day(from) : to ? "Up to " + day(to) : "All dates",
      client && "Client: " + $("rClient").value.trim(), serial && "Serial no.: " + $("rSerial").value.trim(), status && "Status: " + status, type && "Type: " + type
    ].filter(Boolean).join(" | ");
    return window.ITSReports.build(rows, $("rBy").value, filters);
  }
  function renderReport() {
    const report = currentReport(), { count, jobs, estimate, received } = report.total;
    const on = ["rClient", "rSerial", "rStatus", "rType"].filter(id => $(id).value.trim()).length;
    $("rMore").textContent = "More filters" + (on ? ` (${on} on)` : "");
    $("rSummary").textContent = count ? `${count} ${count === 1 ? "machine" : "machines"}, ${jobs} ${jobs === 1 ? "job" : "jobs"}. Total estimate ${rupees(estimate)}. Received ${rupees(received)}` : "No machines match these filters.";
    $("rDownload").hidden = !count;
    $("rTable").innerHTML = window.ITSReports.html(report, esc);
  }
  let preparing = false;
  async function downloadReport(kind) {
    if (preparing) return;
    preparing = true; $("rDownloadName").textContent = "Preparing…"; clearMsg("rMsg");
    try { downloadFile(await window.ITSReports[kind](currentReport(), { name: cfg.business.name, address: cfg.business.address, phone: cfg.business.phoneDisplay, day: today() })); }
    catch (err) { showMsg("rMsg", "The report could not be made: " + err.message, false); }
    finally { preparing = false; $("rDownloadName").textContent = "Download"; }
  }
  $("rBy").innerHTML = Object.entries(window.ITSReports.GROUPS).map(([key, g]) => `<option value="${key}">${g.label}</option>`).join("");
  $("rStatus").innerHTML = '<option value="">All</option>' + options(STATUSES);
  $("rType").innerHTML = '<option value="">All</option>' + options(TYPES);
  $("reportForm").addEventListener("input", renderReport);
  $("reportForm").addEventListener("submit", ev => ev.preventDefault());
  $("reportForm").addEventListener("reset", () => setTimeout(renderReport));
  $("rPdf").addEventListener("click", () => downloadReport("pdf"));
  $("rExcel").addEventListener("click", () => downloadReport("excel"));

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

  const phoneContacts = !!(navigator.contacts && navigator.contacts.select);
  let browsing = false; // showing the whole saved list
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
    closeSearch(); $("contactSearch").value = c.name; $("oldCustomer").open = false; showMoreCustomer();
  }
  function closeSearch() { browsing = false; $("searchResults").innerHTML = ""; $("searchResults").classList.remove("browse"); }
  function showMoreCustomer() { $("moreCustomer").textContent = "Address and email" + ($("custAddress").value.trim() || $("custEmail").value.trim() ? ": added ✓" : ""); }
  // Android Chrome can open the phone's own contact list. iPhone and computers can't, so they get the saved list.
  async function chooseContact() {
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
        hits = numbers; $("oldCustomer").open = true;
        $("searchResults").innerHTML = '<p class="msg info">This contact has more than one number. Tap the one to use:</p>' + hits.map(hitButton).join("");
      }
      if (!tels.length) toast("This contact has no phone number. Please type it.");
    } catch (err) { toast("Could not open contacts: " + err.message); }
  }
  $("pickContact").hidden = !phoneContacts;
  $("pickContact").addEventListener("click", chooseContact);
  $("oldCustomer").addEventListener("toggle", () => { if ($("oldCustomer").open && !phoneContacts) { browsing = true; $("contactSearch").value = ""; renderHits(); } });
  $("custAddress").addEventListener("input", showMoreCustomer);
  $("custEmail").addEventListener("input", showMoreCustomer);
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
    else if (btn.dataset.act === "message") { const e = findEntry(id), i = Number(btn.dataset.i); if (e && !saving) { if (e.machines[i].status === "Estimate Cost") setStatus(id, i, "Estimate Cost"); else messageSheet(e, i, e.machines[i].status); } }
    else if (btn.dataset.act === "signed") viewSigned(id, btn.dataset.delivery);
    else if (btn.dataset.act === "payment") openPayment(id);
    else if (btn.dataset.act === "new") showTab("new");
    else if (btn.dataset.act === "contacts") showTab("contacts");
    else if (btn.dataset.act === "copy") copyReceipt(id);
    else if (btn.dataset.act === "edit") editEntry(id);
    else if (btn.dataset.act === "delete") deleteEntry(id);
  });
  $("entryFilter").addEventListener("change", ev => { filterStatus = ev.target.value; renderEntries(); });
  $("tabs").addEventListener("click", ev => { const b = ev.target.closest("[data-tab]"); if (b) showTab(b.dataset.tab); });
  $("logFilter").addEventListener("change", ev => { logStatus = ev.target.value; renderLog(); });
  $("logSearch").addEventListener("input", renderLog);
  $("entrySearch").addEventListener("input", renderEntries);
  $("entryForm").addEventListener("submit", ev => ev.preventDefault());
  $("saveSend").addEventListener("click", () => saveEntry(true));
  $("saveOnly").addEventListener("click", () => saveEntry(false));
  $("cancelEdit").addEventListener("click", () => { resetForm(); window.scrollTo({ top: 0, behavior: "smooth" }); });
  $("clearForm").addEventListener("click", () => { if (confirm("Clear everything on this form?")) { resetForm(); window.scrollTo({ top: 0, behavior: "smooth" }); } });
  $("deleteEdit").addEventListener("click", () => deleteEntry(editingId));
  $("importBtn").addEventListener("click", importContacts);
  // Pick up changes made on other devices when coming back to this page.
  document.addEventListener("visibilitychange", () => { if (!document.hidden && !$("appView").hidden) { refresh().catch(() => {}); updateApp().catch(() => {}); } });
  // A page left open on a phone keeps running the old app, so load the new one when it is published.
  async function updateApp() {
    const page = await (await fetch(location.pathname, { cache: "no-store" })).text(), latest = (page.match(/logger\.js\?v=(\d+)/) || [])[1];
    if (!latest || latest === VERSION) return;
    const typed = [...$("entryForm").querySelectorAll("input:not([type=file]), textarea")].some(el => el.value.trim()) || machineBoxes().some(b => b.problem.value() || getAcc(b).length);
    if (saving || readingPhoto || editingId || sheet.open || typed) toast("A new version of this app is ready. Save your work, then refresh the page.");
    else location.reload();
  }

  /* ---------- Sign in ---------- */
  const show = id => {
    ["bootView", "authView", "appView"].forEach(v => { $(v).hidden = v !== id; });
    $("tabs").hidden = id !== "appView";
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

  addClearButtons($("entryForm"));
  addMachine();
  sb.auth.getSession().then(({ data }) => { if (data.session) start(); else show("authView"); });
})();
