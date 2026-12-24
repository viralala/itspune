/* What is needed when a machine is handed back: the signature box, a smaller copy of the delivery photo,
   and the signed receipt as a picture that can be shared on WhatsApp.
   Everything is made on this device; nothing is uploaded from here. */
window.ITSDelivery = (() => {
  "use strict";
  const INK = "#1c1d1b", MUTED = "#5c5d59", SOFT = "#f4f4f2", ACCENT = "#f1783a", LINE = "#d9d9d5";
  const PEN = 3, MIN_INK = 60; // CSS pixels
  const BAD_PHOTO = "This photo could not be opened. Please take a new one.";

  /* ---------- Signature ---------- */

  function trace(g, points) {
    const [first] = points, last = points[points.length - 1];
    g.beginPath(); g.moveTo(first[0], first[1]);
    for (let i = 1; i < points.length - 1; i++) {
      const [x, y] = points[i], next = points[i + 1];
      g.quadraticCurveTo(x, y, (x + next[0]) / 2, (y + next[1]) / 2);
    }
    g.lineTo(last[0] + 0.01, last[1]); // the 0.01 makes a single point show as a dot
    g.stroke();
  }
  function pen(g, width) { g.strokeStyle = INK; g.lineWidth = width; g.lineCap = g.lineJoin = "round"; }
  function bounds(strokes) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const s of strokes) for (const [x, y] of s) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
    return { x0, y0, x1, y1 };
  }

  /* Points are kept in "paper" units: the size of the box when the first stroke was made.
     When the box changes size the whole paper is fitted into it, so turning the phone back and forth loses nothing. */
  function signaturePad(canvas, onChange = () => {}) {
    const g = canvas.getContext("2d");
    let strokes = [], length = 0, current = null, pointer = null, lastSeen = null, frame = 0;
    let size = { w: 0, h: 0, dpr: 0 }, paper = null, view = { scale: 1, x: 0, y: 0 };
    canvas.style.touchAction = "none";
    canvas.style.userSelect = canvas.style.webkitUserSelect = "none";

    function fit() {
      const w = canvas.clientWidth, h = canvas.clientHeight, dpr = Math.max(1, window.devicePixelRatio || 1);
      if (!w || !h) return false; // not on screen yet, or the dialog was closed
      if (w === size.w && h === size.h && dpr === size.dpr) return true;
      size = { w, h, dpr };
      canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr);
      if (!strokes.length) { paper = { x0: 0, y0: 0, x1: w, y1: h }; view = { scale: 1, x: 0, y: 0 }; }
      else {
        const ink = bounds(strokes), m = PEN; // strokes made after a resize can lie outside the first paper
        paper = { x0: Math.min(paper.x0, ink.x0 - m), y0: Math.min(paper.y0, ink.y0 - m), x1: Math.max(paper.x1, ink.x1 + m), y1: Math.max(paper.y1, ink.y1 + m) };
        const pw = paper.x1 - paper.x0, ph = paper.y1 - paper.y0, scale = Math.min(w / pw, h / ph);
        view = { scale, x: (w - pw * scale) / 2 - paper.x0 * scale, y: (h - ph * scale) / 2 - paper.y0 * scale };
      }
      draw();
      return true;
    }
    function draw() {
      frame = 0;
      const { scale, x, y } = view, d = size.dpr;
      g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, canvas.width, canvas.height);
      g.setTransform(d * scale, 0, 0, d * scale, d * x, d * y);
      pen(g, PEN / scale);
      strokes.forEach(s => trace(g, s));
    }
    const drawSoon = () => { frame = frame || requestAnimationFrame(draw); };

    function add(e) {
      const r = canvas.getBoundingClientRect(), k = r.width / canvas.offsetWidth || 1; // k: a dialog may still be zooming in
      const x = (e.clientX - r.left) / k - canvas.clientLeft, y = (e.clientY - r.top) / k - canvas.clientTop;
      if (lastSeen) {
        const step = Math.hypot(x - lastSeen[0], y - lastSeen[1]);
        if (step < 1) return;
        length += step;
      }
      lastSeen = [x, y];
      current.push([(x - view.x) / view.scale, (y - view.y) / view.scale]);
    }
    canvas.addEventListener("pointerdown", e => {
      if (pointer !== null || e.button !== 0 || !fit()) return;
      e.preventDefault();
      pointer = e.pointerId; lastSeen = null; current = []; strokes.push(current);
      try { canvas.setPointerCapture(pointer); } catch { /* the finger is already up */ }
      add(e); drawSoon();
    });
    canvas.addEventListener("pointermove", e => {
      if (e.pointerId !== pointer) return;
      const all = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      (all.length ? all : [e]).forEach(add);
      drawSoon();
    });
    const end = e => {
      if (e.pointerId !== pointer) return;
      pointer = current = null;
      onChange();
    };
    ["pointerup", "pointercancel", "lostpointercapture"].forEach(n => canvas.addEventListener(n, end));
    new ResizeObserver(fit).observe(canvas);
    fit();

    const isEmpty = () => length < MIN_INK;
    return {
      isEmpty,
      clear() {
        strokes = []; length = 0; pointer = current = null;
        size = { w: 0, h: 0, dpr: 0 }; // starts a new paper of the present size
        cancelAnimationFrame(frame); frame = 0;
        fit() || g.clearRect(0, 0, canvas.width, canvas.height);
        onChange();
      },
      toDataURL() {
        if (isEmpty()) return "";
        const b = bounds(strokes), width = PEN / view.scale, pad = width * 3;
        const w = b.x1 - b.x0 + pad * 2, h = b.y1 - b.y0 + pad * 2, k = Math.min(2 * view.scale, 800 / w, 800 / h);
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.floor(w * k)); c.height = Math.max(1, Math.floor(h * k));
        const o = c.getContext("2d");
        o.setTransform(k, 0, 0, k, (pad - b.x0) * k, (pad - b.y0) * k);
        pen(o, width);
        strokes.forEach(s => trace(o, s));
        return c.toDataURL("image/png");
      }
    };
  }

  /* ---------- Photo ---------- */

  async function compressPhoto(file) {
    let img;
    try { img = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { throw new Error(BAD_PHOTO); }
    const c = document.createElement("canvas"), g = c.getContext("2d");
    let out = "";
    for (let side = 1280; side > 300; side *= 0.8) {
      const k = Math.min(1, side / Math.max(img.width, img.height));
      c.width = Math.max(1, Math.round(img.width * k)); c.height = Math.max(1, Math.round(img.height * k));
      g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
      g.imageSmoothingQuality = "high"; g.drawImage(img, 0, 0, c.width, c.height);
      for (let q = 0.82; q > 0.4; q -= 0.1) {
        out = c.toDataURL("image/jpeg", q);
        if (out.length * 0.75 < 220 * 1024) { img.close(); return out; }
      }
    }
    img.close();
    return out;
  }

  /* ---------- Receipt ---------- */

  const font = (size, weight) => `${weight} ${size}px Outfit, system-ui, sans-serif`;
  async function loadFonts() {
    if (!document.fonts) return;
    const all = [400, 500, 600].map(w => document.fonts.load(font(40, w)));
    await Promise.race([Promise.all(all).catch(() => {}), new Promise(ok => setTimeout(ok, 2000))]);
  }
  function loadImage(src, message) {
    return new Promise((ok, fail) => {
      const img = new Image();
      img.onload = () => ok(img); img.onerror = () => fail(new Error(message));
      img.src = src;
    });
  }
  // Whole letters: Devanagari vowel signs must stay with their consonant when a long word is cut.
  const letters = s => window.Intl && Intl.Segmenter ? Array.from(new Intl.Segmenter().segment(s), x => x.segment) : Array.from(s);
  function wrap(g, text, width) {
    const lines = [], fits = s => g.measureText(s).width <= width;
    for (const part of String(text).trim().split(/\s*\n\s*/)) {
      let line = "";
      for (const word of part.split(/\s+/)) {
        const joined = line ? line + " " + word : word;
        if (fits(joined)) { line = joined; continue; }
        if (line) lines.push(line);
        line = "";
        if (fits(word)) { line = word; continue; }
        for (const ch of letters(word)) {
          if (line && !fits(line + ch)) { lines.push(line); line = ""; }
          line += ch;
        }
      }
      if (line) lines.push(line);
    }
    return lines;
  }
  function when(iso) {
    const d = new Date(iso);
    return isNaN(d) ? "" : new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit", hour12: true }).format(d);
  }

  async function renderReceipt(r) {
    const W = 1080, PAD = 64, INNER = W - PAD * 2;
    const [signature, photo] = await Promise.all([
      loadImage(r.signature, "The signature could not be added. Please sign again."),
      r.photo ? loadImage(r.photo, BAD_PHOTO) : null,
      loadFonts()
    ]);
    const c = document.createElement("canvas"), g = c.getContext("2d");
    // The height is known only after all text is wrapped, so drawing is queued while the layout runs.
    const queue = [];
    let y = 0;
    function text(value, { x = PAD, width = INNER, size = 38, weight = 400, color = INK, center = false } = {}) {
      g.font = font(size, weight);
      const step = Math.round(size * 1.35);
      for (const line of wrap(g, value, width)) {
        const at = y + step / 2;
        queue.push(() => {
          g.font = font(size, weight); g.fillStyle = color; g.textBaseline = "middle"; g.textAlign = center ? "center" : "left";
          g.fillText(line, center ? x + width / 2 : x, at);
        });
        y += step;
      }
    }
    function field(label, value, options) {
      text(label, { ...options, size: 30, color: MUTED });
      text(value, { size: 40, weight: 500, ...options });
    }
    const rule = (x, width, color, thick) => { const at = y; queue.push(() => { g.fillStyle = color; g.fillRect(x, at, width, thick); }); y += thick; };

    rule(0, W, ACCENT, 16);
    y += 48;
    text("I T Solutions", { size: 68, weight: 600 });
    text("Delivery Receipt", { size: 44, weight: 500, color: MUTED });
    y += 28; rule(PAD, INNER, LINE, 2); y += 28;

    const half = (INNER - 40) / 2;
    for (const pair of [[["Job no.", r.jobNo], ["Delivered", when(r.signedAt)]], [["Customer", r.customer], ["Mobile", r.mobile]]]) {
      const shown = pair.filter(([, v]) => String(v || "").trim()), top = y;
      let bottom = y;
      shown.forEach(([label, value], i) => { y = top; field(label, value, { x: PAD + i * (half + 40), width: half }); bottom = Math.max(bottom, y); });
      y = bottom + (shown.length ? 20 : 0);
    }
    y += 12;

    for (const m of r.machines || []) {
      const top = y, box = { x: PAD + 36, width: INNER - 72 };
      let height = 0;
      queue.push(() => { g.fillStyle = SOFT; g.fillRect(PAD, top, INNER, height); g.fillStyle = ACCENT; g.fillRect(PAD, top, 8, height); });
      y += 28;
      const name = [m.type, [m.make, m.model].filter(Boolean).join(" ")].filter(Boolean).join(" — ");
      text(name || "Machine", { ...box, size: 44, weight: 600 });
      const rows = [["Serial no.", m.serial], ["Repair / problem", m.problem], ["Accessories returned", (m.accessories || []).filter(Boolean).join(", ")]];
      for (const [label, value] of rows) if (String(value || "").trim()) { y += 12; field(label, value, { ...box, size: 38, weight: 400 }); }
      y += 28; height = y - top; y += 24;
    }

    if (photo) {
      y += 12; text("Photo at delivery", { size: 30, color: MUTED }); y += 10;
      const k = Math.min(1, INNER / photo.width, 600 / photo.height), w = photo.width * k, h = photo.height * k, top = y;
      queue.push(() => { g.imageSmoothingQuality = "high"; g.drawImage(photo, PAD, top, w, h); });
      y += h + 24;
    }

    y += 20;
    text("I have received the machine(s) listed above.", { weight: 500 });
    y += 28;
    const k = Math.min(1.5, 600 / signature.width, 220 / signature.height), sw = signature.width * k, sh = signature.height * k, top = y;
    queue.push(() => { g.imageSmoothingQuality = "high"; g.drawImage(signature, PAD + 20, top, sw, sh); });
    y += sh + 8; rule(PAD, 640, INK, 3); y += 10;
    if (r.receiver) text(r.receiver, { size: 42, weight: 600 });
    text("Receiver's signature", { size: 30, color: MUTED });

    y += 40; rule(PAD, INNER, LINE, 2); y += 24;
    text("6 Shivam Housing Society, 355 Narpatgiri Chowk, Somwar Peth, Pune 411011", { size: 30, color: MUTED, center: true });
    y += 8;
    text("98223 31168 · Mon–Sat 10 AM–7 PM", { size: 32, weight: 500, center: true });
    y += 44;

    const shrink = Math.min(1, 15000 / y); // iPhones cannot make a picture of more than about 16 million pixels
    c.width = Math.round(W * shrink); c.height = Math.ceil(y * shrink);
    g.scale(shrink, shrink);
    g.fillStyle = "#fff"; g.fillRect(0, 0, W, y + 1);
    queue.forEach(f => f());

    let blob;
    for (let q = 0.9; q > 0.35; q -= 0.1) {
      blob = await new Promise(ok => c.toBlob(ok, "image/jpeg", q));
      if (!blob) throw new Error("The receipt could not be made. Please try again.");
      if (blob.size < 700 * 1000) break;
    }
    return blob;
  }

  return { signaturePad, compressPhoto, renderReceipt };
})();
