import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import { formatCurrencyIDR, formatDateID, formatNumberID } from '../shared/inventoryRules';
import type {
  AssetReportBundle,
  FixedAsset,
  InventoryItem,
  Purchase,
  StockTransaction,
} from '../shared/types';
import { buildXlsxBytes, type XlsxSheetInput } from './xlsxBuilder';

export type AssetReportTabKey = 'daftar' | 'kategori' | 'lokasi' | 'status';

export interface ReportBundle {
  companyName: string;
  periodLabel: string;
  summary: {
    totalIncomingQuantity: number;
    totalOutgoingQuantity: number;
    totalCurrentStock: number;
    totalPurchaseValue: number;
    totalItemsTracked: number;
    confirmedPurchasesCount: number;
  };
  stockReport: InventoryItem[];
  stockInReport: StockTransaction[];
  stockOutReport: StockTransaction[];
  purchaseReport: Purchase[];
}

export type ReportTabKey = 'summary' | 'stock' | 'stock-in' | 'stock-out' | 'purchases';

export function exportReportToPDF(tab: ReportTabKey, data: ReportBundle) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const titleMap: Record<ReportTabKey, string> = {
    summary: 'Ringkasan Inventaris',
    stock: 'Laporan Stok Barang',
    'stock-in': 'Laporan Stock In',
    'stock-out': 'Laporan Stock Out',
    purchases: 'Laporan Belanja Bulanan',
  };

  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(`${data.companyName} — ${titleMap[tab]}`, 40, 42);

  doc.setFontSize(9.5);
  doc.setTextColor(100, 116, 139);
  doc.text(`Periode: ${data.periodLabel}   |   Dicetak: ${formatDateID(new Date().toISOString())}`, 40, 60);

  if (tab === 'summary') {
    autoTable(doc, {
      startY: 78,
      head: [['Metrik Inventaris', 'Nilai']],
      body: [
        ['Total Jenis Barang Aktif', formatNumberID(data.summary.totalItemsTracked)],
        ['Total Stok Saat Ini', formatNumberID(data.summary.totalCurrentStock)],
        ['Total Barang Masuk (Stock In)', formatNumberID(data.summary.totalIncomingQuantity)],
        ['Total Barang Keluar (Stock Out)', formatNumberID(data.summary.totalOutgoingQuantity)],
        ['Belanja Bulanan Terkonfirmasi', formatNumberID(data.summary.confirmedPurchasesCount)],
        ['Total Nilai Belanja Terkonfirmasi', formatCurrencyIDR(data.summary.totalPurchaseValue)],
      ],
      styles: { fontSize: 10, cellPadding: 8 },
      headStyles: { fillColor: [29, 78, 216] },
    });
  } else if (tab === 'stock') {
    autoTable(doc, {
      startY: 78,
      head: [['Kode', 'Nama Barang', 'Kategori', 'Jenis Barang', 'Satuan', 'Stok Saat Ini', 'Minimum', 'Status']],
      body: data.stockReport.map((i) => [
        i.code,
        i.name,
        i.categoryName,
        i.itemType,
        i.unit,
        formatNumberID(i.currentStock),
        formatNumberID(i.minimumStock),
        i.stockStatus,
      ]),
      styles: { fontSize: 9, cellPadding: 6 },
      headStyles: { fillColor: [29, 78, 216] },
    });
  } else if (tab === 'stock-in') {
    autoTable(doc, {
      startY: 78,
      head: [['ID Transaksi', 'Tanggal', 'Kode', 'Nama Barang', 'Jumlah', 'Sumber', 'Keterangan', 'Dibuat Oleh']],
      body: data.stockInReport.map((t) => [
        t.transactionCode,
        formatDateID(t.transactionDate),
        t.itemCode,
        t.itemName,
        `${formatNumberID(t.quantity)} ${t.itemUnit}`,
        t.source,
        t.description,
        t.createdByName,
      ]),
      styles: { fontSize: 8.5, cellPadding: 5 },
      headStyles: { fillColor: [29, 78, 216] },
    });
  } else if (tab === 'stock-out') {
    autoTable(doc, {
      startY: 78,
      head: [['ID Transaksi', 'Tanggal', 'Kode', 'Nama Barang', 'Jumlah', 'Keperluan', 'Dibuat Oleh']],
      body: data.stockOutReport.map((t) => [
        t.transactionCode,
        formatDateID(t.transactionDate),
        t.itemCode,
        t.itemName,
        `${formatNumberID(t.quantity)} ${t.itemUnit}`,
        t.description,
        t.createdByName,
      ]),
      styles: { fontSize: 8.5, cellPadding: 5 },
      headStyles: { fillColor: [29, 78, 216] },
    });
  } else if (tab === 'purchases') {
    autoTable(doc, {
      startY: 78,
      head: [['No. Belanja', 'Tanggal', 'Toko / Supplier', 'Jumlah Item', 'Total Belanja', 'Status', 'Dibuat Oleh']],
      body: data.purchaseReport.map((p) => [
        p.purchaseNumber,
        formatDateID(p.purchaseDate),
        p.supplierName,
        formatNumberID(p.itemCount),
        formatCurrencyIDR(p.totalAmount),
        p.status,
        p.createdByName,
      ]),
      styles: { fontSize: 9, cellPadding: 6 },
      headStyles: { fillColor: [29, 78, 216] },
    });
  }

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`rekap-${tab}-${stamp}.pdf`);
}

export function exportReportToExcel(tab: ReportTabKey, data: ReportBundle) {
  const summarySheet: XlsxSheetInput = {
    name: 'Ringkasan',
    headers: ['Metrik Inventaris', 'Nilai'],
    rows: [
      ['Total Jenis Barang Aktif', data.summary.totalItemsTracked],
      ['Total Stok Saat Ini', data.summary.totalCurrentStock],
      ['Total Stock In', data.summary.totalIncomingQuantity],
      ['Total Stock Out', data.summary.totalOutgoingQuantity],
      ['Jumlah Belanja Terkonfirmasi', data.summary.confirmedPurchasesCount],
      ['Total Nilai Belanja Terkonfirmasi (IDR)', data.summary.totalPurchaseValue],
    ],
  };

  const stockSheet: XlsxSheetInput = {
    name: 'Laporan Stok',
    headers: ['Kode Barang', 'Nama Barang', 'Kategori', 'Jenis Barang', 'Satuan', 'Stok Saat Ini', 'Minimum Stok', 'Status Stok'],
    rows: data.stockReport.map((i) => [
      i.code,
      i.name,
      i.categoryName,
      i.itemType,
      i.unit,
      i.currentStock,
      i.minimumStock,
      i.stockStatus,
    ]),
  };

  const stockInSheet: XlsxSheetInput = {
    name: 'Stock In',
    headers: ['ID Transaksi', 'Tanggal', 'Kode Barang', 'Nama Barang', 'Jumlah', 'Satuan', 'Sumber', 'Keterangan', 'Dibuat Oleh'],
    rows: data.stockInReport.map((t) => [
      t.transactionCode,
      t.transactionDate,
      t.itemCode,
      t.itemName,
      t.quantity,
      t.itemUnit,
      t.source,
      t.description,
      t.createdByName,
    ]),
  };

  const stockOutSheet: XlsxSheetInput = {
    name: 'Stock Out',
    headers: ['ID Transaksi', 'Tanggal', 'Kode Barang', 'Nama Barang', 'Jumlah', 'Satuan', 'Keperluan', 'Dibuat Oleh'],
    rows: data.stockOutReport.map((t) => [
      t.transactionCode,
      t.transactionDate,
      t.itemCode,
      t.itemName,
      t.quantity,
      t.itemUnit,
      t.description,
      t.createdByName,
    ]),
  };

  const purchaseSheet: XlsxSheetInput = {
    name: 'Belanja Bulanan',
    headers: ['Nomor Belanja', 'Tanggal', 'Toko / Supplier', 'Jumlah Item', 'Total Belanja (IDR)', 'Status', 'Dibuat Oleh'],
    rows: data.purchaseReport.map((p) => [
      p.purchaseNumber,
      p.purchaseDate,
      p.supplierName,
      p.itemCount,
      p.totalAmount,
      p.status,
      p.createdByName,
    ]),
  };

  const sheets =
    tab === 'summary'
      ? [summarySheet, stockSheet, stockInSheet, stockOutSheet, purchaseSheet]
      : tab === 'stock'
      ? [stockSheet]
      : tab === 'stock-in'
      ? [stockInSheet]
      : tab === 'stock-out'
      ? [stockOutSheet]
      : [purchaseSheet];

  const xlsxBytes = buildXlsxBytes(sheets);
  const blob = new Blob([xlsxBytes.slice().buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const stamp = new Date().toISOString().slice(0, 10);
  a.href = url;
  a.download = `rekap-${tab}-${stamp}.xlsx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportAssetReportToPDF(
  tab: AssetReportTabKey,
  bundle: AssetReportBundle,
  companyName: string,
  periodLabel: string
) {
  const doc = new jsPDF({ orientation: 'landscape', unit: 'pt', format: 'a4' });
  const titleMap: Record<AssetReportTabKey, string> = {
    daftar: 'Laporan Daftar & Penyusutan Aset Tetap',
    kategori: 'Laporan Aset Berdasarkan Kategori',
    lokasi: 'Laporan Aset Berdasarkan Lokasi',
    status: 'Laporan Aset Berdasarkan Status Penyusutan',
  };

  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(`${companyName} — ${titleMap[tab]}`, 40, 42);

  doc.setFontSize(9.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `Filter/Periode: ${periodLabel}   |   Total Nilai Beli: ${formatCurrencyIDR(
      bundle.summary.totalPurchaseValue
    )}   |   Nilai Buku Saat Ini: ${formatCurrencyIDR(bundle.summary.totalCurrentBookValue)}`,
    40,
    60
  );

  if (tab === 'daftar') {
    autoTable(doc, {
      startY: 78,
      head: [
        [
          'Kode Aset',
          'Nama Aset',
          'Kategori',
          'Lokasi',
          'Tempat Pembelian',
          'Masa Garansi',
          'Tgl Beli',
          'Harga Pembelian',
          'Masa Pakai',
          'Akumulasi Penyusutan',
          'Status Aset',
          'Nilai Aset Saat Ini',
        ],
      ],
      body: bundle.assets.map((a) => [
        a.code,
        a.name,
        a.categoryName,
        a.location,
        a.purchaseSource || '-',
        a.warrantyPeriod || '-',
        formatDateID(a.purchaseDate),
        formatCurrencyIDR(a.purchasePrice),
        a.isDepreciable ? `${a.usefulLifeYears} Thn` : 'Non-Susut',
        a.isDepreciable
          ? `${formatCurrencyIDR(a.accumulatedDepreciation)} (${a.depreciationPercentage}%)`
          : 'Rp0 (0%)',
        a.assetStatus,
        formatCurrencyIDR(a.currentBookValue),
      ]),
      styles: { fontSize: 7.8, cellPadding: 4.5 },
      headStyles: { fillColor: [29, 78, 216] },
    });
  } else if (tab === 'kategori') {
    autoTable(doc, {
      startY: 78,
      head: [
        [
          'Kategori Aset',
          'Jumlah Aset',
          'Total Harga Pembelian',
          'Total Akumulasi Penyusutan',
          'Total Nilai Aset Saat Ini',
        ],
      ],
      body: bundle.byCategory.map((c) => [
        c.categoryName,
        formatNumberID(c.assetCount),
        formatCurrencyIDR(c.totalPurchasePrice),
        formatCurrencyIDR(c.totalAccumulatedDepreciation),
        formatCurrencyIDR(c.totalBookValue),
      ]),
      styles: { fontSize: 9.5, cellPadding: 7 },
      headStyles: { fillColor: [29, 78, 216] },
    });
  } else if (tab === 'lokasi') {
    autoTable(doc, {
      startY: 78,
      head: [
        [
          'Lokasi Penempatan Aset',
          'Jumlah Aset',
          'Total Harga Pembelian',
          'Total Akumulasi Penyusutan',
          'Total Nilai Aset Saat Ini',
        ],
      ],
      body: bundle.byLocation.map((l) => [
        l.location,
        formatNumberID(l.assetCount),
        formatCurrencyIDR(l.totalPurchasePrice),
        formatCurrencyIDR(l.totalAccumulatedDepreciation),
        formatCurrencyIDR(l.totalBookValue),
      ]),
      styles: { fontSize: 9.5, cellPadding: 7 },
      headStyles: { fillColor: [29, 78, 216] },
    });
  } else if (tab === 'status') {
    autoTable(doc, {
      startY: 78,
      head: [
        [
          'Status Penyusutan Aset',
          'Jumlah Aset',
          'Total Harga Pembelian',
          'Total Akumulasi Penyusutan',
          'Total Nilai Aset Saat Ini',
        ],
      ],
      body: bundle.byStatus.map((s) => [
        s.status,
        formatNumberID(s.assetCount),
        formatCurrencyIDR(s.totalPurchasePrice),
        formatCurrencyIDR(s.totalAccumulatedDepreciation),
        formatCurrencyIDR(s.totalBookValue),
      ]),
      styles: { fontSize: 9.5, cellPadding: 7 },
      headStyles: { fillColor: [29, 78, 216] },
    });
  }

  const stamp = new Date().toISOString().slice(0, 10);
  doc.save(`laporan-aset-${tab}-${stamp}.pdf`);
}

export function exportAssetReportToExcel(bundle: AssetReportBundle) {
  const summarySheet: XlsxSheetInput = {
    name: 'Ringkasan Aset',
    headers: ['Metrik Inventori Aset', 'Nilai'],
    rows: [
      ['Total Aset Terdaftar', bundle.summary.totalAssets],
      ['Total Nilai Pembelian (IDR)', bundle.summary.totalPurchaseValue],
      ['Total Akumulasi Penyusutan (IDR)', bundle.summary.totalAccumulatedDepreciation],
      ['Total Nilai Aset Saat Ini / Nilai Buku (IDR)', bundle.summary.totalCurrentBookValue],
      ['Aset Dalam Penyusutan', bundle.summary.underDepreciationCount],
      ['Aset Selesai Disusutkan', bundle.summary.fullyDepreciatedCount],
      ['Aset Tidak Disusutkan', bundle.summary.nonDepreciableCount],
    ],
  };

  const assetsSheet: XlsxSheetInput = {
    name: 'Daftar & Penyusutan Aset',
    headers: [
      'Kode Aset',
      'Nama Aset',
      'Kategori',
      'Spesifikasi',
      'Lokasi',
      'Tempat Pembelian',
      'Masa Garansi',
      'Tanggal Pembelian',
      'Harga Pembelian (IDR)',
      'Masa Pakai (Tahun)',
      'Nilai Residu (IDR)',
      'Metode Penyusutan',
      'Tgl Selesai Penyusutan',
      'Penyusutan Tahunan (IDR)',
      'Akumulasi Penyusutan (IDR)',
      'Persentase Penyusutan (%)',
      'Status Aset',
      'Nilai Aset Saat Ini (IDR)',
    ],
    rows: bundle.assets.map((a) => [
      a.code,
      a.name,
      a.categoryName,
      a.specification,
      a.location,
      a.purchaseSource || '-',
      a.warrantyPeriod || '-',
      a.purchaseDate,
      a.purchasePrice,
      a.usefulLifeYears,
      a.residualValue,
      !a.isDepreciable
        ? 'Tidak Disusutkan'
        : a.depreciationMethod === 'STRAIGHT_LINE'
        ? 'Garis Lurus (Straight Line)'
        : 'Saldo Menurun (Declining Balance)',
      a.depreciationEndDate ?? '-',
      a.annualDepreciation,
      a.accumulatedDepreciation,
      a.depreciationPercentage,
      a.assetStatus,
      a.currentBookValue,
    ]),
  };

  const categorySheet: XlsxSheetInput = {
    name: 'Per Kategori',
    headers: [
      'Kategori Aset',
      'Jumlah Aset',
      'Total Harga Pembelian (IDR)',
      'Total Akumulasi Penyusutan (IDR)',
      'Total Nilai Aset Saat Ini (IDR)',
    ],
    rows: bundle.byCategory.map((c) => [
      c.categoryName,
      c.assetCount,
      c.totalPurchasePrice,
      c.totalAccumulatedDepreciation,
      c.totalBookValue,
    ]),
  };

  const locationSheet: XlsxSheetInput = {
    name: 'Per Lokasi',
    headers: [
      'Lokasi Aset',
      'Jumlah Aset',
      'Total Harga Pembelian (IDR)',
      'Total Akumulasi Penyusutan (IDR)',
      'Total Nilai Aset Saat Ini (IDR)',
    ],
    rows: bundle.byLocation.map((l) => [
      l.location,
      l.assetCount,
      l.totalPurchasePrice,
      l.totalAccumulatedDepreciation,
      l.totalBookValue,
    ]),
  };

  const statusSheet: XlsxSheetInput = {
    name: 'Per Status',
    headers: [
      'Status Penyusutan',
      'Jumlah Aset',
      'Total Harga Pembelian (IDR)',
      'Total Akumulasi Penyusutan (IDR)',
      'Total Nilai Aset Saat Ini (IDR)',
    ],
    rows: bundle.byStatus.map((s) => [
      s.status,
      s.assetCount,
      s.totalPurchasePrice,
      s.totalAccumulatedDepreciation,
      s.totalBookValue,
    ]),
  };

  const xlsxBytes = buildXlsxBytes([
    summarySheet,
    assetsSheet,
    categorySheet,
    locationSheet,
    statusSheet,
  ]);
  downloadXlsxFile(xlsxBytes, `laporan-inventori-aset-${new Date().toISOString().slice(0, 10)}.xlsx`);
}

function downloadXlsxFile(xlsxBytes: Uint8Array, filename: string) {
  const blob = new Blob([xlsxBytes.slice().buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

export function exportItemsListToExcel(items: InventoryItem[]) {
  const sheet: XlsxSheetInput = {
    name: 'Data Barang',
    headers: [
      'ID / Kode Barang',
      'Nama Barang',
      'Kategori',
      'Jenis Barang',
      'Satuan',
      'Stok Saat Ini',
      'Minimum Stok',
      'Status Stok',
      'Deskripsi',
      'Status Arsip',
    ],
    rows: items.map((i) => [
      i.code,
      i.name,
      i.categoryName,
      i.itemType,
      i.unit,
      i.currentStock,
      i.minimumStock,
      i.stockStatus,
      i.description ?? '-',
      i.isArchived ? 'Diarsipkan' : 'Aktif',
    ]),
  };
  const stamp = new Date().toISOString().slice(0, 10);
  downloadXlsxFile(buildXlsxBytes([sheet]), `data-barang-${stamp}.xlsx`);
}

export function exportAssetsListToExcel(assets: FixedAsset[]) {
  const sheet: XlsxSheetInput = {
    name: 'Data Aset Tetap',
    headers: [
      'Kode Aset',
      'Nama Aset',
      'Kategori',
      'Spesifikasi',
      'Lokasi',
      'Tempat Pembelian',
      'Masa Garansi',
      'Tanggal Pembelian',
      'Harga Pembelian (IDR)',
      'Masa Pakai (Tahun)',
      'Nilai Residu (IDR)',
      'Metode Penyusutan',
      'Tgl Selesai Penyusutan',
      'Penyusutan Tahunan (IDR)',
      'Akumulasi Penyusutan (IDR)',
      'Persentase Penyusutan (%)',
      'Status Aset',
      'Nilai Aset Saat Ini (IDR)',
    ],
    rows: assets.map((a) => [
      a.code,
      a.name,
      a.categoryName,
      a.specification,
      a.location,
      a.purchaseSource || '-',
      a.warrantyPeriod || '-',
      a.purchaseDate,
      a.purchasePrice,
      a.usefulLifeYears,
      a.residualValue,
      !a.isDepreciable
        ? 'Tidak Disusutkan'
        : a.depreciationMethod === 'STRAIGHT_LINE'
        ? 'Garis Lurus (Straight Line)'
        : 'Saldo Menurun (Declining Balance)',
      a.depreciationEndDate ?? '-',
      a.annualDepreciation,
      a.accumulatedDepreciation,
      a.depreciationPercentage,
      a.assetStatus,
      a.currentBookValue,
    ]),
  };
  const stamp = new Date().toISOString().slice(0, 10);
  downloadXlsxFile(buildXlsxBytes([sheet]), `data-inventori-aset-${stamp}.xlsx`);
}

export function exportTransactionsToExcel(type: 'IN' | 'OUT', transactions: StockTransaction[]) {
  const isIn = type === 'IN';
  const sheet: XlsxSheetInput = {
    name: isIn ? 'Stock In' : 'Stock Out',
    headers: [
      'ID Transaksi',
      'Tanggal Transaksi',
      'Kode Barang',
      'Nama Barang',
      'Kategori',
      isIn ? 'Jumlah Masuk' : 'Jumlah Keluar',
      'Satuan',
      'Stok Sebelum',
      'Stok Sesudah',
      isIn ? 'Sumber' : 'Keperluan',
      'Keterangan',
      'Dibuat Oleh',
    ],
    rows: transactions.map((t) => [
      t.transactionCode,
      t.transactionDate,
      t.itemCode,
      t.itemName,
      t.categoryName,
      t.quantity,
      t.itemUnit,
      t.stockBefore,
      t.stockAfter,
      t.source,
      t.description,
      t.createdByName,
    ]),
  };
  const stamp = new Date().toISOString().slice(0, 10);
  downloadXlsxFile(
    buildXlsxBytes([sheet]),
    `data-${isIn ? 'stock-in' : 'stock-out'}-${stamp}.xlsx`
  );
}

export function exportPurchasesListToExcel(purchases: Purchase[]) {
  const sheet: XlsxSheetInput = {
    name: 'Belanja Bulanan',
    headers: [
      'Nomor Belanja',
      'Tanggal Pembelian',
      'Toko / Supplier',
      'Jumlah Jenis Barang',
      'Total Unit',
      'Total Belanja (IDR)',
      'Status Belanja',
      'Stock In Otomatis',
      'Catatan',
      'Dibuat Oleh',
    ],
    rows: purchases.map((p) => [
      p.purchaseNumber,
      p.purchaseDate,
      p.supplierName,
      p.itemCount,
      p.totalQuantity,
      p.totalAmount,
      p.status,
      p.stockInGenerated ? 'Ya' : 'Belum',
      p.description ?? '-',
      p.createdByName,
    ]),
  };
  const stamp = new Date().toISOString().slice(0, 10);
  downloadXlsxFile(buildXlsxBytes([sheet]), `data-belanja-bulanan-${stamp}.xlsx`);
}

