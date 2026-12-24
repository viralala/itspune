/* Reads a photo of a machine's label (nameplate) and picks out type, make, model and serial number,
   plus every other readable line.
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
  // Labels are matched loosely: makers abbreviate them (Ser. No, SR NO, SCR NO, S/N, SL No) and the reader mixes up i/l/1 and o/0.
  const NO = "(?:n[o0\u00b0\u00bae]|num(?:ber)?|nr|#)(?![a-z0-9])[.\\s]*";
  const START = "(?<![a-z0-9])";
  const SERVICE_TAG = new RegExp(START + "(?:service|svc)\\s?tag(?:\\s?\\(?s\\s?\\/\\s?n\\)?)?", "i");
  const SERIAL = [
    new RegExp(START + "[s5][ec]r[il1|!]?[a-z0-9|!]?[il1|!]?(?![a-z0-9])[.\\s\\/-]*" + NO, "i"), // Serial No, Ser No, SCR No, Seria1 No
    new RegExp(START + "(?:s[ec]r[il1|!]a?[il1|!]|seral|serie)(?![a-z0-9])[.\\s]*(?:code|id)?", "i"), // Serial: / Serial
    new RegExp(START + "s(?:rl|r|l|e)?[.\\s\\/|-]*" + NO, "i"), // SR NO, SL NO, S.No, SNo
    new RegExp(START + "(?:m(?:fg|fr|achine)[.\\s]*)?[s5]\\s?[\\/|\\\\.-]?\\s?n(?![a-z0-9])", "i"), // S/N, SN, S.N., S-N
    new RegExp(START + "(?:s[ec]r|srl|sr)(?![a-z0-9])[.\\s]*(?=[:=#])", "i"), // SER: / SCR: / SR:
    new RegExp(START + "(?:machine|unit)\\s?" + NO, "i")
  ];
  const MODEL = new RegExp(START + "(?:(?:type\\s?\\/\\s?)?m[o0]de[l1i|](?:\\s?\\/\\s?type)?(?![a-z0-9])\\s?(?:name|code|id|" + NO + ")?|(?:mdl?|mod)(?![a-z0-9])[.\\s]*(?:" + NO + ")?|m\\s?\\/\\s?n(?![a-z0-9])|product\\s?name)", "i");
  const PRODUCT = new RegExp(START + "(?:prod(?:uct)?[.\\s]*(?:code|id|" + NO + ")|type\\s?" + NO + "|p\\s?\\/\\s?n(?![a-z0-9]))", "i");
  const RATING = /^\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?(?:V|VAC|VDC|HZ|A|MA|W|KG|MM)?$/;
  const cutNext = s => s.split(/\s(?=(?:[s5]\s?\/\s?n|s[ec]r(?:ial)?\b|sr\.?\s?no|prod(?:uct)?\.?\s?(?:no|id|number|code)|p\s?\/\s?n|part|reg|input|rating|made|service|date|snid|mtm|\d+(?:\.\d+)?\s?v\b|\d{3}\s?-\s?\d{3}\s?v)\b)/i)[0];

  // Finds the value after a label such as "Serial No.", on the same line or on the next one.
  function after(lines, label, valid) {
    if (Array.isArray(label)) { for (const l of label) { const v = after(lines, l, valid); if (v) return v; } return ""; }
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(label); if (!m) continue;
      const same = valid(lines[i].slice(m.index + m[0].length)); if (same) return same;
      if (lines[i + 1] !== undefined) { const next = valid(lines[i + 1]); if (next) return next; }
    }
    return "";
  }
  const serialValue = s => {
    const v = s.toUpperCase().replace(/\s?-\s?/g, "-").replace(/^[^A-Z0-9]+/, "");
    if (/^\d{2,3}(?:-\d{2,3})?\s?V/.test(v)) return "";
    const good = x => /\d/.test(x) && !RATING.test(x) || /^\d{6,}$/.test(x);
    let m = v.match(/^([A-Z0-9][A-Z0-9-]{4,24})(?![A-Z0-9])/);
    if (m && good(m[1])) return m[1].replace(/-+$/, "");
    m = v.match(/^([A-Z0-9]{1,8}(?: [A-Z0-9]{2,8}){1,4})(?![A-Z0-9])/); // printed in groups: "VNB3 K123 45"
    const parts = m ? m[1].split(" ") : [], joined = parts.join("");
    return parts.length && parts.every(p => /\d/.test(p) || p.length <= 4) && joined.length >= 6 && joined.length <= 20 && good(joined) ? joined : "";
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
      const v = after(plain, MODEL, modelValue) || after(lines, MODEL, modelValue) || (model ? "" : after(plain, PRODUCT, modelValue));
      if (v) model = v;
    }
    if (make && model.toLowerCase().startsWith(make.toLowerCase() + " ")) model = model.slice(make.length + 1);
    const serial = after(lines, SERVICE_TAG, serialValue) || after(lines, SERIAL, serialValue);
    // Everything that looks like a code, so the right one can be tapped when the label was not understood.
    const codes = [...new Set((all.toUpperCase().match(/[A-Z0-9](?:[A-Z0-9-]{4,23})[A-Z0-9]/g) || []).filter(c => /\d/.test(c) && !RATING.test(c) && (/[A-Z]/.test(c) || c.length >= 7)))].slice(0, 10);
    return { type, make, model, serial, codes };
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
  const plain = l => l.replace(/[^a-z0-9]/gi, "").toUpperCase();
  // Drops specks and logos that were read as stray letters.
  const readable = l => plain(l).length >= 3 && plain(l).length / l.replace(/\s/g, "").length > 0.6 && /[a-z0-9]{3}/i.test(l);
  function turned(canvas, degrees) {
    const c = document.createElement("canvas"), side = degrees % 180 !== 0;
    c.width = side ? canvas.height : canvas.width; c.height = side ? canvas.width : canvas.height;
    const g = c.getContext("2d"); g.translate(c.width / 2, c.height / 2); g.rotate(degrees * Math.PI / 180);
    g.drawImage(canvas, -canvas.width / 2, -canvas.height / 2);
    return c;
  }

  async function read(file, progress) {
    onProgress = m => progress(m.status === "recognizing text" ? "Reading the label… " + Math.round(m.progress * 100) + "%" : "Getting the photo reader ready…");
    let canvas;
    try { canvas = await prepare(file); } catch { throw new Error("This photo could not be opened. Please take a new one."); }
    const w = await getWorker();
    let best = { type: "", make: "", model: "", serial: "" }, codes = [], lines = [];
    async function pass(image, mode, threshold) {
      await w.setParameters({ tessedit_pageseg_mode: mode, thresholding_method: threshold });
      const { data } = await w.recognize(image, { rotateAuto: true });
      const r = parse(data.text);
      for (const key in best) best[key] = best[key] || r[key];
      codes = [...new Set([...codes, ...r.codes])];
      (data.lines || []).filter(l => l.confidence > 45).map(l => l.text.replace(/\s+/g, " ").trim()).filter(readable).forEach(l => {
        if (!lines.some(x => plain(x).includes(plain(l)))) lines.push(l);
      });
    }
    await pass(canvas, "3", "0"); // normal page layout
    if (score(best) < 5) await pass(canvas, "11", "2"); // scattered text, uneven light
    for (const degrees of [90, 270, 180]) { // the photo may be sideways or upside down
      if (score(best) >= 2) break;
      const image = turned(canvas, degrees), keep = lines; lines = [];
      await pass(image, "3", "0");
      if (score(best) < 2) lines = keep;
    }
    return { ...best, codes: codes.filter(c => c !== best.serial), details: lines.join("\n") };
  }
  return { read, parse };
})();
