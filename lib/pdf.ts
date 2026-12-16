/**
 * Builds a real PDF file of the report and downloads it, with no print dialog, on desktop and phones alike.
 *
 * The report sections are copied into a hidden frame that is always A4-wide, so a phone gets the same desktop
 * layout as a laptop. Each section is drawn to an image and split into A4 pages between rows and paragraphs,
 * never through one. Each section starts on a new page.
 */

const FRAME_W = 840;            // CSS px the page content is laid out at
const MARGIN_MM = 12;
const A4 = { w: 210, h: 297 };   // mm
const SCALE = 2;                 // image sharpness

/** Elements a page may end after: blocks of the report, table rows, list items. */
const BREAKS = ".report > *, tr, li, .kpis, p, .ba, .decision, .dsec > *";
/** ...but never straight after a heading, which would leave it alone at the foot of a page. */
const HEADINGS = "h2, h3, h4, .eyebrow, thead tr";

function waitForStyles(doc: Document) {
  const links = [...doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')];
  return Promise.all(links.map((l) => new Promise<void>((done) => {
    if (l.sheet) return done();
    l.onload = l.onerror = () => done();
    setTimeout(done, 4000);
  })));
}

/** Where each page should end: the lowest safe break at or above the page bottom. */
function pageEnds(section: HTMLElement, pageH: number): number[] {
  const top = section.getBoundingClientRect().top;
  const total = section.scrollHeight;
  const headed = new Set([...section.querySelectorAll<HTMLElement>(HEADINGS)].map((e) => Math.round(e.getBoundingClientRect().bottom - top)));
  const safe = [...section.querySelectorAll<HTMLElement>(BREAKS)]
    .map((e) => Math.round(e.getBoundingClientRect().bottom - top))
    .filter((y) => y > 0 && y < total && !headed.has(y))
    .sort((a, b) => a - b);
  const ends: number[] = [];
  let start = 0;
  while (total - start > pageH) {
    const limit = start + pageH;
    const fit = safe.filter((y) => y <= limit && y > start + pageH * 0.4).pop();
    start = fit ?? limit;
    ends.push(start);
  }
  ends.push(total);
  return ends;
}

export async function downloadPdf(sections: HTMLElement[], filename: string) {
  const [{ default: html2canvas }, { jsPDF }] = await Promise.all([import("html2canvas-pro"), import("jspdf")]);

  const frame = document.createElement("iframe");
  frame.setAttribute("aria-hidden", "true");
  frame.style.cssText = `position:fixed;left:-20000px;top:0;width:${FRAME_W}px;height:1200px;border:0;visibility:hidden`;
  document.body.appendChild(frame);
  try {
    const doc = frame.contentDocument!;
    doc.open();
    doc.write(`<!doctype html><html class="${document.documentElement.className}"><head><base href="${location.href}"></head>`
      + `<body class="${document.body.className} pdf-export"></body></html>`);
    doc.close();
    document.querySelectorAll('link[rel="stylesheet"], style').forEach((n) => doc.head.appendChild(n.cloneNode(true)));
    await waitForStyles(doc);

    // Copy each section in, without anything that only makes sense on screen.
    const copies = sections.map((s) => {
      const c = s.cloneNode(true) as HTMLElement;
      c.querySelectorAll(".no-print, .btn, .cite, .chev").forEach((n) => n.remove());
      c.querySelectorAll(".open").forEach((n) => n.classList.remove("open"));
      Object.assign(c.style, { margin: "0", border: "0", boxShadow: "none", padding: "0 0 8px", borderRadius: "0" });
      doc.body.appendChild(c);
      return c;
    });
    await doc.fonts?.ready;
    await new Promise((r) => setTimeout(r, 50));

    const pdf = new jsPDF({ unit: "mm", format: "a4", compress: true });
    const contentW = A4.w - 2 * MARGIN_MM;
    const mmPerPx = contentW / FRAME_W;
    const pageH = Math.floor((A4.h - 2 * MARGIN_MM) / mmPerPx);
    let first = true;

    for (const c of copies) {
      c.style.width = `${FRAME_W}px`;
      c.style.maxWidth = "none";
      const ends = pageEnds(c, pageH);
      const canvas = await html2canvas(c, { scale: SCALE, backgroundColor: "#ffffff", logging: false, useCORS: true, windowWidth: FRAME_W });
      let start = 0;
      for (const end of ends) {
        const h = end - start;
        const slice = document.createElement("canvas");
        slice.width = canvas.width;
        slice.height = Math.ceil(h * SCALE);
        const ctx = slice.getContext("2d")!;
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, slice.width, slice.height);
        ctx.drawImage(canvas, 0, Math.floor(start * SCALE), canvas.width, slice.height, 0, 0, slice.width, slice.height);
        if (!first) pdf.addPage();
        first = false;
        pdf.addImage(slice.toDataURL("image/jpeg", 0.92), "JPEG", MARGIN_MM, MARGIN_MM, contentW, h * mmPerPx);
        start = end;
      }
    }

    const pages = pdf.getNumberOfPages();
    for (let i = 1; i <= pages; i++) {
      pdf.setPage(i);
      pdf.setFontSize(8);
      pdf.setTextColor(140);
      pdf.text(`${i} / ${pages}`, A4.w - MARGIN_MM, A4.h - 5, { align: "right" });
    }
    pdf.save(filename);
  } finally {
    frame.remove();
  }
}
