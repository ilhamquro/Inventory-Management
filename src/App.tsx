import React, { useCallback, useEffect, useState } from 'react';
import { apiRequest, setAuthToken } from './lib/api';
import type { AppSettings, AuthUser, InventoryItem } from './shared/types';
import { AuthScreen } from './components/AuthScreen';
import { LayoutShell, type NavPageKey } from './components/LayoutShell';
import { ToastContainer, type ToastItem } from './components/ui/CommonUI';
import { DashboardPage } from './pages/DashboardPage';
import { ItemsPage } from './pages/ItemsPage';
import { AssetsPage } from './pages/AssetsPage';
import { StockTransactionsPage } from './pages/StockTransactionsPage';
import { PurchasesPage } from './pages/PurchasesPage';
import { ReportsPage } from './pages/ReportsPage';
import { ActivityLogPage } from './pages/ActivityLogPage';
import { UsersPage } from './pages/UsersPage';
import { SettingsPage } from './pages/SettingsPage';

export default function App() {
  const [bootLoading, setBootLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activePage, setActivePage] = useState<NavPageKey>('dashboard');
  const [inspectItemId, setInspectItemId] = useState<number | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const [alerts, setAlerts] = useState<InventoryItem[]>([]);
  const [settings, setSettings] = useState<AppSettings>({
    companyName: 'Web Inventoris PeTIK Depok',
    defaultMinimumStock: 7,
    currency: 'IDR',
    lowStockAlertEnabled: true,
    receiptMaxSizeMb: 5,
  });
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const addToast = useCallback((type: 'success' | 'error' | 'info', message: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, type, message }]);
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const fetchSetupStatus = useCallback(async () => {
    try {
      const res = await apiRequest<{ needsSetup: boolean; companyName: string }>(
        '/api/auth/setup-status'
      );
      setNeedsSetup(res.needsSetup);
      if (res.companyName) {
        setSettings((prev) => ({ ...prev, companyName: res.companyName }));
      }
    } catch {
      // keep defaults
    } finally {
      setBootLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSetupStatus();
  }, [fetchSetupStatus]);

  const loadGlobalData = useCallback(async () => {
    try {
      const [alertsRes, settingsRes] = await Promise.all([
        apiRequest<{ data: InventoryItem[] }>('/api/alerts'),
        apiRequest<{ data: AppSettings }>('/api/settings'),
      ]);
      setAlerts(alertsRes.data);
      setSettings(settingsRes.data);
    } catch {
      // ignore if session expired
    }
  }, []);

  useEffect(() => {
    if (user) {
      loadGlobalData();
    }
  }, [user, refreshKey, loadGlobalData]);

  const handleAuthenticated = (token: string, authedUser: AuthUser) => {
    setAuthToken(token);
    setUser(authedUser);
    setNeedsSetup(false);
    setActivePage('dashboard');
    setRefreshKey((k) => k + 1);
    addToast('success', `Selamat datang, ${authedUser.fullName}.`);
  };

  const handleLogout = async () => {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore logout transport error
    } finally {
      setAuthToken(null);
      setUser(null);
      setAlerts([]);
      setActivePage('dashboard');
      fetchSetupStatus();
      addToast('info', 'Anda telah keluar dari sistem.');
    }
  };

  const handleNavigate = (page: NavPageKey) => {
    if ((page === 'users' || page === 'settings') && user?.role !== 'ADMIN') {
      addToast('error', 'Halaman ini hanya dapat diakses oleh Administrator.');
      return;
    }
    setActivePage(page);
  };

  const handleInspectItem = (itemId: number) => {
    setInspectItemId(itemId);
    setActivePage('items');
  };

  const handleDataChanged = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm text-slate-500">Memuat Sistem Manajemen Inventaris...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen
          needsSetup={needsSetup}
          companyName={settings.companyName}
          onAuthenticated={handleAuthenticated}
        />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <>
      <LayoutShell
        user={user}
        companyName={settings.companyName}
        activePage={activePage}
        alerts={settings.lowStockAlertEnabled ? alerts : []}
        onNavigate={handleNavigate}
        onInspectItem={handleInspectItem}
        onLogout={handleLogout}
      >
        {activePage === 'dashboard' && (
          <DashboardPage
            user={user}
            onNavigate={handleNavigate}
            onInspectItem={handleInspectItem}
            refreshKey={refreshKey}
          />
        )}
        {activePage === 'items' && (
          <ItemsPage
            user={user}
            defaultMinimumStock={settings.defaultMinimumStock}
            initialInspectItemId={inspectItemId}
            onClearInspectItem={() => setInspectItemId(null)}
            onDataChanged={handleDataChanged}
            onToast={addToast}
          />
        )}
        {activePage === 'assets' && (
          <AssetsPage
            user={user}
            companyName={settings.companyName}
            onDataChanged={handleDataChanged}
            onToast={addToast}
          />
        )}
        {activePage === 'stock-in' && (
          <StockTransactionsPage
            type="IN"
            user={user}
            onDataChanged={handleDataChanged}
            onToast={addToast}
          />
        )}
        {activePage === 'stock-out' && (
          <StockTransactionsPage
            type="OUT"
            user={user}
            onDataChanged={handleDataChanged}
            onToast={addToast}
          />
        )}
        {activePage === 'purchases' && (
          <PurchasesPage user={user} onDataChanged={handleDataChanged} onToast={addToast} />
        )}
        {activePage === 'reports' && (
          <ReportsPage user={user} companyName={settings.companyName} onToast={addToast} />
        )}
        {activePage === 'activity-log' && <ActivityLogPage onToast={addToast} />}
        {activePage === 'users' && user.role === 'ADMIN' && (
          <UsersPage
            currentUser={user}
            onDataChanged={handleDataChanged}
            onToast={addToast}
          />
        )}
        {activePage === 'settings' && user.role === 'ADMIN' && (
          <SettingsPage
            settings={settings}
            onSettingsUpdated={(next) => {
              setSettings(next);
              handleDataChanged();
            }}
            onToast={addToast}
          />
        )}
      </LayoutShell>
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
