import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDownToLine, ArrowUpFromLine, FileSpreadsheet, Plus, Search } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import { exportTransactionsToExcel } from '../lib/exportUtils';
import { formatDateID, formatNumberID } from '../shared/inventoryRules';
import type { AuthUser, InventoryItem, PaginationMeta, StockTransaction } from '../shared/types';
import { EmptyState, Modal, Pagination, TableSkeleton } from '../components/ui/CommonUI';

interface StockTransactionsPageProps {
  type: 'IN' | 'OUT';
  user: AuthUser;
  onDataChanged: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function StockTransactionsPage({
  type,
  user,
  onDataChanged,
  onToast,
}: StockTransactionsPageProps) {
  const isAdmin = user.role === 'ADMIN';
  const isIn = type === 'IN';
  const endpoint = isIn ? '/api/stock-in' : '/api/stock-out';

  const [rows, setRows] = useState<StockTransaction[]>([]);
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 10,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [exportingExcel, setExportingExcel] = useState(false);

  const [search, setSearch] = useState('');
  const [sourceFilter, setSourceFilter] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [selectedItemId, setSelectedItemId] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [transactionDate, setTransactionDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [description, setDescription] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const loadTransactions = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ data: StockTransaction[]; pagination: PaginationMeta }>(endpoint, {
        query: {
          search,
          source: sourceFilter,
          startDate,
          endDate,
          page,
          pageSize: 10,
        },
      });
      setRows(res.data);
      setPagination(res.pagination);
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal memuat riwayat transaksi stok.');
    } finally {
      setLoading(false);
    }
  }, [endpoint, search, sourceFilter, startDate, endDate, page, onToast]);

  const handleExportExcel = async () => {
    setExportingExcel(true);
    try {
      const res = await apiRequest<{ data: StockTransaction[] }>(endpoint, {
        query: {
          search,
          source: sourceFilter,
          startDate,
          endDate,
          page: 1,
          pageSize: 100,
        },
      });
      exportTransactionsToExcel(type, res.data);
      onToast(
        'success',
        `Data ${isIn ? 'Stock In' : 'Stock Out'} berhasil diekspor ke file Excel (.xlsx).`
      );
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal mengekspor transaksi ke Excel.');
    } finally {
      setExportingExcel(false);
    }
  };

  const loadActiveItems = useCallback(async () => {
    try {
      const res = await apiRequest<{ data: InventoryItem[] }>('/api/items', {
        query: { pageSize: 100, includeArchived: false },
      });
      setItems(res.data);
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    setPage(1);
    setSourceFilter('');
  }, [type]);

  useEffect(() => {
    loadTransactions();
  }, [loadTransactions]);

  useEffect(() => {
    loadActiveItems();
  }, [loadActiveItems]);

  const selectedItem = useMemo(
    () => items.find((i) => String(i.id) === selectedItemId) || null,
    [items, selectedItemId]
  );

  const qtyNum = Number(quantity) || 0;
  const projectedStock = selectedItem
    ? isIn
      ? selectedItem.currentStock + qtyNum
      : selectedItem.currentStock - qtyNum
    : null;

  const openAddModal = () => {
    setFormError(null);
    setSelectedItemId(items[0] ? String(items[0].id) : '');
    setQuantity('1');
    setTransactionDate(new Date().toISOString().slice(0, 10));
    setDescription('');
    setModalOpen(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!selectedItemId) {
      setFormError('Pilih barang terlebih dahulu.');
      return;
    }
    const q = Number(quantity);
    if (!Number.isInteger(q) || q <= 0) {
      setFormError('Jumlah harus berupa bilangan bulat lebih dari 0.');
      return;
    }
    if (!isIn && selectedItem && q > selectedItem.currentStock) {
      setFormError(
        `Stok tidak mencukupi. Stok tersedia untuk ${selectedItem.name} adalah ${selectedItem.currentStock} ${selectedItem.unit}.`
      );
      return;
    }
    if (!isIn && description.trim().length < 2) {
      setFormError('Keperluan / keterangan Stock Out wajib diisi.');
      return;
    }

    setSaving(true);
    try {
      await apiRequest(endpoint, {
        method: 'POST',
        body: isIn
          ? {
              itemId: Number(selectedItemId),
              quantity: q,
              transactionDate,
              description: description.trim() || 'Penambahan stok manual',
            }
          : {
              itemId: Number(selectedItemId),
              quantity: q,
              transactionDate,
              purpose: description.trim(),
            },
      });
      onToast(
        'success',
        isIn
          ? `Stock In berhasil dicatat. Stok barang telah bertambah otomatis.`
          : `Stock Out berhasil dicatat. Stok barang telah berkurang otomatis.`
      );
      setModalOpen(false);
      loadTransactions();
      loadActiveItems();
      onDataChanged();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Gagal menyimpan transaksi stok.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3 shadow-xs">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari ID transaksi, barang, keterangan..."
              aria-label="Cari transaksi stok"
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          {isIn && (
            <select
              value={sourceFilter}
              onChange={(e) => {
                setSourceFilter(e.target.value);
                setPage(1);
              }}
              aria-label="Filter sumber Stock In"
              className="px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white text-slate-700"
            >
              <option value="">Semua Sumber</option>
              <option value="Manual">Manual</option>
              <option value="Belanja Bulanan">Belanja Bulanan</option>
            </select>
          )}

          <input
            type="date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
            aria-label="Tanggal mulai"
            className="px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white text-slate-700"
          />
          <input
            type="date"
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value);
              setPage(1);
            }}
            aria-label="Tanggal akhir"
            className="px-3 py-2 text-sm border border-slate-200 rounded-xl bg-white text-slate-700"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportExcel}
            disabled={exportingExcel}
            className="inline-flex items-center justify-center gap-2 px-3.5 py-2 text-sm font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <FileSpreadsheet className="w-4 h-4" />
            {exportingExcel ? 'Mengekspor...' : 'Ekspor Excel (.xlsx)'}
          </button>

          {isAdmin && (
            <button
              type="button"
              onClick={openAddModal}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0D59F2] hover:bg-blue-700 rounded-xl transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              <Plus className="w-4 h-4" />
              {isIn ? 'Tambah Stock In' : 'Tambah Stock Out'}
            </button>
          )}
        </div>
      </div>

      {/* Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <TableSkeleton rows={6} cols={8} />
        ) : rows.length === 0 ? (
          <EmptyState
            title={isIn ? 'Belum ada transaksi Stock In' : 'Belum ada transaksi Stock Out'}
            description="Transaksi yang dicatat akan tampil di sini beserta perubahan stok otomatis."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3 whitespace-nowrap">ID Transaksi</th>
                  <th className="px-4 py-3 whitespace-nowrap">Tanggal</th>
                  <th className="px-4 py-3 whitespace-nowrap">Kode Barang</th>
                  <th className="px-4 py-3 whitespace-nowrap">Nama Barang</th>
                  <th className="px-4 py-3 whitespace-nowrap text-right">Jumlah</th>
                  <th className="px-4 py-3 whitespace-nowrap text-right">Stok Akhir</th>
                  {isIn && <th className="px-4 py-3 whitespace-nowrap">Sumber</th>}
                  <th className="px-4 py-3 whitespace-nowrap">{isIn ? 'Keterangan' : 'Keperluan'}</th>
                  <th className="px-4 py-3 whitespace-nowrap">Dibuat Oleh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {rows.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs font-medium text-slate-700 whitespace-nowrap">
                      {tx.transactionCode}
                    </td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap tabular-nums">
                      {formatDateID(tx.transactionDate)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600 whitespace-nowrap">
                      {tx.itemCode}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">{tx.itemName}</td>
                    <td
                      className={`px-4 py-3 text-right font-mono font-semibold whitespace-nowrap tabular-nums ${
                        isIn ? 'text-emerald-700' : 'text-red-700'
                      }`}
                    >
                      {isIn ? '+' : '-'}
                      {formatNumberID(tx.quantity)} {tx.itemUnit}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-600 whitespace-nowrap tabular-nums">
                      {formatNumberID(tx.stockAfter)}
                    </td>
                    {isIn && (
                      <td className="px-4 py-3 whitespace-nowrap text-xs">
                        <span
                          className={`font-medium ${
                            tx.source === 'Belanja Bulanan' ? 'text-blue-700' : 'text-slate-600'
                          }`}
                        >
                          {tx.source}
                        </span>
                        {tx.purchaseNumber && (
                          <span className="block font-mono text-[11px] text-slate-400">
                            {tx.purchaseNumber}
                          </span>
                        )}
                      </td>
                    )}
                    <td className="px-4 py-3 text-xs text-slate-600 max-w-xs">{tx.description}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {tx.createdByName}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination meta={pagination} onPageChange={setPage} />
      </div>

      {/* Add Transaction Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={isIn ? 'Catat Transaksi Stock In' : 'Catat Transaksi Stock Out'}
        subtitle={
          isIn
            ? 'Stok barang akan bertambah secara otomatis setelah transaksi disimpan.'
            : 'Jumlah barang keluar tidak boleh melebihi stok yang tersedia.'
        }
      >
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="tx-item" className="block text-xs font-semibold text-slate-700 mb-1">
              Pilih Barang <span className="text-red-500">*</span>
            </label>
            <select
              id="tx-item"
              value={selectedItemId}
              onChange={(e) => setSelectedItemId(e.target.value)}
              required
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              <option value="">-- Pilih Barang --</option>
              {items.map((item) => (
                <option key={item.id} value={item.id}>
                  [{item.code}] {item.name} — Stok: {item.currentStock} {item.unit}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="tx-qty" className="block text-xs font-semibold text-slate-700 mb-1">
                Jumlah {isIn ? 'Masuk' : 'Keluar'} <span className="text-red-500">*</span>
              </label>
              <input
                id="tx-qty"
                type="number"
                min={1}
                step={1}
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="tx-date" className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal Transaksi <span className="text-red-500">*</span>
              </label>
              <input
                id="tx-date"
                type="date"
                value={transactionDate}
                onChange={(e) => setTransactionDate(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          {selectedItem && (
            <div className="p-3.5 rounded-lg border border-slate-200 bg-slate-50 flex items-center justify-between text-xs">
              <div className="flex items-center gap-2 text-slate-600">
                {isIn ? (
                  <ArrowDownToLine className="w-4 h-4 text-emerald-600" />
                ) : (
                  <ArrowUpFromLine className="w-4 h-4 text-red-600" />
                )}
                <span>
                  Stok Saat Ini:{' '}
                  <strong className="font-mono text-slate-900">
                    {formatNumberID(selectedItem.currentStock)} {selectedItem.unit}
                  </strong>
                </span>
              </div>
              <div className="tabular-nums">
                Estimasi Akhir:{' '}
                <strong
                  className={`font-mono ${
                    projectedStock !== null && projectedStock < 0
                      ? 'text-red-600'
                      : 'text-slate-900'
                  }`}
                >
                  {projectedStock !== null ? formatNumberID(projectedStock) : '-'} {selectedItem.unit}
                </strong>
              </div>
            </div>
          )}

          <div>
            <label htmlFor="tx-desc" className="block text-xs font-semibold text-slate-700 mb-1">
              {isIn ? 'Keterangan Transaksi' : 'Keperluan / Tujuan Penggunaan'}{' '}
              {!isIn && <span className="text-red-500">*</span>}
            </label>
            <textarea
              id="tx-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder={
                isIn
                  ? 'Contoh: Pengembalian stok dari cabang atau tambahan manual'
                  : 'Contoh: Pengambilan barang untuk divisi operasional'
              }
              required={!isIn}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          {formError && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {formError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setModalOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : isIn ? 'Simpan Stock In' : 'Simpan Stock Out'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
