import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  Calendar,
  ChevronRight,
  Lightbulb,
  Loader2,
  Package,
  PackageCheck,
  PackageX,
  Plus,
  ShoppingCart,
  Trash2,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest, ApiError } from '../lib/api';
import {
  calculateRestockNeeded,
  formatCurrencyIDR,
  formatDateID,
  formatDateTimeID,
  formatNumberID,
  formatRestockRecommendation,
} from '../shared/inventoryRules';
import type { AuthUser, DashboardSummary, InventoryItem, MonthlyRecapEntry, Purchase } from '../shared/types';
import type { NavPageKey } from '../components/LayoutShell';
import { Modal, StockStatusTag } from '../components/ui/CommonUI';

interface DashboardPageProps {
  user?: AuthUser;
  onNavigate: (page: NavPageKey) => void;
  onInspectItem: (itemId: number) => void;
  onCreatePurchaseFromRestock?: (items: Array<{ itemId: number; quantity: number }>) => void;
  refreshKey: number;
}

const FULL_MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

const SHORT_MONTH_NAMES = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

function formatMonthYearFull(ym: string): string {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym;
  const [yr, mo] = ym.split('-');
  const idx = Math.max(0, Math.min(11, Number(mo) - 1));
  return `${FULL_MONTH_NAMES[idx]} ${yr}`;
}

function formatMonthYearShort(ym: string): string {
  if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym;
  const [yr, mo] = ym.split('-');
  const idx = Math.max(0, Math.min(11, Number(mo) - 1));
  return `${SHORT_MONTH_NAMES[idx]} ${yr}`;
}

/**
 * Hook animasi angka (count-up / count-change) yang mulus menggunakan requestAnimationFrame.
 * Saat angka berubah (misal dari 0 ke nilai baru atau saat berganti periode bulan),
 * angka bertransisi halus dengan kurva easeOutQuart.
 */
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

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (prefersReducedMotion || durationMs <= 0) {
      previousValueRef.current = safeTarget;
      setDisplayValue(safeTarget);
      return;
    }

    let rafId = 0;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / durationMs);
      // easeOutQuart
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

/**
 * Pure SVG Donut Chart dengan animasi pergerakan arc & counter saat status stok berubah
 * atau saat pengguna mengganti filter kategori.
 */
function AnimatedStatusDonutChart({
  healthyValue,
  warningValue,
  outValue,
  totalLabel,
  totalNumericValue,
}: {
  healthyValue: number;
  warningValue: number;
  outValue: number;
  totalLabel: string;
  totalNumericValue: number;
}) {
  const size = 164;
  const center = 82;
  const radius = 58;
  const strokeWidth = 16;
  const circumference = 2 * Math.PI * radius;

  const animHealthy = useAnimatedValue(healthyValue, 800);
  const animWarning = useAnimatedValue(warningValue, 800);
  const animOut = useAnimatedValue(outValue, 800);

  const slices = [
    { name: 'Healthy', label: 'Healthy', value: Math.max(0, animHealthy), raw: healthyValue, color: '#16A34A' },
    { name: 'Warning', label: 'Warning', value: Math.max(0, animWarning), raw: warningValue, color: '#F59E0B' },
    { name: 'Out of Stock', label: 'Out of Stock', value: Math.max(0, animOut), raw: outValue, color: '#EF4444' },
  ];

  const positiveSlices = slices.filter((s) => s.value > 0.001);
  const sumValues = positiveSlices.reduce((acc, s) => acc + s.value, 0);

  let accumulatedFraction = 0;

  return (
    <div className="relative w-36 h-36 sm:w-40 sm:h-40 shrink-0 mx-auto select-none">
      <svg
        viewBox={`0 0 ${size} ${size}`}
        className="w-full h-full overflow-visible"
        role="img"
        aria-label="Diagram Status Stok Barang"
      >
        {/* Track lingkaran dasar */}
        <circle
          cx={center}
          cy={center}
          r={radius}
          fill="none"
          stroke="#F1F5F9"
          strokeWidth={strokeWidth}
        />

        {sumValues > 0 &&
          positiveSlices.map((slice) => {
            const fraction = slice.value / sumValues;
            const gap = positiveSlices.length > 1 ? 3.5 : 0;
            const dashLength = Math.max(0, fraction * circumference - gap);
            const dashOffset = -accumulatedFraction * circumference;
            accumulatedFraction += fraction;

            return (
              <circle
                key={slice.name}
                cx={center}
                cy={center}
                r={radius}
                fill="none"
                stroke={slice.color}
                strokeWidth={strokeWidth}
                strokeDasharray={`${dashLength} ${circumference}`}
                strokeDashoffset={dashOffset}
                strokeLinecap="round"
                transform={`rotate(-90 ${center} ${center})`}
              >
                <title>{`${slice.label}: ${formatNumberID(slice.raw)}`}</title>
              </circle>
            );
          })}
      </svg>

      <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none px-4 text-center">
        <span className="text-[11px] text-slate-400 font-medium leading-tight">
          {totalLabel}
        </span>
        <span className="text-xl font-extrabold text-slate-900 tabular-nums leading-tight mt-0.5">
          <AnimatedCount value={totalNumericValue} durationMs={800} />
        </span>
      </div>
    </div>
  );
}

export function DashboardPage({
  user,
  onNavigate,
  onInspectItem,
  refreshKey,
}: DashboardPageProps) {
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [chartMode, setChartMode] = useState<'monthly' | 'category'>('monthly');
  const [historyTab, setHistoryTab] = useState<'all' | 'stock' | 'purchase'>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedRecapMonth, setSelectedRecapMonth] = useState<string>(() =>
    new Date().toISOString().slice(0, 7)
  );

  // Draft Belanja Bulanan Modal State directly on Dashboard
  const [draftModalOpen, setDraftModalOpen] = useState(false);
  const [draftDate, setDraftDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [draftSupplier, setDraftSupplier] = useState('');
  const [draftDesc, setDraftDesc] = useState('Restock barang di bawah batas stok minimal');
  const [draftLines, setDraftLines] = useState<Array<{ itemId: string; quantity: string }>>([]);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [draftSuccess, setDraftSuccess] = useState<string | null>(null);
  const [draftSaving, setDraftSaving] = useState(false);
  const [allCatalogItems, setAllCatalogItems] = useState<InventoryItem[]>([]);

  const loadDashboard = useCallback(() => {
    setLoading(true);
    setError(null);
    apiRequest<DashboardSummary>('/api/dashboard')
      .then((res) => {
        setData(res);
        if (res.monthlyRecaps && res.monthlyRecaps.length > 0) {
          const currentYm = new Date().toISOString().slice(0, 7);
          const hasCurrent = res.monthlyRecaps.some((m) => m.month === currentYm);
          setSelectedRecapMonth(hasCurrent ? currentYm : res.monthlyRecaps[0].month);
        }
      })
      .catch((err) => {
        setError(err instanceof ApiError ? err.message : 'Gagal memuat ringkasan dashboard.');
      })
      .finally(() => {
        setLoading(false);
      });
  }, []);

  useEffect(() => {
    loadDashboard();
    apiRequest<{ data: InventoryItem[] }>('/api/items', { query: { pageSize: 100 } })
      .then((res) => setAllCatalogItems(res.data))
      .catch(() => {});
  }, [refreshKey, loadDashboard]);

  const greetingName = useMemo(() => {
    if (!user?.fullName) return 'Admin';
    return user.fullName.split(' ')[0];
  }, [user]);

  const nowDateLabel = useMemo(() => {
    try {
      const parts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
      return formatDateID(parts);
    } catch {
      return formatDateID(new Date().toISOString().slice(0, 10));
    }
  }, []);

  const nowTimeLabel = useMemo(() => {
    try {
      const formatted = new Intl.DateTimeFormat('id-ID', {
        timeZone: 'Asia/Jakarta',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      })
        .format(new Date())
        .replace('.', ':');
      return `${formatted} WIB`;
    } catch {
      const d = new Date();
      const hh = String(d.getHours()).padStart(2, '0');
      const mm = String(d.getMinutes()).padStart(2, '0');
      return `${hh}:${mm} WIB`;
    }
  }, [refreshKey]);

  if (loading) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="h-16 bg-white border border-slate-200/80 rounded-2xl p-4" />
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="h-24 bg-white border border-slate-200/80 rounded-2xl" />
          <div className="h-24 bg-white border border-slate-200/80 rounded-2xl" />
          <div className="h-24 bg-white border border-slate-200/80 rounded-2xl" />
          <div className="h-24 bg-white border border-slate-200/80 rounded-2xl" />
        </div>
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <div className="xl:col-span-8 space-y-5">
            <div className="h-64 bg-white border border-slate-200/80 rounded-2xl" />
            <div className="h-64 bg-white border border-slate-200/80 rounded-2xl" />
          </div>
          <div className="xl:col-span-4 space-y-5">
            <div className="h-72 bg-white border border-slate-200/80 rounded-2xl" />
            <div className="h-64 bg-white border border-slate-200/80 rounded-2xl" />
          </div>
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="bg-white border border-red-200 rounded-2xl p-6 text-sm text-red-700">
        {error || 'Data dashboard tidak tersedia.'}
      </div>
    );
  }

  const allItemsStatus = data.allItemsStatus ?? data.lowStockItems ?? [];

  // Filter items by selectedCategory for the Status Stok Barang chart so changing category animates the diagram
  const categoryFilteredItems =
    selectedCategory === 'ALL'
      ? allItemsStatus
      : allItemsStatus.filter((item) => item.categoryName === selectedCategory);

  const healthyCount =
    selectedCategory === 'ALL'
      ? data.cards.healthyStockCount ??
        Math.max(
          0,
          data.cards.totalItemTypes - data.cards.lowStockCount - data.cards.outOfStockCount
        )
      : categoryFilteredItems.filter((i) => i.stockStatus === 'Healthy').length;

  const warningCount =
    selectedCategory === 'ALL'
      ? data.cards.lowStockCount
      : categoryFilteredItems.filter((i) => i.stockStatus === 'Warning').length;

  const outCount =
    selectedCategory === 'ALL'
      ? data.cards.outOfStockCount
      : categoryFilteredItems.filter((i) => i.stockStatus === 'Out of Stock').length;

  const totalStatusItems = Math.max(1, healthyCount + warningCount + outCount);
  const healthyPct = healthyCount > 0 ? Math.round((healthyCount / totalStatusItems) * 100) : 0;
  const warningPct = warningCount > 0 ? Math.round((warningCount / totalStatusItems) * 100) : 0;
  const outPct = outCount > 0 ? Math.round((outCount / totalStatusItems) * 100) : 0;

  const totalPurchaseAmount = data.cards.totalPurchaseAmount ?? 0;
  const confirmedPurchaseCount = data.cards.confirmedPurchaseCount ?? 0;

  const monthlyRecaps: MonthlyRecapEntry[] = data.monthlyRecaps ?? [];
  const activeMonthRecap: MonthlyRecapEntry =
    monthlyRecaps.find((m) => m.month === selectedRecapMonth) ?? {
      month: selectedRecapMonth,
      label: formatMonthYearShort(selectedRecapMonth),
      FullMonthLabel: formatMonthYearFull(selectedRecapMonth),
      stockIn: 0,
      stockInTransactionCount: 0,
      stockOut: 0,
      stockOutTransactionCount: 0,
      purchaseTotalAmount: 0,
      purchaseCount: 0,
    };

  const restockRecommendations = allItemsStatus
    .map((item) => ({
      item,
      restockNeeded: calculateRestockNeeded(item.currentStock, item.minimumStock),
      recommendationText: formatRestockRecommendation({
        name: item.name,
        currentStock: item.currentStock,
        minimumStock: item.minimumStock,
        unit: item.unit,
      }),
    }))
    .filter((entry) => entry.restockNeeded > 0);

  const displayedTotalStockNumeric =
    selectedCategory === 'ALL'
      ? data.cards.totalStockOverall
      : data.categoryDistribution.find((c) => c.categoryName === selectedCategory)?.totalStock ?? 0;

  const filteredActivities = data.recentActivities.filter((act) => {
    if (historyTab === 'all') return true;
    const mod = act.module.toLowerCase();
    if (historyTab === 'stock') {
      return mod.includes('barang') || mod.includes('stock') || mod.includes('stok');
    }
    return mod.includes('aset') || mod.includes('belanja') || mod.includes('pengguna');
  });

  return (
    <div className="space-y-5">
      {/* 1. GREETING HEADER */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h2 className="text-2xl sm:text-[26px] font-extrabold text-slate-900 tracking-tight">
            Welcome Back, {greetingName}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Selamat bertugas, berikut ringkasan operasional inventaris, rekapan bulanan, & status stok barang Anda.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="font-medium text-slate-600">{nowDateLabel}</span>
          <span className="font-semibold text-emerald-600">
            Last Updated {nowTimeLabel}
          </span>
        </div>
      </div>

      {/* 2. BARIS INFO INVENTARIS (RINGKAS SATU BARIS TANPA DAFTAR MENURUN) */}
      <section
        data-testid="restock-recommendations-section"
        className="bg-white border border-slate-200/80 rounded-2xl px-4 py-3"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-full bg-[#0D59F2] text-white flex items-center justify-center shrink-0 shadow-xs">
              <Lightbulb className="w-4 h-4" />
            </div>
            <div className="flex items-center gap-2 flex-wrap min-w-0 text-xs">
              <strong className="font-bold text-slate-900">Info Inventaris</strong>
              <span className="text-slate-300">·</span>
              {restockRecommendations.length === 0 ? (
                <span className="text-slate-500">Tidak ada notifikasi terbaru</span>
              ) : (
                <span className="font-medium text-amber-700">
                  {formatNumberID(restockRecommendations.length)} barang berada di bawah batas stok minimal
                </span>
              )}
            </div>
          </div>

          {restockRecommendations.length > 0 && (
            <button
              type="button"
              data-testid="dashboard-create-purchase-btn"
              onClick={() => {
                setDraftError(null);
                setDraftSuccess(null);
                setDraftDate(new Date().toISOString().slice(0, 10));
                setDraftSupplier('');
                setDraftDesc('Restock barang di bawah batas stok minimal');
                setDraftLines(
                  restockRecommendations.map(({ item, restockNeeded }) => ({
                    itemId: String(item.id),
                    quantity: String(restockNeeded),
                  }))
                );
                setDraftModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-white bg-[#0D59F2] hover:bg-blue-700 rounded-xl shadow-xs transition-colors shrink-0 self-start sm:self-auto"
            >
              <ShoppingCart className="w-3.5 h-3.5" />
              <span>Buat Belanja Bulanan</span>
            </button>
          )}
        </div>
      </section>

      {/* 3. INSIGHT CARDS (4 KARTU METRIK UTAMA DENGAN ANIMASI COUNT ANGKA) */}
      <section aria-label="Insight Inventaris">
        <div className="flex items-center justify-between mb-2.5">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[#0D59F2]" />
            <h3 className="text-sm font-bold text-slate-900">Insight</h3>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('reports')}
            className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#0D59F2] transition-colors"
          >
            <span>Rekap & Ekspor Excel</span>
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
          {/* Card 1: Total Belanja Bulanan */}
          <button
            type="button"
            onClick={() => onNavigate('purchases')}
            className="text-left bg-white border border-slate-200/80 rounded-2xl p-4 hover:border-[#0D59F2]/40 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Total Belanja Bulanan</span>
              <ShoppingCart className="w-4 h-4 text-slate-400 shrink-0" />
            </div>
            <p className="mt-2 text-xl font-extrabold text-slate-900 tracking-tight tabular-nums">
              <AnimatedCount value={totalPurchaseAmount} formatter="currency" />
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              <AnimatedCount value={confirmedPurchaseCount} /> transaksi PO terkonfirmasi
            </p>
          </button>

          {/* Card 2: Stok Gudang */}
          <button
            type="button"
            onClick={() => onNavigate('items')}
            className="text-left bg-white border border-slate-200/80 rounded-2xl p-4 hover:border-[#0D59F2]/40 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Total Stok Gudang</span>
              <Boxes className="w-4 h-4 text-slate-400 shrink-0" />
            </div>
            <p className="mt-2 text-xl font-extrabold text-slate-900 tracking-tight tabular-nums">
              <AnimatedCount value={data.cards.totalStockOverall} suffix=" Unit" />
            </p>
            <p className="mt-1 text-[11px] text-slate-500">
              Dari <AnimatedCount value={data.cards.totalItemTypes} /> jenis barang aktif
            </p>
          </button>

          {/* Card 3: Mutasi Masuk */}
          <button
            type="button"
            onClick={() => onNavigate('stock-in')}
            className="text-left bg-white border border-slate-200/80 rounded-2xl p-4 hover:border-[#0D59F2]/40 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Total Barang Masuk (In)</span>
              <ArrowDownToLine className="w-4 h-4 text-emerald-600 shrink-0" />
            </div>
            <p className="mt-2 text-xl font-extrabold text-emerald-700 tracking-tight tabular-nums">
              <AnimatedCount value={data.cards.totalStockIn} prefix="+" suffix=" Unit" />
            </p>
            <p className="mt-1 text-[11px] text-slate-500">Akumulasi seluruh Stock In</p>
          </button>

          {/* Card 4: Mutasi Keluar */}
          <button
            type="button"
            onClick={() => onNavigate('stock-out')}
            className="text-left bg-white border border-slate-200/80 rounded-2xl p-4 hover:border-[#0D59F2]/40 transition-colors"
          >
            <div className="flex items-center justify-between text-xs text-slate-500">
              <span>Total Barang Keluar (Out)</span>
              <ArrowUpFromLine className="w-4 h-4 text-amber-600 shrink-0" />
            </div>
            <p className="mt-2 text-xl font-extrabold text-amber-700 tracking-tight tabular-nums">
              <AnimatedCount value={data.cards.totalStockOut} prefix="-" suffix=" Unit" />
            </p>
            <p className="mt-1 text-[11px] text-slate-500">Akumulasi seluruh Stock Out</p>
          </button>
        </div>
      </section>

      {/* 4. GRID UTAMA 2 KOLOM: KIRI (REKAPAN BULANAN, GRAFIK, TRANSAKSI) & KANAN (DIAGRAM STATUS, RIWAYAT) */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* KOLOM KIRI (8 KOLOM) */}
        <div className="xl:col-span-8 space-y-5 min-w-0">
          {/* A. REKAPAN BULANAN DENGAN ANIMASI COUNT ANGKA */}
          <section className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <Calendar className="w-4 h-4 text-[#0D59F2] shrink-0" />
                <div>
                  <h3 className="text-sm font-bold text-slate-900">Rekapan Bulanan</h3>
                  <p className="text-xs text-slate-500">
                    Mutasi stok dan realisasi belanja pada periode bulan terpilih
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 self-start sm:self-auto">
                <label
                  htmlFor="dashboard-recap-month"
                  className="text-xs font-medium text-slate-500"
                >
                  Periode:
                </label>
                <input
                  id="dashboard-recap-month"
                  type="month"
                  value={selectedRecapMonth}
                  onChange={(e) => {
                    if (e.target.value) setSelectedRecapMonth(e.target.value);
                  }}
                  aria-label="Pilih bulan rekapan"
                  className="px-2.5 py-1.5 text-xs font-semibold text-slate-800 bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0D59F2]/20 focus:border-[#0D59F2]"
                />
              </div>
            </div>

            {/* 3 Ringkasan Periode Bulan Terpilih (dengan Animasi Count Angka) */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mt-3.5">
              <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5">
                <span className="text-xs font-medium text-slate-500 block">
                  Stock In ({activeMonthRecap.FullMonthLabel})
                </span>
                <p className="mt-1 text-xl font-extrabold font-mono text-emerald-700 tabular-nums">
                  <AnimatedCount value={activeMonthRecap.stockIn} prefix="+" />{' '}
                  <span className="text-xs font-sans font-semibold text-slate-500">Unit</span>
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  <AnimatedCount value={activeMonthRecap.stockInTransactionCount} /> transaksi masuk
                </p>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5">
                <span className="text-xs font-medium text-slate-500 block">
                  Stock Out ({activeMonthRecap.FullMonthLabel})
                </span>
                <p className="mt-1 text-xl font-extrabold font-mono text-amber-700 tabular-nums">
                  <AnimatedCount value={activeMonthRecap.stockOut} prefix="-" />{' '}
                  <span className="text-xs font-sans font-semibold text-slate-500">Unit</span>
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  <AnimatedCount value={activeMonthRecap.stockOutTransactionCount} /> transaksi keluar
                </p>
              </div>

              <div className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5">
                <span className="text-xs font-medium text-slate-500 block">
                  Belanja Habis ({activeMonthRecap.FullMonthLabel})
                </span>
                <p className="mt-1 text-xl font-extrabold font-mono text-slate-900 tabular-nums">
                  <AnimatedCount
                    value={activeMonthRecap.purchaseTotalAmount}
                    formatter="currency"
                  />
                </p>
                <p className="mt-0.5 text-[11px] text-slate-500">
                  <AnimatedCount value={activeMonthRecap.purchaseCount} /> transaksi belanja
                </p>
              </div>
            </div>

            {/* Tabel Perbandingan Antar Bulan yang Rapi */}
            <div className="mt-3.5 overflow-x-auto border border-slate-200/70 rounded-xl">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 font-semibold border-b border-slate-200/70">
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Periode Bulan</th>
                    <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Stock In</th>
                    <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Stock Out</th>
                    <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Belanja Habis</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {monthlyRecaps.slice(0, 4).map((recap) => {
                    const isSelected = recap.month === selectedRecapMonth;
                    return (
                      <tr
                        key={recap.month}
                        onClick={() => setSelectedRecapMonth(recap.month)}
                        className={`cursor-pointer transition-colors ${
                          isSelected ? 'bg-[#EBF2FF]/50 font-semibold' : 'hover:bg-slate-50'
                        }`}
                      >
                        <td className="py-2.5 px-3.5 text-slate-900 whitespace-nowrap">
                          {recap.FullMonthLabel}
                          {isSelected ? (
                            <span className="ml-2 text-[11px] font-semibold text-[#0D59F2]">
                              · Aktif
                            </span>
                          ) : null}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono text-emerald-700 tabular-nums whitespace-nowrap">
                          +{formatNumberID(recap.stockIn)} unit ({recap.stockInTransactionCount}x)
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono text-amber-700 tabular-nums whitespace-nowrap">
                          -{formatNumberID(recap.stockOut)} unit ({recap.stockOutTransactionCount}x)
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono text-slate-900 tabular-nums whitespace-nowrap">
                          {formatCurrencyIDR(recap.purchaseTotalAmount)} ({recap.purchaseCount} PO)
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>

          {/* B. GRAFIK MUTASI & DISTRIBUSI STOK */}
          <section className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Grafik Mutasi & Distribusi Stok
                </h3>
                <p className="text-xs text-slate-500">
                  Visualisasi pergerakan barang masuk/keluar dan sebaran stok per kategori
                </p>
              </div>

              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setChartMode('monthly')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    chartMode === 'monthly'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Mutasi Bulanan
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('category')}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                    chartMode === 'category'
                      ? 'bg-white text-slate-900 shadow-2xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  Stok Kategori
                </button>
              </div>
            </div>

            <div className="h-52 w-full">
              {chartMode === 'category' ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.categoryDistribution}
                    margin={{ top: 10, right: 12, left: 0, bottom: 6 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="categoryName"
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={{ stroke: '#E2E8F0' }}
                      tickLine={false}
                      interval={0}
                    />
                    <YAxis
                      width={34}
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                    />
                    <Bar
                      dataKey="totalStock"
                      name="Total Stok (Unit)"
                      fill="#0D59F2"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={36}
                      isAnimationActive={true}
                      animationDuration={700}
                      animationEasing="ease-out"
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.monthlyMovements}
                    margin={{ top: 10, right: 12, left: 0, bottom: 6 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={{ stroke: '#E2E8F0' }}
                      tickLine={false}
                    />
                    <YAxis
                      width={34}
                      allowDecimals={false}
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        borderRadius: '12px',
                        fontSize: '12px',
                      }}
                    />
                    <Bar
                      dataKey="stockIn"
                      name="Stock In (Unit)"
                      fill="#0D59F2"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={30}
                      isAnimationActive={true}
                      animationDuration={700}
                      animationEasing="ease-out"
                    />
                    <Bar
                      dataKey="stockOut"
                      name="Stock Out (Unit)"
                      fill="#F59E0B"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={30}
                      isAnimationActive={true}
                      animationDuration={700}
                      animationEasing="ease-out"
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </section>

          {/* C. TRANSAKSI STOK TERBARU */}
          <section className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5">
            <div className="flex items-center justify-between gap-3 mb-3">
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-slate-500" />
                <h3 className="text-sm font-bold text-slate-900">Transaksi Stok Terbaru</h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('stock-in')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#0D59F2] transition-colors"
              >
                <span>Lihat Semua</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 text-slate-600 font-semibold border-y border-slate-200/70">
                    <th className="py-2.5 px-3.5 whitespace-nowrap">ID Transaksi</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Barang</th>
                    <th className="py-2.5 px-3.5 whitespace-nowrap">Sumber</th>
                    <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Jumlah</th>
                    <th className="py-2.5 px-3.5 text-right whitespace-nowrap">Tipe</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {data.recentTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-6 text-center text-xs text-slate-500">
                        Belum ada transaksi Stock In atau Stock Out.
                      </td>
                    </tr>
                  ) : (
                    data.recentTransactions.slice(0, 5).map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-2.5 px-3.5 font-mono text-slate-600 whitespace-nowrap">
                          {tx.transactionCode}
                        </td>
                        <td className="py-2.5 px-3.5 font-medium text-slate-900">
                          {tx.itemName}
                        </td>
                        <td className="py-2.5 px-3.5 text-slate-600 whitespace-nowrap">
                          {tx.source}
                        </td>
                        <td className="py-2.5 px-3.5 text-right font-mono font-semibold text-slate-800 whitespace-nowrap tabular-nums">
                          {tx.type === 'IN' ? '+' : '-'}
                          {formatNumberID(tx.quantity)} {tx.itemUnit}
                        </td>
                        <td className="py-2.5 px-3.5 text-right whitespace-nowrap">
                          <span
                            className={`font-semibold ${
                              tx.type === 'IN' ? 'text-emerald-700' : 'text-amber-700'
                            }`}
                          >
                            {tx.type === 'IN' ? 'Stock In' : 'Stock Out'}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* KOLOM KANAN (4 KOLOM) */}
        <div className="xl:col-span-4 space-y-5 min-w-0">
          {/* A. STATUS STOK BARANG (DENGAN ANIMASI PERGERAKAN DIAGRAM & BAR PROGRES) */}
          <section className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2 min-w-0">
                <Boxes className="w-4 h-4 text-[#0D59F2] shrink-0" />
                <h3 className="text-sm font-bold text-slate-900 whitespace-nowrap">
                  Status Stok Barang
                </h3>
              </div>

              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                aria-label="Filter kategori inventaris"
                className="px-2.5 py-1 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-[#0D59F2]/20 max-w-[140px] truncate shrink-0"
              >
                <option value="ALL">Semua Kategori</option>
                {data.categoryDistribution.map((c) => (
                  <option key={c.categoryName} value={c.categoryName}>
                    {c.categoryName}
                  </option>
                ))}
              </select>
            </div>

            <div className="py-4 flex flex-col items-center gap-4">
              <AnimatedStatusDonutChart
                healthyValue={healthyCount}
                warningValue={warningCount}
                outValue={outCount}
                totalLabel="Total Stok"
                totalNumericValue={displayedTotalStockNumeric}
              />

              {/* Rincian Status dengan Bar Animasi Pergerakan Proporsi */}
              <div className="w-full space-y-2.5 text-xs">
                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                      <PackageCheck className="w-3.5 h-3.5 text-emerald-600" />
                      Healthy (Stok &gt; Min)
                    </span>
                    <span className="font-mono font-bold text-emerald-700 tabular-nums">
                      <AnimatedCount value={healthyCount} />
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 rounded-full transition-all duration-700 ease-out"
                      style={{ width: `${healthyPct}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 text-amber-500" />
                      Warning (Stok &le; Min)
                    </span>
                    <span className="font-mono font-bold text-amber-700 tabular-nums">
                      <AnimatedCount value={warningCount} />
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-amber-500 rounded-full transition-all duration-700 ease-out"
                      style={{ width: `${warningPct}%` }}
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-slate-700 flex items-center gap-1.5">
                      <PackageX className="w-3.5 h-3.5 text-red-500" />
                      Out of Stock (Stok = 0)
                    </span>
                    <span className="font-mono font-bold text-red-700 tabular-nums">
                      <AnimatedCount value={outCount} />
                    </span>
                  </div>
                  <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                    <div
                      className="h-full bg-red-500 rounded-full transition-all duration-700 ease-out"
                      style={{ width: `${outPct}%` }}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Daftar Status Tiap Barang */}
            <div className="pt-3 border-t border-slate-100">
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-bold text-slate-800">Daftar Barang</span>
                <button
                  type="button"
                  onClick={() => onNavigate('items')}
                  className="text-xs font-semibold text-[#0D59F2] hover:underline"
                >
                  Lihat Data Barang
                </button>
              </div>

              {categoryFilteredItems.length === 0 ? (
                <p className="text-xs text-slate-500 py-2">
                  Belum ada barang terdaftar pada kategori ini.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 max-h-60 overflow-y-auto">
                  {categoryFilteredItems.slice(0, 8).map((item) => {
                    const needed = calculateRestockNeeded(item.currentStock, item.minimumStock);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onInspectItem(item.id)}
                        className="w-full text-left py-2 px-1 hover:bg-slate-50 flex items-center justify-between gap-2 text-xs transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 truncate">{item.name}</p>
                          <p className="text-[11px] text-slate-500 font-mono tabular-nums">
                            Sisa {formatNumberID(item.currentStock)} / Min{' '}
                            {formatNumberID(item.minimumStock)} {item.unit}
                            {needed > 0 ? ` · +${formatNumberID(needed)}` : ''}
                          </p>
                        </div>
                        <StockStatusTag status={item.stockStatus} />
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </section>

          {/* B. RIWAYAT AKTIVITAS */}
          <section className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-slate-500" />
                <h3 className="text-sm font-bold text-slate-900">Riwayat Aktivitas</h3>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('activity-log')}
                className="inline-flex items-center gap-1 text-xs font-semibold text-slate-600 hover:text-[#0D59F2] transition-colors"
              >
                <span>Lihat Semua</span>
                <ChevronRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="bg-slate-100 p-1 rounded-xl grid grid-cols-3 gap-1 mb-3 text-xs">
              <button
                type="button"
                onClick={() => setHistoryTab('all')}
                className={`py-1.5 px-2 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                  historyTab === 'all'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Semua
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab('stock')}
                className={`py-1.5 px-2 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                  historyTab === 'stock'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Stok
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab('purchase')}
                className={`py-1.5 px-2 rounded-lg font-semibold transition-colors whitespace-nowrap ${
                  historyTab === 'purchase'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Aset & Belanja
              </button>
            </div>

            <div className="divide-y divide-slate-100">
              {filteredActivities.length === 0 ? (
                <div className="py-6 text-center text-xs text-slate-500">
                  Tidak ada notifikasi terbaru
                </div>
              ) : (
                filteredActivities.slice(0, 5).map((act) => (
                  <div key={act.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-slate-900 truncate">
                        {act.objectName || act.module}
                      </p>
                      <p className="text-[11px] text-slate-500 truncate mt-0.5">
                        {act.description}
                      </p>
                    </div>
                    <span className="text-[10px] text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
                      {formatDateTimeID(act.createdAt).split(' ')[0]}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>

      {/* Pop-Up Modal Buat Draft Belanja Bulanan (tanpa foto struk & harga satuan) */}
      <Modal
        open={draftModalOpen}
        onClose={() => {
          if (!draftSaving) setDraftModalOpen(false);
        }}
        title="Buat Draft Belanja Bulanan"
        subtitle="Barang di bawah batas stok minimal telah terisi otomatis. Harga satuan, diskon, pajak, dan foto struk dapat dilengkapi saat konfirmasi di halaman Belanja Bulanan."
        size="lg"
      >
        <form
          data-testid="dashboard-draft-purchase-modal"
          onSubmit={async (e) => {
            e.preventDefault();
            setDraftError(null);
            setDraftSuccess(null);

            if (!draftSupplier.trim()) {
              setDraftError('Nama toko atau supplier wajib diisi.');
              return;
            }
            if (draftLines.length === 0) {
              setDraftError('Tambahkan minimal 1 barang.');
              return;
            }

            const parsedItems: Array<{ itemId: number; quantity: number; unitPrice: number }> = [];
            for (let i = 0; i < draftLines.length; i++) {
              const l = draftLines[i];
              const itemIdNum = Number(l.itemId);
              const qtyNum = Number(l.quantity);
              if (!itemIdNum) {
                setDraftError(`Baris ke-${i + 1}: pilih barang terlebih dahulu.`);
                return;
              }
              if (!Number.isInteger(qtyNum) || qtyNum <= 0) {
                setDraftError(`Baris ke-${i + 1}: jumlah harus lebih dari 0.`);
                return;
              }
              parsedItems.push({ itemId: itemIdNum, quantity: qtyNum, unitPrice: 0 });
            }

            setDraftSaving(true);
            try {
              const res = await apiRequest<{ data: Purchase }>('/api/purchases', {
                method: 'POST',
                body: {
                  purchaseDate: draftDate,
                  supplierName: draftSupplier.trim(),
                  description: draftDesc.trim() || undefined,
                  items: parsedItems,
                },
              });
              setDraftSuccess(
                `Draft belanja ${res.data.purchaseNumber} berhasil dibuat. Anda dapat mengonfirmasi harga satuan, diskon, dan pajak di halaman Belanja Bulanan.`
              );
              loadDashboard();
              setTimeout(() => {
                setDraftModalOpen(false);
                setDraftSuccess(null);
              }, 900);
            } catch (err) {
              setDraftError(
                err instanceof ApiError ? err.message : 'Gagal membuat draft belanja bulanan.'
              );
            } finally {
              setDraftSaving(false);
            }
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor="dash-pur-date" className="block text-xs font-semibold text-slate-700 mb-1">
                Tanggal Belanja <span className="text-red-500">*</span>
              </label>
              <input
                id="dash-pur-date"
                type="date"
                value={draftDate}
                onChange={(e) => setDraftDate(e.target.value)}
                required
                disabled={draftSaving}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="dash-pur-supplier" className="block text-xs font-semibold text-slate-700 mb-1">
                Nama Toko / Supplier <span className="text-red-500">*</span>
              </label>
              <input
                id="dash-pur-supplier"
                type="text"
                value={draftSupplier}
                onChange={(e) => setDraftSupplier(e.target.value)}
                placeholder="Contoh: CV Sinar Makmur ATK"
                required
                disabled={draftSaving}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label htmlFor="dash-pur-desc" className="block text-xs font-semibold text-slate-700 mb-1">
              Keterangan Belanja
            </label>
            <input
              id="dash-pur-desc"
              type="text"
              value={draftDesc}
              onChange={(e) => setDraftDesc(e.target.value)}
              placeholder="Catatan pembelian rutin bulanan"
              disabled={draftSaving}
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-2">
              <h3 className="text-xs font-semibold text-slate-800">Daftar Barang Draft Belanja</h3>
              <button
                type="button"
                onClick={() =>
                  setDraftLines((prev) => [
                    ...prev,
                    {
                      itemId: allCatalogItems[0] ? String(allCatalogItems[0].id) : '',
                      quantity: '1',
                    },
                  ])
                }
                disabled={draftSaving}
                className="inline-flex items-center gap-1 text-xs font-semibold text-[#0D59F2] hover:underline disabled:opacity-50"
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
                  {draftLines.map((line, idx) => {
                    const matched =
                      allCatalogItems.find((it) => String(it.id) === line.itemId) ||
                      allItemsStatus.find((it) => String(it.id) === line.itemId);
                    return (
                      <tr key={idx}>
                        <td className="px-3 py-2">
                          <select
                            value={line.itemId}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((l, i) => (i === idx ? { ...l, itemId: e.target.value } : l))
                              )
                            }
                            aria-label={`Barang baris ${idx + 1}`}
                            required
                            disabled={draftSaving}
                            className="w-full px-2.5 py-1.5 text-xs border border-slate-200 rounded-md bg-white"
                          >
                            <option value="">-- Pilih Barang --</option>
                            {(allCatalogItems.length > 0 ? allCatalogItems : allItemsStatus).map(
                              (it) => (
                                <option key={it.id} value={it.id}>
                                  [{it.code}] {it.name}
                                </option>
                              )
                            )}
                          </select>
                        </td>
                        <td className="px-3 py-2">
                          <input
                            type="number"
                            min={1}
                            step={1}
                            value={line.quantity}
                            onChange={(e) =>
                              setDraftLines((prev) =>
                                prev.map((l, i) => (i === idx ? { ...l, quantity: e.target.value } : l))
                              )
                            }
                            aria-label={`Jumlah baris ${idx + 1}`}
                            required
                            disabled={draftSaving}
                            className="w-full px-2.5 py-1.5 text-xs font-mono border border-slate-200 rounded-md"
                          />
                        </td>
                        <td className="px-3 py-2 text-slate-500">{matched?.unit || '-'}</td>
                        <td className="px-2 py-2 text-right">
                          {draftLines.length > 1 && (
                            <button
                              type="button"
                              onClick={() =>
                                setDraftLines((prev) => prev.filter((_, i) => i !== idx))
                              }
                              disabled={draftSaving}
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

          {draftError && (
            <div className="p-3 text-xs text-red-800 bg-red-50 border border-red-200 rounded-xl flex items-start gap-2">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{draftError}</span>
            </div>
          )}

          {draftSuccess && (
            <div className="p-3 text-xs text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-xl">
              {draftSuccess}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setDraftModalOpen(false)}
              disabled={draftSaving}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50 disabled:opacity-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={draftSaving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-[#0D59F2] hover:bg-blue-700 rounded-lg disabled:opacity-50"
            >
              {draftSaving && <Loader2 className="w-4 h-4 animate-spin" />}
              {draftSaving ? 'Menyimpan Draft...' : 'Simpan Draft Belanja'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
