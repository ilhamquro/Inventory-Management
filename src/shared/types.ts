export type UserRole = 'ADMIN' | 'USER';
export type AccountStatus = 'ACTIVE' | 'INACTIVE';
export type StockStatus = 'Healthy' | 'Warning' | 'Out of Stock';
export type PurchaseStatus = 'Draft' | 'Confirmed' | 'Cancelled';
export type TransactionType = 'IN' | 'OUT';
export type TransactionSource = 'Manual' | 'Belanja Bulanan' | 'Penyesuaian';
export type ItemType = 'Barang Habis Pakai' | 'Barang Lama Pakai';

export interface AuthUser {
  id: number;
  fullName: string;
  username: string;
  email: string;
  role: UserRole;
  status: AccountStatus;
  createdAt: string;
  updatedAt: string;
}

export interface Category {
  id: number;
  name: string;
  description: string | null;
  itemCount?: number;
  createdAt: string;
}

export interface InventoryItem {
  id: number;
  code: string;
  name: string;
  categoryId: number;
  categoryName: string;
  itemType: ItemType;
  unit: string;
  currentStock: number;
  minimumStock: number;
  description: string | null;
  isArchived: boolean;
  stockStatus: StockStatus;
  transactionCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface StockTransaction {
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
  purchaseId: number | null;
  purchaseNumber: string | null;
  createdById: number;
  createdByName: string;
  createdAt: string;
}

export interface PurchaseItem {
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

export interface Purchase {
  id: number;
  purchaseNumber: string;
  purchaseDate: string;
  supplierName: string;
  description: string | null;
  totalAmount: number;
  itemCount: number;
  totalQuantity: number;
  strukUrl: string | null;
  receiptUrl: string | null;
  receiptFilename: string | null;
  receiptOriginalName: string | null;
  receiptMime: string | null;
  status: PurchaseStatus;
  stockInGenerated: boolean;
  reversedAt: string | null;
  reversalReason: string | null;
  createdById: number;
  createdByName: string;
  confirmedByName: string | null;
  createdAt: string;
  updatedAt: string;
  items?: PurchaseItem[];
  linkedTransactions?: StockTransaction[];
}

export interface ActivityLog {
  id: number;
  userId: number;
  userName: string;
  actionType: string;
  module: string;
  objectName: string;
  objectId: string | null;
  description: string;
  previousData: Record<string, unknown> | null;
  newData: Record<string, unknown> | null;
  createdAt: string;
}

export interface AppSettings {
  companyName: string;
  defaultMinimumStock?: number;
  currency: string;
  lowStockAlertEnabled: boolean;
  receiptMaxSizeMb: number;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface MonthlyRecapEntry {
  month: string;
  label: string;
  FullMonthLabel: string;
  stockIn: number;
  stockInTransactionCount: number;
  stockOut: number;
  stockOutTransactionCount: number;
  purchaseTotalAmount: number;
  purchaseCount: number;
}

export interface DashboardSummary {
  cards: {
    totalItemTypes: number;
    totalStockOverall: number;
    healthyStockCount?: number;
    lowStockCount: number;
    outOfStockCount: number;
    totalStockIn: number;
    totalStockOut: number;
    totalPurchaseAmount?: number;
    confirmedPurchaseCount?: number;
    totalFixedAssets?: number;
  };
  monthlyMovements: Array<{
    month: string;
    label: string;
    stockIn: number;
    stockOut: number;
    purchaseTotalAmount?: number;
    purchaseCount?: number;
  }>;
  monthlyRecaps?: MonthlyRecapEntry[];
  categoryDistribution: Array<{
    categoryName: string;
    itemCount: number;
    totalStock: number;
  }>;
  lowStockItems: InventoryItem[];
  allItemsStatus?: InventoryItem[];
  recentActivities: ActivityLog[];
  recentTransactions: StockTransaction[];
}

// ============================================================================
// FIXED ASSET MANAGEMENT ("INVENTORI ASET")
// ============================================================================
export type DepreciationMethod = 'STRAIGHT_LINE' | 'DECLINING_BALANCE';
export type DepreciationTimeBasis = 'MONTHLY' | 'DAILY';
export type AssetStatus = 'Dalam Penyusutan' | 'Selesai' | 'Tidak Disusutkan';

export interface AssetCategory {
  id: number;
  name: string;
  defaultDepreciable: boolean;
  defaultUsefulLifeYears: number;
  description: string | null;
  assetCount?: number;
  createdAt: string;
}

export type LocationIconKey =
  | 'building'
  | 'office'
  | 'meeting'
  | 'parking'
  | 'park'
  | 'warehouse'
  | 'server'
  | 'room';

export interface AssetLocation {
  id: number;
  name: string;
  parentId: number;
  parentName?: string | null;
  fullPath: string;
  iconKey: LocationIconKey;
  description: string;
  assetCount: number;
  totalAssetCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface AssetDepreciationResult {
  isDepreciable: boolean;
  depreciationMethod: DepreciationMethod;
  timeBasis: DepreciationTimeBasis;
  depreciationEndDate: string | null;
  depreciableBase: number;
  annualDepreciation: number;
  monthlyDepreciation: number;
  elapsedYears: number;
  elapsedMonths: number;
  totalMonths: number;
  elapsedDays: number;
  totalDays: number;
  accumulatedDepreciation: number;
  depreciationPercentage: number;
  currentBookValue: number;
  assetStatus: AssetStatus;
}

export interface FixedAsset {
  id: number;
  code: string;
  name: string;
  categoryId: number;
  categoryName: string;
  specification: string;
  location: string;
  purchaseDate: string;
  purchasePrice: number;
  purchaseSource: string;
  warrantyPeriod: string;
  usefulLifeYears: number;
  residualValue: number;
  depreciationMethod: DepreciationMethod;
  isDepreciable: boolean;
  isArchived: boolean;
  depreciationEndDate: string | null;
  annualDepreciation: number;
  monthlyDepreciation: number;
  accumulatedDepreciation: number;
  depreciationPercentage: number;
  assetStatus: AssetStatus;
  currentBookValue: number;
  elapsedMonths: number;
  totalMonths: number;
  historyCount?: number;
  createdAt: string;
  updatedAt: string;
}

export interface AssetHistoryRecord {
  id: number;
  assetId: number;
  actionType: string;
  summary: string;
  changedByName: string;
  createdAt: string;
}

export interface AssetLocationHistoryRecord {
  id: number;
  assetId: number;
  assetCode: string;
  assetName: string;
  categoryName: string;
  previousLocation: string;
  newLocation: string;
  notes: string;
  status: 'DRAFT' | 'APPROVED';
  changedByName: string;
  createdAt: string;
}

export interface AssetDepreciationSettings {
  defaultMethod: DepreciationMethod;
  timeBasis: DepreciationTimeBasis;
  landNonDepreciableDefault: boolean;
  defaultResidualPercentage: number;
}

export interface AssetSummaryCards {
  totalAssets: number;
  totalPurchaseValue: number;
  totalCurrentBookValue: number;
  totalAccumulatedDepreciation: number;
  underDepreciationCount: number;
  fullyDepreciatedCount: number;
  nonDepreciableCount: number;
}

export interface AssetReportBundle {
  summary: AssetSummaryCards;
  assets: FixedAsset[];
  byCategory: Array<{
    categoryName: string;
    assetCount: number;
    totalPurchasePrice: number;
    totalAccumulatedDepreciation: number;
    totalBookValue: number;
  }>;
  byLocation: Array<{
    location: string;
    assetCount: number;
    totalPurchasePrice: number;
    totalAccumulatedDepreciation: number;
    totalBookValue: number;
  }>;
  byStatus: Array<{
    status: AssetStatus;
    assetCount: number;
    totalPurchasePrice: number;
    totalAccumulatedDepreciation: number;
    totalBookValue: number;
  }>;
}

