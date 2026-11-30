import PDFDocument from 'pdfkit';
import { amountInWordsINR } from '@viora/shared';
import { readPrivateFile } from './storage.js';

const NAVY = '#0D1A33';
const DUSK = '#8FB4E3';
const ORANGE = '#FF6A2B';
const SLATE_TEXT = '#334155';
const MUTED = '#64748B';
const BORDER = '#CBD5E1';
const LIGHT_BG = '#F8FAFC';

function fmtMoney(val: string | number): string {
  const n = Number(val ?? 0);
  return `Rs. ${new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n)}`;
}

function fmtDate(val: Date | string): string {
  const d = typeof val === 'string' ? new Date(val) : val;
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export interface InvoicePdfInput {
  invoiceNumber: string;
  status: string;
  paymentStatus: string;
  issueDate: Date;
  dueDate: Date;
  placeOfSupplyCode: string;
  placeOfSupplyName: string;
  isGstInvoice: boolean;
  taxMode: string;
  template: 'CLASSIC' | 'MODERN' | 'COMPACT';
  subtotal: string;
  discountTotal: string;
  taxableTotal: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  taxTotal: string;
  roundOff: string;
  grandTotal: string;
  creditedTotal: string;
  paidTotal: string;
  balanceDue: string;
  notes?: string | null;
  terms?: string | null;
  businessSnapshot: {
    name: string;
    legalName?: string | null;
    gstin?: string | null;
    pan?: string | null;
    phone?: string | null;
    email?: string | null;
    addressLine1?: string | null;
    addressLine2?: string | null;
    city?: string | null;
    state?: string | null;
    stateCode?: string | null;
    pincode?: string | null;
    logoPath?: string | null;
    bankName?: string | null;
    bankAccountNumber?: string | null;
    bankIfsc?: string | null;
    bankBranch?: string | null;
    upiId?: string | null;
  };
  customerSnapshot: {
    name: string;
    companyName?: string | null;
    phone?: string | null;
    email?: string | null;
    gstin?: string | null;
    state?: string | null;
    stateCode?: string | null;
    billingAddress?: string | null;
    shippingAddress?: string | null;
  };
  items: Array<{
    itemName: string;
    itemDescription?: string | null;
    hsnSac?: string | null;
    unit: string;
    quantity: string;
    unitPrice: string;
    discountAmount: string;
    taxRate: string;
    taxableAmount: string;
    cgstAmount: string;
    sgstAmount: string;
    igstAmount: string;
    taxAmount: string;
    lineTotal: string;
  }>;
}

export async function generateInvoicePdfBuffer(data: InvoicePdfInput): Promise<Buffer> {
  let logoBuffer: Buffer | null = null;
  if (data.businessSnapshot.logoPath) {
    try {
      logoBuffer = await readPrivateFile(data.businessSnapshot.logoPath);
    } catch {
      logoBuffer = null;
    }
  }

  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 36, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (chunk) => chunks.push(chunk as Buffer));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageWidth = doc.page.width - 72;
    const startX = 36;
    const accent = data.template === 'MODERN' ? ORANGE : NAVY;

    // Header Band
    if (data.template === 'MODERN') {
      doc.rect(0, 0, doc.page.width, 96).fill(NAVY);
      doc.rect(0, 96, doc.page.width, 4).fill(ORANGE);
    } else {
      doc.rect(startX, 36, pageWidth, 4).fill(ORANGE);
    }

    const headerY = data.template === 'MODERN' ? 22 : 50;
    let textStartX = startX;

    if (logoBuffer) {
      try {
        doc.image(logoBuffer, startX, headerY, { fit: [48, 48] });
        textStartX = startX + 58;
      } catch {
        textStartX = startX;
      }
    }

    const headerTextColor = data.template === 'MODERN' ? '#FFFFFF' : NAVY;
    const subHeaderColor = data.template === 'MODERN' ? DUSK : MUTED;

    doc
      .fillColor(headerTextColor)
      .font('Helvetica-Bold')
      .fontSize(16)
      .text(data.businessSnapshot.name, textStartX, headerY, { width: 300 });

    const bizAddress = [
      data.businessSnapshot.addressLine1,
      data.businessSnapshot.city,
      data.businessSnapshot.state,
      data.businessSnapshot.pincode,
    ]
      .filter(Boolean)
      .join(', ');

    doc
      .fillColor(subHeaderColor)
      .font('Helvetica')
      .fontSize(8.5)
      .text(bizAddress || 'India', textStartX, doc.y + 2, { width: 300 });

    const bizMetaParts = [
      data.businessSnapshot.gstin ? `GSTIN: ${data.businessSnapshot.gstin}` : null,
      data.businessSnapshot.phone ? `Ph: ${data.businessSnapshot.phone}` : null,
      data.businessSnapshot.email ? data.businessSnapshot.email : null,
    ].filter(Boolean);

    if (bizMetaParts.length) {
      doc.text(bizMetaParts.join('  |  '), textStartX, doc.y + 2, { width: 320 });
    }

    // Invoice Title Block (Right)
    const docLabel = data.isGstInvoice ? 'TAX INVOICE' : 'BILL OF SUPPLY';
    doc
      .fillColor(data.template === 'MODERN' ? ORANGE : NAVY)
      .font('Helvetica-Bold')
      .fontSize(17)
      .text(docLabel, startX + 320, headerY, { width: pageWidth - 320, align: 'right' });

    doc
      .fillColor(headerTextColor)
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .text(`#${data.invoiceNumber}`, startX + 320, headerY + 22, {
        width: pageWidth - 320,
        align: 'right',
      });

    doc
      .fillColor(subHeaderColor)
      .font('Helvetica')
      .fontSize(8.5)
      .text(`Status: ${data.status} (${data.paymentStatus})`, startX + 320, headerY + 37, {
        width: pageWidth - 320,
        align: 'right',
      });

    // Billing & Metadata Grid
    let y = data.template === 'MODERN' ? 116 : 128;
    doc.rect(startX, y, pageWidth, 82).fillAndStroke(LIGHT_BG, BORDER);

    // Left: Bill To
    doc
      .fillColor(ORANGE)
      .font('Helvetica-Bold')
      .fontSize(8)
      .text('BILL TO', startX + 12, y + 10);

    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(10.5)
      .text(
        data.customerSnapshot.companyName || data.customerSnapshot.name,
        startX + 12,
        y + 22,
        { width: 255 },
      );

    doc
      .fillColor(SLATE_TEXT)
      .font('Helvetica')
      .fontSize(8.5);
    let custY = y + 36;
    if (data.customerSnapshot.companyName && data.customerSnapshot.name) {
      doc.text(`Attn: ${data.customerSnapshot.name}`, startX + 12, custY, { width: 255 });
      custY += 11;
    }
    if (data.customerSnapshot.billingAddress) {
      doc.text(data.customerSnapshot.billingAddress, startX + 12, custY, { width: 255 });
      custY += 12;
    }
    const custMeta = [
      data.customerSnapshot.gstin ? `GSTIN: ${data.customerSnapshot.gstin}` : null,
      data.customerSnapshot.phone ? `Ph: ${data.customerSnapshot.phone}` : null,
    ].filter(Boolean);
    if (custMeta.length) {
      doc.text(custMeta.join(' | '), startX + 12, custY, { width: 255 });
    }

    // Right: Dates & Place of Supply
    const metaX = startX + 310;
    const metaRows: Array<[string, string]> = [
      ['Issue Date:', fmtDate(data.issueDate)],
      ['Due Date:', fmtDate(data.dueDate)],
      ['Place of Supply:', `${data.placeOfSupplyName} (${data.placeOfSupplyCode})`],
      [
        'Tax Mode:',
        data.isGstInvoice
          ? data.taxMode === 'TAX_INCLUSIVE'
            ? 'GST (Inclusive)'
            : 'GST (Exclusive)'
          : 'Non-GST',
      ],
    ];
    let metaY = y + 12;
    for (const [k, v] of metaRows) {
      doc.fillColor(MUTED).font('Helvetica').fontSize(8.5).text(k, metaX, metaY, { width: 95 });
      doc
        .fillColor(NAVY)
        .font('Helvetica-Bold')
        .fontSize(8.5)
        .text(v, metaX + 95, metaY, { width: pageWidth - 310 - 105, align: 'right' });
      metaY += 16;
    }

    // Items Table Header
    y += 96;
    const rowPad = data.template === 'COMPACT' ? 4 : 7;
    const colWidths = [24, 178, 52, 46, 62, 44, 48, 69]; // sum = 523
    const headers = ['#', 'Item & Description', 'HSN/SAC', 'Qty', 'Rate', 'Disc', 'Tax', 'Total'];

    const drawTableHeader = (topY: number) => {
      doc.rect(startX, topY, pageWidth, 22).fill(accent);
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8);
      let cx = startX + 6;
      headers.forEach((h, i) => {
        const align = i >= 3 ? 'right' : 'left';
        const w = (colWidths[i] ?? 50) - 8;
        doc.text(h, cx, topY + 7, { width: w, align });
        cx += colWidths[i] ?? 50;
      });
    };

    drawTableHeader(y);
    y += 22;

    data.items.forEach((item, index) => {
      doc.font('Helvetica-Bold').fontSize(8.5);
      const nameHeight = doc.heightOfString(item.itemName, { width: colWidths[1]! - 8 });
      let descHeight = 0;
      if (item.itemDescription) {
        doc.font('Helvetica').fontSize(7.5);
        descHeight = doc.heightOfString(item.itemDescription, { width: colWidths[1]! - 8 }) + 2;
      }
      const rowHeight = Math.max(data.template === 'COMPACT' ? 20 : 24, nameHeight + descHeight + 10) + rowPad;
      if (y + rowHeight > doc.page.height - 170) {
        doc.addPage();
        y = 40;
        drawTableHeader(y);
        y += 22;
      }

      if (index % 2 === 1) {
        doc.rect(startX, y, pageWidth, rowHeight).fill('#F8FAFC');
      }
      doc
        .moveTo(startX, y + rowHeight)
        .lineTo(startX + pageWidth, y + rowHeight)
        .strokeColor('#E2E8F0')
        .lineWidth(0.5)
        .stroke();

      let cx = startX + 6;
      const ty = y + 6;
      doc.fillColor(MUTED).font('Helvetica').fontSize(8).text(String(index + 1), cx, ty, {
        width: colWidths[0]! - 8,
      });
      cx += colWidths[0]!;

      doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(8.5).text(item.itemName, cx, ty, {
        width: colWidths[1]! - 8,
      });
      if (item.itemDescription) {
        doc
          .fillColor(MUTED)
          .font('Helvetica')
          .fontSize(7.5)
          .text(item.itemDescription, cx, doc.y + 1, { width: colWidths[1]! - 8 });
      }
      cx += colWidths[1]!;

      const vals = [
        item.hsnSac || '-',
        `${Number(item.quantity)} ${item.unit}`,
        Number(item.unitPrice).toFixed(2),
        Number(item.discountAmount).toFixed(2),
        `${Number(item.taxRate)}% (${Number(item.taxAmount).toFixed(2)})`,
        Number(item.lineTotal).toFixed(2),
      ];
      vals.forEach((v, idx) => {
        const w = colWidths[idx + 2]! - 8;
        doc
          .fillColor(idx === vals.length - 1 ? NAVY : SLATE_TEXT)
          .font(idx === vals.length - 1 ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(8)
          .text(v, cx, ty, { width: w, align: idx === 0 ? 'left' : 'right' });
        cx += colWidths[idx + 2]!;
      });

      y += rowHeight;
    });

    // Summary + Totals Section
    if (y + 185 > doc.page.height - 40) {
      doc.addPage();
      y = 40;
    }

    y += 14;
    const leftBoxW = 285;
    const rightBoxX = startX + leftBoxW + 16;
    const rightBoxW = pageWidth - leftBoxW - 16;

    // Left: Amount in Words + Bank + Notes
    doc
      .fillColor(MUTED)
      .font('Helvetica-Bold')
      .fontSize(7.5)
      .text('AMOUNT IN WORDS', startX, y);
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .text(amountInWordsINR(data.grandTotal), startX, y + 11, { width: leftBoxW });

    let leftY = doc.y + 10;
    if (data.businessSnapshot.bankName || data.businessSnapshot.upiId) {
      doc
        .fillColor(MUTED)
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .text('BANK & PAYMENT DETAILS', startX, leftY);
      leftY += 11;
      doc.fillColor(SLATE_TEXT).font('Helvetica').fontSize(8);
      if (data.businessSnapshot.bankName) {
        doc.text(
          `Bank: ${data.businessSnapshot.bankName} | A/C: ${data.businessSnapshot.bankAccountNumber || '-'} | IFSC: ${data.businessSnapshot.bankIfsc || '-'}`,
          startX,
          leftY,
          { width: leftBoxW },
        );
        leftY = doc.y + 3;
      }
      if (data.businessSnapshot.upiId) {
        doc.text(`UPI ID: ${data.businessSnapshot.upiId}`, startX, leftY, { width: leftBoxW });
        leftY = doc.y + 6;
      }
    }

    if (data.notes) {
      doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(7.5).text('NOTES', startX, leftY);
      doc
        .fillColor(SLATE_TEXT)
        .font('Helvetica')
        .fontSize(8)
        .text(data.notes, startX, leftY + 10, { width: leftBoxW });
      leftY = doc.y + 6;
    }

    if (data.terms) {
      doc
        .fillColor(MUTED)
        .font('Helvetica-Bold')
        .fontSize(7.5)
        .text('TERMS & CONDITIONS', startX, leftY);
      doc
        .fillColor(SLATE_TEXT)
        .font('Helvetica')
        .fontSize(7.5)
        .text(data.terms, startX, leftY + 10, { width: leftBoxW });
    }

    // Right: Financial Breakdown Card
    const summaryRows: Array<[string, string, boolean?]> = [
      ['Subtotal', fmtMoney(data.subtotal)],
      ['Discount', `- ${fmtMoney(data.discountTotal)}`],
      ['Taxable Value', fmtMoney(data.taxableTotal)],
    ];

    if (data.isGstInvoice) {
      if (Number(data.igstTotal) > 0) {
        summaryRows.push(['IGST', fmtMoney(data.igstTotal)]);
      } else {
        summaryRows.push(['CGST', fmtMoney(data.cgstTotal)]);
        summaryRows.push(['SGST', fmtMoney(data.sgstTotal)]);
      }
    }
    if (Number(data.roundOff) !== 0) {
      summaryRows.push(['Round Off', fmtMoney(data.roundOff)]);
    }
    summaryRows.push(['Grand Total', fmtMoney(data.grandTotal), true]);
    if (Number(data.creditedTotal) > 0) {
      summaryRows.push(['Credit Notes', `- ${fmtMoney(data.creditedTotal)}`]);
    }
    summaryRows.push(['Paid Amount', fmtMoney(data.paidTotal)]);
    summaryRows.push(['Balance Due', fmtMoney(data.balanceDue), true]);

    let ry = y;
    for (const [label, val, bold] of summaryRows) {
      if (label === 'Grand Total') {
        doc.rect(rightBoxX, ry - 2, rightBoxW, 20).fill(NAVY);
        doc
          .fillColor('#FFFFFF')
          .font('Helvetica-Bold')
          .fontSize(9)
          .text(label, rightBoxX + 8, ry + 3, { width: rightBoxW / 2 });
        doc.text(val, rightBoxX + rightBoxW / 2, ry + 3, {
          width: rightBoxW / 2 - 8,
          align: 'right',
        });
        ry += 22;
      } else {
        doc
          .fillColor(bold ? ORANGE : MUTED)
          .font(bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(8.5)
          .text(label, rightBoxX + 4, ry, { width: rightBoxW / 2 });
        doc
          .fillColor(bold ? NAVY : SLATE_TEXT)
          .font(bold ? 'Helvetica-Bold' : 'Helvetica')
          .fontSize(8.5)
          .text(val, rightBoxX + rightBoxW / 2, ry, {
            width: rightBoxW / 2 - 4,
            align: 'right',
          });
        ry += 15;
      }
    }

    // Signatory
    const sigY = Math.max(ry + 24, doc.page.height - 92);
    doc
      .fillColor(MUTED)
      .font('Helvetica')
      .fontSize(8)
      .text(`For ${data.businessSnapshot.name}`, startX + 340, sigY, {
        width: pageWidth - 340,
        align: 'right',
      });
    doc
      .fillColor(NAVY)
      .font('Helvetica-Bold')
      .fontSize(8.5)
      .text('Authorized Signatory', startX + 340, sigY + 26, {
        width: pageWidth - 340,
        align: 'right',
      });

    doc
      .fillColor(MUTED)
      .font('Helvetica')
      .fontSize(7.5)
      .text(
        'Generated by Viora Bills • Official Billing Record',
        startX,
        doc.page.height - 32,
        { width: pageWidth, align: 'center' },
      );

    doc.end();
  });
}

export async function generateReceiptPdfBuffer(input: {
  receiptNumber: string;
  businessName: string;
  businessAddress?: string;
  customerName: string;
  invoiceNumber: string;
  paymentDate: Date;
  method: string;
  referenceNumber?: string | null;
  amount: string;
  reversedAmount: string;
  invoiceBalanceDue: string;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A5', layout: 'landscape', margin: 32 });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c as Buffer));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const w = doc.page.width - 64;
    doc.rect(0, 0, doc.page.width, 62).fill(NAVY);
    doc.rect(0, 62, doc.page.width, 3).fill(ORANGE);

    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(15).text(input.businessName, 32, 18);
    doc
      .fillColor(DUSK)
      .font('Helvetica')
      .fontSize(8.5)
      .text(input.businessAddress || 'Official Payment Receipt', 32, 38);

    doc
      .fillColor(ORANGE)
      .font('Helvetica-Bold')
      .fontSize(14)
      .text('PAYMENT RECEIPT', 32, 18, { width: w, align: 'right' });
    doc
      .fillColor('#FFFFFF')
      .font('Helvetica-Bold')
      .fontSize(10)
      .text(`#${input.receiptNumber}`, 32, 38, { width: w, align: 'right' });

    let y = 86;
    const rows: Array<[string, string]> = [
      ['Received From', input.customerName],
      ['Against Invoice', input.invoiceNumber],
      ['Payment Date', fmtDate(input.paymentDate)],
      ['Payment Method', input.method],
      ['Reference / UTR', input.referenceNumber || '-'],
      ['Amount Received', fmtMoney(input.amount)],
      ['Reversed Amount', fmtMoney(input.reversedAmount)],
      ['Remaining Invoice Balance', fmtMoney(input.invoiceBalanceDue)],
      ['Amount in Words', amountInWordsINR(input.amount)],
    ];

    for (const [k, v] of rows) {
      doc.rect(32, y, w, 24).fillAndStroke(LIGHT_BG, BORDER);
      doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(9).text(k, 42, y + 7, { width: 160 });
      doc
        .fillColor(NAVY)
        .font('Helvetica-Bold')
        .fontSize(9)
        .text(v, 200, y + 7, { width: w - 178, align: 'right' });
      y += 24;
    }

    doc
      .fillColor(MUTED)
      .font('Helvetica')
      .fontSize(8)
      .text('Thank you for your payment • Generated via Viora Bills', 32, doc.page.height - 28, {
        width: w,
        align: 'center',
      });

    doc.end();
  });
}

export async function generateSalesReportPdfBuffer(input: {
  businessName: string;
  dateRangeLabel: string;
  totals: {
    invoiceCount: number;
    grossSales: string;
    taxTotal: string;
    creditedTotal: string;
    collectedTotal: string;
    outstandingTotal: string;
  };
  monthlyRows: Array<{
    period: string;
    invoiceCount: number;
    taxable: string;
    tax: string;
    totalSales: string;
    collected: string;
  }>;
}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 36 });
    const chunks: Buffer[] = [];
    doc.on('data', (c) => chunks.push(c as Buffer));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const w = doc.page.width - 72;
    doc.rect(0, 0, doc.page.width, 72).fill(NAVY);
    doc.rect(0, 72, doc.page.width, 4).fill(ORANGE);

    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(16).text(input.businessName, 36, 20);
    doc
      .fillColor(DUSK)
      .font('Helvetica')
      .fontSize(9.5)
      .text(`Sales & GST Summary Report — ${input.dateRangeLabel}`, 36, 42);

    let y = 96;
    const summary = [
      ['Issued Invoices', String(input.totals.invoiceCount)],
      ['Gross Sales', fmtMoney(input.totals.grossSales)],
      ['GST Collected', fmtMoney(input.totals.taxTotal)],
      ['Credit Notes', fmtMoney(input.totals.creditedTotal)],
      ['Net Collections', fmtMoney(input.totals.collectedTotal)],
      ['Outstanding Dues', fmtMoney(input.totals.outstandingTotal)],
    ];

    summary.forEach(([k, v], i) => {
      const col = i % 3;
      const row = Math.floor(i / 3);
      const bx = 36 + col * 178;
      const by = y + row * 48;
      doc.rect(bx, by, 170, 42).fillAndStroke(LIGHT_BG, BORDER);
      doc.fillColor(MUTED).font('Helvetica-Bold').fontSize(8).text(k!, bx + 10, by + 8);
      doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(11).text(v!, bx + 10, by + 22);
    });

    y += 116;
    const drawReportHeader = (topY: number) => {
      doc.rect(36, topY, w, 22).fill(NAVY);
      doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8.5);
      doc.text('Period', 44, topY + 7, { width: 90 });
      doc.text('Invoices', 134, topY + 7, { width: 65, align: 'right' });
      doc.text('Taxable', 205, topY + 7, { width: 95, align: 'right' });
      doc.text('GST', 305, topY + 7, { width: 80, align: 'right' });
      doc.text('Total Sales', 390, topY + 7, { width: 80, align: 'right' });
      doc.text('Collected', 475, topY + 7, { width: 78, align: 'right' });
    };

    drawReportHeader(y);
    y += 22;
    for (const r of input.monthlyRows) {
      if (y + 22 > doc.page.height - 40) {
        doc.addPage();
        y = 36;
        drawReportHeader(y);
        y += 22;
      }
      doc.rect(36, y, w, 22).fillAndStroke('#FFFFFF', BORDER);
      doc.fillColor(NAVY).font('Helvetica-Bold').fontSize(8.5).text(r.period, 44, y + 7, { width: 90 });
      doc
        .fillColor(SLATE_TEXT)
        .font('Helvetica')
        .fontSize(8.5)
        .text(String(r.invoiceCount), 134, y + 7, { width: 65, align: 'right' })
        .text(fmtMoney(r.taxable), 205, y + 7, { width: 95, align: 'right' })
        .text(fmtMoney(r.tax), 305, y + 7, { width: 80, align: 'right' })
        .text(fmtMoney(r.totalSales), 390, y + 7, { width: 80, align: 'right' })
        .text(fmtMoney(r.collected), 475, y + 7, { width: 78, align: 'right' });
      y += 22;
    }

    doc.end();
  });
}
