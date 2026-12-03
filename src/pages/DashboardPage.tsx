import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownToLine,
  ArrowUpFromLine,
  Boxes,
  Building2,
  ChevronRight,
  Lightbulb,
  Package,
  PackageCheck,
  PackageX,
  Plus,
  ShoppingCart,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { apiRequest, ApiError } from '../lib/api';
import {
  formatCurrencyIDR,
  formatDateID,
  formatDateTimeID,
  formatNumberID,
} from '../shared/inventoryRules';
import type { AuthUser, DashboardSummary } from '../shared/types';
import type { NavPageKey } from '../components/LayoutShell';

interface DashboardPageProps {
  user?: AuthUser;
  onNavigate: (page: NavPageKey) => void;
  onInspectItem: (itemId: number) => void;
  refreshKey: number;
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
  const [chartMode, setChartMode] = useState<'category' | 'monthly'>('category');
  const [historyTab, setHistoryTab] = useState<'all' | 'stock' | 'purchase'>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    apiRequest<DashboardSummary>('/api/dashboard')
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) {
          setError(err instanceof ApiError ? err.message : 'Gagal memuat ringkasan dashboard.');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshKey]);

  const greetingName = useMemo(() => {
    if (!user?.fullName) return 'Admin';
    return user.fullName.split(' ')[0];
  }, [user]);

  const nowDateLabel = useMemo(() => {
    return formatDateID(new Date().toISOString().slice(0, 10));
  }, []);

  const nowTimeLabel = useMemo(() => {
    const d = new Date();
    const hh = String(d.getHours()).padStart(2, '0');
    const mm = String(d.getMinutes()).padStart(2, '0');
    return `${hh}:${mm} WIB`;
  }, [refreshKey]);

  if (loading) {
    return (
      <div className="space-y-5 animate-pulse">
        <div className="h-16 bg-white border border-slate-200/80 rounded-2xl p-4" />
        <div className="h-14 bg-white border border-slate-200/80 rounded-2xl p-4" />
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          <div className="xl:col-span-8 space-y-5">
            <div className="h-44 bg-white border border-slate-200/80 rounded-2xl" />
            <div className="h-72 bg-white border border-slate-200/80 rounded-2xl" />
          </div>
          <div className="xl:col-span-4 space-y-5">
            <div className="h-64 bg-white border border-slate-200/80 rounded-2xl" />
            <div className="h-80 bg-white border border-slate-200/80 rounded-2xl" />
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

  const healthyCount =
    data.cards.healthyStockCount ??
    Math.max(
      0,
      data.cards.totalItemTypes - data.cards.lowStockCount - data.cards.outOfStockCount
    );
  const lowCount = data.cards.lowStockCount;
  const outCount = data.cards.outOfStockCount;
  const totalPurchaseAmount = data.cards.totalPurchaseAmount ?? 0;
  const confirmedPurchaseCount = data.cards.confirmedPurchaseCount ?? 0;
  const totalFixedAssets = data.cards.totalFixedAssets ?? 0;

  // Donut chart slices
  const hasAnyItems = data.cards.totalItemTypes > 0;
  const donutData = hasAnyItems
    ? [
        { name: 'Healthy', label: 'Aman', value: healthyCount, color: '#22C55E' },
        { name: 'Low Stock', label: 'Stok Menipis', value: lowCount, color: '#F59E0B' },
        { name: 'Out Of Stock', label: 'Stok Habis', value: outCount, color: '#EF4444' },
      ]
    : [{ name: 'Kosong', label: 'Belum Ada Barang', value: 1, color: '#E2E8F0' }];

  // Filter recent activities by tab
  const filteredActivities = data.recentActivities.filter((act) => {
    if (historyTab === 'all') return true;
    const mod = act.module.toLowerCase();
    if (historyTab === 'stock') {
      return mod.includes('barang') || mod.includes('stock') || mod.includes('stok');
    }
    return mod.includes('aset') || mod.includes('belanja') || mod.includes('pengguna');
  });

  // Business insight message
  const insightMessage =
    outCount > 0 || lowCount > 0
      ? `${outCount + lowCount} produk memerlukan pengisian stok segera (${outCount} habis, ${lowCount} menipis).`
      : data.cards.totalItemTypes === 0
      ? 'Data barang dan inventori aset masih kosong. Tambahkan barang pertama Anda dengan ID otomatis.'
      : `Seluruh ${data.cards.totalItemTypes} jenis barang (${formatNumberID(
          data.cards.totalStockOverall
        )} unit) berada dalam batas stok aman.`;

  return (
    <div className="space-y-5">
      {/* Greeting Header matching Reference Image */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
        <div>
          <h2 className="text-2xl sm:text-[28px] font-extrabold text-slate-900 tracking-tight">
            Welcome Back, {greetingName}
          </h2>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Selamat bertugas, berikut ringkasan operasional inventaris & aset gudang Anda hari ini.
          </p>
        </div>
        <div className="flex items-center gap-3 text-xs">
          <span className="font-medium text-slate-600">{nowDateLabel}</span>
          <span className="font-semibold text-emerald-600">
            Last Updated {nowTimeLabel}
          </span>
        </div>
      </div>

      {/* Business Insight Pill Banner matching Reference Image */}
      <div className="bg-white border border-slate-200/80 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-10 h-10 rounded-full bg-[#0D59F2] text-white flex items-center justify-center shrink-0 shadow-xs">
            <Lightbulb className="w-5 h-5" />
          </div>
          <p className="text-xs sm:text-sm text-slate-700 leading-snug">
            <strong className="font-bold text-slate-900 mr-1.5">Business Insight</strong>
            {insightMessage}
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('items')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-[#0D59F2] bg-[#EBF2FF] hover:bg-blue-100 rounded-full transition-colors whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            Kelola Data Barang
          </button>
          <button
            type="button"
            onClick={() => onNavigate('assets')}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-full transition-colors whitespace-nowrap"
          >
            <Building2 className="w-3.5 h-3.5" />
            Inventori Aset ({formatNumberID(totalFixedAssets)})
          </button>
        </div>
      </div>

      {/* Asymmetric 2-Column WMS Dashboard Grid */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        {/* LEFT 8-COL STACK */}
        <div className="xl:col-span-8 space-y-5">
          {/* 1. Insight Card with 3 Primary Sub-Cards + Quick Metric Pills */}
          <section className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-2xs">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full border border-slate-200 bg-slate-50 flex items-center justify-center text-slate-600">
                  <TrendingUp className="w-4 h-4" />
                </div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">Insight</h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('reports')}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-full hover:bg-slate-50 transition-colors"
              >
                <span>Rekap & Ekspor Excel</span>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              </button>
            </div>

            {/* 3 Primary Metric Boxes matching Revenue / Stok Gudang / Sales layout */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
              <button
                type="button"
                onClick={() => onNavigate('purchases')}
                className="text-left border border-slate-200/90 rounded-2xl p-4 hover:border-[#0D59F2]/40 hover:bg-slate-50/40 transition-all"
              >
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                  <ShoppingCart className="w-3.5 h-3.5 text-slate-400" />
                  <span>Total Belanja Bulanan</span>
                </div>
                <div className="mt-2 flex items-baseline gap-2 flex-wrap">
                  <span className="text-lg sm:text-xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                    {formatCurrencyIDR(totalPurchaseAmount)}
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-50 text-emerald-700">
                    {confirmedPurchaseCount} PO
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('items')}
                className="text-left border border-slate-200/90 rounded-2xl p-4 hover:border-[#0D59F2]/40 hover:bg-slate-50/40 transition-all"
              >
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                  <Boxes className="w-3.5 h-3.5 text-slate-400" />
                  <span>Stok Gudang</span>
                </div>
                <div className="mt-2 flex items-baseline gap-2 flex-wrap">
                  <span className="text-xl sm:text-2xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                    {formatNumberID(data.cards.totalStockOverall)}
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-bold rounded-full bg-[#EBF2FF] text-[#0D59F2]">
                    {formatNumberID(data.cards.totalItemTypes)} Barang
                  </span>
                </div>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('stock-in')}
                className="text-left border border-slate-200/90 rounded-2xl p-4 hover:border-[#0D59F2]/40 hover:bg-slate-50/40 transition-all"
              >
                <div className="flex items-center gap-1.5 text-xs font-medium text-slate-500">
                  <Package className="w-3.5 h-3.5 text-slate-400" />
                  <span>Mutasi Masuk / Keluar</span>
                </div>
                <div className="mt-2 flex items-baseline gap-2 flex-wrap">
                  <span className="text-xl sm:text-2xl font-extrabold text-slate-900 tabular-nums tracking-tight">
                    {formatNumberID(data.cards.totalStockIn + data.cards.totalStockOut)}
                  </span>
                  <span className="inline-flex items-center px-2 py-0.5 text-[10px] font-bold rounded-full bg-emerald-50 text-emerald-700">
                    +{formatNumberID(data.cards.totalStockIn)} In
                  </span>
                </div>
              </button>
            </div>

            {/* Secondary KPI strip covering all 6 required inventory summary metrics */}
            <div className="mt-3.5 pt-3.5 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-xs">
              <button
                type="button"
                onClick={() => onNavigate('items')}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 transition-colors"
              >
                <span className="text-slate-500 flex items-center gap-1.5">
                  <PackageCheck className="w-3.5 h-3.5 text-emerald-600" />
                  Stok Aman
                </span>
                <strong className="font-mono text-slate-900 tabular-nums">
                  {formatNumberID(healthyCount)}
                </strong>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('items')}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-amber-50/60 hover:bg-amber-100/60 transition-colors"
              >
                <span className="text-amber-800 flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-amber-600" />
                  Menipis
                </span>
                <strong className="font-mono text-amber-900 tabular-nums">
                  {formatNumberID(lowCount)}
                </strong>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('items')}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-red-50/60 hover:bg-red-100/60 transition-colors"
              >
                <span className="text-red-800 flex items-center gap-1.5">
                  <PackageX className="w-3.5 h-3.5 text-red-600" />
                  Stok Habis
                </span>
                <strong className="font-mono text-red-900 tabular-nums">
                  {formatNumberID(outCount)}
                </strong>
              </button>

              <button
                type="button"
                onClick={() => onNavigate('stock-out')}
                className="flex items-center justify-between px-3 py-2 rounded-xl bg-slate-50 hover:bg-slate-100 transition-colors"
              >
                <span className="text-slate-500 flex items-center gap-1.5">
                  <ArrowUpFromLine className="w-3.5 h-3.5 text-indigo-600" />
                  Stock Out
                </span>
                <strong className="font-mono text-slate-900 tabular-nums">
                  {formatNumberID(data.cards.totalStockOut)}
                </strong>
              </button>
            </div>
          </section>

          {/* 2. Outlet / Category Performance Bar Chart Card matching Reference Image */}
          <section className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-2xs">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full border border-slate-200 bg-slate-50 flex items-center justify-center text-slate-600">
                  <Activity className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-bold text-slate-900">
                    Performa & Distribusi Stok
                  </h3>
                </div>
              </div>

              <div className="inline-flex items-center gap-1.5 self-start sm:self-auto">
                <button
                  type="button"
                  onClick={() => setChartMode('monthly')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    chartMode === 'monthly'
                      ? 'bg-[#0D59F2] text-white shadow-2xs'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Mutasi Bulanan
                </button>
                <button
                  type="button"
                  onClick={() => setChartMode('category')}
                  className={`px-3.5 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                    chartMode === 'category'
                      ? 'bg-[#0D59F2] text-white shadow-2xs'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  Stok Kategori
                </button>
              </div>
            </div>

            <div className="h-60 w-full">
              {chartMode === 'category' ? (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.categoryDistribution}
                    margin={{ top: 10, right: 12, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="categoryName"
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={{ stroke: '#E2E8F0' }}
                      tickLine={false}
                    />
                    <YAxis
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
                      radius={[8, 8, 0, 0]}
                      maxBarSize={36}
                    />
                  </BarChart>
                </ResponsiveContainer>
              ) : data.monthlyMovements.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-xs text-slate-500 gap-2">
                  <p>Belum ada riwayat transaksi Stock In / Stock Out bulanan.</p>
                  <button
                    type="button"
                    onClick={() => onNavigate('stock-in')}
                    className="px-3 py-1.5 rounded-full bg-[#EBF2FF] text-[#0D59F2] font-semibold"
                  >
                    + Catat Transaksi Stok
                  </button>
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={data.monthlyMovements}
                    margin={{ top: 10, right: 12, left: -16, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: '#64748B' }}
                      axisLine={{ stroke: '#E2E8F0' }}
                      tickLine={false}
                    />
                    <YAxis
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
                      name="Stock In"
                      fill="#0D59F2"
                      radius={[8, 8, 0, 0]}
                      maxBarSize={32}
                    />
                    <Bar
                      dataKey="stockOut"
                      name="Stock Out"
                      fill="#CBD5E1"
                      radius={[8, 8, 0, 0]}
                      maxBarSize={32}
                    />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </section>

          {/* 3. Pre Orders / Recent Stock Transactions Table Card matching Reference Image */}
          <section className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-2xs">
            <div className="flex items-center justify-between gap-3 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full border border-slate-200 bg-slate-50 flex items-center justify-center text-slate-600">
                  <Package className="w-4 h-4" />
                </div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">
                  Transaksi Stok Terbaru
                </h3>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('stock-in')}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-full hover:bg-slate-50 transition-colors"
              >
                <span>Lihat Semua</span>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              </button>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-[#F1F4F9] text-slate-700 text-xs font-semibold">
                    <th className="py-3 px-4 rounded-l-xl whitespace-nowrap">ID Transaksi</th>
                    <th className="py-3 px-4 whitespace-nowrap">Sumber</th>
                    <th className="py-3 px-4 whitespace-nowrap">Barang</th>
                    <th className="py-3 px-4 whitespace-nowrap">Jumlah</th>
                    <th className="py-3 px-4 rounded-r-xl whitespace-nowrap">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-xs sm:text-sm">
                  {data.recentTransactions.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-xs text-slate-500">
                        Belum ada transaksi Stock In atau Stock Out. Tambahkan barang terlebih dahulu untuk mencatat mutasi stok.
                      </td>
                    </tr>
                  ) : (
                    data.recentTransactions.slice(0, 5).map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-4 font-mono text-xs text-slate-600 whitespace-nowrap">
                          {tx.transactionCode}
                        </td>
                        <td className="py-3.5 px-4 text-slate-700 whitespace-nowrap">
                          {tx.source}
                        </td>
                        <td className="py-3.5 px-4 font-medium text-slate-900">
                          <div className="flex items-center gap-2.5">
                            <div className="w-7 h-7 rounded-lg bg-[#EBF2FF] text-[#0D59F2] flex items-center justify-center font-mono text-[10px] font-bold shrink-0">
                              {tx.itemCode.slice(-3)}
                            </div>
                            <span className="truncate max-w-[200px]">{tx.itemName}</span>
                          </div>
                        </td>
                        <td className="py-3.5 px-4 font-semibold text-slate-800 whitespace-nowrap tabular-nums">
                          {tx.type === 'IN' ? '+' : '-'}
                          {formatNumberID(tx.quantity)} {tx.itemUnit}
                        </td>
                        <td className="py-3.5 px-4 whitespace-nowrap">
                          {tx.type === 'IN' ? (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-emerald-50 text-emerald-700">
                              ✓ Stock In
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-amber-50 text-amber-700">
                              • Stock Out
                            </span>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>

        {/* RIGHT 4-COL STACK */}
        <div className="xl:col-span-4 space-y-5">
          {/* 1. Inventory Donut Chart Card matching Reference Image */}
          <section className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-2xs">
            <div className="flex items-center justify-between gap-2 mb-3">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full border border-slate-200 bg-slate-50 flex items-center justify-center text-slate-600">
                  <Boxes className="w-4 h-4" />
                </div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">Inventory</h3>
              </div>

              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                aria-label="Filter kategori inventaris"
                className="px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-full focus:outline-none focus:ring-2 focus:ring-[#0D59F2]/20"
              >
                <option value="ALL">Semua Gudang</option>
                {data.categoryDistribution.map((c) => (
                  <option key={c.categoryName} value={c.categoryName}>
                    {c.categoryName}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col sm:flex-row xl:flex-row items-center justify-between gap-4 pt-2">
              <div className="relative w-44 h-44 shrink-0">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie
                      data={donutData}
                      dataKey="value"
                      nameKey="label"
                      cx="50%"
                      cy="50%"
                      innerRadius={52}
                      outerRadius={76}
                      paddingAngle={2}
                      stroke="#FFFFFF"
                      strokeWidth={2}
                    >
                      {donutData.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={entry.color} />
                      ))}
                    </Pie>
                    <Tooltip
                      contentStyle={{
                        backgroundColor: '#FFFFFF',
                        border: '1px solid #E2E8F0',
                        borderRadius: '10px',
                        fontSize: '12px',
                      }}
                    />
                  </PieChart>
                </ResponsiveContainer>
                <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
                  <span className="text-[11px] text-slate-400 font-medium">Total</span>
                  <span className="text-lg font-extrabold text-slate-900 tabular-nums">
                    {formatNumberID(
                      selectedCategory === 'ALL'
                        ? data.cards.totalStockOverall
                        : data.categoryDistribution.find(
                            (c) => c.categoryName === selectedCategory
                          )?.totalStock ?? 0
                    )}
                  </span>
                </div>
              </div>

              <div className="flex-1 w-full space-y-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#22C55E] shrink-0" />
                    <span className="text-slate-600 font-medium">Healthy (Aman)</span>
                  </div>
                  <span className="font-mono font-semibold text-slate-700 tabular-nums">
                    {formatNumberID(healthyCount)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#F59E0B] shrink-0" />
                    <span className="text-slate-600 font-medium">Low Stock</span>
                  </div>
                  <span className="font-mono font-semibold text-slate-700 tabular-nums">
                    {formatNumberID(lowCount)}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-xs bg-[#EF4444] shrink-0" />
                    <span className="text-slate-600 font-medium">Out Of Stock</span>
                  </div>
                  <span className="font-mono font-semibold text-slate-700 tabular-nums">
                    {formatNumberID(outCount)}
                  </span>
                </div>
              </div>
            </div>
          </section>

          {/* 2. Riwayat Card with 3-Tab Pill Switcher matching Reference Image */}
          <section className="bg-white border border-slate-200/80 rounded-2xl p-5 shadow-2xs">
            <div className="flex items-center justify-between gap-2 mb-4">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-full border border-slate-200 bg-slate-50 flex items-center justify-center text-slate-600">
                  <Activity className="w-4 h-4" />
                </div>
                <h3 className="text-sm sm:text-base font-bold text-slate-900">Riwayat</h3>
              </div>

              <button
                type="button"
                onClick={() => onNavigate('activity-log')}
                className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 bg-white border border-slate-200 rounded-full hover:bg-slate-50 transition-colors"
              >
                <span>Lihat Semua</span>
                <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
              </button>
            </div>

            {/* 3-Tab Segmented Pill Control */}
            <div className="bg-[#F1F4F9] p-1 rounded-full grid grid-cols-3 gap-1 mb-4 text-xs">
              <button
                type="button"
                onClick={() => setHistoryTab('all')}
                className={`py-1.5 px-2 rounded-full font-semibold transition-all ${
                  historyTab === 'all'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Semua
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab('stock')}
                className={`py-1.5 px-2 rounded-full font-semibold transition-all ${
                  historyTab === 'stock'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Stok
              </button>
              <button
                type="button"
                onClick={() => setHistoryTab('purchase')}
                className={`py-1.5 px-2 rounded-full font-semibold transition-all ${
                  historyTab === 'purchase'
                    ? 'bg-white text-slate-900 shadow-2xs'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                Aset & Belanja
              </button>
            </div>

            {/* Activity Items List */}
            <div className="divide-y divide-slate-100">
              {filteredActivities.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  Belum ada riwayat aktivitas pada kategori ini.
                </div>
              ) : (
                filteredActivities.slice(0, 5).map((act) => (
                  <div key={act.id} className="py-3 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-10 h-10 rounded-xl bg-[#EBF2FF] text-[#0D59F2] flex items-center justify-center shrink-0 font-bold text-xs">
                        {act.module.slice(0, 2).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-bold text-slate-900 truncate">
                          {act.objectName || act.module}
                        </p>
                        <p className="text-[11px] text-slate-500 truncate mt-0.5">
                          {act.description}
                        </p>
                      </div>
                    </div>
                    <span className="text-[10px] text-slate-400 whitespace-nowrap shrink-0 tabular-nums">
                      {formatDateTimeID(act.createdAt).split(' ')[0]}
                    </span>
                  </div>
                ))
              )}
            </div>

            {/* Quick Low Stock Alert Section if any low stock items exist */}
            {data.lowStockItems.length > 0 && (
              <div className="mt-4 pt-3 border-t border-slate-100">
                <p className="text-xs font-bold text-amber-800 mb-2">
                  Peringatan Stok Rendah ({data.lowStockItems.length})
                </p>
                <div className="space-y-1.5">
                  {data.lowStockItems.slice(0, 3).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onInspectItem(item.id)}
                      className="w-full text-left px-3 py-2 rounded-xl bg-amber-50/70 hover:bg-amber-100/70 flex items-center justify-between text-xs transition-colors"
                    >
                      <span className="font-medium text-slate-800 truncate">{item.name}</span>
                      <span className="font-mono font-semibold text-amber-800 shrink-0">
                        {item.currentStock} {item.unit}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
