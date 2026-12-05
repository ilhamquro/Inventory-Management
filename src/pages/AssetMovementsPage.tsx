import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight,
  ArrowRightLeft,
  Calendar,
  CheckCircle2,
  Clock,
  MapPin,
  Plus,
  Search,
  Trash2,
  User,
} from 'lucide-react';
import { apiRequest } from '../lib/api';
import type {
  AssetLocation,
  AssetLocationHistoryRecord,
  AuthUser,
  FixedAsset,
} from '../shared/types';
import { formatDateTimeID, formatLeafLocationName } from '../shared/inventoryRules';
import { Modal } from '../components/ui/CommonUI';

interface AssetMovementsPageProps {
  user: AuthUser;
  onNotify: (message: string, type?: 'success' | 'error') => void;
}

interface AssetsBundleResponse {
  allActiveAssets?: FixedAsset[];
  locationHistories?: AssetLocationHistoryRecord[];
  assetLocations?: AssetLocation[];
  locations?: string[];
}

export function AssetMovementsPage({ user, onNotify }: AssetMovementsPageProps) {
  const isAdmin = user.role === 'ADMIN';
  const [loading, setLoading] = useState(true);
  const [assets, setAssets] = useState<FixedAsset[]>([]);
  const [histories, setHistories] = useState<AssetLocationHistoryRecord[]>([]);
  const [assetLocations, setAssetLocations] = useState<AssetLocation[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'DRAFT' | 'APPROVED'>('ALL');

  // Create Draft Movement Modal State
  const [moveModalOpen, setMoveModalOpen] = useState(false);
  const [selectedAssetId, setSelectedAssetId] = useState<number>(0);
  const [newLocationInput, setNewLocationInput] = useState('');
  const [notesInput, setNotesInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [processingId, setProcessingId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<AssetsBundleResponse>('/api/assets?page=1&pageSize=10');
      const activeList = res.allActiveAssets || [];
      setAssets(activeList);
      setHistories(res.locationHistories || []);
      setAssetLocations(res.assetLocations || []);
      if (activeList.length > 0 && selectedAssetId === 0) {
        setSelectedAssetId(activeList[0].id);
      }
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Gagal memuat riwayat perpindahan barang.',
        'error'
      );
    } finally {
      setLoading(false);
    }
  }, [onNotify, selectedAssetId]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const selectedAsset = useMemo(
    () => assets.find((a) => a.id === selectedAssetId) || null,
    [assets, selectedAssetId]
  );

  const locationOptions = useMemo(() => {
    const set = new Set<string>();
    for (const loc of assetLocations) {
      if (loc.fullPath) set.add(loc.fullPath);
    }
    for (const a of assets) {
      if (a.location) set.add(a.location);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'id'));
  }, [assetLocations, assets]);

  const openCreateMoveModal = () => {
    const firstAsset = assets[0] || null;
    setSelectedAssetId(firstAsset ? firstAsset.id : 0);
    const defaultLoc =
      locationOptions.find(
        (l) => firstAsset && l.toLowerCase() !== firstAsset.location.toLowerCase()
      ) ||
      locationOptions[0] ||
      '';
    setNewLocationInput(defaultLoc);
    setNotesInput('');
    setMoveModalOpen(true);
  };

  const handleCreateDraftMovement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedAsset) {
      onNotify('Pilih asset yang akan dipindahkan.', 'error');
      return;
    }
    const targetLocation = newLocationInput.trim();
    if (targetLocation.length < 2) {
      onNotify('Pilih lokasi tujuan perpindahan.', 'error');
      return;
    }
    if (targetLocation.toLowerCase() === selectedAsset.location.trim().toLowerCase()) {
      onNotify('Lokasi tujuan tidak boleh sama dengan lokasi saat ini.', 'error');
      return;
    }

    setSubmitting(true);
    try {
      await apiRequest(`/api/assets/${selectedAsset.id}/move-location`, {
        method: 'POST',
        body: {
          newLocation: targetLocation,
          notes: notesInput.trim(),
          isDraft: true,
        },
      });
      onNotify(
        `Draft perpindahan "${selectedAsset.name}" dari "${formatLeafLocationName(selectedAsset.location, 10)}" ke "${formatLeafLocationName(targetLocation, 10)}" berhasil dibuat. Klik Setujui setelah barang dipindahkan.`
      );
      setMoveModalOpen(false);
      await loadData();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Gagal membuat draft perpindahan lokasi barang.',
        'error'
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveMovement = async (h: AssetLocationHistoryRecord) => {
    setProcessingId(h.id);
    try {
      await apiRequest(`/api/assets/movements/${h.id}/approve`, {
        method: 'POST',
      });
      onNotify(
        `Perpindahan "${h.assetName}" ke "${formatLeafLocationName(h.newLocation, 10)}" telah disetujui dan lokasi asset telah diperbarui.`
      );
      await loadData();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Gagal menyetujui perpindahan lokasi barang.',
        'error'
      );
    } finally {
      setProcessingId(null);
    }
  };

  const handleCancelDraftMovement = async (h: AssetLocationHistoryRecord) => {
    setProcessingId(h.id);
    try {
      await apiRequest(`/api/assets/movements/${h.id}`, {
        method: 'DELETE',
      });
      onNotify(`Draft perpindahan "${h.assetName}" berhasil dibatalkan.`);
      await loadData();
    } catch (err) {
      onNotify(
        err instanceof Error ? err.message : 'Gagal membatalkan draft perpindahan.',
        'error'
      );
    } finally {
      setProcessingId(null);
    }
  };

  const draftCount = useMemo(
    () => histories.filter((h) => h.status === 'DRAFT').length,
    [histories]
  );

  const filteredHistories = useMemo(() => {
    const q = search.trim().toLowerCase();
    return histories.filter((h) => {
      if (statusFilter !== 'ALL' && h.status !== statusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        h.assetCode.toLowerCase().includes(q) ||
        h.assetName.toLowerCase().includes(q) ||
        h.previousLocation.toLowerCase().includes(q) ||
        h.newLocation.toLowerCase().includes(q) ||
        h.notes.toLowerCase().includes(q) ||
        h.changedByName.toLowerCase().includes(q)
      );
    });
  }, [histories, search, statusFilter]);

  return (
    <div data-testid="asset-movements-page" className="space-y-4">
      {/* Header */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 tracking-tight">
            Perpindahan Asset
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Buat draft perpindahan lokasi barang, lalu simpan/setujui perpindahan setelah barang fisik dipindahkan.
          </p>
        </div>

        {isAdmin && (
          <button
            type="button"
            onClick={openCreateMoveModal}
            data-testid="create-movement-btn"
            className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-xs font-semibold bg-[#0D59F2] text-white hover:bg-blue-700 transition-colors shadow-xs shrink-0"
          >
            <Plus className="w-4 h-4" />
            Buat Draft Perpindahan
          </button>
        )}
      </div>

      {/* Search, Filter & Counter Bar */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 flex-1">
          <div className="relative flex-1 min-w-[220px] max-w-md">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari kode asset, nama barang, lokasi asal, atau lokasi tujuan..."
              data-testid="search-movement-input"
              className="w-full pl-9 pr-3.5 py-2 text-xs rounded-xl border border-slate-200 focus:outline-none focus:border-[#0D59F2]"
            />
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-xl bg-slate-100 text-xs">
            {(
              [
                ['ALL', `Semua (${histories.length})`],
                ['DRAFT', `Draft (${draftCount})`],
                ['APPROVED', `Disetujui (${histories.length - draftCount})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setStatusFilter(key)}
                className={`px-2.5 py-1 rounded-lg font-semibold transition-colors ${
                  statusFilter === key
                    ? 'bg-white text-[#0D59F2] shadow-2xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-100 text-xs font-semibold text-slate-700">
          <ArrowRightLeft className="w-3.5 h-3.5 text-[#0D59F2]" />
          Total Perpindahan: <strong>{histories.length}</strong>
        </span>
      </div>

      {/* History Table */}
      <div className="bg-white border border-slate-200/80 rounded-2xl overflow-hidden">
        <div className="px-4 py-3.5 border-b border-slate-100 flex items-center justify-between">
          <h2 className="text-sm font-bold text-slate-900">
            Daftar & Riwayat Perpindahan Barang
          </h2>
        </div>

        {loading ? (
          <div className="p-10 text-center text-xs text-slate-400">
            Memuat data perpindahan barang...
          </div>
        ) : filteredHistories.length === 0 ? (
          <div className="p-10 text-center space-y-2">
            <p className="text-sm font-semibold text-slate-700">
              Belum ada data perpindahan lokasi barang.
            </p>
            <p className="text-xs text-slate-500">
              Klik tombol <strong>Buat Draft Perpindahan</strong> untuk membuat draft perpindahan lokasi asset.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="bg-slate-50/90 border-b border-slate-200/80 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Waktu</th>
                  <th className="py-3 px-4">Kode & Nama Asset</th>
                  <th className="py-3 px-4">Lokasi Sebelumnya</th>
                  <th className="py-3 px-4">Lokasi Tujuan</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4">Catatan</th>
                  <th className="py-3 px-4">Petugas</th>
                  {isAdmin && <th className="py-3 px-4 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {filteredHistories.map((h) => {
                  const isDraft = h.status === 'DRAFT';
                  const isProcessing = processingId === h.id;

                  return (
                    <tr
                      key={h.id}
                      data-testid={`movement-row-${h.id}`}
                      className="hover:bg-slate-50/70 transition-colors"
                    >
                      <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1.5">
                          <Calendar className="w-3.5 h-3.5 text-slate-400" />
                          {formatDateTimeID(h.createdAt)}
                        </span>
                      </td>

                      <td className="py-3 px-4">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#EBF2FF] text-[#0D59F2]">
                            {h.assetCode}
                          </span>
                          <span className="font-bold text-slate-900">{h.assetName}</span>
                        </div>
                      </td>

                      <td className="py-3 px-4">
                        <span
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-100 text-slate-700 font-medium"
                          title={h.previousLocation}
                        >
                          {formatLeafLocationName(h.previousLocation, 10)}
                        </span>
                      </td>

                      <td className="py-3 px-4">
                        <span
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 font-bold"
                          title={h.newLocation}
                        >
                          <ArrowRight className="w-3.5 h-3.5" />
                          {formatLeafLocationName(h.newLocation, 10)}
                        </span>
                      </td>

                      <td className="py-3 px-4 whitespace-nowrap">
                        {isDraft ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 border border-amber-200 font-bold text-[11px]">
                            <Clock className="w-3 h-3" />
                            Draft
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 font-bold text-[11px]">
                            <CheckCircle2 className="w-3 h-3" />
                            Disetujui
                          </span>
                        )}
                      </td>

                      <td className="py-3 px-4 text-slate-600">
                        {h.notes || '-'}
                      </td>

                      <td className="py-3 px-4 text-slate-600 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1">
                          <User className="w-3.5 h-3.5 text-slate-400" />
                          {h.changedByName}
                        </span>
                      </td>

                      {isAdmin && (
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          {isDraft ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={isProcessing}
                                onClick={() => handleApproveMovement(h)}
                                data-testid={`approve-movement-btn-${h.id}`}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-[#0D59F2] text-white hover:bg-blue-700 disabled:opacity-50 transition-colors"
                              >
                                <CheckCircle2 className="w-3.5 h-3.5" />
                                <span>Setujui / Simpan</span>
                              </button>
                              <button
                                type="button"
                                disabled={isProcessing}
                                onClick={() => handleCancelDraftMovement(h)}
                                data-testid={`cancel-movement-btn-${h.id}`}
                                title="Batalkan Draft Perpindahan"
                                className="p-1.5 rounded-lg text-rose-600 bg-rose-50 hover:bg-rose-100 disabled:opacity-50 transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <span className="text-[11px] font-semibold text-slate-400">
                              Selesai
                            </span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal Buat Draft Perpindahan Barang */}
      <Modal
        open={moveModalOpen}
        onClose={() => setMoveModalOpen(false)}
        title="Buat Draft Perpindahan Barang"
      >
        <form onSubmit={handleCreateDraftMovement} className="space-y-4 text-xs">
          <div className="p-3 rounded-xl bg-blue-50/70 border border-blue-200/80 text-slate-700 text-[11px]">
            Membuat <strong>Draft Perpindahan</strong>. Lokasi barang pada Data Asset baru akan berubah setelah Anda menekan tombol <strong>Setujui / Simpan</strong> ketika barang fisik sudah dipindahkan.
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Pilih Barang / Asset <span className="text-rose-500">*</span>
            </label>
            <select
              value={selectedAssetId}
              onChange={(e) => {
                const nextId = Number(e.target.value);
                setSelectedAssetId(nextId);
              }}
              data-testid="movement-asset-select"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-[#0D59F2]"
            >
              {assets.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.code} — {a.name} (Lokasi saat ini: {formatLeafLocationName(a.location, 10)})
                </option>
              ))}
            </select>
          </div>

          {selectedAsset && (
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200/80 flex items-center justify-between gap-2">
              <div>
                <p className="text-[11px] text-slate-500">Lokasi Penempatan Saat Ini:</p>
                <p className="text-xs font-bold text-slate-900 mt-0.5 flex items-center gap-1.5">
                  <MapPin className="w-3.5 h-3.5 text-[#0D59F2]" />
                  {formatLeafLocationName(selectedAsset.location, 10)}
                </p>
              </div>
              <span className="font-mono text-[11px] font-bold px-2 py-0.5 rounded-md bg-[#EBF2FF] text-[#0D59F2]">
                {selectedAsset.code}
              </span>
            </div>
          )}

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Lokasi Tujuan Baru <span className="text-rose-500">*</span>
            </label>
            <select
              value={newLocationInput}
              onChange={(e) => setNewLocationInput(e.target.value)}
              data-testid="movement-target-location-select"
              required
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white focus:outline-none focus:border-[#0D59F2]"
            >
              <option value="">— Pilih Lokasi Tujuan —</option>
              {locationOptions.map((loc) => (
                <option
                  key={loc}
                  value={loc}
                  disabled={
                    Boolean(selectedAsset) &&
                    loc.toLowerCase() === selectedAsset?.location.trim().toLowerCase()
                  }
                >
                  {formatLeafLocationName(loc, 10)} ({loc})
                  {selectedAsset &&
                  loc.toLowerCase() === selectedAsset.location.trim().toLowerCase()
                    ? ' — Lokasi Saat Ini'
                    : ''}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label className="block font-semibold text-slate-700 mb-1">
              Catatan / Alasan Perpindahan (Opsional)
            </label>
            <input
              type="text"
              value={notesInput}
              onChange={(e) => setNotesInput(e.target.value)}
              placeholder="Contoh: Dipindahkan untuk kebutuhan rapat atau operasional..."
              data-testid="movement-notes-input"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 focus:outline-none focus:border-[#0D59F2]"
            />
          </div>

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setMoveModalOpen(false)}
              className="px-4 py-2 rounded-xl font-semibold text-slate-600 hover:bg-slate-100"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={submitting || !selectedAsset}
              data-testid="submit-movement-btn"
              className="px-4 py-2 rounded-xl font-semibold bg-[#0D59F2] text-white hover:bg-blue-700 disabled:opacity-50"
            >
              {submitting ? 'Menyimpan...' : 'Simpan Draft Perpindahan'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
