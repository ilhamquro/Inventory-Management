import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowDownToLine,
  ArrowRightLeft,
  ArrowUpFromLine,
  Bell,
  Boxes,
  Building2,
  ChevronDown,
  ChevronUp,
  FileBarChart2,
  LayoutDashboard,
  LogOut,
  MapPin,
  Menu,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
  Settings,
  ShoppingCart,
  Users,
  X,
} from 'lucide-react';
import { calculateRestockNeeded } from '../shared/inventoryRules';
import type { AuthUser, InventoryItem } from '../shared/types';
import { StockStatusTag } from './ui/CommonUI';

export type NavPageKey =
  | 'dashboard'
  | 'items'
  | 'asset-dashboard'
  | 'assets'
  | 'asset-locations'
  | 'asset-movements'
  | 'stock-in'
  | 'stock-out'
  | 'purchases'
  | 'reports'
  | 'activity-log'
  | 'users'
  | 'settings';

interface NavItemDef {
  key: NavPageKey;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  group: 'BUSINESS' | 'ASSET' | 'ADMIN';
  adminOnly?: boolean;
}

const NAV_ITEMS: NavItemDef[] = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'BUSINESS' },
  { key: 'purchases', label: 'Belanja Bulanan', icon: ShoppingCart, group: 'BUSINESS' },
  { key: 'items', label: 'Data Barang', icon: Package, group: 'BUSINESS' },
  { key: 'stock-in', label: 'Stock In', icon: ArrowDownToLine, group: 'BUSINESS' },
  { key: 'stock-out', label: 'Stock Out', icon: ArrowUpFromLine, group: 'BUSINESS' },
  { key: 'reports', label: 'Rekap Data', icon: FileBarChart2, group: 'BUSINESS' },
  { key: 'asset-dashboard', label: 'Dashboard', icon: LayoutDashboard, group: 'ASSET' },
  { key: 'assets', label: 'Data Asset', icon: Building2, group: 'ASSET' },
  { key: 'asset-locations', label: 'Lokasi', icon: MapPin, group: 'ASSET' },
  { key: 'asset-movements', label: 'Perpindahan', icon: ArrowRightLeft, group: 'ASSET' },
  { key: 'users', label: 'Manajemen Pengguna', icon: Users, group: 'ADMIN', adminOnly: true },
  { key: 'activity-log', label: 'Activity Log', icon: Activity, group: 'ADMIN' },
  { key: 'settings', label: 'Pengaturan', icon: Settings, group: 'ADMIN', adminOnly: true },
];

export const PAGE_TITLES: Record<NavPageKey, string> = {
  dashboard: 'Dashboard',
  items: 'Data Barang',
  'asset-dashboard': 'Dashboard Asset',
  assets: 'Data Asset',
  'asset-locations': 'Lokasi Asset',
  'asset-movements': 'Perpindahan Asset',
  'stock-in': 'Stock In',
  'stock-out': 'Stock Out',
  purchases: 'Belanja Bulanan',
  reports: 'Rekap Data',
  'activity-log': 'Activity Log',
  users: 'Manajemen Pengguna',
  settings: 'Pengaturan',
};

interface LayoutShellProps {
  user: AuthUser;
  companyName: string;
  activePage: NavPageKey;
  alerts: InventoryItem[];
  onNavigate: (page: NavPageKey) => void;
  onInspectItem: (itemId: number) => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export function LayoutShell({
  user,
  companyName,
  activePage,
  alerts,
  onNavigate,
  onInspectItem,
  onLogout,
  children,
}: LayoutShellProps) {
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [menuSearch, setMenuSearch] = useState('');
  const [collapsedGroups, setCollapsedGroups] = useState<Record<string, boolean>>({});
  const [notifOpen, setNotifOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const notifRef = useRef<HTMLDivElement>(null);
  const profileRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) {
        setProfileOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  const visibleNavItems = useMemo(() => {
    const roleFiltered = NAV_ITEMS.filter((item) => !item.adminOnly || user.role === 'ADMIN');
    if (!menuSearch.trim()) return roleFiltered;
    const q = menuSearch.trim().toLowerCase();
    return roleFiltered.filter((item) => item.label.toLowerCase().includes(q));
  }, [user.role, menuSearch]);

  const initials = user.fullName
    .split(' ')
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase();

  const toggleGroup = (groupKey: string) => {
    setCollapsedGroups((prev) => ({ ...prev, [groupKey]: !prev[groupKey] }));
  };

  const groups: Array<{ key: 'BUSINESS' | 'ASSET' | 'ADMIN'; title: string }> = [
    { key: 'BUSINESS', title: 'INVENTARIS & OPERASIONAL' },
    { key: 'ASSET', title: 'ASSET' },
    { key: 'ADMIN', title: 'ADMINISTRASI' },
  ];

  const renderSidebarContent = (isMobile = false) => {
    const isCollapsed = sidebarCollapsed && !isMobile;

    return (
      <>
        {/* Sidebar Search Pill matching WMS Reference */}
        {!isCollapsed && (
          <div className="px-4 pt-3 pb-2">
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={menuSearch}
                onChange={(e) => setMenuSearch(e.target.value)}
                placeholder="Cari Menu..."
                aria-label="Cari menu navigasi"
                className="w-full pl-9 pr-3.5 py-2 text-xs bg-white border border-slate-200 rounded-full text-slate-700 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-[#0D59F2]/20 focus:border-[#0D59F2]"
              />
            </div>
          </div>
        )}

        <nav className="flex-1 px-3 py-3 space-y-5 overflow-y-auto" aria-label="Menu Utama">
          {groups.map((grp) => {
            const groupItems = visibleNavItems.filter((item) => item.group === grp.key);
            if (groupItems.length === 0) return null;
            const isGroupCollapsed = Boolean(collapsedGroups[grp.key]);

            return (
              <div key={grp.key} className="space-y-1">
                {!isCollapsed && (
                  <button
                    type="button"
                    onClick={() => toggleGroup(grp.key)}
                    className="w-full flex items-center justify-between px-3 py-1.5 text-[11px] font-bold tracking-wider text-slate-800 uppercase hover:text-[#0D59F2] transition-colors"
                  >
                    <span>{grp.title}</span>
                    {isGroupCollapsed ? (
                      <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
                    ) : (
                      <ChevronUp className="w-3.5 h-3.5 text-slate-500" />
                    )}
                  </button>
                )}

                {(!isGroupCollapsed || isCollapsed) && (
                  <div className="space-y-1">
                    {groupItems.map((item) => {
                      const Icon = item.icon;
                      const isActive = activePage === item.key;
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => {
                            onNavigate(item.key);
                            if (isMobile) setMobileMenuOpen(false);
                          }}
                          title={isCollapsed ? item.label : undefined}
                          aria-current={isActive ? 'page' : undefined}
                          className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-xl text-sm transition-all whitespace-nowrap ${
                            isActive
                              ? 'bg-[#EBF2FF] text-[#0D59F2] font-semibold'
                              : 'text-slate-600 font-medium hover:text-slate-900 hover:bg-slate-100/80'
                          } ${isCollapsed ? 'justify-center px-2' : ''}`}
                        >
                          <Icon
                            className={`w-[18px] h-[18px] shrink-0 ${
                              isActive ? 'text-[#0D59F2]' : 'text-slate-500'
                            }`}
                          />
                          {!isCollapsed && <span className="truncate">{item.label}</span>}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </nav>
      </>
    );
  };

  return (
    <div className="min-h-screen bg-[#F4F6FA] flex text-slate-900">
      {/* Desktop Sidebar (White/Light Background -> Colored PeTIK Logo) */}
      <aside
        className={`hidden lg:flex flex-col bg-white border-r border-slate-200/80 shrink-0 sticky top-0 h-screen transition-[width] duration-200 ${
          sidebarCollapsed ? 'w-[78px]' : 'w-[264px]'
        }`}
      >
        <div className="h-[68px] px-4 flex items-center justify-between border-b border-slate-100 shrink-0">
          <div
            className={`flex items-center gap-3 min-w-0 ${
              sidebarCollapsed ? 'justify-center w-full' : ''
            }`}
          >
            <div className="w-10 h-10 rounded-xl bg-white border border-slate-200/80 p-1 flex items-center justify-center shrink-0 shadow-2xs">
              <img
                src="/assets/aistudio/petik_1_954c412e.png"
                alt="Logo INVENTIK PeTIK Depok"
                className="w-full h-full object-contain"
              />
            </div>
            {!sidebarCollapsed && (
              <div className="min-w-0">
                <p className="text-base font-extrabold text-slate-900 tracking-tight truncate leading-tight">
                  INVENTIK
                </p>
                <p className="text-[11px] font-medium text-slate-500 truncate">
                  {companyName || 'Web Inventaris PeTIK Depok'}
                </p>
              </div>
            )}
          </div>
          {!sidebarCollapsed && (
            <button
              type="button"
              onClick={() => setSidebarCollapsed(true)}
              aria-label="Ciutkan sidebar"
              className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )}
        </div>

        {sidebarCollapsed && (
          <div className="px-3 pt-2 pb-1 flex justify-center">
            <button
              type="button"
              onClick={() => setSidebarCollapsed(false)}
              aria-label="Perluas sidebar"
              className="p-2 rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 transition-colors"
            >
              <PanelLeftOpen className="w-4 h-4" />
            </button>
          </div>
        )}

        {renderSidebarContent(false)}

        {!sidebarCollapsed && (
          <div className="p-3.5 m-3 rounded-2xl bg-[#F8FAFC] border border-slate-200/80 text-xs text-slate-500">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-slate-800 truncate">{user.fullName}</p>
              <span className="px-2 py-0.5 text-[10px] font-semibold rounded-full bg-[#EBF2FF] text-[#0D59F2]">
                {user.role === 'ADMIN' ? 'Admin' : 'User'}
              </span>
            </div>
            <p className="text-[11px] text-slate-400 truncate mt-0.5">@{user.username}</p>
          </div>
        )}
      </aside>

      {/* Mobile Sidebar Drawer (White Background -> Colored PeTIK Logo) */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/45 backdrop-blur-2xs"
            onClick={() => setMobileMenuOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative w-72 max-w-[85vw] bg-white h-full flex flex-col border-r border-slate-200 shadow-xl z-10">
            <div className="h-[68px] px-4 flex items-center justify-between border-b border-slate-100">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-xl bg-white border border-slate-200/80 p-1 flex items-center justify-center shrink-0 shadow-2xs">
                  <img
                    src="/assets/aistudio/petik_1_954c412e.png"
                    alt="Logo INVENTIK PeTIK Depok"
                    className="w-full h-full object-contain"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-base font-extrabold text-slate-900 truncate leading-tight">
                    INVENTIK
                  </p>
                  <p className="text-[11px] font-medium text-slate-500 truncate">
                    {companyName || 'Web Inventaris PeTIK Depok'}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Tutup menu navigasi"
                className="p-1.5 rounded-xl text-slate-500 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0 overflow-x-hidden">
        {/* Topbar matching Reference Image */}
        <header className="h-16 bg-white/95 backdrop-blur-xs border-b border-slate-200/70 px-3 sm:px-7 flex items-center justify-between gap-2 sm:gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-2 sm:gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Buka menu navigasi"
              className="lg:hidden p-2 -ml-1 rounded-xl text-slate-600 hover:bg-slate-100 shrink-0"
            >
              <Menu className="w-5 h-5" />
            </button>
            <h1 className="text-base sm:text-xl font-bold text-slate-900 truncate tracking-tight">
              {PAGE_TITLES[activePage]}
            </h1>
          </div>

          <div className="flex items-center gap-2 sm:gap-3.5 shrink-0">
            {/* Circular Notification Bell Button */}
            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setProfileOpen(false);
                }}
                aria-label={`Notifikasi peringatan stok (${alerts.length})`}
                aria-expanded={notifOpen}
                className="relative w-10 h-10 rounded-full border border-slate-200 bg-white flex items-center justify-center text-slate-700 hover:bg-slate-50 transition-colors shadow-2xs"
              >
                <Bell className="w-[18px] h-[18px]" />
                {alerts.length > 0 && (
                  <span className="absolute -top-0.5 -right-0.5 min-w-[18px] h-[18px] px-1 flex items-center justify-center text-[10px] font-bold bg-red-600 text-white rounded-full tabular-nums">
                    {alerts.length > 99 ? '99+' : alerts.length}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="fixed left-3 right-3 top-[68px] sm:absolute sm:left-auto sm:right-0 sm:top-full sm:mt-2 sm:w-96 bg-white border border-slate-200 rounded-2xl shadow-lg overflow-hidden z-40">
                  <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                    <div>
                      <p className="text-sm font-semibold text-slate-900">Peringatan Stok</p>
                      <p className="text-xs text-slate-500">
                        {alerts.length} barang menipis atau habis
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setNotifOpen(false);
                        onNavigate('items');
                      }}
                      className="text-xs font-semibold text-[#0D59F2] hover:underline"
                    >
                      Lihat Barang
                    </button>
                  </div>

                  <div className="max-h-80 overflow-y-auto divide-y divide-slate-100">
                    {alerts.length === 0 ? (
                      <div className="p-6 text-center text-xs text-slate-500">
                        Tidak ada notifikasi terbaru
                      </div>
                    ) : (
                      alerts.map((item) => {
                        const restockQty = calculateRestockNeeded(
                          item.currentStock,
                          item.minimumStock
                        );
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => {
                              setNotifOpen(false);
                              onInspectItem(item.id);
                            }}
                            className="w-full text-left px-4 py-3 hover:bg-slate-50 transition-colors flex flex-col gap-1"
                          >
                            <div className="flex items-center justify-between gap-3 w-full">
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-slate-900 truncate">
                                  {item.name}
                                </p>
                                <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                  Sisa:{' '}
                                  <strong className="text-slate-800">
                                    {item.currentStock} {item.unit}
                                  </strong>{' '}
                                  · Min: {item.minimumStock} {item.unit}
                                </p>
                              </div>
                              <StockStatusTag status={item.stockStatus} />
                            </div>
                            {restockQty > 0 && (
                              <p className="text-[11px] text-[#0D59F2] font-medium leading-snug">
                                {item.name} sisa {item.currentStock} sedangkan stok minimal {item.minimumStock}, perlu di-stok lagi sebanyak{' '}
                                <strong className="font-mono font-bold tabular-nums">
                                  {restockQty} {item.unit}
                                </strong>
                              </p>
                            )}
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>
              )}
            </div>

            {/* Pill-Shaped User Profile Badge matching Reference Image */}
            <div className="relative" ref={profileRef}>
              <button
                type="button"
                onClick={() => {
                  setProfileOpen((v) => !v);
                  setNotifOpen(false);
                }}
                aria-label="Menu profil pengguna"
                aria-expanded={profileOpen}
                className="flex items-center gap-1.5 sm:gap-2.5 pl-1.5 pr-2 sm:pr-2.5 py-1 rounded-full border border-slate-200 bg-white hover:bg-slate-50 transition-colors shadow-2xs"
              >
                <div className="w-8 h-8 rounded-full bg-gradient-to-br from-[#0D59F2] to-blue-800 text-white text-xs font-bold flex items-center justify-center shrink-0">
                  {initials}
                </div>
                <span className="hidden sm:inline-block text-xs font-semibold text-slate-800 max-w-[140px] truncate">
                  {user.fullName}
                </span>
                <span className="px-2 sm:px-2.5 py-0.5 text-[11px] font-semibold rounded-full bg-[#EBF2FF] text-[#0D59F2]">
                  {user.role === 'ADMIN' ? 'Admin' : 'User'}
                </span>
              </button>

              {profileOpen && (
                <div className="fixed right-3 left-auto top-[68px] w-[min(17rem,calc(100vw-1.5rem))] sm:absolute sm:right-0 sm:top-full sm:mt-2 sm:w-64 bg-white border border-slate-200 rounded-2xl shadow-lg overflow-hidden z-40">
                  <div className="px-4 py-3.5 border-b border-slate-100">
                    <p className="text-sm font-bold text-slate-900 truncate">{user.fullName}</p>
                    <p className="text-xs text-slate-500 truncate">@{user.username} · {user.email}</p>
                    <p className="text-[11px] text-slate-500 mt-1.5">
                      Role:{' '}
                      <strong className="text-[#0D59F2]">
                        {user.role === 'ADMIN' ? 'Admin (Akses Penuh)' : 'User (Read-Only)'}
                      </strong>
                    </p>
                  </div>
                  <div className="p-1.5 space-y-1">
                    {user.role === 'ADMIN' && (
                      <button
                        type="button"
                        onClick={() => {
                          setProfileOpen(false);
                          onNavigate('users');
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 hover:bg-slate-100 rounded-xl transition-colors"
                      >
                        <Users className="w-4 h-4 text-[#0D59F2]" />
                        Kelola & Tambah Role User
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        onLogout();
                      }}
                      className="w-full flex items-center gap-2 px-3 py-2 text-xs font-semibold text-red-600 hover:bg-red-50 rounded-xl transition-colors"
                    >
                      <LogOut className="w-4 h-4" />
                      Keluar dari Sistem
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {/* Page Main Content */}
        <main className="flex-1 p-3 sm:p-6 lg:p-7 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
