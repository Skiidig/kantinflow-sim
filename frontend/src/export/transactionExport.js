import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatDateId, formatDateTimeId, formatRupiah } from '../format.js';
import {
  csvRow,
  formulaGuard,
  money,
  sectionBlock,
  slug,
  witaStamp,
} from './csv.js';

// Ekspor riwayat transaksi stok (ikut filter yang sedang aktif di layar).
// Konteks: { from, to, itemLabel, typeLabel, search, actorName, generatedAt, includeCost }
// Semua fungsi murni (tanpa DOM) sehingga bisa diuji di Node.

const MARGIN_X = 40;
const PAGE_BOTTOM = 46;
const REASON_LIMIT = 48;

export function getTypeLabel(type) {
  switch (type) {
    case 'RECEIPT':
      return 'Masuk';
    case 'USAGE':
      return 'Keluar (FEFO)';
    case 'DISPOSAL':
      return 'Pembuangan';
    default:
      return type || '—';
  }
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

function typeLabel(ctx) {
  return ctx.typeLabel && ctx.typeLabel.trim() ? ctx.typeLabel.trim() : 'Semua jenis';
}

function searchLabel(ctx) {
  return ctx.search && ctx.search.trim() ? ctx.search.trim() : '—';
}

function truncate(text, limit) {
  const value = String(text ?? '');
  return value.length > limit ? `${value.slice(0, limit)}...` : value;
}

// Satu baris CSV per rincian (line) agar mudah dihitung di spreadsheet;
// transaksi tanpa rincian tetap menghasilkan satu baris.
function flattenRows(transactions) {
  const rows = [];
  for (const tx of transactions) {
    const lines = (tx.lines ?? []).length ? tx.lines : [null];
    for (const line of lines) {
      rows.push({ tx, line });
    }
  }
  return rows;
}

// ---------------------------------------------------------------------------
// CSV
// ---------------------------------------------------------------------------

export function buildTransactionsCsv(transactions, ctx) {
  const rows = flattenRows(transactions);
  const includeCost = Boolean(ctx.includeCost);
  const lines = [];

  lines.push(sectionBlock('KantinFlow SIM - Riwayat Transaksi Stok', [
    csvRow(['Dibuat pada', formatDateTimeId(ctx.generatedAt.toISOString())]),
    csvRow(['Penyusun', formulaGuard(ctx.actorName || '—')]),
    csvRow(['Periode', periodLabel(ctx)]),
    csvRow(['Filter barang', formulaGuard(itemLabel(ctx))]),
    csvRow(['Filter jenis', typeLabel(ctx)]),
    csvRow(['Pencarian', formulaGuard(searchLabel(ctx))]),
  ]));

  const header = [
    'Waktu', 'Jenis', 'Barang', 'Kode', 'Batch', 'Kedaluwarsa',
    'Jumlah', 'Satuan', 'Alasan', 'Catatan', 'Pencatat',
  ];
  if (includeCost) header.push('Total Biaya');

  lines.push(sectionBlock('Rincian Transaksi', [
    csvRow(header),
    ...rows.map(({ tx, line }) => {
      const row = [
        witaStamp(tx.recordedAt),
        getTypeLabel(tx.type),
        formulaGuard(tx.item?.name ?? 'Barang tidak dikenal'),
        tx.item?.code ?? '',
        line?.batchCode ?? '',
        line?.expiresOn ?? '',
        money(line?.quantityDelta ?? tx.totalQuantity),
        tx.item?.baseUnit ?? '',
        formulaGuard(tx.reason ?? ''),
        formulaGuard(tx.note ?? ''),
        formulaGuard(tx.actor?.name ?? tx.actor?.email ?? '—'),
      ];
      if (includeCost) row.push(money(line?.lineCost ?? tx.totalCost));
      return csvRow(row);
    }),
  ]));

  // BOM UTF-8 agar Excel membaca file sebagai UTF-8 (tanpa mojibake).
  return `\uFEFF${lines.join('\r\n')}`;
}

// ---------------------------------------------------------------------------
// Nama file
// ---------------------------------------------------------------------------

export function buildTransactionExportFilename(ctx, ext) {
  const datePart = ctx.from && ctx.to
    ? `${ctx.from}_${ctx.to}`
    : ctx.from
      ? `${ctx.from}_dst`
      : ctx.to
        ? `sd_${ctx.to}`
        : 'semua-periode';
  const typePart = ctx.typeLabel && ctx.typeLabel.trim()
    ? slug(ctx.typeLabel)
    : 'semua-jenis';
  const searchPart = ctx.search && ctx.search.trim()
    ? `_cari-${slug(ctx.search)}`
    : '';
  return `riwayat-transaksi_${datePart}_${typePart}${searchPart}.${ext}`;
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

function drawPageFurniture(doc, ctx) {
  const total = doc.internal.getNumberOfPages();
  const printedAt = formatDateTimeId(ctx.generatedAt.toISOString());
  for (let page = 1; page <= total; page += 1) {
    doc.setPage(page);
    const width = doc.internal.pageSize.getWidth();

    if (page > 1) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8);
      doc.setTextColor(71, 85, 105);
      doc.text('Riwayat Transaksi Stok - KantinFlow SIM', MARGIN_X, 26);
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.5);
      doc.line(MARGIN_X, 30, width - MARGIN_X, 30);
    }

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

function filterGrid(doc, ctx, y) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentWidth = pageWidth - MARGIN_X * 2;
  const col = contentWidth / 2;

  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.text('Periode', MARGIN_X, y);
  doc.text('Filter barang', MARGIN_X + col, y);
  y += 12;
  doc.setFont('helvetica', 'normal');
  doc.text(periodLabel(ctx), MARGIN_X, y);
  doc.text(itemLabel(ctx), MARGIN_X + col, y);
  y += 14;
  doc.setFont('helvetica', 'bold');
  doc.text('Jenis', MARGIN_X, y);
  doc.text('Pencarian', MARGIN_X + col, y);
  y += 12;
  doc.setFont('helvetica', 'normal');
  doc.text(typeLabel(ctx), MARGIN_X, y);
  doc.text(searchLabel(ctx), MARGIN_X + col, y);
  y += 12;
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Dicetak ${formatDateTimeId(ctx.generatedAt.toISOString())} oleh ${ctx.actorName || '—'}`,
    MARGIN_X,
    y,
  );
  return y + 24;
}

export function buildTransactionsPdf(transactions, ctx) {
  const doc = new jsPDF({ unit: 'pt', format: 'a4', orientation: 'portrait' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const contentWidth = pageWidth - MARGIN_X * 2;
  const includeCost = Boolean(ctx.includeCost);
  const rows = flattenRows(transactions);
  let y = 48;

  // Kop dokumen.
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(16);
  doc.setTextColor(15, 23, 42);
  doc.text('Riwayat Transaksi Stok', MARGIN_X, y);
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

  y = filterGrid(doc, ctx, y);

  // Ringkasan jumlah.
  const head = [
    includeCost
      ? ['Waktu', 'Jenis', 'Barang', 'Batch', 'Jumlah', 'Alasan', 'Pencatat', 'Total Biaya']
      : ['Waktu', 'Jenis', 'Barang', 'Batch', 'Jumlah', 'Alasan', 'Pencatat'],
  ];
  const columnStyles = includeCost
    ? {
        0: { cellWidth: contentWidth * 0.125 },
        1: { cellWidth: contentWidth * 0.105 },
        2: { cellWidth: contentWidth * 0.15 },
        3: { cellWidth: contentWidth * 0.145 },
        4: { cellWidth: contentWidth * 0.10, halign: 'right' },
        5: { cellWidth: contentWidth * 0.16 },
        6: { cellWidth: contentWidth * 0.10 },
        7: { cellWidth: contentWidth * 0.115, halign: 'right' },
      }
    : {
        0: { cellWidth: contentWidth * 0.135 },
        1: { cellWidth: contentWidth * 0.115 },
        2: { cellWidth: contentWidth * 0.165 },
        3: { cellWidth: contentWidth * 0.16 },
        4: { cellWidth: contentWidth * 0.11, halign: 'right' },
        5: { cellWidth: contentWidth * 0.18 },
        6: { cellWidth: contentWidth * 0.135 },
      };

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(15, 23, 42);
  doc.text(`Rincian Transaksi (${transactions.length})`, MARGIN_X, y);
  y += 14;

  if (rows.length === 0) {
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text('Tidak ada transaksi untuk filter ini.', MARGIN_X, y);
  } else {
    drawTable(doc, {
      head,
      body: rows.map(({ tx, line }) => {
        const base = [
          witaStamp(tx.recordedAt) || '—',
          getTypeLabel(tx.type),
          tx.item?.name ?? '—',
          line?.batchCode ?? '—',
          `${line?.quantityDelta ?? tx.totalQuantity} ${tx.item?.baseUnit ?? ''}`.trim(),
          truncate(tx.reason ?? tx.note ?? '—', REASON_LIMIT),
          tx.actor?.name ?? tx.actor?.email ?? '—',
        ];
        if (includeCost) base.push(formatRupiah(line?.lineCost ?? tx.totalCost));
        return base;
      }),
      startY: y,
      fontSize: 7,
      columnStyles,
    });
  }

  drawPageFurniture(doc, ctx);
  return doc;
}
