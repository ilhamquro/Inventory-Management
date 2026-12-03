import React, { useCallback, useEffect, useState } from 'react';
import { ChevronDown, ChevronRight, Lock, Search } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import { formatDateTimeID } from '../shared/inventoryRules';
import type { ActivityLog, PaginationMeta } from '../shared/types';
import { EmptyState, Pagination, TableSkeleton } from '../components/ui/CommonUI';

interface ActivityLogResponse {
  data: ActivityLog[];
  pagination: PaginationMeta;
  filters: {
    users: Array<{ id: number; fullName: string }>;
    modules: string[];
    actionTypes: string[];
  };
}

const ACTION_LABELS: Record<string, string> = {
  CREATE: 'Tambah Data',
  UPDATE: 'Ubah Data',
  DELETE: 'Hapus Data',
  ARCHIVE: 'Arsipkan',
  RESTORE: 'Pulihkan',
  STOCK_IN: 'Stock In',
  STOCK_OUT: 'Stock Out',
  CONFIRM: 'Konfirmasi Belanja',
  CANCEL: 'Batalkan',
  REVERSE: 'Reversal / Koreksi',
  UPLOAD_RECEIPT: 'Unggah Struk',
  ROLE_CHANGE: 'Ubah Peran',
  RESET_PASSWORD: 'Reset Sandi',
  ACTIVATE: 'Aktifkan Akun',
  DEACTIVATE: 'Nonaktifkan Akun',
  LOGIN: 'Masuk',
  LOGOUT: 'Keluar',
  CREATE_ASSET: 'Tambah Aset',
  UPDATE_ASSET: 'Ubah Aset',
  DELETE_ASSET: 'Hapus Aset',
  ARCHIVE_ASSET: 'Arsipkan Aset',
  RESTORE_ASSET: 'Pulihkan Aset',
  CREATE_ASSET_CATEGORY: 'Tambah Kategori Aset',
  UPDATE_DEPRECIATION_SETTINGS: 'Ubah Pengaturan Penyusutan',
};

export function ActivityLogPage({
  onToast,
}: {
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}) {
  const [logs, setLogs] = useState<ActivityLog[]>([]);
  const [pagination, setPagination] = useState<PaginationMeta>({
    page: 1,
    pageSize: 15,
    total: 0,
    totalPages: 1,
  });
  const [filterOptions, setFilterOptions] = useState<ActivityLogResponse['filters']>({
    users: [],
    modules: [],
    actionTypes: [],
  });
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const [search, setSearch] = useState('');
  const [userId, setUserId] = useState('');
  const [moduleFilter, setModuleFilter] = useState('');
  const [actionType, setActionType] = useState('');
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [page, setPage] = useState(1);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<ActivityLogResponse>('/api/activity-logs', {
        query: {
          search,
          userId,
          module: moduleFilter,
          actionType,
          startDate,
          endDate,
          page,
          pageSize: 15,
        },
      });
      setLogs(res.data);
      setPagination(res.pagination);
      setFilterOptions(res.filters);
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal memuat Activity Log.');
    } finally {
      setLoading(false);
    }
  }, [search, userId, moduleFilter, actionType, startDate, endDate, page, onToast]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-5">
      {/* Audit Immutability Notice & Filters */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-slate-100">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <Lock className="w-3.5 h-3.5 text-slate-500" />
            <span>
              Log aktivitas tercatat otomatis dan bersifat <strong>permanen (read-only)</strong> untuk jejak audit.
            </span>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            Total: {pagination.total} catatan
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[200px] max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari pengguna, objek, deskripsi..."
              aria-label="Cari log aktivitas"
              className="w-full pl-9 pr-3 py-2 text-xs border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600/20"
            />
          </div>

          <select
            value={userId}
            onChange={(e) => {
              setUserId(e.target.value);
              setPage(1);
            }}
            aria-label="Filter pengguna"
            className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="">Semua Pengguna</option>
            {filterOptions.users.map((u) => (
              <option key={u.id} value={u.id}>
                {u.fullName}
              </option>
            ))}
          </select>

          <select
            value={moduleFilter}
            onChange={(e) => {
              setModuleFilter(e.target.value);
              setPage(1);
            }}
            aria-label="Filter modul"
            className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="">Semua Modul</option>
            {filterOptions.modules.map((m) => (
              <option key={m} value={m}>
                {m}
              </option>
            ))}
          </select>

          <select
            value={actionType}
            onChange={(e) => {
              setActionType(e.target.value);
              setPage(1);
            }}
            aria-label="Filter jenis aktivitas"
            className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="">Semua Jenis Aksi</option>
            {filterOptions.actionTypes.map((a) => (
              <option key={a} value={a}>
                {ACTION_LABELS[a] || a}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={startDate}
            onChange={(e) => {
              setStartDate(e.target.value);
              setPage(1);
            }}
            aria-label="Tanggal mulai log"
            className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          />
          <input
            type="date"
            value={endDate}
            onChange={(e) => {
              setEndDate(e.target.value);
              setPage(1);
            }}
            aria-label="Tanggal akhir log"
            className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
          />
        </div>
      </div>

      {/* Activity Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <TableSkeleton rows={8} cols={5} />
        ) : logs.length === 0 ? (
          <EmptyState
            title="Tidak ada log aktivitas"
            description="Tidak ditemukan catatan aktivitas yang sesuai dengan filter pencarian."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3 w-8" />
                  <th className="px-4 py-3 whitespace-nowrap">Pengguna</th>
                  <th className="px-4 py-3 whitespace-nowrap">Aktivitas</th>
                  <th className="px-4 py-3">Deskripsi</th>
                  <th className="px-4 py-3 whitespace-nowrap">Modul</th>
                  <th className="px-4 py-3 whitespace-nowrap">Waktu</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {logs.map((log) => {
                  const hasDiff = Boolean(log.previousData || log.newData);
                  const isOpen = expandedId === log.id;
                  return (
                    <React.Fragment key={log.id}>
                      <tr className="hover:bg-slate-50/80 transition-colors">
                        <td className="px-3 py-3 text-center">
                          {hasDiff && (
                            <button
                              type="button"
                              onClick={() => setExpandedId(isOpen ? null : log.id)}
                              aria-label="Lihat detail perubahan data"
                              className="p-1 text-slate-400 hover:text-slate-700 rounded"
                            >
                              {isOpen ? (
                                <ChevronDown className="w-3.5 h-3.5" />
                              ) : (
                                <ChevronRight className="w-3.5 h-3.5" />
                              )}
                            </button>
                          )}
                        </td>
                        <td className="px-4 py-3 font-medium text-slate-900 whitespace-nowrap">
                          {log.userName}
                        </td>
                        <td className="px-4 py-3 whitespace-nowrap text-xs font-semibold text-blue-700">
                          {ACTION_LABELS[log.actionType] || log.actionType}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-700 leading-relaxed max-w-lg">
                          {log.description}
                        </td>
                        <td className="px-4 py-3 text-xs text-slate-600 whitespace-nowrap">
                          {log.module}
                        </td>
                        <td className="px-4 py-3 font-mono text-xs text-slate-500 whitespace-nowrap tabular-nums">
                          {formatDateTimeID(log.createdAt)}
                        </td>
                      </tr>
                      {isOpen && hasDiff && (
                        <tr className="bg-slate-50/70">
                          <td colSpan={6} className="px-6 py-3">
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-xs">
                              {log.previousData && (
                                <div>
                                  <p className="font-semibold text-slate-600 mb-1">Data Sebelumnya</p>
                                  <pre className="p-2.5 bg-white border border-slate-200 rounded-lg font-mono text-[11px] text-slate-700 overflow-x-auto">
                                    {JSON.stringify(log.previousData, null, 2)}
                                  </pre>
                                </div>
                              )}
                              {log.newData && (
                                <div>
                                  <p className="font-semibold text-slate-600 mb-1">Data Baru</p>
                                  <pre className="p-2.5 bg-white border border-slate-200 rounded-lg font-mono text-[11px] text-slate-700 overflow-x-auto">
                                    {JSON.stringify(log.newData, null, 2)}
                                  </pre>
                                </div>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <Pagination meta={pagination} onPageChange={setPage} />
      </div>
    </div>
  );
}
