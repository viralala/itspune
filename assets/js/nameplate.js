/* Reads a photo of a machine's label (nameplate) and picks out type, make, model and serial number,
   plus every other readable line. Barcodes on the label are read too: they hold the exact serial number, so they
   correct letters the text recognition mixed up (0/O, 8/B, 5/S).
   The text recognition (Tesseract) and the barcode reader (ZXing) run on this device: the photo is never uploaded.
   It is about 7 MB, so it is downloaded only when a photo is first used, then kept by the browser. */
window.ITSNameplate = (() => {
  "use strict";
  const LIB = "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/dist/tesseract.min.js";
  const BARCODE_LIB = "https://cdn.jsdelivr.net/npm/zxing-wasm@2.2.4/dist/iife/reader/index.js";
  const MAKES = ["HP", "Canon", "Epson", "Brother", "Dell", "Lenovo", "Acer", "Asus", "Samsung", "Ricoh", "Xerox", "Kyocera", "Konica Minolta", "Lexmark", "Pantum", "Toshiba", "Sharp", "Panasonic", "Sony", "Fujitsu", "Apple", "MSI", "LG", "Microsoft", "Zebra", "TSC", "Honeywell", "TVS", "Citizen", "Godex", "Argox", "Roland", "Mimaki", "Wipro", "HCL", "Zebronics", "Intel", "Gigabyte"];
  const FAMILIES = [ // product names that also tell the machine type, and often the make
    ["Plotter", "HP", /design\s?jet\b.*/i], ["Scanner", "HP", /scan\s?jet\b.*/i],
    ["Printer", "HP", /\b(?:(?:color )?laser\s?jet|desk\s?jet|office\s?jet|smart tank|ink tank|page\s?wide|neverstop)\b.*/i],
    ["Laptop", "HP", /\b(?:pavilion|elite\s?book|pro\s?book|z\s?book|omen|envy|spectre)\b.*/i], ["Desktop", "HP", /\b(?:pro\s?desk|elite\s?desk)\b.*/i],
    ["Plotter", "Canon", /image\s?prograf\b.*/i], ["Scanner", "Canon", /cano\s?scan\b.*/i], ["Printer", "Canon", /\b(?:pixma|image\s?class|image\s?runner|maxify)\b.*/i],
    ["Printer", "Epson", /\b(?:eco\s?tank|work\s?force|sure\s?color)\b.*/i], ["Scanner", "Epson", /\bperfection\b.*/i],
    ["Laptop", "Dell", /\b(?:latitude|inspiron|vostro|xps|precision)\b.*/i], ["Desktop", "Dell", /\bopti\s?plex\b.*/i],
    ["Other", "Lenovo", /think\s?vision\b.*/i], ["Laptop", "Lenovo", /\b(?:think\s?pad|idea\s?pad|yoga|legion)\b.*/i], ["Desktop", "Lenovo", /\bthink\s?cent(?:re|er)\b.*/i],
    ["Laptop", "Acer", /\b(?:aspire|swift|nitro|travelmate|predator)\b.*/i], ["Desktop", "Acer", /\bveriton\b.*/i],
    ["Laptop", "Asus", /\b(?:vivo\s?book|zen\s?book|expert\s?book)\b.*/i], ["Laptop", "Apple", /\bmac\s?book\b.*/i], ["Desktop", "Apple", /\b(?:imac|mac\s?mini)\b.*/i]
  ];
  const TYPES = [["Plotter", /\bplotter\b/i], ["Scanner", /\bscanner\b/i], ["Printer", /\b(?:printer|mfp|multifunction|toner|cartridge)\b/i], ["Laptop", /\b(?:laptop|notebook)\b/i], ["Desktop", /\bdesktop\b/i]];

  const tidy = s => s.replace(/[|_~*"'“”‘’©®™<>{}\[\]\\]/g, " ").replace(/\s+/g, " ").replace(/^[\s:.,;\-–—=]+|[\s:.,;\-–—=(]+$/g, "");
  /* Labels are matched loosely: makers abbreviate them (Ser. No, SERNO, SR NO, SCR NO, S/N, SL No, Mdl, M/N) and the
     reader mixes up letters (Sefial, Sen No, Serial Ho, Mooel, Nodel). Lists run from the surest label to the weakest. */
  const START = "(?<![a-z0-9])", END = "(?![a-z0-9])", GAP = "[.\\s\\/-]*";
  const NO = "(?:n[o0\u00b0\u00ba]s?|num(?:ber|mer)?|nbr|nr|#)" + END + "[.\\s]*";
  const NO_MISREAD = "(?:" + NO + "|[hnm][o0cqg]" + END + "[.\\s]*)";
  const any = (...list) => list.map(x => new RegExp(START + x, "i"));
  const SERVICE_TAG = any("(?:service|svc)\\s?tag(?:\\s?\\(?s\\s?\\/\\s?n\\)?)?");
  const SERIAL_WORD = "(?:[s5$]?[ec3][rfpk][il1|!jt]?a[il1|!jt]|s[ec]r[il1|!]a?|serie[ns]?)";
  const SERIAL = [
    ...any(
      SERIAL_WORD + GAP + NO_MISREAD, // Serial No, SerialNo, Serie Nr, Sefial No
      "(?:s[ec]r[il1|!]?a[il1|!]|serie)" + END + "[.\\s]*(?:code|id|n)?" + END, // Serial: / Serial
      "[s5][ecf][a-z0-9|!][il1|!]?" + GAP + NO_MISREAD, // Ser No, SERNO, SCR No, Sen No
      "s(?:rl|r|l|e)?[.\\s\\/|-]*" + NO, // SR NO, SL NO, S.No, SNo, S#
      "(?:m(?:fg|fr|achine)[.\\s]*)?[s5$]\\s?[\\/|\\\\.-]?\\s?n" + END, // S/N, SN, S.N., S-N
      "s[il1|]n(?=\\s*[:=])", // S/N read as SIN:
      "(?:s[ec]r|srl|sr|sl|st)" + END + "[.\\s]*(?=[:=#])", // SER: / SCR: / SR: / SL:
      "\\(1?s\\)" // the (S) printed beside a serial barcode
    ),
    /^\W*(?:s[ec]r|srl|sr|sl|st)[.\s]*$/i, // alone on its line, the value is below
    /^\W*(?:s[ec]r|srl|sr)[.\s]+(?=[a-z0-9-]*\d[a-z0-9-]*$)(?=\S{7})/i, // SER AB1234567
    /^\W*(?:sl|st)[.\s]+(?=[a-z0-9-]*[a-z])(?=[a-z0-9-]*\d[a-z0-9-]*$)(?=\S{8})/i,
    ...any(
      "(?:machine|m\\s?\\/\\s?c|mc|unit|body|chassis|equipment|instrument|production|manufacturing|mfg|mfr|fab|tag)[.\\s]*(?:" + NO + "|id" + END + ")",
      "(?:id\\s?" + NO + "|matricola" + END + "|snid" + END + ")"
    )
  ];
  const MODEL = any(
    "(?:[mn][o0cq][dobq0][ef]|[o0]d[ef])[l1i|!]{1,2}[eo0]?(?:" + GAP + NO_MISREAD + "|" + END + GAP + "(?:(?:name|code|id|type)" + END + ")?)(?:\\s?\\(m\\))?", // Model, Model No, ModelNo, Mooel
    "(?:mdl?|mod)" + GAP + NO, "(?:mdl|mod)" + END + "[.\\s]*", "md" + END + "[.\\s]*(?=[:=])", // Mdl No, Mod.
    "m[.\\s\\/-]*n?[o0]?" + "(?<=n|n[o0])" + END + "[.\\s]*", "m\\s?#", // M/N, M.N., M No, M#
    "product\\s?name" + END
  );
  const PART = any("p(?:art)?\\s?\\/?\\s?(?:n|" + NO + ")" + END); // Part No, P/N: never the model
  const PRODUCT_NAME = any("product\\s?name" + END);
  const PRODUCT = [
    ...any("prod(?:uct)?[.\\s]*(?:code|id" + END + "|" + NO + ")", "type\\s?" + NO),
    ...["product", "(?:machine|device|equipment|unit|printer)", "mtm", "sku", "ref(?:erence)?", "item", "cat(?:alog(?:ue)?)?", "art(?:icle)?", "type", "name"]
      .map(w => new RegExp("^\\W*" + w + "(?![a-z0-9])[.\\s]*(?:(?:name|type|code)(?![a-z0-9])|" + NO + ")?", "i"))
  ];
  const RATING = /^\d+(?:\.\d+)?(?:-\d+(?:\.\d+)?)?(?:V|VAC|VDC|HZ|A|MA|W|KG|MM)?$/;
  const NEXT = /\s(?=(?:[s5]\s?\/\s?n|s[ec]r(?:ial)?\b|sr\.?\s?no|prod(?:uct)?\.?\s?(?:no|id|number|code)|p\s?\/\s?n|part|reg|input|rating|made|service|date|snid|mtm|\d+(?:\.\d+)?\s?v\b|\d{3}\s?-\s?\d{3}\s?v)\b)/i;
  // Drops whatever follows the value on the same line, such as the next label.
  const cutNext = s => SERIAL.reduce((t, label) => { const m = t.match(label); return m && m.index > 1 && /\s/.test(t[m.index - 1]) ? t.slice(0, m.index) : t; }, s.split(NEXT)[0]);
  const startsWithLabel = line => [...SERIAL, ...MODEL, ...PRODUCT, ...PART].some(l => { const m = line.match(l); return m && m.index < 2; });
  const onlyLabel = (line, labels) => labels.some(l => { const m = line.match(l); return m && m.index < 2 && !/[a-z0-9]/i.test(line.slice(m.index + m[0].length)); });

  const OTHER_LABEL = /^\W*[a-z][a-z .&\/]{3,}\s*:/i; // "Net Quantity : 1 Unit" is not the value of the label above it
  // Finds the value after a label such as "Serial No.", on the same line or on the next one.
  function after(lines, label, valid) {
    if (Array.isArray(label)) { for (const l of label) { const v = after(lines, l, valid); if (v) return v; } return ""; }
    for (let i = 0; i < lines.length; i++) {
      const m = lines[i].match(label); if (!m) continue;
      const same = valid(lines[i].slice(m.index + m[0].length)); if (same) return same;
      if (lines[i + 1] !== undefined) { const next = !startsWithLabel(lines[i + 1]) && !OTHER_LABEL.test(lines[i + 1]) && valid(lines[i + 1]); if (next) return next; }
    }
    return "";
  }
  const serialValue = s => {
    const v = s.replace(/^\W*\(?(?:1?s|s\s?\/?\s?n|serial)\)/i, "").toUpperCase().replace(/\s?-\s?/g, "-").replace(/^[^A-Z0-9]+/, "");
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

  const nameValue = s => { const v = modelValue(s) || tidy(cutNext(tidy(s))).slice(0, 40).trim(); return /[a-z]{3}/i.test(v) ? v : ""; }; // a product name may have no digits
  // Codes from a weaker label such as Type or Ref: must not be a voltage, date or count.
  const productValue = s => { const v = modelValue(s); return /(?=[a-z-]*\d)[a-z0-9-]{3}/i.test(v) && !/(?<![a-z0-9])[\d.]+\s?(?:v|vac|vdc|hz|a|ma|w)\b/i.test(v) ? v : ""; };

  // Sticker tables: labels side by side above their values, or a column of labels read before the column of values.
  function untangle(lines) {
    const out = [], kind = l => onlyLabel(l, SERIAL) ? "Serial No: " : onlyLabel(l, MODEL) ? "Model: " : onlyLabel(l, PRODUCT) ? "Product No: " : "";
    for (let i = 0; i < lines.length; i++) {
      const values = (lines[i + 1] || "").split(/\s+/);
      if (values.length === 2 && values.every(v => /\d/.test(v))) {
        const cut = [...lines[i].matchAll(/\s+/g)].find(m => { const a = kind(lines[i].slice(0, m.index)), b = kind(lines[i].slice(m.index + m[0].length)); return a && b && a !== b; });
        if (cut) { out.push(kind(lines[i].slice(0, cut.index)) + values[0], kind(lines[i].slice(cut.index + cut[0].length)) + values[1]); i++; continue; }
      }
      let n = 0; while (lines[i + n] && kind(lines[i + n])) n++;
      const column = lines.slice(i + n, i + 2 * n);
      if (n > 1 && column.length === n && column.every(v => !startsWithLabel(v) && /\d/.test(v))) {
        column.forEach((v, k) => out.push(kind(lines[i + k]) + v)); i += 2 * n - 1; continue;
      }
      out.push(lines[i]);
    }
    return out;
  }

  // Makers with a fixed serial format: letters read where only digits can be are put right.
  const DIGITS = { O: "0", Q: "0", D: "0", I: "1", L: "1", Z: "2", S: "5", G: "6", B: "8" };
  const FORMATS = { Brother: "A00000A0A000000", Canon: "AAA00000" }; // like E73802K2N501949, YNA52243
  function fixDigits(make, serial) {
    const format = FORMATS[make]; if (!format) return serial;
    if (serial.length !== format.length) return serial;
    const fixed = [...serial].map((c, i) => format[i] === "0" ? DIGITS[c] || c : c).join("");
    return [...fixed].every((c, i) => format[i] === "0" ? /\d/.test(c) : /[A-Z]/.test(c)) ? fixed : serial;
  }

  function parse(text) {
    const flat = text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\u2116/g, "No").replace(/_/g, " "); // é to e, № to No
    const lines = untangle(flat.split(/\r?\n/).map(l => l.trim()).filter(Boolean));
    const all = lines.join("\n");
    let type = "", make = "", model = "";
    for (const [t, mk, re] of FAMILIES) {
      const m = all.match(re); if (!m) continue;
      type = t; make = mk; model = tidy(cutNext(tidy(m[0])).replace(/\s(?:flat\s?pan|(?:lcd |led )?mon[il]tor\b).*/i, "")).slice(0, 40).trim(); break;
    }
    if (!make) {
      const found = MAKES.map(m => [m, all.search(new RegExp("(?<![a-z0-9])" + m.replace(" ", "\\s?") + "(?![a-z0-9])", "i"))]).filter(x => x[1] >= 0).sort((a, b) => a[1] - b[1]);
      make = found.length ? found[0][0] : /hewlett|packard/i.test(all) ? "HP" : "";
    }
    if (!type) type = (TYPES.find(([, re]) => re.test(all)) || [""])[0];
    if (!/\d/.test(model)) { // "LaserJet" alone is not enough: look for a labelled model number
      const plain = lines.filter(l => !/reg(?:ulatory|\.)?\s?model/i.test(l));
      const v = after(plain, MODEL, modelValue) || after(lines, MODEL, modelValue) || after(plain, PRODUCT_NAME, nameValue) || (model ? "" : after(plain, PRODUCT, productValue));
      if (v) model = v;
    }
    if (make && model.toLowerCase().startsWith(make.toLowerCase() + " ")) model = model.slice(make.length + 1);
    const serial = fixDigits(make, after(lines, SERVICE_TAG, serialValue) || after(lines, SERIAL, serialValue));
    // Everything that looks like a code, so the right one can be tapped when the label was not understood.
    const codes = [...new Set((all.toUpperCase().match(/[A-Z0-9](?:[A-Z0-9-]{4,23})[A-Z0-9]/g) || []).filter(c => /\d/.test(c) && !RATING.test(c) && (/[A-Z]/.test(c) || c.length >= 7)))].slice(0, 10);
    return { type, make, model, serial, codes };
  }

  // Draws a part of the photo at the given scale; grey with stretched contrast reads best.
  function draw(img, scale, x, y, w, h, angle = 0) {
    const c = document.createElement("canvas");
    c.width = Math.round(w * scale); c.height = Math.round(h * scale);
    const g = c.getContext("2d", { willReadFrequently: true });
    g.fillStyle = "#fff"; g.fillRect(0, 0, c.width, c.height);
    g.imageSmoothingQuality = "high";
    g.scale(scale, scale); g.translate(img.width / 2 - x, img.height / 2 - y); g.rotate(angle);
    g.drawImage(img, -img.width / 2, -img.height / 2);
    const px = g.getImageData(0, 0, c.width, c.height), d = px.data, hist = new Uint32Array(256);
    for (let i = 0; i < d.length; i += 4) { const v = (d[i] * 77 + d[i + 1] * 150 + d[i + 2] * 29) >> 8; d[i] = v; hist[v]++; }
    const cut = d.length / 4 * 0.01; let lo = 0, hi = 255;
    for (let n = 0; lo < 254 && (n += hist[lo]) < cut;) lo++;
    for (let n = 0; hi > lo + 1 && (n += hist[hi]) < cut;) hi--;
    for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = (d[i] - lo) * 255 / (hi - lo);
    g.putImageData(px, 0, 0);
    return c;
  }
  const fitScale = (w, h, side) => Math.min(3, side / Math.max(w, h));

  /* ---------- Barcodes ---------- */
  const BARCODES = ["Code128", "Code39", "Code93", "QRCode", "DataMatrix"];
  let barcodeLib;
  function loadScript(src, message) {
    return new Promise((ok, fail) => {
      const s = document.createElement("script"); s.src = src; s.onload = ok;
      s.onerror = () => { s.remove(); fail(new Error(message)); };
      document.head.appendChild(s);
    });
  }
  // Every code found in the photo's barcodes. Only the kinds used for serial numbers:
  // EAN/UPC say what the product is, not which one, and others are "seen" in the grain of a dark photo.
  async function readBarcodes(img, area = { x: 0, y: 0, w: img.width, h: img.height, scale: 3000 / Math.max(img.width, img.height) }) {
    try {
      barcodeLib = barcodeLib || loadScript(BARCODE_LIB, "No barcode reader");
      barcodeLib.catch(() => { barcodeLib = null; });
      await barcodeLib;
      const scale = Math.min(area.scale, area.w === img.width ? 1 : 2), c = document.createElement("canvas");
      c.width = Math.round(area.w * scale); c.height = Math.round(area.h * scale);
      const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(img, area.x, area.y, area.w, area.h, 0, 0, c.width, c.height);
      const found = await window.ZXingWASM.readBarcodes(g.getImageData(0, 0, c.width, c.height), { formats: BARCODES, tryHarder: true, tryInvert: false, minLineCount: 1, maxNumberOfSymbols: 12 });
      return [...new Set(found.filter(b => b.isValid !== false && !/^https?:/i.test(b.text))
        .flatMap(b => b.text.toUpperCase().split(/[^A-Z0-9-]+/)).filter(c => c.length >= 6 && c.length <= 25 && /\d/.test(c) && !RATING.test(c)))];
    } catch { return []; } // the text is still read
  }
  const LOOKALIKE = { O: "0", Q: "0", D: "0", I: "1", L: "1", J: "1", Z: "2", S: "5", G: "6", B: "8" };
  const same = s => s.replace(/[^A-Z0-9]/gi, "").toUpperCase().replace(/[OQDILJZSGB]/g, c => LOOKALIKE[c]);
  function distance(a, b) { // letters to change, add or drop to get from a to b
    let row = [...Array(b.length + 1).keys()];
    for (let i = 1; i <= a.length; i++) {
      const next = [i];
      for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] !== b[j - 1]));
      row = next;
    }
    return row[b.length];
  }
  /* The barcode that says the same as the serial number read as text, allowing for misread letters.
     Without a text serial number, a barcode is used only if it is the single one left after the model and part numbers. */
  function serialFromBarcodes(barcodes, serial, text) {
    const plainCodes = barcodes.map(c => c.replace(/^(?:1S|S\/N|SN)(?=[A-Z0-9]{7})/, ""));
    if (serial) {
      const want = same(serial);
      const best = plainCodes.flatMap(c => /^S[A-Z0-9]{7}/.test(c) ? [c, c.slice(1)] : [c]) // some barcodes put an S before the number
        .map(c => ({ c, d: distance(want, same(c)) })).sort((a, b) => a.d - b.d)[0];
      if (best && best.d <= Math.floor(want.length / 5)) return best.c;
      const longer = plainCodes.find(c => want.length >= 6 && same(c).startsWith(want) && c.length - serial.length <= 4); // the end was cut off
      return longer || "";
    }
    const labelled = text.split("\n").filter(l => [...MODEL, ...PRODUCT, ...PART].some(r => { const m = l.match(r); return m && m.index < 2; })).map(same).join(" ");
    const left = plainCodes.filter(c => /[A-Z]/.test(c) && c.length >= 8 && !/^[0-9A-F]{12}$/.test(c) && !labelled.includes(same(c))); // 12 hex digits: a network address
    return left.length === 1 ? left[0] : "";
  }

  let worker, onProgress = () => {};
  const loadLib = () => window.Tesseract ? Promise.resolve() : loadScript(LIB, "Could not load the photo reader. Check the internet and try again.");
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
    let img;
    try { img = await createImageBitmap(file, { imageOrientation: "from-image" }); } catch { throw new Error("This photo could not be opened. Please take a new one."); }
    const scale = fitScale(img.width, img.height, 2400), canvas = draw(img, scale, 0, 0, img.width, img.height);
    let [w, barcodes] = await Promise.all([getWorker(), Promise.race([readBarcodes(img), new Promise(ok => setTimeout(ok, 20000, []))])]); // on a slow connection, go on without barcodes
    let best = { type: "", make: "", model: "", serial: "" }, codes = [], lines = [], text = "";
    async function pass(image, mode, threshold) {
      await w.setParameters({ tessedit_pageseg_mode: mode, thresholding_method: threshold });
      const { data } = await w.recognize(image, { rotateAuto: true });
      const r = parse(data.text);
      text += data.text + "\n";
      for (const key in best) best[key] = best[key] || r[key];
      codes = [...new Set([...codes, ...r.codes])];
      (data.lines || []).filter(l => l.confidence > 45).map(l => l.text.replace(/\s+/g, " ").trim()).filter(readable).forEach(l => {
        if (!lines.some(x => plain(x).includes(plain(l)))) lines.push(l);
      });
      return { data, found: r };
    }
    // Reads the line with the label again, enlarged from the original photo, where small letters are clearer.
    const sure = (d, v) => { const l = (d.lines || []).find(x => plain(x.text).includes(plain(v))); return l ? l.confidence : 0; };
    async function closeUp({ data, found }, key, labels) {
      if (found[key] && sure(data, found[key]) > 92) return; // already clear
      const all = data.lines || [], at = labels.map(l => all.findIndex(x => l.test(x.text))).find(i => i >= 0);
      if (at === undefined) return;
      const line = all[at], next = all[at + 1], tall = line.bbox.y1 - line.bbox.y0;
      if (tall < 6) return;
      const below = next && next.bbox.y0 - line.bbox.y1 < tall * 1.5 && next.bbox.y0 > line.bbox.y0 ? next.bbox.y1 : line.bbox.y1;
      const y0 = Math.max(0, (line.bbox.y0 - tall) / scale), y1 = Math.min(img.height, (below + tall) / scale);
      const x0 = Math.max(0, (line.bbox.x0 - tall * 2) / scale), x1 = Math.min(img.width, (Math.max(line.bbox.x1, next ? next.bbox.x1 : 0) + tall * 6) / scale);
      const zoom = Math.min(4, 60 / (tall / scale), 3200 / (x1 - x0));
      await w.setParameters({ tessedit_pageseg_mode: "6", thresholding_method: "0" });
      const { data: near } = await w.recognize(draw(img, zoom, x0, y0, x1 - x0, y1 - y0, data.rotateRadians || 0));
      const value = parse((best.make || "") + "\n" + near.text)[key];
      if (!value || value === best[key]) return;
      if (!found[key] || sure(near, value) > sure(data, found[key])) { if (best[key]) codes.unshift(best[key]); best[key] = value; } else codes.unshift(value);
    }
    const first = await pass(canvas, "3", "0"); // normal page layout
    if (!serialFromBarcodes(barcodes, best.serial, text)) { // look again at only the label, enlarged: small barcodes are missed in the whole photo
      const words = (first.data.lines || []).filter(l => l.confidence > 40 && readable(l.text)).map(l => l.bbox);
      if (words.length) {
        const x0 = Math.min(...words.map(b => b.x0)), y0 = Math.min(...words.map(b => b.y0)), x1 = Math.max(...words.map(b => b.x1)), y1 = Math.max(...words.map(b => b.y1));
        const m = Math.max(x1 - x0, y1 - y0) * 0.3, x = Math.max(0, (x0 - m) / scale), y = Math.max(0, (y0 - m) / scale);
        const area = { x, y, w: Math.min(img.width, (x1 + m) / scale) - x, h: Math.min(img.height, (y1 + m) / scale) - y };
        barcodes = [...new Set([...barcodes, ...await readBarcodes(img, { ...area, scale: 3600 / Math.max(area.w, area.h) })])];
      }
    }
    if (!serialFromBarcodes(barcodes, best.serial, text)) await closeUp(first, "serial", [...SERVICE_TAG, ...SERIAL]);
    await closeUp(first, "model", MODEL);
    if (score(best) < 5) await pass(canvas, "11", "2"); // scattered text, uneven light
    for (const degrees of [90, 270, 180]) { // the photo may be sideways or upside down
      if (score(best) >= 2) break;
      const image = turned(canvas, degrees), keep = lines; lines = [];
      await pass(image, "3", "0");
      if (score(best) < 2) lines = keep;
    }
    let exact = serialFromBarcodes(barcodes, best.serial, text);
    if (!exact && score(best) >= 2 && !best.serial) { await pass(canvas, "6", "1"); exact = serialFromBarcodes(barcodes, best.serial, text); } // one more look for the serial number
    if (exact) { if (best.serial && best.serial !== exact) codes.unshift(best.serial); best.serial = exact; }
    else best.serial = fixDigits(best.make, best.serial); // the make may have been read only later
    img.close();
    codes = [...new Set([...barcodes, ...codes])].filter(c => c !== best.serial);
    return { ...best, fromBarcode: !!exact, codes, details: lines.join("\n") };
  }
  return { read, parse, serialFromBarcodes };
})();
