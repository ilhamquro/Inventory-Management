import React, { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowUpDown,
  Eye,
  FileSpreadsheet,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import { exportItemsListToExcel } from '../lib/exportUtils';
import { formatDateID, formatNumberID } from '../shared/inventoryRules';
import type {
  AuthUser,
  Category,
  InventoryItem,
  ItemType,
  PaginationMeta,
  StockTransaction,
} from '../shared/types';
import {
  ConfirmDialog,
  EmptyState,
  Modal,
  Pagination,
  StockStatusTag,
  TableSkeleton,
} from '../components/ui/CommonUI';

interface ItemsPageProps {
  user: AuthUser;
  initialInspectItemId: number | null;
  onClearInspectItem: () => void;
  onDataChanged: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

interface ItemFormState {
  code: string;
  name: string;
  categoryId: string;
  itemType: ItemType;
  unit: string;
  initialStock: string;
  minimumStock: string;
  description: string;
}

export function ItemsPage({
  user,
  initialInspectItemId,
  onClearInspectItem,
  onDataChanged,
  onToast,
}: ItemsPageProps) {
  const isAdmin = user.role === 'ADMIN';
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [nextAutoCode, setNextAutoCode] = useState('BRG-0001');
  const [categories, setCategories] = useState<Category[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 10,
    total: 0,
    totalPages: 1,
  });
  const [loading, setLoading] = useState(true);
  const [exportingExcel, setExportingExcel] = useState(false);

  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [itemTypeFilter, setItemTypeFilter] = useState('');
  const [stockStatus, setStockStatus] = useState('');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [sortBy, setSortBy] = useState('code');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<InventoryItem | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [form, setForm] = useState<ItemFormState>({
    code: 'BRG-0001',
    name: '',
    categoryId: '',
    itemType: 'Barang Habis Pakai',
    unit: 'Pcs',
    initialStock: '0',
    minimumStock: '',
    description: '',
  });

  // Detail modal state
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailData, setDetailData] = useState<{
    item: InventoryItem;
    transactions: StockTransaction[];
  } | null>(null);

  // Delete / Archive confirmation
  const [deleteTarget, setDeleteTarget] = useState<InventoryItem | null>(null);
  const [archiveOfferTarget, setArchiveOfferTarget] = useState<InventoryItem | null>(null);
  const [actionBusy, setActionBusy] = useState(false);

  const fetchItems = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        data: InventoryItem[];
        pagination: PaginationMeta;
        nextCode?: string;
      }>('/api/items', {
        query: {
          search,
          categoryId,
          itemType: itemTypeFilter,
          stockStatus,
          includeArchived,
          sortBy,
          sortDir,
          page,
          pageSize: 10,
        },
      });
      setItems(res.data);
      setPagination(res.pagination);
      if (res.nextCode) {
        setNextAutoCode(res.nextCode);
      }
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal memuat data barang.');
    } finally {
      setLoading(false);
    }
  }, [search, categoryId, itemTypeFilter, stockStatus, includeArchived, sortBy, sortDir, page, onToast]);

  const handleExportExcel = async () => {
    setExportingExcel(true);
    try {
      const res = await apiRequest<{ data: InventoryItem[] }>('/api/items', {
        query: {
          search,
          categoryId,
          itemType: itemTypeFilter,
          stockStatus,
          includeArchived,
          sortBy,
          sortDir,
          page: 1,
          pageSize: 100,
        },
      });
      exportItemsListToExcel(res.data);
      onToast('success', 'Data Barang berhasil diekspor ke file Excel (.xlsx).');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal mengekspor data barang ke Excel.');
    } finally {
      setExportingExcel(false);
    }
  };

  useEffect(() => {
    apiRequest<{ data: Category[] }>('/api/categories')
      .then((res) => setCategories(res.data))
      .catch(() => {});
  }, []);

  useEffect(() => {
    fetchItems();
  }, [fetchItems]);

  const openDetail = useCallback(
    async (id: number) => {
      setDetailLoading(true);
      try {
        const res = await apiRequest<{ item: InventoryItem; transactions: StockTransaction[] }>(
          `/api/items/${id}`
        );
        setDetailData(res);
      } catch (err) {
        onToast('error', err instanceof ApiError ? err.message : 'Gagal memuat detail barang.');
      } finally {
        setDetailLoading(false);
      }
    },
    [onToast]
  );

  useEffect(() => {
    if (initialInspectItemId) {
      openDetail(initialInspectItemId);
      onClearInspectItem();
    }
  }, [initialInspectItemId, openDetail, onClearInspectItem]);

  const handleSort = (col: string) => {
    if (sortBy === col) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(col);
      setSortDir('asc');
    }
    setPage(1);
  };

  const openCreateModal = () => {
    setEditingItem(null);
    setFormError(null);
    setForm({
      code: nextAutoCode || 'BRG-0001',
      name: '',
      categoryId: categories[0] ? String(categories[0].id) : '',
      itemType: 'Barang Habis Pakai',
      unit: 'Pcs',
      initialStock: '0',
      minimumStock: '',
      description: '',
    });
    setFormOpen(true);
  };

  const openEditModal = (item: InventoryItem) => {
    setEditingItem(item);
    setFormError(null);
    setForm({
      code: item.code,
      name: item.name,
      categoryId: String(item.categoryId),
      itemType: item.itemType,
      unit: item.unit,
      initialStock: String(item.currentStock),
      minimumStock: String(item.minimumStock),
      description: item.description || '',
    });
    setFormOpen(true);
  };

  const handleSaveItem = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (
      !form.code.trim() ||
      !form.name.trim() ||
      !form.categoryId ||
      !form.itemType ||
      !form.unit.trim() ||
      form.minimumStock.trim() === ''
    ) {
      setFormError('Semua kolom bertanda bintang (*) wajib diisi.');
      return;
    }

    const minStockNum = Number(form.minimumStock);
    const initStockNum = Number(form.initialStock);
    if (!Number.isInteger(minStockNum) || minStockNum < 0) {
      setFormError('Minimum stok harus berupa bilangan bulat >= 0.');
      return;
    }
    if (!editingItem && (!Number.isInteger(initStockNum) || initStockNum < 0)) {
      setFormError('Stok awal tidak boleh bernilai negatif.');
      return;
    }

    setSaving(true);
    try {
      if (editingItem) {
        await apiRequest(`/api/items/${editingItem.id}`, {
          method: 'PUT',
          body: {
            code: form.code.trim(),
            name: form.name.trim(),
            categoryId: Number(form.categoryId),
            itemType: form.itemType,
            unit: form.unit.trim(),
            minimumStock: minStockNum,
            description: form.description.trim() || undefined,
          },
        });
        onToast('success', `Barang "${form.name.trim()}" berhasil diperbarui.`);
      } else {
        await apiRequest('/api/items', {
          method: 'POST',
          body: {
            code: form.code.trim(),
            name: form.name.trim(),
            categoryId: Number(form.categoryId),
            itemType: form.itemType,
            unit: form.unit.trim(),
            initialStock: initStockNum,
            minimumStock: minStockNum,
            description: form.description.trim() || undefined,
          },
        });
        onToast('success', `Barang baru "${form.name.trim()}" berhasil ditambahkan.`);
      }
      setFormOpen(false);
      fetchItems();
      onDataChanged();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Gagal menyimpan data barang.');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteTarget) return;
    setActionBusy(true);
    try {
      await apiRequest(`/api/items/${deleteTarget.id}`, { method: 'DELETE' });
      onToast('success', `Barang "${deleteTarget.name}" berhasil dihapus.`);
      setDeleteTarget(null);
      fetchItems();
      onDataChanged();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'HAS_HISTORY') {
        const target = deleteTarget;
        setDeleteTarget(null);
        setArchiveOfferTarget(target);
      } else {
        onToast('error', err instanceof ApiError ? err.message : 'Gagal menghapus barang.');
      }
    } finally {
      setActionBusy(false);
    }
  };

  const handleArchiveConfirm = async () => {
    if (!archiveOfferTarget) return;
    setActionBusy(true);
    try {
      await apiRequest(`/api/items/${archiveOfferTarget.id}/archive`, { method: 'POST' });
      onToast('success', `Barang "${archiveOfferTarget.name}" berhasil diarsipkan.`);
      setArchiveOfferTarget(null);
      fetchItems();
      onDataChanged();
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal mengarsipkan barang.');
    } finally {
      setActionBusy(false);
    }
  };

  const handleRestoreItem = async (item: InventoryItem) => {
    try {
      await apiRequest(`/api/items/${item.id}/restore`, { method: 'POST' });
      onToast('success', `Barang "${item.name}" berhasil dipulihkan dari arsip.`);
      fetchItems();
      onDataChanged();
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal memulihkan barang.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2.5 flex-1">
          <div className="relative flex-1 min-w-[210px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari kode, nama, atau jenis barang..."
              aria-label="Cari barang"
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <select
            value={categoryId}
            onChange={(e) => {
              setCategoryId(e.target.value);
              setPage(1);
            }}
            aria-label="Filter kategori"
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            <option value="">Semua Kategori</option>
            {categories.map((cat) => (
              <option key={cat.id} value={cat.id}>
                {cat.name}
              </option>
            ))}
          </select>

          <select
            value={itemTypeFilter}
            onChange={(e) => {
              setItemTypeFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter jenis barang"
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            <option value="">Semua Jenis Barang</option>
            <option value="Barang Habis Pakai">Barang Habis Pakai</option>
            <option value="Barang Lama Pakai">Barang Lama Pakai</option>
          </select>

          <select
            value={stockStatus}
            onChange={(e) => {
              setStockStatus(e.target.value);
              setPage(1);
            }}
            aria-label="Filter status stok"
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            <option value="">Semua Status</option>
            <option value="Healthy">Healthy</option>
            <option value="Warning">Warning</option>
            <option value="Out of Stock">Out of Stock</option>
          </select>

          <label className="inline-flex items-center gap-2 text-xs text-slate-600 px-2 py-1.5 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeArchived}
              onChange={(e) => {
                setIncludeArchived(e.target.checked);
                setPage(1);
              }}
              className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            Tampilkan arsip
          </label>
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
              Tambah Barang
            </button>
          )}
        </div>
      </div>

      {/* Inventory Table */}
      <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden shadow-xs">
        {loading ? (
          <TableSkeleton rows={6} cols={8} />
        ) : items.length === 0 ? (
          <EmptyState
            title="Belum ada data barang"
            description="Data barang masih kosong. Klik tombol Tambah Barang untuk mulai menambahkan inventaris Anda dengan ID otomatis."
            action={
              isAdmin ? (
                <button
                  type="button"
                  onClick={openCreateModal}
                  className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0D59F2] hover:bg-blue-700 rounded-xl"
                >
                  <Plus className="w-4 h-4" />
                  Tambah Barang Pertama
                </button>
              ) : undefined
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('code')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Kode Barang <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('name')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Nama Barang <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('category')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Kategori <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => handleSort('itemType')}
                      className="inline-flex items-center gap-1 hover:text-slate-900"
                    >
                      Jenis Barang <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3 whitespace-nowrap">Satuan</th>
                  <th className="px-4 py-3 whitespace-nowrap text-right">
                    <button
                      type="button"
                      onClick={() => handleSort('currentStock')}
                      className="inline-flex items-center gap-1 hover:text-slate-900 ml-auto"
                    >
                      Stok Saat Ini <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                  <th className="px-4 py-3 whitespace-nowrap text-right">Minimum</th>
                  <th className="px-4 py-3 whitespace-nowrap">Status Stok</th>
                  <th className="px-4 py-3 whitespace-nowrap text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {items.map((item) => (
                  <tr
                    key={item.id}
                    className={`hover:bg-slate-50/80 transition-colors ${
                      item.isArchived ? 'opacity-65 bg-slate-50/40' : ''
                    }`}
                  >
                    <td className="px-4 py-3 font-mono text-xs font-medium text-slate-700 whitespace-nowrap">
                      {item.code}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">
                      <div className="flex items-center gap-2">
                        <span>{item.name}</span>
                        {item.isArchived && (
                          <span className="text-[11px] font-medium text-slate-500">(Diarsipkan)</span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{item.categoryName}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <span
                        className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${
                          item.itemType === 'Barang Habis Pakai'
                            ? 'bg-amber-50 text-amber-800 border border-amber-200/80'
                            : 'bg-blue-50 text-blue-800 border border-blue-200/80'
                        }`}
                      >
                        {item.itemType}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-slate-600 whitespace-nowrap">{item.unit}</td>
                    <td className="px-4 py-3 text-right font-mono font-semibold text-slate-900 tabular-nums">
                      {formatNumberID(item.currentStock)}
                    </td>
                    <td className="px-4 py-3 text-right font-mono text-slate-500 tabular-nums">
                      {formatNumberID(item.minimumStock)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <StockStatusTag status={item.stockStatus} />
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openDetail(item.id)}
                          aria-label={`Lihat detail ${item.name}`}
                          className="p-1.5 rounded-md text-slate-500 hover:text-blue-700 hover:bg-blue-50 transition-colors"
                        >
                          <Eye className="w-4 h-4" />
                        </button>
                        {isAdmin && !item.isArchived && (
                          <>
                            <button
                              type="button"
                              onClick={() => openEditModal(item)}
                              aria-label={`Ubah ${item.name}`}
                              className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                            >
                              <Pencil className="w-4 h-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(item)}
                              aria-label={`Hapus ${item.name}`}
                              className="p-1.5 rounded-md text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </>
                        )}
                        {isAdmin && item.isArchived && (
                          <button
                            type="button"
                            onClick={() => handleRestoreItem(item)}
                            aria-label={`Pulihkan ${item.name}`}
                            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-blue-700 hover:bg-blue-50 rounded-md"
                          >
                            <ArchiveRestore className="w-3.5 h-3.5" />
                            Pulihkan
                          </button>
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

      {/* Add / Edit Item Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingItem ? 'Ubah Data Barang' : 'Tambah Barang Baru'}
        subtitle={
          editingItem
            ? 'Perbarui detail informasi barang. Stok saat ini hanya berubah melalui Stock In / Stock Out.'
            : 'ID / Kode Barang telah terisi otomatis oleh sistem. Isi jenis barang dan minimum stok sesuai kebutuhan barang.'
        }
      >
        <form onSubmit={handleSaveItem} className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label htmlFor="item-code" className="block text-xs font-semibold text-slate-700">
                  ID / Kode Barang <span className="text-red-500">*</span>
                </label>
                {!editingItem && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#0D59F2] bg-[#EBF2FF] px-2 py-0.5 rounded-full">
                    <Sparkles className="w-2.5 h-2.5" />
                    ID Otomatis
                  </span>
                )}
              </div>
              <input
                id="item-code"
                type="text"
                value={form.code}
                onChange={(e) => setForm((f) => ({ ...f, code: e.target.value.toUpperCase() }))}
                placeholder="BRG-0001"
                required
                className="w-full px-3 py-2 text-sm font-mono bg-slate-50/80 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            <div>
              <label htmlFor="item-category" className="block text-xs font-semibold text-slate-700 mb-1">
                Kategori <span className="text-red-500">*</span>
              </label>
              <select
                id="item-category"
                value={form.categoryId}
                onChange={(e) => setForm((f) => ({ ...f, categoryId: e.target.value }))}
                required
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              >
                <option value="">Pilih Kategori</option>
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="item-name" className="block text-xs font-semibold text-slate-700 mb-1">
              Nama Barang <span className="text-red-500">*</span>
            </label>
            <input
              id="item-name"
              type="text"
              value={form.name}
              onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
              placeholder="Contoh: Kertas HVS F4 75gr"
              required
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            />
          </div>

          <div>
            <label htmlFor="item-type" className="block text-xs font-semibold text-slate-700 mb-1">
              Jenis Barang <span className="text-red-500">*</span>
            </label>
            <select
              id="item-type"
              value={form.itemType}
              onChange={(e) => setForm((f) => ({ ...f, itemType: e.target.value as ItemType }))}
              required
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
            >
              <option value="Barang Habis Pakai">Barang Habis Pakai</option>
              <option value="Barang Lama Pakai">Barang Lama Pakai</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="item-unit" className="block text-xs font-semibold text-slate-700 mb-1">
                Satuan <span className="text-red-500">*</span>
              </label>
              <input
                id="item-unit"
                type="text"
                value={form.unit}
                onChange={(e) => setForm((f) => ({ ...f, unit: e.target.value }))}
                placeholder="Pcs / Rim / Box"
                required
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>

            {!editingItem ? (
              <div>
                <label htmlFor="item-initial-stock" className="block text-xs font-semibold text-slate-700 mb-1">
                  Stok Awal <span className="text-red-500">*</span>
                </label>
                <input
                  id="item-initial-stock"
                  type="number"
                  min={0}
                  step={1}
                  value={form.initialStock}
                  onChange={(e) => setForm((f) => ({ ...f, initialStock: e.target.value }))}
                  required
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                />
              </div>
            ) : (
              <div>
                <label className="block text-xs font-semibold text-slate-500 mb-1">
                  Stok Saat Ini
                </label>
                <input
                  type="text"
                  value={`${editingItem.currentStock} ${editingItem.unit}`}
                  disabled
                  className="w-full px-3 py-2 text-sm font-mono bg-slate-50 text-slate-500 border border-slate-200 rounded-lg"
                />
              </div>
            )}

            <div>
              <label htmlFor="item-min-stock" className="block text-xs font-semibold text-slate-700 mb-1">
                Minimum Stok <span className="text-red-500">*</span>
              </label>
              <input
                id="item-min-stock"
                type="number"
                min={0}
                step={1}
                value={form.minimumStock}
                onChange={(e) => setForm((f) => ({ ...f, minimumStock: e.target.value }))}
                placeholder="Contoh: 5"
                required
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
              />
            </div>
          </div>

          <div>
            <label htmlFor="item-desc" className="block text-xs font-semibold text-slate-700 mb-1">
              Deskripsi (Opsional)
            </label>
            <textarea
              id="item-desc"
              rows={2}
              value={form.description}
              onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
              placeholder="Catatan spesifikasi barang..."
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
              {saving ? 'Menyimpan...' : editingItem ? 'Simpan Perubahan' : 'Simpan Barang'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Item Detail Modal */}
      <Modal
        open={detailLoading || detailData !== null}
        onClose={() => setDetailData(null)}
        title={detailData ? `${detailData.item.name} (${detailData.item.code})` : 'Memuat Detail...'}
        subtitle={detailData ? `${detailData.item.categoryName} · Jenis: ${detailData.item.itemType}` : undefined}
        size="lg"
      >
        {detailLoading || !detailData ? (
          <TableSkeleton rows={4} cols={4} />
        ) : (
          <div className="space-y-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 pb-4 border-b border-slate-200">
              <div>
                <p className="text-xs text-slate-500">Stok Saat Ini</p>
                <p className="mt-1 text-xl font-bold font-mono text-slate-900 tabular-nums">
                  {formatNumberID(detailData.item.currentStock)} {detailData.item.unit}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Minimum Stok</p>
                <p className="mt-1 text-xl font-bold font-mono text-slate-700 tabular-nums">
                  {formatNumberID(detailData.item.minimumStock)} {detailData.item.unit}
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-500">Status Stok</p>
                <div className="mt-1.5">
                  <StockStatusTag status={detailData.item.stockStatus} />
                </div>
              </div>
              <div>
                <p className="text-xs text-slate-500">Total Transaksi</p>
                <p className="mt-1 text-xl font-bold font-mono text-slate-700 tabular-nums">
                  {formatNumberID(detailData.item.transactionCount || detailData.transactions.length)}
                </p>
              </div>
            </div>

            {detailData.item.description && (
              <div className="text-xs text-slate-600">
                <p className="font-semibold text-slate-800 mb-1">Deskripsi Barang</p>
                <p>{detailData.item.description}</p>
              </div>
            )}

            <div>
              <h3 className="text-sm font-semibold text-slate-900 mb-2.5">
                Riwayat Mutasi Stok Terakhir
              </h3>
              {detailData.transactions.length === 0 ? (
                <p className="text-xs text-slate-500 py-4 text-center border border-slate-200 rounded-lg">
                  Belum ada riwayat transaksi untuk barang ini.
                </p>
              ) : (
                <div className="border border-slate-200 rounded-lg overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                      <tr>
                        <th className="px-3 py-2.5">Tanggal</th>
                        <th className="px-3 py-2.5">Jenis</th>
                        <th className="px-3 py-2.5 text-right">Jumlah</th>
                        <th className="px-3 py-2.5 text-right">Saldo Akhir</th>
                        <th className="px-3 py-2.5">Sumber / Keterangan</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {detailData.transactions.map((tx) => (
                        <tr key={tx.id}>
                          <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                            {formatDateID(tx.transactionDate)}
                          </td>
                          <td className="px-3 py-2 whitespace-nowrap font-semibold">
                            <span className={tx.type === 'IN' ? 'text-emerald-700' : 'text-red-700'}>
                              {tx.type === 'IN' ? 'Stock In' : 'Stock Out'}
                            </span>
                          </td>
                          <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums">
                            {tx.type === 'IN' ? '+' : '-'}
                            {formatNumberID(tx.quantity)}
                          </td>
                          <td className="px-3 py-2 text-right font-mono tabular-nums">
                            {formatNumberID(tx.stockAfter)}
                          </td>
                          <td className="px-3 py-2 text-slate-600">
                            <span className="font-medium text-slate-800">{tx.source}</span> · {tx.description}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* Delete Confirmation */}
      <ConfirmDialog
        open={deleteTarget !== null}
        title="Hapus Barang?"
        message={
          deleteTarget
            ? `Apakah Anda yakin ingin menghapus "${deleteTarget.name}" (${deleteTarget.code})? Jika barang sudah memiliki riwayat transaksi, sistem akan menawarkan opsi arsip agar integritas data terjaga.`
            : ''
        }
        confirmLabel="Hapus Barang"
        variant="danger"
        loading={actionBusy}
        onConfirm={handleDeleteConfirm}
        onCancel={() => setDeleteTarget(null)}
      />

      {/* Archive Fallback Offer when item has transaction history */}
      <ConfirmDialog
        open={archiveOfferTarget !== null}
        title="Barang Memiliki Riwayat Transaksi"
        message={
          archiveOfferTarget
            ? `"${archiveOfferTarget.name}" (${archiveOfferTarget.code}) memiliki riwayat transaksi atau belanja bulanan sehingga tidak boleh dihapus permanen. Apakah Anda ingin mengarsipkannya saja?`
            : ''
        }
        confirmLabel="Arsipkan Barang"
        variant="warning"
        loading={actionBusy}
        onConfirm={handleArchiveConfirm}
        onCancel={() => setArchiveOfferTarget(null)}
        extraContent={
          <div className="flex items-center gap-2 text-xs text-slate-500 bg-slate-50 p-3 rounded-lg border border-slate-200">
            <Archive className="w-4 h-4 text-slate-500 shrink-0" />
            <span>Barang yang diarsipkan disembunyikan dari transaksi baru namun tetap tercatat pada laporan historis.</span>
          </div>
        }
      />
    </div>
  );
}
