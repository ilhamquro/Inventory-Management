import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  Boxes,
  CheckCircle2,
  MapPin,
  Printer,
  QrCode,
  Tag,
} from 'lucide-react';
import { fsGetDoc, fsListAll } from '../lib/firebase';
import {
  formatDateID,
  type ScannedLocationQrData,
} from '../shared/inventoryRules';
import { LocationIcon } from './LocationIcon';

interface PublicLocationQrPageProps {
  initialData: ScannedLocationQrData;
  companyName: string;
  onExitQrView: () => void;
}

interface FirestoreLocationDocPartial {
  id: number;
  name: string;
  parentId: number;
  fullPath: string;
  iconKey?: string;
  description?: string;
}

interface FirestoreAssetDocPartial {
  id: number;
  code: string;
  name: string;
  categoryName: string;
  specification?: string;
  location: string;
  purchaseDate?: string;
  isArchived?: boolean;
}

export function PublicLocationQrPage({
  initialData,
  companyName,
  onExitQrView,
}: PublicLocationQrPageProps) {
  const [locData, setLocData] = useState<ScannedLocationQrData>(initialData);
  const [liveAssets, setLiveAssets] = useState<FirestoreAssetDocPartial[] | null>(null);
  const [iconKey, setIconKey] = useState<string | undefined>(undefined);
  const [liveSynced, setLiveSynced] = useState(false);

  useEffect(() => {
    setLocData(initialData);
    let active = true;

    Promise.all([
      initialData.id && initialData.id > 0
        ? fsGetDoc<FirestoreLocationDocPartial>('asset_locations', `aloc_${initialData.id}`)
        : Promise.resolve(null),
      fsListAll<FirestoreAssetDocPartial>('assets'),
    ])
      .then(([locDoc, allAssets]) => {
        if (!active) return;

        const targetFullPath = (locDoc?.fullPath || initialData.fullPath || initialData.name).trim();
        const targetName = (locDoc?.name || initialData.name).trim();

        if (locDoc) {
          setIconKey(locDoc.iconKey);
        }

        const matchedAssets = allAssets
          .filter((a) => !a.isArchived)
          .filter((a) => {
            const aLoc = (a.location || '').trim().toLowerCase();
            const fpLower = targetFullPath.toLowerCase();
            const nmLower = targetName.toLowerCase();
            return (
              aLoc === fpLower ||
              aLoc === nmLower ||
              aLoc.startsWith(`${fpLower} - `)
            );
          })
          .sort((a, b) => (a.code || '').localeCompare(b.code || '', 'id'));

        setLiveAssets(matchedAssets);
        setLocData((prev) => ({
          ...prev,
          name: targetName,
          fullPath: targetFullPath,
          description: locDoc?.description || prev.description,
        }));
        setLiveSynced(true);
      })
      .catch(() => {
        // Fallback to URL query params if offline
      });

    return () => {
      active = false;
    };
  }, [initialData]);

  const displayedAssets =
    liveAssets !== null
      ? liveAssets.map((a) => ({
          code: a.code,
          name: a.name,
          categoryName: a.categoryName,
          specification: a.specification || '-',
          location: a.location,
          purchaseDate: a.purchaseDate ? formatDateID(a.purchaseDate) : '-',
        }))
      : (locData.assets || []).map((item) => ({
          code: item.code,
          name: item.name,
          categoryName: item.categoryName,
          specification: '-',
          location: locData.fullPath,
          purchaseDate: item.purchaseDate ? formatDateID(item.purchaseDate) : '-',
        }));

  return (
    <div
      data-testid="public-location-qr-page"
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
                INVENTIK — INFORMASI LOKASI ASSET
              </p>
              <p className="text-xs text-slate-500 truncate">
                {companyName || 'Web Inventaris PeTIK Depok'}
              </p>
            </div>
          </div>

          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
            <CheckCircle2 className="w-3.5 h-3.5" />
            {liveSynced ? 'Data Lokasi Terverifikasi' : 'Hasil Scan QR Lokasi'}
          </span>
        </div>

        {/* Main Location Card */}
        <div className="bg-white border border-slate-200/90 rounded-2xl overflow-hidden shadow-sm">
          {/* Blue Hero Banner */}
          <div className="bg-gradient-to-r from-[#0D59F2] to-blue-700 text-white p-5 sm:p-6 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/15 text-white text-xs font-bold">
                <QrCode className="w-3.5 h-3.5" />
                LOKASI PENEMPATAN ASSET
              </span>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/20 text-white text-xs font-bold">
                <Boxes className="w-3.5 h-3.5" />
                {displayedAssets.length} Asset Terdaftar
              </span>
            </div>

            <div className="flex items-center gap-3.5 pt-1">
              <div className="w-12 h-12 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shrink-0">
                <LocationIcon
                  iconKey={iconKey}
                  locationName={locData.fullPath}
                  className="w-6 h-6 text-white"
                />
              </div>
              <div className="min-w-0">
                <h1
                  data-testid="scanned-location-title"
                  className="text-xl sm:text-2xl font-extrabold tracking-tight leading-snug"
                >
                  {locData.name}
                </h1>
                <p
                  data-testid="scanned-location-fullpath"
                  className="text-xs sm:text-sm text-blue-100 font-medium mt-0.5 flex items-center gap-1.5"
                >
                  <MapPin className="w-3.5 h-3.5 shrink-0" />
                  <span>Hirarki Lokasi: {locData.fullPath}</span>
                </p>
              </div>
            </div>

            {locData.description && (
              <p className="text-xs text-blue-50 bg-black/15 rounded-xl p-3 border border-white/15">
                {locData.description}
              </p>
            )}
          </div>

          {/* Asset List in this Location */}
          <div className="p-4 sm:p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Daftar Asset di Lokasi {locData.fullPath}
              </h2>
              <span className="text-xs font-bold text-[#0D59F2]">
                Total: {displayedAssets.length} Asset
              </span>
            </div>

            {displayedAssets.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-8 text-center">
                <p className="text-sm font-semibold text-slate-600">
                  Belum ada asset yang ditempatkan di lokasi ini.
                </p>
              </div>
            ) : (
              <div
                data-testid="scanned-location-assets-list"
                className="divide-y divide-slate-100 border border-slate-200/90 rounded-2xl overflow-hidden bg-white"
              >
                {displayedAssets.map((item, idx) => (
                  <div
                    key={`${item.code}-${idx}`}
                    className="p-3.5 sm:p-4 flex items-start justify-between gap-3 hover:bg-slate-50/80 transition-colors"
                  >
                    <div className="flex items-start gap-3 min-w-0">
                      <div className="w-8 h-8 rounded-xl bg-[#EBF2FF] text-[#0D59F2] flex items-center justify-center shrink-0 mt-0.5">
                        <Tag className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-mono text-xs font-bold text-[#0D59F2] bg-[#EBF2FF] px-2 py-0.5 rounded-md">
                            {item.code}
                          </span>
                          <span className="text-sm font-bold text-slate-900">
                            {item.name}
                          </span>
                        </div>
                        <p className="text-xs text-slate-500 mt-1">
                          Kategori: <strong className="text-slate-700">{item.categoryName}</strong>
                          {item.specification && item.specification !== '-'
                            ? ` · Spesifikasi: ${item.specification}`
                            : ''}
                        </p>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Bottom Actions */}
            <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-semibold text-slate-700 bg-slate-100 hover:bg-slate-200 transition-colors"
              >
                <Printer className="w-3.5 h-3.5" />
                Cetak Daftar Asset Lokasi
              </button>

              <button
                type="button"
                onClick={onExitQrView}
                data-testid="exit-public-location-qr-btn"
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
        Halaman Informasi Lokasi Asset Otomatis · {companyName || 'INVENTIK PeTIK Depok'}
      </p>
    </div>
  );
}
