import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowUpDown,
  Building2,
  Calculator,
  Calendar,
  CheckCircle2,
  Clock,
  Eye,
  FileDown,
  FileSpreadsheet,
  FolderPlus,
  Layers,
  MapPin,
  Pencil,
  Plus,
  Printer,
  RefreshCw,
  Search,
  Settings2,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import {
  exportAssetReportToExcel,
  exportAssetReportToPDF,
  exportAssetsListToExcel,
  type AssetReportTabKey,
} from '../lib/exportUtils';
import {
  calculateAssetDepreciation,
  formatCurrencyIDR,
  formatDateID,
  formatNumberID,
  isLandCategoryName,
} from '../shared/inventoryRules';
import type {
  AssetCategory,
  AssetDepreciationSettings,
  AssetHistoryRecord,
  AssetReportBundle,
  AssetStatus,
  AssetSummaryCards,
  AuthUser,
  DepreciationMethod,
  DepreciationTimeBasis,
  FixedAsset,
  PaginationMeta,
} from '../shared/types';
import {
  ConfirmDialog,
  EmptyState,
  Modal,
  Pagination,
  TableSkeleton,
} from '../components/ui/CommonUI';

interface AssetsPageProps {
  user: AuthUser;
  companyName: string;
  onDataChanged: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

function AssetStatusBadge({
  status,
  isArchived,
}: {
  status: AssetStatus;
  isArchived?: boolean;
}) {
  const styles: Record<AssetStatus, string> = {
    'Dalam Penyusutan': 'bg-blue-50 text-blue-800 border-blue-200',
    Selesai: 'bg-emerald-50 text-emerald-800 border-emerald-200',
    'Tidak Disusutkan': 'bg-slate-100 text-slate-700 border-slate-200',
  };

  return (
    <div className="inline-flex flex-wrap items-center gap-1">
      <span
        className={`inline-flex items-center px-2 py-0.5 text-xs font-medium rounded-md border whitespace-nowrap ${styles[status]}`}
      >
        {status}
      </span>
      {isArchived && (
        <span className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-medium rounded border bg-amber-50 text-amber-800 border-amber-200">
          Diarsipkan
        </span>
      )}
    </div>
  );
}

export function AssetsPage({
  user,
  companyName,
  onDataChanged,
  onToast,
}: AssetsPageProps) {
  const isAdmin = user.role === 'ADMIN';
  const [subView, setSubView] = useState<'data' | 'reports'>('data');

  // Asset table state
  const [loading, setLoading] = useState(true);
  const [exportingExcel, setExportingExcel] = useState(false);
  const [assets, setAssets] = useState<FixedAsset[]>([]);
  const [nextAutoCode, setNextAutoCode] = useState('AST-0001');
  const [categories, setCategories] = useState<AssetCategory[]>([]);
  const [locations, setLocations] = useState<string[]>([]);
  const [summary, setSummary] = useState<AssetSummaryCards>({
    totalAssets: 0,
    totalPurchaseValue: 0,
    totalCurrentBookValue: 0,
    totalAccumulatedDepreciation: 0,
    underDepreciationCount: 0,
    fullyDepreciatedCount: 0,
    nonDepreciableCount: 0,
  });
  const [depSettings, setDepSettings] = useState<AssetDepreciationSettings>({
    defaultMethod: 'STRAIGHT_LINE',
    timeBasis: 'MONTHLY',
    landNonDepreciableDefault: true,
    defaultResidualPercentage: 10,
  });
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 10,
    total: 0,
    totalPages: 1,
  });

  // Filters & sorting
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('ALL');
  const [locationFilter, setLocationFilter] = useState('ALL');
  const [includeArchived, setIncludeArchived] = useState(false);
  const [sortBy, setSortBy] = useState('code');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');
  const [page, setPage] = useState(1);

  // Create / Edit modal state
  const [formOpen, setFormOpen] = useState(false);
  const [editingAsset, setEditingAsset] = useState<FixedAsset | null>(null);
  const [savingForm, setSavingForm] = useState(false);

  const [formCode, setFormCode] = useState('AST-0001');
  const [formName, setFormName] = useState('');
  const [formCategoryId, setFormCategoryId] = useState<number>(0);
  const [formSpecification, setFormSpecification] = useState('');
  const [formLocation, setFormLocation] = useState('');
  const [formPurchaseDate, setFormPurchaseDate] = useState(
    new Date().toISOString().slice(0, 10)
  );
  const [formPurchasePrice, setFormPurchasePrice] = useState<string>('0');
  const [formIsDepreciable, setFormIsDepreciable] = useState(true);
  const [formUsefulLife, setFormUsefulLife] = useState<string>('4');
  const [formResidualValue, setFormResidualValue] = useState<string>('0');
  const [formMethod, setFormMethod] = useState<DepreciationMethod>('STRAIGHT_LINE');

  // Detail modal state
  const [detailOpen, setDetailOpen] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailAsset, setDetailAsset] = useState<FixedAsset | null>(null);
  const [detailHistories, setDetailHistories] = useState<AssetHistoryRecord[]>([]);

  // Delete / Archive modal state
  const [deleteTarget, setDeleteTarget] = useState<FixedAsset | null>(null);
  const [deleteBlockedWithArchiveOption, setDeleteBlockedWithArchiveOption] = useState(false);
  const [deleting, setDeleting] = useState(false);

  // Add Category modal state
  const [catModalOpen, setCatModalOpen] = useState(false);
  const [newCatName, setNewCatName] = useState('');
  const [newCatDepreciable, setNewCatDepreciable] = useState(true);
  const [newCatUsefulLife, setNewCatUsefulLife] = useState('5');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [savingCat, setSavingCat] = useState(false);

  // Depreciation Settings modal state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsMethod, setSettingsMethod] = useState<DepreciationMethod>('STRAIGHT_LINE');
  const [settingsTimeBasis, setSettingsTimeBasis] = useState<DepreciationTimeBasis>('MONTHLY');
  const [settingsLandNonDep, setSettingsLandNonDep] = useState(true);
  const [settingsResidualPct, setSettingsResidualPct] = useState('10');
  const [savingSettings, setSavingSettings] = useState(false);

  // Asset Reports state
  const [reportTab, setReportTab] = useState<AssetReportTabKey>('daftar');
  const [reportLoading, setReportLoading] = useState(false);
  const [reportBundle, setReportBundle] = useState<AssetReportBundle | null>(null);
  const [repCategory, setRepCategory] = useState('');
  const [repLocation, setRepLocation] = useState('ALL');
  const [repStatus, setRepStatus] = useState('ALL');
  const [repStartDate, setRepStartDate] = useState('');
  const [repEndDate, setRepEndDate] = useState('');

  const loadCategories = useCallback(async () => {
    try {
      const res = await apiRequest<{ data: AssetCategory[] }>('/api/assets/categories');
      setCategories(res.data);
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Gagal memuat kategori aset.'
      );
    }
  }, [onToast]);

  const loadAssets = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: '10',
        sortBy,
        sortOrder,
        includeArchived: String(includeArchived),
      });
      if (search.trim()) params.set('search', search.trim());
      if (categoryFilter) params.set('categoryId', categoryFilter);
      if (statusFilter !== 'ALL') params.set('assetStatus', statusFilter);
      if (locationFilter !== 'ALL') params.set('location', locationFilter);

      const res = await apiRequest<{
        items: FixedAsset[];
        pagination: PaginationMeta;
        summary: AssetSummaryCards;
        locations: string[];
        settings: AssetDepreciationSettings;
        nextCode?: string;
      }>(`/api/assets?${params.toString()}`);

      setAssets(res.items);
      setPagination(res.pagination);
      setSummary(res.summary);
      setLocations(res.locations);
      setDepSettings(res.settings);
      if (res.nextCode) {
        setNextAutoCode(res.nextCode);
      }
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Gagal memuat daftar inventori aset.'
      );
    } finally {
      setLoading(false);
    }
  }, [
    page,
    sortBy,
    sortOrder,
    includeArchived,
    search,
    categoryFilter,
    statusFilter,
    locationFilter,
    onToast,
  ]);

  const handleExportAssetsExcel = async () => {
    setExportingExcel(true);
    try {
      const params = new URLSearchParams({
        page: '1',
        pageSize: '100',
        sortBy,
        sortOrder,
        includeArchived: String(includeArchived),
      });
      if (search.trim()) params.set('search', search.trim());
      if (categoryFilter) params.set('categoryId', categoryFilter);
      if (statusFilter !== 'ALL') params.set('assetStatus', statusFilter);
      if (locationFilter !== 'ALL') params.set('location', locationFilter);

      const res = await apiRequest<{ items: FixedAsset[] }>(
        `/api/assets?${params.toString()}`
      );
      exportAssetsListToExcel(res.items);
      onToast('success', 'Data Inventori Aset berhasil diekspor ke file Excel (.xlsx).');
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Gagal mengekspor data aset ke Excel.'
      );
    } finally {
      setExportingExcel(false);
    }
  };

  const loadAssetReports = useCallback(async () => {
    setReportLoading(true);
    try {
      const params = new URLSearchParams();
      if (repCategory) params.set('categoryId', repCategory);
      if (repLocation !== 'ALL') params.set('location', repLocation);
      if (repStatus !== 'ALL') params.set('assetStatus', repStatus);
      if (repStartDate) params.set('startDate', repStartDate);
      if (repEndDate) params.set('endDate', repEndDate);

      const res = await apiRequest<AssetReportBundle>(
        `/api/assets/reports?${params.toString()}`
      );
      setReportBundle(res);
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Gagal memuat laporan aset.'
      );
    } finally {
      setReportLoading(false);
    }
  }, [repCategory, repLocation, repStatus, repStartDate, repEndDate, onToast]);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  useEffect(() => {
    loadAssets();
  }, [loadAssets]);

  useEffect(() => {
    if (subView === 'reports') {
      loadAssetReports();
    }
  }, [subView, loadAssetReports]);

  const handleSort = (column: string) => {
    if (sortBy === column) {
      setSortOrder((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(column);
      setSortOrder('asc');
    }
    setPage(1);
  };

  // Live automatic depreciation preview in the Create / Edit Asset Form
  const livePreview = useMemo(() => {
    const price = Math.max(0, Number(formPurchasePrice) || 0);
    const life = formIsDepreciable ? Math.max(1, Math.floor(Number(formUsefulLife) || 1)) : 0;
    const residual = formIsDepreciable
      ? Math.min(price, Math.max(0, Number(formResidualValue) || 0))
      : price;

    return calculateAssetDepreciation({
      purchasePrice: price,
      residualValue: residual,
      usefulLifeYears: life,
      purchaseDate: formPurchaseDate,
      isDepreciable: formIsDepreciable,
      depreciationMethod: formMethod,
      timeBasis: depSettings.timeBasis,
    });
  }, [
    formPurchasePrice,
    formUsefulLife,
    formResidualValue,
    formPurchaseDate,
    formIsDepreciable,
    formMethod,
    depSettings.timeBasis,
  ]);

  const openCreateModal = () => {
    setEditingAsset(null);
    const defaultCat = categories[0];
    const isLand = defaultCat ? isLandCategoryName(defaultCat.name) : false;
    const shouldDepreciate = defaultCat
      ? isLand && depSettings.landNonDepreciableDefault
        ? false
        : defaultCat.defaultDepreciable
      : true;

    setFormCode(nextAutoCode || 'AST-0001');
    setFormName('');
    setFormCategoryId(defaultCat?.id ?? 0);
    setFormSpecification('');
    setFormLocation('');
    setFormPurchaseDate(new Date().toISOString().slice(0, 10));
    setFormPurchasePrice('15000000');
    setFormIsDepreciable(shouldDepreciate);
    setFormUsefulLife(String(defaultCat?.defaultUsefulLifeYears || 4));
    setFormResidualValue(
      shouldDepreciate
        ? String(Math.round(15000000 * (depSettings.defaultResidualPercentage / 100)))
        : '15000000'
    );
    setFormMethod(depSettings.defaultMethod);
    setFormOpen(true);
  };

  const openEditModal = (asset: FixedAsset) => {
    setEditingAsset(asset);
    setFormCode(asset.code);
    setFormName(asset.name);
    setFormCategoryId(asset.categoryId);
    setFormSpecification(asset.specification);
    setFormLocation(asset.location);
    setFormPurchaseDate(asset.purchaseDate);
    setFormPurchasePrice(String(asset.purchasePrice));
    setFormIsDepreciable(asset.isDepreciable);
    setFormUsefulLife(String(asset.usefulLifeYears || 4));
    setFormResidualValue(String(asset.residualValue));
    setFormMethod(asset.depreciationMethod);
    setFormOpen(true);
  };

  const handleCategorySelectChange = (newCatId: number) => {
    setFormCategoryId(newCatId);
    const selected = categories.find((c) => c.id === newCatId);
    if (!selected) return;

    const isLand = isLandCategoryName(selected.name);
    if (isLand && depSettings.landNonDepreciableDefault) {
      setFormIsDepreciable(false);
      setFormUsefulLife('0');
      setFormResidualValue(formPurchasePrice);
    } else {
      setFormIsDepreciable(selected.defaultDepreciable);
      if (selected.defaultDepreciable) {
        setFormUsefulLife(String(selected.defaultUsefulLifeYears || 4));
        const price = Math.max(0, Number(formPurchasePrice) || 0);
        setFormResidualValue(
          String(Math.round(price * (depSettings.defaultResidualPercentage / 100)))
        );
      } else {
        setFormUsefulLife('0');
        setFormResidualValue(formPurchasePrice);
      }
    }
  };

  const handleSaveAsset = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingForm(true);
    try {
      const payload = {
        code: formCode.trim().toUpperCase(),
        name: formName.trim(),
        categoryId: Number(formCategoryId),
        specification: formSpecification.trim(),
        location: formLocation.trim(),
        purchaseDate: formPurchaseDate,
        purchasePrice: Number(formPurchasePrice),
        isDepreciable: formIsDepreciable,
        usefulLifeYears: formIsDepreciable ? Number(formUsefulLife) : 0,
        residualValue: formIsDepreciable
          ? Number(formResidualValue)
          : Number(formPurchasePrice),
        depreciationMethod: formMethod,
      };

      if (editingAsset) {
        await apiRequest(`/api/assets/${editingAsset.id}`, {
          method: 'PUT',
          body: payload,
        });
        onToast('success', `Data aset "${payload.name}" berhasil diperbarui.`);
      } else {
        await apiRequest('/api/assets', {
          method: 'POST',
          body: payload,
        });
        onToast('success', `Aset baru "${payload.name}" (${payload.code}) berhasil ditambahkan.`);
      }

      setFormOpen(false);
      await loadAssets();
      await loadCategories();
      onDataChanged();
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Gagal menyimpan data aset.'
      );
    } finally {
      setSavingForm(false);
    }
  };

  const openDetailModal = async (assetId: number) => {
    setDetailOpen(true);
    setDetailLoading(true);
    try {
      const res = await apiRequest<{
        asset: FixedAsset;
        histories: AssetHistoryRecord[];
      }>(`/api/assets/${assetId}`);
      setDetailAsset(res.asset);
      setDetailHistories(res.histories);
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Gagal memuat detail aset.'
      );
      setDetailOpen(false);
    } finally {
      setDetailLoading(false);
    }
  };

  const handleConfirmDeleteOrArchive = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (deleteBlockedWithArchiveOption) {
        await apiRequest(`/api/assets/${deleteTarget.id}/archive`, {
          method: 'POST',
        });
        onToast('success', `Aset "${deleteTarget.name}" berhasil diarsipkan.`);
        setDeleteTarget(null);
        setDeleteBlockedWithArchiveOption(false);
        await loadAssets();
        onDataChanged();
        return;
      }

      await apiRequest(`/api/assets/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      onToast('success', `Aset "${deleteTarget.name}" berhasil dihapus.`);
      setDeleteTarget(null);
      await loadAssets();
      await loadCategories();
      onDataChanged();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'HAS_ASSET_HISTORY') {
        setDeleteBlockedWithArchiveOption(true);
      } else {
        onToast(
          'error',
          err instanceof Error ? err.message : 'Gagal menghapus data aset.'
        );
        setDeleteTarget(null);
      }
    } finally {
      setDeleting(false);
    }
  };

  const handleToggleArchive = async (asset: FixedAsset, archive: boolean) => {
    try {
      await apiRequest(`/api/assets/${asset.id}/${archive ? 'archive' : 'restore'}`, {
        method: 'POST',
      });
      onToast(
        'success',
        archive
          ? `Aset "${asset.name}" diarsipkan.`
          : `Aset "${asset.name}" dipulihkan ke daftar aktif.`
      );
      await loadAssets();
      onDataChanged();
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Gagal memperbarui status arsip aset.'
      );
    }
  };

  const handleCreateCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingCat(true);
    try {
      const res = await apiRequest<{ data: AssetCategory }>('/api/assets/categories', {
        method: 'POST',
        body: {
          name: newCatName.trim(),
          defaultDepreciable: newCatDepreciable,
          defaultUsefulLifeYears: newCatDepreciable ? Number(newCatUsefulLife) : 0,
          description: newCatDesc.trim() || undefined,
        },
      });
      onToast('success', `Kategori aset "${res.data.name}" berhasil ditambahkan.`);
      setCatModalOpen(false);
      setNewCatName('');
      setNewCatDesc('');
      await loadCategories();
      if (formOpen) {
        handleCategorySelectChange(res.data.id);
      }
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Gagal menambahkan kategori aset.'
      );
    } finally {
      setSavingCat(false);
    }
  };

  const openSettingsModal = () => {
    setSettingsMethod(depSettings.defaultMethod);
    setSettingsTimeBasis(depSettings.timeBasis);
    setSettingsLandNonDep(depSettings.landNonDepreciableDefault);
    setSettingsResidualPct(String(depSettings.defaultResidualPercentage));
    setSettingsOpen(true);
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await apiRequest<{ data: AssetDepreciationSettings }>(
        '/api/assets/settings',
        {
          method: 'PUT',
          body: {
            defaultMethod: settingsMethod,
            timeBasis: settingsTimeBasis,
            landNonDepreciableDefault: settingsLandNonDep,
            defaultResidualPercentage: Number(settingsResidualPct),
          },
        }
      );
      setDepSettings(res.data);
      setSettingsOpen(false);
      onToast('success', 'Pengaturan penyusutan aset berhasil disimpan.');
      await loadAssets();
      onDataChanged();
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Gagal menyimpan pengaturan penyusutan.'
      );
    } finally {
      setSavingSettings(false);
    }
  };

  const periodFilterLabel = useMemo(() => {
    const parts: string[] = [];
    if (repStartDate || repEndDate) {
      parts.push(`${repStartDate || 'Awal'} s/d ${repEndDate || 'Sekarang'}`);
    } else {
      parts.push('Semua Tanggal Pembelian');
    }
    if (repLocation !== 'ALL') parts.push(`Lokasi: ${repLocation}`);
    if (repStatus !== 'ALL') parts.push(`Status: ${repStatus}`);
    return parts.join(' · ');
  }, [repStartDate, repEndDate, repLocation, repStatus]);

  return (
    <div className="space-y-6">
      {/* Top Bar: Sub-module Switcher & Actions */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white border border-slate-200 rounded-xl p-3.5">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubView('data')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              subView === 'data'
                ? 'bg-blue-700 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Building2 className="w-4 h-4" />
            Data Aset
          </button>
          <button
            type="button"
            onClick={() => setSubView('reports')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
              subView === 'reports'
                ? 'bg-blue-700 text-white shadow-xs'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            <Calculator className="w-4 h-4" />
            Laporan Aset & Penyusutan
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportAssetsExcel}
            disabled={exportingExcel}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200 rounded-xl transition-colors whitespace-nowrap disabled:opacity-50"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            {exportingExcel ? 'Mengekspor...' : 'Ekspor Excel (.xlsx)'}
          </button>
          {isAdmin && (
            <>
              <button
                type="button"
                onClick={openSettingsModal}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <Settings2 className="w-3.5 h-3.5 text-slate-500" />
                Pengaturan Penyusutan
              </button>
              <button
                type="button"
                onClick={() => setCatModalOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-xl hover:bg-slate-50 transition-colors whitespace-nowrap"
              >
                <FolderPlus className="w-3.5 h-3.5 text-slate-500" />
                Kategori Aset
              </button>
              <button
                type="button"
                onClick={openCreateModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#0D59F2] hover:bg-blue-700 rounded-xl transition-colors shadow-xs whitespace-nowrap"
              >
                <Plus className="w-4 h-4" />
                Tambah Aset
              </button>
            </>
          )}
        </div>
      </div>

      {/* SECTION 3: ASSET DASHBOARD SUMMARY CARDS (5 required cards calculated from DB) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Total Aset</span>
            <Building2 className="w-4 h-4 text-blue-700 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-slate-900 mt-1.5 tabular-nums">
            {formatNumberID(summary.totalAssets)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">
            {summary.nonDepreciableCount} aset tidak disusutkan
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Total Nilai Pembelian</span>
            <Layers className="w-4 h-4 text-slate-600 shrink-0" />
          </div>
          <p className="text-[15px] font-bold text-slate-900 mt-2 tabular-nums leading-snug">
            {formatCurrencyIDR(summary.totalPurchaseValue)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Nilai perolehan awal aset</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Total Nilai Aset Saat Ini</span>
            <Calculator className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <p className="text-[15px] font-bold text-emerald-700 mt-2 tabular-nums leading-snug">
            {formatCurrencyIDR(summary.totalCurrentBookValue)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1 leading-tight">
            Susut: {formatCurrencyIDR(summary.totalAccumulatedDepreciation)}
          </p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Aset Dalam Penyusutan</span>
            <Clock className="w-4 h-4 text-blue-600 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-blue-700 mt-1.5 tabular-nums">
            {formatNumberID(summary.underDepreciationCount)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Status: Dalam Penyusutan</p>
        </div>

        <div className="bg-white border border-slate-200 rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500">
            <span>Aset Selesai Disusutkan</span>
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          </div>
          <p className="text-2xl font-bold text-emerald-700 mt-1.5 tabular-nums">
            {formatNumberID(summary.fullyDepreciatedCount)}
          </p>
          <p className="text-[11px] text-slate-500 mt-1">Status: Selesai (100%)</p>
        </div>
      </div>

      {subView === 'data' ? (
        /* ======================================================================
           SUB-VIEW 1: DATA ASET (ASSET MANAGEMENT TABLE)
           ====================================================================== */
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {/* Filter & Search Bar */}
          <div className="p-4 border-b border-slate-200 space-y-3">
            <div className="flex flex-col lg:flex-row gap-3">
              <div className="relative flex-1">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Cari Kode Aset, Nama Aset, Spesifikasi, atau Lokasi..."
                  aria-label="Cari data aset"
                  className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={categoryFilter}
                  onChange={(e) => {
                    setCategoryFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter kategori aset"
                  className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="">Semua Kategori Aset</option>
                  {categories.map((cat) => (
                    <option key={cat.id} value={cat.id}>
                      {cat.name}
                    </option>
                  ))}
                </select>

                <select
                  value={statusFilter}
                  onChange={(e) => {
                    setStatusFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter status penyusutan aset"
                  className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="ALL">Semua Status Aset</option>
                  <option value="Dalam Penyusutan">Dalam Penyusutan</option>
                  <option value="Selesai">Selesai</option>
                  <option value="Tidak Disusutkan">Tidak Disusutkan</option>
                </select>

                <select
                  value={locationFilter}
                  onChange={(e) => {
                    setLocationFilter(e.target.value);
                    setPage(1);
                  }}
                  aria-label="Filter lokasi aset"
                  className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-blue-600"
                >
                  <option value="ALL">Semua Lokasi</option>
                  {locations.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>

                <label className="inline-flex items-center gap-1.5 px-2.5 py-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-lg cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={includeArchived}
                    onChange={(e) => {
                      setIncludeArchived(e.target.checked);
                      setPage(1);
                    }}
                    className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
                  />
                  Tampilkan Arsip
                </label>

                <button
                  type="button"
                  onClick={loadAssets}
                  aria-label="Muat ulang data aset"
                  className="p-2 text-slate-500 hover:text-slate-800 border border-slate-200 rounded-lg hover:bg-slate-50"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {/* SECTION 4: ASSET TABLE with required Indonesian columns */}
          {loading ? (
            <TableSkeleton rows={6} cols={9} />
          ) : assets.length === 0 ? (
            <EmptyState
              title="Tidak ada data aset ditemukan"
              description="Sesuaikan kata kunci pencarian atau filter status/lokasi untuk menampilkan aset tetap."
              action={
                isAdmin ? (
                  <button
                    type="button"
                    onClick={openCreateModal}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800"
                  >
                    <Plus className="w-4 h-4" />
                    Tambah Aset Baru
                  </button>
                ) : undefined
              }
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-50/80 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase tracking-wider">
                    <th className="py-3 px-3.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSort('code')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        Kode Aset
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-3.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSort('name')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        Nama Aset
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-3.5">Spesifikasi</th>
                    <th className="py-3 px-3.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSort('location')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        Lokasi
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-3.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSort('purchaseDate')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        Tanggal Pembelian
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-3.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSort('purchasePrice')}
                        className="inline-flex items-center justify-end gap-1 hover:text-slate-900 ml-auto"
                      >
                        Harga Pembelian
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-3.5 text-center whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSort('usefulLifeYears')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        Masa Pakai
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-3.5 whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSort('depreciationPercentage')}
                        className="inline-flex items-center gap-1 hover:text-slate-900"
                      >
                        Penyusutan
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-3.5 whitespace-nowrap">Status Aset</th>
                    <th className="py-3 px-3.5 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => handleSort('currentBookValue')}
                        className="inline-flex items-center justify-end gap-1 hover:text-slate-900 ml-auto"
                      >
                        Nilai Aset Saat Ini
                        <ArrowUpDown className="w-3 h-3" />
                      </button>
                    </th>
                    <th className="py-3 px-3.5 text-right whitespace-nowrap">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs">
                  {assets.map((asset) => (
                    <tr
                      key={asset.id}
                      className={`hover:bg-slate-50/80 transition-colors ${
                        asset.isArchived ? 'opacity-65 bg-slate-50/40' : ''
                      }`}
                    >
                      <td className="py-3 px-3.5 font-mono font-semibold text-blue-700 whitespace-nowrap">
                        {asset.code}
                      </td>
                      <td className="py-3 px-3.5">
                        <p className="font-semibold text-slate-900">{asset.name}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">{asset.categoryName}</p>
                      </td>
                      <td className="py-3 px-3.5 max-w-[220px]">
                        <p className="text-slate-600 line-clamp-2" title={asset.specification}>
                          {asset.specification}
                        </p>
                      </td>
                      <td className="py-3 px-3.5 text-slate-700 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="w-3 h-3 text-slate-400 shrink-0" />
                          {asset.location}
                        </span>
                      </td>
                      <td className="py-3 px-3.5 text-slate-600 whitespace-nowrap tabular-nums">
                        {formatDateID(asset.purchaseDate)}
                      </td>
                      <td className="py-3 px-3.5 text-right font-medium text-slate-800 whitespace-nowrap tabular-nums">
                        {formatCurrencyIDR(asset.purchasePrice)}
                      </td>
                      <td className="py-3 px-3.5 text-center text-slate-700 whitespace-nowrap tabular-nums">
                        {asset.isDepreciable ? `${asset.usefulLifeYears} Tahun` : '—'}
                      </td>
                      <td className="py-3 px-3.5 min-w-[140px]">
                        {asset.isDepreciable ? (
                          <div>
                            <div className="flex items-center justify-between text-[11px] mb-1">
                              <span className="font-semibold text-slate-800 tabular-nums">
                                {asset.depreciationPercentage}%
                              </span>
                              <span className="text-slate-500 tabular-nums">
                                {asset.elapsedMonths}/{asset.totalMonths} bln
                              </span>
                            </div>
                            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                className={`h-full rounded-full ${
                                  asset.assetStatus === 'Selesai'
                                    ? 'bg-emerald-600'
                                    : 'bg-blue-600'
                                }`}
                                style={{
                                  width: `${Math.min(100, Math.max(0, asset.depreciationPercentage))}%`,
                                }}
                              />
                            </div>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400">Non-Depresiasi (0%)</span>
                        )}
                      </td>
                      <td className="py-3 px-3.5 whitespace-nowrap">
                        <AssetStatusBadge
                          status={asset.assetStatus}
                          isArchived={asset.isArchived}
                        />
                      </td>
                      <td className="py-3 px-3.5 text-right font-bold text-slate-900 whitespace-nowrap tabular-nums">
                        {formatCurrencyIDR(asset.currentBookValue)}
                      </td>
                      <td className="py-3 px-3.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openDetailModal(asset.id)}
                            title="Lihat Detail & Penyusutan Aset"
                            aria-label={`Lihat detail ${asset.name}`}
                            className="p-1.5 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50 transition-colors"
                          >
                            <Eye className="w-4 h-4" />
                          </button>

                          {isAdmin && (
                            <>
                              <button
                                type="button"
                                onClick={() => openEditModal(asset)}
                                title="Ubah Data Aset"
                                aria-label={`Ubah ${asset.name}`}
                                className="p-1.5 rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>

                              {asset.isArchived ? (
                                <button
                                  type="button"
                                  onClick={() => handleToggleArchive(asset, false)}
                                  title="Pulihkan Aset dari Arsip"
                                  aria-label={`Pulihkan ${asset.name}`}
                                  className="p-1.5 rounded-lg text-emerald-600 hover:bg-emerald-50 transition-colors"
                                >
                                  <ArchiveRestore className="w-4 h-4" />
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setDeleteTarget(asset);
                                    setDeleteBlockedWithArchiveOption(
                                      Boolean(asset.historyCount && asset.historyCount > 0)
                                    );
                                  }}
                                  title={
                                    asset.historyCount && asset.historyCount > 0
                                      ? 'Arsipkan Aset (Memiliki Riwayat)'
                                      : 'Hapus Aset'
                                  }
                                  aria-label={`Hapus atau arsipkan ${asset.name}`}
                                  className="p-1.5 rounded-lg text-slate-500 hover:text-red-600 hover:bg-red-50 transition-colors"
                                >
                                  {asset.historyCount && asset.historyCount > 0 ? (
                                    <Archive className="w-4 h-4" />
                                  ) : (
                                    <Trash2 className="w-4 h-4" />
                                  )}
                                </button>
                              )}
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
      ) : (
        /* ======================================================================
           SUB-VIEW 2: LAPORAN ASET (ASSET REPORTING & EXPORT)
           ====================================================================== */
        <div className="space-y-4">
          {/* Report Filters & Export Toolbar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-4">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 border-b border-slate-100 pb-4">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['daftar', 'Daftar & Penyusutan Aset'],
                    ['kategori', 'Laporan Kategori'],
                    ['lokasi', 'Laporan Lokasi'],
                    ['status', 'Laporan Status'],
                  ] as Array<[AssetReportTabKey, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setReportTab(key)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                      reportTab === key
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {isAdmin && reportBundle && (
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() =>
                      exportAssetReportToPDF(
                        reportTab,
                        reportBundle,
                        companyName,
                        periodFilterLabel
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <FileDown className="w-3.5 h-3.5" />
                    Ekspor PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => exportAssetReportToExcel(reportBundle)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 hover:bg-emerald-100 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    Ekspor Excel (.xlsx)
                  </button>
                  <button
                    type="button"
                    onClick={() => window.print()}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-white border border-slate-200 hover:bg-slate-50 rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Cetak
                  </button>
                </div>
              )}
            </div>

            {/* Filter Controls */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Kategori Aset
                </label>
                <select
                  value={repCategory}
                  onChange={(e) => setRepCategory(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">Semua Kategori</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Lokasi Penempatan
                </label>
                <select
                  value={repLocation}
                  onChange={(e) => setRepLocation(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="ALL">Semua Lokasi</option>
                  {locations.map((loc) => (
                    <option key={loc} value={loc}>
                      {loc}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Status Penyusutan
                </label>
                <select
                  value={repStatus}
                  onChange={(e) => setRepStatus(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="ALL">Semua Status</option>
                  <option value="Dalam Penyusutan">Dalam Penyusutan</option>
                  <option value="Selesai">Selesai</option>
                  <option value="Tidak Disusutkan">Tidak Disusutkan</option>
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Tgl Pembelian Dari
                </label>
                <input
                  type="date"
                  value={repStartDate}
                  onChange={(e) => setRepStartDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-slate-600 mb-1">
                  Tgl Pembelian Sampai
                </label>
                <input
                  type="date"
                  value={repEndDate}
                  onChange={(e) => setRepEndDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg"
                />
              </div>
            </div>
          </div>

          {/* Report Table Content */}
          <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            {reportLoading || !reportBundle ? (
              <TableSkeleton rows={5} cols={7} />
            ) : reportTab === 'daftar' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase">
                      <th className="py-3 px-4">Kode Aset</th>
                      <th className="py-3 px-4">Nama Aset</th>
                      <th className="py-3 px-4">Kategori</th>
                      <th className="py-3 px-4">Lokasi</th>
                      <th className="py-3 px-4">Tgl Beli</th>
                      <th className="py-3 px-4 text-right">Harga Pembelian</th>
                      <th className="py-3 px-4 text-right">Penyusutan / Thn</th>
                      <th className="py-3 px-4 text-right">Akumulasi Susut</th>
                      <th className="py-3 px-4">Status</th>
                      <th className="py-3 px-4 text-right">Nilai Aset Saat Ini</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reportBundle.assets.map((a) => (
                      <tr key={a.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono font-semibold text-blue-700">
                          {a.code}
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-900">{a.name}</td>
                        <td className="py-3 px-4 text-slate-600">{a.categoryName}</td>
                        <td className="py-3 px-4 text-slate-600">{a.location}</td>
                        <td className="py-3 px-4 text-slate-600 tabular-nums">
                          {formatDateID(a.purchaseDate)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          {formatCurrencyIDR(a.purchasePrice)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums text-slate-600">
                          {a.isDepreciable ? formatCurrencyIDR(a.annualDepreciation) : '—'}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums text-amber-700">
                          {formatCurrencyIDR(a.accumulatedDepreciation)} ({a.depreciationPercentage}%)
                        </td>
                        <td className="py-3 px-4">
                          <AssetStatusBadge status={a.assetStatus} />
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900 tabular-nums">
                          {formatCurrencyIDR(a.currentBookValue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                  <tfoot>
                    <tr className="bg-slate-50 border-t-2 border-slate-200 font-bold text-slate-900">
                      <td colSpan={5} className="py-3 px-4">
                        Total ({reportBundle.summary.totalAssets} Aset)
                      </td>
                      <td className="py-3 px-4 text-right tabular-nums">
                        {formatCurrencyIDR(reportBundle.summary.totalPurchaseValue)}
                      </td>
                      <td className="py-3 px-4" />
                      <td className="py-3 px-4 text-right tabular-nums text-amber-800">
                        {formatCurrencyIDR(reportBundle.summary.totalAccumulatedDepreciation)}
                      </td>
                      <td className="py-3 px-4" />
                      <td className="py-3 px-4 text-right tabular-nums text-emerald-700">
                        {formatCurrencyIDR(reportBundle.summary.totalCurrentBookValue)}
                      </td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            ) : reportTab === 'kategori' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase">
                      <th className="py-3 px-4">Kategori Aset</th>
                      <th className="py-3 px-4 text-center">Jumlah Aset</th>
                      <th className="py-3 px-4 text-right">Total Harga Pembelian</th>
                      <th className="py-3 px-4 text-right">Total Akumulasi Penyusutan</th>
                      <th className="py-3 px-4 text-right">Total Nilai Aset Saat Ini</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reportBundle.byCategory.map((row) => (
                      <tr key={row.categoryName} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-semibold text-slate-900">
                          {row.categoryName}
                        </td>
                        <td className="py-3 px-4 text-center tabular-nums">
                          {formatNumberID(row.assetCount)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          {formatCurrencyIDR(row.totalPurchasePrice)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums text-amber-700">
                          {formatCurrencyIDR(row.totalAccumulatedDepreciation)}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900 tabular-nums">
                          {formatCurrencyIDR(row.totalBookValue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : reportTab === 'lokasi' ? (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase">
                      <th className="py-3 px-4">Lokasi Penempatan Aset</th>
                      <th className="py-3 px-4 text-center">Jumlah Aset</th>
                      <th className="py-3 px-4 text-right">Total Harga Pembelian</th>
                      <th className="py-3 px-4 text-right">Total Akumulasi Penyusutan</th>
                      <th className="py-3 px-4 text-right">Total Nilai Aset Saat Ini</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reportBundle.byLocation.map((row) => (
                      <tr key={row.location} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-semibold text-slate-900">{row.location}</td>
                        <td className="py-3 px-4 text-center tabular-nums">
                          {formatNumberID(row.assetCount)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          {formatCurrencyIDR(row.totalPurchasePrice)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums text-amber-700">
                          {formatCurrencyIDR(row.totalAccumulatedDepreciation)}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900 tabular-nums">
                          {formatCurrencyIDR(row.totalBookValue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[11px] font-semibold text-slate-600 uppercase">
                      <th className="py-3 px-4">Status Penyusutan Aset</th>
                      <th className="py-3 px-4 text-center">Jumlah Aset</th>
                      <th className="py-3 px-4 text-right">Total Harga Pembelian</th>
                      <th className="py-3 px-4 text-right">Total Akumulasi Penyusutan</th>
                      <th className="py-3 px-4 text-right">Total Nilai Aset Saat Ini</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {reportBundle.byStatus.map((row) => (
                      <tr key={row.status} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <AssetStatusBadge status={row.status} />
                        </td>
                        <td className="py-3 px-4 text-center tabular-nums">
                          {formatNumberID(row.assetCount)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums">
                          {formatCurrencyIDR(row.totalPurchasePrice)}
                        </td>
                        <td className="py-3 px-4 text-right tabular-nums text-amber-700">
                          {formatCurrencyIDR(row.totalAccumulatedDepreciation)}
                        </td>
                        <td className="py-3 px-4 text-right font-bold text-slate-900 tabular-nums">
                          {formatCurrencyIDR(row.totalBookValue)}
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

      {/* ======================================================================
          SECTION 6: CREATE / EDIT ASSET FORM MODAL WITH LIVE DEPRECIATION PREVIEW
          ====================================================================== */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingAsset ? `Ubah Data Aset — ${editingAsset.code}` : 'Tambah Aset Tetap Baru'}
        subtitle="Sistem secara otomatis menghitung jadwal penyusutan dan nilai buku aset saat ini sebelum disimpan."
        size="lg"
      >
        <form onSubmit={handleSaveAsset} className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="block text-xs font-medium text-slate-700">
                  ID / Kode Aset <span className="text-red-600">*</span>
                </label>
                {!editingAsset && (
                  <span className="inline-flex items-center gap-1 text-[10px] font-semibold text-[#0D59F2] bg-[#EBF2FF] px-2 py-0.5 rounded-full">
                    ID Otomatis
                  </span>
                )}
              </div>
              <input
                type="text"
                required
                value={formCode}
                onChange={(e) => setFormCode(e.target.value.toUpperCase())}
                placeholder="Contoh: AST-0001"
                className="w-full px-3 py-2 text-xs font-mono bg-slate-50/80 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Kategori Aset <span className="text-red-600">*</span>
              </label>
              <select
                required
                value={formCategoryId}
                onChange={(e) => handleCategorySelectChange(Number(e.target.value))}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                {categories.map((cat) => (
                  <option key={cat.id} value={cat.id}>
                    {cat.name} {!cat.defaultDepreciable ? '(Default: Tidak Disusutkan)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Nama Aset <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                value={formName}
                onChange={(e) => setFormName(e.target.value)}
                placeholder="Contoh: Laptop Dell Latitude 5440 Core i7 / Tanah Kavling Gudang"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Spesifikasi <span className="text-red-600">*</span>
              </label>
              <textarea
                rows={2}
                required
                value={formSpecification}
                onChange={(e) => setFormSpecification(e.target.value)}
                placeholder="Detail spesifikasi, ukuran, nomor seri, tipe model, atau nomor sertifikat..."
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Lokasi Aset <span className="text-red-600">*</span>
              </label>
              <input
                type="text"
                required
                value={formLocation}
                onChange={(e) => setFormLocation(e.target.value)}
                placeholder="Contoh: Ruang Server Lt. 2 / Divisi IT"
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Tanggal Pembelian <span className="text-red-600">*</span>
              </label>
              <input
                type="date"
                required
                value={formPurchaseDate}
                onChange={(e) => setFormPurchaseDate(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Harga Pembelian (IDR) <span className="text-red-600">*</span>
              </label>
              <input
                type="number"
                min={0}
                step="any"
                required
                value={formPurchasePrice}
                onChange={(e) => setFormPurchasePrice(e.target.value)}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 tabular-nums"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Perlakuan Penyusutan (Depreciable / Non-Depreciable)
              </label>
              <select
                value={formIsDepreciable ? 'DEPRECIABLE' : 'NON_DEPRECIABLE'}
                onChange={(e) => {
                  const dep = e.target.value === 'DEPRECIABLE';
                  setFormIsDepreciable(dep);
                  if (!dep) {
                    setFormUsefulLife('0');
                    setFormResidualValue(formPurchasePrice);
                  } else if (Number(formUsefulLife) <= 0) {
                    setFormUsefulLife('4');
                  }
                }}
                className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
              >
                <option value="DEPRECIABLE">Disusutkan (Depreciable)</option>
                <option value="NON_DEPRECIABLE">Tidak Disusutkan (Non-Depreciable)</option>
              </select>
            </div>

            {formIsDepreciable && (
              <>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Masa Pakai (Tahun) <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    required
                    value={formUsefulLife}
                    onChange={(e) => setFormUsefulLife(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Nilai Residu (IDR) <span className="text-red-600">*</span>
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="any"
                    required
                    value={formResidualValue}
                    onChange={(e) => setFormResidualValue(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600 tabular-nums"
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Metode Penyusutan
                  </label>
                  <select
                    value={formMethod}
                    onChange={(e) =>
                      setFormMethod(
                        e.target.value === 'DECLINING_BALANCE'
                          ? 'DECLINING_BALANCE'
                          : 'STRAIGHT_LINE'
                      )
                    }
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="STRAIGHT_LINE">
                      Garis Lurus (Straight Line Depreciation) — Default
                    </option>
                    <option value="DECLINING_BALANCE">
                      Saldo Menurun Ganda (Double Declining Balance)
                    </option>
                  </select>
                </div>
              </>
            )}
          </div>

          {/* Automatic Calculation Preview Box before saving */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-blue-700" />
                <span className="text-xs font-semibold text-slate-900">
                  Pratinjau Perhitungan Penyusutan Otomatis
                </span>
              </div>
              <AssetStatusBadge status={livePreview.assetStatus} />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
              <div className="bg-white border border-slate-200/80 rounded-lg p-2.5">
                <p className="text-[11px] text-slate-500">Tanggal Selesai Penyusutan</p>
                <p className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                  {livePreview.depreciationEndDate
                    ? formatDateID(livePreview.depreciationEndDate)
                    : 'Tidak Disusutkan'}
                </p>
              </div>

              <div className="bg-white border border-slate-200/80 rounded-lg p-2.5">
                <p className="text-[11px] text-slate-500">Penyusutan Tahunan</p>
                <p className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                  {formatCurrencyIDR(livePreview.annualDepreciation)}
                </p>
              </div>

              <div className="bg-white border border-slate-200/80 rounded-lg p-2.5">
                <p className="text-[11px] text-slate-500">Akumulasi Penyusutan</p>
                <p className="font-semibold text-amber-700 mt-0.5 tabular-nums">
                  {formatCurrencyIDR(livePreview.accumulatedDepreciation)}
                </p>
              </div>

              <div className="bg-white border border-slate-200/80 rounded-lg p-2.5">
                <p className="text-[11px] text-slate-500">Persentase Penyusutan</p>
                <p className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                  {livePreview.depreciationPercentage}%
                </p>
              </div>

              <div className="bg-white border border-slate-200/80 rounded-lg p-2.5 sm:col-span-2">
                <p className="text-[11px] text-slate-500">Nilai Aset Saat Ini (Nilai Buku)</p>
                <p className="text-sm font-bold text-emerald-700 mt-0.5 tabular-nums">
                  {formatCurrencyIDR(livePreview.currentBookValue)}
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingForm}
              className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
            >
              {savingForm
                ? 'Menyimpan...'
                : editingAsset
                ? 'Simpan Perubahan Aset'
                : 'Simpan Aset Baru'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ======================================================================
          ASSET DETAIL & DEPRECIATION SCHEDULE MODAL
          ====================================================================== */}
      <Modal
        open={detailOpen}
        onClose={() => setDetailOpen(false)}
        title={
          detailAsset
            ? `Detail Aset — ${detailAsset.code} (${detailAsset.name})`
            : 'Detail Aset Tetap'
        }
        subtitle="Informasi spesifikasi aset, rincian kalkulasi penyusutan, dan catatan riwayat perubahan."
        size="lg"
      >
        {detailLoading || !detailAsset ? (
          <div className="py-8 text-center text-xs text-slate-500">
            Memuat rincian aset...
          </div>
        ) : (
          <div className="space-y-5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-200">
              <div>
                <span className="font-mono font-bold text-blue-700 text-sm">
                  {detailAsset.code}
                </span>
                <h3 className="text-sm font-bold text-slate-900 mt-0.5">
                  {detailAsset.name}
                </h3>
                <p className="text-slate-500">{detailAsset.categoryName}</p>
              </div>
              <AssetStatusBadge
                status={detailAsset.assetStatus}
                isArchived={detailAsset.isArchived}
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50 p-3.5 rounded-xl border border-slate-200">
              <div>
                <p className="text-slate-500">Lokasi Penempatan</p>
                <p className="font-semibold text-slate-900 mt-0.5">{detailAsset.location}</p>
              </div>
              <div>
                <p className="text-slate-500">Tanggal Pembelian</p>
                <p className="font-semibold text-slate-900 mt-0.5">
                  {formatDateID(detailAsset.purchaseDate)}
                </p>
              </div>
              <div className="sm:col-span-2">
                <p className="text-slate-500">Spesifikasi Lengkap</p>
                <p className="font-medium text-slate-800 mt-0.5 leading-relaxed">
                  {detailAsset.specification}
                </p>
              </div>
            </div>

            {/* Financial & Depreciation Metrics */}
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              <div className="p-3 rounded-xl border border-slate-200 bg-white">
                <p className="text-[11px] text-slate-500">Harga Pembelian</p>
                <p className="text-sm font-bold text-slate-900 mt-1 tabular-nums">
                  {formatCurrencyIDR(detailAsset.purchasePrice)}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 bg-white">
                <p className="text-[11px] text-slate-500">Nilai Residu</p>
                <p className="text-sm font-bold text-slate-700 mt-1 tabular-nums">
                  {formatCurrencyIDR(detailAsset.residualValue)}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-emerald-200 bg-emerald-50/50">
                <p className="text-[11px] text-emerald-800">Nilai Aset Saat Ini</p>
                <p className="text-sm font-bold text-emerald-700 mt-1 tabular-nums">
                  {formatCurrencyIDR(detailAsset.currentBookValue)}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 bg-white">
                <p className="text-[11px] text-slate-500">Metode & Masa Pakai</p>
                <p className="font-semibold text-slate-900 mt-1">
                  {!detailAsset.isDepreciable
                    ? 'Tidak Disusutkan'
                    : `${
                        detailAsset.depreciationMethod === 'STRAIGHT_LINE'
                          ? 'Garis Lurus'
                          : 'Saldo Menurun'
                      } (${detailAsset.usefulLifeYears} Thn)`}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 bg-white">
                <p className="text-[11px] text-slate-500">Penyusutan per Tahun</p>
                <p className="font-semibold text-slate-900 mt-1 tabular-nums">
                  {formatCurrencyIDR(detailAsset.annualDepreciation)}
                </p>
              </div>
              <div className="p-3 rounded-xl border border-slate-200 bg-white">
                <p className="text-[11px] text-slate-500">Tanggal Selesai Penyusutan</p>
                <p className="font-semibold text-slate-900 mt-1 tabular-nums">
                  {detailAsset.depreciationEndDate
                    ? formatDateID(detailAsset.depreciationEndDate)
                    : '—'}
                </p>
              </div>
            </div>

            {detailAsset.isDepreciable && (
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50">
                <div className="flex items-center justify-between mb-1.5">
                  <span className="font-semibold text-slate-800">
                    Progres Akumulasi Penyusutan ({detailAsset.depreciationPercentage}%)
                  </span>
                  <span className="text-slate-600 tabular-nums">
                    {formatCurrencyIDR(detailAsset.accumulatedDepreciation)} ({detailAsset.elapsedMonths} /{' '}
                    {detailAsset.totalMonths} bulan)
                  </span>
                </div>
                <div className="w-full h-2 bg-slate-200 rounded-full overflow-hidden">
                  <div
                    className={`h-full rounded-full ${
                      detailAsset.assetStatus === 'Selesai' ? 'bg-emerald-600' : 'bg-blue-600'
                    }`}
                    style={{ width: `${detailAsset.depreciationPercentage}%` }}
                  />
                </div>
              </div>
            )}

            {/* Asset Historical Records */}
            <div>
              <h4 className="text-xs font-semibold text-slate-900 mb-2">
                Riwayat Perubahan Aset ({detailHistories.length})
              </h4>
              {detailHistories.length === 0 ? (
                <p className="text-slate-500 bg-slate-50 p-3 rounded-lg border border-slate-200">
                  Belum ada riwayat perubahan pada aset ini.
                </p>
              ) : (
                <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
                  {detailHistories.map((h) => (
                    <div
                      key={h.id}
                      className="p-2.5 rounded-lg border border-slate-200 bg-slate-50/70 flex items-start justify-between gap-3"
                    >
                      <div>
                        <p className="font-medium text-slate-800">{h.summary}</p>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          Oleh: {h.changedByName} · {h.actionType}
                        </p>
                      </div>
                      <span className="text-[11px] text-slate-500 whitespace-nowrap tabular-nums">
                        {formatDateID(h.createdAt)}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}
      </Modal>

      {/* ======================================================================
          ADD ASSET CATEGORY MODAL (ADMIN)
          ====================================================================== */}
      <Modal
        open={catModalOpen}
        onClose={() => setCatModalOpen(false)}
        title="Tambah Kategori Aset Tetap"
        subtitle="Tentukan perlakuan penyusutan default dan estimasi masa pakai untuk kategori aset baru."
        size="sm"
      >
        <form onSubmit={handleCreateCategory} className="space-y-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Nama Kategori Aset <span className="text-red-600">*</span>
            </label>
            <input
              type="text"
              required
              value={newCatName}
              onChange={(e) => {
                setNewCatName(e.target.value);
                if (isLandCategoryName(e.target.value)) {
                  setNewCatDepreciable(false);
                }
              }}
              placeholder="Contoh: Alat Berat / Mesin Produksi"
              className="w-full px-3 py-2 border border-slate-200 rounded-lg"
            />
          </div>

          <div>
            <label className="inline-flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={newCatDepreciable}
                onChange={(e) => setNewCatDepreciable(e.target.checked)}
                className="rounded border-slate-300 text-blue-700"
              />
              <span className="font-medium text-slate-700">
                Aset dalam kategori ini disusutkan secara default
              </span>
            </label>
          </div>

          {newCatDepreciable && (
            <div>
              <label className="block font-medium text-slate-700 mb-1">
                Masa Pakai Default (Tahun)
              </label>
              <input
                type="number"
                min={1}
                max={100}
                value={newCatUsefulLife}
                onChange={(e) => setNewCatUsefulLife(e.target.value)}
                className="w-full px-3 py-2 border border-slate-200 rounded-lg"
              />
            </div>
          )}

          <div>
            <label className="block font-medium text-slate-700 mb-1">Keterangan</label>
            <input
              type="text"
              value={newCatDesc}
              onChange={(e) => setNewCatDesc(e.target.value)}
              placeholder="Deskripsi singkat kategori..."
              className="w-full px-3 py-2 border border-slate-200 rounded-lg"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setCatModalOpen(false)}
              className="px-4 py-2 font-medium text-slate-700 border border-slate-200 rounded-lg"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingCat}
              className="px-4 py-2 font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
            >
              {savingCat ? 'Menyimpan...' : 'Simpan Kategori'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ======================================================================
          ADMIN DEPRECIATION SETTINGS MODAL
          ====================================================================== */}
      <Modal
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        title="Pengaturan Penyusutan Aset"
        subtitle="Konfigurasi metode kalkulasi penyusutan, basis periode waktu, dan perlakuan default aset Tanah."
        size="md"
      >
        <form onSubmit={handleSaveSettings} className="space-y-4 text-xs">
          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Metode Penyusutan Default
            </label>
            <select
              value={settingsMethod}
              onChange={(e) =>
                setSettingsMethod(
                  e.target.value === 'DECLINING_BALANCE'
                    ? 'DECLINING_BALANCE'
                    : 'STRAIGHT_LINE'
                )
              }
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
            >
              <option value="STRAIGHT_LINE">
                Garis Lurus (Straight Line Depreciation)
              </option>
              <option value="DECLINING_BALANCE">
                Saldo Menurun Ganda (Double Declining Balance)
              </option>
            </select>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Basis Perhitungan Waktu Penyusutan
            </label>
            <select
              value={settingsTimeBasis}
              onChange={(e) =>
                setSettingsTimeBasis(e.target.value === 'DAILY' ? 'DAILY' : 'MONTHLY')
              }
              className="w-full px-3 py-2 border border-slate-200 rounded-lg bg-white"
            >
              <option value="MONTHLY">Bulanan (Monthly Time-Based Calculation)</option>
              <option value="DAILY">Harian (Daily Time-Based Calculation)</option>
            </select>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">
              Estimasi Nilai Residu Default (% dari Harga Pembelian)
            </label>
            <input
              type="number"
              min={0}
              max={90}
              value={settingsResidualPct}
              onChange={(e) => setSettingsResidualPct(e.target.value)}
              className="w-full px-3 py-2 border border-slate-200 rounded-lg tabular-nums"
            />
          </div>

          <div className="p-3 rounded-lg bg-slate-50 border border-slate-200">
            <label className="inline-flex items-start gap-2.5 cursor-pointer">
              <input
                type="checkbox"
                checked={settingsLandNonDep}
                onChange={(e) => setSettingsLandNonDep(e.target.checked)}
                className="mt-0.5 rounded border-slate-300 text-blue-700"
              />
              <div>
                <span className="font-semibold text-slate-800 block">
                  Aset Tanah Tidak Disusutkan Secara Default
                </span>
                <span className="text-[11px] text-slate-500">
                  Jika diaktifkan, setiap aset berkategori Tanah otomatis berstatus &quot;Tidak Disusutkan&quot; kecuali diubah secara eksplisit oleh Admin.
                </span>
              </div>
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
            <button
              type="button"
              onClick={() => setSettingsOpen(false)}
              className="px-4 py-2 font-medium text-slate-700 border border-slate-200 rounded-lg"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={savingSettings}
              className="px-4 py-2 font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg"
            >
              {savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}
            </button>
          </div>
        </form>
      </Modal>

      {/* ======================================================================
          DELETE / HISTORICAL PROTECTION ARCHIVE CONFIRMATION DIALOG
          ====================================================================== */}
      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={
          deleteBlockedWithArchiveOption
            ? 'Aset Memiliki Catatan Riwayat — Arsipkan Aset?'
            : 'Hapus Data Aset Tetap?'
        }
        message={
          deleteTarget
            ? deleteBlockedWithArchiveOption
              ? `Aset "${deleteTarget.name}" (${deleteTarget.code}) memiliki catatan riwayat historis sehingga tidak dapat dihapus permanen. Apakah Anda ingin mengarsipkan (menonaktifkan) aset ini agar catatan historis tetap terjaga?`
              : `Apakah Anda yakin ingin menghapus aset "${deleteTarget.name}" (${deleteTarget.code})? Tindakan ini tidak dapat dibatalkan.`
            : ''
        }
        confirmLabel={
          deleteBlockedWithArchiveOption ? 'Arsipkan Aset' : 'Ya, Hapus Aset'
        }
        variant={deleteBlockedWithArchiveOption ? 'warning' : 'danger'}
        loading={deleting}
        onConfirm={handleConfirmDeleteOrArchive}
        onCancel={() => {
          setDeleteTarget(null);
          setDeleteBlockedWithArchiveOption(false);
        }}
      />
    </div>
  );
}
