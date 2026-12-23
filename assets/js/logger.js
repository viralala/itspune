/* I T Solutions — Device Logger (staff app)
   Data lives in Supabase: table device_logs (+ device_events history), private bucket device-photos. */
(() => {
  const cfg = window.ITS_CONFIG;
  const BIZ = cfg.business;
  const BUCKET = "device-photos";
  const sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = v => (v === null || v === undefined || v === "") ? "—" : "₹" + Number(v).toLocaleString("en-IN");
  const fmtDate = d => d ? new Date(d).toLocaleString("en-IN", { day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }) : "—";
  const fmtDay = d => d ? new Date(d + (String(d).length === 10 ? "T00:00:00" : "")).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" }) : "—";
  const isTouch = window.matchMedia("(pointer: coarse)").matches;
  const trackUrl = lot => `${location.origin}${location.pathname.replace(/logger(\.html)?$/, "")}track?lot=${encodeURIComponent(lot)}`;

  const STATUS = {
    received: "Received", diagnosing: "Diagnosing", awaiting_approval: "Awaiting approval",
    waiting_parts: "Waiting for parts", repairing: "Repairing", ready: "Ready for pickup",
    delivered: "Delivered", cancelled: "Cancelled"
  };
  const ACTIVE = ["received", "diagnosing", "awaiting_approval", "waiting_parts", "repairing", "ready"];
  const ICON = { Laptop: "💻", Desktop: "🖥️", Printer: "🖨️", Plotter: "📐", Scanner: "📠", "Barcode Printer": "🏷️", Monitor: "🖥️", UPS: "🔋", Other: "🔧" };

  let me = { email: "", owner: false };

  /* ---------------- UI helpers ---------------- */
  const toast = (msg, err = false) => {
    const t = $("#toast");
    t.textContent = msg; t.classList.toggle("err", err); t.classList.add("on");
    clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove("on"), 3200);
  };
  const show = id => ["bootView", "authView", "pendingView", "appView"].forEach(v => ($("#" + v).hidden = v !== id));
  const openModal = m => { m.classList.add("on"); m.setAttribute("aria-hidden", "false"); };
  const closeModal = m => { m.classList.remove("on"); m.setAttribute("aria-hidden", "true"); if (m.id === "camModal") stopCam(); };
  $$(".modal").forEach(m => {
    m.addEventListener("click", e => { if (e.target === m || e.target.closest("[data-close]")) closeModal(m); });
  });
  const openDrawer = () => { $("#drawer").classList.add("on"); $("#scrim").classList.add("on"); $("#drawer").setAttribute("aria-hidden", "false"); };
  const closeDrawer = () => { $("#drawer").classList.remove("on"); $("#scrim").classList.remove("on"); $("#drawer").setAttribute("aria-hidden", "true"); };
  $("#scrim").addEventListener("click", closeDrawer);
  $("#drawer [data-close]").addEventListener("click", closeDrawer);
  document.addEventListener("keydown", e => {
    if (e.key !== "Escape") return;
    if ($("#lightbox").classList.contains("on")) return $("#lightbox").classList.remove("on");
    const m = $(".modal.on"); if (m) return closeModal(m);
    closeDrawer();
  });
  const lightbox = src => { $("#lightbox img").src = src; $("#lightbox").classList.add("on"); };
  $("#lightbox").addEventListener("click", () => $("#lightbox").classList.remove("on"));

  const waNumber = phone => {
    let d = String(phone || "").replace(/\D/g, "");
    if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
    if (d.length === 10) d = "91" + d;
    return d;
  };
  const deviceName = r => [r.brand, r.model].filter(Boolean).join(" ") || r.device_type;
  const waLink = (r, kind, receiptUrl) => {
    const first = (r.customer_name || "").split(" ")[0];
    const dev = `${r.device_type}${r.brand || r.model ? " (" + deviceName(r) + ")" : ""}`;
    const due = Number(r.final_cost ?? r.estimated_cost ?? 0) - Number(r.advance_paid || 0);
    let text;
    if (kind === "ready") {
      text = `Hello ${first}, your ${dev} is ready for pickup at ${BIZ.name}.\n\nLot number: ${r.lot_number}` +
        (due > 0 ? `\nAmount due: ₹${due.toLocaleString("en-IN")}` : "") +
        `\n\nPlease visit us ${BIZ.hours} with your slip or lot number.\n${BIZ.address}\nPh: ${BIZ.phoneDisplay}`;
    } else if (kind === "status") {
      text = `Hello ${first}, update on your ${dev} at ${BIZ.name}.\n\nLot number: ${r.lot_number}\nStatus: ${STATUS[r.status]}\n\nTrack anytime: ${trackUrl(r.lot_number)}\nPh: ${BIZ.phoneDisplay}`;
    } else {
      text = `Hello ${first}, thank you for choosing ${BIZ.name}, Pune.\n\nWe have received your ${dev}.\nLot number: *${r.lot_number}*` +
        (r.estimated_cost ? `\nEstimate: ₹${Number(r.estimated_cost).toLocaleString("en-IN")}` : "") +
        (Number(r.advance_paid) ? `\nAdvance paid: ₹${Number(r.advance_paid).toLocaleString("en-IN")}` : "") +
        (r.expected_date ? `\nExpected by: ${fmtDay(r.expected_date)}` : "") +
        `\n\nTrack your repair: ${trackUrl(r.lot_number)}\n(use the last 4 digits of this phone number)\n\nPlease keep this lot number to collect your device.\nShop hours: ${BIZ.hours}\nPh: ${BIZ.phoneDisplay}`;
    }
    if (kind === "receipt") {
      text = `Hello ${first}, thank you for choosing ${BIZ.name}.\n\nLot number: ${r.lot_number}\nYour receipt: ${receiptUrl}\nPh: ${BIZ.phoneDisplay}`;
    } else if (receiptUrl) {
      text += `\n\nYour receipt: ${receiptUrl}`;
    }
    return `https://wa.me/${waNumber(r.customer_phone)}?text=${encodeURIComponent(text)}`;
  };

  const qrSvg = text => {
    try { const q = qrcode(0, "M"); q.addData(text); q.make(); return q.createSvgTag(4, 0); }
    catch { return ""; }
  };

  /* ---------------- image handling ---------------- */
  const compress = (blobOrFile, max = 1600, quality = 0.82) => new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blobOrFile);
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement("canvas");
      c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
      c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => b ? resolve(b) : reject(new Error("Could not process image")), "image/jpeg", quality);
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Unsupported image")); };
    img.src = url;
  });

  const signedCache = new Map();
  const signUrls = async paths => {
    const need = paths.filter(p => p && !signedCache.has(p));
    if (need.length) {
      const { data, error } = await sb.storage.from(BUCKET).createSignedUrls(need, 60 * 60 * 6);
      if (!error && data) data.forEach(d => d.signedUrl && signedCache.set(d.path, d.signedUrl));
    }
    return paths.map(p => signedCache.get(p));
  };
  const uploadPhotos = async (logId, blobs) => {
    const paths = [];
    for (const b of blobs) {
      const path = `${logId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
      const { error } = await sb.storage.from(BUCKET).upload(path, b, { contentType: "image/jpeg", upsert: false });
      if (error) throw error;
      paths.push(path);
    }
    return paths;
  };

  /* ---------------- receipts ---------------- */
  // Stored next to the device photos in the private bucket. Customers get a long signed link.
  const receiptProblem = f => !(f.type === "application/pdf" || f.type.startsWith("image/")) ? "Receipt must be a PDF or a photo"
    : f.size > 10 * 1024 * 1024 ? "Receipt must be under 10 MB" : "";
  const uploadReceipt = async (logId, file) => {
    const pdf = file.type === "application/pdf";
    const body = pdf ? file : await compress(file, 2000, 0.85);
    const path = `${logId}/receipt-${Date.now()}.${pdf ? "pdf" : "jpg"}`;
    const { error } = await sb.storage.from(BUCKET).upload(path, body, { contentType: pdf ? "application/pdf" : "image/jpeg", upsert: false });
    if (error) throw error;
    return path;
  };
  const receiptPaths = async logId => {
    const { data, error } = await sb.storage.from(BUCKET).list(logId, { search: "receipt-" });
    if (error) throw error;
    return (data || []).map(f => `${logId}/${f.name}`).sort();
  };
  const receiptLink = async path => {
    const { data, error } = await sb.storage.from(BUCKET).createSignedUrl(path, 60 * 60 * 24 * 365);
    if (error) throw error;
    return data.signedUrl;
  };

  // Browsers only allow a new tab straight after a tap, so open it first and fill it after saving.
  const holdTab = () => {
    const w = window.open("", "_blank");
    if (w) { w.opener = null; w.document.title = "Opening WhatsApp…"; w.document.body.textContent = "Saving, WhatsApp will open in a moment…"; }
    return w;
  };
  const sendTab = (w, url) => {
    if (w && !w.closed) w.location.replace(url);
    else toast("Saved. Tap “Send on WhatsApp” to open the chat.");
  };

  /* ---------------- camera ---------------- */
  let camStream = null, camFacing = "environment", camTarget = null;
  const stopCam = () => { camStream?.getTracks().forEach(t => t.stop()); camStream = null; };
  const startCam = async () => {
    stopCam();
    $("#camMsg").textContent = "";
    try {
      camStream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: camFacing, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
      $("#camVideo").srcObject = camStream;
    } catch (e) {
      $("#camMsg").textContent = "Camera not available. Allow camera access in the browser, or use Upload instead.";
      $("#camMsg").className = "form-msg err";
    }
  };
  const openCamera = target => {
    camTarget = target;
    if (isTouch || !navigator.mediaDevices?.getUserMedia) { $("#nativeCam").click(); return; }
    $("#camStrip").innerHTML = "";
    openModal($("#camModal"));
    startCam();
  };
  $("#nativeCam").addEventListener("change", async e => {
    const files = [...e.target.files]; e.target.value = "";
    for (const f of files) await addPhoto(camTarget, f);
  });
  $("#camFlip").addEventListener("click", () => { camFacing = camFacing === "environment" ? "user" : "environment"; startCam(); });
  $("#camShot").addEventListener("click", () => {
    const v = $("#camVideo");
    if (!v.videoWidth) return;
    const c = document.createElement("canvas");
    c.width = v.videoWidth; c.height = v.videoHeight;
    c.getContext("2d").drawImage(v, 0, 0);
    v.classList.remove("flash"); void v.offsetWidth; v.classList.add("flash");
    c.toBlob(async b => {
      const img = document.createElement("img"); img.src = URL.createObjectURL(b);
      $("#camStrip").prepend(img);
      await addPhoto(camTarget, b);
    }, "image/jpeg", 0.9);
  });

  /* target is either "new" (form) or a log row object (drawer) */
  const addPhoto = async (target, file) => {
    try {
      const blob = await compress(file);
      if (target === "new") { newPhotos.push({ blob, url: URL.createObjectURL(blob) }); renderNewPhotos(); }
      else if (target && target.id) { await addPhotosToLog(target, [blob]); }
    } catch (e) { toast(e.message || "Could not add photo", true); }
  };
  document.addEventListener("click", e => {
    const cam = e.target.closest("[data-cam]");
    if (cam) openCamera(cam.dataset.cam === "new" ? "new" : current);
  });
  document.addEventListener("change", async e => {
    const up = e.target.closest("[data-upload]");
    if (!up) return;
    const files = [...up.files]; up.value = "";
    const target = up.dataset.upload === "new" ? "new" : current;
    if (target !== "new" && target) {
      const blobs = [];
      for (const f of files) { try { blobs.push(await compress(f)); } catch {} }
      if (blobs.length) await addPhotosToLog(target, blobs);
    } else for (const f of files) await addPhoto("new", f);
  });

  /* ---------------- auth ---------------- */
  let authMode = "in";
  $$("[data-auth]").forEach(b => b.addEventListener("click", () => {
    authMode = b.dataset.auth;
    $$("[data-auth]").forEach(x => { x.classList.toggle("on", x === b); x.setAttribute("aria-selected", x === b); });
    $("#authBtn").textContent = authMode === "in" ? "Sign in" : "Create account";
    $("#aPass").autocomplete = authMode === "in" ? "current-password" : "new-password";
    $("#forgotBtn").hidden = authMode !== "in";
    $("#authMsg").textContent = "";
  }));
  $("#authForm").addEventListener("submit", async e => {
    e.preventDefault();
    const email = $("#aEmail").value.trim(), password = $("#aPass").value;
    const msg = $("#authMsg"), btn = $("#authBtn");
    msg.className = "form-msg"; msg.textContent = ""; btn.disabled = true;
    try {
      if (authMode === "in") {
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) throw error;
      } else {
        const { data, error } = await sb.auth.signUp({ email, password, options: { emailRedirectTo: location.origin + location.pathname } });
        if (error) throw error;
        if (!data.session) { msg.textContent = "Account created. Check your email for a confirmation link, then sign in here."; msg.classList.add("ok"); }
      }
    } catch (err) {
      msg.textContent = /Invalid login/i.test(err.message) ? "Wrong email or password." :
        /Email not confirmed/i.test(err.message) ? "Please confirm your email first (check your inbox)." : err.message;
      msg.classList.add("err");
    } finally { btn.disabled = false; }
  });
  $("#forgotBtn").addEventListener("click", async () => {
    const email = $("#aEmail").value.trim();
    const msg = $("#authMsg");
    if (!email) { msg.textContent = "Enter your email above first."; msg.className = "form-msg err"; return; }
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    msg.textContent = error ? error.message : "Password reset link sent. Check your email.";
    msg.className = "form-msg " + (error ? "err" : "ok");
  });
  $$("[data-signout]").forEach(b => b.addEventListener("click", async () => { await sb.auth.signOut(); location.reload(); }));

  let booted = false;
  const afterLogin = async session => {
    me.email = session.user.email;
    const { data: ok, error } = await sb.rpc("claim_owner");
    if (error) { toast(error.message, true); return; }
    if (!ok) { $("#pendingEmail").textContent = me.email; show("pendingView"); return; }
    const { data: owner } = await sb.rpc("is_owner");
    me.owner = !!owner;
    $("#whoEmail").textContent = me.email;
    $("#staffTabBtn").hidden = !me.owner;
    show("appView");
    if (!booted) { booted = true; loadList(); }
  };

  // Password recovery: let the user set a new password after clicking the email link
  // Supabase calls must not run inside the auth callback itself (it holds a lock), so defer them.
  sb.auth.onAuthStateChange((event, session) => {
    setTimeout(async () => {
      if (event === "PASSWORD_RECOVERY") {
        const pw = prompt("Enter a new password (min 8 characters):");
        if (pw && pw.length >= 8) {
          const { error } = await sb.auth.updateUser({ password: pw });
          toast(error ? error.message : "Password updated", !!error);
        }
      }
      if (event === "SIGNED_IN" && session) afterLogin(session);
      if (event === "SIGNED_OUT") show("authView");
    }, 0);
  });
  sb.auth.getSession().then(({ data }) => {
    if (data.session) afterLogin(data.session); else show("authView");
  });

  /* ---------------- tabs ---------------- */
  const switchTab = name => {
    $$(".tab").forEach(t => t.classList.toggle("on", t.dataset.tab === name));
    $$(".panel").forEach(p => p.classList.toggle("on", p.id === "tab-" + name));
    if (name === "list") loadList();
    if (name === "staff") loadStaff();
    if (name === "pickup") setTimeout(() => $("#pickupLot").focus(), 50);
    window.scrollTo({ top: 0 });
  };
  $$(".tab").forEach(t => t.addEventListener("click", () => switchTab(t.dataset.tab)));

  /* ---------------- new drop-off ---------------- */
  let newPhotos = [];
  const renderNewPhotos = () => {
    const grid = $("#newPhotos");
    $$(".thumb", grid).forEach(t => t.remove());
    newPhotos.forEach((p, i) => {
      const d = document.createElement("div");
      d.className = "thumb";
      d.innerHTML = `<img src="${p.url}" alt="Photo ${i + 1}"><button type="button" class="x" aria-label="Remove photo">✕</button>`;
      d.querySelector("img").addEventListener("click", () => lightbox(p.url));
      d.querySelector(".x").addEventListener("click", () => { URL.revokeObjectURL(p.url); newPhotos.splice(i, 1); renderNewPhotos(); });
      grid.appendChild(d);
    });
  };
  $$(".chips").forEach(group => group.addEventListener("click", e => {
    const c = e.target.closest(".chip"); if (!c) return;
    if (group.hasAttribute("data-single")) $$(".chip", group).forEach(x => x.classList.toggle("on", x === c));
    else c.classList.toggle("on");
  }));

  $("#newForm").addEventListener("reset", () => {
    newPhotos.forEach(p => URL.revokeObjectURL(p.url)); newPhotos = []; renderNewPhotos();
    $$("#newForm .chip.on").forEach(c => c.classList.remove("on"));
  });

  $("#newForm").addEventListener("submit", async e => {
    e.preventDefault();
    const f = e.target;
    const type = $("#typeChips .chip.on")?.textContent;
    const phone = $("#fPhone").value.trim();
    if (!type) return toast("Select the device type", true);
    if (phone.replace(/\D/g, "").length < 10) return toast("Enter a valid 10-digit mobile number", true);
    if (!newPhotos.length && !confirm("No photos added. Photos protect you and the customer. Save without photos?")) return;
    const receipt = $("#fReceipt").files[0];
    if (receipt && receiptProblem(receipt)) return toast(receiptProblem(receipt), true);
    const wa = holdTab();
    const acc = [...$$("#accChips .chip.on")].map(c => c.textContent);
    if ($("#fAccOther").value.trim()) acc.push($("#fAccOther").value.trim());
    const num = v => v === "" ? null : Number(v);
    const id = crypto.randomUUID();
    const row = {
      id,
      customer_name: f.customer_name.value.trim(),
      customer_phone: phone,
      device_type: type,
      brand: f.brand.value.trim() || null,
      model: f.model.value.trim() || null,
      serial_number: f.serial_number.value.trim() || null,
      accessories: acc.join(", ") || null,
      issue: f.issue.value.trim(),
      condition_notes: f.condition_notes.value.trim() || null,
      estimated_cost: num(f.estimated_cost.value),
      advance_paid: num(f.advance_paid.value) ?? 0,
      expected_date: f.expected_date.value || null
    };
    const btn = $("#saveNew"); btn.disabled = true; btn.textContent = newPhotos.length ? "Uploading photos…" : "Saving…";
    try {
      row.photos = await uploadPhotos(id, newPhotos.map(p => p.blob));
      let receiptPath = null;
      if (receipt) { btn.textContent = "Uploading receipt…"; receiptPath = await uploadReceipt(id, receipt); }
      btn.textContent = "Saving…";
      const { data, error } = await sb.from("device_logs").insert(row).select().single();
      if (error) throw error;
      f.reset();
      let url = null;
      if (receiptPath) {
        try { url = await receiptLink(receiptPath); }
        catch { toast("Saved, but the receipt link failed. Open the device in Devices to send it.", true); }
      }
      showSlip(data, url);
      if (receiptPath && !url) wa?.close();
      else sendTab(wa, waLink(data, "received", url));
    } catch (err) {
      wa?.close();
      toast("Could not save: " + (err.message || err), true);
    } finally {
      btn.disabled = false; btn.textContent = "Save & send on WhatsApp";
    }
  });

  /* ---------------- slip ---------------- */
  const slipHtml = r => `
    <div class="pslip">
      <div class="ph"><b>${esc(BIZ.name)}</b>Printer · Laptop · Computer Repair<br>${esc(BIZ.address)}<br>Ph/WhatsApp: ${esc(BIZ.phoneDisplay)} · ${esc(BIZ.hours)}</div>
      <div style="text-align:center;margin-top:6px">DEVICE DROP-OFF SLIP</div>
      <div class="lot">${esc(r.lot_number)}</div>
      <div class="qr">${qrSvg(trackUrl(r.lot_number))}</div>
      <div style="text-align:center;font-size:9.5px">Scan to track · ${esc(trackUrl(r.lot_number).replace(/^https?:\/\//, ""))}</div>
      <table>
        <tr><td>Date</td><td>${esc(fmtDate(r.created_at))}</td></tr>
        <tr><td>Customer</td><td>${esc(r.customer_name)}</td></tr>
        <tr><td>Mobile</td><td>${esc(r.customer_phone)}</td></tr>
        <tr><td>Device</td><td>${esc(r.device_type)}${r.brand || r.model ? " · " + esc(deviceName(r)) : ""}</td></tr>
        ${r.serial_number ? `<tr><td>Serial no.</td><td>${esc(r.serial_number)}</td></tr>` : ""}
        <tr><td>Accessories</td><td>${esc(r.accessories || "None")}</td></tr>
        <tr><td>Problem</td><td>${esc(r.issue)}</td></tr>
        ${r.condition_notes ? `<tr><td>Condition</td><td>${esc(r.condition_notes)}</td></tr>` : ""}
        <tr><td>Estimate</td><td>${money(r.estimated_cost)}</td></tr>
        <tr><td>Advance</td><td>${money(r.advance_paid)}</td></tr>
        ${r.expected_date ? `<tr><td>Expected by</td><td>${esc(fmtDay(r.expected_date))}</td></tr>` : ""}
        <tr><td>Photos taken</td><td>${(r.photos || []).length}</td></tr>
      </table>
      <ol class="terms">
        <li>Bring this slip or quote the lot number with your registered mobile number to collect the device.</li>
        <li>Please back up your data. We are not responsible for data loss.</li>
        <li>No repair work is done without your approval of the estimate.</li>
        <li>Devices not collected within 90 days of intimation may be disposed of as per our Terms.</li>
        <li>Full terms: itspune.in/terms</li>
      </ol>
      <div class="sig"><span>Customer</span><span>For ${esc(BIZ.name)}</span></div>
    </div>`;
  const printSlip = r => {
    $("#printArea").innerHTML = slipHtml(r);
    setTimeout(() => window.print(), 60);
  };
  let slipRow = null;
  const showSlip = (r, receiptUrl) => {
    slipRow = r;
    $("#sLot").textContent = r.lot_number;
    $("#sQr").innerHTML = qrSvg(trackUrl(r.lot_number));
    $("#sSum").innerHTML = `<b style="font-weight:500">${esc(r.customer_name)}</b> · ${esc(r.customer_phone)}<br>${esc(r.device_type)}${r.brand || r.model ? " · " + esc(deviceName(r)) : ""}<br><span class="muted" style="font-size:13px">${esc(r.issue)}</span>`;
    $("#sWa").href = waLink(r, "received", receiptUrl);
    openModal($("#slipModal"));
  };
  $("#sPrint").addEventListener("click", () => slipRow && printSlip(slipRow));
  $("#sCopy").addEventListener("click", async () => {
    try { await navigator.clipboard.writeText(slipRow.lot_number); toast("Lot number copied"); } catch { toast(slipRow.lot_number); }
  });

  /* ---------------- list ---------------- */
  let listTimer;
  const loadStats = async () => {
    const { data } = await sb.from("device_logs").select("status").limit(10000);
    const counts = {}; (data || []).forEach(r => (counts[r.status] = (counts[r.status] || 0) + 1));
    const active = ACTIVE.reduce((a, s) => a + (counts[s] || 0), 0);
    const cur = $("#statusFilter").value;
    const items = [["active", "Active", active], ["received", "Received", counts.received], ["repairing", "Repairing", (counts.repairing || 0) + (counts.diagnosing || 0)],
      ["waiting_parts", "Waiting parts", counts.waiting_parts], ["ready", "Ready", counts.ready], ["delivered", "Delivered", counts.delivered]];
    $("#stats").innerHTML = items.map(([k, l, n]) => `<button class="stat ${cur === k ? "on" : ""}" data-k="${k}"><small>${l}</small><b>${n || 0}</b></button>`).join("");
    $$("#stats .stat").forEach(b => b.addEventListener("click", () => { $("#statusFilter").value = b.dataset.k; loadList(); }));
  };
  const loadList = async () => {
    loadStats();
    const st = $("#statusFilter").value;
    const q = $("#q").value.trim().replace(/[,()*%\\]/g, " ").trim();
    let query = sb.from("device_logs")
      .select("id,lot_number,customer_name,customer_phone,device_type,brand,model,status,created_at,expected_date,photos")
      .order("created_at", { ascending: false }).limit(300);
    if (st === "active") query = query.in("status", ACTIVE);
    else if (st !== "all") query = query.eq("status", st);
    if (q) query = query.or(`lot_number.ilike.*${q}*,customer_name.ilike.*${q}*,customer_phone.ilike.*${q}*`);
    const { data, error } = await query;
    const list = $("#list");
    if (error) { list.innerHTML = `<p class="empty">Could not load: ${esc(error.message)}</p>`; return; }
    if (!data.length) { list.innerHTML = `<p class="empty">No devices here yet.${st === "active" && !q ? " Log a new drop-off to get started." : ""}</p>`; return; }
    list.innerHTML = data.map(r => `
      <button class="row" data-id="${r.id}">
        <span class="ph" data-photo="${esc(r.photos?.[0] || "")}">${r.photos?.length ? "" : ICON[r.device_type] || "🔧"}</span>
        <span><b>${esc(r.lot_number)}</b><small>${esc(r.customer_name)} · ${esc(r.customer_phone)}</small></span>
        <span class="c3"><b style="font-weight:400">${esc(r.device_type)}</b><small>${esc([r.brand, r.model].filter(Boolean).join(" ") || "—")}</small></span>
        <span class="date"><small>${esc(fmtDate(r.created_at))}</small>${r.expected_date && ACTIVE.includes(r.status) ? `<small>Due ${esc(fmtDay(r.expected_date))}</small>` : ""}</span>
        <span class="badge s-${r.status}">${STATUS[r.status]}</span>
      </button>`).join("");
    $$(".row", list).forEach(b => b.addEventListener("click", () => openLog(b.dataset.id)));
    const paths = data.map(r => r.photos?.[0]).filter(Boolean);
    if (paths.length) {
      const urls = await signUrls(paths);
      const map = new Map(paths.map((p, i) => [p, urls[i]]));
      $$("[data-photo]", list).forEach(el => { const u = map.get(el.dataset.photo); if (u) el.style.backgroundImage = `url("${u}")`; });
    }
  };
  $("#q").addEventListener("input", () => { clearTimeout(listTimer); listTimer = setTimeout(loadList, 300); });
  $("#statusFilter").addEventListener("change", loadList);
  $("#refreshList").addEventListener("click", loadList);

  /* ---------------- detail drawer ---------------- */
  let current = null;
  const openLog = async id => {
    const { data: r, error } = await sb.from("device_logs").select("*").eq("id", id).single();
    if (error) return toast(error.message, true);
    current = r;
    renderDrawer(r);
    openDrawer();
  };

  const renderDrawer = async r => {
    $("#dLot").textContent = r.lot_number;
    const body = $("#dBody");
    const due = Number(r.final_cost ?? r.estimated_cost ?? 0) - Number(r.advance_paid || 0);
    body.innerHTML = `
      <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center"><span class="badge s-${r.status}">${STATUS[r.status]}</span><span class="muted" style="font-size:12.5px">Logged ${esc(fmtDate(r.created_at))}${r.created_by ? " by " + esc(r.created_by) : ""}</span></div>

      <div><p class="section-label">Photos</p>
        <div class="photo-grid" id="dPhotos">
          <button type="button" class="photo-add" data-cam="log"><span>📷</span>Add photo</button>
          <label class="photo-add"><span>⬆️</span>Upload<input type="file" accept="image/*" multiple hidden data-upload="log"></label>
        </div>
      </div>

      <div><p class="section-label">Customer &amp; device</p>
        <div class="kv">
          <div><small>Customer</small><span>${esc(r.customer_name)}</span></div>
          <div><small>Mobile</small><span><a href="tel:${esc(r.customer_phone)}" style="text-decoration:underline">${esc(r.customer_phone)}</a></span></div>
          <div><small>Device</small><span>${esc(r.device_type)}</span></div>
          <div><small>Brand / model</small><span>${esc([r.brand, r.model].filter(Boolean).join(" ") || "—")}</span></div>
          <div><small>Serial no.</small><span>${esc(r.serial_number || "—")}</span></div>
          <div><small>Accessories</small><span>${esc(r.accessories || "None")}</span></div>
          <div class="full"><small>Problem reported</small><span>${esc(r.issue)}</span></div>
          ${r.condition_notes ? `<div class="full"><small>Condition at drop-off</small><span>${esc(r.condition_notes)}</span></div>` : ""}
          ${r.status === "delivered" ? `<div class="full"><small>Collected</small><span>${esc(fmtDate(r.delivered_at))}${r.collected_by ? " by " + esc(r.collected_by) : ""}</span></div>` : ""}
        </div>
      </div>

      <div><p class="section-label">Status</p>
        <div class="status-pick" id="dStatus">${Object.keys(STATUS).map(s => `<button type="button" data-s="${s}" class="${s === r.status ? "on" : ""}">${STATUS[s]}</button>`).join("")}</div>
      </div>

      <form id="dForm">
        <p class="section-label">Costs &amp; notes</p>
        <div class="two">
          <div class="field"><label>Estimated cost (₹)</label><input name="estimated_cost" type="number" min="0" value="${r.estimated_cost ?? ""}"></div>
          <div class="field"><label>Final cost (₹)</label><input name="final_cost" type="number" min="0" value="${r.final_cost ?? ""}"></div>
          <div class="field"><label>Advance paid (₹)</label><input name="advance_paid" type="number" min="0" value="${r.advance_paid ?? 0}"></div>
          <div class="field"><label>Expected ready date</label><input name="expected_date" type="date" value="${r.expected_date ?? ""}"></div>
        </div>
        <div class="field"><label>Technician notes (internal)</label><textarea name="technician_notes" rows="3" placeholder="Diagnosis, parts used, tests done…">${esc(r.technician_notes || "")}</textarea></div>
        <div class="row-btns end"><button class="btn btn-dark" type="submit">Save changes</button></div>
      </form>

      ${r.status !== "delivered" && r.status !== "cancelled" ? `<div class="due"><span>Balance due on pickup</span><b>${money(Math.max(0, due))}</b></div>` : ""}

      <div><p class="section-label">Receipt</p>
        <input id="dReceipt" type="file" accept="application/pdf,image/*">
        <div class="row-btns" style="margin-top:8px">
          <button type="button" class="btn btn-orange btn-sm" id="dReceiptSave">Save &amp; send on WhatsApp</button>
          <button type="button" class="btn btn-ghost btn-sm" id="dReceiptAgain" hidden>Send saved receipt again</button>
        </div>
      </div>

      <div><p class="section-label">Actions</p>
        <div class="row-btns" style="margin-top:0">
          <button class="btn btn-ghost btn-sm" id="dPrint">🖨 Reprint slip</button>
          <a class="btn btn-ghost btn-sm" target="_blank" rel="noopener" href="${waLink(r, r.status === "ready" ? "ready" : "status")}">WhatsApp ${r.status === "ready" ? "“ready” message" : "status update"}</a>
          ${r.status !== "delivered" ? `<button class="btn btn-orange btn-sm" id="dDeliver">Hand over &amp; mark delivered</button>` : ""}
          ${me.owner ? `<button class="btn btn-danger btn-sm" id="dDelete">Delete log</button>` : ""}
        </div>
      </div>

      <div><p class="section-label">History</p><ul class="timeline" id="dHistory"><li><small>Loading…</small></li></ul></div>`;

    // receipt
    $("#dReceiptSave").addEventListener("click", async e => {
      const file = $("#dReceipt").files[0], btn = e.currentTarget;
      if (!file) return toast("Choose the receipt file first", true);
      if (receiptProblem(file)) return toast(receiptProblem(file), true);
      const wa = holdTab();
      btn.disabled = true;
      try {
        const url = await receiptLink(await uploadReceipt(r.id, file));
        $("#dReceipt").value = "";
        $("#dReceiptAgain").hidden = false;
        toast("Receipt saved");
        sendTab(wa, waLink(r, "receipt", url));
      } catch (err) {
        wa?.close(); toast("Could not save receipt: " + (err.message || err), true);
      } finally { btn.disabled = false; }
    });
    $("#dReceiptAgain").addEventListener("click", async () => {
      const wa = holdTab();
      try {
        const last = (await receiptPaths(r.id)).pop();
        sendTab(wa, waLink(r, "receipt", await receiptLink(last)));
      } catch (err) { wa?.close(); toast("Could not open receipt: " + (err.message || err), true); }
    });
    const againBtn = $("#dReceiptAgain");
    receiptPaths(r.id).then(p => { againBtn.hidden = !p.length; }).catch(() => {});

    // photos
    const grid = $("#dPhotos");
    if (r.photos?.length) {
      const urls = await signUrls(r.photos);
      urls.forEach((u, i) => {
        if (!u) return;
        const d = document.createElement("div");
        d.className = "thumb";
        d.innerHTML = `<img src="${u}" alt="Device photo ${i + 1}" loading="lazy">`;
        d.addEventListener("click", () => lightbox(u));
        grid.appendChild(d);
      });
    }

    $$("#dStatus button").forEach(b => b.addEventListener("click", () => updateLog({ status: b.dataset.s })));
    $("#dForm").addEventListener("submit", e => {
      e.preventDefault();
      const f = e.target, n = v => v === "" ? null : Number(v);
      updateLog({
        estimated_cost: n(f.estimated_cost.value), final_cost: n(f.final_cost.value),
        advance_paid: n(f.advance_paid.value) ?? 0, expected_date: f.expected_date.value || null,
        technician_notes: f.technician_notes.value.trim() || null
      });
    });
    $("#dPrint").addEventListener("click", () => printSlip(r));
    $("#dDeliver")?.addEventListener("click", () => deliver(r));
    $("#dDelete")?.addEventListener("click", async () => {
      if (!confirm(`Permanently delete ${r.lot_number} and its photos? This cannot be undone.`)) return;
      const files = [...(r.photos || []), ...await receiptPaths(r.id).catch(() => [])];
      if (files.length) await sb.storage.from(BUCKET).remove(files);
      const { error } = await sb.from("device_logs").delete().eq("id", r.id);
      if (error) return toast(error.message, true);
      toast("Deleted " + r.lot_number); closeDrawer(); loadList();
    });

    // history
    const { data: ev } = await sb.from("device_events").select("status,created_at,created_by").eq("log_id", r.id).order("created_at");
    $("#dHistory").innerHTML = (ev || []).map(e => `<li><span>${STATUS[e.status] || esc(e.status)}</span><small>${esc(fmtDate(e.created_at))}${e.created_by ? " · " + esc(e.created_by.split("@")[0]) : ""}</small></li>`).join("") || "<li><small>No history</small></li>";
  };

  const updateLog = async patch => {
    const { data, error } = await sb.from("device_logs").update(patch).eq("id", current.id).select().single();
    if (error) return toast(error.message, true);
    current = data;
    toast(patch.status ? `Status: ${STATUS[patch.status]}` : "Saved");
    renderDrawer(data);
    loadList();
    if (patch.status === "ready" && confirm("Send the customer a WhatsApp message that their device is ready?")) {
      window.open(waLink(data, "ready"), "_blank", "noopener");
    }
  };

  const addPhotosToLog = async (r, blobs) => {
    toast("Uploading photo…");
    try {
      const paths = await uploadPhotos(r.id, blobs);
      const { data: fresh } = await sb.from("device_logs").select("photos").eq("id", r.id).single();
      const { data, error } = await sb.from("device_logs").update({ photos: [...(fresh?.photos || []), ...paths] }).eq("id", r.id).select().single();
      if (error) throw error;
      toast("Photo added");
      if (current && current.id === r.id) { current = data; renderDrawer(data); }
      if ($("#tab-pickup").classList.contains("on")) findPickup(data.lot_number);
    } catch (e) { toast(e.message || "Upload failed", true); }
  };

  const deliver = async r => {
    const who = prompt(`Hand over ${r.lot_number}.\n\nName of person collecting (leave as-is if the customer):`, r.customer_name);
    if (who === null) return;
    let final = r.final_cost;
    if (final === null || final === undefined) {
      const v = prompt("Final amount charged (₹). Leave blank if not applicable:", r.estimated_cost ?? "");
      if (v === null) return;
      final = v === "" ? null : Number(v);
    }
    const { data, error } = await sb.from("device_logs").update({ status: "delivered", collected_by: who.trim() || r.customer_name, final_cost: final }).eq("id", r.id).select().single();
    if (error) return toast(error.message, true);
    toast(`${r.lot_number} delivered ✓`);
    if (current && current.id === r.id) { current = data; renderDrawer(data); }
    loadList();
    if ($("#tab-pickup").classList.contains("on")) findPickup(data.lot_number);
  };

  /* ---------------- pickup ---------------- */
  const findPickup = async lotRaw => {
    let lot = String(lotRaw).trim().toUpperCase().replace(/\s+/g, "");
    if (/^\d+$/.test(lot)) lot = "ITS-" + lot;
    $("#pickupLot").value = lot;
    const out = $("#pickupResult");
    const { data: r, error } = await sb.from("device_logs").select("*").ilike("lot_number", lot).maybeSingle();
    if (error) { out.innerHTML = `<p class="empty">${esc(error.message)}</p>`; return; }
    if (!r) { out.innerHTML = `<div class="card pickup-card"><p class="empty" style="padding:20px 0">No device found for <b>${esc(lot)}</b>. Check the number, or search by name/phone in Devices.</p></div>`; return; }
    const due = Number(r.final_cost ?? r.estimated_cost ?? 0) - Number(r.advance_paid || 0);
    const urls = r.photos?.length ? await signUrls(r.photos) : [];
    out.innerHTML = `
      <div class="card pickup-card stack">
        <div style="display:flex;justify-content:space-between;gap:12px;align-items:flex-start;flex-wrap:wrap">
          <div><small class="muted">Lot number</small><h2 style="font-size:34px">${esc(r.lot_number)}</h2></div>
          <span class="badge s-${r.status}">${STATUS[r.status]}</span>
        </div>
        ${r.status === "delivered" ? `<div class="warn">Already delivered on ${esc(fmtDate(r.delivered_at))}${r.collected_by ? " to " + esc(r.collected_by) : ""}.</div>` :
          r.status !== "ready" ? `<div class="warn">This device is not marked “Ready for pickup” yet (current: ${STATUS[r.status]}).</div>` : ""}
        <div class="kv">
          <div><small>Customer</small><span>${esc(r.customer_name)}</span></div>
          <div><small>Mobile</small><span>${esc(r.customer_phone)}</span></div>
          <div><small>Device</small><span>${esc(r.device_type)} · ${esc([r.brand, r.model].filter(Boolean).join(" ") || "—")}</span></div>
          <div><small>Accessories to return</small><span>${esc(r.accessories || "None")}</span></div>
          <div class="full"><small>Condition at drop-off</small><span>${esc(r.condition_notes || "—")}</span></div>
        </div>
        <div><p class="section-label">Drop-off photos (verify it's the same device)</p>
          <div class="photo-grid">${urls.map((u, i) => u ? `<div class="thumb" data-src="${u}"><img src="${u}" alt="Photo ${i + 1}"></div>` : "").join("") || '<p class="muted">No photos were taken.</p>'}</div>
        </div>
        ${r.status !== "delivered" ? `<div class="due"><span>Balance to collect</span><b>${money(Math.max(0, due))}</b></div>
        <div class="row-btns end" style="margin-top:0"><button class="btn btn-ghost" id="pOpen">Open full log</button><button class="btn btn-orange btn-lg" id="pDeliver">Hand over &amp; mark delivered</button></div>` :
        `<div class="row-btns end" style="margin-top:0"><button class="btn btn-ghost" id="pOpen">Open full log</button></div>`}
      </div>`;
    $$("[data-src]", out).forEach(t => t.addEventListener("click", () => lightbox(t.dataset.src)));
    $("#pOpen")?.addEventListener("click", () => openLog(r.id));
    $("#pDeliver")?.addEventListener("click", () => deliver(r));
  };
  $("#pickupForm").addEventListener("submit", e => { e.preventDefault(); findPickup($("#pickupLot").value); });

  /* ---------------- staff ---------------- */
  const loadStaff = async () => {
    const { data, error } = await sb.from("staff").select("*").order("created_at");
    const list = $("#staffList");
    if (error) { list.innerHTML = `<p class="empty">${esc(error.message)}</p>`; return; }
    list.innerHTML = data.map(s => `
      <div class="row" style="grid-template-columns:1fr auto auto;cursor:default">
        <span><b>${esc(s.name || s.email.split("@")[0])}</b><small>${esc(s.email)}</small></span>
        <span class="badge ${s.role === "owner" ? "s-ready" : ""}">${s.role === "owner" ? "Owner" : "Staff"}</span>
        ${s.role !== "owner" ? `<button class="btn btn-danger btn-sm" data-rm="${esc(s.email)}">Remove</button>` : "<span></span>"}
      </div>`).join("");
    $$("[data-rm]", list).forEach(b => b.addEventListener("click", async () => {
      if (!confirm(`Remove ${b.dataset.rm}? They will no longer be able to use the logger.`)) return;
      const { error } = await sb.from("staff").delete().eq("email", b.dataset.rm);
      if (error) return toast(error.message, true);
      toast("Removed"); loadStaff();
    }));
  };
  $("#staffForm").addEventListener("submit", async e => {
    e.preventDefault();
    const email = $("#staffEmail").value.trim().toLowerCase();
    const name = $("#staffName").value.trim() || null;
    const { error } = await sb.from("staff").insert({ email, name, role: "staff" });
    if (error) return toast(/duplicate/i.test(error.message) ? "That email is already staff" : error.message, true);
    e.target.reset(); toast("Staff added. They can now create an account with this email."); loadStaff();
  });
})();
