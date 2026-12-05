import {
  clearFirestoreError,
  fsCreateDoc,
  fsDeleteDoc,
  fsGetDoc,
  fsListAll,
  fsUpdateDoc,
  testFirestoreConnection,
} from './firebase';
import {
  buildHierarchicalLocationPath,
  calculateAssetDepreciation,
  calculatePurchaseItemSubtotal,
  calculatePurchaseTotal,
  calculateStockIn,
  calculateStockOut,
  formatLocationTransferSummary,
  getStockStatus,
  inferLocationIconKey,
  isLandCategoryName,
  parseLocationTransferSummary,
  validateReceiptFile,
} from '../shared/inventoryRules';
import type {
  AccountStatus,
  ActivityLog,
  AppSettings,
  AssetCategory,
  AssetDepreciationSettings,
  AssetHistoryRecord,
  AssetLocation,
  AssetLocationHistoryRecord,
  AssetReportBundle,
  AssetStatus,
  AssetSummaryCards,
  AuthUser,
  Category,
  DashboardSummary,
  DepreciationMethod,
  DepreciationTimeBasis,
  FixedAsset,
  InventoryItem,
  ItemType,
  LocationIconKey,
  MonthlyRecapEntry,
  PaginationMeta,
  Purchase,
  PurchaseItem,
  PurchaseStatus,
  StockTransaction,
  TransactionSource,
  TransactionType,
  UserRole,
} from '../shared/types';

let inMemoryToken: string | null = null;
let currentAuthUser: AuthUser | null = null;

export function setAuthToken(token: string | null) {
  inMemoryToken = token;
}

export function getAuthToken(): string | null {
  return inMemoryToken;
}

export class ApiError extends Error {
  status: number;
  code?: string;

  constructor(message: string, status = 400, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

interface FirestoreUserDoc {
  id: number;
  fullName: string;
  username: string;
  email: string;
  passwordHash: string;
  role: UserRole;
  status: AccountStatus;
  createdAt: string;
  updatedAt: string;
}

interface FirestoreCategoryDoc {
  id: number;
  name: string;
  description: string;
  createdAt: string;
}

interface FirestoreItemDoc {
  id: number;
  code: string;
  name: string;
  categoryId: number;
  categoryName: string;
  itemType: ItemType;
  unit: string;
  currentStock: number;
  minimumStock: number;
  description: string;
  isArchived: boolean;
  createdAt: string;
  updatedAt: string;
}

interface FirestoreTransactionDoc {
  id: number;
  transactionCode: string;
  itemId: number;
  itemCode: string;
  itemName: string;
  itemUnit: string;
  categoryName: string;
  type: TransactionType;
  quantity: number;
  stockBefore: number;
  stockAfter: number;
  transactionDate: string;
  source: TransactionSource;
  description: string;
  purchaseId: number;
  purchaseNumber: string;
  createdById: number;
  createdByName: string;
  createdAt: string;
}

interface FirestorePurchaseDoc {
  id: number;
  purchaseNumber: string;
  purchaseDate: string;
  supplierName: string;
  description: string;
  totalAmount: number;
  strukUrl?: string;
  receiptUrl: string;
  receiptOriginalName: string;
  receiptMime: string;
  status: PurchaseStatus;
  stockInGenerated: boolean;
  reversedAt: string;
  reversalReason: string;
  createdById: number;
  createdByName: string;
  confirmedById: number;
  confirmedByName: string;
  itemCount: number;
  createdAt: string;
  updatedAt: string;
}

interface FirestorePurchaseItemDoc {
  id: number;
  purchaseId: number;
  itemId: number;
  itemCode: string;
  itemName: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  subtotal: number;
}

interface FirestoreAssetCategoryDoc {
  id: number;
  name: string;
  defaultDepreciable: boolean;
  defaultUsefulLifeYears: number;
  description: string;
  createdAt: string;
}

interface FirestoreAssetLocationDoc {
  id: number;
  name: string;
  parentId: number;
  fullPath: string;
  iconKey: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

interface FirestoreAssetDoc {
  id: number;
  code: string;
  name: string;
  categoryId: number;
  categoryName: string;
  specification: string;
  location: string;
  purchaseDate: string;
  purchasePrice: number;
  purchaseSource?: string;
  warrantyPeriod?: string;
  usefulLifeYears: number;
  residualValue: number;
  depreciationMethod: DepreciationMethod;
  isDepreciable: boolean;
  isArchived: boolean;
  createdById: number;
  createdByName: string;
  createdAt: string;
  updatedAt: string;
}

interface FirestoreAssetHistoryDoc {
  id: number;
  assetId: number;
  actionType: string;
  summary: string;
  changedById: number;
  changedByName: string;
  createdAt: string;
}

interface FirestoreActivityLogDoc {
  id: number;
  userId: number;
  userName: string;
  actionType: string;
  module: string;
  objectName: string;
  objectId: string;
  description: string;
  previousJson: string;
  newJson: string;
  createdAt: string;
}

interface FirestoreSettingDoc {
  id: number;
  key: string;
  value: string;
  updatedAt: string;
}

function nowIso(): string {
  return new Date().toISOString().slice(0, 19).replace('T', ' ');
}

async function sha256Hex(plain: string): Promise<string> {
  const data = new TextEncoder().encode(`inventik_salt_v1::${plain}`);
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function nextId<T extends { id: number }>(rows: T[]): number {
  if (rows.length === 0) return 1;
  return Math.max(...rows.map((r) => r.id)) + 1;
}

function paginate<T>(
  items: T[],
  page = 1,
  pageSize = 10
): { data: T[]; pagination: PaginationMeta; meta: PaginationMeta } {
  const safePageSize = Math.max(1, Math.min(500, Number(pageSize) || 10));
  const total = items.length;
  const totalPages = Math.max(1, Math.ceil(total / safePageSize));
  const safePage = Math.max(1, Math.min(totalPages, Number(page) || 1));
  const offset = (safePage - 1) * safePageSize;
  const pagination = { page: safePage, pageSize: safePageSize, total, totalPages };
  return {
    data: items.slice(offset, offset + safePageSize),
    pagination,
    meta: pagination,
  };
}

let bootstrapPromise: Promise<void> | null = null;

async function ensureFirestoreInitialized(): Promise<void> {
  if (bootstrapPromise) {
    return bootstrapPromise;
  }

  bootstrapPromise = (async () => {
    await testFirestoreConnection();

    // 1. Seed default Admin account (ilhamkuro / bismillah 112233) directly in Cloud Firestore
    const existingUsers = await fsListAll<FirestoreUserDoc>('users');
    const hasIlham = existingUsers.some((u) => u.username.toLowerCase() === 'ilhamkuro');
    if (!hasIlham) {
      const id = nextId(existingUsers);
      const ts = nowIso();
      const passwordHash = await sha256Hex('bismillah 112233');
      await fsCreateDoc('users', `user_${id}`, {
        id,
        fullName: 'Ilham Kuro',
        username: 'ilhamkuro',
        email: 'ilhamkuro@inventaris.id',
        passwordHash,
        role: 'ADMIN',
        status: 'ACTIVE',
        createdAt: ts,
        updatedAt: ts,
      });
    }

    // 2. Seed default App Settings directly in Cloud Firestore
    const existingSettings = await fsListAll<FirestoreSettingDoc>('app_settings');
    const settingMap = new Map(existingSettings.map((s) => [s.key, s]));
    const defaultSettings: Array<[number, string, string]> = [
      [1, 'companyName', 'Web Inventaris PeTIK Depok'],
      [2, 'currency', 'IDR'],
      [3, 'lowStockAlertEnabled', 'true'],
      [4, 'receiptMaxSizeMb', '5'],
      [5, 'asset_default_depreciation_method', 'STRAIGHT_LINE'],
      [6, 'asset_depreciation_time_basis', 'MONTHLY'],
      [7, 'asset_land_non_depreciable_default', 'true'],
      [8, 'asset_default_residual_percentage', '0'],
    ];

    for (const [id, key, value] of defaultSettings) {
      if (!settingMap.has(key)) {
        await fsCreateDoc('app_settings', key, {
          id,
          key,
          value,
          updatedAt: nowIso(),
        });
      }
    }

    // 3. Seed & migrate the 4 requested item categories directly in Cloud Firestore:
    // Alat Tulis Kantor, Kebersihan, Elektronik, Pantry
    const existingCategories = await fsListAll<FirestoreCategoryDoc>('categories');
    const legacyNames = new Set(['Elektronik & IT', 'Kemasan & Logistik', 'Kebersihan & Pantry']);
    const existingItems = await fsListAll<FirestoreItemDoc>('items');

    for (const cat of existingCategories) {
      if (legacyNames.has(cat.name)) {
        const usedByItem = existingItems.some((item) => item.categoryId === cat.id);
        if (!usedByItem) {
          await fsDeleteDoc('categories', `cat_${cat.id}`);
        } else {
          const newName =
            cat.name === 'Elektronik & IT'
              ? 'Elektronik'
              : cat.name === 'Kebersihan & Pantry'
              ? 'Kebersihan'
              : 'Alat Tulis Kantor';
          await fsUpdateDoc('categories', `cat_${cat.id}`, { name: newName });
        }
      }
    }

    const refreshedCategories = await fsListAll<FirestoreCategoryDoc>('categories');
    const catNames = new Set(refreshedCategories.map((c) => c.name.toLowerCase()));
    const targetCategories: Array<[string, string]> = [
      ['Alat Tulis Kantor', 'Kertas, pulpen, map, dan kebutuhan administrasi kantor'],
      ['Kebersihan', 'Sabun, tisu, cairan pembersih, dan perlengkapan kebersihan'],
      ['Elektronik', 'Aksesori komputer, tinta printer, kabel, lampu, dan perangkat elektronik'],
      ['Pantry', 'Kopi, teh, gula, air mineral, dan kebutuhan konsumsi pantry'],
    ];

    let nextCatId = nextId(refreshedCategories);
    for (const [name, description] of targetCategories) {
      if (!catNames.has(name.toLowerCase())) {
        const id = nextCatId++;
        await fsCreateDoc('categories', `cat_${id}`, {
          id,
          name,
          description,
          createdAt: nowIso(),
        });
      }
    }

    // 4. Seed default Fixed Asset Categories directly in Cloud Firestore
    const existingAssetCats = await fsListAll<FirestoreAssetCategoryDoc>('asset_categories');
    if (existingAssetCats.length === 0) {
      const assetCatsSeed: Array<[number, string, boolean, number, string]> = [
        [1, 'Tanah', false, 0, 'Lahan dan kavling tanah milik organisasi (tidak disusutkan secara default)'],
        [2, 'Bangunan & Gedung', true, 20, 'Gedung kantor, gudang logistik, dan fasilitas bangunan permanen'],
        [3, 'Kendaraan Operasional', true, 8, 'Mobil boks distribusi, kendaraan operasional, dan armada kurir'],
        [4, 'Komputer & Server', true, 4, 'Workstation desktop, server on-premise, dan perangkat jaringan'],
        [5, 'Laptop & Perangkat Mobile', true, 4, 'Laptop staf, tablet gudang, dan terminal scanner'],
        [6, 'Printer & Pemindai', true, 4, 'Printer laser, printer dokumen berkapasitas tinggi, dan scanner'],
        [7, 'Furnitur & Meubelair', true, 8, 'Meja kerja, kursi ergonomis, lemari arsip besi, dan rak rapat'],
        [8, 'Peralatan Kantor', true, 5, 'Mesin penghancur kertas, proyektor, AC ruang kerja, dan UPS'],
      ];
      for (const [id, name, defaultDepreciable, defaultUsefulLifeYears, description] of assetCatsSeed) {
        await fsCreateDoc('asset_categories', `acat_${id}`, {
          id,
          name,
          defaultDepreciable,
          defaultUsefulLifeYears,
          description,
          createdAt: nowIso(),
        });
      }
    }

    // 5. One-time cleanup of all dummy inventory and asset data requested by user
    if (!settingMap.has('dummy_all_data_cleaned_v1')) {
      const [
        dummyItems,
        dummyTxs,
        dummyPurchases,
        dummyPurchaseItems,
        dummyAssets,
        dummyHistories,
        dummyLocations,
      ] = await Promise.all([
        fsListAll<FirestoreItemDoc>('items'),
        fsListAll<FirestoreTransactionDoc>('stock_transactions'),
        fsListAll<FirestorePurchaseDoc>('purchases'),
        fsListAll<FirestorePurchaseItemDoc>('purchase_items'),
        fsListAll<FirestoreAssetDoc>('assets'),
        fsListAll<FirestoreAssetHistoryDoc>('asset_histories'),
        fsListAll<FirestoreAssetLocationDoc>('asset_locations'),
      ]);

      for (const item of dummyItems) {
        await fsDeleteDoc('items', `item_${item.id}`);
      }
      for (const tx of dummyTxs) {
        await fsDeleteDoc('stock_transactions', `tx_${tx.id}`);
      }
      for (const pur of dummyPurchases) {
        await fsDeleteDoc('purchases', `pur_${pur.id}`);
      }
      for (const pi of dummyPurchaseItems) {
        await fsDeleteDoc('purchase_items', `pi_${pi.id}`);
      }
      for (const a of dummyAssets) {
        await fsDeleteDoc('assets', `ast_${a.id}`);
      }
      for (const h of dummyHistories) {
        await fsDeleteDoc('asset_histories', `ah_${h.id}`);
      }
      for (const l of dummyLocations) {
        await fsDeleteDoc('asset_locations', `aloc_${l.id}`);
      }

      const cleanedTs = nowIso();
      await fsCreateDoc('app_settings', 'dummy_all_data_cleaned_v1', {
        id: Math.max(10, nextId(existingSettings)),
        key: 'dummy_all_data_cleaned_v1',
        value: cleanedTs,
        updatedAt: cleanedTs,
      });
    }

    clearFirestoreError();
  })().catch((err) => {
    bootstrapPromise = null;
    throw err;
  });

  return bootstrapPromise;
}

async function writeActivityLog(params: {
  user: { id: number; fullName: string };
  actionType: string;
  module: string;
  objectName: string;
  objectId?: string | number | null;
  description: string;
  previousData?: Record<string, unknown> | null;
  newData?: Record<string, unknown> | null;
}): Promise<void> {
  const logs = await fsListAll<FirestoreActivityLogDoc>('activity_logs');
  const id = nextId(logs);
  const prevStr = params.previousData ? JSON.stringify(params.previousData).slice(0, 4000) : '';
  const newStr = params.newData ? JSON.stringify(params.newData).slice(0, 4000) : '';

  await fsCreateDoc('activity_logs', `log_${id}`, {
    id,
    userId: params.user.id,
    userName: params.user.fullName.slice(0, 120),
    actionType: params.actionType.slice(0, 40),
    module: params.module.slice(0, 60),
    objectName: params.objectName.slice(0, 180),
    objectId:
      params.objectId !== undefined && params.objectId !== null
        ? String(params.objectId).slice(0, 60)
        : '',
    description: params.description.slice(0, 600),
    previousJson: prevStr,
    newJson: newStr,
    createdAt: nowIso(),
  });
}

function mapUserDoc(u: FirestoreUserDoc): AuthUser {
  return {
    id: u.id,
    fullName: u.fullName,
    username: u.username,
    email: u.email,
    role: u.role,
    status: u.status,
    createdAt: u.createdAt,
    updatedAt: u.updatedAt,
  };
}

function mapItemDoc(doc: FirestoreItemDoc, txCount = 0): InventoryItem {
  return {
    id: doc.id,
    code: doc.code,
    name: doc.name,
    categoryId: doc.categoryId,
    categoryName: doc.categoryName,
    itemType: doc.itemType,
    unit: doc.unit,
    currentStock: doc.currentStock,
    minimumStock: doc.minimumStock,
    description: doc.description || null,
    isArchived: Boolean(doc.isArchived),
    stockStatus: getStockStatus(doc.currentStock, doc.minimumStock),
    transactionCount: txCount,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function mapTransactionDoc(doc: FirestoreTransactionDoc): StockTransaction {
  return {
    id: doc.id,
    transactionCode: doc.transactionCode,
    itemId: doc.itemId,
    itemCode: doc.itemCode,
    itemName: doc.itemName,
    itemUnit: doc.itemUnit,
    categoryName: doc.categoryName,
    type: doc.type,
    quantity: doc.quantity,
    stockBefore: doc.stockBefore,
    stockAfter: doc.stockAfter,
    transactionDate: doc.transactionDate,
    source: doc.source,
    description: doc.description,
    purchaseId: doc.purchaseId > 0 ? doc.purchaseId : null,
    purchaseNumber: doc.purchaseNumber || null,
    createdById: doc.createdById,
    createdByName: doc.createdByName,
    createdAt: doc.createdAt,
  };
}

function mapPurchaseDoc(
  doc: FirestorePurchaseDoc,
  items?: PurchaseItem[],
  linkedTransactions?: StockTransaction[]
): Purchase {
  const totalQuantity = items ? items.reduce((s, i) => s + i.quantity, 0) : doc.itemCount;
  const resolvedStrukUrl = (doc.strukUrl || doc.receiptUrl || '').trim() || null;
  return {
    id: doc.id,
    purchaseNumber: doc.purchaseNumber,
    purchaseDate: doc.purchaseDate,
    supplierName: doc.supplierName,
    description: doc.description || null,
    totalAmount: doc.totalAmount,
    itemCount: doc.itemCount,
    totalQuantity,
    strukUrl: resolvedStrukUrl,
    receiptUrl: resolvedStrukUrl,
    receiptFilename: resolvedStrukUrl ? `receipt_${doc.id}` : null,
    receiptOriginalName: doc.receiptOriginalName || null,
    receiptMime: doc.receiptMime || null,
    status: doc.status,
    stockInGenerated: doc.stockInGenerated,
    reversedAt: doc.reversedAt || null,
    reversalReason: doc.reversalReason || null,
    createdById: doc.createdById,
    createdByName: doc.createdByName,
    confirmedByName: doc.confirmedByName || null,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
    items,
    linkedTransactions,
  };
}

function mapActivityLogDoc(doc: FirestoreActivityLogDoc): ActivityLog {
  const parseSafe = (str: string) => {
    if (!str) return null;
    try {
      return JSON.parse(str) as Record<string, unknown>;
    } catch {
      return null;
    }
  };
  return {
    id: doc.id,
    userId: doc.userId,
    userName: doc.userName,
    actionType: doc.actionType,
    module: doc.module,
    objectName: doc.objectName,
    objectId: doc.objectId || null,
    description: doc.description,
    previousData: parseSafe(doc.previousJson),
    newData: parseSafe(doc.newJson),
    createdAt: doc.createdAt,
  };
}

async function readAppSettingsFromFirestore(): Promise<AppSettings> {
  const rows = await fsListAll<FirestoreSettingDoc>('app_settings');
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    companyName: map.get('companyName') || 'Web Inventaris PeTIK Depok',
    currency: map.get('currency') || 'IDR',
    lowStockAlertEnabled: map.get('lowStockAlertEnabled') !== 'false',
    receiptMaxSizeMb: Number(map.get('receiptMaxSizeMb')) || 5,
  };
}

async function readAssetSettingsFromFirestore(): Promise<AssetDepreciationSettings> {
  const rows = await fsListAll<FirestoreSettingDoc>('app_settings');
  const map = new Map(rows.map((r) => [r.key, r.value]));
  const rawMethod = map.get('asset_default_depreciation_method');
  const rawBasis = map.get('asset_depreciation_time_basis');
  return {
    defaultMethod: rawMethod === 'DECLINING_BALANCE' ? 'DECLINING_BALANCE' : 'STRAIGHT_LINE',
    timeBasis: rawBasis === 'DAILY' ? 'DAILY' : 'MONTHLY',
    landNonDepreciableDefault: map.get('asset_land_non_depreciable_default') !== 'false',
    defaultResidualPercentage: Number(map.get('asset_default_residual_percentage') ?? 0),
  };
}

function mapFixedAssetDoc(
  doc: FirestoreAssetDoc,
  settings: AssetDepreciationSettings,
  historyCount = 0
): FixedAsset {
  const calc = calculateAssetDepreciation({
    purchaseDate: doc.purchaseDate,
    purchasePrice: doc.purchasePrice,
    usefulLifeYears: doc.usefulLifeYears,
    residualValue: doc.residualValue,
    isDepreciable: doc.isDepreciable,
    depreciationMethod: doc.depreciationMethod,
    timeBasis: settings.timeBasis,
  });

  return {
    id: doc.id,
    code: doc.code,
    name: doc.name,
    categoryId: doc.categoryId,
    categoryName: doc.categoryName,
    specification: doc.specification,
    location: doc.location,
    purchaseDate: doc.purchaseDate,
    purchasePrice: doc.purchasePrice,
    purchaseSource: (doc.purchaseSource || '').trim() || '-',
    warrantyPeriod: (doc.warrantyPeriod || '').trim() || '-',
    usefulLifeYears: doc.usefulLifeYears,
    residualValue: doc.residualValue,
    depreciationMethod: doc.depreciationMethod,
    isDepreciable: doc.isDepreciable,
    isArchived: doc.isArchived,
    depreciationEndDate: calc.depreciationEndDate,
    annualDepreciation: calc.annualDepreciation,
    monthlyDepreciation: calc.monthlyDepreciation,
    accumulatedDepreciation: calc.accumulatedDepreciation,
    depreciationPercentage: calc.depreciationPercentage,
    assetStatus: calc.assetStatus,
    currentBookValue: calc.currentBookValue,
    elapsedMonths: calc.elapsedMonths,
    totalMonths: calc.totalMonths,
    historyCount,
    createdAt: doc.createdAt,
    updatedAt: doc.updatedAt,
  };
}

function summarizeFixedAssets(assets: FixedAsset[]): AssetSummaryCards {
  let totalPurchaseValue = 0;
  let totalCurrentBookValue = 0;
  let totalAccumulatedDepreciation = 0;
  let underDepreciationCount = 0;
  let fullyDepreciatedCount = 0;
  let nonDepreciableCount = 0;

  for (const a of assets) {
    totalPurchaseValue += a.purchasePrice;
    totalCurrentBookValue += a.currentBookValue;
    totalAccumulatedDepreciation += a.accumulatedDepreciation;
    if (a.assetStatus === 'Dalam Penyusutan') underDepreciationCount++;
    else if (a.assetStatus === 'Selesai') fullyDepreciatedCount++;
    else nonDepreciableCount++;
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

const VALID_LOCATION_ICONS: LocationIconKey[] = [
  'building',
  'office',
  'meeting',
  'parking',
  'park',
  'warehouse',
  'server',
  'room',
];

function normalizeLocationIconKey(raw: string | undefined, fallbackName: string): LocationIconKey {
  if (raw && VALID_LOCATION_ICONS.includes(raw as LocationIconKey)) {
    return raw as LocationIconKey;
  }
  return inferLocationIconKey(fallbackName);
}

async function resolveOrCreateParentLocationId(
  rawParentLocation: string | undefined,
  fallbackParentId: number,
  locDocs: FirestoreAssetLocationDoc[],
  excludeId?: number
): Promise<number> {
  if (typeof rawParentLocation === 'string') {
    const cleanParent = rawParentLocation.trim();
    if (!cleanParent) return 0;

    // 1. Check if an existing location matches fullPath or top-level name
    const exactMatch = locDocs.find(
      (l) =>
        l.id !== excludeId &&
        ((l.fullPath || '').trim().toLowerCase() === cleanParent.toLowerCase() ||
          (l.parentId === 0 && (l.name || '').trim().toLowerCase() === cleanParent.toLowerCase()))
    );
    if (exactMatch) {
      return exactMatch.id;
    }

    // 2. Otherwise, split by " - " / ">" / "→" and resolve or auto-create each segment in order
    const segments = cleanParent
      .split(/\s*(?:-|→|>)\s*/)
      .map((s) => s.trim())
      .filter((s) => s.length > 0);

    let currentParentId = 0;
    const ts = nowIso();
    for (const seg of segments) {
      const existingSeg = locDocs.find(
        (l) =>
          l.id !== excludeId &&
          l.parentId === currentParentId &&
          (l.name || '').trim().toLowerCase() === seg.toLowerCase()
      );
      if (existingSeg) {
        currentParentId = existingSeg.id;
      } else {
        const newId = nextId(locDocs);
        const segFullPath = buildHierarchicalLocationPath(seg, currentParentId, locDocs).slice(
          0,
          200
        );
        const newParentDoc: FirestoreAssetLocationDoc = {
          id: newId,
          name: seg.slice(0, 100),
          parentId: currentParentId,
          fullPath: segFullPath,
          iconKey: inferLocationIconKey(segFullPath),
          description: '',
          createdAt: ts,
          updatedAt: ts,
        };
        await fsCreateDoc('asset_locations', `aloc_${newId}`, newParentDoc);
        locDocs.push(newParentDoc);
        currentParentId = newId;
      }
    }
    return currentParentId;
  }

  const pid = Math.max(0, Number(fallbackParentId) || 0);
  if (pid > 0 && !locDocs.some((l) => l.id === pid)) {
    throw new ApiError('Parent lokasi tidak ditemukan.', 400);
  }
  return pid;
}

async function resolveAssetLocations(
  locDocsInput: FirestoreAssetLocationDoc[],
  assetsDocs: FirestoreAssetDoc[],
  autoPersistUnregistered = false
): Promise<AssetLocation[]> {
  const locDocs = [...locDocsInput];
  const activeAssets = assetsDocs.filter((a) => !a.isArchived);

  // Sync any existing asset location strings that are not yet in asset_locations
  const knownLower = new Set<string>();
  for (const l of locDocs) {
    knownLower.add((l.fullPath || '').trim().toLowerCase());
    knownLower.add((l.name || '').trim().toLowerCase());
  }

  let nextLocId = nextId(locDocs);
  const ts = nowIso();
  for (const a of activeAssets) {
    const locStr = (a.location || '').trim();
    if (!locStr) continue;
    const lower = locStr.toLowerCase();
    if (!knownLower.has(lower)) {
      knownLower.add(lower);
      const id = nextLocId++;
      const newLocDoc: FirestoreAssetLocationDoc = {
        id,
        name: locStr.slice(0, 100),
        parentId: 0,
        fullPath: locStr.slice(0, 200),
        iconKey: inferLocationIconKey(locStr),
        description: '',
        createdAt: ts,
        updatedAt: ts,
      };
      locDocs.push(newLocDoc);
      if (autoPersistUnregistered) {
        try {
          await fsCreateDoc('asset_locations', `aloc_${id}`, newLocDoc);
        } catch {
          // ignore if read-only user
        }
      }
    }
  }

  const byId = new Map<number, FirestoreAssetLocationDoc>();
  for (const l of locDocs) {
    byId.set(l.id, l);
  }

  // Compute fullPath for each location
  const fullPathById = new Map<number, string>();
  for (const l of locDocs) {
    const computedPath = buildHierarchicalLocationPath(l.name, l.parentId, locDocs, l.id);
    fullPathById.set(l.id, computedPath || l.fullPath || l.name);
  }

  // Compute direct asset count for each location
  const directCountById = new Map<number, number>();
  for (const l of locDocs) {
    const fpLower = (fullPathById.get(l.id) || l.fullPath || l.name).trim().toLowerCase();
    const nmLower = l.name.trim().toLowerCase();
    const count = activeAssets.filter((a) => {
      const aLoc = (a.location || '').trim().toLowerCase();
      return aLoc === fpLower || (l.parentId === 0 && aLoc === nmLower);
    }).length;
    directCountById.set(l.id, count);
  }

  // Compute totalAssetCount (direct + all descendants)
  const getDescendantsTotal = (locId: number, visited = new Set<number>()): number => {
    if (visited.has(locId)) return 0;
    visited.add(locId);
    let sum = directCountById.get(locId) || 0;
    for (const child of locDocs) {
      if (child.parentId === locId) {
        sum += getDescendantsTotal(child.id, visited);
      }
    }
    return sum;
  };

  const mapped: AssetLocation[] = locDocs.map((l) => {
    const fullPath = fullPathById.get(l.id) || l.fullPath || l.name;
    const parentDoc = l.parentId > 0 ? byId.get(l.parentId) : undefined;
    const assetCount = directCountById.get(l.id) || 0;
    const totalAssetCount = getDescendantsTotal(l.id);
    return {
      id: l.id,
      name: l.name,
      parentId: l.parentId || 0,
      parentName: parentDoc ? parentDoc.name : null,
      fullPath,
      iconKey: normalizeLocationIconKey(l.iconKey, fullPath),
      description: l.description || '',
      assetCount,
      totalAssetCount,
      createdAt: l.createdAt,
      updatedAt: l.updatedAt,
    };
  });

  mapped.sort((a, b) => a.fullPath.localeCompare(b.fullPath, 'id'));
  return mapped;
}

function requireAuthenticated(): AuthUser {
  if (!currentAuthUser || !inMemoryToken) {
    throw new ApiError('Sesi Anda telah berakhir. Silakan login kembali.', 401);
  }
  return currentAuthUser;
}

function requireAdminUser(): AuthUser {
  const u = requireAuthenticated();
  if (u.role !== 'ADMIN') {
    throw new ApiError('Akses ditolak. Fitur ini hanya untuk Administrator.', 403);
  }
  return u;
}

function generateAutoCode(prefix: string, existingCodes: string[]): string {
  const regex = new RegExp(`^${prefix}-(\\d+)$`, 'i');
  let maxNum = 0;
  for (const code of existingCodes) {
    const m = code.trim().match(regex);
    if (m) {
      const n = Number(m[1]);
      if (Number.isFinite(n) && n > maxNum) maxNum = n;
    }
  }
  return `${prefix}-${String(maxNum + 1).padStart(4, '0')}`;
}

function generateTransactionCode(prefix: string): string {
  const now = new Date();
  const yyyymm = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const rand = Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${yyyymm}-${rand}`;
}

const INDONESIAN_MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun',
  'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des',
];

const INDONESIAN_MONTHS_FULL = [
  'Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni',
  'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember',
];

export async function apiRequest<T>(
  rawPath: string,
  options: {
    method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
    body?: unknown;
    query?: Record<string, string | number | boolean | undefined | null>;
  } = {}
): Promise<T> {
  const method = options.method || 'GET';
  const body = (options.body || {}) as Record<string, unknown>;
  const [path, queryString] = rawPath.split('?');
  const q: Record<string, string | number | boolean | undefined | null> = {
    ...(options.query || {}),
  };
  if (queryString) {
    const searchParams = new URLSearchParams(queryString);
    searchParams.forEach((val, key) => {
      if (q[key] === undefined) {
        q[key] = val;
      }
    });
  }

  try {
    await ensureFirestoreInitialized();

    // =========================================================================
    // 1. AUTHENTICATION ROUTES (Directly against Firestore `users`)
    // =========================================================================
    if (path === '/api/auth/setup-status' && method === 'GET') {
      const settings = await readAppSettingsFromFirestore();
      return {
        needsSetup: false,
        companyName: settings.companyName,
      } as unknown as T;
    }

    if (path === '/api/auth/login' && method === 'POST') {
      const identifier = String(body.identifier || '').trim().toLowerCase();
      const password = String(body.password || '');
      if (!identifier || !password) {
        throw new ApiError('Username/email dan kata sandi wajib diisi.', 400);
      }

      const users = await fsListAll<FirestoreUserDoc>('users');
      const found = users.find(
        (u) => u.username.toLowerCase() === identifier || u.email.toLowerCase() === identifier
      );
      if (!found) {
        throw new ApiError('Username/email atau kata sandi tidak valid.', 401);
      }
      if (found.status !== 'ACTIVE') {
        throw new ApiError('Akun Anda sedang dinonaktifkan oleh Administrator.', 403);
      }

      const candidateHash = await sha256Hex(password);
      const isDefaultAdminMatch =
        found.username.toLowerCase() === 'ilhamkuro' && password === 'bismillah 112233';

      if (found.passwordHash !== candidateHash && !isDefaultAdminMatch) {
        throw new ApiError('Username/email atau kata sandi tidak valid.', 401);
      }

      if (isDefaultAdminMatch && found.passwordHash !== candidateHash) {
        await fsUpdateDoc('users', `user_${found.id}`, {
          passwordHash: candidateHash,
          updatedAt: nowIso(),
        });
      }

      const authed = mapUserDoc(found);
      const token = `fs_session_${found.id}_${Date.now()}`;
      inMemoryToken = token;
      currentAuthUser = authed;

      await writeActivityLog({
        user: authed,
        actionType: 'LOGIN',
        module: 'Autentikasi',
        objectName: authed.username,
        objectId: authed.id,
        description: `${authed.role === 'ADMIN' ? 'Admin' : 'User'} ${authed.fullName} masuk ke sistem.`,
      });

      return { token, user: authed } as unknown as T;
    }

    if (path === '/api/auth/logout' && method === 'POST') {
      if (currentAuthUser) {
        await writeActivityLog({
          user: currentAuthUser,
          actionType: 'LOGOUT',
          module: 'Autentikasi',
          objectName: currentAuthUser.username,
          objectId: currentAuthUser.id,
          description: `${currentAuthUser.fullName} keluar dari sistem.`,
        });
      }
      inMemoryToken = null;
      currentAuthUser = null;
      return { ok: true } as unknown as T;
    }

    // =========================================================================
    // 2. ALERTS & SETTINGS (Directly against Firestore `items` & `app_settings`)
    // =========================================================================
    if (path === '/api/alerts' && method === 'GET') {
      requireAuthenticated();
      const items = await fsListAll<FirestoreItemDoc>('items');
      const alerts = items
        .filter((i) => !i.isArchived && i.currentStock <= i.minimumStock)
        .sort((a, b) => a.currentStock - b.currentStock)
        .map((i) => mapItemDoc(i));
      return { data: alerts } as unknown as T;
    }

    if (path === '/api/settings' && method === 'GET') {
      requireAuthenticated();
      const settings = await readAppSettingsFromFirestore();
      return { data: settings } as unknown as T;
    }

    if (path === '/api/settings' && method === 'PUT') {
      const admin = requireAdminUser();
      const prev = await readAppSettingsFromFirestore();
      const companyName = String(body.companyName || prev.companyName).trim();
      const currency = String(body.currency || 'IDR').trim();
      const lowStockAlertEnabled = Boolean(body.lowStockAlertEnabled);
      const receiptMaxSizeMb = Math.max(1, Math.min(10, Number(body.receiptMaxSizeMb) || 5));

      const ts = nowIso();
      await fsUpdateDoc('app_settings', 'companyName', { value: companyName, updatedAt: ts });
      await fsUpdateDoc('app_settings', 'currency', { value: currency, updatedAt: ts });
      await fsUpdateDoc('app_settings', 'lowStockAlertEnabled', {
        value: String(lowStockAlertEnabled),
        updatedAt: ts,
      });
      await fsUpdateDoc('app_settings', 'receiptMaxSizeMb', {
        value: String(receiptMaxSizeMb),
        updatedAt: ts,
      });

      const updated: AppSettings = {
        companyName,
        currency,
        lowStockAlertEnabled,
        receiptMaxSizeMb,
      };

      await writeActivityLog({
        user: admin,
        actionType: 'UPDATE',
        module: 'Pengaturan',
        objectName: 'Pengaturan Aplikasi',
        description: 'Memperbarui konfigurasi pengaturan umum aplikasi di Cloud Firestore.',
        previousData: prev as unknown as Record<string, unknown>,
        newData: updated as unknown as Record<string, unknown>,
      });

      return { data: updated } as unknown as T;
    }

    // =========================================================================
    // 3. CATEGORIES (Directly against Firestore `categories`)
    // =========================================================================
    if (path === '/api/categories' && method === 'GET') {
      requireAuthenticated();
      const [categories, items] = await Promise.all([
        fsListAll<FirestoreCategoryDoc>('categories'),
        fsListAll<FirestoreItemDoc>('items'),
      ]);

      const countByCat = new Map<number, number>();
      for (const item of items) {
        if (!item.isArchived) {
          countByCat.set(item.categoryId, (countByCat.get(item.categoryId) || 0) + 1);
        }
      }

      const data: Category[] = categories
        .sort((a, b) => a.name.localeCompare(b.name, 'id'))
        .map((c) => ({
          id: c.id,
          name: c.name,
          description: c.description || null,
          itemCount: countByCat.get(c.id) || 0,
          createdAt: c.createdAt,
        }));
      return { data } as unknown as T;
    }

    if (path === '/api/categories' && method === 'POST') {
      const admin = requireAdminUser();
      const name = String(body.name || '').trim();
      const description = String(body.description || '').trim();
      if (name.length < 2) {
        throw new ApiError('Nama kategori minimal 2 karakter.', 400);
      }

      const categories = await fsListAll<FirestoreCategoryDoc>('categories');
      if (categories.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
        throw new ApiError(`Kategori "${name}" sudah terdaftar.`, 400);
      }

      const id = nextId(categories);
      const createdAt = nowIso();
      const docData: FirestoreCategoryDoc = {
        id,
        name: name.slice(0, 80),
        description: description.slice(0, 250),
        createdAt,
      };
      await fsCreateDoc('categories', `cat_${id}`, docData);

      await writeActivityLog({
        user: admin,
        actionType: 'CREATE',
        module: 'Kategori Barang',
        objectName: docData.name,
        objectId: id,
        description: `Menambahkan kategori barang baru "${docData.name}".`,
        newData: docData as unknown as Record<string, unknown>,
      });

      return {
        data: {
          id,
          name: docData.name,
          description: docData.description || null,
          itemCount: 0,
          createdAt,
        },
      } as unknown as T;
    }

    if (path.startsWith('/api/categories/') && method === 'DELETE') {
      const admin = requireAdminUser();
      const catId = Number(path.split('/')[3]);
      const [catDoc, items] = await Promise.all([
        fsGetDoc<FirestoreCategoryDoc>('categories', `cat_${catId}`),
        fsListAll<FirestoreItemDoc>('items'),
      ]);
      if (!catDoc) {
        throw new ApiError('Kategori tidak ditemukan.', 404);
      }
      if (items.some((i) => i.categoryId === catId)) {
        throw new ApiError('Kategori sedang digunakan oleh barang dan tidak dapat dihapus.', 400);
      }

      await fsDeleteDoc('categories', `cat_${catId}`);
      await writeActivityLog({
        user: admin,
        actionType: 'DELETE',
        module: 'Kategori Barang',
        objectName: catDoc.name,
        objectId: catId,
        description: `Menghapus kategori barang "${catDoc.name}".`,
        previousData: catDoc as unknown as Record<string, unknown>,
      });
      return { ok: true } as unknown as T;
    }

    // =========================================================================
    // 4. DASHBOARD SUMMARY (Directly from Cloud Firestore collections)
    // =========================================================================
    if (path === '/api/dashboard' && method === 'GET') {
      requireAuthenticated();
      const [categories, allItemsDocs, allTxDocs, allPurDocs, allLogsDocs, allAssetDocs, settingsDocs] =
        await Promise.all([
          fsListAll<FirestoreCategoryDoc>('categories'),
          fsListAll<FirestoreItemDoc>('items'),
          fsListAll<FirestoreTransactionDoc>('stock_transactions'),
          fsListAll<FirestorePurchaseDoc>('purchases'),
          fsListAll<FirestoreActivityLogDoc>('activity_logs'),
          fsListAll<FirestoreAssetDoc>('assets'),
          fsListAll<FirestoreSettingDoc>('app_settings'),
        ]);
      const cleanedSetting = settingsDocs.find((s) => s.key === 'dummy_all_data_cleaned_v1');
      const cleanedCutoff =
        cleanedSetting && cleanedSetting.value && cleanedSetting.value !== 'true'
          ? cleanedSetting.value
          : cleanedSetting?.updatedAt || '';

      const activeItems = allItemsDocs
        .filter((i) => !i.isArchived)
        .map((i) => mapItemDoc(i));

      const totalItemTypes = activeItems.length;
      const totalStockOverall = activeItems.reduce((s, i) => s + i.currentStock, 0);
      const healthyStockCount = activeItems.filter((i) => i.stockStatus === 'Healthy').length;
      const lowStockCount = activeItems.filter((i) => i.stockStatus === 'Warning').length;
      const outOfStockCount = activeItems.filter((i) => i.stockStatus === 'Out of Stock').length;

      const totalStockIn = allTxDocs
        .filter((t) => t.type === 'IN')
        .reduce((s, t) => s + t.quantity, 0);
      const totalStockOut = allTxDocs
        .filter((t) => t.type === 'OUT')
        .reduce((s, t) => s + t.quantity, 0);

      const confirmedPurchases = allPurDocs.filter((p) => p.status === 'Confirmed');
      const totalPurchaseAmount = confirmedPurchases.reduce((s, p) => s + p.totalAmount, 0);
      const confirmedPurchaseCount = confirmedPurchases.length;
      const totalFixedAssets = allAssetDocs.filter((a) => !a.isArchived).length;

      const now = new Date();
      const monthSet = new Set<string>();
      for (let i = 5; i >= 0; i--) {
        const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
        monthSet.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
      }
      for (const tx of allTxDocs) {
        if (tx.transactionDate && tx.transactionDate.length >= 7) {
          monthSet.add(tx.transactionDate.slice(0, 7));
        }
      }
      for (const pur of confirmedPurchases) {
        if (pur.purchaseDate && pur.purchaseDate.length >= 7) {
          monthSet.add(pur.purchaseDate.slice(0, 7));
        }
      }

      const sortedMonthsAsc = Array.from(monthSet).sort();
      const buildRecapForMonth = (ym: string): MonthlyRecapEntry => {
        const [yStr, mStr] = ym.split('-');
        const mIdx = Math.max(0, Math.min(11, Number(mStr) - 1));
        const label = `${INDONESIAN_MONTHS_SHORT[mIdx]} ${yStr.slice(2)}`;
        const FullMonthLabel = `${INDONESIAN_MONTHS_FULL[mIdx]} ${yStr}`;

        const txInMonth = allTxDocs.filter(
          (t) => t.type === 'IN' && t.transactionDate.startsWith(ym)
        );
        const txOutMonth = allTxDocs.filter(
          (t) => t.type === 'OUT' && t.transactionDate.startsWith(ym)
        );
        const purMonth = confirmedPurchases.filter((p) => p.purchaseDate.startsWith(ym));

        return {
          month: ym,
          label,
          FullMonthLabel,
          stockIn: txInMonth.reduce((s, t) => s + t.quantity, 0),
          stockInTransactionCount: txInMonth.length,
          stockOut: txOutMonth.reduce((s, t) => s + t.quantity, 0),
          stockOutTransactionCount: txOutMonth.length,
          purchaseTotalAmount: purMonth.reduce((s, p) => s + p.totalAmount, 0),
          purchaseCount: purMonth.length,
        };
      };

      const monthlyRecaps = [...sortedMonthsAsc].reverse().map(buildRecapForMonth);
      const monthlyMovements = sortedMonthsAsc.slice(-6).map((ym) => {
        const r = buildRecapForMonth(ym);
        return {
          month: r.month,
          label: r.label,
          stockIn: r.stockIn,
          stockOut: r.stockOut,
          purchaseTotalAmount: r.purchaseTotalAmount,
          purchaseCount: r.purchaseCount,
        };
      });

      const categoryDistribution = categories
        .sort((a, b) => a.name.localeCompare(b.name, 'id'))
        .map((c) => {
          const catItems = activeItems.filter((i) => i.categoryId === c.id);
          return {
            categoryName: c.name,
            itemCount: catItems.length,
            totalStock: catItems.reduce((s, i) => s + i.currentStock, 0),
          };
        });

      const lowStockItems = activeItems
        .filter((i) => i.stockStatus !== 'Healthy')
        .sort((a, b) => a.currentStock - b.currentStock);

      const allItemsStatus = [...activeItems].sort((a, b) => {
        const rank = (s: InventoryItem['stockStatus']) =>
          s === 'Out of Stock' ? 0 : s === 'Warning' ? 1 : 2;
        return rank(a.stockStatus) - rank(b.stockStatus) || a.name.localeCompare(b.name, 'id');
      });

      const recentTransactions = [...allTxDocs]
        .sort((a, b) => b.id - a.id)
        .slice(0, 8)
        .map(mapTransactionDoc);

      const recentActivities = [...allLogsDocs]
        .filter((l) => !cleanedCutoff || l.createdAt >= cleanedCutoff)
        .sort((a, b) => b.id - a.id)
        .slice(0, 10)
        .map(mapActivityLogDoc);

      const summary: DashboardSummary = {
        cards: {
          totalItemTypes,
          totalStockOverall,
          healthyStockCount,
          lowStockCount,
          outOfStockCount,
          totalStockIn,
          totalStockOut,
          totalPurchaseAmount,
          confirmedPurchaseCount,
          totalFixedAssets,
        },
        monthlyMovements,
        monthlyRecaps,
        categoryDistribution,
        lowStockItems,
        allItemsStatus,
        recentActivities,
        recentTransactions,
      };

      return summary as unknown as T;
    }

    // =========================================================================
    // 5. INVENTORY ITEMS ("DATA BARANG" - Directly in Firestore `items`)
    // =========================================================================
    if (path === '/api/items' && method === 'GET') {
      requireAuthenticated();
      const [itemsDocs, txDocs] = await Promise.all([
        fsListAll<FirestoreItemDoc>('items'),
        fsListAll<FirestoreTransactionDoc>('stock_transactions'),
      ]);

      const txCountMap = new Map<number, number>();
      for (const tx of txDocs) {
        txCountMap.set(tx.itemId, (txCountMap.get(tx.itemId) || 0) + 1);
      }

      const includeArchived = String(q.includeArchived) === 'true';
      const search = String(q.search || '').trim().toLowerCase();
      const categoryId = Number(q.categoryId) || 0;
      const itemType = String(q.itemType || '').trim();
      const statusFilter = String(q.stockStatus || q.status || '').trim();
      const sortBy = String(q.sortBy || 'code');
      const sortOrder = String(q.sortDir || q.sortOrder || 'asc') === 'desc' ? -1 : 1;

      let mapped = itemsDocs
        .filter((i) => (includeArchived ? true : !i.isArchived))
        .map((i) => mapItemDoc(i, txCountMap.get(i.id) || 0));

      if (search) {
        mapped = mapped.filter(
          (i) =>
            i.code.toLowerCase().includes(search) ||
            i.name.toLowerCase().includes(search) ||
            i.categoryName.toLowerCase().includes(search) ||
            i.itemType.toLowerCase().includes(search)
        );
      }
      if (categoryId > 0) {
        mapped = mapped.filter((i) => i.categoryId === categoryId);
      }
      if (itemType === 'Barang Habis Pakai' || itemType === 'Barang Lama Pakai') {
        mapped = mapped.filter((i) => i.itemType === itemType);
      }
      if (statusFilter && statusFilter !== 'ALL') {
        mapped = mapped.filter((i) => i.stockStatus === statusFilter);
      }

      mapped.sort((a, b) => {
        if (sortBy === 'currentStock') return (a.currentStock - b.currentStock) * sortOrder;
        if (sortBy === 'name') return a.name.localeCompare(b.name, 'id') * sortOrder;
        if (sortBy === 'category') return a.categoryName.localeCompare(b.categoryName, 'id') * sortOrder;
        if (sortBy === 'updatedAt') return a.updatedAt.localeCompare(b.updatedAt) * sortOrder;
        return a.code.localeCompare(b.code, 'id') * sortOrder;
      });

      const paged = paginate(mapped, Number(q.page) || 1, Number(q.pageSize) || 10);
      return {
        ...paged,
        nextCode: generateAutoCode(
          'BRG',
          itemsDocs.map((i) => i.code)
        ),
      } as unknown as T;
    }

    if (path.match(/^\/api\/items\/\d+$/) && method === 'GET') {
      requireAuthenticated();
      const id = Number(path.split('/')[3]);
      const [itemDoc, allTx] = await Promise.all([
        fsGetDoc<FirestoreItemDoc>('items', `item_${id}`),
        fsListAll<FirestoreTransactionDoc>('stock_transactions'),
      ]);
      if (!itemDoc) {
        throw new ApiError('Barang tidak ditemukan di Cloud Firestore.', 404);
      }
      const itemTx = allTx
        .filter((t) => t.itemId === id)
        .sort((a, b) => b.id - a.id)
        .map(mapTransactionDoc);

      return {
        item: mapItemDoc(itemDoc, itemTx.length),
        transactions: itemTx,
      } as unknown as T;
    }

    if (path === '/api/items' && method === 'POST') {
      const admin = requireAdminUser();
      const [itemsDocs, categories, txDocs] = await Promise.all([
        fsListAll<FirestoreItemDoc>('items'),
        fsListAll<FirestoreCategoryDoc>('categories'),
        fsListAll<FirestoreTransactionDoc>('stock_transactions'),
      ]);

      const rawCode = String(body.code || '').trim().toUpperCase();
      const code = rawCode || generateAutoCode('BRG', itemsDocs.map((i) => i.code));
      const name = String(body.name || '').trim();
      const categoryId = Number(body.categoryId);
      const rawType = String(body.itemType || 'Barang Habis Pakai');
      const itemType: ItemType =
        rawType === 'Barang Lama Pakai' ? 'Barang Lama Pakai' : 'Barang Habis Pakai';
      const unit = String(body.unit || '').trim();
      const initialStock = Math.max(0, Math.floor(Number(body.initialStock) || 0));
      const minimumStock = Math.max(0, Math.floor(Number(body.minimumStock) || 0));
      const description = String(body.description || '').trim();

      if (name.length < 2) throw new ApiError('Nama barang minimal 2 karakter.', 400);
      if (!unit) throw new ApiError('Satuan barang wajib diisi.', 400);

      const category = categories.find((c) => c.id === categoryId);
      if (!category) throw new ApiError('Kategori barang tidak ditemukan.', 400);

      if (itemsDocs.some((i) => i.code.toLowerCase() === code.toLowerCase())) {
        throw new ApiError(`Kode barang "${code}" sudah digunakan.`, 400);
      }

      const id = nextId(itemsDocs);
      const ts = nowIso();
      const newDoc: FirestoreItemDoc = {
        id,
        code: code.slice(0, 40),
        name: name.slice(0, 150),
        categoryId: category.id,
        categoryName: category.name,
        itemType,
        unit: unit.slice(0, 30),
        currentStock: initialStock,
        minimumStock,
        description: description.slice(0, 500),
        isArchived: false,
        createdAt: ts,
        updatedAt: ts,
      };

      await fsCreateDoc('items', `item_${id}`, newDoc);

      let txCount = 0;
      if (initialStock > 0) {
        const txId = nextId(txDocs);
        const txDoc: FirestoreTransactionDoc = {
          id: txId,
          transactionCode: generateTransactionCode('IN'),
          itemId: id,
          itemCode: newDoc.code,
          itemName: newDoc.name,
          itemUnit: newDoc.unit,
          categoryName: newDoc.categoryName,
          type: 'IN',
          quantity: initialStock,
          stockBefore: 0,
          stockAfter: initialStock,
          transactionDate: new Date().toISOString().slice(0, 10),
          source: 'Manual',
          description: 'Stok awal pendaftaran barang baru',
          purchaseId: 0,
          purchaseNumber: '',
          createdById: admin.id,
          createdByName: admin.fullName,
          createdAt: ts,
        };
        await fsCreateDoc('stock_transactions', `tx_${txId}`, txDoc);
        txCount = 1;
      }

      const created = mapItemDoc(newDoc, txCount);
      await writeActivityLog({
        user: admin,
        actionType: 'CREATE',
        module: 'Data Barang',
        objectName: created.name,
        objectId: created.code,
        description: `Menambahkan barang baru "${created.name}" (${created.code}) [${created.itemType}] ke Cloud Firestore dengan stok awal ${initialStock} ${created.unit}.`,
        newData: created as unknown as Record<string, unknown>,
      });

      return { data: created } as unknown as T;
    }

    if (path.match(/^\/api\/items\/\d+$/) && method === 'PUT') {
      const admin = requireAdminUser();
      const id = Number(path.split('/')[3]);
      const [existingDoc, allItems, categories] = await Promise.all([
        fsGetDoc<FirestoreItemDoc>('items', `item_${id}`),
        fsListAll<FirestoreItemDoc>('items'),
        fsListAll<FirestoreCategoryDoc>('categories'),
      ]);
      if (!existingDoc) throw new ApiError('Barang tidak ditemukan.', 404);

      const code = String(body.code || existingDoc.code).trim().toUpperCase();
      const name = String(body.name || existingDoc.name).trim();
      const categoryId = Number(body.categoryId || existingDoc.categoryId);
      const rawType = String(body.itemType || existingDoc.itemType);
      const itemType: ItemType =
        rawType === 'Barang Lama Pakai' ? 'Barang Lama Pakai' : 'Barang Habis Pakai';
      const unit = String(body.unit || existingDoc.unit).trim();
      const minimumStock = Math.max(0, Math.floor(Number(body.minimumStock ?? existingDoc.minimumStock)));
      const description = String(body.description ?? existingDoc.description).trim();

      const category = categories.find((c) => c.id === categoryId);
      if (!category) throw new ApiError('Kategori tidak ditemukan.', 400);

      if (allItems.some((i) => i.id !== id && i.code.toLowerCase() === code.toLowerCase())) {
        throw new ApiError(`Kode barang "${code}" sudah digunakan barang lain.`, 400);
      }

      const updatedAt = nowIso();
      const nextDoc: FirestoreItemDoc = {
        ...existingDoc,
        code: code.slice(0, 40),
        name: name.slice(0, 150),
        categoryId: category.id,
        categoryName: category.name,
        itemType,
        unit: unit.slice(0, 30),
        minimumStock,
        description: description.slice(0, 500),
        updatedAt,
      };

      await fsUpdateDoc('items', `item_${id}`, {
        code: nextDoc.code,
        name: nextDoc.name,
        categoryId: nextDoc.categoryId,
        categoryName: nextDoc.categoryName,
        itemType: nextDoc.itemType,
        unit: nextDoc.unit,
        currentStock: nextDoc.currentStock,
        minimumStock: nextDoc.minimumStock,
        description: nextDoc.description,
        isArchived: nextDoc.isArchived,
        updatedAt,
      });

      const updated = mapItemDoc(nextDoc);
      await writeActivityLog({
        user: admin,
        actionType: 'UPDATE',
        module: 'Data Barang',
        objectName: updated.name,
        objectId: updated.code,
        description: `Memperbarui data barang "${updated.name}" (${updated.code}).`,
        previousData: mapItemDoc(existingDoc) as unknown as Record<string, unknown>,
        newData: updated as unknown as Record<string, unknown>,
      });

      return { data: updated } as unknown as T;
    }

    if (path.match(/^\/api\/items\/\d+\/(archive|restore)$/) && method === 'POST') {
      const admin = requireAdminUser();
      const parts = path.split('/');
      const id = Number(parts[3]);
      const isArchived = parts[4] === 'archive';
      const existingDoc = await fsGetDoc<FirestoreItemDoc>('items', `item_${id}`);
      if (!existingDoc) throw new ApiError('Barang tidak ditemukan.', 404);

      const updatedAt = nowIso();
      await fsUpdateDoc('items', `item_${id}`, { isArchived, updatedAt });
      const updated = mapItemDoc({ ...existingDoc, isArchived, updatedAt });

      await writeActivityLog({
        user: admin,
        actionType: isArchived ? 'ARCHIVE' : 'RESTORE',
        module: 'Data Barang',
        objectName: updated.name,
        objectId: updated.code,
        description: `${isArchived ? 'Mengarsipkan' : 'Memulihkan'} barang "${updated.name}" (${updated.code}).`,
      });

      return { data: updated } as unknown as T;
    }

    if (path.match(/^\/api\/items\/\d+$/) && method === 'DELETE') {
      const admin = requireAdminUser();
      const id = Number(path.split('/')[3]);
      const [existingDoc, txDocs, purItems] = await Promise.all([
        fsGetDoc<FirestoreItemDoc>('items', `item_${id}`),
        fsListAll<FirestoreTransactionDoc>('stock_transactions'),
        fsListAll<FirestorePurchaseItemDoc>('purchase_items'),
      ]);
      if (!existingDoc) throw new ApiError('Barang tidak ditemukan.', 404);

      if (txDocs.some((t) => t.itemId === id) || purItems.some((p) => p.itemId === id)) {
        throw new ApiError(
          'Barang memiliki riwayat transaksi stok/belanja dan tidak dapat dihapus permanen. Gunakan fitur Arsipkan.',
          400,
          'HAS_TRANSACTIONS'
        );
      }

      await fsDeleteDoc('items', `item_${id}`);
      await writeActivityLog({
        user: admin,
        actionType: 'DELETE',
        module: 'Data Barang',
        objectName: existingDoc.name,
        objectId: existingDoc.code,
        description: `Menghapus permanen barang "${existingDoc.name}" (${existingDoc.code}).`,
        previousData: mapItemDoc(existingDoc) as unknown as Record<string, unknown>,
      });

      return { ok: true } as unknown as T;
    }

    // =========================================================================
    // 6. STOCK TRANSACTIONS (Stock In & Stock Out directly in Firestore)
    // =========================================================================
    if (
      (path === '/api/transactions' || path === '/api/stock-in' || path === '/api/stock-out') &&
      method === 'GET'
    ) {
      requireAuthenticated();
      const txDocs = await fsListAll<FirestoreTransactionDoc>('stock_transactions');
      const forcedType =
        path === '/api/stock-in' ? 'IN' : path === '/api/stock-out' ? 'OUT' : '';
      const type = forcedType || String(q.type || '').trim();
      const source = String(q.source || '').trim();
      const search = String(q.search || '').trim().toLowerCase();
      const itemId = Number(q.itemId) || 0;
      const startDate = String(q.startDate || '').trim();
      const endDate = String(q.endDate || '').trim();

      let list = txDocs.map(mapTransactionDoc);
      if (type === 'IN' || type === 'OUT') {
        list = list.filter((t) => t.type === type);
      }
      if (source && source !== 'ALL') {
        list = list.filter((t) => t.source === source);
      }
      if (itemId > 0) {
        list = list.filter((t) => t.itemId === itemId);
      }
      if (startDate) {
        list = list.filter((t) => t.transactionDate >= startDate);
      }
      if (endDate) {
        list = list.filter((t) => t.transactionDate <= endDate);
      }
      if (search) {
        list = list.filter(
          (t) =>
            t.transactionCode.toLowerCase().includes(search) ||
            t.itemCode.toLowerCase().includes(search) ||
            t.itemName.toLowerCase().includes(search) ||
            t.description.toLowerCase().includes(search)
        );
      }

      list.sort((a, b) => b.transactionDate.localeCompare(a.transactionDate) || b.id - a.id);
      return paginate(list, Number(q.page) || 1, Number(q.pageSize) || 10) as unknown as T;
    }

    if ((path === '/api/stock-in' || path === '/api/stock-out') && method === 'POST') {
      const admin = requireAdminUser();
      const isOut = path === '/api/stock-out';
      const itemId = Number(body.itemId);
      const quantity = Math.floor(Number(body.quantity) || 0);
      const transactionDate = String(body.transactionDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
      const description = String(isOut ? body.purpose : body.description || '').trim();

      if (quantity <= 0) throw new ApiError('Jumlah barang harus lebih dari 0.', 400);
      if (isOut && description.length < 2) {
        throw new ApiError('Keperluan/keterangan Stock Out wajib diisi.', 400);
      }

      const [itemDoc, txDocs] = await Promise.all([
        fsGetDoc<FirestoreItemDoc>('items', `item_${itemId}`),
        fsListAll<FirestoreTransactionDoc>('stock_transactions'),
      ]);
      if (!itemDoc) throw new ApiError('Barang tidak ditemukan.', 404);
      if (itemDoc.isArchived) throw new ApiError('Barang yang diarsipkan tidak dapat ditransaksikan.', 400);

      const stockBefore = itemDoc.currentStock;
      let stockAfter = stockBefore;
      try {
        stockAfter = isOut
          ? calculateStockOut(stockBefore, quantity)
          : calculateStockIn(stockBefore, quantity);
      } catch (calcErr) {
        throw new ApiError((calcErr as Error).message, 400);
      }

      const ts = nowIso();
      await fsUpdateDoc('items', `item_${itemId}`, {
        currentStock: stockAfter,
        updatedAt: ts,
      });

      const txId = nextId(txDocs);
      const txDoc: FirestoreTransactionDoc = {
        id: txId,
        transactionCode: generateTransactionCode(isOut ? 'OUT' : 'IN'),
        itemId: itemDoc.id,
        itemCode: itemDoc.code,
        itemName: itemDoc.name,
        itemUnit: itemDoc.unit,
        categoryName: itemDoc.categoryName,
        type: isOut ? 'OUT' : 'IN',
        quantity,
        stockBefore,
        stockAfter,
        transactionDate,
        source: 'Manual',
        description: (description || (isOut ? 'Pengeluaran barang' : 'Penambahan stok manual')).slice(0, 300),
        purchaseId: 0,
        purchaseNumber: '',
        createdById: admin.id,
        createdByName: admin.fullName,
        createdAt: ts,
      };

      await fsCreateDoc('stock_transactions', `tx_${txId}`, txDoc);
      const created = mapTransactionDoc(txDoc);

      await writeActivityLog({
        user: admin,
        actionType: isOut ? 'STOCK_OUT' : 'STOCK_IN',
        module: isOut ? 'Stock Out' : 'Stock In',
        objectName: itemDoc.name,
        objectId: created.transactionCode,
        description: `${isOut ? 'Stock Out' : 'Stock In'} ${quantity} ${itemDoc.unit} untuk "${itemDoc.name}" (Stok: ${stockBefore} -> ${stockAfter}).`,
        previousData: { stockBefore },
        newData: { stockAfter, quantity, transactionCode: created.transactionCode },
      });

      return { data: created } as unknown as T;
    }

    // =========================================================================
    // 7. MONTHLY PURCHASES ("BELANJA BULANAN" - Directly in Firestore)
    // =========================================================================
    if (path === '/api/purchases' && method === 'GET') {
      requireAuthenticated();
      const [purDocs, purItemsDocs] = await Promise.all([
        fsListAll<FirestorePurchaseDoc>('purchases'),
        fsListAll<FirestorePurchaseItemDoc>('purchase_items'),
      ]);

      const search = String(q.search || '').trim().toLowerCase();
      const status = String(q.status || '').trim();
      const startDate = String(q.startDate || '').trim();
      const endDate = String(q.endDate || '').trim();

      let list = purDocs.map((p) => {
        const pItems = purItemsDocs.filter((i) => i.purchaseId === p.id);
        return mapPurchaseDoc(p, pItems);
      });

      if (status) list = list.filter((p) => p.status === status);
      if (startDate) list = list.filter((p) => p.purchaseDate >= startDate);
      if (endDate) list = list.filter((p) => p.purchaseDate <= endDate);
      if (search) {
        list = list.filter(
          (p) =>
            p.purchaseNumber.toLowerCase().includes(search) ||
            p.supplierName.toLowerCase().includes(search) ||
            (p.description || '').toLowerCase().includes(search)
        );
      }

      list.sort((a, b) => b.purchaseDate.localeCompare(a.purchaseDate) || b.id - a.id);
      return paginate(list, Number(q.page) || 1, Number(q.pageSize) || 10) as unknown as T;
    }

    if (path.match(/^\/api\/purchases\/\d+$/) && method === 'GET') {
      requireAuthenticated();
      const id = Number(path.split('/')[3]);
      const [purDoc, purItemsDocs, txDocs] = await Promise.all([
        fsGetDoc<FirestorePurchaseDoc>('purchases', `pur_${id}`),
        fsListAll<FirestorePurchaseItemDoc>('purchase_items'),
        fsListAll<FirestoreTransactionDoc>('stock_transactions'),
      ]);
      if (!purDoc) throw new ApiError('Transaksi belanja tidak ditemukan.', 404);

      const items = purItemsDocs.filter((i) => i.purchaseId === id);
      const linked = txDocs
        .filter((t) => t.purchaseId === id)
        .sort((a, b) => a.id - b.id)
        .map(mapTransactionDoc);

      return { data: mapPurchaseDoc(purDoc, items, linked) } as unknown as T;
    }

    if (path === '/api/purchases' && method === 'POST') {
      const admin = requireAdminUser();
      const purchaseDate = String(body.purchaseDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
      const supplierName = String(body.supplierName || '').trim();
      const description = String(body.description || '').trim();
      const rawItems = Array.isArray(body.items) ? body.items : [];

      if (supplierName.length < 2) throw new ApiError('Nama toko/supplier wajib diisi.', 400);
      if (rawItems.length === 0) throw new ApiError('Minimal harus menambahkan 1 barang.', 400);

      const [purDocs, purItemDocs, allItems] = await Promise.all([
        fsListAll<FirestorePurchaseDoc>('purchases'),
        fsListAll<FirestorePurchaseItemDoc>('purchase_items'),
        fsListAll<FirestoreItemDoc>('items'),
      ]);

      const id = nextId(purDocs);
      const purchaseNumber = generateTransactionCode('PO');
      const ts = nowIso();

      const normalizedItems: Array<{
        item: FirestoreItemDoc;
        quantity: number;
        unitPrice: number;
        subtotal: number;
      }> = [];

      for (const line of rawItems as Array<Record<string, unknown>>) {
        const itemId = Number(line.itemId);
        const quantity = Math.floor(Number(line.quantity) || 0);
        const unitPrice = Number(line.unitPrice) || 0;
        const itemDoc = allItems.find((i) => i.id === itemId);
        if (!itemDoc) throw new ApiError(`Barang ID ${itemId} tidak ditemukan.`, 400);
        const subtotal = calculatePurchaseItemSubtotal(quantity, unitPrice);
        normalizedItems.push({ item: itemDoc, quantity, unitPrice, subtotal });
      }

      const totalAmount = calculatePurchaseTotal(
        normalizedItems.map((i) => ({ quantity: i.quantity, unitPrice: i.unitPrice }))
      );

      const incomingStrukUrl = String(body.strukUrl || body.receiptUrl || '')
        .trim()
        .slice(0, 2000);
      const incomingOriginalName = String(body.receiptOriginalName || '')
        .trim()
        .slice(0, 160);
      const incomingMime = String(body.receiptMime || (incomingStrukUrl ? 'image/jpeg' : ''))
        .trim()
        .slice(0, 60);

      const newPurDoc: FirestorePurchaseDoc = {
        id,
        purchaseNumber,
        purchaseDate,
        supplierName: supplierName.slice(0, 150),
        description: description.slice(0, 500),
        totalAmount,
        strukUrl: incomingStrukUrl,
        receiptUrl: incomingStrukUrl,
        receiptOriginalName: incomingOriginalName,
        receiptMime: incomingMime,
        status: 'Draft',
        stockInGenerated: false,
        reversedAt: '',
        reversalReason: '',
        createdById: admin.id,
        createdByName: admin.fullName,
        confirmedById: 0,
        confirmedByName: '',
        itemCount: normalizedItems.length,
        createdAt: ts,
        updatedAt: ts,
      };

      await fsCreateDoc('purchases', `pur_${id}`, newPurDoc);

      let nextPiId = nextId(purItemDocs);
      const savedLines: PurchaseItem[] = [];
      for (const line of normalizedItems) {
        const piId = nextPiId++;
        const piDoc: FirestorePurchaseItemDoc = {
          id: piId,
          purchaseId: id,
          itemId: line.item.id,
          itemCode: line.item.code,
          itemName: line.item.name,
          quantity: line.quantity,
          unit: line.item.unit,
          unitPrice: line.unitPrice,
          subtotal: line.subtotal,
        };
        await fsCreateDoc('purchase_items', `pi_${piId}`, piDoc);
        savedLines.push(piDoc);
      }

      const created = mapPurchaseDoc(newPurDoc, savedLines, []);
      await writeActivityLog({
        user: admin,
        actionType: 'CREATE',
        module: 'Belanja Bulanan',
        objectName: created.purchaseNumber,
        objectId: created.id,
        description: `Membuat draft belanja bulanan ${created.purchaseNumber} (${created.supplierName}).`,
        newData: created as unknown as Record<string, unknown>,
      });

      return { data: created } as unknown as T;
    }

    if (path.match(/^\/api\/purchases\/\d+$/) && method === 'PUT') {
      const admin = requireAdminUser();
      const id = Number(path.split('/')[3]);
      const [purDoc, purItemDocs, allItems] = await Promise.all([
        fsGetDoc<FirestorePurchaseDoc>('purchases', `pur_${id}`),
        fsListAll<FirestorePurchaseItemDoc>('purchase_items'),
        fsListAll<FirestoreItemDoc>('items'),
      ]);
      if (!purDoc) throw new ApiError('Transaksi belanja tidak ditemukan.', 404);
      if (purDoc.status !== 'Draft') {
        throw new ApiError('Hanya transaksi berstatus Draft yang dapat diubah.', 400);
      }

      const purchaseDate = String(body.purchaseDate || purDoc.purchaseDate).slice(0, 10);
      const supplierName = String(body.supplierName || purDoc.supplierName).trim();
      const description = String(body.description ?? purDoc.description).trim();
      const rawItems = Array.isArray(body.items) ? body.items : [];
      if (rawItems.length === 0) throw new ApiError('Minimal harus ada 1 barang.', 400);

      // Delete old purchase items for this draft
      const oldLines = purItemDocs.filter((pi) => pi.purchaseId === id);
      for (const old of oldLines) {
        await fsDeleteDoc('purchase_items', `pi_${old.id}`);
      }

      let nextPiId = nextId(purItemDocs);
      const savedLines: PurchaseItem[] = [];
      for (const line of rawItems as Array<Record<string, unknown>>) {
        const itemId = Number(line.itemId);
        const quantity = Math.floor(Number(line.quantity) || 0);
        const unitPrice = Number(line.unitPrice) || 0;
        const itemDoc = allItems.find((i) => i.id === itemId);
        if (!itemDoc) throw new ApiError(`Barang ID ${itemId} tidak ditemukan.`, 400);
        const subtotal = calculatePurchaseItemSubtotal(quantity, unitPrice);
        const piId = nextPiId++;
        const piDoc: FirestorePurchaseItemDoc = {
          id: piId,
          purchaseId: id,
          itemId: itemDoc.id,
          itemCode: itemDoc.code,
          itemName: itemDoc.name,
          quantity,
          unit: itemDoc.unit,
          unitPrice,
          subtotal,
        };
        await fsCreateDoc('purchase_items', `pi_${piId}`, piDoc);
        savedLines.push(piDoc);
      }

      const totalAmount = calculatePurchaseTotal(
        savedLines.map((i) => ({ quantity: i.quantity, unitPrice: i.unitPrice }))
      );
      const nextStrukUrl =
        body.strukUrl !== undefined || body.receiptUrl !== undefined
          ? String(body.strukUrl ?? body.receiptUrl ?? '')
              .trim()
              .slice(0, 2000)
          : (purDoc.strukUrl || purDoc.receiptUrl || '').trim();
      const nextReceiptOriginalName =
        body.receiptOriginalName !== undefined
          ? String(body.receiptOriginalName || '')
              .trim()
              .slice(0, 160)
          : purDoc.receiptOriginalName || '';
      const nextReceiptMime =
        body.receiptMime !== undefined
          ? String(body.receiptMime || '')
              .trim()
              .slice(0, 60)
          : purDoc.receiptMime || (nextStrukUrl ? 'image/jpeg' : '');

      const updatedAt = nowIso();
      await fsUpdateDoc('purchases', `pur_${id}`, {
        purchaseDate,
        supplierName: supplierName.slice(0, 150),
        description: description.slice(0, 500),
        totalAmount,
        strukUrl: nextStrukUrl,
        receiptUrl: nextStrukUrl,
        receiptOriginalName: nextReceiptOriginalName,
        receiptMime: nextReceiptMime,
        itemCount: savedLines.length,
        updatedAt,
      });

      const updated = mapPurchaseDoc(
        {
          ...purDoc,
          purchaseDate,
          supplierName: supplierName.slice(0, 150),
          description: description.slice(0, 500),
          totalAmount,
          strukUrl: nextStrukUrl,
          receiptUrl: nextStrukUrl,
          receiptOriginalName: nextReceiptOriginalName,
          receiptMime: nextReceiptMime,
          itemCount: savedLines.length,
          updatedAt,
        },
        savedLines,
        []
      );
      return { data: updated } as unknown as T;
    }

    if (path.match(/^\/api\/purchases\/\d+\/confirm$/) && method === 'POST') {
      const admin = requireAdminUser();
      const id = Number(path.split('/')[3]);
      const [purDoc, purItemDocs, txDocs, itemsDocs] = await Promise.all([
        fsGetDoc<FirestorePurchaseDoc>('purchases', `pur_${id}`),
        fsListAll<FirestorePurchaseItemDoc>('purchase_items'),
        fsListAll<FirestoreTransactionDoc>('stock_transactions'),
        fsListAll<FirestoreItemDoc>('items'),
      ]);
      if (!purDoc) throw new ApiError('Transaksi belanja tidak ditemukan.', 404);
      if (purDoc.status === 'Confirmed' || purDoc.stockInGenerated) {
        throw new ApiError('Transaksi belanja ini sudah dikonfirmasi sebelumnya.', 400);
      }
      if (purDoc.status === 'Cancelled') {
        throw new ApiError('Transaksi yang sudah dibatalkan tidak dapat dikonfirmasi.', 400);
      }

      const existingLines = purItemDocs.filter((pi) => pi.purchaseId === id);
      const ts = nowIso();

      const nextPurchaseDate = String(body.purchaseDate || purDoc.purchaseDate).slice(0, 10);
      const nextSupplierName = String(body.supplierName || purDoc.supplierName)
        .trim()
        .slice(0, 150);
      const nextDescription = String(
        body.description !== undefined ? body.description : purDoc.description || ''
      )
        .trim()
        .slice(0, 500);
      const discountAmount = Math.max(0, Number(body.discountAmount) || 0);
      const taxAmount = Math.max(0, Number(body.taxAmount) || 0);

      const nextStrukUrl =
        body.strukUrl !== undefined || body.receiptUrl !== undefined
          ? String(body.strukUrl ?? body.receiptUrl ?? '')
              .trim()
              .slice(0, 500000)
          : purDoc.strukUrl || purDoc.receiptUrl || '';
      const nextReceiptOriginalName =
        body.receiptOriginalName !== undefined
          ? String(body.receiptOriginalName || '')
              .trim()
              .slice(0, 160)
          : purDoc.receiptOriginalName || '';
      const nextReceiptMime =
        body.receiptMime !== undefined
          ? String(body.receiptMime || '')
              .trim()
              .slice(0, 60)
          : purDoc.receiptMime || (nextStrukUrl ? 'image/jpeg' : '');

      let confirmedLines: FirestorePurchaseItemDoc[] = existingLines;

      if (Array.isArray(body.items) && body.items.length > 0) {
        const rawLines = body.items as Array<{
          itemId: number;
          quantity: number;
          unitPrice: number;
        }>;
        for (const old of existingLines) {
          await fsDeleteDoc('purchase_items', `pi_${old.id}`);
        }
        let nextPiId = nextId(purItemDocs);
        const rebuilt: FirestorePurchaseItemDoc[] = [];
        for (const line of rawLines) {
          const itemDoc = itemsDocs.find((i) => i.id === Number(line.itemId));
          if (!itemDoc) throw new ApiError('Salah satu barang dalam daftar tidak ditemukan.', 400);
          const qty = Math.floor(Number(line.quantity));
          const price = Math.max(0, Number(line.unitPrice) || 0);
          const subtotal = calculatePurchaseItemSubtotal(qty, price);
          const piId = nextPiId++;
          const piDoc: FirestorePurchaseItemDoc = {
            id: piId,
            purchaseId: id,
            itemId: itemDoc.id,
            itemCode: itemDoc.code,
            itemName: itemDoc.name,
            quantity: qty,
            unit: itemDoc.unit,
            unitPrice: price,
            subtotal,
          };
          await fsCreateDoc('purchase_items', `pi_${piId}`, piDoc);
          rebuilt.push(piDoc);
        }
        confirmedLines = rebuilt;
      }

      const itemsSubtotal = confirmedLines.reduce((sum, l) => sum + l.subtotal, 0);
      const finalTotalAmount = Math.max(
        0,
        Math.round((itemsSubtotal - discountAmount + taxAmount) * 100) / 100
      );

      let nextTxId = nextId(txDocs);
      const linkedTx: StockTransaction[] = [];

      for (const line of confirmedLines) {
        const itemDoc = await fsGetDoc<FirestoreItemDoc>('items', `item_${line.itemId}`);
        if (!itemDoc) throw new ApiError(`Barang "${line.itemName}" tidak ditemukan.`, 400);
        const stockBefore = itemDoc.currentStock;
        const stockAfter = calculateStockIn(stockBefore, line.quantity);
        await fsUpdateDoc('items', `item_${itemDoc.id}`, {
          currentStock: stockAfter,
          updatedAt: ts,
        });

        const txId = nextTxId++;
        const txDoc: FirestoreTransactionDoc = {
          id: txId,
          transactionCode: generateTransactionCode('IN'),
          itemId: itemDoc.id,
          itemCode: itemDoc.code,
          itemName: itemDoc.name,
          itemUnit: itemDoc.unit,
          categoryName: itemDoc.categoryName,
          type: 'IN',
          quantity: line.quantity,
          stockBefore,
          stockAfter,
          transactionDate: nextPurchaseDate,
          source: 'Belanja Bulanan',
          description: `Pengadaan Belanja Bulanan ${purDoc.purchaseNumber} (${nextSupplierName})`.slice(0, 300),
          purchaseId: purDoc.id,
          purchaseNumber: purDoc.purchaseNumber,
          createdById: admin.id,
          createdByName: admin.fullName,
          createdAt: ts,
        };
        await fsCreateDoc('stock_transactions', `tx_${txId}`, txDoc);
        linkedTx.push(mapTransactionDoc(txDoc));
      }

      await fsUpdateDoc('purchases', `pur_${id}`, {
        purchaseDate: nextPurchaseDate,
        supplierName: nextSupplierName,
        description: nextDescription,
        totalAmount: finalTotalAmount,
        strukUrl: nextStrukUrl,
        receiptUrl: nextStrukUrl,
        receiptOriginalName: nextReceiptOriginalName,
        receiptMime: nextReceiptMime,
        itemCount: confirmedLines.length,
        status: 'Confirmed',
        stockInGenerated: true,
        confirmedById: admin.id,
        confirmedByName: admin.fullName,
        updatedAt: ts,
      });

      const updated = mapPurchaseDoc(
        {
          ...purDoc,
          purchaseDate: nextPurchaseDate,
          supplierName: nextSupplierName,
          description: nextDescription,
          totalAmount: finalTotalAmount,
          strukUrl: nextStrukUrl,
          receiptUrl: nextStrukUrl,
          receiptOriginalName: nextReceiptOriginalName,
          receiptMime: nextReceiptMime,
          itemCount: confirmedLines.length,
          status: 'Confirmed',
          stockInGenerated: true,
          confirmedById: admin.id,
          confirmedByName: admin.fullName,
          updatedAt: ts,
        },
        confirmedLines,
        linkedTx
      );

      await writeActivityLog({
        user: admin,
        actionType: 'CONFIRM',
        module: 'Belanja Bulanan',
        objectName: updated.purchaseNumber,
        objectId: updated.id,
        description: `Mengonfirmasi belanja bulanan ${updated.purchaseNumber} dan menambahkan Stock In otomatis ke Cloud Firestore.`,
      });

      return { data: updated } as unknown as T;
    }

    if (path.match(/^\/api\/purchases\/\d+\/cancel$/) && method === 'POST') {
      const admin = requireAdminUser();
      const id = Number(path.split('/')[3]);
      const reason = String(body.reason || '').trim();
      if (reason.length < 3) throw new ApiError('Alasan pembatalan minimal 3 karakter.', 400);

      const [purDoc, purItemDocs, txDocs] = await Promise.all([
        fsGetDoc<FirestorePurchaseDoc>('purchases', `pur_${id}`),
        fsListAll<FirestorePurchaseItemDoc>('purchase_items'),
        fsListAll<FirestoreTransactionDoc>('stock_transactions'),
      ]);
      if (!purDoc) throw new ApiError('Transaksi belanja tidak ditemukan.', 404);
      if (purDoc.status === 'Cancelled') {
        throw new ApiError('Transaksi belanja sudah dibatalkan.', 400);
      }

      const lines = purItemDocs.filter((pi) => pi.purchaseId === id);
      const ts = nowIso();
      let nextTxId = nextId(txDocs);

      if (purDoc.status === 'Confirmed' && purDoc.stockInGenerated) {
        for (const line of lines) {
          const itemDoc = await fsGetDoc<FirestoreItemDoc>('items', `item_${line.itemId}`);
          if (!itemDoc) continue;
          const stockBefore = itemDoc.currentStock;
          const stockAfter = calculateStockOut(stockBefore, line.quantity);
          await fsUpdateDoc('items', `item_${itemDoc.id}`, {
            currentStock: stockAfter,
            updatedAt: ts,
          });

          const txId = nextTxId++;
          const txDoc: FirestoreTransactionDoc = {
            id: txId,
            transactionCode: generateTransactionCode('OUT'),
            itemId: itemDoc.id,
            itemCode: itemDoc.code,
            itemName: itemDoc.name,
            itemUnit: itemDoc.unit,
            categoryName: itemDoc.categoryName,
            type: 'OUT',
            quantity: line.quantity,
            stockBefore,
            stockAfter,
            transactionDate: new Date().toISOString().slice(0, 10),
            source: 'Penyesuaian',
            description: `Reversal pembatalan belanja ${purDoc.purchaseNumber}: ${reason}`.slice(0, 300),
            purchaseId: purDoc.id,
            purchaseNumber: purDoc.purchaseNumber,
            createdById: admin.id,
            createdByName: admin.fullName,
            createdAt: ts,
          };
          await fsCreateDoc('stock_transactions', `tx_${txId}`, txDoc);
        }
      }

      await fsUpdateDoc('purchases', `pur_${id}`, {
        status: 'Cancelled',
        reversedAt: ts,
        reversalReason: reason.slice(0, 300),
        updatedAt: ts,
      });

      const updated = mapPurchaseDoc(
        {
          ...purDoc,
          status: 'Cancelled',
          reversedAt: ts,
          reversalReason: reason.slice(0, 300),
          updatedAt: ts,
        },
        lines
      );

      await writeActivityLog({
        user: admin,
        actionType: 'CANCEL',
        module: 'Belanja Bulanan',
        objectName: updated.purchaseNumber,
        objectId: updated.id,
        description: `Membatalkan transaksi belanja ${updated.purchaseNumber}. Alasan: ${reason}.`,
      });

      return { data: updated } as unknown as T;
    }

    // =========================================================================
    // 8. REPORTS ("REKAP DATA" - Directly from Cloud Firestore)
    // =========================================================================
    if (path === '/api/reports' && method === 'GET') {
      requireAuthenticated();
      const [categories, itemsDocs, txDocs, purDocs, purItemDocs] = await Promise.all([
        fsListAll<FirestoreCategoryDoc>('categories'),
        fsListAll<FirestoreItemDoc>('items'),
        fsListAll<FirestoreTransactionDoc>('stock_transactions'),
        fsListAll<FirestorePurchaseDoc>('purchases'),
        fsListAll<FirestorePurchaseItemDoc>('purchase_items'),
      ]);

      const month = String(q.month || '').trim();
      const startDate = String(q.startDate || '').trim();
      const endDate = String(q.endDate || '').trim();
      const categoryId = Number(q.categoryId) || 0;
      const itemId = Number(q.itemId) || 0;

      let filteredItems = itemsDocs.filter((i) => !i.isArchived).map((i) => mapItemDoc(i));
      if (categoryId > 0) filteredItems = filteredItems.filter((i) => i.categoryId === categoryId);
      if (itemId > 0) filteredItems = filteredItems.filter((i) => i.id === itemId);

      let filteredTx = txDocs.map(mapTransactionDoc);
      if (month) filteredTx = filteredTx.filter((t) => t.transactionDate.startsWith(month));
      if (startDate) filteredTx = filteredTx.filter((t) => t.transactionDate >= startDate);
      if (endDate) filteredTx = filteredTx.filter((t) => t.transactionDate <= endDate);
      if (itemId > 0) filteredTx = filteredTx.filter((t) => t.itemId === itemId);
      if (categoryId > 0) {
        const cat = categories.find((c) => c.id === categoryId);
        if (cat) filteredTx = filteredTx.filter((t) => t.categoryName === cat.name);
      }

      let filteredPur = purDocs.map((p) => {
        const lines = purItemDocs.filter((pi) => pi.purchaseId === p.id);
        return mapPurchaseDoc(p, lines);
      });
      if (month) filteredPur = filteredPur.filter((p) => p.purchaseDate.startsWith(month));
      if (startDate) filteredPur = filteredPur.filter((p) => p.purchaseDate >= startDate);
      if (endDate) filteredPur = filteredPur.filter((p) => p.purchaseDate <= endDate);

      const stockInTx = filteredTx.filter((t) => t.type === 'IN');
      const stockOutTx = filteredTx.filter((t) => t.type === 'OUT');
      const confirmedPur = filteredPur.filter((p) => p.status === 'Confirmed');

      const totalIncomingQuantity = stockInTx.reduce((s, t) => s + t.quantity, 0);
      const totalOutgoingQuantity = stockOutTx.reduce((s, t) => s + t.quantity, 0);
      const totalCurrentStock = filteredItems.reduce((s, i) => s + i.currentStock, 0);
      const totalPurchaseValue = confirmedPur.reduce((s, p) => s + p.totalAmount, 0);

      return {
        summary: {
          totalIncomingQuantity,
          totalOutgoingQuantity,
          totalCurrentStock,
          totalPurchaseValue,
          totalItemsTracked: filteredItems.length,
          confirmedPurchasesCount: confirmedPur.length,
        },
        stockReport: filteredItems,
        stockInReport: stockInTx,
        stockOutReport: stockOutTx,
        purchaseReport: filteredPur,
      } as unknown as T;
    }

    // =========================================================================
    // 9. ACTIVITY LOGS (Directly from Cloud Firestore `activity_logs`)
    // =========================================================================
    if (path === '/api/activity-logs' && method === 'GET') {
      requireAuthenticated();
      const [logsDocs, usersDocs, settingsDocs] = await Promise.all([
        fsListAll<FirestoreActivityLogDoc>('activity_logs'),
        fsListAll<FirestoreUserDoc>('users'),
        fsListAll<FirestoreSettingDoc>('app_settings'),
      ]);
      const cleanedSetting = settingsDocs.find((s) => s.key === 'dummy_all_data_cleaned_v1');
      const cleanedCutoff =
        cleanedSetting && cleanedSetting.value && cleanedSetting.value !== 'true'
          ? cleanedSetting.value
          : cleanedSetting?.updatedAt || '';
      const filteredLogsDocs = cleanedCutoff
        ? logsDocs.filter((l) => l.createdAt >= cleanedCutoff)
        : logsDocs;
      const search = String(q.search || '').trim().toLowerCase();
      const moduleFilter = String(q.module || '').trim();
      const actionType = String(q.actionType || '').trim();
      const userId = Number(q.userId) || 0;
      const startDate = String(q.startDate || '').trim();
      const endDate = String(q.endDate || '').trim();

      const allMapped = filteredLogsDocs.map(mapActivityLogDoc);
      const modules = Array.from(new Set(allMapped.map((l) => l.module))).sort();
      const actionTypes = Array.from(new Set(allMapped.map((l) => l.actionType))).sort();
      const users = usersDocs
        .sort((a, b) => a.fullName.localeCompare(b.fullName, 'id'))
        .map((u) => ({ id: u.id, fullName: u.fullName }));

      let list = [...allMapped];
      if (moduleFilter) list = list.filter((l) => l.module === moduleFilter);
      if (actionType) list = list.filter((l) => l.actionType === actionType);
      if (userId > 0) list = list.filter((l) => l.userId === userId);
      if (startDate) list = list.filter((l) => l.createdAt.slice(0, 10) >= startDate);
      if (endDate) list = list.filter((l) => l.createdAt.slice(0, 10) <= endDate);
      if (search) {
        list = list.filter(
          (l) =>
            l.userName.toLowerCase().includes(search) ||
            l.objectName.toLowerCase().includes(search) ||
            l.description.toLowerCase().includes(search)
        );
      }

      list.sort((a, b) => b.id - a.id);
      const paged = paginate(list, Number(q.page) || 1, Number(q.pageSize) || 15);
      return {
        ...paged,
        filters: {
          users,
          modules,
          actionTypes,
        },
      } as unknown as T;
    }

    // =========================================================================
    // 10. USER MANAGEMENT ("MANAJEMEN PENGGUNA" - Directly in Firestore `users`)
    // =========================================================================
    if (path === '/api/users' && method === 'GET') {
      requireAdminUser();
      const users = await fsListAll<FirestoreUserDoc>('users');
      return {
        data: users.sort((a, b) => a.id - b.id).map(mapUserDoc),
      } as unknown as T;
    }

    if (path === '/api/users' && method === 'POST') {
      const admin = requireAdminUser();
      const fullName = String(body.fullName || '').trim();
      const username = String(body.username || '').trim();
      const email = String(body.email || '').trim();
      const password = String(body.password || '');
      const role: UserRole = body.role === 'ADMIN' ? 'ADMIN' : 'USER';
      const status: AccountStatus = body.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';

      if (fullName.length < 2) throw new ApiError('Nama lengkap minimal 2 karakter.', 400);
      if (username.length < 3) throw new ApiError('Username minimal 3 karakter.', 400);
      if (password.length < 6) throw new ApiError('Kata sandi minimal 6 karakter.', 400);

      const users = await fsListAll<FirestoreUserDoc>('users');
      if (users.some((u) => u.username.toLowerCase() === username.toLowerCase())) {
        throw new ApiError(`Username "${username}" sudah digunakan.`, 400);
      }
      if (users.some((u) => u.email.toLowerCase() === email.toLowerCase())) {
        throw new ApiError(`Email "${email}" sudah digunakan.`, 400);
      }

      const id = nextId(users);
      const ts = nowIso();
      const passwordHash = await sha256Hex(password);
      const newDoc: FirestoreUserDoc = {
        id,
        fullName: fullName.slice(0, 120),
        username: username.slice(0, 40),
        email: email.slice(0, 150),
        passwordHash,
        role,
        status,
        createdAt: ts,
        updatedAt: ts,
      };

      await fsCreateDoc('users', `user_${id}`, newDoc);
      const created = mapUserDoc(newDoc);

      await writeActivityLog({
        user: admin,
        actionType: 'CREATE',
        module: 'Manajemen Pengguna',
        objectName: created.fullName,
        objectId: created.username,
        description: `Menambahkan akun pengguna baru "${created.fullName}" (@${created.username}) dengan role ${created.role} di Cloud Firestore.`,
      });

      return { data: created } as unknown as T;
    }

    if (path.match(/^\/api\/users\/\d+$/) && method === 'PUT') {
      const admin = requireAdminUser();
      const id = Number(path.split('/')[3]);
      const [userDoc, allUsers] = await Promise.all([
        fsGetDoc<FirestoreUserDoc>('users', `user_${id}`),
        fsListAll<FirestoreUserDoc>('users'),
      ]);
      if (!userDoc) throw new ApiError('Pengguna tidak ditemukan.', 404);

      const fullName = String(body.fullName || userDoc.fullName).trim();
      const username = String(body.username || userDoc.username).trim();
      const email = String(body.email || userDoc.email).trim();
      const role: UserRole = body.role === 'ADMIN' ? 'ADMIN' : 'USER';
      const status: AccountStatus = body.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';

      if (
        userDoc.role === 'ADMIN' &&
        (role !== 'ADMIN' || status !== 'ACTIVE') &&
        allUsers.filter((u) => u.role === 'ADMIN' && u.status === 'ACTIVE').length <= 1
      ) {
        throw new ApiError('Tidak dapat menonaktifkan atau mengubah role Admin aktif terakhir.', 400);
      }

      const updatedAt = nowIso();
      await fsUpdateDoc('users', `user_${id}`, {
        fullName: fullName.slice(0, 120),
        username: username.slice(0, 40),
        email: email.slice(0, 150),
        passwordHash: userDoc.passwordHash,
        role,
        status,
        updatedAt,
      });

      const updated = mapUserDoc({
        ...userDoc,
        fullName: fullName.slice(0, 120),
        username: username.slice(0, 40),
        email: email.slice(0, 150),
        role,
        status,
        updatedAt,
      });

      await writeActivityLog({
        user: admin,
        actionType: 'UPDATE',
        module: 'Manajemen Pengguna',
        objectName: updated.fullName,
        objectId: updated.username,
        description: `Memperbarui profil pengguna "${updated.fullName}" (@${updated.username}).`,
      });

      return { data: updated } as unknown as T;
    }

    if (path.match(/^\/api\/users\/\d+\/reset-password$/) && method === 'POST') {
      const admin = requireAdminUser();
      const id = Number(path.split('/')[3]);
      const password = String(body.password || '');
      if (password.length < 6) throw new ApiError('Kata sandi minimal 6 karakter.', 400);

      const userDoc = await fsGetDoc<FirestoreUserDoc>('users', `user_${id}`);
      if (!userDoc) throw new ApiError('Pengguna tidak ditemukan.', 404);

      const passwordHash = await sha256Hex(password);
      const updatedAt = nowIso();
      await fsUpdateDoc('users', `user_${id}`, {
        fullName: userDoc.fullName,
        username: userDoc.username,
        email: userDoc.email,
        passwordHash,
        role: userDoc.role,
        status: userDoc.status,
        updatedAt,
      });

      await writeActivityLog({
        user: admin,
        actionType: 'UPDATE',
        module: 'Manajemen Pengguna',
        objectName: userDoc.fullName,
        objectId: userDoc.username,
        description: `Mereset kata sandi untuk akun "${userDoc.fullName}" (@${userDoc.username}).`,
      });

      return { ok: true } as unknown as T;
    }

    if (path.match(/^\/api\/users\/\d+\/status$/) && method === 'POST') {
      const admin = requireAdminUser();
      const id = Number(path.split('/')[3]);
      const status: AccountStatus = body.status === 'INACTIVE' ? 'INACTIVE' : 'ACTIVE';
      const [userDoc, allUsers] = await Promise.all([
        fsGetDoc<FirestoreUserDoc>('users', `user_${id}`),
        fsListAll<FirestoreUserDoc>('users'),
      ]);
      if (!userDoc) throw new ApiError('Pengguna tidak ditemukan.', 404);

      if (
        userDoc.role === 'ADMIN' &&
        status === 'INACTIVE' &&
        allUsers.filter((u) => u.role === 'ADMIN' && u.status === 'ACTIVE').length <= 1
      ) {
        throw new ApiError('Tidak dapat menonaktifkan Admin aktif terakhir.', 400);
      }

      const updatedAt = nowIso();
      await fsUpdateDoc('users', `user_${id}`, {
        fullName: userDoc.fullName,
        username: userDoc.username,
        email: userDoc.email,
        passwordHash: userDoc.passwordHash,
        role: userDoc.role,
        status,
        updatedAt,
      });

      return { data: mapUserDoc({ ...userDoc, status, updatedAt }) } as unknown as T;
    }

    // =========================================================================
    // 11. FIXED ASSETS ("INVENTORI ASET" - Directly in Firestore `assets`)
    // =========================================================================
    if (path === '/api/assets/settings' && method === 'GET') {
      requireAuthenticated();
      return { data: await readAssetSettingsFromFirestore() } as unknown as T;
    }

    if (path === '/api/assets/settings' && method === 'PUT') {
      const admin = requireAdminUser();
      const defaultMethod: DepreciationMethod =
        body.defaultMethod === 'DECLINING_BALANCE' ? 'DECLINING_BALANCE' : 'STRAIGHT_LINE';
      const timeBasis: DepreciationTimeBasis = body.timeBasis === 'DAILY' ? 'DAILY' : 'MONTHLY';
      const landNonDepreciableDefault = Boolean(body.landNonDepreciableDefault);
      const defaultResidualPercentage = Math.max(
        0,
        Math.min(90, Number(body.defaultResidualPercentage) || 0)
      );

      const ts = nowIso();
      await fsUpdateDoc('app_settings', 'asset_default_depreciation_method', {
        value: defaultMethod,
        updatedAt: ts,
      });
      await fsUpdateDoc('app_settings', 'asset_depreciation_time_basis', {
        value: timeBasis,
        updatedAt: ts,
      });
      await fsUpdateDoc('app_settings', 'asset_land_non_depreciable_default', {
        value: String(landNonDepreciableDefault),
        updatedAt: ts,
      });
      await fsUpdateDoc('app_settings', 'asset_default_residual_percentage', {
        value: String(defaultResidualPercentage),
        updatedAt: ts,
      });

      const updated: AssetDepreciationSettings = {
        defaultMethod,
        timeBasis,
        landNonDepreciableDefault,
        defaultResidualPercentage,
      };

      await writeActivityLog({
        user: admin,
        actionType: 'CONFIG_CHANGE',
        module: 'Inventori Aset',
        objectName: 'Konfigurasi Penyusutan Aset',
        description: `Mengubah pengaturan penyusutan aset tetap (${defaultMethod}, basis ${timeBasis}).`,
        newData: updated as unknown as Record<string, unknown>,
      });

      return { data: updated } as unknown as T;
    }

    if (path === '/api/assets/categories' && method === 'GET') {
      requireAuthenticated();
      const [cats, assets] = await Promise.all([
        fsListAll<FirestoreAssetCategoryDoc>('asset_categories'),
        fsListAll<FirestoreAssetDoc>('assets'),
      ]);

      const countMap = new Map<number, number>();
      for (const a of assets) {
        if (!a.isArchived) countMap.set(a.categoryId, (countMap.get(a.categoryId) || 0) + 1);
      }

      const data: AssetCategory[] = cats
        .sort((a, b) => a.id - b.id)
        .map((c) => ({
          id: c.id,
          name: c.name,
          defaultDepreciable: c.defaultDepreciable,
          defaultUsefulLifeYears: c.defaultUsefulLifeYears,
          description: c.description || null,
          assetCount: countMap.get(c.id) || 0,
          createdAt: c.createdAt,
        }));
      return { data } as unknown as T;
    }

    if (path === '/api/assets/categories' && method === 'POST') {
      const admin = requireAdminUser();
      const name = String(body.name || '').trim();
      if (name.length < 2) throw new ApiError('Nama kategori aset minimal 2 karakter.', 400);

      const cats = await fsListAll<FirestoreAssetCategoryDoc>('asset_categories');
      if (cats.some((c) => c.name.toLowerCase() === name.toLowerCase())) {
        throw new ApiError(`Kategori aset "${name}" sudah ada.`, 400);
      }

      const id = nextId(cats);
      const isLand = isLandCategoryName(name);
      const defaultDepreciable =
        body.defaultDepreciable !== undefined ? Boolean(body.defaultDepreciable) : !isLand;
      const defaultUsefulLifeYears = defaultDepreciable
        ? Math.max(1, Number(body.defaultUsefulLifeYears) || 5)
        : 0;
      const description = String(body.description || '').trim();
      const createdAt = nowIso();

      const newDoc: FirestoreAssetCategoryDoc = {
        id,
        name: name.slice(0, 100),
        defaultDepreciable,
        defaultUsefulLifeYears,
        description: description.slice(0, 300),
        createdAt,
      };
      await fsCreateDoc('asset_categories', `acat_${id}`, newDoc);

      await writeActivityLog({
        user: admin,
        actionType: 'CREATE',
        module: 'Inventori Aset',
        objectName: newDoc.name,
        objectId: id,
        description: `Menambahkan kategori aset tetap "${newDoc.name}".`,
      });

      return {
        data: {
          ...newDoc,
          description: newDoc.description || null,
          assetCount: 0,
        },
      } as unknown as T;
    }

    if (path === '/api/assets/reports' && method === 'GET') {
      requireAuthenticated();
      const [assetsDocs, settings] = await Promise.all([
        fsListAll<FirestoreAssetDoc>('assets'),
        readAssetSettingsFromFirestore(),
      ]);

      const includeArchived = String(q.includeArchived) === 'true';
      const categoryId = Number(q.categoryId) || 0;
      const location = String(q.location || '').trim().toLowerCase();
      const assetStatus = String(q.assetStatus || '').trim();

      let mapped = assetsDocs
        .filter((a) => (includeArchived ? true : !a.isArchived))
        .map((a) => mapFixedAssetDoc(a, settings));

      if (categoryId > 0) mapped = mapped.filter((a) => a.categoryId === categoryId);
      if (location) mapped = mapped.filter((a) => a.location.toLowerCase().includes(location));
      if (assetStatus) mapped = mapped.filter((a) => a.assetStatus === assetStatus);

      const summary = summarizeFixedAssets(mapped);

      const catGroups = new Map<string, FixedAsset[]>();
      const locGroups = new Map<string, FixedAsset[]>();
      for (const a of mapped) {
        catGroups.set(a.categoryName, [...(catGroups.get(a.categoryName) || []), a]);
        locGroups.set(a.location, [...(locGroups.get(a.location) || []), a]);
      }

      const byCategory = Array.from(catGroups.entries()).map(([categoryName, list]) => ({
        categoryName,
        assetCount: list.length,
        totalPurchasePrice: list.reduce((s, x) => s + x.purchasePrice, 0),
        totalAccumulatedDepreciation: list.reduce((s, x) => s + x.accumulatedDepreciation, 0),
        totalBookValue: list.reduce((s, x) => s + x.currentBookValue, 0),
      }));

      const byLocation = Array.from(locGroups.entries()).map(([locName, list]) => ({
        location: locName,
        assetCount: list.length,
        totalPurchasePrice: list.reduce((s, x) => s + x.purchasePrice, 0),
        totalAccumulatedDepreciation: list.reduce((s, x) => s + x.accumulatedDepreciation, 0),
        totalBookValue: list.reduce((s, x) => s + x.currentBookValue, 0),
      }));

      const statuses: AssetStatus[] = ['Dalam Penyusutan', 'Selesai', 'Tidak Disusutkan'];
      const byStatus = statuses.map((st) => {
        const list = mapped.filter((x) => x.assetStatus === st);
        return {
          status: st,
          assetCount: list.length,
          totalPurchasePrice: list.reduce((s, x) => s + x.purchasePrice, 0),
          totalAccumulatedDepreciation: list.reduce((s, x) => s + x.accumulatedDepreciation, 0),
          totalBookValue: list.reduce((s, x) => s + x.currentBookValue, 0),
        };
      });

      const bundle: AssetReportBundle = {
        summary,
        assets: mapped,
        byCategory,
        byLocation,
        byStatus,
      };
      return bundle as unknown as T;
    }

    if (path === '/api/assets/locations' && method === 'GET') {
      requireAuthenticated();
      const [locDocs, assetsDocs] = await Promise.all([
        fsListAll<FirestoreAssetLocationDoc>('asset_locations'),
        fsListAll<FirestoreAssetDoc>('assets'),
      ]);
      const data = await resolveAssetLocations(locDocs, assetsDocs, true);
      return { data } as unknown as T;
    }

    if (path === '/api/assets/locations' && method === 'POST') {
      const admin = requireAdminUser();
      const name = String(body.name || '').trim();
      if (name.length < 2) {
        throw new ApiError('Nama lokasi minimal 2 karakter.', 400);
      }

      const [locDocs, assetsDocs] = await Promise.all([
        fsListAll<FirestoreAssetLocationDoc>('asset_locations'),
        fsListAll<FirestoreAssetDoc>('assets'),
      ]);

      const parentId = await resolveOrCreateParentLocationId(
        typeof body.parentLocation === 'string' ? body.parentLocation : undefined,
        Number(body.parentId) || 0,
        locDocs
      );

      const fullPath = buildHierarchicalLocationPath(name, parentId, locDocs).slice(0, 200);
      if (
        locDocs.some(
          (l) =>
            l.parentId === parentId &&
            l.name.trim().toLowerCase() === name.toLowerCase()
        )
      ) {
        throw new ApiError(`Lokasi "${name}" sudah ada pada tingkat induk yang sama.`, 400);
      }

      const id = nextId(locDocs);
      const ts = nowIso();
      const iconKey = normalizeLocationIconKey(
        typeof body.iconKey === 'string' ? body.iconKey : undefined,
        fullPath
      );
      const description = String(body.description || '').trim().slice(0, 300);

      const newDoc: FirestoreAssetLocationDoc = {
        id,
        name: name.slice(0, 100),
        parentId,
        fullPath,
        iconKey,
        description,
        createdAt: ts,
        updatedAt: ts,
      };
      await fsCreateDoc('asset_locations', `aloc_${id}`, newDoc);

      await writeActivityLog({
        user: admin,
        actionType: 'CREATE',
        module: 'Lokasi Asset',
        objectName: fullPath,
        objectId: id,
        description: `Menambahkan lokasi aset baru "${fullPath}".`,
      });

      const allLocations = await resolveAssetLocations([...locDocs, newDoc], assetsDocs, false);
      const created = allLocations.find((l) => l.id === id) || {
        ...newDoc,
        parentName: null,
        assetCount: 0,
        totalAssetCount: 0,
      };
      return { data: created, locations: allLocations } as unknown as T;
    }

    if (path.match(/^\/api\/assets\/locations\/\d+$/) && method === 'PUT') {
      const admin = requireAdminUser();
      const id = Number(path.split('/')[4]);
      const [locDocs, assetsDocs] = await Promise.all([
        fsListAll<FirestoreAssetLocationDoc>('asset_locations'),
        fsListAll<FirestoreAssetDoc>('assets'),
      ]);

      const existing = locDocs.find((l) => l.id === id);
      if (!existing) throw new ApiError('Lokasi tidak ditemukan.', 404);

      const name = String(body.name ?? existing.name).trim();
      if (name.length < 2) {
        throw new ApiError('Nama lokasi minimal 2 karakter.', 400);
      }

      const parentId =
        typeof body.parentLocation === 'string'
          ? await resolveOrCreateParentLocationId(body.parentLocation, 0, locDocs, id)
          : body.parentId !== undefined
          ? Math.max(0, Number(body.parentId) || 0)
          : existing.parentId;
      if (parentId === id) {
        throw new ApiError('Lokasi tidak dapat menjadi induk bagi dirinya sendiri.', 400);
      }

      if (parentId > 0) {
        const parentDoc = locDocs.find((l) => l.id === parentId);
        if (!parentDoc) throw new ApiError('Parent lokasi tidak ditemukan.', 400);

        // Check circular reference
        let cursor: FirestoreAssetLocationDoc | undefined = parentDoc;
        const visited = new Set<number>([id]);
        while (cursor && cursor.parentId > 0) {
          if (visited.has(cursor.parentId)) {
            throw new ApiError('Hirarki lokasi melingkar tidak diizinkan.', 400);
          }
          visited.add(cursor.parentId);
          const nextParentId: number = cursor.parentId;
          cursor = locDocs.find((x) => x.id === nextParentId);
        }
      }

      const fullPath = buildHierarchicalLocationPath(name, parentId, locDocs, id).slice(0, 200);
      const iconKey = normalizeLocationIconKey(
        typeof body.iconKey === 'string' ? body.iconKey : existing.iconKey,
        fullPath
      );
      const description = String(
        body.description !== undefined ? body.description : existing.description || ''
      )
        .trim()
        .slice(0, 300);
      const updatedAt = nowIso();

      const oldFullPath = existing.fullPath || existing.name;
      const updatedDoc: FirestoreAssetLocationDoc = {
        ...existing,
        name: name.slice(0, 100),
        parentId,
        fullPath,
        iconKey,
        description,
        updatedAt,
      };

      await fsUpdateDoc('asset_locations', `aloc_${id}`, {
        name: updatedDoc.name,
        parentId: updatedDoc.parentId,
        fullPath: updatedDoc.fullPath,
        iconKey: updatedDoc.iconKey,
        description: updatedDoc.description,
        updatedAt,
      });

      const nextLocDocs = locDocs.map((l) => (l.id === id ? updatedDoc : l));

      // Also update fullPath of any child locations and assets matching the old path
      for (const l of nextLocDocs) {
        if (l.id !== id) {
          const recomputed = buildHierarchicalLocationPath(l.name, l.parentId, nextLocDocs, l.id).slice(
            0,
            200
          );
          if (recomputed !== l.fullPath) {
            l.fullPath = recomputed;
            l.updatedAt = updatedAt;
            await fsUpdateDoc('asset_locations', `aloc_${l.id}`, {
              fullPath: recomputed,
              updatedAt,
            });
          }
        }
      }

      if (oldFullPath.toLowerCase() !== fullPath.toLowerCase()) {
        for (const a of assetsDocs) {
          if (
            (a.location || '').trim().toLowerCase() === oldFullPath.trim().toLowerCase() ||
            (existing.parentId === 0 &&
              (a.location || '').trim().toLowerCase() === existing.name.trim().toLowerCase())
          ) {
            a.location = fullPath;
            await fsUpdateDoc('assets', `ast_${a.id}`, {
              location: fullPath,
              updatedAt,
            });
          }
        }
      }

      await writeActivityLog({
        user: admin,
        actionType: 'UPDATE',
        module: 'Lokasi Asset',
        objectName: fullPath,
        objectId: id,
        description: `Memperbarui lokasi aset "${oldFullPath}" menjadi "${fullPath}".`,
      });

      const allLocations = await resolveAssetLocations(nextLocDocs, assetsDocs, false);
      const updated = allLocations.find((l) => l.id === id);
      return { data: updated, locations: allLocations } as unknown as T;
    }

    if (path.match(/^\/api\/assets\/locations\/\d+$/) && method === 'DELETE') {
      const admin = requireAdminUser();
      const id = Number(path.split('/')[4]);
      const [locDocs, assetsDocs] = await Promise.all([
        fsListAll<FirestoreAssetLocationDoc>('asset_locations'),
        fsListAll<FirestoreAssetDoc>('assets'),
      ]);

      const existing = locDocs.find((l) => l.id === id);
      if (!existing) throw new ApiError('Lokasi tidak ditemukan.', 404);

      if (locDocs.some((l) => l.parentId === id)) {
        throw new ApiError(
          'Lokasi ini memiliki sub-lokasi (child). Hapus atau pindahkan sub-lokasi terlebih dahulu.',
          400
        );
      }

      const resolved = await resolveAssetLocations(locDocs, assetsDocs, false);
      const targetLoc = resolved.find((l) => l.id === id);
      if (targetLoc && targetLoc.totalAssetCount > 0) {
        throw new ApiError(
          `Lokasi "${existing.fullPath}" masih digunakan oleh ${targetLoc.totalAssetCount} asset. Pindahkan asset terlebih dahulu.`,
          400
        );
      }

      await fsDeleteDoc('asset_locations', `aloc_${id}`);
      await writeActivityLog({
        user: admin,
        actionType: 'DELETE',
        module: 'Lokasi Asset',
        objectName: existing.fullPath,
        objectId: id,
        description: `Menghapus lokasi aset "${existing.fullPath}".`,
      });

      return { ok: true } as unknown as T;
    }

    if (path === '/api/assets' && method === 'GET') {
      requireAuthenticated();
      const [assetsDocs, historiesDocs, locDocs, settings] = await Promise.all([
        fsListAll<FirestoreAssetDoc>('assets'),
        fsListAll<FirestoreAssetHistoryDoc>('asset_histories'),
        fsListAll<FirestoreAssetLocationDoc>('asset_locations'),
        readAssetSettingsFromFirestore(),
      ]);

      const assetLocations = await resolveAssetLocations(locDocs, assetsDocs, true);

      const histCountMap = new Map<number, number>();
      for (const h of historiesDocs) {
        histCountMap.set(h.assetId, (histCountMap.get(h.assetId) || 0) + 1);
      }

      const includeArchived = String(q.includeArchived) === 'true';
      const search = String(q.search || '').trim().toLowerCase();
      const categoryId = Number(q.categoryId) || 0;
      const assetStatus = String(q.assetStatus || '').trim();
      const location = String(q.location || '').trim();
      const sortBy = String(q.sortBy || 'code');
      const sortOrder = String(q.sortOrder || 'asc') === 'desc' ? -1 : 1;

      const allActiveMapped = assetsDocs
        .filter((a) => !a.isArchived)
        .map((a) => mapFixedAssetDoc(a, settings, histCountMap.get(a.id) || 0));

      const assetById = new Map<number, FirestoreAssetDoc>();
      for (const a of assetsDocs) {
        assetById.set(a.id, a);
      }

      const locationHistories: AssetLocationHistoryRecord[] = historiesDocs
        .filter(
          (h) =>
            h.actionType === 'PINDAH_LOKASI' ||
            h.actionType === 'DRAFT_PINDAH_LOKASI' ||
            parseLocationTransferSummary(h.summary) !== null
        )
        .sort((a, b) => b.id - a.id)
        .map((h) => {
          const parsed = parseLocationTransferSummary(h.summary);
          const assetDoc = assetById.get(h.assetId);
          const status: 'DRAFT' | 'APPROVED' =
            h.actionType === 'DRAFT_PINDAH_LOKASI' || parsed?.status === 'DRAFT'
              ? 'DRAFT'
              : 'APPROVED';
          return {
            id: h.id,
            assetId: h.assetId,
            assetCode: assetDoc?.code || `AST-${String(h.assetId).padStart(4, '0')}`,
            assetName: assetDoc?.name || 'Asset',
            categoryName: assetDoc?.categoryName || '-',
            previousLocation: parsed?.previousLocation || '-',
            newLocation: parsed?.newLocation || assetDoc?.location || '-',
            notes: parsed?.notes || '',
            status,
            changedByName: h.changedByName,
            createdAt: h.createdAt,
          };
        });

      const summary = summarizeFixedAssets(allActiveMapped);
      const locationSet = new Set<string>();
      for (const loc of assetLocations) {
        if (loc.fullPath) locationSet.add(loc.fullPath);
      }
      for (const a of allActiveMapped) {
        if (a.location) locationSet.add(a.location);
      }
      const locations = Array.from(locationSet).sort((a, b) => a.localeCompare(b, 'id'));

      let list = assetsDocs
        .filter((a) => (includeArchived ? true : !a.isArchived))
        .map((a) => mapFixedAssetDoc(a, settings, histCountMap.get(a.id) || 0));

      if (search) {
        list = list.filter(
          (a) =>
            a.code.toLowerCase().includes(search) ||
            a.name.toLowerCase().includes(search) ||
            a.specification.toLowerCase().includes(search) ||
            a.location.toLowerCase().includes(search) ||
            a.categoryName.toLowerCase().includes(search) ||
            a.purchaseSource.toLowerCase().includes(search) ||
            a.warrantyPeriod.toLowerCase().includes(search)
        );
      }
      if (categoryId > 0) list = list.filter((a) => a.categoryId === categoryId);
      if (assetStatus) list = list.filter((a) => a.assetStatus === assetStatus);
      if (location) list = list.filter((a) => a.location === location);

      list.sort((a, b) => {
        if (sortBy === 'purchasePrice') return (a.purchasePrice - b.purchasePrice) * sortOrder;
        if (sortBy === 'currentBookValue') return (a.currentBookValue - b.currentBookValue) * sortOrder;
        if (sortBy === 'purchaseDate') return a.purchaseDate.localeCompare(b.purchaseDate) * sortOrder;
        if (sortBy === 'name') return a.name.localeCompare(b.name, 'id') * sortOrder;
        return a.code.localeCompare(b.code, 'id') * sortOrder;
      });

      const paged = paginate(list, Number(q.page) || 1, Number(q.pageSize) || 10);
      return {
        items: paged.data,
        data: paged.data,
        allActiveAssets: allActiveMapped,
        locationHistories,
        assetLocations,
        pagination: paged.pagination,
        meta: paged.meta,
        summary,
        locations,
        settings,
        nextCode: generateAutoCode(
          'AST',
          assetsDocs.map((a) => a.code)
        ),
      } as unknown as T;
    }

    if (path.match(/^\/api\/assets\/\d+$/) && method === 'GET') {
      requireAuthenticated();
      const id = Number(path.split('/')[3]);
      const [assetDoc, historiesDocs, settings] = await Promise.all([
        fsGetDoc<FirestoreAssetDoc>('assets', `ast_${id}`),
        fsListAll<FirestoreAssetHistoryDoc>('asset_histories'),
        readAssetSettingsFromFirestore(),
      ]);
      if (!assetDoc) throw new ApiError('Aset tetap tidak ditemukan.', 404);

      const histories: AssetHistoryRecord[] = historiesDocs
        .filter((h) => h.assetId === id)
        .sort((a, b) => b.id - a.id)
        .map((h) => ({
          id: h.id,
          assetId: h.assetId,
          actionType: h.actionType,
          summary: h.summary,
          changedByName: h.changedByName,
          createdAt: h.createdAt,
        }));

      return {
        asset: mapFixedAssetDoc(assetDoc, settings, histories.length),
        histories,
      } as unknown as T;
    }

    if (path === '/api/assets' && method === 'POST') {
      const admin = requireAdminUser();
      const [assetsDocs, assetCats, settings] = await Promise.all([
        fsListAll<FirestoreAssetDoc>('assets'),
        fsListAll<FirestoreAssetCategoryDoc>('asset_categories'),
        readAssetSettingsFromFirestore(),
      ]);

      const rawCode = String(body.code || '').trim().toUpperCase();
      const code = rawCode || generateAutoCode('AST', assetsDocs.map((a) => a.code));
      const name = String(body.name || '').trim();
      const categoryId = Number(body.categoryId);
      const rawSpec = String(body.specification ?? '').trim();
      const specification = (rawSpec || '-').slice(0, 600);
      const location = String(body.location || '').trim();
      const purchaseDate = String(body.purchaseDate || new Date().toISOString().slice(0, 10)).slice(0, 10);
      const purchasePrice = Math.max(0, Number(body.purchasePrice) || 0);
      const purchaseSource = (String(body.purchaseSource ?? '').trim() || '-').slice(0, 150);
      const warrantyPeriod = (String(body.warrantyPeriod ?? '').trim() || '-').slice(0, 100);

      if (name.length < 2) throw new ApiError('Nama aset minimal 2 karakter.', 400);
      if (location.length < 2) throw new ApiError('Lokasi aset wajib dipilih.', 400);

      const category = assetCats.find((c) => c.id === categoryId);
      if (!category) throw new ApiError('Kategori aset tidak ditemukan.', 400);

      if (assetsDocs.some((a) => a.code.toLowerCase() === code.toLowerCase())) {
        throw new ApiError(`Kode aset "${code}" sudah digunakan.`, 400);
      }

      const isLand = isLandCategoryName(category.name);
      const isDepreciable =
        body.isDepreciable !== undefined
          ? Boolean(body.isDepreciable)
          : isLand && settings.landNonDepreciableDefault
          ? false
          : category.defaultDepreciable;

      const parsedLife =
        body.usefulLifeYears === '' || body.usefulLifeYears === undefined || body.usefulLifeYears === null
          ? category.defaultUsefulLifeYears || 4
          : Math.max(0, Math.floor(Number(body.usefulLifeYears) || 0));
      const usefulLifeYears = isDepreciable ? Math.max(1, parsedLife || category.defaultUsefulLifeYears || 4) : 0;

      const parsedResidual =
        body.residualValue === '' || body.residualValue === undefined || body.residualValue === null
          ? 0
          : Math.max(0, Number(body.residualValue) || 0);
      const residualValue = isDepreciable
        ? Math.min(purchasePrice, parsedResidual)
        : purchasePrice;
      const depreciationMethod: DepreciationMethod =
        body.depreciationMethod === 'DECLINING_BALANCE' ? 'DECLINING_BALANCE' : settings.defaultMethod;

      const id = nextId(assetsDocs);
      const ts = nowIso();
      const newDoc: FirestoreAssetDoc = {
        id,
        code: code.slice(0, 50),
        name: name.slice(0, 160),
        categoryId: category.id,
        categoryName: category.name,
        specification,
        location: location.slice(0, 150),
        purchaseDate,
        purchasePrice,
        purchaseSource,
        warrantyPeriod,
        usefulLifeYears,
        residualValue,
        depreciationMethod,
        isDepreciable,
        isArchived: false,
        createdById: admin.id,
        createdByName: admin.fullName,
        createdAt: ts,
        updatedAt: ts,
      };

      await fsCreateDoc('assets', `ast_${id}`, newDoc);
      const created = mapFixedAssetDoc(newDoc, settings, 0);

      await writeActivityLog({
        user: admin,
        actionType: 'CREATE',
        module: 'Data Asset',
        objectName: created.name,
        objectId: created.code,
        description: `Mendaftarkan aset tetap baru "${created.name}" (${created.code}) di Cloud Firestore.`,
        newData: created as unknown as Record<string, unknown>,
      });

      return { data: created } as unknown as T;
    }

    if (path.match(/^\/api\/assets\/\d+$/) && method === 'PUT') {
      const admin = requireAdminUser();
      const id = Number(path.split('/')[3]);
      const [existingDoc, allAssets, assetCats, historiesDocs, settings] = await Promise.all([
        fsGetDoc<FirestoreAssetDoc>('assets', `ast_${id}`),
        fsListAll<FirestoreAssetDoc>('assets'),
        fsListAll<FirestoreAssetCategoryDoc>('asset_categories'),
        fsListAll<FirestoreAssetHistoryDoc>('asset_histories'),
        readAssetSettingsFromFirestore(),
      ]);
      if (!existingDoc) throw new ApiError('Aset tidak ditemukan.', 404);

      const code = String(body.code || existingDoc.code).trim().toUpperCase();
      const name = String(body.name || existingDoc.name).trim();
      const categoryId = Number(body.categoryId || existingDoc.categoryId);
      const rawSpec =
        body.specification !== undefined ? String(body.specification).trim() : existingDoc.specification;
      const specification = (rawSpec || '-').slice(0, 600);
      const location = String(body.location || existingDoc.location).trim();
      const purchaseDate = String(body.purchaseDate || existingDoc.purchaseDate).slice(0, 10);
      const purchasePrice = Math.max(0, Number(body.purchasePrice ?? existingDoc.purchasePrice));
      const purchaseSource = (
        String(
          body.purchaseSource !== undefined ? body.purchaseSource : existingDoc.purchaseSource || ''
        ).trim() || '-'
      ).slice(0, 150);
      const warrantyPeriod = (
        String(
          body.warrantyPeriod !== undefined ? body.warrantyPeriod : existingDoc.warrantyPeriod || ''
        ).trim() || '-'
      ).slice(0, 100);
      const isDepreciable =
        body.isDepreciable !== undefined ? Boolean(body.isDepreciable) : existingDoc.isDepreciable;
      const rawUsefulLife =
        body.usefulLifeYears === '' || body.usefulLifeYears === undefined || body.usefulLifeYears === null
          ? existingDoc.usefulLifeYears || 4
          : Number(body.usefulLifeYears);
      const usefulLifeYears = isDepreciable
        ? Math.max(1, Math.floor(rawUsefulLife || 4))
        : 0;
      const rawResidual =
        body.residualValue === '' || body.residualValue === undefined || body.residualValue === null
          ? 0
          : Number(body.residualValue);
      const residualValue = isDepreciable
        ? Math.min(purchasePrice, Math.max(0, rawResidual || 0))
        : purchasePrice;
      const depreciationMethod: DepreciationMethod =
        body.depreciationMethod === 'DECLINING_BALANCE'
          ? 'DECLINING_BALANCE'
          : body.depreciationMethod === 'STRAIGHT_LINE'
          ? 'STRAIGHT_LINE'
          : existingDoc.depreciationMethod;

      const category = assetCats.find((c) => c.id === categoryId);
      if (!category) throw new ApiError('Kategori aset tidak ditemukan.', 400);
      if (allAssets.some((a) => a.id !== id && a.code.toLowerCase() === code.toLowerCase())) {
        throw new ApiError(`Kode aset "${code}" sudah digunakan.`, 400);
      }

      const updatedAt = nowIso();
      const nextDoc: FirestoreAssetDoc = {
        ...existingDoc,
        code: code.slice(0, 50),
        name: name.slice(0, 160),
        categoryId: category.id,
        categoryName: category.name,
        specification,
        location: location.slice(0, 150),
        purchaseDate,
        purchasePrice,
        purchaseSource,
        warrantyPeriod,
        usefulLifeYears,
        residualValue,
        depreciationMethod,
        isDepreciable,
        updatedAt,
      };

      await fsUpdateDoc('assets', `ast_${id}`, {
        code: nextDoc.code,
        name: nextDoc.name,
        categoryId: nextDoc.categoryId,
        categoryName: nextDoc.categoryName,
        specification: nextDoc.specification,
        location: nextDoc.location,
        purchaseDate: nextDoc.purchaseDate,
        purchasePrice: nextDoc.purchasePrice,
        purchaseSource: nextDoc.purchaseSource,
        warrantyPeriod: nextDoc.warrantyPeriod,
        usefulLifeYears: nextDoc.usefulLifeYears,
        residualValue: nextDoc.residualValue,
        depreciationMethod: nextDoc.depreciationMethod,
        isDepreciable: nextDoc.isDepreciable,
        isArchived: nextDoc.isArchived,
        updatedAt,
      });

      const prevLocation = (existingDoc.location || '').trim();
      const nextLocation = (nextDoc.location || '').trim();
      const isLocationChanged = prevLocation.toLowerCase() !== nextLocation.toLowerCase();
      const transferNotes = String(body.locationNotes || '').trim();

      const histId = nextId(historiesDocs);
      const historyActionType = isLocationChanged ? 'PINDAH_LOKASI' : 'UPDATE';
      const historySummary = isLocationChanged
        ? formatLocationTransferSummary(prevLocation, nextLocation, transferNotes)
        : `Memperbarui informasi aset "${nextDoc.name}" (Lokasi: ${nextDoc.location}).`.slice(0, 500);

      await fsCreateDoc('asset_histories', `ah_${histId}`, {
        id: histId,
        assetId: id,
        actionType: historyActionType,
        summary: historySummary,
        changedById: admin.id,
        changedByName: admin.fullName,
        createdAt: updatedAt,
      });

      const updated = mapFixedAssetDoc(nextDoc, settings);
      await writeActivityLog({
        user: admin,
        actionType: isLocationChanged ? 'PINDAH_LOKASI' : 'UPDATE',
        module: 'Data Asset',
        objectName: updated.name,
        objectId: updated.code,
        description: isLocationChanged
          ? `${updated.name} (${updated.code}): ${historySummary}`
          : `Memperbarui data aset tetap "${updated.name}" (${updated.code}).`,
        previousData: isLocationChanged ? { location: prevLocation } : undefined,
        newData: isLocationChanged ? { location: nextLocation, notes: transferNotes } : undefined,
      });

      return { data: updated } as unknown as T;
    }

    if (path.match(/^\/api\/assets\/\d+\/move-location$/) && method === 'POST') {
      const admin = requireAdminUser();
      const id = Number(path.split('/')[3]);
      const [existingDoc, historiesDocs, settings] = await Promise.all([
        fsGetDoc<FirestoreAssetDoc>('assets', `ast_${id}`),
        fsListAll<FirestoreAssetHistoryDoc>('asset_histories'),
        readAssetSettingsFromFirestore(),
      ]);
      if (!existingDoc) throw new ApiError('Aset tidak ditemukan.', 404);

      const prevLocation = (existingDoc.location || '').trim();
      const newLocation = String(body.newLocation || '').trim().slice(0, 150);
      const notes = String(body.notes || '').trim().slice(0, 200);
      const isDraft = body.isDraft !== undefined ? Boolean(body.isDraft) : true;

      if (newLocation.length < 2) {
        throw new ApiError('Lokasi baru wajib diisi minimal 2 karakter.', 400);
      }
      if (prevLocation.toLowerCase() === newLocation.toLowerCase()) {
        throw new ApiError('Lokasi tujuan sama dengan lokasi saat ini.', 400);
      }

      const updatedAt = nowIso();
      if (!isDraft) {
        await fsUpdateDoc('assets', `ast_${id}`, {
          location: newLocation,
          updatedAt,
        });
      }

      const histId = nextId(historiesDocs);
      const summary = formatLocationTransferSummary(prevLocation, newLocation, notes, isDraft);
      await fsCreateDoc('asset_histories', `ah_${histId}`, {
        id: histId,
        assetId: id,
        actionType: isDraft ? 'DRAFT_PINDAH_LOKASI' : 'PINDAH_LOKASI',
        summary,
        changedById: admin.id,
        changedByName: admin.fullName,
        createdAt: updatedAt,
      });

      const updated = mapFixedAssetDoc(
        {
          ...existingDoc,
          location: isDraft ? existingDoc.location : newLocation,
          updatedAt: isDraft ? existingDoc.updatedAt : updatedAt,
        },
        settings,
        historiesDocs.filter((h) => h.assetId === id).length + 1
      );

      await writeActivityLog({
        user: admin,
        actionType: isDraft ? 'DRAFT_PINDAH_LOKASI' : 'PINDAH_LOKASI',
        module: 'Perpindahan Asset',
        objectName: updated.name,
        objectId: updated.code,
        description: `${updated.name} (${updated.code}): ${summary}`,
        previousData: { location: prevLocation },
        newData: { location: newLocation, notes, status: isDraft ? 'DRAFT' : 'APPROVED' },
      });

      return { data: updated } as unknown as T;
    }

    if (path.match(/^\/api\/assets\/movements\/\d+\/approve$/) && method === 'POST') {
      const admin = requireAdminUser();
      const histId = Number(path.split('/')[4]);
      const [histDoc, settings] = await Promise.all([
        fsGetDoc<FirestoreAssetHistoryDoc>('asset_histories', `ah_${histId}`),
        readAssetSettingsFromFirestore(),
      ]);
      if (!histDoc) throw new ApiError('Draft perpindahan tidak ditemukan.', 404);

      const parsed = parseLocationTransferSummary(histDoc.summary);
      if (!parsed) throw new ApiError('Data perpindahan tidak valid.', 400);

      const assetDoc = await fsGetDoc<FirestoreAssetDoc>('assets', `ast_${histDoc.assetId}`);
      if (!assetDoc) throw new ApiError('Aset tidak ditemukan.', 404);

      const updatedAt = nowIso();
      await fsUpdateDoc('assets', `ast_${assetDoc.id}`, {
        location: parsed.newLocation,
        updatedAt,
      });

      const approvedSummary = formatLocationTransferSummary(
        parsed.previousLocation,
        parsed.newLocation,
        parsed.notes,
        false
      );

      await fsDeleteDoc('asset_histories', `ah_${histId}`);
      await fsCreateDoc('asset_histories', `ah_${histId}`, {
        id: histId,
        assetId: assetDoc.id,
        actionType: 'PINDAH_LOKASI',
        summary: approvedSummary,
        changedById: admin.id,
        changedByName: admin.fullName,
        createdAt: updatedAt,
      });

      const updated = mapFixedAssetDoc(
        {
          ...assetDoc,
          location: parsed.newLocation,
          updatedAt,
        },
        settings
      );

      await writeActivityLog({
        user: admin,
        actionType: 'PINDAH_LOKASI',
        module: 'Perpindahan Asset',
        objectName: updated.name,
        objectId: updated.code,
        description: `Menyetujui perpindahan "${updated.name}" (${updated.code}) dari "${parsed.previousLocation}" ke "${parsed.newLocation}".`,
        previousData: { location: parsed.previousLocation },
        newData: { location: parsed.newLocation, notes: parsed.notes, status: 'APPROVED' },
      });

      return { data: updated } as unknown as T;
    }

    if (path.match(/^\/api\/assets\/movements\/\d+$/) && method === 'DELETE') {
      const admin = requireAdminUser();
      const histId = Number(path.split('/')[4]);
      const histDoc = await fsGetDoc<FirestoreAssetHistoryDoc>('asset_histories', `ah_${histId}`);
      if (!histDoc) throw new ApiError('Draft perpindahan tidak ditemukan.', 404);

      await fsDeleteDoc('asset_histories', `ah_${histId}`);
      await writeActivityLog({
        user: admin,
        actionType: 'DELETE',
        module: 'Perpindahan Asset',
        objectName: `Perpindahan #${histId}`,
        objectId: histId,
        description: `Membatalkan draft perpindahan lokasi barang (#${histId}).`,
      });
      return { ok: true } as unknown as T;
    }

    if (path.match(/^\/api\/assets\/\d+\/(archive|restore)$/) && method === 'POST') {
      const admin = requireAdminUser();
      const parts = path.split('/');
      const id = Number(parts[3]);
      const isArchived = parts[4] === 'archive';
      const [existingDoc, historiesDocs, settings] = await Promise.all([
        fsGetDoc<FirestoreAssetDoc>('assets', `ast_${id}`),
        fsListAll<FirestoreAssetHistoryDoc>('asset_histories'),
        readAssetSettingsFromFirestore(),
      ]);
      if (!existingDoc) throw new ApiError('Aset tidak ditemukan.', 404);

      const updatedAt = nowIso();
      await fsUpdateDoc('assets', `ast_${id}`, { isArchived, updatedAt });

      const histId = nextId(historiesDocs);
      await fsCreateDoc('asset_histories', `ah_${histId}`, {
        id: histId,
        assetId: id,
        actionType: isArchived ? 'ARCHIVE' : 'RESTORE',
        summary: `${isArchived ? 'Mengarsipkan' : 'Memulihkan'} aset "${existingDoc.name}".`,
        changedById: admin.id,
        changedByName: admin.fullName,
        createdAt: updatedAt,
      });

      const updated = mapFixedAssetDoc({ ...existingDoc, isArchived, updatedAt }, settings);
      await writeActivityLog({
        user: admin,
        actionType: isArchived ? 'ARCHIVE' : 'RESTORE',
        module: 'Inventori Aset',
        objectName: updated.name,
        objectId: updated.code,
        description: `${isArchived ? 'Mengarsipkan' : 'Memulihkan'} aset tetap "${updated.name}" (${updated.code}).`,
      });

      return { data: updated } as unknown as T;
    }

    if (path.match(/^\/api\/assets\/\d+$/) && method === 'DELETE') {
      const admin = requireAdminUser();
      const id = Number(path.split('/')[3]);
      const [existingDoc, historiesDocs] = await Promise.all([
        fsGetDoc<FirestoreAssetDoc>('assets', `ast_${id}`),
        fsListAll<FirestoreAssetHistoryDoc>('asset_histories'),
      ]);
      if (!existingDoc) throw new ApiError('Aset tidak ditemukan.', 404);

      const relatedHistories = historiesDocs.filter((h) => h.assetId === id);
      for (const h of relatedHistories) {
        await fsDeleteDoc('asset_histories', `ah_${h.id}`);
      }

      await fsDeleteDoc('assets', `ast_${id}`);
      await writeActivityLog({
        user: admin,
        actionType: 'DELETE',
        module: 'Data Asset',
        objectName: existingDoc.name,
        objectId: existingDoc.code,
        description: `Menghapus permanen aset tetap "${existingDoc.name}" (${existingDoc.code}).`,
      });

      return { ok: true } as unknown as T;
    }

    throw new ApiError(`Endpoint tidak dikenali: ${method} ${path}`, 404);
  } catch (err) {
    if (err instanceof ApiError) {
      throw err;
    }
    const rawMsg = err instanceof Error ? err.message : String(err);
    throw new ApiError(rawMsg, 500);
  }
}

export const CLOUDINARY_CLOUD_NAME = 'otd6cacb';
export const CLOUDINARY_UPLOAD_PRESET = 'struk_inventaris';
export const CLOUDINARY_UPLOAD_ENDPOINT =
  'https://api.cloudinary.com/v1_1/otd6cacb/image/upload';

export interface CloudinaryUploadResult {
  secureUrl: string;
  originalName: string;
  mimeType: string;
}

export async function uploadReceiptToCloudinary(file: File): Promise<CloudinaryUploadResult> {
  if (!file) {
    throw new ApiError('File foto struk belum dipilih.', 400);
  }

  const lowerName = file.name.toLowerCase();
  const isImage =
    file.type.startsWith('image/') ||
    lowerName.endsWith('.jpg') ||
    lowerName.endsWith('.jpeg') ||
    lowerName.endsWith('.png') ||
    lowerName.endsWith('.webp');

  if (!isImage) {
    throw new ApiError(
      'Format file tidak didukung. Harap pilih file gambar foto struk (JPG, JPEG, PNG, atau WEBP).',
      400
    );
  }

  const maxBytes = 10 * 1024 * 1024;
  if (file.size <= 0) {
    throw new ApiError('File foto struk kosong atau rusak.', 400);
  }
  if (file.size > maxBytes) {
    throw new ApiError('Ukuran file foto struk melebihi batas maksimal 10 MB.', 400);
  }

  const formData = new FormData();
  formData.append('file', file);
  formData.append('upload_preset', CLOUDINARY_UPLOAD_PRESET);

  let response: Response;
  try {
    response = await fetch(CLOUDINARY_UPLOAD_ENDPOINT, {
      method: 'POST',
      body: formData,
    });
  } catch (networkErr) {
    const detail = networkErr instanceof Error ? networkErr.message : String(networkErr);
    throw new ApiError(
      `Gagal menghubungi server Cloudinary (${CLOUDINARY_UPLOAD_ENDPOINT}): ${detail}`,
      502
    );
  }

  let payload: Record<string, unknown> = {};
  try {
    payload = (await response.json()) as Record<string, unknown>;
  } catch {
    throw new ApiError(
      `Respons tidak valid dari Cloudinary (HTTP ${response.status}).`,
      response.status || 502
    );
  }

  if (!response.ok) {
    const errObj = payload.error as Record<string, unknown> | undefined;
    const cloudinaryMsg =
      errObj && typeof errObj.message === 'string'
        ? errObj.message
        : `HTTP ${response.status}`;
    throw new ApiError(
      `Upload struk ke Cloudinary gagal: ${cloudinaryMsg}. Pastikan preset "${CLOUDINARY_UPLOAD_PRESET}" pada cloud "${CLOUDINARY_CLOUD_NAME}" berstatus Unsigned.`,
      response.status || 400
    );
  }

  const secureUrl =
    typeof payload.secure_url === 'string' ? payload.secure_url.trim() : '';
  if (!secureUrl) {
    throw new ApiError(
      'Upload ke Cloudinary selesai tetapi properti secure_url tidak ditemukan pada respons JSON.',
      502
    );
  }

  return {
    secureUrl: secureUrl.slice(0, 2000),
    originalName: file.name.slice(0, 160),
    mimeType: (file.type || 'image/jpeg').slice(0, 60),
  };
}

export async function uploadPurchaseReceipt<T>(purchaseId: number, file: File): Promise<T> {
  const admin = requireAdminUser();
  const purDoc = await fsGetDoc<FirestorePurchaseDoc>('purchases', `pur_${purchaseId}`);
  if (!purDoc) throw new ApiError('Transaksi belanja tidak ditemukan.', 404);

  const uploaded = await uploadReceiptToCloudinary(file);
  const updatedAt = nowIso();

  await fsUpdateDoc('purchases', `pur_${purchaseId}`, {
    strukUrl: uploaded.secureUrl,
    receiptUrl: uploaded.secureUrl,
    receiptOriginalName: uploaded.originalName,
    receiptMime: uploaded.mimeType,
    updatedAt,
  });

  await writeActivityLog({
    user: admin,
    actionType: 'UPLOAD_RECEIPT',
    module: 'Belanja Bulanan',
    objectName: purDoc.purchaseNumber,
    objectId: purchaseId,
    description: `Mengunggah foto struk "${uploaded.originalName}" ke Cloudinary dan menyimpan strukUrl pada belanja ${purDoc.purchaseNumber} di Cloud Firestore.`,
  });

  const updated = mapPurchaseDoc({
    ...purDoc,
    strukUrl: uploaded.secureUrl,
    receiptUrl: uploaded.secureUrl,
    receiptOriginalName: uploaded.originalName,
    receiptMime: uploaded.mimeType,
    updatedAt,
  });

  return { data: updated } as unknown as T;
}

export async function fetchReceiptBlob(purchaseId: number): Promise<{ blob: Blob; mime: string }> {
  requireAuthenticated();
  const purDoc = await fsGetDoc<FirestorePurchaseDoc>('purchases', `pur_${purchaseId}`);
  const targetUrl = purDoc?.strukUrl || purDoc?.receiptUrl;
  if (!purDoc || !targetUrl) {
    throw new ApiError('Bukti struk tidak tersedia untuk transaksi ini.', 404);
  }

  const res = await fetch(targetUrl);
  const blob = await res.blob();
  return {
    blob,
    mime: purDoc.receiptMime || blob.type || 'image/jpeg',
  };
}
