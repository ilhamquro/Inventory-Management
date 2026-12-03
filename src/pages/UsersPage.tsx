import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Pencil, Plus, Power, UserCheck } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import { formatDateTimeID } from '../shared/inventoryRules';
import type { AuthUser, UserRole } from '../shared/types';
import {
  AccountStatusTag,
  ConfirmDialog,
  EmptyState,
  Modal,
  RoleTag,
  TableSkeleton,
} from '../components/ui/CommonUI';

interface UsersPageProps {
  currentUser: AuthUser;
  onDataChanged: () => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function UsersPage({ currentUser, onDataChanged, onToast }: UsersPageProps) {
  const [users, setUsers] = useState<AuthUser[]>([]);
  const [loading, setLoading] = useState(true);

  // Create / Edit modal
  const [formOpen, setFormOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<AuthUser | null>(null);
  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('USER');
  const [status, setStatus] = useState<'ACTIVE' | 'INACTIVE'>('ACTIVE');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Reset Password modal
  const [resetTarget, setResetTarget] = useState<AuthUser | null>(null);
  const [newPassword, setNewPassword] = useState('');
  const [resetError, setResetError] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  // Toggle Active/Inactive confirmation
  const [toggleTarget, setToggleTarget] = useState<AuthUser | null>(null);
  const [toggling, setToggling] = useState(false);

  const loadUsers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await apiRequest<{ data: AuthUser[] }>('/api/users');
      setUsers(res.data);
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal memuat daftar pengguna.');
    } finally {
      setLoading(false);
    }
  }, [onToast]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  const openCreateModal = () => {
    setEditingUser(null);
    setFullName('');
    setUsername('');
    setEmail('');
    setPassword('');
    setRole('USER');
    setStatus('ACTIVE');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditModal = (u: AuthUser) => {
    setEditingUser(u);
    setFullName(u.fullName);
    setUsername(u.username);
    setEmail(u.email);
    setPassword('');
    setRole(u.role);
    setStatus(u.status);
    setFormError(null);
    setFormOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!editingUser && password.length < 6) {
      setFormError('Kata sandi minimal 6 karakter.');
      return;
    }

    setSaving(true);
    try {
      if (editingUser) {
        await apiRequest(`/api/users/${editingUser.id}`, {
          method: 'PUT',
          body: { fullName: fullName.trim(), username: username.trim(), email: email.trim(), role, status },
        });
        onToast('success', `Data pengguna "${fullName.trim()}" berhasil diperbarui.`);
      } else {
        await apiRequest('/api/users', {
          method: 'POST',
          body: {
            fullName: fullName.trim(),
            username: username.trim(),
            email: email.trim(),
            password,
            role,
            status,
          },
        });
        onToast('success', `Akun baru "${fullName.trim()}" berhasil dibuat.`);
      }
      setFormOpen(false);
      loadUsers();
      onDataChanged();
    } catch (err) {
      setFormError(err instanceof ApiError ? err.message : 'Gagal menyimpan data pengguna.');
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);
    if (newPassword.length < 6) {
      setResetError('Kata sandi baru minimal 6 karakter.');
      return;
    }
    setResetting(true);
    try {
      await apiRequest(`/api/users/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: { password: newPassword },
      });
      onToast('success', `Kata sandi untuk "${resetTarget.fullName}" berhasil direset.`);
      setResetTarget(null);
      setNewPassword('');
      onDataChanged();
    } catch (err) {
      setResetError(err instanceof ApiError ? err.message : 'Gagal mereset kata sandi.');
    } finally {
      setResetting(false);
    }
  };

  const handleToggleStatus = async () => {
    if (!toggleTarget) return;
    const nextStatus = toggleTarget.status === 'ACTIVE' ? 'INACTIVE' : 'ACTIVE';
    setToggling(true);
    try {
      await apiRequest(`/api/users/${toggleTarget.id}/status`, {
        method: 'PATCH',
        body: { status: nextStatus },
      });
      onToast(
        'success',
        nextStatus === 'ACTIVE'
          ? `Akun "${toggleTarget.fullName}" telah diaktifkan.`
          : `Akun "${toggleTarget.fullName}" telah dinonaktifkan.`
      );
      setToggleTarget(null);
      loadUsers();
      onDataChanged();
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal mengubah status akun.');
    } finally {
      setToggling(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-slate-900">Daftar Akun Pengguna</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Kelola akun Admin dan User (Read-Only). Sistem mencegah penonaktifan Admin aktif terakhir.
          </p>
        </div>
        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Tambah Pengguna
        </button>
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {loading ? (
          <TableSkeleton rows={4} cols={6} />
        ) : users.length === 0 ? (
          <EmptyState title="Belum ada pengguna" description="Tambahkan akun pengguna untuk mulai mengelola akses." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-600">
                  <th className="px-4 py-3">Nama Lengkap</th>
                  <th className="px-4 py-3">Username</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Peran</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Dibuat</th>
                  <th className="px-4 py-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50/80 transition-colors">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {u.fullName}
                      {u.id === currentUser.id && (
                        <span className="ml-2 text-xs font-normal text-blue-700">(Anda)</span>
                      )}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-600">{u.username}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{u.email}</td>
                    <td className="px-4 py-3">
                      <RoleTag role={u.role} />
                    </td>
                    <td className="px-4 py-3">
                      <AccountStatusTag status={u.status} />
                    </td>
                    <td className="px-4 py-3 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {formatDateTimeID(u.createdAt)}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap text-right">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEditModal(u)}
                          aria-label={`Ubah akun ${u.fullName}`}
                          className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setResetTarget(u);
                            setNewPassword('');
                            setResetError(null);
                          }}
                          aria-label={`Reset kata sandi ${u.fullName}`}
                          className="p-1.5 rounded-md text-slate-500 hover:text-blue-700 hover:bg-blue-50"
                        >
                          <KeyRound className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setToggleTarget(u)}
                          aria-label={
                            u.status === 'ACTIVE'
                              ? `Nonaktifkan ${u.fullName}`
                              : `Aktifkan ${u.fullName}`
                          }
                          className={`p-1.5 rounded-md ${
                            u.status === 'ACTIVE'
                              ? 'text-slate-500 hover:text-red-600 hover:bg-red-50'
                              : 'text-slate-500 hover:text-emerald-700 hover:bg-emerald-50'
                          }`}
                        >
                          {u.status === 'ACTIVE' ? (
                            <Power className="w-4 h-4" />
                          ) : (
                            <UserCheck className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Create / Edit User Modal */}
      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingUser ? `Ubah Akun ${editingUser.fullName}` : 'Tambah Pengguna Baru'}
        subtitle="Pilih peran Admin untuk akses penuh atau User untuk akses baca saja (Read-Only)."
      >
        <form onSubmit={handleSaveUser} className="space-y-4">
          <div>
            <label htmlFor="usr-fullname" className="block text-xs font-semibold text-slate-700 mb-1">
              Nama Lengkap <span className="text-red-500">*</span>
            </label>
            <input
              id="usr-fullname"
              type="text"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="usr-username" className="block text-xs font-semibold text-slate-700 mb-1">
                Username <span className="text-red-500">*</span>
              </label>
              <input
                id="usr-username"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>

            <div>
              <label htmlFor="usr-email" className="block text-xs font-semibold text-slate-700 mb-1">
                Email <span className="text-red-500">*</span>
              </label>
              <input
                id="usr-email"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          {!editingUser && (
            <div>
              <label htmlFor="usr-password" className="block text-xs font-semibold text-slate-700 mb-1">
                Kata Sandi <span className="text-red-500">*</span>
              </label>
              <input
                id="usr-password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                minLength={6}
                placeholder="Minimal 6 karakter"
                required
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="usr-role" className="block text-xs font-semibold text-slate-700 mb-1">
                Peran <span className="text-red-500">*</span>
              </label>
              <select
                id="usr-role"
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="ADMIN">Admin (Akses Penuh)</option>
                <option value="USER">User (Read-Only)</option>
              </select>
            </div>

            <div>
              <label htmlFor="usr-status" className="block text-xs font-semibold text-slate-700 mb-1">
                Status Akun <span className="text-red-500">*</span>
              </label>
              <select
                id="usr-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as 'ACTIVE' | 'INACTIVE')}
                className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
              >
                <option value="ACTIVE">Aktif</option>
                <option value="INACTIVE">Nonaktif</option>
              </select>
            </div>
          </div>

          {formError && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {formError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setFormOpen(false)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
            >
              {saving ? 'Menyimpan...' : editingUser ? 'Simpan Perubahan' : 'Buat Akun'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Reset Password Modal */}
      <Modal
        open={resetTarget !== null}
        onClose={() => setResetTarget(null)}
        title={`Reset Kata Sandi — ${resetTarget?.fullName || ''}`}
        subtitle="Kata sandi baru akan dienkripsi menggunakan scrypt di server."
        size="sm"
      >
        <form onSubmit={handleResetPassword} className="space-y-4">
          <div>
            <label htmlFor="reset-pwd" className="block text-xs font-semibold text-slate-700 mb-1">
              Kata Sandi Baru <span className="text-red-500">*</span>
            </label>
            <input
              id="reset-pwd"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              minLength={6}
              placeholder="Minimal 6 karakter"
              required
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          {resetError && (
            <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg">
              {resetError}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setResetTarget(null)}
              className="px-4 py-2 text-sm font-medium text-slate-700 bg-white border border-slate-200 rounded-lg hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="submit"
              disabled={resetting}
              className="px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
            >
              {resetting ? 'Menyimpan...' : 'Simpan Kata Sandi'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Activate / Deactivate Confirmation */}
      <ConfirmDialog
        open={toggleTarget !== null}
        title={
          toggleTarget?.status === 'ACTIVE' ? 'Nonaktifkan Akun Pengguna?' : 'Aktifkan Akun Pengguna?'
        }
        message={
          toggleTarget?.status === 'ACTIVE'
            ? `Akun "${toggleTarget.fullName}" tidak akan dapat masuk ke sistem setelah dinonaktifkan.`
            : `Akun "${toggleTarget?.fullName || ''}" akan diaktifkan kembali.`
        }
        confirmLabel={toggleTarget?.status === 'ACTIVE' ? 'Nonaktifkan' : 'Aktifkan'}
        variant={toggleTarget?.status === 'ACTIVE' ? 'danger' : 'primary'}
        loading={toggling}
        onConfirm={handleToggleStatus}
        onCancel={() => setToggleTarget(null)}
      />
    </div>
  );
}
