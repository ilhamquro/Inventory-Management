import type {
  AssetDepreciationResult,
  AssetStatus,
  DepreciationMethod,
  DepreciationTimeBasis,
  LocationIconKey,
  StockStatus,
} from './types';

export const DEFAULT_MINIMUM_STOCK = 7;

export function isLandCategoryName(categoryName: string): boolean {
  const lower = (categoryName || '').trim().toLowerCase();
  return lower === 'tanah' || lower.startsWith('tanah ') || lower.includes('lahan') || lower === 'land';
}

export function addYearsToIsoDate(dateStr: string, years: number): string | null {
  if (!dateStr || !/^\d{4}-\d{2}-\d{2}$/.test(dateStr) || years <= 0) {
    return null;
  }
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y + years, m - 1, d));
  return dt.toISOString().slice(0, 10);
}

export function calculateAssetDepreciation(params: {
  purchaseDate: string;
  purchasePrice: number;
  usefulLifeYears: number;
  residualValue: number;
  isDepreciable: boolean;
  depreciationMethod?: DepreciationMethod;
  timeBasis?: DepreciationTimeBasis;
  referenceDate?: string;
}): AssetDepreciationResult {
  const method: DepreciationMethod = params.depreciationMethod || 'STRAIGHT_LINE';
  const timeBasis: DepreciationTimeBasis = params.timeBasis || 'MONTHLY';
  const price = Math.max(0, Number.isFinite(params.purchasePrice) ? params.purchasePrice : 0);
  const rawResidual = Math.max(0, Number.isFinite(params.residualValue) ? params.residualValue : 0);
  const residual = Math.min(price, rawResidual);
  const usefulLifeYears = Math.max(0, Math.floor(Number(params.usefulLifeYears) || 0));

  if (!params.isDepreciable || usefulLifeYears <= 0 || price === 0) {
    return {
      isDepreciable: false,
      depreciationMethod: method,
      timeBasis,
      depreciationEndDate: null,
      depreciableBase: 0,
      annualDepreciation: 0,
      monthlyDepreciation: 0,
      elapsedYears: 0,
      elapsedMonths: 0,
      totalMonths: 0,
      elapsedDays: 0,
      totalDays: 0,
      accumulatedDepreciation: 0,
      depreciationPercentage: 0,
      currentBookValue: price,
      assetStatus: 'Tidak Disusutkan',
    };
  }

  const depreciableBase = Math.max(0, price - residual);
  const annualDepreciation = Math.round((depreciableBase / usefulLifeYears) * 100) / 100;
  const monthlyDepreciation = Math.round((annualDepreciation / 12) * 100) / 100;
  const depreciationEndDate = addYearsToIsoDate(params.purchaseDate, usefulLifeYears);

  const refIso =
    params.referenceDate && /^\d{4}-\d{2}-\d{2}$/.test(params.referenceDate)
      ? params.referenceDate
      : new Date().toISOString().slice(0, 10);

  const parseUtc = (iso: string) => {
    const [y, m, d] = iso.split('-').map(Number);
    return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
  };

  const startDt = /^\d{4}-\d{2}-\d{2}$/.test(params.purchaseDate)
    ? parseUtc(params.purchaseDate)
    : parseUtc(refIso);
  const endDt = depreciationEndDate ? parseUtc(depreciationEndDate) : startDt;
  const nowDt = parseUtc(refIso);

  const totalMonths = usefulLifeYears * 12;
  const msPerDay = 24 * 60 * 60 * 1000;
  const totalDays = Math.max(1, Math.round((endDt.getTime() - startDt.getTime()) / msPerDay));
  const rawElapsedDays = Math.max(0, Math.round((nowDt.getTime() - startDt.getTime()) / msPerDay));
  const elapsedDays = Math.min(totalDays, rawElapsedDays);

  const rawElapsedMonths =
    (nowDt.getUTCFullYear() - startDt.getUTCFullYear()) * 12 +
    (nowDt.getUTCMonth() - startDt.getUTCMonth()) +
    (nowDt.getUTCDate() >= startDt.getUTCDate() ? 0 : -1);
  const elapsedMonths = Math.min(totalMonths, Math.max(0, rawElapsedMonths));

  const elapsedFraction =
    timeBasis === 'DAILY'
      ? Math.min(1, elapsedDays / totalDays)
      : Math.min(1, totalMonths > 0 ? elapsedMonths / totalMonths : 0);

  const elapsedYears = Math.round(elapsedFraction * usefulLifeYears * 1000) / 1000;

  let accumulatedDepreciation = 0;
  if (depreciableBase === 0) {
    accumulatedDepreciation = 0;
  } else if (elapsedFraction >= 1) {
    accumulatedDepreciation = depreciableBase;
  } else if (method === 'DECLINING_BALANCE') {
    const rate = Math.min(0.95, 2 / usefulLifeYears);
    const fullYears = Math.floor(elapsedYears);
    const partialYear = elapsedYears - fullYears;
    let book = price;
    for (let y = 0; y < fullYears; y++) {
      const dep = book * rate;
      book = Math.max(residual, book - dep);
    }
    if (partialYear > 0 && book > residual) {
      const dep = book * rate * partialYear;
      book = Math.max(residual, book - dep);
    }
    accumulatedDepreciation = Math.min(depreciableBase, Math.max(0, Math.round((price - book) * 100) / 100));
  } else {
    // Straight Line Depreciation: Accumulated Depreciation = Annual Depreciation * Elapsed Depreciation Period
    const rawAcc = annualDepreciation * (elapsedFraction * usefulLifeYears);
    accumulatedDepreciation = Math.min(depreciableBase, Math.max(0, Math.round(rawAcc * 100) / 100));
  }

  const currentBookValue = Math.max(
    residual,
    Math.round((price - accumulatedDepreciation) * 100) / 100
  );

  const rawPct =
    depreciableBase > 0
      ? (accumulatedDepreciation / depreciableBase) * 100
      : elapsedFraction >= 1
      ? 100
      : 0;
  const depreciationPercentage = Math.min(100, Math.max(0, Math.round(rawPct * 10) / 10));

  const assetStatus: AssetStatus =
    depreciationPercentage >= 100 || elapsedFraction >= 1 ? 'Selesai' : 'Dalam Penyusutan';

  return {
    isDepreciable: true,
    depreciationMethod: method,
    timeBasis,
    depreciationEndDate,
    depreciableBase,
    annualDepreciation,
    monthlyDepreciation,
    elapsedYears,
    elapsedMonths,
    totalMonths,
    elapsedDays,
    totalDays,
    accumulatedDepreciation,
    depreciationPercentage,
    currentBookValue,
    assetStatus,
  };
}

export function getStockStatus(currentStock: number, minimumStock: number = DEFAULT_MINIMUM_STOCK): StockStatus {
  const safeStock = Math.max(0, Math.floor(currentStock));
  const safeMin = Math.max(0, Math.floor(minimumStock));
  if (safeStock === 0) {
    return 'Out of Stock';
  }
  if (safeStock <= safeMin) {
    return 'Warning';
  }
  return 'Healthy';
}

/**
 * Menghitung jumlah barang yang perlu di-stok lagi agar status stok kembali Healthy (> minimumStock).
 * Contoh: sisa stok = 1, stok minimal = 2 -> target aman (> 2) adalah 3 -> perlu di-stok lagi sebanyak (2 + 1) - 1 = 2.
 * Jika stok saat ini sudah > minimumStock (Healthy), maka hasilnya 0.
 */
export function calculateRestockNeeded(
  currentStock: number,
  minimumStock: number = DEFAULT_MINIMUM_STOCK
): number {
  const safeStock = Math.max(0, Math.floor(Number(currentStock) || 0));
  const safeMin = Math.max(0, Math.floor(Number(minimumStock) || 0));
  if (safeStock > safeMin) {
    return 0;
  }
  return safeMin + 1 - safeStock;
}

export function formatRestockRecommendation(params: {
  name: string;
  currentStock: number;
  minimumStock: number;
  unit?: string;
}): string {
  const safeName = (params.name || 'Barang').trim();
  const safeStock = Math.max(0, Math.floor(Number(params.currentStock) || 0));
  const safeMin = Math.max(0, Math.floor(Number(params.minimumStock) || 0));
  const needed = calculateRestockNeeded(safeStock, safeMin);
  const unitText = params.unit ? ` ${params.unit.trim()}` : '';

  if (needed <= 0) {
    return `${safeName} memiliki stok ${formatNumberID(safeStock)}${unitText} (di atas stok minimal ${formatNumberID(safeMin)}${unitText}, status Healthy).`;
  }

  return `${safeName} sisa ${formatNumberID(safeStock)} sedangkan stok minimal ${formatNumberID(safeMin)}, maka ${safeName} perlu di-stok lagi sebanyak ${formatNumberID(needed)}${unitText}`;
}


export function calculateStockIn(previousStock: number, incomingQuantity: number): number {
  if (!Number.isInteger(previousStock) || previousStock < 0) {
    throw new Error('Stok sebelumnya tidak valid.');
  }
  if (!Number.isInteger(incomingQuantity) || incomingQuantity <= 0) {
    throw new Error('Jumlah barang masuk harus berupa bilangan bulat lebih dari 0.');
  }
  return previousStock + incomingQuantity;
}

export function calculateStockOut(previousStock: number, outgoingQuantity: number): number {
  if (!Number.isInteger(previousStock) || previousStock < 0) {
    throw new Error('Stok tersedia tidak valid.');
  }
  if (!Number.isInteger(outgoingQuantity) || outgoingQuantity <= 0) {
    throw new Error('Jumlah barang keluar harus berupa bilangan bulat lebih dari 0.');
  }
  if (outgoingQuantity > previousStock) {
    throw new Error(
      `Stok tidak mencukupi. Stok tersedia: ${previousStock}, jumlah diminta: ${outgoingQuantity}.`
    );
  }
  return previousStock - outgoingQuantity;
}

export function calculatePurchaseItemSubtotal(quantity: number, unitPrice: number): number {
  if (!Number.isInteger(quantity) || quantity <= 0) {
    throw new Error('Jumlah pembelian harus lebih dari 0.');
  }
  if (!Number.isFinite(unitPrice) || unitPrice < 0) {
    throw new Error('Harga satuan tidak boleh bernilai negatif.');
  }
  return Math.round(quantity * unitPrice * 100) / 100;
}

export function calculatePurchaseTotal(
  items: Array<{ quantity: number; unitPrice: number }>
): number {
  const total = items.reduce((sum, item) => {
    return sum + calculatePurchaseItemSubtotal(item.quantity, item.unitPrice);
  }, 0);
  return Math.round(total * 100) / 100;
}

export function formatCurrencyIDR(amount: number): string {
  const value = Number.isFinite(amount) ? amount : 0;
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(value);
}

export function formatNumberID(value: number): string {
  const num = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat('id-ID').format(num);
}

export function formatDateID(dateStr: string | null | undefined): string {
  if (!dateStr) return '-';
  const parsed = new Date(dateStr.includes('T') ? dateStr : `${dateStr}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

export function formatDateTimeID(dateStr: string | null | undefined): string {
  if (!dateStr) return '-';
  const normalized = dateStr.includes('T') ? dateStr : dateStr.replace(' ', 'T') + 'Z';
  const parsed = new Date(normalized);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}

export function validateReceiptFile(
  originalName: string,
  mimeType: string,
  bytes: Uint8Array,
  maxBytes: number = 5 * 1024 * 1024
): { ok: true; ext: string; normalizedMime: string } | { ok: false; error: string } {
  if (!bytes || bytes.length === 0) {
    return { ok: false, error: 'File struk kosong.' };
  }
  if (bytes.length > maxBytes) {
    const maxMb = Math.round((maxBytes / (1024 * 1024)) * 10) / 10;
    return { ok: false, error: `Ukuran file melebihi batas maksimum ${maxMb} MB.` };
  }

  const lower = originalName.toLowerCase();
  const extMatch = lower.match(/\.(jpg|jpeg|png|pdf)$/);
  if (!extMatch) {
    return { ok: false, error: 'Format file harus JPG, JPEG, PNG, atau PDF.' };
  }
  const ext = `.${extMatch[1]}`;

  const allowedMimes: Record<string, string[]> = {
    '.jpg': ['image/jpeg', 'image/jpg'],
    '.jpeg': ['image/jpeg', 'image/jpg'],
    '.png': ['image/png'],
    '.pdf': ['application/pdf'],
  };

  if (!allowedMimes[ext].includes(mimeType.toLowerCase())) {
    return { ok: false, error: 'Tipe MIME file tidak sesuai dengan ekstensi struk.' };
  }

  const isJpeg = bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  const isPng =
    bytes.length >= 4 &&
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47;
  const isPdf =
    bytes.length >= 4 &&
    bytes[0] === 0x25 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x44 &&
    bytes[3] === 0x46;

  if ((ext === '.jpg' || ext === '.jpeg') && !isJpeg) {
    return { ok: false, error: 'Isi file bukan gambar JPEG yang valid.' };
  }
  if (ext === '.png' && !isPng) {
    return { ok: false, error: 'Isi file bukan gambar PNG yang valid.' };
  }
  if (ext === '.pdf' && !isPdf) {
    return { ok: false, error: 'Isi file bukan dokumen PDF yang valid.' };
  }

  const normalizedMime =
    ext === '.pdf' ? 'application/pdf' : ext === '.png' ? 'image/png' : 'image/jpeg';

  return { ok: true, ext, normalizedMime };
}

export function formatLeafLocationName(locationPath: string, maxWords = 10): string {
  const raw = (locationPath || '').trim();
  if (!raw) return '-';
  const segments = raw
    .split(/\s*-\s*/)
    .map((s) => s.trim())
    .filter(Boolean);
  const leaf = segments.length > 0 ? segments[segments.length - 1] : raw;
  const words = leaf.split(/\s+/).filter(Boolean);
  if (words.length > maxWords) {
    return `${words.slice(0, maxWords).join(' ')}...`;
  }
  return leaf;
}

export function formatLocationTransferSummary(
  previousLocation: string,
  newLocation: string,
  notes?: string,
  isDraft = false
): string {
  const fromLoc = (previousLocation || '-').trim();
  const toLoc = (newLocation || '-').trim();
  const cleanNotes = (notes || '').trim();
  const prefix = isDraft ? 'Draft perpindahan lokasi' : 'Perpindahan lokasi';
  const base = `${prefix} dari "${fromLoc}" ke "${toLoc}"`;
  return (cleanNotes ? `${base} — Catatan: ${cleanNotes}` : base).slice(0, 500);
}

export function parseLocationTransferSummary(
  summary: string
): { previousLocation: string; newLocation: string; notes: string; status: 'DRAFT' | 'APPROVED' } | null {
  if (!summary) return null;
  const match = summary.match(
    /^(Draft perpindahan lokasi|Perpindahan lokasi) dari "([^"]+)" ke "([^"]+)"(?: — Catatan: (.*))?$/
  );
  if (!match) return null;
  return {
    previousLocation: match[2].trim(),
    newLocation: match[3].trim(),
    notes: (match[4] || '').trim(),
    status: match[1] === 'Draft perpindahan lokasi' ? 'DRAFT' : 'APPROVED',
  };
}

export interface ScannedAssetQrData {
  id: number | null;
  code: string;
  name: string;
  categoryName: string;
  location: string;
  purchaseDate: string;
  purchaseYear: string;
  formattedPurchaseDate: string;
  purchaseSource: string;
  warrantyPeriod: string;
  purchasePrice: number | null;
  specification: string;
  headlineSummary: string;
}

export function buildAssetQrScanUrl(
  asset: {
    id?: number;
    code: string;
    name: string;
    categoryName?: string;
    location: string;
    purchaseDate: string;
    purchaseSource?: string;
    purchasePrice?: number;
    warrantyPeriod?: string;
    specification?: string;
  },
  baseOrigin?: string
): string {
  const rawOrigin =
    baseOrigin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://ais-pre-bsmips3626kh6elvbnggoy-1010505897105.asia-southeast1.run.app');

  // Use Shared App URL (ais-pre-*) when generated from dev URL (ais-dev-*) so smartphones can open it in browser
  const publicOrigin = rawOrigin
    .replace(/^https:\/\/ais-dev-/, 'https://ais-pre-')
    .replace(/\/+$/, '');

  const params = new URLSearchParams();
  params.set('qr', '1');
  if (asset.id && Number.isFinite(asset.id)) {
    params.set('id', String(asset.id));
  }
  params.set('c', (asset.code || '-').trim().slice(0, 40));
  params.set('n', (asset.name || 'Asset').trim().slice(0, 100));
  params.set('loc', (asset.location || '-').trim().slice(0, 100));
  params.set('dt', (asset.purchaseDate || '').trim().slice(0, 20));
  if (asset.categoryName && asset.categoryName.trim()) {
    params.set('cat', asset.categoryName.trim().slice(0, 60));
  }
  if (asset.purchaseSource && asset.purchaseSource.trim() && asset.purchaseSource.trim() !== '-') {
    params.set('src', asset.purchaseSource.trim().slice(0, 80));
  }
  if (asset.warrantyPeriod && asset.warrantyPeriod.trim() && asset.warrantyPeriod.trim() !== '-') {
    params.set('war', asset.warrantyPeriod.trim().slice(0, 60));
  }
  if (typeof asset.purchasePrice === 'number' && Number.isFinite(asset.purchasePrice)) {
    params.set('prc', String(Math.round(asset.purchasePrice)));
  }
  if (asset.specification && asset.specification.trim()) {
    params.set('sp', asset.specification.trim().slice(0, 140));
  }

  return `${publicOrigin}/?${params.toString()}`;
}

export function parseAssetQrScanParams(searchString: string): ScannedAssetQrData | null {
  if (!searchString) return null;
  const normalized = searchString.startsWith('?') ? searchString.slice(1) : searchString;
  const params = new URLSearchParams(normalized);
  if (params.get('qr') !== '1') return null;

  const rawId = Number(params.get('id'));
  const id = Number.isFinite(rawId) && rawId > 0 ? rawId : null;
  const code = (params.get('c') || '-').trim();
  const name = (params.get('n') || 'Data Asset').trim();
  const categoryName = (params.get('cat') || '-').trim();
  const location = (params.get('loc') || '-').trim();
  const purchaseDate = (params.get('dt') || '').trim();
  const purchaseYear =
    purchaseDate && /^\d{4}/.test(purchaseDate) ? purchaseDate.slice(0, 4) : '-';
  const formattedPurchaseDate = purchaseDate ? formatDateID(purchaseDate) : '-';
  const purchaseSource = (params.get('src') || '-').trim() || '-';
  const warrantyPeriod = (params.get('war') || '-').trim() || '-';
  const rawPrice = params.get('prc');
  const parsedPrice = rawPrice !== null && rawPrice !== '' ? Number(rawPrice) : NaN;
  const purchasePrice = Number.isFinite(parsedPrice) && parsedPrice >= 0 ? parsedPrice : null;
  const specification = (params.get('sp') || '-').trim() || '-';

  const headlineSummary = `${name} — Lokasi di ${location}, Pembelian Tahun ${purchaseYear} (${formattedPurchaseDate})`;

  return {
    id,
    code,
    name,
    categoryName,
    location,
    purchaseDate,
    purchaseYear,
    formattedPurchaseDate,
    purchaseSource,
    warrantyPeriod,
    purchasePrice,
    specification,
    headlineSummary,
  };
}

export function formatAssetQrPayload(
  asset: {
    id?: number;
    code: string;
    name: string;
    categoryName?: string;
    location: string;
    purchaseDate: string;
    purchaseSource?: string;
    purchasePrice?: number;
    warrantyPeriod?: string;
    specification?: string;
  },
  baseOrigin?: string
): string {
  return buildAssetQrScanUrl(asset, baseOrigin);
}

export function inferLocationIconKey(nameOrPath: string): LocationIconKey {
  const lower = (nameOrPath || '').trim().toLowerCase();
  if (
    lower.includes('parkir') ||
    lower.includes('motor') ||
    lower.includes('mobil') ||
    lower.includes('garasi') ||
    lower.includes('kendaraan')
  ) {
    return 'parking';
  }
  if (
    lower.includes('taman') ||
    lower.includes('kebun') ||
    lower.includes('lapangan') ||
    lower.includes('halaman')
  ) {
    return 'park';
  }
  if (
    lower.includes('meeting') ||
    lower.includes('rapat') ||
    lower.includes('aula') ||
    lower.includes('diskusi')
  ) {
    return 'meeting';
  }
  if (
    lower.includes('server') ||
    lower.includes('lab') ||
    lower.includes('jaringan') ||
    lower.includes('data center')
  ) {
    return 'server';
  }
  if (
    lower.includes('gudang') ||
    lower.includes('storage') ||
    lower.includes('logistik') ||
    lower.includes('penyimpanan')
  ) {
    return 'warehouse';
  }
  if (
    lower.includes('kantor') ||
    lower.includes('admin') ||
    lower.includes('staff') ||
    lower.includes('resepsionis')
  ) {
    return 'office';
  }
  if (
    lower.includes('ruang') ||
    lower.includes('kamar') ||
    lower.includes('pos') ||
    lower.includes('kelas')
  ) {
    return 'room';
  }
  return 'building';
}

export function buildHierarchicalLocationPath(
  name: string,
  parentId: number,
  allLocations: Array<{ id: number; name: string; parentId: number }>,
  currentId?: number
): string {
  const cleanName = (name || '').trim();
  if (!parentId || parentId <= 0) {
    return cleanName.slice(0, 200);
  }
  const byId = new Map<number, { id: number; name: string; parentId: number }>();
  for (const loc of allLocations) {
    byId.set(loc.id, loc);
  }

  const parts: string[] = [cleanName];
  const visited = new Set<number>();
  if (currentId) visited.add(currentId);

  let cursorId = parentId;
  while (cursorId > 0 && !visited.has(cursorId)) {
    visited.add(cursorId);
    const parent = byId.get(cursorId);
    if (!parent) break;
    parts.unshift(parent.name.trim());
    cursorId = parent.parentId;
  }

  return parts.join(' - ').slice(0, 200);
}

export interface ScannedLocationQrAssetItem {
  code: string;
  name: string;
  categoryName: string;
  purchaseDate: string;
}

export interface ScannedLocationQrData {
  id: number | null;
  name: string;
  fullPath: string;
  parentPath: string;
  description: string;
  iconKey: LocationIconKey;
  assets: ScannedLocationQrAssetItem[];
}

export function buildLocationQrScanUrl(
  location: {
    id?: number;
    name: string;
    fullPath: string;
    description?: string;
    iconKey?: LocationIconKey;
  },
  assetsInLocation: Array<{
    code: string;
    name: string;
    categoryName?: string;
    purchaseDate?: string;
  }> = [],
  baseOrigin?: string
): string {
  const rawOrigin =
    baseOrigin ||
    (typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'https://ais-pre-bsmips3626kh6elvbnggoy-1010505897105.asia-southeast1.run.app');

  const publicOrigin = rawOrigin
    .replace(/^https:\/\/ais-dev-/, 'https://ais-pre-')
    .replace(/\/+$/, '');

  const params = new URLSearchParams();
  params.set('qrloc', '1');
  if (location.id && Number.isFinite(location.id)) {
    params.set('id', String(location.id));
  }
  const cleanName = (location.name || location.fullPath || 'Lokasi').trim();
  const cleanPath = (location.fullPath || cleanName).trim();
  params.set('n', cleanName.slice(0, 80));
  params.set('path', cleanPath.slice(0, 160));
  params.set('ic', location.iconKey || inferLocationIconKey(cleanPath));
  if (location.description && location.description.trim()) {
    params.set('desc', location.description.trim().slice(0, 120));
  }

  if (assetsInLocation.length > 0) {
    const compactItems = assetsInLocation
      .slice(0, 12)
      .map((a) => {
        const c = (a.code || '-').replace(/[|~]/g, '').trim().slice(0, 20);
        const nm = (a.name || 'Asset').replace(/[|~]/g, '').trim().slice(0, 45);
        const cat = (a.categoryName || '-').replace(/[|~]/g, '').trim().slice(0, 30);
        const dt = (a.purchaseDate || '').replace(/[|~]/g, '').trim().slice(0, 10);
        return `${c}~${nm}~${cat}~${dt}`;
      })
      .join('|');
    params.set('items', compactItems);
  }

  return `${publicOrigin}/?${params.toString()}`;
}

export function parseLocationQrScanParams(searchString: string): ScannedLocationQrData | null {
  if (!searchString) return null;
  const normalized = searchString.startsWith('?') ? searchString.slice(1) : searchString;
  const params = new URLSearchParams(normalized);
  if (params.get('qrloc') !== '1') return null;

  const rawId = Number(params.get('id'));
  const id = Number.isFinite(rawId) && rawId > 0 ? rawId : null;
  const name = (params.get('n') || 'Lokasi Asset').trim();
  const fullPath = (params.get('path') || name).trim();
  const pathSegments = fullPath.split(' - ').map((s) => s.trim()).filter(Boolean);
  const parentPath =
    pathSegments.length > 1 ? pathSegments.slice(0, -1).join(' - ') : '';
  const description = (params.get('desc') || '').trim();
  const rawIcon = (params.get('ic') || '') as LocationIconKey;
  const validIcons: LocationIconKey[] = [
    'building',
    'office',
    'meeting',
    'parking',
    'park',
    'warehouse',
    'server',
    'room',
  ];
  const iconKey: LocationIconKey = validIcons.includes(rawIcon)
    ? rawIcon
    : inferLocationIconKey(fullPath);

  const rawItems = params.get('items') || '';
  const assets: ScannedLocationQrAssetItem[] = rawItems
    ? rawItems
        .split('|')
        .filter(Boolean)
        .map((chunk) => {
          const [code = '-', itemName = 'Asset', categoryName = '-', purchaseDate = ''] =
            chunk.split('~');
          return {
            code: code.trim() || '-',
            name: itemName.trim() || 'Asset',
            categoryName: categoryName.trim() || '-',
            purchaseDate: purchaseDate.trim(),
          };
        })
    : [];

  return {
    id,
    name,
    fullPath,
    parentPath,
    description,
    iconKey,
    assets,
  };
}



