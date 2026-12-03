import React, { useCallback, useEffect, useState } from 'react';
import { FileSpreadsheet, FileText, Printer, RotateCcw } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import {
  exportReportToExcel,
  exportReportToPDF,
  type ReportTabKey,
} from '../lib/exportUtils';
import { formatCurrencyIDR, formatDateID, formatNumberID } from '../shared/inventoryRules';
import type {
  AuthUser,
  Category,
  InventoryItem,
  Purchase,
  StockTransaction,
} from '../shared/types';
import {
  EmptyState,
  PurchaseStatusTag,
  StockStatusTag,
  TableSkeleton,
} from '../components/ui/CommonUI';

interface ReportsResponse {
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

interface ReportsPageProps {
  user: AuthUser;
  companyName: string;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

const TABS: Array<{ key: ReportTabKey; label: string }> = [
  { key: 'summary', label: 'Ringkasan Inventaris' },
  { key: 'stock', label: 'Laporan Stok' },
  { key: 'stock-in', label: 'Laporan Stock In' },
  { key: 'stock-out', label: 'Laporan Stock Out' },
  { key: 'purchases', label: 'Laporan Belanja Bulanan' },
];

export function ReportsPage({ user, companyName, onToast }: ReportsPageProps) {
  const isAdmin = user.role === 'ADMIN';
  const [activeTab, setActiveTab] = useState<ReportTabKey>('summary');
  const [data, setData] = useState<ReportsResponse | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [month, setMonth] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [itemId, setItemId] = useState('');

  useEffect(() => {
    apiRequest<{ data: Category[] }>('/api/categories')
      .then((res) => setCategories(res.data))
      .catch(() => {});
    apiRequest<{ data: InventoryItem[] }>('/api/items', { query: { pageSize: 100 } })
      .then((res) => setItems(res.data))
      .catch(() => {});
  }, []);

  const loadReports = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<ReportsResponse>('/api/reports', {
        query: { month, startDate, endDate, categoryId, itemId },
      });
      setData(res);
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal memuat rekap laporan.');
    } finally {
      setLoading(false);
    }
  }, [month, startDate, endDate, categoryId, itemId, onToast]);

  useEffect(() => {
    loadReports();
  }, [loadReports]);

  const periodLabel = month
    ? `Bulan ${month}`
    : startDate || endDate
    ? `${startDate || 'Awal'} s/d ${endDate || 'Sekarang'}`
    : 'Semua Periode';

  const handleResetFilters = () => {
    setMonth('');
    setStartDate('');
    setEndDate('');
    setCategoryId('');
    setItemId('');
  };

  const handleExportPDF = () => {
    if (!data) return;
    exportReportToPDF(activeTab, { ...data, companyName, periodLabel });
    onToast('success', 'Laporan PDF berhasil diunduh.');
  };

  const handleExportExcel = () => {
    if (!data) return;
    exportReportToExcel(activeTab, { ...data, companyName, periodLabel });
    onToast('success', 'Laporan Excel (.xlsx) berhasil diunduh.');
  };

  return (
    <div className="space-y-5">
      {/* Filter Bar & Export Actions */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3 no-print">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="month"
              value={month}
              onChange={(e) => {
                setMonth(e.target.value);
                if (e.target.value) {
                  setStartDate('');
                  setEndDate('');
                }
              }}
              aria-label="Filter bulanan"
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
            />
            <input
              type="date"
              value={startDate}
              onChange={(e) => {
                setStartDate(e.target.value);
                if (e.target.value) setMonth('');
              }}
              aria-label="Tanggal mulai laporan"
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
            />
            <input
              type="date"
              value={endDate}
              onChange={(e) => {
                setEndDate(e.target.value);
                if (e.target.value) setMonth('');
              }}
              aria-label="Tanggal akhir laporan"
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
            />
            <select
              value={categoryId}
              onChange={(e) => setCategoryId(e.target.value)}
              aria-label="Filter kategori laporan"
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
            >
              <option value="">Semua Kategori</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <select
              value={itemId}
              onChange={(e) => setItemId(e.target.value)}
              aria-label="Filter barang laporan"
              className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 max-w-[200px]"
            >
              <option value="">Semua Barang</option>
              {items.map((it) => (
                <option key={it.id} value={it.id}>
                  {it.code} — {it.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={handleResetFilters}
              className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-medium text-slate-600 hover:text-slate-900 hover:bg-slate-100 rounded-lg"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={handleExportPDF}
                  disabled={!data || loading}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50 whitespace-nowrap"
                >
                  <FileText className="w-3.5 h-3.5" />
                  Ekspor PDF
                </button>
                <button
                  type="button"
                  onClick={handleExportExcel}
                  disabled={!data || loading}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-800 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-lg disabled:opacity-50 whitespace-nowrap"
                >
                  <FileSpreadsheet className="w-3.5 h-3.5" />
                  Ekspor Excel
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg whitespace-nowrap"
            >
              <Printer className="w-3.5 h-3.5" />
              Cetak
            </button>
          </div>
        </div>

        {/* Report Section Tabs */}
        <div
          role="tablist"
          aria-label="Jenis Rekap Laporan"
          className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg"
        >
          {TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={activeTab === t.key}
              onClick={() => setActiveTab(t.key)}
              className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                activeTab === t.key
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      {/* Report Content Panel */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              {TABS.find((t) => t.key === activeTab)?.label}
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              {companyName} · Periode: {periodLabel}
            </p>
          </div>
        </div>

        {loading || !data ? (
          <TableSkeleton rows={6} cols={6} />
        ) : activeTab === 'summary' ? (
          <div className="p-6 space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
                <p className="text-xs text-slate-500">Total Masuk (Stock In)</p>
                <p className="mt-1.5 text-2xl font-bold font-mono text-emerald-700 tabular-nums">
                  +{formatNumberID(data.summary.totalIncomingQuantity)}
                </p>
              </div>
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
                <p className="text-xs text-slate-500">Total Keluar (Stock Out)</p>
                <p className="mt-1.5 text-2xl font-bold font-mono text-red-700 tabular-nums">
                  -{formatNumberID(data.summary.totalOutgoingQuantity)}
                </p>
              </div>
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
                <p className="text-xs text-slate-500">Total Stok Saat Ini</p>
                <p className="mt-1.5 text-2xl font-bold font-mono text-slate-900 tabular-nums">
                  {formatNumberID(data.summary.totalCurrentStock)}
                </p>
              </div>
              <div className="p-4 rounded-xl border border-slate-200 bg-slate-50/50">
                <p className="text-xs text-slate-500">Total Nilai Belanja Terkonfirmasi</p>
                <p className="mt-1.5 text-2xl font-bold font-mono text-blue-700 tabular-nums">
                  {formatCurrencyIDR(data.summary.totalPurchaseValue)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 pt-2">
              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Kondisi Stok Terfilter ({data.stockReport.length} Barang)
                </h3>
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <tr>
                        <th className="px-3 py-2.5">Barang</th>
                        <th className="px-3 py-2.5 text-right">Stok</th>
                        <th className="px-3 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.stockReport.slice(0, 8).map((item) => (
                        <tr key={item.id}>
                          <td className="px-3 py-2 font-medium text-slate-900">
                            {item.name}{' '}
                            <span className="font-mono text-slate-400">({item.code})</span>
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatNumberID(item.currentStock)} {item.unit}
                          </td>
                          <td className="px-3 py-2">
                            <StockStatusTag status={item.stockStatus} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-3">
                  Belanja Bulanan Terfilter ({data.purchaseReport.length} Transaksi)
                </h3>
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <tr>
                        <th className="px-3 py-2.5">No. Belanja</th>
                        <th className="px-3 py-2.5">Supplier</th>
                        <th className="px-3 py-2.5 text-right">Total</th>
                        <th className="px-3 py-2.5">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {data.purchaseReport.slice(0, 8).map((p) => (
                        <tr key={p.id}>
                          <td className="px-3 py-2 font-mono">{p.purchaseNumber}</td>
                          <td className="px-3 py-2 text-slate-700">{p.supplierName}</td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                            {formatCurrencyIDR(p.totalAmount)}
                          </td>
                          <td className="px-3 py-2">
                            <PurchaseStatusTag status={p.status} />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>
        ) : activeTab === 'stock' ? (
          data.stockReport.length === 0 ? (
            <EmptyState title="Tidak ada data stok" description="Ubah filter untuk melihat laporan stok." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                    <th className="px-4 py-3">Kode</th>
                    <th className="px-4 py-3">Nama Barang</th>
                    <th className="px-4 py-3">Kategori</th>
                    <th className="px-4 py-3 text-right">Stok Saat Ini</th>
                    <th className="px-4 py-3 text-right">Minimum Stok</th>
                    <th className="px-4 py-3">Status Stok</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.stockReport.map((item) => (
                    <tr key={item.id}>
                      <td className="px-4 py-3 font-mono text-xs">{item.code}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{item.name}</td>
                      <td className="px-4 py-3 text-slate-600">{item.categoryName}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                        {formatNumberID(item.currentStock)} {item.unit}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-slate-500 tabular-nums">
                        {formatNumberID(item.minimumStock)} {item.unit}
                      </td>
                      <td className="px-4 py-3">
                        <StockStatusTag status={item.stockStatus} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : activeTab === 'stock-in' ? (
          data.stockInReport.length === 0 ? (
            <EmptyState title="Tidak ada data Stock In" description="Belum ada transaksi barang masuk pada periode ini." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                    <th className="px-4 py-3">Tanggal</th>
                    <th className="px-4 py-3">ID Transaksi</th>
                    <th className="px-4 py-3">Barang</th>
                    <th className="px-4 py-3 text-right">Jumlah</th>
                    <th className="px-4 py-3">Sumber</th>
                    <th className="px-4 py-3">Dibuat Oleh</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.stockInReport.map((tx) => (
                    <tr key={tx.id}>
                      <td className="px-4 py-3 whitespace-nowrap tabular-nums">{formatDateID(tx.transactionDate)}</td>
                      <td className="px-4 py-3 font-mono text-xs">{tx.transactionCode}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{tx.itemName}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-emerald-700 tabular-nums">
                        +{formatNumberID(tx.quantity)} {tx.itemUnit}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{tx.source}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">{tx.createdByName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : activeTab === 'stock-out' ? (
          data.stockOutReport.length === 0 ? (
            <EmptyState title="Tidak ada data Stock Out" description="Belum ada transaksi barang keluar pada periode ini." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-sm">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                    <th className="px-4 py-3">Tanggal</th>
                    <th className="px-4 py-3">ID Transaksi</th>
                    <th className="px-4 py-3">Barang</th>
                    <th className="px-4 py-3 text-right">Jumlah</th>
                    <th className="px-4 py-3">Keperluan</th>
                    <th className="px-4 py-3">Dibuat Oleh</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.stockOutReport.map((tx) => (
                    <tr key={tx.id}>
                      <td className="px-4 py-3 whitespace-nowrap tabular-nums">{formatDateID(tx.transactionDate)}</td>
                      <td className="px-4 py-3 font-mono text-xs">{tx.transactionCode}</td>
                      <td className="px-4 py-3 font-medium text-slate-900">{tx.itemName}</td>
                      <td className="px-4 py-3 text-right font-mono font-semibold text-red-700 tabular-nums">
                        -{formatNumberID(tx.quantity)} {tx.itemUnit}
                      </td>
                      <td className="px-4 py-3 text-xs text-slate-600">{tx.description}</td>
                      <td className="px-4 py-3 text-xs text-slate-600">{tx.createdByName}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )
        ) : data.purchaseReport.length === 0 ? (
          <EmptyState title="Tidak ada data Belanja Bulanan" description="Belum ada transaksi belanja pada periode ini." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3">Nomor Belanja</th>
                  <th className="px-4 py-3">Tanggal</th>
                  <th className="px-4 py-3">Toko / Supplier</th>
                  <th className="px-4 py-3 text-right">Jumlah Item</th>
                  <th className="px-4 py-3 text-right">Total Belanja</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.purchaseReport.map((p) => (
                  <tr key={p.id}>
                    <td className="px-4 py-3 font-mono text-xs font-semibold">{p.purchaseNumber}</td>
                    <td className="px-4 py-3 whitespace-nowrap tabular-nums">{formatDateID(p.purchaseDate)}</td>
                    <td className="px-4 py-3 font-medium text-slate-900">{p.supplierName}</td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{formatNumberID(p.itemCount)}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                      {formatCurrencyIDR(p.totalAmount)}
                    </td>
                    <td className="px-4 py-3">
                      <PurchaseStatusTag status={p.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
