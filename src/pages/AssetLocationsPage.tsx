import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Boxes,
  ChevronRight,
  Download,
  ExternalLink,
  Eye,
  FolderTree,
  MapPin,
  Pencil,
  Plus,
  Printer,
  Search,
  Trash2,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  AssetLocation,
  AuthUser,
  FixedAsset,
  LocationIconKey,
} from '../shared/types';
import {
  buildLocationQrScanUrl,
  formatCurrencyIDR,
  formatDateID,
  inferLocationIconKey,
  parseLocationQrScanParams,
  type ScannedLocationQrData,
} from '../shared/inventoryRules';
import { LOCATION_ICON_OPTIONS, LocationIcon } from '../components/LocationIcon';
import { Modal } from '../components/ui/CommonUI';

interface AssetLocationsPageProps {
  user: AuthUser;
  companyName: string;
  onPreviewLocationQrScan?: (data: ScannedLocationQrData) => void;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

interface AssetsFetchResponse {
  allActiveAssets?: FixedAsset[];
  assetLocations?: AssetLocation[];
}

export function AssetLocationsPage({
  user,
  companyName,
  onPreviewLocationQrScan,
  onNotify,
}: AssetLocationsPageProps) {
  const isAdmin = user.role === 'ADMIN';
  const [loading, setLoading] = useState(true);
  const [locations, setLocations] = useState<AssetLocation[]>([]);
  const [allActiveAssets, setAllActiveAssets] = useState<FixedAsset[]>([]);
  const [search, setSearch] = useState('');

  // Collapse/Expand state for parent locations (stores parent location IDs that are collapsed)
  const [collapsedIds, setCollapsedIds] = useState<Set<number>>(new Set());

  // Form Modal State
  const [formOpen, setFormOpen] = useState(false);
  const [editingLocation, setEditingLocation] = useState<AssetLocation | null>(null);
  const [nameInput, setNameInput] = useState('');
  const [selectedParentId, setSelectedParentId] = useState<number>(0);
  const [iconKeyInput, setIconKeyInput] = useState<LocationIconKey>('building');
  const [autoIcon, setAutoIcon] = useState(true);
  const [descriptionInput, setDescriptionInput] = useState('');
  const [submitting, setSubmitting] = useState(false);

  // Inline "+ Tambah Lokasi Utama" state inside Add/Edit Modal
  const [addingMainLocation, setAddingMainLocation] = useState(false);
  const [newMainLocationName, setNewMainLocationName] = useState('');
  const [savingMainLocation, setSavingMainLocation] = useState(false);

  // View Modal State (shows details + assets in location + QR Lokasi)
  const [viewingLocation, setViewingLocation] = useState<AssetLocation | null>(null);
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [qrScanUrl, setQrScanUrl] = useState('');

  // Delete Modal State
  const [deletingLocation, setDeletingLocation] = useState<AssetLocation | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [locRes, assetsRes] = await Promise.all([
        apiRequest<{ data: AssetLocation[] }>('/api/assets/locations'),
        apiRequest<AssetsFetchResponse>('/api/assets?page=1&pageSize=10'),
      ]);
      setLocations(locRes.data || []);
      setAllActiveAssets(assetsRes.allActiveAssets || []);
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal memuat lokasi asset.', 'error');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const getAssetsAtLocation = useCallback(
    (loc: AssetLocation): FixedAsset[] => {
      const fpLower = (loc.fullPath || loc.name).trim().toLowerCase();
      const nmLower = loc.name.trim().toLowerCase();
      return allActiveAssets.filter((a) => {
        const aLoc = (a.location || '').trim().toLowerCase();
        return (
          aLoc === fpLower ||
          (loc.parentId === 0 && aLoc === nmLower) ||
          aLoc.startsWith(`${fpLower} - `)
        );
      });
    },
    [allActiveAssets]
  );

  // Build QR code whenever viewingLocation is opened
  useEffect(() => {
    if (!viewingLocation) {
      setQrDataUrl('');
      setQrScanUrl('');
      return;
    }

    const origin =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'http://localhost:3000';
    const assetsInLoc = getAssetsAtLocation(viewingLocation);
    const scanUrl = buildLocationQrScanUrl(viewingLocation, assetsInLoc, origin);
    setQrScanUrl(scanUrl);

    let active = true;
    import('qrcode')
      .then((QRCode) =>
        QRCode.toDataURL(scanUrl, {
          width: 300,
          margin: 2,
          color: {
            dark: '#0F172A',
            light: '#FFFFFF',
          },
        })
      )
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setQrDataUrl('');
      });

    return () => {
      active = false;
    };
  }, [viewingLocation, getAssetsAtLocation]);

  // Main / Parent locations available in dropdown
  const availableParentLocations = useMemo(() => {
    return locations.filter((l) => !editingLocation || l.id !== editingLocation.id);
  }, [locations, editingLocation]);

  const openCreateModal = (presetParentId = 0) => {
    setEditingLocation(null);
    setNameInput('');
    const defaultParentId =
      presetParentId > 0
        ? presetParentId
        : locations.length > 0
        ? locations[0].id
        : 0;
    setSelectedParentId(defaultParentId);
    setIconKeyInput('building');
    setAutoIcon(true);
    setDescriptionInput('');
    setNewMainLocationName('');
    setAddingMainLocation(locations.length === 0);
    setFormOpen(true);
  };

  const openEditModal = (loc: AssetLocation) => {
    setEditingLocation(loc);
    setNameInput(loc.name);
    setSelectedParentId(loc.parentId || 0);
    setIconKeyInput(loc.iconKey || inferLocationIconKey(loc.fullPath));
    setAutoIcon(false);
    setDescriptionInput(loc.description || '');
    setNewMainLocationName('');
    setAddingMainLocation(false);
    setFormOpen(true);
  };

  const handleNameChange = (val: string) => {
    setNameInput(val);
    if (autoIcon) {
      setIconKeyInput(inferLocationIconKey(val));
    }
  };

  const handleQuickAddMainLocation = async () => {
    const cleanMain = newMainLocationName.trim();
    if (cleanMain.length < 2) {
      onNotify('Nama Lokasi Utama minimal 2 karakter.', 'error');
      return;
    }

    setSavingMainLocation(true);
    try {
      const res = await apiRequest<{
        data: AssetLocation;
        locations?: AssetLocation[];
      }>('/api/assets/locations', {
        method: 'POST',
        body: {
          name: cleanMain,
          parentId: 0,
          iconKey: inferLocationIconKey(cleanMain),
          description: '',
        },
      });
      const updatedList = res.locations || [...locations, res.data];
      setLocations(updatedList);
      setSelectedParentId(res.data.id);
      setNewMainLocationName('');
      setAddingMainLocation(false);
      onNotify(`Lokasi Utama "${cleanMain}" berhasil ditambahkan.`);
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Gagal menambahkan Lokasi Utama.',
        'error'
      );
    } finally {
      setSavingMainLocation(false);
    }
  };

  const handleSaveLocation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (locations.length === 0 && !editingLocation) {
      onNotify('Harap tambahkan Lokasi Utama terlebih dahulu.', 'error');
      setAddingMainLocation(true);
      return;
    }
    if (nameInput.trim().length < 2) {
      onNotify('Nama lokasi minimal 2 karakter.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        name: nameInput.trim(),
        parentId: selectedParentId,
        iconKey: iconKeyInput,
        description: descriptionInput.trim(),
      };

      if (editingLocation) {
        await apiRequest(`/api/assets/locations/${editingLocation.id}`, {
          method: 'PUT',
          body: payload,
        });
        onNotify(`Lokasi "${nameInput.trim()}" berhasil diperbarui.`);
      } else {
        await apiRequest('/api/assets/locations', {
          method: 'POST',
          body: payload,
        });
        onNotify(`Lokasi "${nameInput.trim()}" berhasil ditambahkan.`);
      }

      setFormOpen(false);
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menyimpan lokasi.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteLocation = async () => {
    if (!deletingLocation) return;
    setSubmitting(true);
    try {
      await apiRequest(`/api/assets/locations/${deletingLocation.id}`, {
        method: 'DELETE',
      });
      onNotify(`Lokasi "${deletingLocation.name}" berhasil dihapus.`);
      setDeletingLocation(null);
      await loadData();
    } catch (err) {
      onNotify(err instanceof Error ? err.message : 'Gagal menghapus lokasi.', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDownloadQr = (loc: AssetLocation) => {
    if (!qrDataUrl) return;
    const link = document.createElement('a');
    link.href = qrDataUrl;
    const safeName = loc.fullPath.replace(/[^a-zA-Z0-9_-]/g, '_');
    link.download = `QR-Lokasi-${safeName}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    onNotify(`QR Code lokasi "${loc.name}" berhasil diunduh.`);
  };

  const handlePrintQr = (loc: AssetLocation) => {
    if (!qrDataUrl) return;
    const assetsInLoc = getAssetsAtLocation(loc);
    const printFrame = document.createElement('iframe');
    printFrame.style.position = 'fixed';
    printFrame.style.right = '0';
    printFrame.style.bottom = '0';
    printFrame.style.width = '0';
    printFrame.style.height = '0';
    printFrame.style.border = '0';
    document.body.appendChild(printFrame);

    const doc = printFrame.contentWindow?.document;
    if (!doc) return;

    doc.open();
    doc.write(`
      <!DOCTYPE html>
      <html>
        <head>
          <title>Cetak QR Lokasi - ${loc.name}</title>
          <style>
            body {
              font-family: 'Inter', -apple-system, BlinkMacSystemFont, sans-serif;
              margin: 0;
              padding: 24px;
              color: #0F172A;
            }
            .card {
              max-width: 360px;
              margin: 0 auto;
              border: 2px solid #0F172A;
              border-radius: 16px;
              padding: 20px;
              text-align: center;
            }
            .brand {
              font-size: 11px;
              font-weight: 800;
              letter-spacing: 0.08em;
              text-transform: uppercase;
              color: #0D59F2;
              margin-bottom: 8px;
            }
            .qr-img {
              width: 210px;
              height: 210px;
              margin: 8px auto;
              display: block;
            }
            .title {
              font-size: 17px;
              font-weight: 800;
              margin: 6px 0 2px;
            }
            .path {
              font-size: 12px;
              color: #475569;
              font-weight: 600;
              margin-bottom: 8px;
            }
            .badge {
              display: inline-block;
              background: #EBF2FF;
              color: #0D59F2;
              font-weight: 700;
              font-size: 11px;
              padding: 4px 10px;
              border-radius: 999px;
            }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="brand">${companyName || 'INVENTIK PeTIK Depok'} — LABEL QR LOKASI</div>
            <img class="qr-img" src="${qrDataUrl}" alt="QR Lokasi" />
            <div class="title">${loc.name}</div>
            <div class="path">${loc.fullPath}</div>
            <div class="badge">${assetsInLoc.length} Asset Terdaftar</div>
          </div>
        </body>
      </html>
    `);
    doc.close();

    setTimeout(() => {
      printFrame.contentWindow?.focus();
      printFrame.contentWindow?.print();
      setTimeout(() => {
        if (document.body.contains(printFrame)) {
          document.body.removeChild(printFrame);
        }
      }, 1500);
    }, 300);
  };

  // Build hierarchical tree structure & children lookup
  const { treeOrderedLocations, childrenMap, depthMap } = useMemo(() => {
    const byId = new Map<number, AssetLocation>();
    for (const l of locations) byId.set(l.id, l);

    const cMap = new Map<number, AssetLocation[]>();
    for (const l of locations) {
      const pid = l.parentId && byId.has(l.parentId) ? l.parentId : 0;
      const arr = cMap.get(pid) || [];
      arr.push(l);
      cMap.set(pid, arr);
    }

    for (const [, arr] of cMap) {
      arr.sort((a, b) => a.name.localeCompare(b.name, 'id'));
    }

    const ordered: AssetLocation[] = [];
    const dMap = new Map<number, number>();
    const visited = new Set<number>();

    const walk = (parentId: number, depth: number) => {
      const kids = cMap.get(parentId) || [];
      for (const kid of kids) {
        if (visited.has(kid.id)) continue;
        visited.add(kid.id);
        dMap.set(kid.id, depth);
        ordered.push(kid);
        walk(kid.id, depth + 1);
      }
    };

    walk(0, 0);

    // Include any orphan nodes if present
    for (const l of locations) {
      if (!visited.has(l.id)) {
        visited.add(l.id);
        dMap.set(l.id, 0);
        ordered.push(l);
      }
    }

    return {
      treeOrderedLocations: ordered,
      childrenMap: cMap,
      depthMap: dMap,
    };
  }, [locations]);

  const toggleCollapse = (locId: number) => {
    setCollapsedIds((prev) => {
      const next = new Set(prev);
      if (next.has(locId)) {
        next.delete(locId);
      } else {
        next.add(locId);
      }
      return next;
    });
  };

  // Root locations for hierarchical accordion tree (or flat filtered list when searching)
  const { rootLocations, isSearching } = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (q) {
      return {
        rootLocations: treeOrderedLocations.filter(
          (l) =>
            l.name.toLowerCase().includes(q) ||
            l.fullPath.toLowerCase().includes(q) ||
            (l.description || '').toLowerCase().includes(q)
        ),
        isSearching: true,
      };
    }

    const byId = new Map<number, AssetLocation>();
    for (const l of locations) byId.set(l.id, l);

    const roots = locations
      .filter((l) => !l.parentId || !byId.has(l.parentId))
      .sort((a, b) => a.name.localeCompare(b.name, 'id'));

    return {
      rootLocations: roots,
      isSearching: false,
    };
  }, [treeOrderedLocations, locations, search]);

  const renderLocationNode = (loc: AssetLocation, depth: number): React.ReactNode => {
    const isChildLocation = depth > 0 || Boolean(loc.parentId && loc.parentId > 0);
    const children = isSearching ? [] : childrenMap.get(loc.id) || [];
    const hasChildren = (childrenMap.get(loc.id) || []).length > 0;
    const isCollapsed = collapsedIds.has(loc.id);
    const assetsInLoc = getAssetsAtLocation(loc);

    return (
      <div key={loc.id} data-testid={`location-node-${loc.id}`}>
        <div
          data-testid={`location-row-${loc.id}`}
          className="grid grid-cols-[44%_24%_16%_16%] items-center h-14 border-b border-slate-100 hover:bg-slate-50/70 transition-colors text-xs"
        >
          {/* Col 1: Lokasi */}
          <div className="px-4 min-w-0">
            <div
              className="flex items-center gap-2.5 min-w-0"
              style={{ paddingLeft: `${depth * 24}px` }}
            >
              {hasChildren && !isSearching ? (
                <button
                  type="button"
                  onClick={() => toggleCollapse(loc.id)}
                  data-testid={`collapse-location-btn-${loc.id}`}
                  title={isCollapsed ? 'Tampilkan Sub-Lokasi' : 'Sembunyikan Sub-Lokasi'}
                  className="w-6 h-6 rounded-lg flex items-center justify-center text-slate-500 hover:text-[#0D59F2] hover:bg-blue-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#0D59F2]/30 transition-colors shrink-0"
                >
                  <ChevronRight
                    className={`w-4 h-4 transition-transform duration-300 ease-in-out ${
                      isCollapsed ? 'rotate-0' : 'rotate-90'
                    }`}
                  />
                </button>
              ) : (
                <span className="w-6 h-6 flex items-center justify-center text-slate-300 shrink-0">
                  <ChevronRight className="w-3.5 h-3.5" />
                </span>
              )}

              <div
                data-testid={`location-icon-box-${loc.id}`}
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 transition-colors ${
                  isChildLocation
                    ? 'bg-slate-100 text-slate-500'
                    : 'bg-[#EBF2FF] text-[#0D59F2]'
                }`}
              >
                <LocationIcon
                  iconKey={loc.iconKey}
                  locationName={loc.fullPath}
                  className="w-4 h-4"
                />
              </div>

              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5 min-w-0">
                  <p
                    data-testid={`location-name-text-${loc.id}`}
                    className={`truncate ${
                      isChildLocation
                        ? 'font-normal text-slate-700'
                        : 'font-bold text-slate-900'
                    }`}
                  >
                    {loc.name}
                  </p>
                  {hasChildren && (
                    <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded-md bg-slate-100 text-slate-600 shrink-0">
                      {(childrenMap.get(loc.id) || []).length} sub
                    </span>
                  )}
                </div>
                {loc.description && (
                  <p className="text-[11px] text-slate-500 truncate">{loc.description}</p>
                )}
              </div>
            </div>
          </div>

          {/* Col 2: Lokasi Utama */}
          <div className="px-4 min-w-0 text-slate-600 flex items-center">
            {loc.parentName ? (
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-medium text-[11px] truncate max-w-full">
                <FolderTree className="w-3 h-3 text-slate-500 shrink-0" />
                <span className="truncate">{loc.parentName}</span>
              </span>
            ) : (
              <span className="text-[11px] text-slate-400 font-medium">Lokasi Utama</span>
            )}
          </div>

          {/* Col 3: Jumlah Asset */}
          <div className="px-4 flex items-center justify-center">
            <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#EBF2FF] text-[#0D59F2] font-bold text-xs whitespace-nowrap">
              <Boxes className="w-3.5 h-3.5 shrink-0" />
              {assetsInLoc.length} Asset
            </span>
          </div>

          {/* Col 4: Aksi */}
          <div className="px-4 flex items-center justify-end gap-1.5">
            <button
              type="button"
              onClick={() => setViewingLocation(loc)}
              data-testid={`view-location-btn-${loc.id}`}
              title="Lihat Detail & QR Lokasi"
              className="p-1.5 rounded-lg text-[#0D59F2] bg-[#EBF2FF] hover:bg-blue-100 transition-colors"
            >
              <Eye className="w-3.5 h-3.5" />
            </button>

            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => openEditModal(loc)}
                  data-testid={`edit-location-btn-${loc.id}`}
                  title="Edit Lokasi"
                  className="p-1.5 rounded-lg text-amber-600 bg-amber-50 hover:bg-amber-100 transition-colors"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  onClick={() => setDeletingLocation(loc)}
                  data-testid={`delete-location-btn-${loc.id}`}
                  title="Hapus Lokasi"
                  className="p-1.5 rounded-lg text-rose-600 bg-rose-50 hover:bg-rose-100 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Single Smooth Accordion Drawer for all children of this parent location */}
        {children.length > 0 && (
          <div
            data-testid={`location-children-drawer-${loc.id}`}
            aria-hidden={isCollapsed}
            className={`grid transition-[grid-template-rows,opacity] duration-300 ease-in-out ${
              isCollapsed
                ? 'grid-rows-[0fr] opacity-0 pointer-events-none select-none'
                : 'grid-rows-[1fr] opacity-100'
            }`}
          >
            <div className="overflow-hidden">
              {children.map((child) => renderLocationNode(child, depth + 1))}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div data-testid="asset-locations-page" className="space-y-4">
      {/* Header */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
            Lokasi Asset
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Kelola lokasi utama dan sub-lokasi penempatan asset beserta QR Code Lokasi.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            data-testid="add-location-btn"
            onClick={() => openCreateModal(0)}
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#0D59F2] text-white hover:bg-blue-700 transition-colors shadow-xs shrink-0"
          >
            <Plus className="w-4 h-4" />
            Tambah Lokasi
          </button>
        )}
      </div>

      {/* Filter & Summary Bar */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari lokasi (contoh: PeTIK, Kantor, Parkiran)..."
            data-testid="search-location-input"
            className="w-full pl-9 pr-3.5 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#0D59F2]"
          />
        </div>

        <div className="flex items-center gap-2 text-xs text-slate-600">
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 font-semibold text-slate-700">
            <MapPin className="w-3.5 h-3.5 text-[#0D59F2]" />
            Total Lokasi: <strong>{locations.length}</strong>
          </span>
        </div>
      </div>

      {/* Locations Table with Unified Smooth Accordion Drawers */}
      <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-xs text-slate-400">
            Memuat daftar lokasi asset...
          </div>
        ) : rootLocations.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700">
              Belum ada lokasi asset yang ditemukan.
            </p>
            <p className="text-xs text-slate-500">
              Klik tombol Tambah Lokasi untuk menambahkan Lokasi Utama dan lokasi penempatan asset.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <div className="w-full min-w-[680px]" role="table" aria-label="Tabel Lokasi Asset">
              {/* Fixed 4-Column Table Header */}
              <div
                role="row"
                className="grid grid-cols-[44%_24%_16%_16%] items-center bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-bold uppercase tracking-wider text-slate-500"
              >
                <div role="columnheader" className="py-3 px-4">
                  Lokasi
                </div>
                <div role="columnheader" className="py-3 px-4">
                  Lokasi Utama
                </div>
                <div role="columnheader" className="py-3 px-4 text-center">
                  Jumlah Asset
                </div>
                <div role="columnheader" className="py-3 px-4 text-right">
                  Aksi
                </div>
              </div>

              {/* Hierarchical Rows & Unified Smooth Accordion Drawers */}
              <div>
                {rootLocations.map((loc) =>
                  renderLocationNode(loc, isSearching ? depthMap.get(loc.id) || 0 : 0)
                )}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Add / Edit Location Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingLocation ? `Edit Lokasi: ${editingLocation.name}` : 'Tambah Lokasi Asset'}
      >
        <form onSubmit={handleSaveLocation} className="space-y-4 text-xs">
          {/* Lokasi Utama Dropdown + Tombol Tambah Lokasi Utama */}
          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label
                htmlFor="location-parent-select"
                className="block font-semibold text-slate-700"
              >
                Lokasi Utama
              </label>
              <button
                type="button"
                onClick={() => setAddingMainLocation((prev) => !prev)}
                data-testid="toggle-add-main-location-btn"
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-[#EBF2FF] text-[#0D59F2] hover:bg-blue-100 transition-colors"
              >
                <Plus className="w-3 h-3" />
                <span>Tambah Lokasi Utama</span>
              </button>
            </div>

            {availableParentLocations.length === 0 ? (
              <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-800 text-[11px]">
                Lokasi Utama belum tersedia. Silakan tambahkan Lokasi Utama terlebih dahulu melalui form di bawah ini.
              </div>
            ) : (
              <select
                id="location-parent-select"
                value={selectedParentId}
                onChange={(e) => setSelectedParentId(Number(e.target.value) || 0)}
                data-testid="location-parent-select"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-[#0D59F2]"
              >
                {editingLocation && (
                  <option value={0}>— Jadikan sebagai Lokasi Utama —</option>
                )}
                {availableParentLocations.map((loc) => (
                  <option key={loc.id} value={loc.id}>
                    {loc.fullPath}
                  </option>
                ))}
              </select>
            )}

            {addingMainLocation && (
              <div
                className="p-3 rounded-xl bg-slate-50 border border-slate-200/90 space-y-2"
                data-testid="add-main-location-box"
              >
                <label className="block text-[11px] font-bold text-slate-700">
                  Tambah Lokasi Utama Baru
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={newMainLocationName}
                    onChange={(e) => setNewMainLocationName(e.target.value)}
                    placeholder="Contoh: PeTIK Depok, Gedung PLN Pintar, Kantor..."
                    data-testid="new-main-location-input"
                    className="flex-1 px-3 py-1.5 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-[#0D59F2]"
                  />
                  <button
                    type="button"
                    disabled={savingMainLocation}
                    onClick={handleQuickAddMainLocation}
                    data-testid="save-main-location-btn"
                    className="px-3 py-1.5 rounded-xl text-xs font-semibold bg-[#0D59F2] text-white hover:bg-blue-700 disabled:opacity-50 shrink-0"
                  >
                    {savingMainLocation ? 'Menyimpan...' : 'Simpan'}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Field: Lokasi (diganti dari Nama Lokasi) */}
          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Lokasi <span className="text-rose-500">*</span>
            </label>
            <input
              type="text"
              required
              value={nameInput}
              onChange={(e) => handleNameChange(e.target.value)}
              placeholder="Contoh: Kantor, Ruang Meeting, Parkiran, Dapur..."
              data-testid="location-name-input"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-[#0D59F2]"
            />
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Ikon Lokasi
            </label>
            <select
              value={iconKeyInput}
              onChange={(e) => {
                setAutoIcon(false);
                setIconKeyInput(e.target.value as LocationIconKey);
              }}
              data-testid="location-icon-select"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-[#0D59F2]"
            >
              {LOCATION_ICON_OPTIONS.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Keterangan Lokasi (Opsional)
            </label>
            <input
              type="text"
              value={descriptionInput}
              onChange={(e) => setDescriptionInput(e.target.value)}
              placeholder="Contoh: Area parkir kendaraan operasional & motor..."
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-[#0D59F2]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || (availableParentLocations.length === 0 && !editingLocation)}
              data-testid="save-location-submit-btn"
              className="px-4 py-2 rounded-xl text-xs font-semibold bg-[#0D59F2] text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? 'Menyimpan...' : editingLocation ? 'Simpan Perubahan' : 'Simpan Lokasi'}
            </button>
          </div>
        </form>
      </Modal>

      {/* View Detail Lokasi + QR Code Lokasi Modal */}
      <Modal
        open={Boolean(viewingLocation)}
        onClose={() => setViewingLocation(null)}
        title={viewingLocation ? `Detail Lokasi — ${viewingLocation.name}` : 'Detail Lokasi'}
        size="lg"
      >
        {viewingLocation && (
          <div className="space-y-4 text-xs" data-testid="view-location-modal">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Left: Location Information */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
                <div className="flex items-center gap-3">
                  <div className="w-11 h-11 rounded-2xl bg-[#EBF2FF] text-[#0D59F2] flex items-center justify-center shrink-0">
                    <LocationIcon
                      iconKey={viewingLocation.iconKey}
                      locationName={viewingLocation.fullPath}
                      className="w-5 h-5"
                    />
                  </div>
                  <div>
                    <p className="text-sm font-extrabold text-slate-900">
                      {viewingLocation.name}
                    </p>
                    <p className="text-[11px] text-slate-500">
                      {viewingLocation.parentName
                        ? `Lokasi Utama: ${viewingLocation.parentName}`
                        : 'Lokasi Utama'}
                    </p>
                  </div>
                </div>

                {viewingLocation.description && (
                  <p className="text-xs text-slate-600 border-t border-slate-200/70 pt-2.5">
                    {viewingLocation.description}
                  </p>
                )}

                <div className="pt-1">
                  <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-xl bg-[#EBF2FF] text-[#0D59F2] font-bold text-xs">
                    <Boxes className="w-3.5 h-3.5" />
                    {getAssetsAtLocation(viewingLocation).length} Asset di Lokasi Ini
                  </span>
                </div>
              </div>

              {/* Right: QR Code Lokasi */}
              <div className="flex flex-col items-center justify-center bg-slate-50 border border-slate-200/80 rounded-2xl p-4 text-center">
                {qrDataUrl ? (
                  <img
                    src={qrDataUrl}
                    alt={`QR Lokasi ${viewingLocation.name}`}
                    data-testid="location-qr-image"
                    className="w-36 h-36 rounded-xl border border-slate-200 bg-white p-2 shadow-2xs"
                  />
                ) : (
                  <div className="w-36 h-36 rounded-xl border border-slate-200 bg-white flex items-center justify-center text-slate-400">
                    Membuat QR...
                  </div>
                )}

                <p className="text-xs font-bold text-slate-900 mt-2">
                  QR Lokasi: {viewingLocation.name}
                </p>

                <div className="flex flex-wrap items-center justify-center gap-1.5 mt-3">
                  {qrScanUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        if (onPreviewLocationQrScan) {
                          try {
                            const urlObj = new URL(qrScanUrl);
                            const parsed = parseLocationQrScanParams(urlObj.search);
                            if (parsed) {
                              onPreviewLocationQrScan(parsed);
                              return;
                            }
                          } catch {
                            // fallback
                          }
                        }
                        window.location.href = qrScanUrl;
                      }}
                      data-testid="open-location-qr-scan-btn"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-[#EBF2FF] text-[#0D59F2] hover:bg-blue-100 transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Buka Halaman
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleDownloadQr(viewingLocation)}
                    disabled={!qrDataUrl}
                    data-testid="download-location-qr-btn"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 transition-colors disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Download
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePrintQr(viewingLocation)}
                    disabled={!qrDataUrl}
                    data-testid="print-location-qr-btn"
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-[11px] font-semibold bg-[#0D59F2] text-white hover:bg-blue-700 transition-colors disabled:opacity-50"
                  >
                    <Printer className="w-3.5 h-3.5" />
                    Cetak
                  </button>
                </div>
              </div>
            </div>

            {/* Daftar Asset di Lokasi */}
            <div className="space-y-2">
              <h4 className="text-xs font-bold text-slate-800">
                Daftar Asset di Lokasi {viewingLocation.name}
              </h4>
              {getAssetsAtLocation(viewingLocation).length === 0 ? (
                <div className="p-5 rounded-xl border border-dashed border-slate-200 text-center text-slate-500">
                  Belum ada asset yang ditempatkan di lokasi ini.
                </div>
              ) : (
                <div className="overflow-x-auto border border-slate-200/80 rounded-xl">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200/80 text-[11px] font-bold uppercase text-slate-500">
                        <th className="py-2 px-3">Kode Aset</th>
                        <th className="py-2 px-3">Nama Aset</th>
                        <th className="py-2 px-3">Tgl Pembelian</th>
                        <th className="py-2 px-3 text-right">Nilai Saat Ini</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {getAssetsAtLocation(viewingLocation).map((asset) => (
                        <tr key={asset.id}>
                          <td className="py-2 px-3 font-mono font-bold text-[#0D59F2]">
                            {asset.code}
                          </td>
                          <td className="py-2 px-3 font-semibold text-slate-900">
                            {asset.name}
                          </td>
                          <td className="py-2 px-3 text-slate-600">
                            {formatDateID(asset.purchaseDate)}
                          </td>
                          <td className="py-2 px-3 text-right font-bold text-emerald-700 tabular-nums">
                            {formatCurrencyIDR(asset.currentBookValue)}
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

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deletingLocation)}
        onClose={() => setDeletingLocation(null)}
        title="Hapus Lokasi Asset"
      >
        {deletingLocation && (
          <div className="space-y-4 text-xs">
            <p className="text-slate-600 leading-relaxed">
              Apakah Anda yakin ingin menghapus lokasi{' '}
              <strong className="text-slate-900">{deletingLocation.name}</strong>?
            </p>
            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setDeletingLocation(null)}
                className="px-4 py-2 rounded-xl font-semibold text-slate-600 hover:bg-slate-100"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={submitting}
                onClick={handleDeleteLocation}
                data-testid="confirm-delete-location-btn"
                className="px-4 py-2 rounded-xl font-semibold bg-rose-600 text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {submitting ? 'Menghapus...' : 'Ya, Hapus Lokasi'}
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
