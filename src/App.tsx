import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, X } from 'lucide-react';
import { apiRequest, setAuthToken } from './lib/api';
import {
  clearFirestoreError,
  FIRESTORE_DATABASE_ID,
  subscribeFirestoreErrors,
  type FirestoreErrorInfo,
} from './lib/firebase';
import {
  parseAssetQrScanParams,
  parseLocationQrScanParams,
  type ScannedAssetQrData,
  type ScannedLocationQrData,
} from './shared/inventoryRules';
import type { AppSettings, AuthUser, InventoryItem } from './shared/types';
import { AuthScreen } from './components/AuthScreen';
import { LayoutShell, type NavPageKey } from './components/LayoutShell';
import { PublicAssetQrPage } from './components/PublicAssetQrPage';
import { PublicLocationQrPage } from './components/PublicLocationQrPage';
import { ToastContainer, type ToastItem } from './components/ui/CommonUI';
import { DashboardPage } from './pages/DashboardPage';
import { ItemsPage } from './pages/ItemsPage';
import { AssetDashboardPage } from './pages/AssetDashboardPage';
import { AssetsPage } from './pages/AssetsPage';
import { AssetLocationsPage } from './pages/AssetLocationsPage';
import { AssetMovementsPage } from './pages/AssetMovementsPage';
import { StockTransactionsPage } from './pages/StockTransactionsPage';
import { PurchasesPage } from './pages/PurchasesPage';
import { ReportsPage } from './pages/ReportsPage';
import { ActivityLogPage } from './pages/ActivityLogPage';
import { UsersPage } from './pages/UsersPage';
import { SettingsPage } from './pages/SettingsPage';

function FirestoreErrorBanner({
  errorInfo,
  onDismiss,
}: {
  errorInfo: FirestoreErrorInfo | null;
  onDismiss: () => void;
}) {
  if (!errorInfo) return null;
  return (
    <div
      role="alert"
      data-testid="firestore-error-banner"
      className="fixed top-0 inset-x-0 z-50 bg-red-600 text-white px-4 py-3 shadow-lg border-b border-red-800"
    >
      <div className="max-w-7xl mx-auto flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5 text-xs sm:text-sm">
          <AlertTriangle className="w-5 h-5 shrink-0 mt-0.5 text-red-100" />
          <div>
            <p className="font-bold">
              Firestore Error ({errorInfo.operationType.toUpperCase()} — {errorInfo.path || 'root'})
            </p>
            <p className="mt-0.5 font-mono text-xs text-red-50 break-all">
              {errorInfo.error}
            </p>
            <p className="mt-0.5 text-[11px] text-red-200">
              Database ID: {errorInfo.databaseId || FIRESTORE_DATABASE_ID}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          className="p-1 rounded-lg hover:bg-red-700 text-red-100 transition-colors shrink-0"
          aria-label="Tutup pesan error Firestore"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}

export default function App() {
  const [scannedQrAsset, setScannedQrAsset] = useState<ScannedAssetQrData | null>(() =>
    typeof window !== 'undefined' ? parseAssetQrScanParams(window.location.search) : null
  );
  const [scannedQrLocation, setScannedQrLocation] = useState<ScannedLocationQrData | null>(() =>
    typeof window !== 'undefined' ? parseLocationQrScanParams(window.location.search) : null
  );
  const [bootLoading, setBootLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [activePage, setActivePage] = useState<NavPageKey>('dashboard');
  const [inspectItemId, setInspectItemId] = useState<number | null>(null);
  const [prefillPurchaseItems, setPrefillPurchaseItems] = useState<Array<{
    itemId: number;
    quantity: number;
  }> | null>(null);
  const [assetNavOptions, setAssetNavOptions] = useState<{
    locationFilter?: string | null;
    openDetailAssetId?: number | null;
    openCreateModal?: boolean;
    subView?: 'data' | 'locations' | 'reports' | null;
  }>({});
  const [refreshKey, setRefreshKey] = useState(0);
  const [firestoreError, setFirestoreError] = useState<FirestoreErrorInfo | null>(null);

  const [alerts, setAlerts] = useState<InventoryItem[]>([]);
  const [settings, setSettings] = useState<AppSettings>({
    companyName: 'Web Inventaris PeTIK Depok',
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
    }, 6000);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    const unsubscribe = subscribeFirestoreErrors((errInfo) => {
      setFirestoreError(errInfo);
      if (errInfo) {
        addToast('error', `Firestore Error [${errInfo.operationType} ${errInfo.path}]: ${errInfo.error}`);
      }
    });
    return () => unsubscribe();
  }, [addToast]);

  const fetchSetupStatus = useCallback(async () => {
    try {
      const res = await apiRequest<{ needsSetup: boolean; companyName: string }>(
        '/api/auth/setup-status'
      );
      setNeedsSetup(res.needsSetup);
      if (res.companyName) {
        setSettings((prev) => ({ ...prev, companyName: res.companyName }));
      }
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      addToast('error', `Gagal membaca status Firestore: ${rawMessage}`);
    } finally {
      setBootLoading(false);
    }
  }, [addToast]);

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
    } catch (err) {
      const rawMessage = err instanceof Error ? err.message : String(err);
      addToast('error', `Gagal memuat data Firestore: ${rawMessage}`);
    }
  }, [addToast]);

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

  const handleNavigateToAssets = useCallback(
    (options?: {
      locationFilter?: string;
      openDetailAssetId?: number;
      openCreateModal?: boolean;
      subView?: 'data' | 'locations' | 'reports';
    }) => {
      setAssetNavOptions({
        locationFilter: options?.locationFilter || null,
        openDetailAssetId: options?.openDetailAssetId || null,
        openCreateModal: Boolean(options?.openCreateModal),
        subView: options?.subView || null,
      });
      setActivePage('assets');
    },
    []
  );

  const handleClearAssetNavOptions = useCallback(() => {
    setAssetNavOptions({});
  }, []);

  const handleDataChanged = useCallback(() => {
    setRefreshKey((k) => k + 1);
  }, []);

  const handleExitQrView = useCallback(() => {
    setScannedQrAsset(null);
    setScannedQrLocation(null);
    if (
      typeof window !== 'undefined' &&
      (window.location.search.includes('qr=1') || window.location.search.includes('qrloc=1'))
    ) {
      window.history.replaceState({}, document.title, window.location.pathname);
    }
  }, []);

  // When a user scans an Asset QR Code on their phone/browser, display the Public Asset Info page immediately without requiring login
  if (scannedQrAsset) {
    return (
      <PublicAssetQrPage
        initialData={scannedQrAsset}
        companyName={settings.companyName}
        onExitQrView={handleExitQrView}
      />
    );
  }

  // When a user scans a Location QR Code on their phone/browser, display the Public Location & Asset List page immediately
  if (scannedQrLocation) {
    return (
      <PublicLocationQrPage
        initialData={scannedQrLocation}
        companyName={settings.companyName}
        onExitQrView={handleExitQrView}
      />
    );
  }

  if (bootLoading) {
    return (
      <div className="min-h-screen bg-slate-50 flex flex-col items-center justify-center gap-3 p-4">
        <FirestoreErrorBanner errorInfo={firestoreError} onDismiss={clearFirestoreError} />
        <div className="text-sm text-slate-500">
          Menghubungkan ke Cloud Firestore ({FIRESTORE_DATABASE_ID})...
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <FirestoreErrorBanner errorInfo={firestoreError} onDismiss={clearFirestoreError} />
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
      <FirestoreErrorBanner errorInfo={firestoreError} onDismiss={clearFirestoreError} />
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
            onCreatePurchaseFromRestock={(itemsToRestock) => {
              setPrefillPurchaseItems(itemsToRestock);
              setActivePage('purchases');
            }}
            refreshKey={refreshKey}
          />
        )}
        {activePage === 'items' && (
          <ItemsPage
            user={user}
            initialInspectItemId={inspectItemId}
            onClearInspectItem={() => setInspectItemId(null)}
            onDataChanged={handleDataChanged}
            onToast={addToast}
          />
        )}
        {activePage === 'asset-dashboard' && (
          <AssetDashboardPage
            user={user}
            refreshKey={refreshKey}
            onNavigateToAssets={handleNavigateToAssets}
            onNavigatePage={handleNavigate}
            onDataChanged={handleDataChanged}
            onToast={addToast}
          />
        )}
        {activePage === 'assets' && (
          <AssetsPage
            user={user}
            companyName={settings.companyName}
            initialLocationFilter={assetNavOptions.locationFilter}
            initialDetailAssetId={assetNavOptions.openDetailAssetId}
            initialOpenCreateModal={assetNavOptions.openCreateModal}
            initialSubView={assetNavOptions.subView}
            onClearInitialOptions={handleClearAssetNavOptions}
            onPreviewQrScan={(qrData) => setScannedQrAsset(qrData)}
            onDataChanged={handleDataChanged}
            onToast={addToast}
          />
        )}
        {activePage === 'asset-locations' && (
          <AssetLocationsPage
            user={user}
            companyName={settings.companyName}
            onPreviewLocationQrScan={(qrLocData) => setScannedQrLocation(qrLocData)}
            onNotify={(msg, type) => addToast(type || 'success', msg)}
          />
        )}
        {activePage === 'asset-movements' && (
          <AssetMovementsPage
            user={user}
            onNotify={(msg, type) => addToast(type || 'success', msg)}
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
          <PurchasesPage
            user={user}
            initialPrefillItems={prefillPurchaseItems}
            onClearPrefillItems={() => setPrefillPurchaseItems(null)}
            onDataChanged={handleDataChanged}
            onToast={addToast}
          />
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
