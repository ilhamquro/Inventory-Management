import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ExternalLink,
  Eye,
  FileSpreadsheet,
  FileText,
  Image as ImageIcon,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  ZoomIn,
} from 'lucide-react';
import {
  apiRequest,
  ApiError,
  CLOUDINARY_CLOUD_NAME,
  CLOUDINARY_UPLOAD_PRESET,
  uploadPurchaseReceipt,
  uploadReceiptToCloudinary,
} from '../lib/api';
import { exportPurchasesListToExcel } from '../lib/exportUtils';
import {
  calculatePurchaseItemSubtotal,
  calculateRestockNeeded,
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
  initialPrefillItems?: Array<{ itemId: number; quantity: number }> | null;
  onClearPrefillItems?: () => void;
  onDataChanged: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

interface PurchaseLineDraft {
  itemId: string;
  quantity: string;
  unitPrice: string;
}

function buildLowStockLines(itemsList: InventoryItem[]): PurchaseLineDraft[] {
  return itemsList
    .filter((it) => !it.isArchived)
    .map((it) => ({
      itemId: String(it.id),
      needed: calculateRestockNeeded(it.currentStock, it.minimumStock),
    }))
    .filter((entry) => entry.needed > 0)
    .map((entry) => ({
      itemId: entry.itemId,
      quantity: String(entry.needed),
      unitPrice: '0',
    }));
}

function getPurchaseStrukUrl(purchase: Purchase | null | undefined): string | null {
  if (!purchase) return null;
  const url = (purchase.strukUrl || purchase.receiptUrl || '').trim();
  return url || null;
}

export function PurchasesPage({
  user,
  initialPrefillItems,
  onClearPrefillItems,
  onDataChanged,
  onToast,
}: PurchasesPageProps) {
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
  const [pendingPreviewUrl, setPendingPreviewUrl] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [uploadingToCloudinary, setUploadingToCloudinary] = useState(false);
  const [saving, setSaving] = useState(false);

  // Detail & Receipt Preview modal
  const [detailPurchase, setDetailPurchase] = useState<Purchase | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [uploadingReceipt, setUploadingReceipt] = useState(false);
  const [detailReceiptError, setDetailReceiptError] = useState<string | null>(null);
  const receiptInputRef = useRef<HTMLInputElement>(null);

  // Full-size Receipt Lightbox modal
  const [fullImagePreview, setFullImagePreview] = useState<{
    url: string;
    title: string;
    subtitle?: string;
  } | null>(null);

  // Confirm & Cancel/Reverse dialogs
  const [confirmTarget, setConfirmTarget] = useState<Purchase | null>(null);
  const [confirmLoadingDetail, setConfirmLoadingDetail] = useState(false);
  const [confirmDate, setConfirmDate] = useState('');
  const [confirmSupplier, setConfirmSupplier] = useState('');
  const [confirmDescription, setConfirmDescription] = useState('');
  const [confirmLines, setConfirmLines] = useState<
    Array<{
      itemId: number;
      itemCode: string;
      itemName: string;
      unit: string;
      quantity: string;
      unitPrice: string;
    }>
  >([]);
  const [confirmDiscount, setConfirmDiscount] = useState('0');
  const [confirmTax, setConfirmTax] = useState('0');
  const [confirmReceiptFile, setConfirmReceiptFile] = useState<File | null>(null);
  const [confirmError, setConfirmError] = useState<string | null>(null);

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

  useEffect(() => {
    if (initialPrefillItems && initialPrefillItems.length > 0) {
      setEditingPurchase(null);
      setFormError(null);
      setPurchaseDate(new Date().toISOString().slice(0, 10));
      setSupplierName('');
      setDescription('Restock barang di bawah batas stok minimal');
      setPendingReceiptFile(null);
      setLines(
        initialPrefillItems.map((entry) => ({
          itemId: String(entry.itemId),
          quantity: String(entry.quantity),
          unitPrice: '0',
        }))
      );
      setFormOpen(true);
      onClearPrefillItems?.();
    }
  }, [initialPrefillItems, onClearPrefillItems]);

  // Generate local object URL preview when user selects a receipt file in the form
  useEffect(() => {
    if (!pendingReceiptFile) {
      setPendingPreviewUrl(null);
      return;
    }
    const objUrl = URL.createObjectURL(pendingReceiptFile);
    setPendingPreviewUrl(objUrl);
    return () => {
      URL.revokeObjectURL(objUrl);
    };
  }, [pendingReceiptFile]);

  const openDetailModal = async (purchaseId: number) => {
    setDetailLoading(true);
    setDetailReceiptError(null);
    try {
      const res = await apiRequest<{ data: Purchase }>(`/api/purchases/${purchaseId}`);
      setDetailPurchase(res.data);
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
    setPendingReceiptFile(null);
    const lowStockLines = buildLowStockLines(items);
    if (lowStockLines.length > 0) {
      setDescription('Restock barang di bawah batas stok minimal');
      setLines(lowStockLines);
    } else {
      setDescription('');
      setLines([
        {
          itemId: items[0] ? String(items[0].id) : '',
          quantity: '1',
          unitPrice: '0',
        },
      ]);
    }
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
      let strukUrlToSave: string | undefined = editingPurchase
        ? getPurchaseStrukUrl(editingPurchase) || undefined
        : undefined;
      let receiptOriginalNameToSave: string | undefined = editingPurchase?.receiptOriginalName || undefined;
      let receiptMimeToSave: string | undefined = editingPurchase?.receiptMime || undefined;

      // 1. Jika pengguna memilih file foto struk, unggah ke Cloudinary (Unsigned Upload) terlebih dahulu
      if (pendingReceiptFile) {
        setUploadingToCloudinary(true);
        try {
          const uploaded = await uploadReceiptToCloudinary(pendingReceiptFile);
          strukUrlToSave = uploaded.secureUrl;
          receiptOriginalNameToSave = uploaded.originalName;
          receiptMimeToSave = uploaded.mimeType;
        } catch (uploadErr) {
          const msg =
            uploadErr instanceof ApiError
              ? uploadErr.message
              : uploadErr instanceof Error
              ? uploadErr.message
              : 'Gagal mengunggah foto struk ke Cloudinary.';
          setFormError(msg);
          onToast('error', msg);
          return;
        } finally {
          setUploadingToCloudinary(false);
        }
      }

      // 2. Simpan secure_url (pada field strukUrl) bersama data transaksi belanja ke Cloud Firestore
      let saved: Purchase;
      if (editingPurchase) {
        const res = await apiRequest<{ data: Purchase }>(`/api/purchases/${editingPurchase.id}`, {
          method: 'PUT',
          body: {
            purchaseDate,
            supplierName: supplierName.trim(),
            description: description.trim() || undefined,
            items: parsedItems,
            strukUrl: strukUrlToSave,
            receiptUrl: strukUrlToSave,
            receiptOriginalName: receiptOriginalNameToSave,
            receiptMime: receiptMimeToSave,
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
            strukUrl: strukUrlToSave,
            receiptUrl: strukUrlToSave,
            receiptOriginalName: receiptOriginalNameToSave,
            receiptMime: receiptMimeToSave,
          },
        });
        saved = res.data;
      }

      onToast(
        'success',
        editingPurchase
          ? `Draf belanja ${saved.purchaseNumber} berhasil diperbarui${pendingReceiptFile ? ' beserta foto struk Cloudinary' : ''}.`
          : `Draf belanja ${saved.purchaseNumber} berhasil disimpan ke Firestore${pendingReceiptFile ? ' beserta URL struk Cloudinary' : ''}.`
      );
      setFormOpen(false);
      loadPurchases();
      onDataChanged();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal menyimpan transaksi belanja.';
      setFormError(msg);
      onToast('error', msg);
    } finally {
      setUploadingToCloudinary(false);
      setSaving(false);
    }
  };

  const handleUploadReceiptInDetail = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !detailPurchase) return;
    setUploadingReceipt(true);
    setDetailReceiptError(null);
    try {
      const res = await uploadPurchaseReceipt<{ data: Purchase }>(detailPurchase.id, file);
      setDetailPurchase(res.data);
      loadPurchases();
      onToast('success', 'Foto struk berhasil diunggah ke Cloudinary dan disimpan ke Firestore.');
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal mengunggah bukti struk ke Cloudinary.';
      setDetailReceiptError(msg);
      onToast('error', msg);
    } finally {
      setUploadingReceipt(false);
      if (receiptInputRef.current) receiptInputRef.current.value = '';
    }
  };

  const openConfirmModal = async (purchase: Purchase) => {
    setConfirmError(null);
    setConfirmReceiptFile(null);
    setConfirmDiscount('0');
    setConfirmTax('0');
    setConfirmTarget(purchase);
    setConfirmDate(purchase.purchaseDate);
    setConfirmSupplier(purchase.supplierName);
    setConfirmDescription(purchase.description || '');

    if (purchase.items && purchase.items.length > 0) {
      setConfirmLines(
        purchase.items.map((l) => ({
          itemId: l.itemId,
          itemCode: l.itemCode,
          itemName: l.itemName,
          unit: l.unit,
          quantity: String(l.quantity),
          unitPrice: String(l.unitPrice || 0),
        }))
      );
      return;
    }

    setConfirmLoadingDetail(true);
    try {
      const res = await apiRequest<{ data: Purchase }>(`/api/purchases/${purchase.id}`);
      const full = res.data;
      setConfirmTarget(full);
      setConfirmDate(full.purchaseDate);
      setConfirmSupplier(full.supplierName);
      setConfirmDescription(full.description || '');
      setConfirmLines(
        (full.items || []).map((l) => ({
          itemId: l.itemId,
          itemCode: l.itemCode,
          itemName: l.itemName,
          unit: l.unit,
          quantity: String(l.quantity),
          unitPrice: String(l.unitPrice || 0),
        }))
      );
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal memuat rincian draf belanja.');
      setConfirmTarget(null);
    } finally {
      setConfirmLoadingDetail(false);
    }
  };

  const confirmSubtotal = confirmLines.reduce((sum, l) => {
    const qty = Number(l.quantity);
    const price = Number(l.unitPrice);
    if (Number.isInteger(qty) && qty > 0 && Number.isFinite(price) && price >= 0) {
      return sum + calculatePurchaseItemSubtotal(qty, price);
    }
    return sum;
  }, 0);

  const confirmDiscountNum = Math.max(0, Number(confirmDiscount) || 0);
  const confirmTaxNum = Math.max(0, Number(confirmTax) || 0);
  const confirmGrandTotal = Math.max(0, Math.round(confirmSubtotal - confirmDiscountNum + confirmTaxNum));

  const handleConfirmPurchase = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!confirmTarget) return;
    setConfirmError(null);

    if (!confirmSupplier.trim()) {
      setConfirmError('Nama toko atau supplier wajib diisi.');
      return;
    }
    if (confirmLines.length === 0) {
      setConfirmError('Daftar barang tidak boleh kosong.');
      return;
    }

    const parsedItems: Array<{ itemId: number; quantity: number; unitPrice: number }> = [];
    for (let i = 0; i < confirmLines.length; i++) {
      const l = confirmLines[i];
      const qtyNum = Number(l.quantity);
      const priceNum = Number(l.unitPrice);
      if (!Number.isInteger(qtyNum) || qtyNum <= 0) {
        setConfirmError(`Baris ${l.itemName}: jumlah harus lebih dari 0.`);
        return;
      }
      if (!Number.isFinite(priceNum) || priceNum < 0) {
        setConfirmError(`Baris ${l.itemName}: harga tiap pcs tidak boleh negatif.`);
        return;
      }
      parsedItems.push({
        itemId: l.itemId,
        quantity: qtyNum,
        unitPrice: priceNum,
      });
    }

    setActionBusy(true);
    try {
      let strukUrlToSave: string | undefined = getPurchaseStrukUrl(confirmTarget) || undefined;
      let receiptOriginalNameToSave: string | undefined = confirmTarget.receiptOriginalName || undefined;
      let receiptMimeToSave: string | undefined = confirmTarget.receiptMime || undefined;

      if (confirmReceiptFile) {
        const uploaded = await uploadReceiptToCloudinary(confirmReceiptFile);
        strukUrlToSave = uploaded.secureUrl;
        receiptOriginalNameToSave = uploaded.originalName;
        receiptMimeToSave = uploaded.mimeType;
      }

      const res = await apiRequest<{ data: Purchase }>(`/api/purchases/${confirmTarget.id}/confirm`, {
        method: 'POST',
        body: {
          purchaseDate: confirmDate,
          supplierName: confirmSupplier.trim(),
          description: confirmDescription.trim() || undefined,
          items: parsedItems,
          discountAmount: confirmDiscountNum,
          taxAmount: confirmTaxNum,
          strukUrl: strukUrlToSave,
          receiptUrl: strukUrlToSave,
          receiptOriginalName: receiptOriginalNameToSave,
          receiptMime: receiptMimeToSave,
        },
      });
      onToast(
        'success',
        `Belanja ${res.data.purchaseNumber} dikonfirmasi (${formatCurrencyIDR(res.data.totalAmount)}). Transaksi Stock In & penambahan stok diproses otomatis.`
      );
      setConfirmTarget(null);
      if (detailPurchase && detailPurchase.id === res.data.id) {
        setDetailPurchase(res.data);
      }
      loadPurchases();
      onDataChanged();
    } catch (err) {
      const msg = err instanceof ApiError ? err.message : 'Gagal mengonfirmasi belanja.';
      setConfirmError(msg);
      onToast('error', msg);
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

  const detailStrukUrl = getPurchaseStrukUrl(detailPurchase);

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
            description="Catat belanja bulanan beserta foto struk (diunggah otomatis ke Cloudinary) untuk mengintegrasikan penambahan stok secara otomatis."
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
                {purchases.map((p) => {
                  const rowStrukUrl = getPurchaseStrukUrl(p);
                  return (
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
                        {rowStrukUrl ? (
                          <button
                            type="button"
                            onClick={() =>
                              setFullImagePreview({
                                url: rowStrukUrl,
                                title: `Bukti Struk ${p.purchaseNumber}`,
                                subtitle: `${p.supplierName} · ${formatDateID(p.purchaseDate)} · ${formatCurrencyIDR(p.totalAmount)}`,
                              })
                            }
                            title="Klik untuk melihat foto struk ukuran penuh"
                            className="group inline-flex items-center gap-2 px-2 py-1 rounded-lg border border-slate-200 bg-slate-50 hover:bg-blue-50 hover:border-blue-200 transition-colors"
                          >
                            <img
                              src={rowStrukUrl}
                              alt={`Struk ${p.purchaseNumber}`}
                              referrerPolicy="no-referrer"
                              className="w-8 h-8 rounded object-cover border border-slate-200 bg-white shrink-0"
                            />
                            <span className="text-xs font-medium text-blue-700 group-hover:underline inline-flex items-center gap-1">
                              <ZoomIn className="w-3.5 h-3.5" />
                              Lihat Struk
                            </span>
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
                                onClick={() => openConfirmModal(p)}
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
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination meta={pagination} onPageChange={setPage} />
      </div>

      {/* Create / Edit Draft Purchase Modal (tanpa foto struk & tanpa harga satuan) */}
      <Modal
        open={formOpen}
        onClose={() => {
          if (!saving && !uploadingToCloudinary) setFormOpen(false);
        }}
        title={editingPurchase ? `Ubah Draf ${editingPurchase.purchaseNumber}` : 'Buat Draft Belanja Bulanan'}
        subtitle="Nomor belanja dibuat otomatis. Harga satuan tiap pcs, diskon, pajak, dan foto struk ditentukan saat klik Konfirmasi."
        size="lg"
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
                disabled={saving}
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
                disabled={saving}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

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
              disabled={saving}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          {/* Dynamic Multi-Item Rows (Draft: Barang, Jumlah, Satuan) */}
          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-slate-800">Daftar Barang Dibeli</h3>
              <button
                type="button"
                onClick={addLine}
                disabled={saving}
                className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700 hover:underline disabled:opacity-50"
              >
                <Plus className="w-3.5 h-3.5" />
                Tambah Baris Barang
              </button>
            </div>

            <div className="border border-slate-200 rounded-lg overflow-x-auto">
              <table className="w-full text-left text-xs min-w-[420px]">
                <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <tr>
                    <th className="px-3 py-2.5">Barang</th>
                    <th className="px-3 py-2.5 w-28">Jumlah</th>
                    <th className="px-3 py-2.5 w-24">Satuan</th>
                    <th className="px-3 py-2.5 w-10" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {lines.map((line, idx) => {
                    const matched = items.find((it) => String(it.id) === line.itemId);
                    return (
                      <tr key={idx}>
                        <td className="px-3 py-2">
                          <select
                            value={line.itemId}
                            onChange={(e) => updateLine(idx, { itemId: e.target.value })}
                            aria-label={`Barang baris ${idx + 1}`}
                            required
                            disabled={saving}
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
                            disabled={saving}
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
                          />
                        </td>
                        <td className="px-3 py-2 text-slate-500">{matched?.unit || '-'}</td>
                        <td className="px-2 py-2 text-right">
                          {lines.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeLine(idx)}
                              disabled={saving}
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
            </div>
          </div>

          {formError && (
            <div
              role="alert"
              className="p-3.5 text-xs text-red-800 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2.5"
            >
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Gagal Menyimpan Draf</p>
                <p className="mt-0.5">{formError}</p>
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              disabled={saving || uploadingToCloudinary}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving || uploadingToCloudinary}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              {saving
                ? 'Menyimpan ke Firestore...'
                : editingPurchase
                ? 'Simpan Draf'
                : 'Simpan sebagai Draf'}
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
                      onClick={() => openConfirmModal(detailPurchase)}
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
              <div className="border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[480px]">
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

            {/* Receipt Upload & Preview (Cloudinary strukUrl) */}
            <div className="border border-slate-200 rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-slate-500" />
                  <h3 className="text-sm font-semibold text-slate-900">Bukti Struk Pembelian</h3>
                  {detailPurchase.receiptOriginalName && (
                    <span className="text-xs text-slate-500">· {detailPurchase.receiptOriginalName}</span>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {detailStrukUrl && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setFullImagePreview({
                            url: detailStrukUrl,
                            title: `Bukti Struk ${detailPurchase.purchaseNumber}`,
                            subtitle: `${detailPurchase.supplierName} · ${formatDateID(detailPurchase.purchaseDate)}`,
                          })
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                      >
                        <ZoomIn className="w-3.5 h-3.5" />
                        Perbesar Struk
                      </button>
                      <a
                        href={detailStrukUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Buka Versi Penuh
                      </a>
                    </>
                  )}
                  {isAdmin && detailPurchase.status !== 'Cancelled' && (
                    <>
                      <input
                        ref={receiptInputRef}
                        type="file"
                        accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                        onChange={handleUploadReceiptInDetail}
                        className="hidden"
                      />
                      <button
                        type="button"
                        disabled={uploadingReceipt}
                        onClick={() => receiptInputRef.current?.click()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200 rounded-lg disabled:opacity-50"
                      >
                        {uploadingReceipt ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Upload className="w-3.5 h-3.5" />
                        )}
                        {uploadingReceipt
                          ? 'Mengunggah ke Cloudinary...'
                          : detailStrukUrl
                          ? 'Ganti Foto Struk'
                          : 'Unggah Foto Struk'}
                      </button>
                    </>
                  )}
                </div>
              </div>

              {uploadingReceipt && (
                <div
                  role="status"
                  className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-blue-800 flex items-center gap-2.5 text-xs"
                >
                  <Loader2 className="w-4 h-4 animate-spin text-blue-600 shrink-0" />
                  <span>
                    Mengunggah foto struk ke Cloudinary (<span className="font-mono">{CLOUDINARY_CLOUD_NAME}</span> /{' '}
                    <span className="font-mono">{CLOUDINARY_UPLOAD_PRESET}</span>)...
                  </span>
                </div>
              )}

              {detailReceiptError && (
                <div
                  role="alert"
                  className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 flex items-start gap-2 text-xs"
                >
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Upload Struk Gagal</p>
                    <p className="mt-0.5">{detailReceiptError}</p>
                  </div>
                </div>
              )}

              {detailStrukUrl ? (
                <div className="space-y-2">
                  <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-col items-center">
                    <button
                      type="button"
                      onClick={() =>
                        setFullImagePreview({
                          url: detailStrukUrl,
                          title: `Bukti Struk ${detailPurchase.purchaseNumber}`,
                          subtitle: `${detailPurchase.supplierName} · ${formatDateID(detailPurchase.purchaseDate)}`,
                        })
                      }
                      title="Klik gambar untuk melihat versi ukuran penuh"
                      className="group relative block focus:outline-none"
                    >
                      <img
                        src={detailStrukUrl}
                        alt={`Struk ${detailPurchase.purchaseNumber}`}
                        referrerPolicy="no-referrer"
                        className="max-h-80 object-contain rounded border border-slate-200 bg-white cursor-zoom-in transition-transform group-hover:scale-[1.01]"
                      />
                      <span className="mt-2 inline-flex items-center gap-1 text-xs font-medium text-blue-700 group-hover:underline">
                        <ZoomIn className="w-3.5 h-3.5" />
                        Klik gambar untuk melihat versi penuh
                      </span>
                    </button>
                  </div>
                  <div className="text-[11px] text-slate-500 flex items-center justify-between gap-2 px-1">
                    <span className="truncate font-mono" title={detailStrukUrl}>
                      strukUrl: {detailStrukUrl}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="text-xs text-slate-500 py-8 text-center bg-slate-50 rounded-lg border border-dashed border-slate-200 flex flex-col items-center gap-1.5">
                  <ImageIcon className="w-6 h-6 text-slate-400" />
                  <p>Belum ada foto bukti struk yang diunggah untuk transaksi ini.</p>
                </div>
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

      {/* Full-Size Receipt Lightbox Modal */}
      <Modal
        open={fullImagePreview !== null}
        onClose={() => setFullImagePreview(null)}
        title={fullImagePreview?.title || 'Foto Struk Belanja'}
        subtitle={fullImagePreview?.subtitle}
        size="xl"
      >
        {fullImagePreview && (
          <div className="space-y-4">
            <div className="bg-slate-900/95 rounded-xl p-4 flex items-center justify-center max-h-[75vh] overflow-auto">
              <img
                src={fullImagePreview.url}
                alt={fullImagePreview.title}
                referrerPolicy="no-referrer"
                className="max-w-full max-h-[68vh] object-contain rounded"
              />
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <span className="text-xs font-mono text-slate-500 truncate max-w-md" title={fullImagePreview.url}>
                {fullImagePreview.url}
              </span>
              <div className="flex items-center gap-2">
                <a
                  href={fullImagePreview.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Buka Gambar Asli di Tab Baru
                </a>
                <button
                  type="button"
                  onClick={() => setFullImagePreview(null)}
                  className="px-3.5 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg"
                >
                  Tutup
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>

      {/* Konfirmasi Belanja Bulanan Modal (Tentukan Harga Tiap Pcs, Diskon, Pajak & Struk) */}
      <Modal
        open={confirmTarget !== null}
        onClose={() => {
          if (!actionBusy) setConfirmTarget(null);
        }}
        title={
          confirmTarget
            ? `Konfirmasi Belanja Bulanan — ${confirmTarget.purchaseNumber}`
            : 'Konfirmasi Belanja Bulanan'
        }
        subtitle="Tentukan harga tiap pcs, diskon, pajak, serta unggah bukti struk (opsional). Setelah dikonfirmasi, transaksi Stock In dan stok gudang akan bertambah otomatis."
        size="xl"
      >
        {confirmLoadingDetail ? (
          <TableSkeleton rows={3} cols={4} />
        ) : (
          <form
            data-testid="confirm-purchase-modal"
            onSubmit={handleConfirmPurchase}
            className="space-y-4"
          >
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <label htmlFor="conf-date" className="block text-xs font-semibold text-slate-700 mb-1">
                  Tanggal Belanja <span className="text-red-500">*</span>
                </label>
                <input
                  id="conf-date"
                  type="date"
                  value={confirmDate}
                  onChange={(e) => setConfirmDate(e.target.value)}
                  required
                  disabled={actionBusy}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="conf-supplier" className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Toko / Supplier <span className="text-red-500">*</span>
                </label>
                <input
                  id="conf-supplier"
                  type="text"
                  value={confirmSupplier}
                  onChange={(e) => setConfirmSupplier(e.target.value)}
                  required
                  disabled={actionBusy}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="conf-desc" className="block text-xs font-semibold text-slate-700 mb-1">
                  Keterangan Belanja
                </label>
                <input
                  id="conf-desc"
                  type="text"
                  value={confirmDescription}
                  onChange={(e) => setConfirmDescription(e.target.value)}
                  disabled={actionBusy}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label htmlFor="conf-receipt" className="block text-xs font-semibold text-slate-700 mb-1">
                  Unggah Foto Struk (Opsional)
                </label>
                <input
                  id="conf-receipt"
                  type="file"
                  accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                  disabled={actionBusy}
                  onChange={(e) => setConfirmReceiptFile(e.target.files?.[0] || null)}
                  className="w-full text-xs text-slate-600 file:mr-3 file:py-1.5 file:px-3 file:rounded-md file:border file:border-slate-200 file:text-xs file:font-medium file:bg-slate-50 file:text-slate-700 hover:file:bg-slate-100"
                />
              </div>
            </div>

            {/* Rincian Barang & Harga Tiap Pcs */}
            <div>
              <h3 className="text-xs font-semibold text-slate-800 mb-2">
                Rincian Barang & Harga Tiap Pcs
              </h3>
              <div className="border border-slate-200 rounded-lg overflow-x-auto">
                <table className="w-full text-left text-xs min-w-[540px]">
                  <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <tr>
                      <th className="px-3 py-2.5">Barang</th>
                      <th className="px-3 py-2.5 w-24">Jumlah</th>
                      <th className="px-3 py-2.5 w-20">Satuan</th>
                      <th className="px-3 py-2.5 w-44">Harga Tiap Pcs (Rp)</th>
                      <th className="px-3 py-2.5 w-36 text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {confirmLines.map((line, idx) => {
                      const sub =
                        Number(line.quantity) > 0 && Number(line.unitPrice) >= 0
                          ? Number(line.quantity) * Number(line.unitPrice)
                          : 0;
                      return (
                        <tr key={line.itemId}>
                          <td className="px-3 py-2 font-medium text-slate-900">
                            <span className="font-mono text-slate-500 mr-1.5">[{line.itemCode}]</span>
                            {line.itemName}
                          </td>
                          <td className="px-3 py-2">
                            <input
                              type="number"
                              min={1}
                              step={1}
                              value={line.quantity}
                              onChange={(e) =>
                                setConfirmLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, quantity: e.target.value } : l
                                  )
                                )
                              }
                              required
                              disabled={actionBusy}
                              className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
                            />
                          </td>
                          <td className="px-3 py-2 text-slate-500">{line.unit}</td>
                          <td className="px-3 py-2">
                            <input
                              type="number"
                              min={0}
                              step={100}
                              value={line.unitPrice}
                              onChange={(e) =>
                                setConfirmLines((prev) =>
                                  prev.map((l, i) =>
                                    i === idx ? { ...l, unitPrice: e.target.value } : l
                                  )
                                )
                              }
                              required
                              disabled={actionBusy}
                              aria-label={`Harga tiap pcs ${line.itemName}`}
                              className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
                            />
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold text-slate-900 tabular-nums">
                            {formatCurrencyIDR(sub)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Diskon, Pajak & Ringkasan Total */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 bg-slate-50/80 border border-slate-200 rounded-xl p-4">
              <div>
                <label htmlFor="conf-discount" className="block text-xs font-semibold text-slate-700 mb-1">
                  Diskon (Rp)
                </label>
                <input
                  id="conf-discount"
                  type="number"
                  min={0}
                  step={100}
                  value={confirmDiscount}
                  onChange={(e) => setConfirmDiscount(e.target.value)}
                  disabled={actionBusy}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white"
                />
              </div>

              <div>
                <label htmlFor="conf-tax" className="block text-xs font-semibold text-slate-700 mb-1">
                  Pajak / PPN (Rp)
                </label>
                <input
                  id="conf-tax"
                  type="number"
                  min={0}
                  step={100}
                  value={confirmTax}
                  onChange={(e) => setConfirmTax(e.target.value)}
                  disabled={actionBusy}
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg bg-white"
                />
              </div>

              <div className="flex flex-col justify-center sm:items-end text-xs space-y-1">
                <div className="text-slate-500">
                  Subtotal: <span className="font-mono font-semibold text-slate-800">{formatCurrencyIDR(confirmSubtotal)}</span>
                </div>
                <div className="text-slate-500">
                  Diskon: <span className="font-mono text-emerald-700">-{formatCurrencyIDR(confirmDiscountNum)}</span> · Pajak:{' '}
                  <span className="font-mono text-amber-700">+{formatCurrencyIDR(confirmTaxNum)}</span>
                </div>
                <div className="text-sm font-bold text-slate-900 pt-0.5">
                  Total Akhir:{' '}
                  <span className="font-mono text-[#0D59F2]">{formatCurrencyIDR(confirmGrandTotal)}</span>
                </div>
              </div>
            </div>

            {confirmError && (
              <div className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2">
                <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                <span>{confirmError}</span>
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setConfirmTarget(null)}
                disabled={actionBusy}
                className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={actionBusy}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-emerald-600 hover:bg-emerald-700 rounded-lg disabled:opacity-50"
              >
                {actionBusy && <Loader2 className="w-4 h-4 animate-spin" />}
                {actionBusy ? 'Memproses Konfirmasi...' : 'Konfirmasi & Tambah Stok'}
              </button>
            </div>
          </form>
        )}
      </Modal>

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
