import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import type { AppSettings, Category } from '../shared/types';
import { ConfirmDialog } from '../components/ui/CommonUI';

interface SettingsPageProps {
  settings: AppSettings;
  onSettingsUpdated: (next: AppSettings) => void;
  onToast: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function SettingsPage({ settings, onSettingsUpdated, onToast }: SettingsPageProps) {
  const [form, setForm] = useState<AppSettings>(settings);
  const [saving, setSaving] = useState(false);

  const [categories, setCategories] = useState<Category[]>([]);
  const [newCatName, setNewCatName] = useState('');
  const [newCatDesc, setNewCatDesc] = useState('');
  const [addingCat, setAddingCat] = useState(false);
  const [deleteCatTarget, setDeleteCatTarget] = useState<Category | null>(null);
  const [deletingCat, setDeletingCat] = useState(false);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  const loadCategories = useCallback(async () => {
    try {
      const res = await apiRequest<{ data: Category[] }>('/api/categories');
      setCategories(res.data);
    } catch {
      // silent
    }
  }, []);

  useEffect(() => {
    loadCategories();
  }, [loadCategories]);

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await apiRequest<{ data: AppSettings }>('/api/settings', {
        method: 'PUT',
        body: form,
      });
      onSettingsUpdated(res.data);
      onToast('success', 'Pengaturan aplikasi berhasil disimpan.');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal menyimpan pengaturan.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newCatName.trim().length < 2) {
      onToast('error', 'Nama kategori minimal 2 karakter.');
      return;
    }
    setAddingCat(true);
    try {
      await apiRequest('/api/categories', {
        method: 'POST',
        body: { name: newCatName.trim(), description: newCatDesc.trim() || undefined },
      });
      setNewCatName('');
      setNewCatDesc('');
      loadCategories();
      onToast('success', 'Kategori barang baru berhasil ditambahkan.');
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal menambah kategori.');
    } finally {
      setAddingCat(false);
    }
  };

  const handleDeleteCategory = async () => {
    if (!deleteCatTarget) return;
    setDeletingCat(true);
    try {
      await apiRequest(`/api/categories/${deleteCatTarget.id}`, { method: 'DELETE' });
      onToast('success', `Kategori "${deleteCatTarget.name}" berhasil dihapus.`);
      setDeleteCatTarget(null);
      loadCategories();
    } catch (err) {
      onToast('error', err instanceof ApiError ? err.message : 'Gagal menghapus kategori.');
    } finally {
      setDeletingCat(false);
    }
  };

  return (
    <div className="grid grid-cols-1 xl:grid-cols-2 gap-6">
      {/* General App Settings */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="pb-4 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900">Pengaturan Umum Aplikasi</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Konfigurasi identitas instansi, batas stok minimum standar, dan batas unggah struk.
          </p>
        </div>

        <form onSubmit={handleSaveSettings} className="mt-5 space-y-4">
          <div>
            <label htmlFor="set-company" className="block text-xs font-semibold text-slate-700 mb-1">
              Nama Perusahaan / Organisasi <span className="text-red-500">*</span>
            </label>
            <input
              id="set-company"
              type="text"
              value={form.companyName}
              onChange={(e) => setForm((f) => ({ ...f, companyName: e.target.value }))}
              required
              className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="set-minstock" className="block text-xs font-semibold text-slate-700 mb-1">
                Minimum Stok Default <span className="text-red-500">*</span>
              </label>
              <input
                id="set-minstock"
                type="number"
                min={1}
                max={1000}
                value={form.defaultMinimumStock}
                onChange={(e) =>
                  setForm((f) => ({ ...f, defaultMinimumStock: Number(e.target.value) || 7 }))
                }
                required
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
              <p className="text-[11px] text-slate-500 mt-1">
                Digunakan sebagai nilai awal saat menambah barang baru (standar: 7).
              </p>
            </div>

            <div>
              <label htmlFor="set-maxmb" className="block text-xs font-semibold text-slate-700 mb-1">
                Maksimal Ukuran Struk (MB)
              </label>
              <input
                id="set-maxmb"
                type="number"
                min={1}
                max={10}
                value={form.receiptMaxSizeMb}
                onChange={(e) =>
                  setForm((f) => ({ ...f, receiptMaxSizeMb: Number(e.target.value) || 5 }))
                }
                required
                className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
              />
            </div>
          </div>

          <label className="flex items-center gap-2.5 text-sm text-slate-700 pt-1 cursor-pointer">
            <input
              type="checkbox"
              checked={form.lowStockAlertEnabled}
              onChange={(e) => setForm((f) => ({ ...f, lowStockAlertEnabled: e.target.checked }))}
              className="rounded border-slate-300 text-blue-700 focus:ring-blue-600"
            />
            Aktifkan notifikasi otomatis peringatan stok menipis & habis
          </label>

          <div className="pt-3 border-t border-slate-100 flex justify-end">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg disabled:opacity-50"
            >
              <Save className="w-4 h-4" />
              {saving ? 'Menyimpan...' : 'Simpan Pengaturan'}
            </button>
          </div>
        </form>
      </section>

      {/* Category Master Data Management */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <div className="pb-4 border-b border-slate-100">
          <h2 className="text-base font-semibold text-slate-900">Kelola Kategori Barang</h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Tambah atau hapus kategori inventaris. Kategori yang sedang digunakan tidak dapat dihapus.
          </p>
        </div>

        <form onSubmit={handleAddCategory} className="mt-5 flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={newCatName}
            onChange={(e) => setNewCatName(e.target.value)}
            placeholder="Nama kategori baru"
            aria-label="Nama kategori baru"
            required
            className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg"
          />
          <input
            type="text"
            value={newCatDesc}
            onChange={(e) => setNewCatDesc(e.target.value)}
            placeholder="Deskripsi singkat (opsional)"
            aria-label="Deskripsi kategori"
            className="flex-1 px-3 py-2 text-sm border border-slate-200 rounded-lg"
          />
          <button
            type="submit"
            disabled={addingCat}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 text-sm font-semibold text-white bg-blue-700 hover:bg-blue-800 rounded-lg whitespace-nowrap disabled:opacity-50"
          >
            <Plus className="w-4 h-4" />
            Tambah
          </button>
        </form>

        <div className="mt-5 divide-y divide-slate-100 border border-slate-200 rounded-lg overflow-hidden">
          {categories.map((cat) => (
            <div key={cat.id} className="px-4 py-3 flex items-center justify-between gap-3 bg-white">
              <div className="min-w-0">
                <p className="text-sm font-medium text-slate-900">{cat.name}</p>
                <p className="text-xs text-slate-500 truncate">
                  {cat.description || 'Tanpa deskripsi'} ·{' '}
                  <span className="font-mono">{cat.itemCount || 0} barang</span>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDeleteCatTarget(cat)}
                disabled={(cat.itemCount || 0) > 0}
                title={
                  (cat.itemCount || 0) > 0
                    ? 'Kategori masih digunakan barang'
                    : `Hapus kategori ${cat.name}`
                }
                aria-label={`Hapus kategori ${cat.name}`}
                className="p-1.5 rounded-md text-slate-400 hover:text-red-600 hover:bg-red-50 disabled:opacity-30 disabled:cursor-not-allowed"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))}
        </div>
      </section>

      <ConfirmDialog
        open={deleteCatTarget !== null}
        title="Hapus Kategori?"
        message={`Hapus kategori "${deleteCatTarget?.name || ''}" dari master data?`}
        confirmLabel="Hapus Kategori"
        variant="danger"
        loading={deletingCat}
        onConfirm={handleDeleteCategory}
        onCancel={() => setDeleteCatTarget(null)}
      />
    </div>
  );
}
