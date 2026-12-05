// PDF generation using pdf-lib (jspdf was blocked by the package firewall — Critical CVE).
// Renders the same layout as before: header, business block, bill-to, line-items table, totals, notes.

import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';

const fmt = (n) => (Number(n || 0)).toFixed(2);

const PAGE_W = 612;  // letter, points
const PAGE_H = 792;
const MARGIN = 40;
const BLUE = rgb(29 / 255, 78 / 255, 216 / 255);
const STRIPE = rgb(0.95, 0.96, 0.99);
const BLACK = rgb(0, 0, 0);
const WHITE = rgb(1, 1, 1);

function wrapText(text, font, size, maxWidth) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const lines = [];
  let line = '';
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, size) <= maxWidth) {
      line = candidate;
    } else {
      if (line) lines.push(line);
      // hard-break very long words
      let w = word;
      while (font.widthOfTextAtSize(w, size) > maxWidth && w.length > 1) {
        let i = w.length - 1;
        while (i > 1 && font.widthOfTextAtSize(w.slice(0, i), size) > maxWidth) i--;
        lines.push(w.slice(0, i));
        w = w.slice(i);
      }
      line = w;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

// Builds the PDF and returns { bytes, filename }. Safe to run in both the
// browser and Node (server routes attach it to emails).
export async function buildDocPdf({ kind, doc, pro }) {
    const isInvoice = kind === 'invoice';
    const title = isInvoice ? 'INVOICE' : 'ESTIMATE';
    const idShort = (doc.id || '').slice(0, 8).toUpperCase();

    const pdfDoc = await PDFDocument.create();
    const helv = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const helvBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    let page = pdfDoc.addPage([PAGE_W, PAGE_H]);

    // pdf-lib origin is bottom-left; keep a top-down cursor helper
    const Y = (topY) => PAGE_H - topY;
    const drawText = (text, x, topY, { font = helv, size = 10, color = BLACK, align = 'left' } = {}) => {
      const t = String(text ?? '');
      let drawX = x;
      if (align === 'right') drawX = x - font.widthOfTextAtSize(t, size);
      page.drawText(t, { x: drawX, y: Y(topY), size, font, color });
    };

    // Header
    drawText(title, MARGIN, 50, { font: helvBold, size: 22 });
    drawText(`#${idShort}`, MARGIN, 68);
    drawText(`Date: ${new Date(doc.createdAt).toLocaleDateString()}`, MARGIN, 82);
    if (doc.status) drawText(`Status: ${String(doc.status).toUpperCase()}`, MARGIN, 96);

    // Pro / business block (top right)
    if (pro) {
      let rightY = 50;
      const rightX = PAGE_W - MARGIN;
      drawText(pro.businessName || pro.name || '', rightX, rightY, { font: helvBold, align: 'right' });
      if (pro.phone) { rightY += 14; drawText(pro.phone, rightX, rightY, { align: 'right' }); }
      if (pro.email) { rightY += 14; drawText(pro.email, rightX, rightY, { align: 'right' }); }
      if (pro.zip)   { rightY += 14; drawText(`ZIP: ${pro.zip}`, rightX, rightY, { align: 'right' }); }
    }

    // Client block
    let y = 130;
    drawText('Bill To:', MARGIN, y, { font: helvBold }); y += 14;
    if (doc.clientName)  { drawText(doc.clientName, MARGIN, y);  y += 14; }
    if (doc.clientEmail) { drawText(doc.clientEmail, MARGIN, y); y += 14; }
    if (doc.clientPhone) { drawText(doc.clientPhone, MARGIN, y); y += 14; }
    y += 10;

    // Line items table
    const items = doc.lineItems || doc.items || [];
    const getQty = (i) => Number(i.qty ?? i.quantity ?? 1);
    const getUnit = (i) => Number(i.unitPrice ?? i.price ?? 0);
    const rows = items.map((i) => [
      i.desc || i.description || i.name || '',
      String(getQty(i)),
      `$${fmt(getUnit(i))}`,
      `$${fmt(getQty(i) * getUnit(i))}`,
    ]);

    const tableW = PAGE_W - 2 * MARGIN;
    const colW = [tableW * 0.52, tableW * 0.12, tableW * 0.18, tableW * 0.18];
    const colX = [MARGIN, MARGIN + colW[0], MARGIN + colW[0] + colW[1], MARGIN + colW[0] + colW[1] + colW[2]];
    const cellPad = 6;
    const fontSize = 10;
    const lineH = 12;

    const newPageIfNeeded = (rowH) => {
      if (Y(y) - rowH < MARGIN + 60) {
        page = pdfDoc.addPage([PAGE_W, PAGE_H]);
        y = MARGIN;
        return true;
      }
      return false;
    };

    const drawRow = (cells, { header = false, stripe = false } = {}) => {
      const font = header ? helvBold : helv;
      const wrapped = cells.map((c, ci) => wrapText(c, font, fontSize, colW[ci] - 2 * cellPad));
      const nLines = Math.max(...wrapped.map((w) => w.length));
      const rowH = nLines * lineH + 2 * cellPad;
      // Repeat the table header at the top of each new page
      if (newPageIfNeeded(rowH) && !header) {
        drawRow(['Description', 'Qty', 'Unit Price', 'Total'], { header: true });
      }
      if (header || stripe) {
        page.drawRectangle({
          x: MARGIN, y: Y(y) - rowH, width: tableW, height: rowH,
          color: header ? BLUE : STRIPE,
        });
      }
      wrapped.forEach((linesArr, ci) => {
        linesArr.forEach((ln, li) => {
          drawText(ln, colX[ci] + cellPad, y + cellPad + (li + 1) * lineH - 3, {
            font, size: fontSize, color: header ? WHITE : BLACK,
          });
        });
      });
      y += rowH;
    };

    drawRow(['Description', 'Qty', 'Unit Price', 'Total'], { header: true });
    rows.forEach((r, ri) => drawRow(r, { stripe: ri % 2 === 0 }));

    // Totals
    const subtotal = items.reduce((s, i) => s + getQty(i) * getUnit(i), 0);
    const markupAmt = doc.markup ? subtotal * (Number(doc.markup) / 100) : 0;
    const taxRate = Number(doc.tax ?? doc.taxRate ?? 0);
    const taxAmt = taxRate ? (subtotal + markupAmt) * (taxRate / 100) : 0;
    const total = subtotal + markupAmt + taxAmt - (doc.discount ? Number(doc.discount) : 0);

    // Ensure room for the totals block; recompute anchor AFTER any page break
    newPageIfNeeded(110);
    const finalY = y + 20;
    const rightX = PAGE_W - MARGIN;
    drawText(`Subtotal: $${fmt(subtotal)}`, rightX, finalY, { align: 'right' });
    let offset = 14;
    if (markupAmt) { drawText(`Markup (${doc.markup}%): $${fmt(markupAmt)}`, rightX, finalY + offset, { align: 'right' }); offset += 14; }
    if (taxAmt)    { drawText(`Tax (${taxRate}%): $${fmt(taxAmt)}`, rightX, finalY + offset, { align: 'right' }); offset += 14; }
    drawText(`Total: $${fmt(total)}`, rightX, finalY + offset, { font: helvBold, align: 'right' });

    // Notes
    if (doc.notes) {
      let ny = finalY + offset + 22;
      const noteLines = wrapText(`Notes: ${doc.notes}`, helv, 9, PAGE_W - 2 * MARGIN);
      for (const ln of noteLines) {
        if (Y(ny) < MARGIN) { page = pdfDoc.addPage([PAGE_W, PAGE_H]); ny = MARGIN; }
        drawText(ln, MARGIN, ny, { size: 9 });
        ny += 11;
      }
    }

    const bytes = await pdfDoc.save();
    return { bytes, filename: `${title.toLowerCase()}-${idShort}.pdf` };
}

export async function downloadDocPdf({ kind, doc, pro }) {
  try {
    const { bytes, filename } = await buildDocPdf({ kind, doc, pro });
    const blob = new Blob([bytes], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  } catch (e) {
    console.error('PDF generation failed:', e);
    alert('Sorry, the PDF could not be generated. Please try again.');
  }
}
