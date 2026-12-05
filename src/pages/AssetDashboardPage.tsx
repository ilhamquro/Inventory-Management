import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  ArrowRightLeft,
  Boxes,
  Calculator,
  ChevronLeft,
  ChevronRight,
  Layers,
  MapPin,
  Search,
  TrendingUp,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import {
  formatCurrencyIDR,
  formatDateID,
  formatDateTimeID,
  formatLeafLocationName,
  formatNumberID,
} from '../shared/inventoryRules';
import type {
  AssetLocation,
  AssetLocationHistoryRecord,
  AssetSummaryCards,
  AuthUser,
  FixedAsset,
  LocationIconKey,
} from '../shared/types';
import { LocationIcon } from '../components/LocationIcon';
import { Modal } from '../components/ui/CommonUI';
import type { NavPageKey } from '../components/LayoutShell';

interface AssetDashboardPageProps {
  user: AuthUser;
  refreshKey: number;
  onNavigateToAssets: (options?: {
    locationFilter?: string;
    openDetailAssetId?: number;
    openCreateModal?: boolean;
  }) => void;
  onNavigatePage?: (page: NavPageKey) => void;
  onDataChanged: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

function useAnimatedValue(targetValue: number, durationMs = 750): number {
  const [displayValue, setDisplayValue] = useState<number>(0);
  const previousValueRef = useRef<number>(0);

  useEffect(() => {
    const safeTarget = Number.isFinite(targetValue) ? targetValue : 0;
    const startValue = previousValueRef.current;

    if (startValue === safeTarget) {
      setDisplayValue(safeTarget);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      const eased = 1 - Math.pow(1 - progress, 4);
      const current = startValue + (safeTarget - startValue) * eased;

      if (progress < 1) {
        setDisplayValue(current);
        rafId = requestAnimationFrame(step);
      } else {
        previousValueRef.current = safeTarget;
        setDisplayValue(safeTarget);
      }
    };

    rafId = requestAnimationFrame(step);
    return () => {
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [targetValue, durationMs]);

  return displayValue;
}

function AnimatedCount({
  value,
  formatter = 'number',
  prefix = '',
  suffix = '',
  durationMs = 750,
}: {
  value: number;
  formatter?: 'number' | 'currency';
  prefix?: string;
  suffix?: string;
  durationMs?: number;
}) {
  const animated = useAnimatedValue(value, durationMs);
  const rounded = Math.round(animated);
  const formatted =
    formatter === 'currency' ? formatCurrencyIDR(rounded) : formatNumberID(rounded);

  return (
    <span className="tabular-nums">
      {prefix}
      {formatted}
      {suffix}
    </span>
  );
}

interface CompactLocationCard {
  key: string;
  name: string;
  displayLeafName: string;
  fullPath: string;
  iconKey?: LocationIconKey;
  assetCount: number;
}

const LOCATIONS_PER_PAGE = 12;

export function AssetDashboardPage({
  user,
  refreshKey,
  onNavigateToAssets,
  onNavigatePage,
  onToast,
}: AssetDashboardPageProps) {
  const [loading, setLoading] = useState(true);
  const [assets, setAssets] = useState<FixedAsset[]>([]);
  const [assetLocations, setAssetLocations] = useState<AssetLocation[]>([]);
  const [locationHistories, setLocationHistories] = useState<AssetLocationHistoryRecord[]>([]);
  const [summary, setSummary] = useState<AssetSummaryCards>({
    totalAssets: 0,
    totalPurchaseValue: 0,
    totalCurrentBookValue: 0,
    totalAccumulatedDepreciation: 0,
    underDepreciationCount: 0,
    fullyDepreciatedCount: 0,
    nonDepreciableCount: 0,
  });
  const [locationSearch, setLocationSearch] = useState('');
  const [locationPage, setLocationPage] = useState(1);
  const [selectedLocationCard, setSelectedLocationCard] = useState<CompactLocationCard | null>(
    null
  );

  const loadDashboardAssets = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{
        items: FixedAsset[];
        allActiveAssets?: FixedAsset[];
        locationHistories?: AssetLocationHistoryRecord[];
        assetLocations?: AssetLocation[];
        summary: AssetSummaryCards;
      }>('/api/assets?page=1&pageSize=200');

      const activeList = res.allActiveAssets || res.items || [];
      setAssets(activeList);
      setSummary(res.summary);
      setLocationHistories(res.locationHistories || []);
      setAssetLocations(res.assetLocations || []);
    } catch (err) {
      onToast(
        'error',
        err instanceof Error ? err.message : 'Gagal memuat data Dashboard Asset.'
      );
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadDashboardAssets();
  }, [loadDashboardAssets, refreshKey]);

  const locationCards = useMemo<CompactLocationCard[]>(() => {
    const cardsMap = new Map<string, CompactLocationCard>();

    for (const loc of assetLocations) {
      const key = loc.fullPath.trim().toLowerCase();
      if (!key) continue;
      cardsMap.set(key, {
        key,
        name: loc.name,
        displayLeafName: formatLeafLocationName(loc.fullPath || loc.name, 10),
        fullPath: loc.fullPath,
        iconKey: loc.iconKey,
        assetCount: loc.totalAssetCount,
      });
    }

    for (const a of assets) {
      const locStr = (a.location || '').trim();
      if (!locStr) continue;
      const key = locStr.toLowerCase();
      if (!cardsMap.has(key)) {
        const count = assets.filter(
          (x) => (x.location || '').trim().toLowerCase() === key
        ).length;
        cardsMap.set(key, {
          key,
          name: locStr,
          displayLeafName: formatLeafLocationName(locStr, 10),
          fullPath: locStr,
          assetCount: count,
        });
      }
    }

    return Array.from(cardsMap.values()).sort(
      (a, b) => b.assetCount - a.assetCount || a.fullPath.localeCompare(b.fullPath, 'id')
    );
  }, [assetLocations, assets]);

  const filteredLocationCards = useMemo(() => {
    const q = locationSearch.trim().toLowerCase();
    if (!q) return locationCards;
    return locationCards.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.displayLeafName.toLowerCase().includes(q) ||
        c.fullPath.toLowerCase().includes(q)
    );
  }, [locationCards, locationSearch]);

  useEffect(() => {
    setLocationPage(1);
  }, [locationSearch]);

  const totalLocationPages = Math.max(
    1,
    Math.ceil(filteredLocationCards.length / LOCATIONS_PER_PAGE)
  );
  const safeLocationPage = Math.min(locationPage, totalLocationPages);

  const paginatedLocationCards = useMemo(() => {
    const start = (safeLocationPage - 1) * LOCATIONS_PER_PAGE;
    return filteredLocationCards.slice(start, start + LOCATIONS_PER_PAGE);
  }, [filteredLocationCards, safeLocationPage]);

  const pageNumbers = useMemo(() => {
    const pages: Array<number | 'ellipsis'> = [];
    if (totalLocationPages <= 7) {
      for (let i = 1; i <= totalLocationPages; i++) pages.push(i);
    } else {
      pages.push(1);
      if (safeLocationPage > 3) pages.push('ellipsis');
      const start = Math.max(2, safeLocationPage - 1);
      const end = Math.min(totalLocationPages - 1, safeLocationPage + 1);
      for (let i = start; i <= end; i++) pages.push(i);
      if (safeLocationPage < totalLocationPages - 2) pages.push('ellipsis');
      pages.push(totalLocationPages);
    }
    return pages;
  }, [totalLocationPages, safeLocationPage]);

  const selectedLocationAssets = useMemo(() => {
    if (!selectedLocationCard) return [];
    const fpLower = selectedLocationCard.fullPath.trim().toLowerCase();
    const nmLower = selectedLocationCard.name.trim().toLowerCase();
    return assets.filter((a) => {
      const aLoc = (a.location || '').trim().toLowerCase();
      return (
        aLoc === fpLower ||
        aLoc === nmLower ||
        aLoc.startsWith(`${fpLower} - `)
      );
    });
  }, [selectedLocationCard, assets]);

  const greetingName = useMemo(() => {
    const raw = (user?.fullName || user?.username || 'Admin').trim();
    return raw.split(/\s+/)[0] || 'Admin';
  }, [user]);

  const now = new Date();
  const nowDateLabel = now.toLocaleDateString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
  const nowTimeLabel = `${now.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
  })} WIB`;

  return (
    <div className="space-y-5" data-testid="asset-dashboard-page">
      {/* 1. GREETING HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h2 className="text-2xl sm:text-[26px] font-extrabold text-slate-900 tracking-tight">
            Dashboard Asset, {greetingName}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Ringkasan nilai aset tetap, sebaran lokasi penempatan, dan aktivitas perpindahan barang Anda.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="font-medium text-slate-600">{nowDateLabel}</span>
          <span className="font-semibold text-emerald-600">
            Last Updated {nowTimeLabel}
          </span>
        </div>
      </div>

      {/* 2. 4 KARTU METRIK UTAMA */}
      <section aria-label="Insight Asset">
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#0D59F2]" />
            <h3 className="text-sm font-bold text-slate-900">Ringkasan Asset</h3>
          </div>
          <button
            type="button"
            onClick={() => onNavigateToAssets()}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#0D59F2] transition-colors"
          >
            <span>Lihat Data Asset</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* Card 1: Total Asset */}
          <button
            type="button"
            data-testid="kpi-total-asset"
            onClick={() => onNavigateToAssets()}
            className="text-left bg-white border border-slate-200/80 rounded-2xl p-4 hover:border-[#0D59F2]/40 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Total Asset</span>
              <Boxes className="w-4 h-4 text-slate-400 shrink-0" />
            </div>
            <p className="mt-2 text-xl font-extrabold text-slate-900 tracking-tight tabular-nums">
              <AnimatedCount value={summary.totalAssets} suffix=" Asset" />
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              {summary.underDepreciationCount} dalam penyusutan
            </p>
          </button>

          {/* Card 2: Total Nilai Asset Saat Ini */}
          <button
            type="button"
            data-testid="kpi-total-current-value"
            onClick={() => onNavigateToAssets()}
            className="text-left bg-white border border-slate-200/80 rounded-2xl p-4 hover:border-[#0D59F2]/40 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Total Nilai Asset Saat Ini</span>
              <Calculator className="w-4 h-4 text-emerald-600 shrink-0" />
            </div>
            <p className="mt-2 text-xl font-extrabold text-emerald-700 tracking-tight tabular-nums truncate">
              <AnimatedCount value={summary.totalCurrentBookValue} formatter="currency" />
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Penyusutan: {formatCurrencyIDR(summary.totalAccumulatedDepreciation)}
            </p>
          </button>

          {/* Card 3: Total Nilai Pembelian */}
          <button
            type="button"
            data-testid="kpi-total-purchase-value"
            onClick={() => onNavigateToAssets()}
            className="text-left bg-white border border-slate-200/80 rounded-2xl p-4 hover:border-[#0D59F2]/40 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Total Nilai Pembelian</span>
              <Layers className="w-4 h-4 text-slate-400 shrink-0" />
            </div>
            <p className="mt-2 text-xl font-extrabold text-slate-900 tracking-tight tabular-nums truncate">
              <AnimatedCount value={summary.totalPurchaseValue} formatter="currency" />
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Akumulasi harga beli seluruh asset
            </p>
          </button>

          {/* Card 4: Total Lokasi */}
          <button
            type="button"
            data-testid="kpi-total-locations"
            onClick={() => (onNavigatePage ? onNavigatePage('asset-locations') : onNavigateToAssets())}
            className="text-left bg-white border border-slate-200/80 rounded-2xl p-4 hover:border-[#0D59F2]/40 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Total Lokasi</span>
              <MapPin className="w-4 h-4 text-[#0D59F2] shrink-0" />
            </div>
            <p className="mt-2 text-xl font-extrabold text-slate-900 tracking-tight tabular-nums">
              <AnimatedCount value={locationCards.length} suffix=" Lokasi" />
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              <AnimatedCount value={locationHistories.length} /> riwayat perpindahan tercatat
            </p>
          </button>
        </div>
      </section>

      {/* 3. LOKASI ASSET — Max 12 per halaman, nama lokasi pakai lokasi terakhir, klik buka pop up */}
      <section className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <MapPin className="w-4 h-4 text-[#0D59F2]" />
            <h3 className="text-sm font-bold text-slate-900">Lokasi Asset</h3>
          </div>

          <div className="flex items-center gap-2">
            <div className="relative w-full sm:w-60">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={locationSearch}
                onChange={(e) => setLocationSearch(e.target.value)}
                placeholder="Cari lokasi asset..."
                aria-label="Cari lokasi asset"
                className="w-full pl-8 pr-3 py-1.5 text-xs border border-slate-200 rounded-xl focus:outline-none focus:border-[#0D59F2]"
              />
            </div>
            {onNavigatePage && (
              <button
                type="button"
                onClick={() => onNavigatePage('asset-locations')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D59F2] hover:underline shrink-0"
              >
                <span>Kelola Lokasi</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-20 rounded-2xl border border-slate-200/80 bg-slate-50 animate-pulse p-4"
              />
            ))}
          </div>
        ) : filteredLocationCards.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-6 text-center">
            <p className="text-xs font-semibold text-slate-600">
              {locationSearch.trim()
                ? 'Lokasi asset tidak ditemukan.'
                : 'Belum ada lokasi asset yang terdaftar.'}
            </p>
          </div>
        ) : (
          <>
            <div
              className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 gap-3.5"
              data-testid="asset-location-cards-grid"
            >
              {paginatedLocationCards.map((loc) => (
                <button
                  key={loc.key}
                  type="button"
                  data-testid="asset-location-card"
                  onClick={() => setSelectedLocationCard(loc)}
                  className="text-left bg-white border border-slate-200/80 hover:border-[#0D59F2]/50 rounded-2xl p-4 flex items-center gap-3.5 transition-all hover:bg-slate-50/60"
                >
                  <div className="w-11 h-11 rounded-2xl bg-[#EBF2FF] text-[#0D59F2] flex items-center justify-center shrink-0">
                    <LocationIcon
                      iconKey={loc.iconKey}
                      locationName={loc.fullPath}
                      className="w-5 h-5"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p
                      className="text-sm font-bold text-slate-900 truncate"
                      title={loc.fullPath}
                    >
                      {loc.displayLeafName}
                    </p>
                    <p className="text-xs font-semibold text-slate-500 mt-0.5">
                      <AnimatedCount value={loc.assetCount} /> Asset
                    </p>
                  </div>
                </button>
              ))}
            </div>

            {/* Pagination: 1, 2, 3, ... Next */}
            {filteredLocationCards.length > LOCATIONS_PER_PAGE && (
              <div
                className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-slate-100"
                data-testid="asset-location-pagination"
              >
                <p className="text-[11px] text-slate-500">
                  Menampilkan{' '}
                  <strong className="text-slate-700">
                    {(safeLocationPage - 1) * LOCATIONS_PER_PAGE + 1}–
                    {Math.min(
                      safeLocationPage * LOCATIONS_PER_PAGE,
                      filteredLocationCards.length
                    )}
                  </strong>{' '}
                  dari <strong className="text-slate-700">{filteredLocationCards.length}</strong>{' '}
                  lokasi
                </p>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={safeLocationPage <= 1}
                    onClick={() => setLocationPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    <span>Prev</span>
                  </button>

                  {pageNumbers.map((pg, idx) =>
                    pg === 'ellipsis' ? (
                      <span
                        key={`ellipsis-${idx}`}
                        className="px-2 py-1 text-xs font-semibold text-slate-400"
                      >
                        ...
                      </span>
                    ) : (
                      <button
                        key={pg}
                        type="button"
                        onClick={() => setLocationPage(pg)}
                        className={`min-w-[30px] h-7 px-2 rounded-lg text-xs font-bold transition-colors ${
                          safeLocationPage === pg
                            ? 'bg-[#0D59F2] text-white'
                            : 'border border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {pg}
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    disabled={safeLocationPage >= totalLocationPages}
                    onClick={() =>
                      setLocationPage((p) => Math.min(totalLocationPages, p + 1))
                    }
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <span>Next</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      {/* 4. RIWAYAT PERPINDAHAN BARANG TERBARU */}
      <section className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <ArrowRightLeft className="w-4 h-4 text-[#0D59F2]" />
            <h3 className="text-sm font-bold text-slate-900">
              Perpindahan Barang Terbaru
            </h3>
          </div>

          {onNavigatePage && (
            <button
              type="button"
              onClick={() => onNavigatePage('asset-movements')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D59F2] hover:underline"
            >
              <span>Buka Modul Perpindahan</span>
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        {locationHistories.length === 0 ? (
          <div className="p-4 rounded-xl bg-slate-50 border border-slate-200/70 text-center text-xs text-slate-500">
            Belum ada riwayat perpindahan lokasi barang.
          </div>
        ) : (
          <div className="divide-y divide-slate-100">
            {locationHistories.slice(0, 5).map((item) => (
              <div
                key={item.id}
                className="py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <span className="font-mono text-[11px] font-bold text-[#0D59F2] bg-[#EBF2FF] px-2 py-0.5 rounded-md">
                    {item.assetCode}
                  </span>
                  <span className="font-bold text-slate-900">{item.assetName}</span>
                  <span className="text-slate-400">·</span>
                  <span className="text-slate-600">{formatLeafLocationName(item.previousLocation, 10)}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
                  <span className="font-semibold text-emerald-700">
                    {formatLeafLocationName(item.newLocation, 10)}
                  </span>
                  {item.status === 'DRAFT' && (
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                      Draft
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-slate-400 tabular-nums shrink-0">
                  {formatDateTimeID(item.createdAt)}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* POP-UP DAFTAR ASSET DI LOKASI */}
      <Modal
        open={Boolean(selectedLocationCard)}
        onClose={() => setSelectedLocationCard(null)}
        title={
          selectedLocationCard
            ? `Data Asset di Lokasi: ${selectedLocationCard.displayLeafName}`
            : 'Data Asset di Lokasi'
        }
        size="lg"
      >
        {selectedLocationCard && (
          <div className="space-y-4 text-xs" data-testid="location-assets-popup">
            <div className="p-3.5 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-[#EBF2FF] text-[#0D59F2] flex items-center justify-center shrink-0">
                  <LocationIcon
                    iconKey={selectedLocationCard.iconKey}
                    locationName={selectedLocationCard.fullPath}
                    className="w-5 h-5"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-sm font-bold text-slate-900 truncate">
                    {selectedLocationCard.displayLeafName}
                  </p>
                  <p className="text-[11px] text-slate-500 truncate">
                    {selectedLocationCard.fullPath}
                  </p>
                </div>
              </div>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EBF2FF] text-[#0D59F2] font-bold text-xs shrink-0">
                <Boxes className="w-3.5 h-3.5" />
                {selectedLocationAssets.length} Asset
              </span>
            </div>

            {selectedLocationAssets.length === 0 ? (
              <div className="p-8 rounded-xl border border-dashed border-slate-200 text-center text-slate-500">
                Belum ada data asset yang ditempatkan di lokasi{' '}
                <strong className="text-slate-700">{selectedLocationCard.displayLeafName}</strong>.
              </div>
            ) : (
              <div className="overflow-x-auto border border-slate-200/80 rounded-xl">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] font-bold uppercase text-slate-500">
                      <th className="py-2.5 px-3">Kode Aset</th>
                      <th className="py-2.5 px-3">Nama Aset</th>
                      <th className="py-2.5 px-3">Kategori</th>
                      <th className="py-2.5 px-3">Tgl Pembelian</th>
                      <th className="py-2.5 px-3 text-right">Nilai Saat Ini</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {selectedLocationAssets.map((asset) => (
                      <tr key={asset.id} className="hover:bg-slate-50/70">
                        <td className="py-2.5 px-3 font-mono font-bold text-[#0D59F2]">
                          {asset.code}
                        </td>
                        <td className="py-2.5 px-3 font-semibold text-slate-900">
                          {asset.name}
                        </td>
                        <td className="py-2.5 px-3 text-slate-600">{asset.categoryName}</td>
                        <td className="py-2.5 px-3 text-slate-600">
                          {formatDateID(asset.purchaseDate)}
                        </td>
                        <td className="py-2.5 px-3 text-right font-bold text-emerald-700 tabular-nums">
                          {formatCurrencyIDR(asset.currentBookValue)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="flex items-center justify-end pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSelectedLocationCard(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-slate-100 text-slate-700 hover:bg-slate-200 transition-colors"
              >
                Tutup
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
