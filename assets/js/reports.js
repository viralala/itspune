/* Reports: groups the machines and makes the PDF and Excel files.
   The file makers (jsPDF, ExcelJS) are downloaded the first time a report is made. Nothing is uploaded. */
window.ITSReports = (() => {
  "use strict";
  const CDN = "https://cdn.jsdelivr.net/npm/";
  const byText = (a, b) => a.localeCompare(b, "en", { numeric: true, sensitivity: "base" });
  // key: rows with the same key go together; title: the heading; order: how the groups are sorted
  const GROUPS = {
    client: { label: "Client", key: r => r.clientKey, title: r => `${r.client} (${r.mobile})`, order: (a, b) => byText(a.client, b.client) },
    date: { label: "Date", key: r => r.iso, title: r => r.date, order: (a, b) => b.iso.localeCompare(a.iso) },
    serial: { label: "Serial no.", key: r => r.serial.toUpperCase().replace(/[^A-Z0-9]/g, ""), title: r => r.serial || "No serial no.", order: (a, b) => !a.serial - !b.serial || byText(a.serial, b.serial) },
    make: { label: "Make", key: r => r.make.toLowerCase(), title: r => r.make || "No make", order: (a, b) => !a.make - !b.make || byText(a.make, b.make) },
    type: { label: "Machine type", key: r => r.type, title: r => r.type, order: (a, b) => byText(a.type, b.type) },
    status: { label: "Status", key: r => r.status, title: r => r.status, order: (a, b) => byText(a.status, b.status) }
  };
  // width: millimetres in the PDF (277 in all); excel: characters. Columns without a width are only in the Excel file.
  // Payments belong to the whole job, so they are shown and counted on its first machine only (r.first).
  const COLUMNS = [
    { head: "Job No", get: r => r.jobNo, width: 17, excel: 11, css: "nowrap" },
    { head: "Date", get: r => r.date, width: 19, excel: 13, css: "nowrap" },
    { head: "Client", get: r => r.client, width: 28, excel: 26 },
    { head: "Mobile", get: r => r.mobile, width: 23, excel: 16, css: "nowrap" },
    { head: "Machine", get: r => [r.type, r.makeModel].filter(Boolean).join(" - "), width: 30, excel: 30 },
    { head: "Serial No", get: r => r.serial, width: 28, excel: 22 },
    { head: "Problem reported", get: r => r.problem, width: 27, excel: 34, css: "wide" },
    { head: "Diagnosis", get: r => r.diagnosis, width: 30, excel: 38, css: "wide" },
    { head: "Estimate breakup", get: r => r.breakup, excel: 28 },
    { head: "Estimate", get: r => r.estimate ? money(r.estimate) : "", width: 18, excel: 13, css: "num" },
    { head: "Days", get: r => String(r.days), width: 10, excel: 8, css: "num" },
    { head: "Status", get: r => r.status, width: 17, excel: 15 },
    { head: "Payment", get: r => r.first ? r.payment : r.payment && "Same job as above", width: 30, excel: 36, css: "wide" },
    { head: "Received", excel: 13 },
    { head: "Discount", excel: 13 },
    { head: "Balance", excel: 13 }
  ];
  const SHOWN = COLUMNS.filter(c => c.width);
  const money = n => "₹" + Number(n).toLocaleString("en-IN", { minimumFractionDigits: n % 1 ? 2 : 0 });
  const add = (rows, key) => Math.round(rows.reduce((t, r) => t + (r[key] || 0), 0) * 100) / 100;
  const sum = rows => { const first = rows.filter(r => r.first); return { count: rows.length, jobs: new Set(rows.map(r => r.job)).size, estimate: add(rows, "estimate"), received: add(first, "received"), discount: add(first, "discount") }; };
  const groupText = g => `${g.title}: ${g.total.count} ${g.total.count === 1 ? "machine" : "machines"}${g.total.estimate ? ", estimate " + money(g.total.estimate) : ""}${g.total.received ? ", received " + money(g.total.received) : ""}`;

  function build(rows, by, filters) {
    const { key, title, order, label } = GROUPS[by], map = new Map();
    [...rows].sort((a, b) => b.job - a.job).forEach(r => { const k = key(r); if (!map.has(k)) map.set(k, []); map.get(k).push(r); });
    const groups = [...map.values()].sort((a, b) => order(a[0], b[0])).map(list => ({ title: title(list[0]), rows: list }));
    const seen = new Set();
    groups.forEach(g => { g.rows.forEach(r => { r.first = !seen.has(r.job); seen.add(r.job); }); g.total = sum(g.rows); });
    return { label, filters, groups, total: sum(rows) };
  }

  const MAX_SHOWN = 200;
  function html(report, esc) {
    if (!report.total.count) return "";
    let left = MAX_SHOWN;
    const body = report.groups.map(g => {
      const rows = g.rows.slice(0, Math.max(0, left)); left -= rows.length;
      return rows.length ? `<tr class="group"><td colspan="${SHOWN.length}">${esc(groupText(g))}</td></tr>` + rows.map(r => `<tr>${SHOWN.map(c => `<td class="${c.css || ""}">${esc(c.get(r))}</td>`).join("")}</tr>`).join("") : "";
    }).join("");
    return `<table><thead><tr>${SHOWN.map(c => `<th class="${c.css || ""}">${c.head}</th>`).join("")}</tr></thead><tbody>${body}</tbody></table>`
      + (report.total.count > MAX_SHOWN ? `<p class="small">Showing the first ${MAX_SHOWN}. The download has all ${report.total.count}.</p>` : "");
  }

  const loaded = {};
  function load(path) {
    loaded[path] = loaded[path] || new Promise((ok, fail) => {
      const s = document.createElement("script"); s.src = CDN + path; s.onload = ok;
      s.onerror = () => { s.remove(); delete loaded[path]; fail(new Error("Check the internet and try again.")); };
      document.head.appendChild(s);
    });
    return loaded[path];
  }
  const fileName = (report, shop, ext) => `Report-${report.label.replace(/\W+/g, "-").replace(/-$/, "")}-${shop.day}.${ext}`;

  /* ---------- PDF ----------
     The PDF's own font has only Latin letters. Cells in other scripts, such as Marathi names, are drawn as small pictures. */
  const latin = s => String(s).replace(/₹\s?/g, "Rs. ").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/[–—]/g, "-").replace(/…/g, "...").replace(/[\u00a0\u2009\u202f]/g, " ");
  const isLatin = s => /^[\n\r\t\x20-\x7e\u00a1-\u00ff]*$/.test(s);
  const PX = 12; // picture pixels per millimetre
  function wrapPicture(text, widthMm, sizePt, weight) {
    const c = document.createElement("canvas"), g = c.getContext("2d"), size = sizePt * 0.3528 * PX, width = widthMm * PX;
    const font = `${weight} ${size}px "Avenir Next", "Nunito Sans", "Nirmala UI", "Noto Sans Devanagari", "Kohinoor Devanagari", sans-serif`;
    g.font = font;
    const letters = s => window.Intl && Intl.Segmenter ? [...new Intl.Segmenter().segment(s)].map(x => x.segment) : [...s];
    const lines = [];
    for (const part of text.split("\n")) {
      let line = "";
      for (const word of part.split(/\s+/)) {
        const joined = line ? line + " " + word : word;
        if (g.measureText(joined).width <= width) { line = joined; continue; }
        if (line) lines.push(line);
        line = "";
        for (const ch of letters(word)) { if (line && g.measureText(line + ch).width > width) { lines.push(line); line = ""; } line += ch; }
      }
      lines.push(line);
    }
    const step = size * 1.4;
    c.width = Math.ceil(width); c.height = Math.ceil(step * lines.length);
    g.font = font; g.fillStyle = "#1c1d1b"; g.textBaseline = "middle";
    lines.forEach((l, i) => g.fillText(l, 0, step * (i + 0.5)));
    return { url: c.toDataURL("image/png"), w: c.width / PX, h: c.height / PX };
  }

  async function pdf(report, shop) {
    await load("jspdf@2.5.2/dist/jspdf.umd.min.js");
    await load("jspdf-autotable@3.8.4/dist/jspdf.plugin.autotable.min.js");
    const doc = new window.jspdf.jsPDF({ orientation: "landscape", unit: "mm", format: "a4", compress: true });
    const M = 10, W = 297, PAD = 1.6;
    let y = 16;
    const line = (text, size, style, step) => {
      const t = latin(text);
      doc.setFont("helvetica", style); doc.setFontSize(size);
      if (isLatin(t)) { const parts = doc.splitTextToSize(t, W - M * 2); doc.text(parts, M, y); y += step * parts.length; }
      else { const p = wrapPicture(t, W - M * 2, size, style === "bold" ? 700 : 400); doc.addImage(p.url, "PNG", M, y - size * 0.35, p.w, p.h); y += p.h; }
    };
    line(shop.name, 18, "bold", 7);
    line(`${report.label}-wise report`, 13, "bold", 5.5);
    line(`${shop.address} | ${shop.phone}`, 9, "normal", 4.5);
    line(report.filters, 9, "normal", 4.5);
    line(`Machines: ${report.total.count} | Jobs: ${report.total.jobs} | Total estimate: ${money(report.total.estimate)} | Received: ${money(report.total.received)} | Discount: ${money(report.total.discount)}`, 10, "bold", 5);
    const body = report.groups.flatMap(g => [
      [{ content: latin(groupText(g)), colSpan: SHOWN.length, styles: { fontStyle: "bold", fillColor: [253, 227, 212] } }],
      ...g.rows.map(r => SHOWN.map(c => latin(c.get(r))))
    ]);
    doc.autoTable({
      startY: y, margin: { left: M, right: M, top: 12, bottom: 14 }, head: [SHOWN.map(c => c.head)], body, theme: "grid", rowPageBreak: "avoid",
      styles: { font: "helvetica", fontSize: 8, cellPadding: PAD, textColor: [28, 29, 27], lineColor: [217, 217, 213], lineWidth: 0.2, overflow: "linebreak", valign: "top" },
      headStyles: { fillColor: [30, 31, 29], textColor: 255 },
      columnStyles: Object.fromEntries(SHOWN.map((c, i) => [i, { cellWidth: c.width, halign: c.css === "num" ? "right" : "left" }])),
      didParseCell({ cell, column, section }) {
        const text = cell.text.join("\n");
        if (section !== "body" || isLatin(text)) return;
        const wide = cell.colSpan > 1 ? W - M * 2 : SHOWN[column.index].width;
        cell.picture = wrapPicture(text, wide - PAD * 2, 8, cell.colSpan > 1 ? 700 : 400);
        cell.text = []; cell.styles.minCellHeight = cell.picture.h + PAD * 2;
      },
      didDrawCell({ cell }) { if (cell.picture) doc.addImage(cell.picture.url, "PNG", cell.x + PAD, cell.y + PAD, cell.picture.w, cell.picture.h); }
    });
    const pages = doc.getNumberOfPages();
    for (let p = 1; p <= pages; p++) {
      doc.setPage(p); doc.setFont("helvetica", "normal"); doc.setFontSize(8);
      doc.text(`Page ${p} of ${pages}`, W - M, 204, { align: "right" }); doc.text("Made on " + shop.day.split("-").reverse().join("-"), M, 204);
    }
    return new File([doc.output("blob")], fileName(report, shop, "pdf"), { type: "application/pdf" });
  }

  /* ---------- Excel ----------
     Sheet 1 is one plain list, so it can be sorted and filtered; sheet 2 has the totals of each group. */
  async function excel(report, shop) {
    await load("exceljs@4.4.0/dist/exceljs.min.js");
    const book = new window.ExcelJS.Workbook(), dark = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1E1F1D" } };
    const cell = { Date: r => new Date(r.iso + "T00:00:00Z"), Estimate: r => r.estimate || null, Days: r => r.days || null,
      Received: r => r.first && r.payment ? r.received : null, Discount: r => r.first && r.discount || null, Balance: r => r.first ? r.balance : null };
    function sheet(name, columns, rows) {
      const s = book.addWorksheet(name, { views: [{ state: "frozen", ySplit: 5 }], pageSetup: { orientation: "landscape", paperSize: 9, fitToPage: true, fitToWidth: 1, fitToHeight: 0 } });
      s.columns = columns.map(c => ({ width: c.excel }));
      s.addRow([shop.name]).font = { bold: true, size: 16 };
      s.addRow([`${report.label}-wise report`]).font = { bold: true, size: 13 };
      s.addRow([report.filters]); s.addRow([]);
      const head = s.addRow(columns.map(c => c.head));
      head.eachCell(c => { c.font = { bold: true, color: { argb: "FFFFFFFF" } }; c.fill = dark; });
      rows.forEach(r => { s.addRow(r).alignment = { vertical: "top", wrapText: true }; });
      s.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5 + rows.length, column: columns.length } };
      columns.forEach((c, i) => { if (c.format) s.getColumn(i + 1).numFmt = c.format; });
      return s;
    }
    const format = { Date: "dd-mmm-yyyy", Estimate: '"₹"#,##0', Received: '"₹"#,##0', Discount: '"₹"#,##0', Balance: '"₹"#,##0' };
    sheet("Report", COLUMNS.map(c => ({ ...c, format: format[c.head] })), report.groups.flatMap(g => g.rows.map(r => COLUMNS.map(c => (cell[c.head] || c.get)(r)))));
    const totals = sheet("Summary", [{ head: report.label, excel: 44 }, { head: "Machines", excel: 12 }, { head: "Jobs", excel: 10 }, { head: "Total estimate", excel: 18, format: '"₹"#,##0' }, { head: "Received", excel: 14, format: '"₹"#,##0' }, { head: "Discount", excel: 14, format: '"₹"#,##0' }],
      report.groups.map(g => [g.title, g.total.count, g.total.jobs, g.total.estimate, g.total.received, g.total.discount]));
    totals.addRow(["Total", report.total.count, report.total.jobs, report.total.estimate, report.total.received, report.total.discount]).font = { bold: true };
    const data = await book.xlsx.writeBuffer();
    return new File([data], fileName(report, shop, "xlsx"), { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
  }

  return { GROUPS, build, html, pdf, excel };
})();
