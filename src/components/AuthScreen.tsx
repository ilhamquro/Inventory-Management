import React, { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Lock,
  ShieldCheck,
  Sparkles,
  User as UserIcon,
  Users,
} from 'lucide-react';
import { apiRequest, ApiError } from '../lib/api';
import type { AuthUser } from '../shared/types';

const LOGO_WHITE_ON_COLOR = '/assets/aistudio/Mask_group_2d98339e.png';
const LOGO_COLOR_ON_WHITE = '/assets/aistudio/petik_1_954c412e.png';

interface AuthScreenProps {
  needsSetup: boolean;
  companyName: string;
  onAuthenticated: (token: string, user: AuthUser) => void;
}

export function AuthScreen({ needsSetup, companyName, onAuthenticated }: AuthScreenProps) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [adminPassword, setAdminPassword] = useState('');
  const [userPassword, setUserPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const subtitleText = companyName || 'Web Inventoris PeTIK Depok';

  const handleSetupSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (adminPassword.length < 6) {
      setError('Kata sandi Admin minimal 6 karakter.');
      return;
    }
    if (userPassword.length < 6) {
      setError('Kata sandi akun User (Read-Only) minimal 6 karakter.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/setup', {
        method: 'POST',
        body: { adminPassword, userPassword },
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal menyelesaikan aktivasi awal.');
    } finally {
      setLoading(false);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!identifier.trim() || !password) {
      setError('Username/email dan kata sandi wajib diisi.');
      return;
    }
    setLoading(true);
    try {
      const res = await apiRequest<{ token: string; user: AuthUser }>('/api/auth/login', {
        method: 'POST',
        body: { identifier: identifier.trim(), password },
      });
      onAuthenticated(res.token, res.user);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal masuk ke sistem.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F4F6FA] flex flex-col lg:flex-row">
      {/* Left Brand & Overview Column (Colored Background -> Uses White Logo) */}
      <div className="lg:w-[46%] bg-gradient-to-br from-[#0A2558] via-[#0D3B9E] to-[#0D59F2] text-white p-8 lg:p-14 flex flex-col justify-between relative overflow-hidden">
        <div className="relative z-10">
          <div className="flex items-center gap-3.5">
            <div className="w-12 h-12 rounded-2xl bg-white/10 backdrop-blur-xs border border-white/20 p-1.5 flex items-center justify-center shadow-sm shrink-0">
              <img
                src={LOGO_WHITE_ON_COLOR}
                alt="Logo PeTIK Depok Putih"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <span className="text-xl font-extrabold tracking-tight block leading-none">
                INVENTIK
              </span>
              <span className="text-xs text-blue-100 font-medium mt-1 block">
                {subtitleText}
              </span>
            </div>
          </div>

          <div className="mt-12 lg:mt-16 max-w-md">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold bg-white/15 text-blue-50 border border-white/20">
              <Sparkles className="w-3.5 h-3.5" />
              Sistem Inventaris & Aset Terpadu
            </span>
            <h1 className="mt-4 text-3xl lg:text-4xl font-bold tracking-tight leading-tight text-balance">
              Kelola Inventaris Barang & Aset PeTIK Depok Secara Real-Time
            </h1>
            <p className="mt-4 text-sm text-blue-100/90 leading-relaxed">
              Pantau stok barang operasional dengan ID otomatis, transaksi Stock In & Stock Out, belanja bulanan, penyusutan aset tetap, serta ekspor laporan langsung ke format Excel (.xlsx) dan PDF.
            </p>
          </div>
        </div>

        <div className="relative z-10 mt-10 pt-8 border-t border-white/15 grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <div className="bg-white/10 backdrop-blur-xs rounded-2xl p-4 border border-white/15">
            <div className="flex items-center gap-2 font-semibold text-white">
              <CheckCircle2 className="w-4 h-4 text-emerald-300 shrink-0" />
              <span>ID Otomatis & Ekspor Excel</span>
            </div>
            <p className="mt-1.5 text-blue-100/85 leading-relaxed">
              Setiap penambahan barang (BRG-0001) dan inventori aset (AST-0001) terisi otomatis serta siap diekspor ke Excel.
            </p>
          </div>
          <div className="bg-white/10 backdrop-blur-xs rounded-2xl p-4 border border-white/15">
            <div className="flex items-center gap-2 font-semibold text-white">
              <Users className="w-4 h-4 text-blue-200 shrink-0" />
              <span>Kontrol Hak Akses Pengguna</span>
            </div>
            <p className="mt-1.5 text-blue-100/85 leading-relaxed">
              Pemisahan peran Admin (kelola penuh) dan User (Read-Only) melalui menu Manajemen Pengguna.
            </p>
          </div>
        </div>
      </div>

      {/* Right Authentication Form Column (White Card -> Uses Colored Logo) */}
      <div className="flex-1 flex items-center justify-center p-5 sm:p-10">
        <div className="w-full max-w-md bg-white border border-slate-200/90 rounded-3xl p-7 sm:p-9 shadow-sm">
          {/* Brand Header on White Card */}
          <div className="flex items-center gap-3.5 pb-6 mb-6 border-b border-slate-100">
            <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200/80 p-1.5 flex items-center justify-center shadow-2xs shrink-0">
              <img
                src={LOGO_COLOR_ON_WHITE}
                alt="Logo INVENTIK PeTIK Depok"
                className="w-full h-full object-contain"
              />
            </div>
            <div>
              <p className="text-lg font-extrabold text-slate-900 tracking-tight leading-none">
                INVENTIK
              </p>
              <p className="text-xs font-medium text-slate-500 mt-1">
                {subtitleText}
              </p>
            </div>
          </div>

          {needsSetup ? (
            <>
              <div className="flex items-center gap-2 text-[#0D59F2] mb-2">
                <ShieldCheck className="w-5 h-5" />
                <span className="text-xs font-semibold">Aktivasi Pertama Kali</span>
              </div>
              <h2 className="text-xl font-bold text-slate-900">Atur Kata Sandi Sistem</h2>
              <form onSubmit={handleSetupSubmit} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="setup-admin-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Kata Sandi Admin <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="setup-admin-password"
                    type="password"
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    required
                    minLength={6}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl"
                  />
                </div>
                <div>
                  <label htmlFor="setup-user-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Kata Sandi User <span className="text-red-500">*</span>
                  </label>
                  <input
                    id="setup-user-password"
                    type="password"
                    value={userPassword}
                    onChange={(e) => setUserPassword(e.target.value)}
                    required
                    minLength={6}
                    className="w-full px-3.5 py-2.5 text-sm border border-slate-200 rounded-xl"
                  />
                </div>
                {error && (
                  <div className="p-3 text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl">
                    {error}
                  </div>
                )}
                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-4 text-sm font-semibold text-white bg-[#0D59F2] hover:bg-blue-700 rounded-xl transition-colors disabled:opacity-50"
                >
                  {loading ? 'Mengaktifkan...' : 'Aktifkan Sistem'}
                </button>
              </form>
            </>
          ) : (
            <>
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-[#EBF2FF] text-[#0D59F2] text-xs font-semibold mb-3">
                <ShieldCheck className="w-3.5 h-3.5" />
                Masuk ke Akun
              </div>
              <h2 className="text-2xl font-bold text-slate-900 tracking-tight">
                Selamat Datang
              </h2>
              <p className="text-xs text-slate-500 mt-1 leading-relaxed">
                Silakan masukkan username atau email beserta kata sandi Anda untuk mengakses dashboard INVENTIK.
              </p>

              <form onSubmit={handleLoginSubmit} className="mt-6 space-y-4">
                <div>
                  <label htmlFor="login-identifier" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Username atau Email <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <UserIcon className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-identifier"
                      type="text"
                      value={identifier}
                      onChange={(e) => {
                        setIdentifier(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="Masukkan username atau email"
                      autoComplete="username"
                      autoFocus
                      required
                      className="w-full pl-10 pr-4 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0D59F2]/20 focus:border-[#0D59F2] transition-all"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="login-password" className="block text-xs font-semibold text-slate-700 mb-1.5">
                    Kata Sandi <span className="text-red-500">*</span>
                  </label>
                  <div className="relative">
                    <Lock className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        if (error) setError(null);
                      }}
                      placeholder="Masukkan kata sandi"
                      autoComplete="current-password"
                      required
                      className="w-full pl-10 pr-10 py-2.5 text-sm border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-[#0D59F2]/20 focus:border-[#0D59F2] transition-all"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      aria-label="Tampilkan atau sembunyikan kata sandi"
                      className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 transition-colors"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {error && (
                  <div
                    role="alert"
                    className="p-3 text-xs font-medium text-red-700 bg-red-50 border border-red-200 rounded-xl"
                  >
                    {error}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="w-full py-3 px-4 text-sm font-semibold text-white bg-[#0D59F2] hover:bg-blue-700 rounded-xl transition-all shadow-xs inline-flex items-center justify-center gap-2 disabled:opacity-50 cursor-pointer"
                >
                  <span>{loading ? 'Memverifikasi...' : 'Masuk ke Dashboard'}</span>
                  {!loading && <ArrowRight className="w-4 h-4" />}
                </button>
              </form>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
