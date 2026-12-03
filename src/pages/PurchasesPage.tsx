import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Paperclip,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
} from 'lucide-react';
import { apiRequest, ApiError, fetchReceiptBlob, uploadPurchaseReceipt } from '../lib/api';
import { exportPurchasesListToExcel } from '../lib/exportUtils';
import {
  calculatePurchaseItemSubtotal,
  formatCurrencyIDR,
  formatDateID,
  formatNumberID,
} from '../shared/inventoryRules';
import type { AuthUser, InventoryItem, PaginationMeta, Purchase } from '../shared/types';
import {
  ConfirmDialog,
  EmptyState,
  Modal,
  Pagination,
  PurchaseStatusTag,
  TableSkeleton,
} from '../components/ui/CommonUI';

interface PurchasesPageProps {
  user: AuthUser;
  onDataChanged: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

interface PurchaseLineDraft {
  itemId: string;
  quantity: string;
  unitPrice: string;
}

export function PurchasesPage({ user, onDataChanged, onToast }: PurchasesPageProps) {
  const isAdmin = user.role === 'ADMIN';
  const [purchases, setPurchases] = useState<Purchase[]>([]);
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
  const [month, setMonth] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [page, setPage] = useState(1);

  // Create / Edit Draft modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingPurchase, setEditingPurchase] = useState<Purchase | null>(null);
  const [purchaseDate, setPurchaseDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [supplierName, setSupplierName] = useState('');
  const [description, setDescription] = useState('');
  const [lines, setLines] = useState<PurchaseLineDraft[]>([]);
  const [pendingReceiptFile, setPendingReceiptFile] = useState<File | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Detail & Receipt Preview modal
  const [detailPurchase, setDetailPurchase] = useState<Purchase | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [receiptUrl, setReceiptUrl] = useState<string | null>(null);
  const [receiptMime, setReceiptMime] = useState<string | null>(null);
  const [receiptLoading, setReceiptLoading] = useState(false);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const receiptInputRef = useRef<HTMLInputElement>(null);

  // Confirm & Cancel/Reverse dialogs
  const [confirmTarget, setConfirmTarget] = useState<Purchase | null>(null);
  const [cancelTarget, setCancelTarget] = useState<Purchase | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [actionBusy, setActionBusy] = useState(false);

  const loadPurchases = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ data: Purchase[]; pagination: PaginationMeta }>('/api/purchases', {
        query: { search, month, status: statusFilter, page, pageSize: 10 },
      });
      setPurchases(res.data);
      setPagination(res.pagination);
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal memuat data belanja bulanan.');
    } finally {
      setLoading(false);
    }
  }, [search, month, statusFilter, page, onToast]);

  const handleExportExcel = async () => {
    setExportingExcel(true);
    try {
      const res = await apiRequest<{ data: Purchase[] }>('/api/purchases', {
        query: { search, month, status: statusFilter, page: 1, pageSize: 100 },
      });
      exportPurchasesListToExcel(res.data);
      onToast('success', 'Data Belanja Bulanan berhasil diekspor ke file Excel (.xlsx).');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal mengekspor belanja bulanan ke Excel.');
    } finally {
      setExportingExcel(false);
    }
  };

  useEffect(() => {
    loadPurchases();
  }, [loadPurchases]);

  useEffect(() => {
    apiRequest<{ data: InventoryItem[] }>('/api/items', { query: { pageSize: 100 } })
      .then((res) => setItems(res.data))
      .catch(() => {});
  }, []);

  // Revoke object URL when detail modal closes or changes
  useEffect(() => {
    return () => {
      if (receiptUrl) URL.revokeObjectURL(receiptUrl);
    };
  }, [receiptUrl]);

  const loadReceiptPreview = async (purchaseId: number) => {
    setReceiptLoading(true);
    if (receiptUrl) {
      URL.revokeObjectURL(receiptUrl);
      setReceiptUrl(null);
    }
    try {
      const { blob, mime } = await fetchReceiptBlob(purchaseId);
      const url = URL.createObjectURL(blob);
      setReceiptUrl(url);
      setReceiptMime(mime);
    } catch {
      setReceiptUrl(null);
      setReceiptMime(null);
    } finally {
      setReceiptLoading(false);
    }
  };

  const openDetailModal = async (purchaseId: number) => {
    setDetailLoading(true);
    if (receiptUrl) {
      URL.revokeObjectURL(receiptUrl);
      setReceiptUrl(null);
    }
    try {
      const res = await apiRequest<{ data: Purchase }>(`/api/purchases/${purchaseId}`);
      setDetailPurchase(res.data);
      if (res.data.receiptFilename) {
        loadReceiptPreview(res.data.id);
      }
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal memuat detail belanja.');
    } finally {
      setDetailLoading(false);
    }
  };

  const openCreateModal = () => {
    setEditingPurchase(null);
    setFormError(null);
    setPurchaseDate(new Date().toISOString().slice(0, 10));
    setSupplierName('');
    setDescription('');
    setPendingReceiptFile(null);
    setLines([
      {
        itemId: items[0] ? String(items[0].id) : '',
        quantity: '1',
        unitPrice: '0',
      },
    ]);
    setFormOpen(true);
  };

  const openEditModal = async (purchase: Purchase) => {
    try {
      const res = await apiRequest<{ data: Purchase }>(`/api/purchases/${purchase.id}`);
      const full = res.data;
      setEditingPurchase(full);
      setFormError(null);
      setPurchaseDate(full.purchaseDate);
      setSupplierName(full.supplierName);
      setDescription(full.description || '');
      setPendingReceiptFile(null);
      setLines(
        (full.items || []).map((l) => ({
          itemId: String(l.itemId),
          quantity: String(l.quantity),
          unitPrice: String(l.unitPrice),
        }))
      );
      setFormOpen(true);
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal membuka draf belanja.');
    }
  };

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      { itemId: items[0] ? String(items[0].id) : '', quantity: '1', unitPrice: '0' },
    ]);
  };

  const removeLine = (index: number) => {
    setLines((prev) => prev.filter((_, idx) => idx !== index));
  };

  const updateLine = (index: number, patch: Partial<PurchaseLineDraft>) => {
    setLines((prev) => prev.map((l, idx) => (idx === index ? { ...l, ...patch } : l)));
  };

  const draftTotal = lines.reduce((sum, line) => {
    const qty = Number(line.quantity);
    const price = Number(line.unitPrice);
    if (Number.isInteger(qty) && qty > 0 && Number.isFinite(price) && price >= 0) {
      return sum + calculatePurchaseItemSubtotal(qty, price);
    }
    return sum;
  }, 0);

  const handleSavePurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!supplierName.trim()) {
      setFormError('Nama toko atau supplier wajib diisi.');
      return;
    }
    if (lines.length === 0) {
      setFormError('Tambahkan minimal 1 barang dalam transaksi belanja.');
      return;
    }

    const parsedItems: Array<{ itemId: number; quantity: number; unitPrice: number }> = [];
    for (let i = 0; i < lines.length; i++) {
      const l = lines[i];
      const itemIdNum = Number(l.itemId);
      const qtyNum = Number(l.quantity);
      const priceNum = Number(l.unitPrice);
      if (!itemIdNum) {
        setFormError(`Baris ke-${i + 1}: pilih barang terlebih dahulu.`);
        return;
      }
      if (!Number.isInteger(qtyNum) || qtyNum <= 0) {
        setFormError(`Baris ke-${i + 1}: jumlah harus lebih dari 0.`);
        return;
      }
      if (!Number.isFinite(priceNum) || priceNum < 0) {
        setFormError(`Baris ke-${i + 1}: harga satuan tidak boleh negatif.`);
        return;
      }
      parsedItems.push({ itemId: itemIdNum, quantity: qtyNum, unitPrice: priceNum });
    }

    setSaving(true);
    try {
      let saved: Purchase;
      if (editingPurchase) {
        const res = await apiRequest<{ data: Purchase }>(`/api/purchases/${editingPurchase.id}`, {
          method: 'PUT',
          body: {
            purchaseDate,
            supplierName: supplierName.trim(),
            description: description.trim() || undefined,
            items: parsedItems,
          },
        });
        saved = res.data;
      } else {
        const res = await apiRequest<{ data: Purchase }>('/api/purchases', {
          method: 'POST',
          body: {
            purchaseDate,
            supplierName: supplierName.trim(),
            description: description.trim() || undefined,
            items: parsedItems,
          },
        });
        saved = res.data;
      }

      if (pendingReceiptFile) {
        await uploadPurchaseReceipt(saved.id, pendingReceiptFile);
      }

      onToast(
        'success',
        editingPurchase
          ? `Draf belanja ${saved.purchaseNumber} berhasil diperbarui.`
          : `Draf belanja ${saved.purchaseNumber} berhasil dibuat. Konfirmasi untuk memperbarui stok otomatis.`
      );
      setFormOpen(false);
      loadPurchases();
      onDataChanged();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Gagal menyimpan transaksi belanja.');
    } finally {
      setSaving(false);
    }
  };

  const handleUploadReceiptInDetail = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !detailPurchase) return;
    setUploadingReceipt(true);
    try {
      const res = await uploadPurchaseReceipt<{ data: Purchase }>(detailPurchase.id, file);
      setDetailPurchase(res.data);
      await loadReceiptPreview(res.data.id);
      loadPurchases();
      onToast('success', 'Bukti struk berhasil diunggah.');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal mengunggah bukti struk.');
    } finally {
      setUploadingReceipt(false);
      if (receiptInputRef.current) receiptInputRef.current.value = '';
    }
  };

  const handleConfirmPurchase = async () => {
    if (!confirmTarget) return;
    setActionBusy(true);
    try {
      const res = await apiRequest<{ data: Purchase }>(`/api/purchases/${confirmTarget.id}/confirm`, {
        method: 'POST',
      });
      onToast(
        'success',
        `Belanja ${res.data.purchaseNumber} dikonfirmasi. Transaksi Stock In & penambahan stok diproses otomatis.`
      );
      setConfirmTarget(null);
      if (detailPurchase && detailPurchase.id === res.data.id) {
        setDetailPurchase(res.data);
      }
      loadPurchases();
      onDataChanged();
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal mengonfirmasi belanja.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleCancelOrReverse = async () => {
    if (!cancelTarget) return;
    if (cancelReason.trim().length < 3) {
      onToast('error', 'Alasan pembatalan/koreksi minimal 3 karakter.');
      return;
    }
    setActionBusy(true);
    try {
      const res = await apiRequest<{ data: Purchase }>(`/api/purchases/${cancelTarget.id}/cancel`, {
        method: 'POST',
        body: { reason: cancelReason.trim() },
      });
      onToast(
        'success',
        cancelTarget.status === 'Confirmed'
          ? `Koreksi terkontrol pada ${res.data.purchaseNumber} selesai. Stok dikembalikan dengan riwayat penyesuaian.`
          : `Draf belanja ${res.data.purchaseNumber} dibatalkan.`
      );
      setCancelTarget(null);
      setCancelReason('');
      if (detailPurchase && detailPurchase.id === res.data.id) {
        setDetailPurchase(res.data);
      }
      loadPurchases();
      onDataChanged();
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal membatalkan belanja.');
    } finally {
      setActionBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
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
              placeholder="Cari no. belanja atau supplier..."
              aria-label="Cari belanja bulanan"
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <input
            type="month"
            value={month}
            onChange={(e) => {
              setMonth(e.target.value);
              setPage(1);
            }}
            aria-label="Filter bulan belanja"
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700"
          />

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter status belanja"
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="">Semua Status</option>
            <option value="Draft">Draf</option>
            <option value="Confirmed">Terkonfirmasi</option>
            <option value="Cancelled">Dibatalkan</option>
          </select>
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
              onClick={openCreateModal}
              className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0D59F2] hover:bg-blue-700 rounded-xl transition-colors whitespace-nowrap shrink-0 shadow-xs"
            >
              <Plus className="w-4 h-4" />
              Buat Belanja Bulanan
            </button>
          )}
        </div>
      </div>

      {/* Purchase Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <TableSkeleton rows={5} cols={8} />
        ) : purchases.length === 0 ? (
          <EmptyState
            title="Belum ada transaksi belanja bulanan"
            description="Catat belanja bulanan beserta bukti struk untuk mengintegrasikan penambahan stok secara otomatis."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3 whitespace-nowrap">Nomor Belanja</th>
                  <th className="px-4 py-3 whitespace-nowrap">Tanggal</th>
                  <th className="px-4 py-3 whitespace-nowrap">Toko / Supplier</th>
                  <th className="px-4 py-3 whitespace-nowrap text-right">Item</th>
                  <th className="px-4 py-3 whitespace-nowrap text-right">Total Belanja</th>
                  <th className="px-4 py-3 whitespace-nowrap">Struk</th>
                  <th className="px-4 py-3 whitespace-nowrap">Status</th>
                  <th className="px-4 py-3 whitespace-nowrap">Dibuat Oleh</th>
                  <th className="px-4 py-3 whitespace-nowrap text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {purchases.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-800 whitespace-nowrap">
                      {p.purchaseNumber}
                    </td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap tabular-nums">
                      {formatDateID(p.purchaseDate)}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">{p.supplierName}</td>
                    <td className="px-4 py-3 text-right font-mono text-slate-700 tabular-nums whitespace-nowrap">
                      {formatNumberID(p.itemCount)} jenis
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatCurrencyIDR(p.totalAmount)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      {p.receiptFilename ? (
                        <button
                          type="button"
                          onClick={() => openDetailModal(p.id)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-blue-700 hover:underline"
                        >
                          <Paperclip className="w-3.5 h-3.5" />
                          Lihat Struk
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">Belum ada</span>
                      )}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <PurchaseStatusTag status={p.status} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                      {p.createdByName}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openDetailModal(p.id)}
                          aria-label={`Lihat detail ${p.purchaseNumber}`}
                          className="p-1.5 rounded-md text-slate-500 hover:text-blue-700 hover:bg-blue-50"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {isAdmin && p.status === 'Draft' && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(p)}
                              aria-label={`Ubah draf ${p.purchaseNumber}`}
                              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmTarget(p)}
                              aria-label={`Konfirmasi ${p.purchaseNumber}`}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-md ml-1"
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Konfirmasi
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination meta={pagination} onPageChange={setPage} />
      </div>

      {/* Create / Edit Draft Purchase Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingPurchase ? `Ubah Draf ${editingPurchase.purchaseNumber}` : 'Buat Belanja Bulanan Baru'}
        subtitle="Nomor belanja dibuat otomatis. Stok belum bertambah sampai belanja dikonfirmasi."
        size="xl"
      >
        <form onSubmit={handleSavePurchase} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="pur-date" className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal Belanja <span className="text-red-500">*</span>
              </label>
              <input
                id="pur-date"
                type="date"
                value={purchaseDate}
                onChange={(e) => setPurchaseDate(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="pur-supplier" className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Toko / Supplier <span className="text-red-500">*</span>
              </label>
              <input
                id="pur-supplier"
                type="text"
                value={supplierName}
                onChange={(e) => setSupplierName(e.target.value)}
                placeholder="Contoh: CV Sinar Makmur ATK"
                required
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="pur-desc" className="block text-xs font-semibold text-slate-700 mb-1">
                Keterangan Belanja
              </label>
              <input
                id="pur-desc"
                type="text"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Catatan pembelian rutin bulanan"
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="pur-receipt" className="block text-xs font-semibold text-slate-700 mb-1">
                Unggah Bukti Struk (JPG, PNG, PDF — Opsional)
              </label>
              <input
                id="pur-receipt"
                type="file"
                accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                onChange={(e) => setPendingReceiptFile(e.target.files?.[0] || null)}
                className="w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-slate-200 file:text-xs file:font-medium file:bg-slate-50 file:text-slate-700 hover:file:bg-slate-100"
              />
            </div>
          </div>

          {/* Dynamic Multi-Item Rows */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-slate-800">Daftar Barang Dibeli</h3>
              <button
                type="button"
                onClick={addLine}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Baris Barang
              </button>
            </div>

            <div className="border border-slate-200 rounded-lg overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <tr>
                    <th className="px-3 py-2.5">Barang</th>
                    <th className="px-3 py-2.5 w-24">Jumlah</th>
                    <th className="px-3 py-2.5 w-24">Satuan</th>
                    <th className="px-3 py-2.5 w-40">Harga Satuan (Rp)</th>
                    <th className="px-3 py-2.5 w-36 text-right">Subtotal</th>
                    <th className="px-3 py-2.5 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.map((line, idx) => {
                    const matched = items.find((it) => String(it.id) === line.itemId);
                    const sub =
                      Number(line.quantity) > 0 && Number(line.unitPrice) >= 0
                        ? Number(line.quantity) * Number(line.unitPrice)
                        : 0;
                    return (
                      <tr key={idx}>
                        <td className="px-3 py-2">
                          <select
                            value={line.itemId}
                            onChange={(e) => updateLine(idx, { itemId: e.target.value })}
                            aria-label={`Barang baris ${idx + 1}`}
                            required
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                          >
                            <option value="">-- Pilih Barang --</option>
                            {items.map((it) => (
                              <option key={it.id} value={it.id}>
                                [{it.code}] {it.name}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min={1}
                            step={1}
                            value={line.quantity}
                            onChange={(e) => updateLine(idx, { quantity: e.target.value })}
                            aria-label={`Jumlah baris ${idx + 1}`}
                            required
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
                          />
                        </td>
                        <td className="px-3 py-2 text-slate-500">{matched?.unit || '-'}</td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min={0}
                            step={100}
                            value={line.unitPrice}
                            onChange={(e) => updateLine(idx, { unitPrice: e.target.value })}
                            aria-label={`Harga satuan baris ${idx + 1}`}
                            required
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
                          />
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatCurrencyIDR(sub)}
                        </td>
                        <td className="px-2 py-2 text-right">
                          {lines.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeLine(idx)}
                              aria-label={`Hapus baris ${idx + 1}`}
                              className="p-1 text-slate-400 hover:text-red-600"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">Total Belanja</span>
                <span className="text-base font-bold font-mono text-slate-900 tabular-nums">
                  {formatCurrencyIDR(draftTotal)}
                </span>
              </div>
            </div>
          </div>

          {formError && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {formError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : editingPurchase ? 'Simpan Draf' : 'Simpan sebagai Draf'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Purchase Detail & Receipt Preview Modal */}
      <Modal
        open={detailLoading || detailPurchase !== null}
        onClose={() => setDetailPurchase(null)}
        title={detailPurchase ? `Detail Belanja ${detailPurchase.purchaseNumber}` : 'Memuat...'}
        subtitle={
          detailPurchase
            ? `${detailPurchase.supplierName} · ${formatDateID(detailPurchase.purchaseDate)}`
            : undefined
        }
        size="xl"
      >
        {detailLoading || !detailPurchase ? (
          <TableSkeleton rows={4} cols={4} />
        ) : (
          <div className="space-y-6">
            {/* Header Summary */}
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-slate-200">
              <div className="flex flex-wrap items-center gap-6 text-xs">
                <div>
                  <span className="text-slate-500 block">Status</span>
                  <div className="mt-1">
                    <PurchaseStatusTag status={detailPurchase.status} />
                  </div>
                </div>
                <div>
                  <span className="text-slate-500 block">Total Pembelian</span>
                  <span className="mt-1 block text-base font-bold font-mono text-slate-900 tabular-nums">
                    {formatCurrencyIDR(detailPurchase.totalAmount)}
                  </span>
                </div>
                <div>
                  <span className="text-slate-500 block">Dibuat Oleh</span>
                  <span className="mt-1 block font-medium text-slate-800">
                    {detailPurchase.createdByName}
                  </span>
                </div>
                {detailPurchase.confirmedByName && (
                  <div>
                    <span className="text-slate-500 block">Dikonfirmasi Oleh</span>
                    <span className="mt-1 block font-medium text-slate-800">
                      {detailPurchase.confirmedByName}
                    </span>
                  </div>
                )}
              </div>

              {isAdmin && (
                <div className="flex flex-wrap items-center gap-2">
                  {detailPurchase.status === 'Draft' && (
                    <button
                      type="button"
                      onClick={() => setConfirmTarget(detailPurchase)}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg"
                    >
                      <CheckCircle2 className="w-4 h-4" />
                      Konfirmasi & Generate Stock In
                    </button>
                  )}
                  {detailPurchase.status !== 'Cancelled' && (
                    <button
                      type="button"
                      onClick={() => {
                        setCancelReason('');
                        setCancelTarget(detailPurchase);
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-red-700 bg-red-50 hover:bg-red-100 border border-red-200 rounded-lg"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      {detailPurchase.status === 'Confirmed' ? 'Koreksi / Reversal' : 'Batalkan Draf'}
                    </button>
                  )}
                </div>
              )}
            </div>

            {detailPurchase.reversalReason && (
              <div className="p-3.5 text-xs bg-red-50 border border-red-200 rounded-lg text-red-800">
                <strong>Catatan Pembatalan / Koreksi:</strong> {detailPurchase.reversalReason}
              </div>
            )}

            {/* Purchased Items Table */}
            <div>
              <h3 className="text-sm font-semibold text-slate-900 mb-2">Rincian Barang</h3>
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <tr>
                      <th className="px-3 py-2.5">Kode</th>
                      <th className="px-3 py-2.5">Nama Barang</th>
                      <th className="px-3 py-2.5 text-right">Jumlah</th>
                      <th className="px-3 py-2.5 text-right">Harga Satuan</th>
                      <th className="px-3 py-2.5 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(detailPurchase.items || []).map((line) => (
                      <tr key={line.id}>
                        <td className="px-3 py-2 font-mono text-slate-600">{line.itemCode}</td>
                        <td className="px-3 py-2 font-medium text-slate-900">{line.itemName}</td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatNumberID(line.quantity)} {line.unit}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {formatCurrencyIDR(line.unitPrice)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900 tabular-nums">
                          {formatCurrencyIDR(line.subtotal)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Receipt Upload & Preview */}
            <div className="border border-slate-200 rounded-xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-slate-500" />
                  <h3 className="text-sm font-semibold text-slate-900">Bukti Struk Pembelian</h3>
                  {detailPurchase.receiptOriginalName && (
                    <span className="text-xs text-slate-500">· {detailPurchase.receiptOriginalName}</span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  {receiptUrl && (
                    <a
                      href={receiptUrl}
                      download={detailPurchase.receiptOriginalName || 'struk-belanja'}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Unduh Struk
                    </a>
                  )}
                  {isAdmin && detailPurchase.status !== 'Cancelled' && (
                    <>
                      <input
                        ref={receiptInputRef}
                        type="file"
                        accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                        onChange={handleUploadReceiptInDetail}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uploadingReceipt}
                        onClick={() => receiptInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg disabled:opacity-50"
                      >
                        <Upload className="w-3.5 h-3.5" />
                        {uploadingReceipt
                          ? 'Mengunggah...'
                          : detailPurchase.receiptFilename
                          ? 'Ganti Struk'
                          : 'Unggah Struk'}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {receiptLoading ? (
                <div className="h-44 bg-slate-50 rounded-lg animate-pulse" />
              ) : receiptUrl && receiptMime ? (
                receiptMime === 'application/pdf' ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="flex items-start gap-3.5">
                      <div className="w-11 h-11 rounded-lg bg-red-50 border border-red-200 text-red-700 flex items-center justify-center shrink-0">
                        <FileText className="w-5 h-5" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {detailPurchase.receiptOriginalName || 'Dokumen Struk PDF'}
                        </p>
                        <p className="text-xs text-slate-500 mt-0.5">
                          Dokumen PDF tersimpan aman · {detailPurchase.supplierName} ·{' '}
                          <span className="font-mono font-medium text-slate-700">
                            {formatCurrencyIDR(detailPurchase.totalAmount)}
                          </span>
                        </p>
                        <p className="text-[11px] text-slate-400 mt-1">
                          Klik Unduh Struk untuk menyimpan atau membuka dokumen PDF lengkap.
                        </p>
                      </div>
                    </div>
                    <a
                      href={receiptUrl}
                      download={detailPurchase.receiptOriginalName || 'struk-belanja.pdf'}
                      className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Unduh PDF
                    </a>
                  </div>
                ) : (
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex justify-center">
                    <img
                      src={receiptUrl}
                      alt={`Struk ${detailPurchase.purchaseNumber}`}
                      referrerPolicy="no-referrer"
                      className="max-h-72 object-contain rounded"
                    />
                  </div>
                )
              ) : (
                <p className="text-xs text-slate-500 py-6 text-center bg-slate-50 rounded-lg border border-dashed border-slate-200">
                  Belum ada bukti struk (JPG, PNG, atau PDF) yang diunggah untuk transaksi ini.
                </p>
              )}
            </div>

            {/* Linked Stock Transactions */}
            {detailPurchase.linkedTransactions && detailPurchase.linkedTransactions.length > 0 && (
              <div>
                <h3 className="text-sm font-semibold text-slate-900 mb-2">
                  Transaksi Stok Terhubung
                </h3>
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <tr>
                        <th className="px-3 py-2">ID Transaksi</th>
                        <th className="px-3 py-2">Jenis</th>
                        <th className="px-3 py-2">Barang</th>
                        <th className="px-3 py-2 text-right">Jumlah</th>
                        <th className="px-3 py-2">Keterangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {detailPurchase.linkedTransactions.map((tx) => (
                        <tr key={tx.id}>
                          <td className="px-3 py-2 font-mono">{tx.transactionCode}</td>
                          <td className="px-3 py-2 font-semibold">
                            <span className={tx.type === 'IN' ? 'text-emerald-700' : 'text-red-700'}>
                              {tx.type === 'IN' ? 'Stock In' : 'Reversal Out'}
                            </span>
                          </td>
                          <td className="px-3 py-2">{tx.itemName}</td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                            {tx.type === 'IN' ? '+' : '-'}
                            {formatNumberID(tx.quantity)} {tx.itemUnit}
                          </td>
                          <td className="px-3 py-2 text-slate-600">{tx.description}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Confirm Purchase Dialog */}
      <ConfirmDialog
        open={confirmTarget !== null}
        title="Konfirmasi Belanja Bulanan?"
        message={
          confirmTarget
            ? `Konfirmasi belanja ${confirmTarget.purchaseNumber} (${confirmTarget.supplierName}) akan secara otomatis membuat transaksi Stock In untuk seluruh barang, menambah stok gudang secara atomik, dan mengunci perubahan langsung. Lanjutkan?`
            : ''
        }
        confirmLabel="Ya, Konfirmasi & Tambah Stok"
        variant="primary"
        loading={actionBusy}
        onConfirm={handleConfirmPurchase}
        onCancel={() => setConfirmTarget(null)}
      />

      {/* Cancel / Controlled Reversal Dialog */}
      <ConfirmDialog
        open={cancelTarget !== null}
        title={
          cancelTarget?.status === 'Confirmed'
            ? 'Koreksi / Reversal Belanja Terkonfirmasi'
            : 'Batalkan Draf Belanja?'
        }
        message={
          cancelTarget?.status === 'Confirmed'
            ? `Proses ini akan membuat transaksi penyesuaian (Reversal Out) untuk mengembalikan stok dari ${cancelTarget.purchaseNumber} sambil tetap menjaga seluruh riwayat audit.`
            : `Draf belanja ${cancelTarget?.purchaseNumber || ''} akan ditandai sebagai Dibatalkan.`
        }
        confirmLabel={cancelTarget?.status === 'Confirmed' ? 'Proses Reversal' : 'Batalkan Draf'}
        variant="danger"
        loading={actionBusy}
        onConfirm={handleCancelOrReverse}
        onCancel={() => setCancelTarget(null)}
        extraContent={
          <div>
            <label htmlFor="cancel-reason" className="block text-xs font-semibold text-slate-700 mb-1">
              Alasan Pembatalan / Koreksi <span className="text-red-500">*</span>
            </label>
            <textarea
              id="cancel-reason"
              rows={2}
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Tuliskan alasan koreksi atau pembatalan..."
              className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>
        }
      />
    </div>
  );
}
