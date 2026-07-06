// PDF generation using jspdf + jspdf-autotable.
// Note: jspdf is loaded dynamically to handle environments where it may not be available.

const fmt = (n) => (Number(n || 0)).toFixed(2);

export async function downloadDocPdf({ kind, doc, pro }) {
  let jsPDF, autoTable;
  try {
    const jspdfMod = await import('jspdf');
    const autoMod = await import('jspdf-autotable');
    jsPDF = jspdfMod.jsPDF;
    autoTable = autoMod.default;
  } catch {
    alert('PDF download is not available in this environment. Please try again later.');
    return;
  }

  const isInvoice = kind === 'invoice';
  const title = isInvoice ? 'INVOICE' : 'ESTIMATE';
  const idShort = (doc.id || '').slice(0, 8).toUpperCase();
  const pdf = new jsPDF({ unit: 'pt', format: 'letter' });
  const pageWidth = pdf.internal.pageSize.getWidth();

  // Header
  pdf.setFont('helvetica', 'bold');
  pdf.setFontSize(22);
  pdf.text(title, 40, 50);

  pdf.setFontSize(10);
  pdf.setFont('helvetica', 'normal');
  pdf.text(`#${idShort}`, 40, 68);
  pdf.text(`Date: ${new Date(doc.createdAt).toLocaleDateString()}`, 40, 82);
  if (doc.status) pdf.text(`Status: ${String(doc.status).toUpperCase()}`, 40, 96);

  // Pro / business block (top right)
  if (pro) {
    let rightY = 50;
    const rightX = pageWidth - 40;
    pdf.setFont('helvetica', 'bold');
    pdf.text(pro.businessName || pro.name || '', rightX, rightY, { align: 'right' });
    pdf.setFont('helvetica', 'normal');
    if (pro.phone) { rightY += 14; pdf.text(pro.phone, rightX, rightY, { align: 'right' }); }
    if (pro.email) { rightY += 14; pdf.text(pro.email, rightX, rightY, { align: 'right' }); }
    if (pro.zip)   { rightY += 14; pdf.text(`ZIP: ${pro.zip}`, rightX, rightY, { align: 'right' }); }
  }

  // Client block
  let y = 130;
  pdf.setFont('helvetica', 'bold');
  pdf.text('Bill To:', 40, y); y += 14;
  pdf.setFont('helvetica', 'normal');
  if (doc.clientName) { pdf.text(doc.clientName, 40, y); y += 14; }
  if (doc.clientEmail) { pdf.text(doc.clientEmail, 40, y); y += 14; }
  if (doc.clientPhone) { pdf.text(doc.clientPhone, 40, y); y += 14; }
  y += 10;

  // Line items table
  const items = doc.lineItems || doc.items || [];
  const tableBody = items.map((item) => [
    item.description || item.name || '',
    String(item.quantity || 1),
    `$${fmt(item.unitPrice ?? item.price)}`,
    `$${fmt((item.quantity || 1) * (item.unitPrice ?? item.price ?? 0))}`,
  ]);

  autoTable(pdf, {
    startY: y,
    head: [['Description', 'Qty', 'Unit Price', 'Total']],
    body: tableBody,
    theme: 'striped',
    headStyles: { fillColor: [29, 78, 216] },
    margin: { left: 40, right: 40 },
  });

  const finalY = pdf.lastAutoTable.finalY + 20;
  const subtotal = items.reduce((s, i) => s + (i.quantity || 1) * (i.unitPrice ?? i.price ?? 0), 0);
  const tax = doc.taxRate ? subtotal * (doc.taxRate / 100) : 0;
  const total = subtotal + tax + (doc.discount ? -doc.discount : 0);

  pdf.setFont('helvetica', 'normal');
  pdf.text(`Subtotal: $${fmt(subtotal)}`, pageWidth - 40, finalY, { align: 'right' });
  if (tax) pdf.text(`Tax (${doc.taxRate}%): $${fmt(tax)}`, pageWidth - 40, finalY + 14, { align: 'right' });
  pdf.setFont('helvetica', 'bold');
  pdf.text(`Total: $${fmt(total)}`, pageWidth - 40, finalY + (tax ? 28 : 14), { align: 'right' });

  if (doc.notes) {
    pdf.setFont('helvetica', 'normal');
    pdf.setFontSize(9);
    pdf.text(`Notes: ${doc.notes}`, 40, finalY + 50, { maxWidth: pageWidth - 80 });
  }

  pdf.save(`${title.toLowerCase()}-${idShort}.pdf`);
}
