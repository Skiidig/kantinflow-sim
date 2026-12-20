import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDateId, formatDateTimeId, formatRupiah } from '../format.js';
import {
  csvRow,
  downloadBlob,
  formulaGuard,
  money,
  sectionBlock,
  slug,
  witaStamp,
} from './csv.js';

// Konteks ekspor: { from, to, itemLabel, actorName, generatedAt }
// Semua fungsi di sini murni (tanpa DOM) sehingga bisa diuji di Node.

export { downloadBlob };

const MARGIN_X = 40;
const PAGE_BOTTOM = 46; // ruang untuk footer halaman
const RINCIAN_REASON_LIMIT = 60;

function truncateReason(reason) {
  const text = String(reason ?? 'Tanpa alasan');
  return text.length > RINCIAN_REASON_LIMIT
    ? `${text.slice(0, RINCIAN_REASON_LIMIT)}...`
    : text;
}

function periodLabel(ctx) {
  if (ctx.from && ctx.to) return `${formatDateId(ctx.from)} s.d. ${formatDateId(ctx.to)}`;
  if (ctx.from) return `Dari ${formatDateId(ctx.from)}`;
  if (ctx.to) return `Sampai ${formatDateId(ctx.to)}`;
  return 'Seluruh periode tercatat';
}

function itemLabel(ctx) {
  return ctx.itemLabel && ctx.itemLabel.trim() ? ctx.itemLabel.trim() : 'Semua barang';
}

export function buildDisposalReportCsv(report, ctx) {
  const summary = report.summary ?? {};
  const byItem = report.byItem ?? [];
  const byReason = report.byReason ?? [];
  const disposals = report.disposals ?? [];
  const lines = [];

  lines.push(sectionBlock('KantinFlow SIM - Laporan Biaya Barang Terbuang', [
    csvRow(['Dibuat pada', formatDateTimeId(ctx.generatedAt.toISOString())]),
    csvRow(['Penyusun', formulaGuard(ctx.actorName || '—')]),
    csvRow(['Periode', periodLabel(ctx)]),
    csvRow(['Filter barang', formulaGuard(itemLabel(ctx))]),
  ]));

  lines.push(sectionBlock('Ringkasan', [
    csvRow(['Total Biaya Terbuang', money(summary.totalCost)]),
    csvRow(['Kejadian Pembuangan', summary.totalEvents ?? 0]),
    csvRow(['Kuantitas Terbuang', money(summary.totalQuantity)]),
  ]));

  lines.push(sectionBlock('Ringkasan per Barang', [
    csvRow(['Barang', 'Kode', 'Kejadian', 'Jumlah', 'Satuan', 'Total Biaya']),
    ...byItem.map((row) => csvRow([
      formulaGuard(row.itemName ?? 'Barang tidak dikenal'),
      row.itemCode ?? '',
      row.eventCount ?? 0,
      money(row.totalQuantity),
      row.baseUnit ?? '',
      money(row.totalCost),
    ])),
  ]));

  lines.push(sectionBlock('Ringkasan per Alasan', [
    csvRow(['Alasan', 'Kejadian', 'Jumlah', 'Total Biaya']),
    ...byReason.map((row) => csvRow([
      formulaGuard(row.reason),
      row.eventCount ?? 0,
      money(row.totalQuantity),
      money(row.totalCost),
    ])),
  ]));

  lines.push(sectionBlock('Rincian Pembuangan', [
    csvRow([
      'Waktu', 'Barang', 'Kode', 'Batch', 'Kedaluwarsa',
      'Jumlah', 'Satuan', 'Harga Satuan', 'Total Biaya', 'Alasan', 'Pencatat',
    ]),
    ...disposals.map((row) => csvRow([
      witaStamp(row.recordedAt),
      formulaGuard(row.itemName ?? '—'),
      row.itemCode ?? '',
      row.batchCode ?? '',
      row.expiresOn ?? '',
      money(row.quantity),
      row.baseUnit ?? '',
      money(row.unitCost),
      money(row.totalCost),
      formulaGuard(row.reason),
      formulaGuard(row.actor?.name ?? row.actor?.email ?? '—'),
    ])),
  ]));

  // BOM UTF-8 agar Excel membaca file sebagai UTF-8 (tanpa mojibake).
  return `\uFEFF${lines.join('\r\n')}`;
}

// ---------------------------------------------------------------------------
// Nama file
// ---------------------------------------------------------------------------

export function buildExportFilename(ctx, ext) {
  const datePart = ctx.from && ctx.to
    ? `${ctx.from}_${ctx.to}`
    : ctx.from
      ? `${ctx.from}_dst`
      : ctx.to
        ? `sd_${ctx.to}`
        : 'semua-periode';
  const itemPart = ctx.itemLabel && ctx.itemLabel.trim()
    ? slug(ctx.itemLabel)
    : 'semua-barang';
  return `laporan-biaya_${datePart}_${itemPart}.${ext}`;
}

// ---------------------------------------------------------------------------
// PDF (jsPDF + autoTable)
// ---------------------------------------------------------------------------

const HEAD_STYLE = {
  fillColor: [30, 41, 59],
  textColor: [255, 255, 255],
  fontStyle: 'bold',
  fontSize: 8,
};

const BODY_STYLE = {
  fontSize: 8,
  cellPadding: 4,
  lineColor: [226, 232, 240],
  lineWidth: 0.5,
};

function drawTable(doc, { head, body, startY, columnStyles, fontSize = 8 }) {
  autoTable(doc, {
    head,
    body,
    startY,
    margin: { left: MARGIN_X, right: MARGIN_X, bottom: PAGE_BOTTOM },
    theme: 'grid',
    styles: { ...BODY_STYLE, fontSize, overflow: 'linebreak' },
    headStyles: { ...HEAD_STYLE, fontSize },
    alternateRowStyles: { fillColor: [248, 250, 252] },
    columnStyles: columnStyles ?? {},
  });
  return doc.lastAutoTable.finalY;
}

function drawSectionTitle(doc, title, y) {
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(title, MARGIN_X, y);
  return y + 14;
}

function drawPageFurniture(doc, ctx) {
  const total = doc.internal.getNumberOfPages();
  const printedAt = formatDateTimeId(ctx.generatedAt.toISOString());
  for (let page = 1; page <= total; page += 1) {
    doc.setPage(page);
    const width = doc.internal.pageSize.getWidth();

    if (page > 1) {
      // Header berjalan di halaman lanjutan.
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text('Laporan Biaya Barang Terbuang - KantinFlow SIM', MARGIN_X, 26);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.5);
      doc.line(MARGIN_X, 30, width - MARGIN_X, 30);
    }

    // Footer: dicetak oleh siapa + nomor halaman.
    const footerY = doc.internal.pageSize.getHeight() - 24;
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.5);
    doc.line(MARGIN_X, footerY - 8, width - MARGIN_X, footerY - 8);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Dicetak ${printedAt} oleh ${ctx.actorName || '—'} · halaman ${page} dari ${total}`,
      MARGIN_X,
      footerY,
    );
  }
}

export function buildDisposalReportPdf(report, ctx) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'portrait' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentWidth = pageWidth - MARGIN_X * 2;
  const summary = report.summary ?? {};
  const byItem = report.byItem ?? [];
  const byReason = report.byReason ?? [];
  const disposals = report.disposals ?? [];
  let y = 48;

  // Kop dokumen.
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text('Laporan Biaya Barang Terbuang', MARGIN_X, y);
  y += 14;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  doc.text('KantinFlow SIM - Sistem Informasi Pengelolaan Stok & Kedaluwarsa Kantin', MARGIN_X, y);
  y += 16;

  doc.setDrawColor(30, 41, 59);
  doc.setLineWidth(1);
  doc.line(MARGIN_X, y, pageWidth - MARGIN_X, y);
  y += 14;

  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.text('Periode', MARGIN_X, y);
  doc.text('Filter barang', MARGIN_X + contentWidth * 0.5, y);
  doc.setFont('helvetica', 'normal');
  y += 12;
  doc.text(periodLabel(ctx), MARGIN_X, y);
  doc.text(itemLabel(ctx), MARGIN_X + contentWidth * 0.5, y);
  y += 12;
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Dicetak ${formatDateTimeId(ctx.generatedAt.toISOString())} oleh ${ctx.actorName || '—'}`,
    MARGIN_X,
    y,
  );
  y += 24;

  // KPI ringkasan.
  y = drawTable(doc, {
    head: [['Total Biaya Terbuang', 'Kejadian Pembuangan', 'Kuantitas Terbuang']],
    body: [[
      formatRupiah(summary.totalCost ?? '0'),
      String(summary.totalEvents ?? 0),
      String(summary.totalQuantity ?? '0'),
    ]],
    startY: y,
    columnStyles: {
      0: { cellWidth: contentWidth / 3, fontStyle: 'bold' },
      1: { cellWidth: contentWidth / 3, fontStyle: 'bold', halign: 'center' },
      2: { cellWidth: contentWidth / 3, fontStyle: 'bold', halign: 'right' },
    },
  }) + 22;

  // Ringkasan per Barang.
  y = drawSectionTitle(doc, 'Ringkasan per Barang', y);
  if (byItem.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('Tidak ada barang yang dibuang pada periode filter ini.', MARGIN_X, y);
    y += 18;
  } else {
    y = drawTable(doc, {
      head: [['Barang', 'Kode', 'Kejadian', 'Jumlah', 'Total Biaya']],
      body: byItem.map((row) => [
        row.itemName ?? 'Barang tidak dikenal',
        row.itemCode ?? '—',
        `${row.eventCount ?? 0}x`,
        `${row.totalQuantity} ${row.baseUnit ?? ''}`.trim(),
        formatRupiah(row.totalCost),
      ]),
      startY: y,
      columnStyles: {
        0: { cellWidth: contentWidth * 0.34 },
        1: { cellWidth: contentWidth * 0.14 },
        2: { cellWidth: contentWidth * 0.14, halign: 'center' },
        3: { cellWidth: contentWidth * 0.18 },
        4: { cellWidth: contentWidth * 0.20, halign: 'right' },
      },
    }) + 22;
  }

  // Ringkasan per Alasan.
  y = drawSectionTitle(doc, 'Ringkasan per Alasan', y);
  if (byReason.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('Belum ada alasan pembuangan tercatat pada periode ini.', MARGIN_X, y);
    y += 18;
  } else {
    y = drawTable(doc, {
      head: [['Alasan', 'Kejadian', 'Jumlah', 'Total Biaya']],
      body: byReason.map((row) => [
        row.reason,
        `${row.eventCount ?? 0}x`,
        String(row.totalQuantity),
        formatRupiah(row.totalCost),
      ]),
      startY: y,
      columnStyles: {
        0: { cellWidth: contentWidth * 0.46 },
        1: { cellWidth: contentWidth * 0.16, halign: 'center' },
        2: { cellWidth: contentWidth * 0.16 },
        3: { cellWidth: contentWidth * 0.22, halign: 'right' },
      },
    }) + 22;
  }

  // Rincian pembuangan (multi-halaman, header diulang otomatis oleh autoTable).
  y = drawSectionTitle(doc, `Rincian Pembuangan (${disposals.length})`, y);
  if (disposals.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('Tidak ada rincian pembuangan untuk periode ini.', MARGIN_X, y);
  } else {
    drawTable(doc, {
      head: [[
        'Waktu', 'Barang', 'Batch', 'Kedaluwarsa',
        'Jumlah', 'Harga Satuan', 'Total Biaya', 'Alasan', 'Pencatat',
      ]],
      body: disposals.map((row) => [
        witaStamp(row.recordedAt) || '—',
        row.itemName ?? '—',
        row.batchCode ?? '—',
        row.expiresOn ? formatDateId(row.expiresOn) : '—',
        `${row.quantity} ${row.baseUnit ?? ''}`.trim(),
        formatRupiah(row.unitCost),
        formatRupiah(row.totalCost),
        truncateReason(row.reason),
        row.actor?.name ?? row.actor?.email ?? '—',
      ]),
      startY: y,
      fontSize: 7,
      columnStyles: {
        0: { cellWidth: contentWidth * 0.12 },
        1: { cellWidth: contentWidth * 0.14 },
        2: { cellWidth: contentWidth * 0.13 },
        3: { cellWidth: contentWidth * 0.095 },
        4: { cellWidth: contentWidth * 0.09 },
        5: { cellWidth: contentWidth * 0.105, halign: 'right' },
        6: { cellWidth: contentWidth * 0.105, halign: 'right' },
        7: { cellWidth: contentWidth * 0.13 },
        8: { cellWidth: contentWidth * 0.085 },
      },
    });
  }

  drawPageFurniture(doc, ctx);
  return doc;
}

