import type Database from 'better-sqlite3';
import {
  calculateAssetDepreciation,
  isLandCategoryName,
} from '../shared/inventoryRules.ts';
import type {
  AssetCategory,
  AssetDepreciationSettings,
  AssetHistoryRecord,
  AssetReportBundle,
  AssetStatus,
  AssetSummaryCards,
  DepreciationMethod,
  DepreciationTimeBasis,
  FixedAsset,
  PaginationMeta,
} from '../shared/types.ts';
import { recordActivity, ServiceError } from './services.ts';

export function getAssetDepreciationSettings(db: Database.Database): AssetDepreciationSettings {
  const rows = db
    .prepare(
      `SELECT key, value FROM app_settings WHERE key IN (
        'asset_default_depreciation_method',
        'asset_depreciation_time_basis',
        'asset_land_non_depreciable_default',
        'asset_default_residual_percentage'
      )`
    )
    .all() as Array<{ key: string; value: string }>;

  const map = new Map(rows.map((r) => [r.key, r.value]));
  const rawMethod = map.get('asset_default_depreciation_method');
  const rawBasis = map.get('asset_depreciation_time_basis');
  const rawLand = map.get('asset_land_non_depreciable_default');
  const rawResidual = Number(map.get('asset_default_residual_percentage') ?? '10');

  return {
    defaultMethod: rawMethod === 'DECLINING_BALANCE' ? 'DECLINING_BALANCE' : 'STRAIGHT_LINE',
    timeBasis: rawBasis === 'DAILY' ? 'DAILY' : 'MONTHLY',
    landNonDepreciableDefault: rawLand !== 'false',
    defaultResidualPercentage:
      Number.isFinite(rawResidual) && rawResidual >= 0 && rawResidual <= 90 ? rawResidual : 10,
  };
}

export function updateAssetDepreciationSettings(
  db: Database.Database,
  actor: { id: number; fullName: string },
  input: Partial<AssetDepreciationSettings>
): AssetDepreciationSettings {
  const previous = getAssetDepreciationSettings(db);

  const defaultMethod: DepreciationMethod =
    input.defaultMethod === 'DECLINING_BALANCE'
      ? 'DECLINING_BALANCE'
      : input.defaultMethod === 'STRAIGHT_LINE'
      ? 'STRAIGHT_LINE'
      : previous.defaultMethod;

  const timeBasis: DepreciationTimeBasis =
    input.timeBasis === 'DAILY'
      ? 'DAILY'
      : input.timeBasis === 'MONTHLY'
      ? 'MONTHLY'
      : previous.timeBasis;

  const landNonDepreciableDefault =
    typeof input.landNonDepreciableDefault === 'boolean'
      ? input.landNonDepreciableDefault
      : previous.landNonDepreciableDefault;

  const defaultResidualPercentage =
    input.defaultResidualPercentage !== undefined
      ? Math.min(90, Math.max(0, Number(input.defaultResidualPercentage)))
      : previous.defaultResidualPercentage;

  if (!Number.isFinite(defaultResidualPercentage)) {
    throw new ServiceError('Persentase nilai residu default tidak valid.');
  }

  const upsert = db.prepare(`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET
      value = excluded.value,
      updated_at = datetime('now')
  `);

  const tx = db.transaction(() => {
    upsert.run('asset_default_depreciation_method', defaultMethod);
    upsert.run('asset_depreciation_time_basis', timeBasis);
    upsert.run('asset_land_non_depreciable_default', landNonDepreciableDefault ? 'true' : 'false');
    upsert.run('asset_default_residual_percentage', String(defaultResidualPercentage));

    const updated: AssetDepreciationSettings = {
      defaultMethod,
      timeBasis,
      landNonDepreciableDefault,
      defaultResidualPercentage,
    };

    recordActivity(db, {
      user: actor,
      actionType: 'UPDATE_DEPRECIATION_SETTINGS',
      module: 'Inventori Aset',
      objectName: 'Konfigurasi Penyusutan Aset',
      objectId: 'asset_settings',
      description: `Memperbarui konfigurasi penyusutan aset (Metode: ${
        defaultMethod === 'STRAIGHT_LINE' ? 'Garis Lurus' : 'Saldo Menurun'
      }, Basis Waktu: ${timeBasis === 'MONTHLY' ? 'Bulanan' : 'Harian'}).`,
      previousData: previous as unknown as Record<string, unknown>,
      newData: updated as unknown as Record<string, unknown>,
    });
  });

  tx();
  return getAssetDepreciationSettings(db);
}

export function listAssetCategories(db: Database.Database): AssetCategory[] {
  const rows = db
    .prepare(
      `
      SELECT
        ac.id,
        ac.name,
        ac.default_depreciable,
        ac.default_useful_life_years,
        ac.description,
        ac.created_at,
        (SELECT COUNT(*) FROM assets a WHERE a.category_id = ac.id AND a.is_archived = 0) AS asset_count
      FROM asset_categories ac
      ORDER BY ac.name ASC
      `
    )
    .all() as Array<Record<string, unknown>>;

  return rows.map((row) => ({
    id: Number(row.id),
    name: String(row.name),
    defaultDepreciable: Boolean(row.default_depreciable),
    defaultUsefulLifeYears: Number(row.default_useful_life_years),
    description: row.description ? String(row.description) : null,
    assetCount: Number(row.asset_count ?? 0),
    createdAt: String(row.created_at),
  }));
}

export function createAssetCategory(
  db: Database.Database,
  actor: { id: number; fullName: string },
  input: {
    name: string;
    defaultDepreciable?: boolean;
    defaultUsefulLifeYears?: number;
    description?: string | null;
  }
): AssetCategory {
  const name = (input.name ?? '').trim();
  if (!name) {
    throw new ServiceError('Nama kategori aset wajib diisi.');
  }

  const existing = db
    .prepare('SELECT id FROM asset_categories WHERE LOWER(name) = LOWER(?)')
    .get(name);
  if (existing) {
    throw new ServiceError(`Kategori aset "${name}" sudah terdaftar.`, 409, 'DUPLICATE_CATEGORY');
  }

  const isLand = isLandCategoryName(name);
  const defaultDepreciable =
    typeof input.defaultDepreciable === 'boolean' ? input.defaultDepreciable : !isLand;
  const defaultUsefulLifeYears = defaultDepreciable
    ? Math.max(1, Math.floor(Number(input.defaultUsefulLifeYears ?? 5)))
    : 0;
  const description = input.description?.trim() || null;

  const info = db
    .prepare(
      `
      INSERT INTO asset_categories (name, default_depreciable, default_useful_life_years, description)
      VALUES (?, ?, ?, ?)
      `
    )
    .run(name, defaultDepreciable ? 1 : 0, defaultUsefulLifeYears, description);

  const createdId = Number(info.lastInsertRowid);

  recordActivity(db, {
    user: actor,
    actionType: 'CREATE_ASSET_CATEGORY',
    module: 'Inventori Aset',
    objectName: name,
    objectId: createdId,
    description: `Menambahkan kategori aset tetap "${name}".`,
    newData: { id: createdId, name, defaultDepreciable, defaultUsefulLifeYears, description },
  });

  const categories = listAssetCategories(db);
  return categories.find((c) => c.id === createdId)!;
}

function mapAssetRow(
  row: Record<string, unknown>,
  settings: AssetDepreciationSettings
): FixedAsset {
  const purchaseDate = String(row.purchase_date);
  const purchasePrice = Number(row.purchase_price);
  const usefulLifeYears = Number(row.useful_life_years);
  const residualValue = Number(row.residual_value);
  const isDepreciable = Boolean(row.is_depreciable);
  const depreciationMethod: DepreciationMethod =
    row.depreciation_method === 'DECLINING_BALANCE' ? 'DECLINING_BALANCE' : 'STRAIGHT_LINE';

  const dep = calculateAssetDepreciation({
    purchasePrice,
    residualValue,
    usefulLifeYears,
    purchaseDate,
    isDepreciable,
    depreciationMethod,
    timeBasis: settings.timeBasis,
  });

  return {
    id: Number(row.id),
    code: String(row.code),
    name: String(row.name),
    categoryId: Number(row.category_id),
    categoryName: String(row.category_name),
    specification: String(row.specification),
    location: String(row.location),
    purchaseDate,
    purchasePrice,
    usefulLifeYears,
    residualValue,
    depreciationMethod,
    isDepreciable,
    isArchived: Boolean(row.is_archived),
    depreciationEndDate: dep.depreciationEndDate,
    annualDepreciation: dep.annualDepreciation,
    monthlyDepreciation: dep.monthlyDepreciation,
    accumulatedDepreciation: dep.accumulatedDepreciation,
    depreciationPercentage: dep.depreciationPercentage,
    assetStatus: dep.assetStatus,
    currentBookValue: dep.currentBookValue,
    elapsedMonths: dep.elapsedMonths,
    totalMonths: dep.totalMonths,
    historyCount: row.history_count !== undefined ? Number(row.history_count) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function computeAssetSummaryCards(assets: FixedAsset[]): AssetSummaryCards {
  let totalPurchaseValue = 0;
  let totalCurrentBookValue = 0;
  let totalAccumulatedDepreciation = 0;
  let underDepreciationCount = 0;
  let fullyDepreciatedCount = 0;
  let nonDepreciableCount = 0;

  for (const asset of assets) {
    totalPurchaseValue += asset.purchasePrice;
    totalCurrentBookValue += asset.currentBookValue;
    totalAccumulatedDepreciation += asset.accumulatedDepreciation;
    if (asset.assetStatus === 'Dalam Penyusutan') {
      underDepreciationCount += 1;
    } else if (asset.assetStatus === 'Selesai') {
      fullyDepreciatedCount += 1;
    } else {
      nonDepreciableCount += 1;
    }
  }

  return {
    totalAssets: assets.length,
    totalPurchaseValue: Math.round(totalPurchaseValue * 100) / 100,
    totalCurrentBookValue: Math.round(totalCurrentBookValue * 100) / 100,
    totalAccumulatedDepreciation: Math.round(totalAccumulatedDepreciation * 100) / 100,
    underDepreciationCount,
    fullyDepreciatedCount,
    nonDepreciableCount,
  };
}

function fetchAllMappedAssets(
  db: Database.Database,
  includeArchived = false
): { assets: FixedAsset[]; settings: AssetDepreciationSettings } {
  const settings = getAssetDepreciationSettings(db);
  const whereClause = includeArchived ? '' : 'WHERE a.is_archived = 0';
  const rows = db
    .prepare(
      `
      SELECT
        a.*,
        ac.name AS category_name,
        (SELECT COUNT(*) FROM asset_histories ah WHERE ah.asset_id = a.id) AS history_count
      FROM assets a
      JOIN asset_categories ac ON ac.id = a.category_id
      ${whereClause}
      ORDER BY a.code ASC
      `
    )
    .all() as Array<Record<string, unknown>>;

  return {
    settings,
    assets: rows.map((row) => mapAssetRow(row, settings)),
  };
}

export function generateNextAssetCode(db: Database.Database): string {
  const rows = db.prepare('SELECT code FROM assets').all() as Array<{ code: string }>;
  let maxNum = 0;
  for (const r of rows) {
    const match = String(r.code).match(/(\d+)$/);
    if (match) {
      const n = Number(match[1]);
      if (Number.isFinite(n) && n > maxNum) {
        maxNum = n;
      }
    }
  }
  let candidateNum = maxNum + 1;
  while (true) {
    const candidate = `AST-${String(candidateNum).padStart(4, '0')}`;
    const exists = db.prepare('SELECT id FROM assets WHERE LOWER(code) = LOWER(?)').get(candidate);
    if (!exists) return candidate;
    candidateNum += 1;
  }
}

export function listFixedAssets(
  db: Database.Database,
  params: {
    search?: string;
    categoryId?: number;
    assetStatus?: string;
    location?: string;
    includeArchived?: boolean;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    page?: number;
    pageSize?: number;
  } = {}
): {
  items: FixedAsset[];
  pagination: PaginationMeta;
  summary: AssetSummaryCards;
  locations: string[];
  settings: AssetDepreciationSettings;
  nextCode: string;
} {
  const { assets: allAssets, settings } = fetchAllMappedAssets(db, true);
  const activeAssets = allAssets.filter((a) => !a.isArchived);

  // Dashboard summary cards always reflect all active fixed assets in the database
  const summary = computeAssetSummaryCards(activeAssets);

  const locationSet = new Set<string>();
  for (const a of allAssets) {
    if (a.location) locationSet.add(a.location);
  }
  const locations = Array.from(locationSet).sort((a, b) => a.localeCompare(b, 'id'));

  let filtered = params.includeArchived ? allAssets : activeAssets;

  if (params.search && params.search.trim()) {
    const q = params.search.trim().toLowerCase();
    filtered = filtered.filter(
      (a) =>
        a.code.toLowerCase().includes(q) ||
        a.name.toLowerCase().includes(q) ||
        a.specification.toLowerCase().includes(q) ||
        a.location.toLowerCase().includes(q) ||
        a.categoryName.toLowerCase().includes(q)
    );
  }

  if (params.categoryId && Number.isFinite(params.categoryId)) {
    filtered = filtered.filter((a) => a.categoryId === Number(params.categoryId));
  }

  if (params.assetStatus && params.assetStatus !== 'ALL') {
    filtered = filtered.filter((a) => a.assetStatus === params.assetStatus);
  }

  if (params.location && params.location.trim() && params.location !== 'ALL') {
    const loc = params.location.trim().toLowerCase();
    filtered = filtered.filter((a) => a.location.toLowerCase() === loc);
  }

  const sortOrder = params.sortOrder === 'desc' ? -1 : 1;
  const sortBy = params.sortBy || 'code';

  filtered = [...filtered].sort((a, b) => {
    switch (sortBy) {
      case 'name':
        return a.name.localeCompare(b.name, 'id') * sortOrder;
      case 'location':
        return a.location.localeCompare(b.location, 'id') * sortOrder;
      case 'purchaseDate':
        return a.purchaseDate.localeCompare(b.purchaseDate) * sortOrder;
      case 'purchasePrice':
        return (a.purchasePrice - b.purchasePrice) * sortOrder;
      case 'usefulLifeYears':
        return (a.usefulLifeYears - b.usefulLifeYears) * sortOrder;
      case 'depreciationPercentage':
        return (a.depreciationPercentage - b.depreciationPercentage) * sortOrder;
      case 'currentBookValue':
        return (a.currentBookValue - b.currentBookValue) * sortOrder;
      case 'assetStatus':
        return a.assetStatus.localeCompare(b.assetStatus, 'id') * sortOrder;
      case 'code':
      default:
        return a.code.localeCompare(b.code, 'id') * sortOrder;
    }
  });

  const page = Math.max(1, Number(params.page) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(params.pageSize) || 10));
  const total = filtered.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(page, totalPages);
  const start = (safePage - 1) * pageSize;
  const items = filtered.slice(start, start + pageSize);

  return {
    items,
    pagination: {
      page: safePage,
      pageSize,
      total,
      totalPages,
    },
    summary,
    locations,
    settings,
    nextCode: generateNextAssetCode(db),
  };
}

export function getFixedAssetDetail(
  db: Database.Database,
  assetId: number
): { asset: FixedAsset; histories: AssetHistoryRecord[] } {
  const settings = getAssetDepreciationSettings(db);
  const row = db
    .prepare(
      `
      SELECT
        a.*,
        ac.name AS category_name,
        (SELECT COUNT(*) FROM asset_histories ah WHERE ah.asset_id = a.id) AS history_count
      FROM assets a
      JOIN asset_categories ac ON ac.id = a.category_id
      WHERE a.id = ?
      `
    )
    .get(assetId) as Record<string, unknown> | undefined;

  if (!row) {
    throw new ServiceError('Data aset tidak ditemukan.', 404, 'ASSET_NOT_FOUND');
  }

  const historyRows = db
    .prepare(
      `
      SELECT ah.id, ah.asset_id, ah.action_type, ah.summary, u.full_name AS changed_by_name, ah.created_at
      FROM asset_histories ah
      JOIN users u ON u.id = ah.changed_by
      WHERE ah.asset_id = ?
      ORDER BY ah.id DESC
      `
    )
    .all(assetId) as Array<Record<string, unknown>>;

  const histories: AssetHistoryRecord[] = historyRows.map((h) => ({
    id: Number(h.id),
    assetId: Number(h.asset_id),
    actionType: String(h.action_type),
    summary: String(h.summary),
    changedByName: String(h.changed_by_name),
    createdAt: String(h.created_at),
  }));

  return {
    asset: mapAssetRow(row, settings),
    histories,
  };
}

export interface UpsertFixedAssetInput {
  code?: string;
  name: string;
  categoryId: number;
  specification: string;
  location: string;
  purchaseDate: string;
  purchasePrice: number;
  usefulLifeYears?: number;
  residualValue?: number;
  depreciationMethod?: DepreciationMethod;
  isDepreciable?: boolean;
}

function validateAndNormalizeAssetInput(
  db: Database.Database,
  input: UpsertFixedAssetInput,
  existingAssetId?: number
) {
  const rawCode = (input.code ?? '').trim().toUpperCase();
  const code = rawCode || (!existingAssetId ? generateNextAssetCode(db) : '');
  const name = (input.name ?? '').trim();
  const categoryId = Number(input.categoryId);
  const specification = (input.specification ?? '').trim();
  const location = (input.location ?? '').trim();
  const purchaseDate = (input.purchaseDate ?? '').trim();
  const purchasePrice = Number(input.purchasePrice);

  if (!code) {
    throw new ServiceError('Kode Aset wajib diisi.');
  }
  if (!name) {
    throw new ServiceError('Nama Aset wajib diisi.');
  }
  if (!Number.isInteger(categoryId) || categoryId <= 0) {
    throw new ServiceError('Kategori Aset wajib dipilih.');
  }
  if (!specification) {
    throw new ServiceError('Spesifikasi Aset wajib diisi.');
  }
  if (!location) {
    throw new ServiceError('Lokasi Aset wajib diisi.');
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(purchaseDate)) {
    throw new ServiceError('Tanggal Pembelian harus menggunakan format YYYY-MM-DD.');
  }
  if (!Number.isFinite(purchasePrice) || purchasePrice < 0) {
    throw new ServiceError('Harga Pembelian harus berupa angka minimal 0.');
  }

  const category = db
    .prepare(
      'SELECT id, name, default_depreciable, default_useful_life_years FROM asset_categories WHERE id = ?'
    )
    .get(categoryId) as
    | {
        id: number;
        name: string;
        default_depreciable: number;
        default_useful_life_years: number;
      }
    | undefined;

  if (!category) {
    throw new ServiceError('Kategori aset yang dipilih tidak ditemukan.', 404);
  }

  const duplicate = existingAssetId
    ? db
        .prepare('SELECT id FROM assets WHERE LOWER(code) = LOWER(?) AND id != ?')
        .get(code, existingAssetId)
    : db.prepare('SELECT id FROM assets WHERE LOWER(code) = LOWER(?)').get(code);

  if (duplicate) {
    throw new ServiceError(
      `Kode Aset "${code}" sudah digunakan oleh aset lain. Gunakan kode unik.`,
      409,
      'DUPLICATE_ASSET_CODE'
    );
  }

  const settings = getAssetDepreciationSettings(db);
  const isLand = isLandCategoryName(category.name);

  let isDepreciable: boolean;
  if (typeof input.isDepreciable === 'boolean') {
    isDepreciable = input.isDepreciable;
  } else if (isLand && settings.landNonDepreciableDefault) {
    isDepreciable = false;
  } else {
    isDepreciable = Boolean(category.default_depreciable);
  }

  const rawUsefulLife =
    input.usefulLifeYears !== undefined
      ? Number(input.usefulLifeYears)
      : Number(category.default_useful_life_years || 5);

  const usefulLifeYears = isDepreciable ? Math.floor(rawUsefulLife) : 0;
  if (isDepreciable && (!Number.isFinite(usefulLifeYears) || usefulLifeYears <= 0)) {
    throw new ServiceError('Masa Pakai aset yang disusutkan harus minimal 1 tahun.');
  }

  const rawResidual =
    input.residualValue !== undefined
      ? Number(input.residualValue)
      : isDepreciable
      ? Math.round(purchasePrice * (settings.defaultResidualPercentage / 100))
      : purchasePrice;

  const residualValue = isDepreciable ? rawResidual : purchasePrice;
  if (!Number.isFinite(residualValue) || residualValue < 0) {
    throw new ServiceError('Nilai Residu tidak boleh bernilai negatif.');
  }
  if (isDepreciable && residualValue > purchasePrice) {
    throw new ServiceError('Nilai Residu tidak boleh melebihi Harga Pembelian aset.');
  }

  const depreciationMethod: DepreciationMethod =
    input.depreciationMethod === 'DECLINING_BALANCE'
      ? 'DECLINING_BALANCE'
      : input.depreciationMethod === 'STRAIGHT_LINE'
      ? 'STRAIGHT_LINE'
      : settings.defaultMethod;

  return {
    code,
    name,
    categoryId,
    categoryName: category.name,
    specification,
    location,
    purchaseDate,
    purchasePrice: Math.round(purchasePrice * 100) / 100,
    usefulLifeYears,
    residualValue: Math.round(residualValue * 100) / 100,
    depreciationMethod,
    isDepreciable,
  };
}

export function createFixedAsset(
  db: Database.Database,
  actor: { id: number; fullName: string },
  input: UpsertFixedAssetInput
): FixedAsset {
  const normalized = validateAndNormalizeAssetInput(db, input);

  let createdId = 0;
  const tx = db.transaction(() => {
    const info = db
      .prepare(
        `
        INSERT INTO assets (
          code, name, category_id, specification, location,
          purchase_date, purchase_price, useful_life_years, residual_value,
          depreciation_method, is_depreciable, is_archived,
          created_by, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, datetime('now'), datetime('now'))
        `
      )
      .run(
        normalized.code,
        normalized.name,
        normalized.categoryId,
        normalized.specification,
        normalized.location,
        normalized.purchaseDate,
        normalized.purchasePrice,
        normalized.usefulLifeYears,
        normalized.residualValue,
        normalized.depreciationMethod,
        normalized.isDepreciable ? 1 : 0,
        actor.id
      );

    createdId = Number(info.lastInsertRowid);

    recordActivity(db, {
      user: actor,
      actionType: 'CREATE_ASSET',
      module: 'Inventori Aset',
      objectName: `${normalized.code} - ${normalized.name}`,
      objectId: createdId,
      description: `Menambahkan aset tetap baru "${normalized.name}" (${normalized.code}) di lokasi ${normalized.location}.`,
      newData: normalized as unknown as Record<string, unknown>,
    });
  });

  tx();
  return getFixedAssetDetail(db, createdId).asset;
}

export function updateFixedAsset(
  db: Database.Database,
  actor: { id: number; fullName: string },
  assetId: number,
  input: UpsertFixedAssetInput
): FixedAsset {
  const existing = getFixedAssetDetail(db, assetId).asset;
  const normalized = validateAndNormalizeAssetInput(db, input, assetId);

  const tx = db.transaction(() => {
    db.prepare(
      `
      UPDATE assets
      SET
        code = ?,
        name = ?,
        category_id = ?,
        specification = ?,
        location = ?,
        purchase_date = ?,
        purchase_price = ?,
        useful_life_years = ?,
        residual_value = ?,
        depreciation_method = ?,
        is_depreciable = ?,
        updated_at = datetime('now')
      WHERE id = ?
      `
    ).run(
      normalized.code,
      normalized.name,
      normalized.categoryId,
      normalized.specification,
      normalized.location,
      normalized.purchaseDate,
      normalized.purchasePrice,
      normalized.usefulLifeYears,
      normalized.residualValue,
      normalized.depreciationMethod,
      normalized.isDepreciable ? 1 : 0,
      assetId
    );

    const changes: string[] = [];
    if (existing.location !== normalized.location) {
      changes.push(`Lokasi: ${existing.location} -> ${normalized.location}`);
    }
    if (existing.purchasePrice !== normalized.purchasePrice) {
      changes.push(`Harga Beli diperbarui`);
    }
    if (existing.usefulLifeYears !== normalized.usefulLifeYears) {
      changes.push(`Masa Pakai: ${existing.usefulLifeYears} thn -> ${normalized.usefulLifeYears} thn`);
    }
    if (existing.isDepreciable !== normalized.isDepreciable) {
      changes.push(
        `Status Penyusutan: ${normalized.isDepreciable ? 'Disusutkan' : 'Tidak Disusutkan'}`
      );
    }

    const summary =
      changes.length > 0
        ? `Memperbarui informasi aset (${changes.join(', ')}).`
        : `Memperbarui detail spesifikasi/data aset ${normalized.code}.`;

    db.prepare(
      `
      INSERT INTO asset_histories (asset_id, action_type, summary, changed_by)
      VALUES (?, 'UPDATE', ?, ?)
      `
    ).run(assetId, summary, actor.id);

    recordActivity(db, {
      user: actor,
      actionType: 'UPDATE_ASSET',
      module: 'Inventori Aset',
      objectName: `${normalized.code} - ${normalized.name}`,
      objectId: assetId,
      description: `Memperbarui data aset tetap "${normalized.name}" (${normalized.code}).`,
      previousData: {
        code: existing.code,
        name: existing.name,
        categoryId: existing.categoryId,
        specification: existing.specification,
        location: existing.location,
        purchaseDate: existing.purchaseDate,
        purchasePrice: existing.purchasePrice,
        usefulLifeYears: existing.usefulLifeYears,
        residualValue: existing.residualValue,
        depreciationMethod: existing.depreciationMethod,
        isDepreciable: existing.isDepreciable,
      },
      newData: normalized as unknown as Record<string, unknown>,
    });
  });

  tx();
  return getFixedAssetDetail(db, assetId).asset;
}

export function deleteFixedAsset(
  db: Database.Database,
  actor: { id: number; fullName: string },
  assetId: number
): void {
  const { asset } = getFixedAssetDetail(db, assetId);

  const historyCountRow = db
    .prepare('SELECT COUNT(*) AS count FROM asset_histories WHERE asset_id = ?')
    .get(assetId) as { count: number };

  if (historyCountRow.count > 0) {
    throw new ServiceError(
      `Aset "${asset.name}" (${asset.code}) memiliki ${historyCountRow.count} catatan riwayat historis sehingga tidak dapat dihapus permanen. Gunakan fitur Arsipkan Aset agar histori tetap terjaga.`,
      409,
      'HAS_ASSET_HISTORY'
    );
  }

  const tx = db.transaction(() => {
    db.prepare('DELETE FROM assets WHERE id = ?').run(assetId);

    recordActivity(db, {
      user: actor,
      actionType: 'DELETE_ASSET',
      module: 'Inventori Aset',
      objectName: `${asset.code} - ${asset.name}`,
      objectId: assetId,
      description: `Menghapus data aset tetap "${asset.name}" (${asset.code}) yang belum memiliki riwayat perubahan.`,
      previousData: asset as unknown as Record<string, unknown>,
    });
  });

  tx();
}

export function setFixedAssetArchiveState(
  db: Database.Database,
  actor: { id: number; fullName: string },
  assetId: number,
  archive: boolean
): FixedAsset {
  const { asset } = getFixedAssetDetail(db, assetId);

  const tx = db.transaction(() => {
    db.prepare(
      `UPDATE assets SET is_archived = ?, updated_at = datetime('now') WHERE id = ?`
    ).run(archive ? 1 : 0, assetId);

    db.prepare(
      `
      INSERT INTO asset_histories (asset_id, action_type, summary, changed_by)
      VALUES (?, ?, ?, ?)
      `
    ).run(
      assetId,
      archive ? 'ARCHIVE' : 'RESTORE',
      archive
        ? `Aset diarsipkan (dinonaktifkan dari daftar aktif).`
        : `Aset dipulihkan kembali ke daftar aset aktif.`,
      actor.id
    );

    recordActivity(db, {
      user: actor,
      actionType: archive ? 'ARCHIVE_ASSET' : 'RESTORE_ASSET',
      module: 'Inventori Aset',
      objectName: `${asset.code} - ${asset.name}`,
      objectId: assetId,
      description: archive
        ? `Mengarsipkan aset tetap "${asset.name}" (${asset.code}).`
        : `Memulihkan aset tetap "${asset.name}" (${asset.code}) dari arsip.`,
      previousData: { isArchived: asset.isArchived },
      newData: { isArchived: archive },
    });
  });

  tx();
  return getFixedAssetDetail(db, assetId).asset;
}

export function getFixedAssetReports(
  db: Database.Database,
  filters: {
    categoryId?: number;
    location?: string;
    assetStatus?: string;
    startDate?: string;
    endDate?: string;
    includeArchived?: boolean;
  } = {}
): AssetReportBundle {
  const { assets: rawAssets } = fetchAllMappedAssets(db, Boolean(filters.includeArchived));

  let assets = rawAssets;

  if (filters.categoryId && Number.isFinite(filters.categoryId)) {
    assets = assets.filter((a) => a.categoryId === Number(filters.categoryId));
  }

  if (filters.location && filters.location.trim() && filters.location !== 'ALL') {
    const loc = filters.location.trim().toLowerCase();
    assets = assets.filter((a) => a.location.toLowerCase() === loc);
  }

  if (filters.assetStatus && filters.assetStatus !== 'ALL') {
    assets = assets.filter((a) => a.assetStatus === filters.assetStatus);
  }

  if (filters.startDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.startDate)) {
    assets = assets.filter((a) => a.purchaseDate >= filters.startDate!);
  }

  if (filters.endDate && /^\d{4}-\d{2}-\d{2}$/.test(filters.endDate)) {
    assets = assets.filter((a) => a.purchaseDate <= filters.endDate!);
  }

  const summary = computeAssetSummaryCards(assets);

  const categoryMap = new Map<
    string,
    {
      categoryName: string;
      assetCount: number;
      totalPurchasePrice: number;
      totalAccumulatedDepreciation: number;
      totalBookValue: number;
    }
  >();

  const locationMap = new Map<
    string,
    {
      location: string;
      assetCount: number;
      totalPurchasePrice: number;
      totalAccumulatedDepreciation: number;
      totalBookValue: number;
    }
  >();

  const statusOrder: AssetStatus[] = ['Dalam Penyusutan', 'Selesai', 'Tidak Disusutkan'];
  const statusMap = new Map<
    AssetStatus,
    {
      status: AssetStatus;
      assetCount: number;
      totalPurchasePrice: number;
      totalAccumulatedDepreciation: number;
      totalBookValue: number;
    }
  >();
  for (const st of statusOrder) {
    statusMap.set(st, {
      status: st,
      assetCount: 0,
      totalPurchasePrice: 0,
      totalAccumulatedDepreciation: 0,
      totalBookValue: 0,
    });
  }

  for (const a of assets) {
    const cat = categoryMap.get(a.categoryName) ?? {
      categoryName: a.categoryName,
      assetCount: 0,
      totalPurchasePrice: 0,
      totalAccumulatedDepreciation: 0,
      totalBookValue: 0,
    };
    cat.assetCount += 1;
    cat.totalPurchasePrice = Math.round((cat.totalPurchasePrice + a.purchasePrice) * 100) / 100;
    cat.totalAccumulatedDepreciation =
      Math.round((cat.totalAccumulatedDepreciation + a.accumulatedDepreciation) * 100) / 100;
    cat.totalBookValue = Math.round((cat.totalBookValue + a.currentBookValue) * 100) / 100;
    categoryMap.set(a.categoryName, cat);

    const loc = locationMap.get(a.location) ?? {
      location: a.location,
      assetCount: 0,
      totalPurchasePrice: 0,
      totalAccumulatedDepreciation: 0,
      totalBookValue: 0,
    };
    loc.assetCount += 1;
    loc.totalPurchasePrice = Math.round((loc.totalPurchasePrice + a.purchasePrice) * 100) / 100;
    loc.totalAccumulatedDepreciation =
      Math.round((loc.totalAccumulatedDepreciation + a.accumulatedDepreciation) * 100) / 100;
    loc.totalBookValue = Math.round((loc.totalBookValue + a.currentBookValue) * 100) / 100;
    locationMap.set(a.location, loc);

    const st = statusMap.get(a.assetStatus)!;
    st.assetCount += 1;
    st.totalPurchasePrice = Math.round((st.totalPurchasePrice + a.purchasePrice) * 100) / 100;
    st.totalAccumulatedDepreciation =
      Math.round((st.totalAccumulatedDepreciation + a.accumulatedDepreciation) * 100) / 100;
    st.totalBookValue = Math.round((st.totalBookValue + a.currentBookValue) * 100) / 100;
  }

  return {
    summary,
    assets,
    byCategory: Array.from(categoryMap.values()).sort(
      (a, b) => b.totalBookValue - a.totalBookValue
    ),
    byLocation: Array.from(locationMap.values()).sort(
      (a, b) => b.totalBookValue - a.totalBookValue
    ),
    byStatus: Array.from(statusMap.values()),
  };
}
