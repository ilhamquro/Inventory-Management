import type {
  AssetDepreciationResult,
  AssetStatus,
  DepreciationMethod,
  DepreciationTimeBasis,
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
    return 'Habis';
  }
  if (safeStock <= safeMin) {
    return 'Menipis';
  }
  return 'Aman';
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
