import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Building2,
  Calendar,
  CheckCircle2,
  FileText,
  Layers,
  MapPin,
  Printer,
  QrCode,
  ShieldCheck,
  ShoppingBag,
  Tag,
} from 'lucide-react';
import { fsGetDoc } from '../lib/firebase';
import {
  formatCurrencyIDR,
  formatDateID,
  type ScannedAssetQrData,
} from '../shared/inventoryRules';

interface PublicAssetQrPageProps {
  initialData: ScannedAssetQrData;
  companyName: string;
  onExitQrView: () => void;
}

interface FirestoreAssetDocPartial {
  id: number;
  code: string;
  name: string;
  categoryName: string;
  specification: string;
  location: string;
  purchaseDate: string;
  purchasePrice: number;
  purchaseSource?: string;
  warrantyPeriod?: string;
}

export function PublicAssetQrPage({
  initialData,
  companyName,
  onExitQrView,
}: PublicAssetQrPageProps) {
  const [assetData, setAssetData] = useState<ScannedAssetQrData>(initialData);
  const [liveSynced, setLiveSynced] = useState(false);

  useEffect(() => {
    setAssetData(initialData);
    if (!initialData.id) return;

    let active = true;
    fsGetDoc<FirestoreAssetDocPartial>('assets', `ast_${initialData.id}`)
      .then((doc) => {
        if (!active || !doc) return;
        const purchaseDate = (doc.purchaseDate || initialData.purchaseDate || '').trim();
        const purchaseYear =
          purchaseDate && /^\d{4}/.test(purchaseDate)
            ? purchaseDate.slice(0, 4)
            : initialData.purchaseYear;
        const formattedPurchaseDate = purchaseDate
          ? formatDateID(purchaseDate)
          : initialData.formattedPurchaseDate;
        const name = doc.name || initialData.name;
        const location = doc.location || initialData.location;

        setAssetData({
          id: doc.id,
          code: doc.code || initialData.code,
          name,
          categoryName: doc.categoryName || initialData.categoryName,
          location,
          purchaseDate,
          purchaseYear,
          formattedPurchaseDate,
          purchaseSource: (doc.purchaseSource || '').trim() || initialData.purchaseSource,
          warrantyPeriod: (doc.warrantyPeriod || '').trim() || initialData.warrantyPeriod,
          purchasePrice:
            typeof doc.purchasePrice === 'number'
              ? doc.purchasePrice
              : initialData.purchasePrice,
          specification: doc.specification || initialData.specification,
          headlineSummary: `${name} — Lokasi di ${location}, Pembelian Tahun ${purchaseYear} (${formattedPurchaseDate})`,
        });
        setLiveSynced(true);
      })
      .catch(() => {
        // Fallback to URL query params if offline or unauthenticated rule blocks read
      });

    return () => {
      active = false;
    };
  }, [initialData]);

  return (
    <div
      data-testid="public-asset-qr-page"
      className="min-h-screen bg-[#F4F6FA] text-slate-900 flex flex-col justify-between p-4 sm:p-6 lg:p-10"
    >
      <div className="max-w-2xl w-full mx-auto space-y-5">
        {/* Top Bar Branding */}
        <div className="flex items-center justify-between gap-3 bg-white border border-slate-200/90 rounded-2xl px-4 py-3.5 shadow-2xs">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-white border border-slate-200 p-1 flex items-center justify-center shrink-0">
              <img
                src="/assets/aistudio/petik_1_954c412e.png"
                alt="Logo INVENTIK"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <p className="text-sm font-extrabold text-slate-900 tracking-tight truncate">
                INVENTIK — INFORMASI DATA ASSET
              </p>
              <p className="text-xs text-slate-500 truncate">
                {companyName || 'Web Inventaris PeTIK Depok'}
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {liveSynced ? 'Data Asset Terverifikasi' : 'Hasil Scan QR Asset'}
          </span>
        </div>

        {/* Main Asset Info Card */}
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-sm">
          {/* Blue Hero Banner */}
          <div className="bg-gradient-to-r from-[#0D59F2] to-blue-700 text-white p-5 sm:p-6 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/15 text-white font-mono text-xs font-bold backdrop-blur-2xs">
                <QrCode className="w-3.5 h-3.5" />
                {assetData.code}
              </span>
              <span className="text-xs font-medium text-blue-100">
                Kategori: <strong className="text-white">{assetData.categoryName}</strong>
              </span>
            </div>

            <h1
              data-testid="scanned-asset-title"
              className="text-xl sm:text-2xl font-extrabold tracking-tight leading-snug pt-1"
            >
              {assetData.name}
            </h1>

            <p
              data-testid="scanned-asset-headline"
              className="text-xs sm:text-sm text-blue-50 font-medium leading-relaxed bg-black/15 rounded-xl p-3 border border-white/15"
            >
              {assetData.headlineSummary}
            </p>
          </div>

          {/* Complete Asset Details Grid — Ordered: 1. Kode & Nama Aset, 2. Kategori, 3. Spesifikasi, 4. Lokasi, 5. Tgl Pembelian, 6. Tempat Pembelian, 7. Masa Garansi, 8. Harga Beli */}
          <div className="p-4 sm:p-6 space-y-4">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Rincian Informasi Barang / Asset
            </h2>

            <div data-testid="scanned-asset-ordered-fields" className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 text-xs">
              {/* 1. Kode dan Nama Aset */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-white flex items-start gap-2.5">
                <Tag className="w-4 h-4 text-[#0D59F2] shrink-0 mt-0.5" />
                <div>
                  <p className="text-slate-500">Kode dan Nama Aset</p>
                  <p className="font-bold text-slate-900 mt-0.5">
                    {assetData.code} — {assetData.name}
                  </p>
                </div>
              </div>

              {/* 2. Kategori */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-white flex items-start gap-2.5">
                <Building2 className="w-4 h-4 text-[#0D59F2] shrink-0 mt-0.5" />
                <div>
                  <p className="text-slate-500">Kategori</p>
                  <p className="font-bold text-slate-900 mt-0.5">{assetData.categoryName}</p>
                </div>
              </div>

              {/* 3. Spesifikasi */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-slate-50/70 flex items-start gap-2.5 sm:col-span-2">
                <FileText className="w-4 h-4 text-[#0D59F2] shrink-0 mt-0.5" />
                <div>
                  <p className="text-slate-500">Spesifikasi</p>
                  <p className="font-semibold text-slate-800 mt-0.5 leading-relaxed">
                    {assetData.specification || '-'}
                  </p>
                </div>
              </div>

              {/* 4. Lokasi */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-white flex items-start gap-2.5">
                <MapPin className="w-4 h-4 text-[#0D59F2] shrink-0 mt-0.5" />
                <div>
                  <p className="text-slate-500">Lokasi</p>
                  <p data-testid="scanned-asset-location" className="font-bold text-slate-900 mt-0.5">
                    {assetData.location}
                  </p>
                </div>
              </div>

              {/* 5. Tgl Pembelian */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-white flex items-start gap-2.5">
                <Calendar className="w-4 h-4 text-[#0D59F2] shrink-0 mt-0.5" />
                <div>
                  <p className="text-slate-500">Tgl Pembelian</p>
                  <p data-testid="scanned-asset-purchase-date" className="font-bold text-slate-900 mt-0.5">
                    {assetData.formattedPurchaseDate} (Tahun {assetData.purchaseYear})
                  </p>
                </div>
              </div>

              {/* 6. Tempat Pembelian */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-white flex items-start gap-2.5">
                <ShoppingBag className="w-4 h-4 text-[#0D59F2] shrink-0 mt-0.5" />
                <div>
                  <p className="text-slate-500">Tempat Pembelian</p>
                  <p className="font-bold text-slate-900 mt-0.5">{assetData.purchaseSource || '-'}</p>
                </div>
              </div>

              {/* 7. Masa Garansi */}
              <div className="p-3.5 rounded-xl border border-slate-200 bg-white flex items-start gap-2.5">
                <ShieldCheck className="w-4 h-4 text-[#0D59F2] shrink-0 mt-0.5" />
                <div>
                  <p className="text-slate-500">Masa Garansi</p>
                  <p className="font-bold text-slate-900 mt-0.5">{assetData.warrantyPeriod || '-'}</p>
                </div>
              </div>

              {/* 8. Harga Beli */}
              {assetData.purchasePrice !== null && (
                <div className="p-3.5 rounded-xl border border-slate-200 bg-white flex items-start gap-2.5 sm:col-span-2">
                  <Layers className="w-4 h-4 text-[#0D59F2] shrink-0 mt-0.5" />
                  <div>
                    <p className="text-slate-500">Harga Beli</p>
                    <p className="text-sm font-extrabold text-slate-900 mt-0.5 tabular-nums">
                      {formatCurrencyIDR(assetData.purchasePrice)}
                    </p>
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Actions */}
            <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak Informasi Asset
              </button>

              <button
                type="button"
                onClick={onExitQrView}
                data-testid="exit-public-qr-view-btn"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-semibold text-white bg-[#0D59F2] hover:bg-blue-700 transition-colors shadow-xs"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                Buka Aplikasi INVENTIK
              </button>
            </div>
          </div>
        </div>
      </div>

      <p className="text-center text-[11px] text-slate-400 mt-6">
        Halaman Informasi Data Asset Otomatis · {companyName || 'INVENTIK PeTIK Depok'}
      </p>
    </div>
  );
}
