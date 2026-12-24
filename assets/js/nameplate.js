/* Reads a photo of a machine's label (nameplate) and picks out type, make, model and serial number.
   The text recognition (Tesseract) runs on this device: the photo is never uploaded.
   It is about 7 MB, so it is downloaded only when a photo is first used, then kept by the browser. */
window.ITSNameplate = (() => {
  "use strict";
  const LIB = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
  const MAKES = ["HP", "Canon", "Epson", "Brother", "Dell", "Lenovo", "Acer", "Asus", "Samsung", "Ricoh", "Xerox", "Kyocera", "Konica Minolta", "Lexmark", "Pantum", "Toshiba", "Sharp", "Panasonic", "Sony", "Fujitsu", "Apple", "MSI", "LG", "Microsoft", "Zebra", "TSC", "Honeywell", "TVS", "Citizen", "Godex", "Argox", "Roland", "Mimaki", "Wipro", "HCL", "Zebronics", "Intel", "Gigabyte"];
  const FAMILIES = [ // product names that also tell the machine type, and often the make
    ["Plotter", "HP", /design\s?jet\b.*/i], ["Scanner", "HP", /scan\s?jet\b.*/i],
    ["Printer", "HP", /\b(?:(?:color )?laser\s?jet|desk\s?jet|office\s?jet|smart tank|ink tank|page\s?wide|neverstop)\b.*/i],
    ["Laptop", "HP", /\b(?:pavilion|elite\s?book|pro\s?book|z\s?book|omen|envy|spectre)\b.*/i], ["Desktop", "HP", /\b(?:pro\s?desk|elite\s?desk)\b.*/i],
    ["Plotter", "Canon", /image\s?prograf\b.*/i], ["Scanner", "Canon", /cano\s?scan\b.*/i], ["Printer", "Canon", /\b(?:pixma|image\s?class|image\s?runner|maxify)\b.*/i],
    ["Printer", "Epson", /\b(?:eco\s?tank|work\s?force|sure\s?color)\b.*/i], ["Scanner", "Epson", /\bperfection\b.*/i],
    ["Laptop", "Dell", /\b(?:latitude|inspiron|vostro|xps|precision)\b.*/i], ["Desktop", "Dell", /\bopti\s?plex\b.*/i],
    ["Laptop", "Lenovo", /\b(?:think\s?pad|idea\s?pad|yoga|legion)\b.*/i], ["Desktop", "Lenovo", /\bthink\s?cent(?:re|er)\b.*/i],
    ["Laptop", "Acer", /\b(?:aspire|swift|nitro|travelmate|predator)\b.*/i], ["Desktop", "Acer", /\bveriton\b.*/i],
    ["Laptop", "Asus", /\b(?:vivo\s?book|zen\s?book|expert\s?book)\b.*/i], ["Laptop", "Apple", /\bmac\s?book\b.*/i], ["Desktop", "Apple", /\b(?:imac|mac\s?mini)\b.*/i]
  ];
  const TYPES = [["Plotter", /\bplotter\b/i], ["Scanner", /\bscanner\b/i], ["Printer", /\b(?:printer|mfp|multifunction|toner|cartridge)\b/i], ["Laptop", /\b(?:laptop|notebook)\b/i], ["Desktop", /\bdesktop\b/i]];

  const tidy = s => s.replace(/[|_~*"'“”‘’©®™<>{}\[\]\\]/g, " ").replace(/\s+/g, " ").replace(/^[\s:.,;\-–—=]+|[\s:.,;\-–—=(]+$/g, "");
  const cutNext = s => s.split(/\s(?=(?:s\s?\/\s?n|serial|prod(?:uct)?\s?(?:no|id|number)|p\s?\/\s?n|part|reg|input|rating|made|service|date|snid|mtm|\d+(?:\.\d+)?\s?v\b|\d{3}\s?-\s?\d{3}\s?v)\b)/i)[0];

  // Finds the value after a label such as "Serial No.", on the same line or on the next one.
  function after(lines, label, valid) {
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(label); if (!m) continue;
      const same = valid(lines[i].slice(m.index + m[0].length)); if (same) return same;
      if (lines[i + 1] !== undefined) { const next = valid(lines[i + 1]); if (next) return next; }
    }
    return "";
  }
  const serialValue = s => {
    const m = s.toUpperCase().replace(/\s-\s?|\s?-\s/g, "-").match(/^[^A-Z0-9]*([A-Z0-9][A-Z0-9-]{4,24})(?![A-Z0-9])/);
    return m && /\d/.test(m[1]) ? m[1].replace(/-+$/, "") : "";
  };
  const modelValue = s => {
    const v = tidy(cutNext(tidy(s))).slice(0, 40).trim();
    return /[a-z0-9]{2}/i.test(v) && /\d/.test(v) ? v : "";
  };

  function parse(text) {
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    const all = lines.join("\n");
    let type = "", make = "", model = "";
    for (const [t, mk, re] of FAMILIES) {
      const m = all.match(re); if (!m) continue;
      type = t; make = mk; model = tidy(cutNext(tidy(m[0]))).slice(0, 40).trim(); break;
    }
    if (!make) {
      const found = MAKES.map(m => [m, all.search(new RegExp("(?<![a-z0-9])" + m.replace(" ", "\\s?") + "(?![a-z0-9])", "i"))]).filter(x => x[1] >= 0).sort((a, b) => a[1] - b[1]);
      make = found.length ? found[0][0] : /hewlett|packard/i.test(all) ? "HP" : "";
    }
    if (!type) type = (TYPES.find(([, re]) => re.test(all)) || [""])[0];
    if (!/\d/.test(model)) { // "LaserJet" alone is not enough: look for a labelled model number
      const plain = lines.filter(l => !/reg(?:ulatory|\.)?\s?model/i.test(l));
      const label = /\b(?:model\s?(?:name|number|no\b|#)?|product\s?name)\s?[.:#]*/i;
      const v = after(plain, label, modelValue) || after(lines, label, modelValue);
      if (v) model = v;
    }
    if (make && model.toLowerCase().startsWith(make.toLowerCase() + " ")) model = model.slice(make.length + 1);
    const serial = after(lines, /\bservice\s?tag(?:\s?\(?s\s?\/\s?n\)?)?/i, serialValue)
      || after(lines, /\bserial\s?(?:number|num|no|n0|#)?\b\.?/i, serialValue)
      || after(lines, /(?<![a-z0-9])s\s?[\/|]?\s?n(?:o\b)?(?![a-z0-9])/i, serialValue);
    return { type, make, model, serial };
  }

  // Large phone photos are shrunk, small ones enlarged; grey with stretched contrast reads best.
  async function prepare(file) {
    const img = await createImageBitmap(file);
    const scale = Math.min(3, 2000 / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
    const g = c.getContext("2d", { willReadFrequently: true });
    g.imageSmoothingQuality = "high"; g.drawImage(img, 0, 0, c.width, c.height);
    const px = g.getImageData(0, 0, c.width, c.height), d = px.data, hist = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) { const v = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; d[i] = v; hist[v]++; }
    const cut = d.length / 4 * 0.01; let lo = 0, hi = 255;
    for (let n = 0; lo < 254 && (n += hist[lo]) < cut;) lo++;
    for (let n = 0; hi > lo + 1 && (n += hist[hi]) < cut;) hi--;
    for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = (d[i] - lo) * 255 / (hi - lo);
    g.putImageData(px, 0, 0);
    return c;
  }

  let worker, onProgress = () => {};
  function loadLib() {
    return window.Tesseract ? Promise.resolve() : new Promise((ok, fail) => {
      const s = document.createElement("script"); s.src = LIB; s.onload = ok;
      s.onerror = () => { s.remove(); fail(new Error("Could not load the photo reader. Check the internet and try again.")); };
      document.head.appendChild(s);
    });
  }
  function getWorker() {
    worker = worker || loadLib().then(() => window.Tesseract.createWorker("eng", 1, { logger: m => onProgress(m) }));
    worker.catch(() => { worker = null; }); // so the next try starts again
    return worker;
  }
  const score = r => (r.serial ? 2 : 0) + (r.model ? 2 : 0) + (r.make ? 1 : 0);

  async function read(file, progress) {
    onProgress = m => progress(m.status === "recognizing text" ? "Reading the label… " + Math.round(m.progress * 100) + "%" : "Getting the photo reader ready…");
    let canvas;
    try { canvas = await prepare(file); } catch { throw new Error("This photo could not be opened. Please take a new one."); }
    const w = await getWorker();
    let best = null, text = "";
    for (const mode of ["3", "11"]) { // normal page layout first, then scattered text
      await w.setParameters({ tessedit_pageseg_mode: mode });
      const { data } = await w.recognize(canvas, { rotateAuto: true });
      const r = parse(data.text);
      text = text || data.text.trim();
      best = best ? { type: best.type || r.type, make: best.make || r.make, model: best.model || r.model, serial: best.serial || r.serial } : r;
      if (score(best) === 5) break;
    }
    return { ...best, text };
  }
  return { read, parse };
})();
