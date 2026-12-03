import crypto from 'node:crypto';
import type Database from 'better-sqlite3';
import {
  calculatePurchaseItemSubtotal,
  calculatePurchaseTotal,
  calculateStockIn,
  calculateStockOut,
  getStockStatus,
} from '../shared/inventoryRules.ts';
import type {
  ActivityLog,
  AppSettings,
  AuthUser,
  Category,
  DashboardSummary,
  InventoryItem,
  PaginationMeta,
  Purchase,
  PurchaseItem,
  StockTransaction,
  UserRole,
} from '../shared/types.ts';
import { hashPassword, mapUserRow } from './auth.ts';

export class ServiceError extends Error {
  statusCode: number;
  code?: string;

  constructor(message: string, statusCode = 400, code?: string) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
  }
}

function generateCode(prefix: string): string {
  const now = new Date();
  const yyyymm = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}`;
  const rand = crypto.randomBytes(3).toString('hex').toUpperCase();
  return `${prefix}-${yyyymm}-${rand}`;
}

export function recordActivity(
  db: Database.Database,
  params: {
    user: { id: number; fullName: string };
    actionType: string;
    module: string;
    objectName: string;
    objectId?: string | number | null;
    description: string;
    previousData?: Record<string, unknown> | null;
    newData?: Record<string, unknown> | null;
  }
) {
  db.prepare(`
    INSERT INTO activity_logs (
      user_id, user_name, action_type, module, object_name, object_id,
      description, previous_data, new_data
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    params.user.id,
    params.user.fullName,
    params.actionType,
    params.module,
    params.objectName,
    params.objectId !== undefined && params.objectId !== null ? String(params.objectId) : null,
    params.description,
    params.previousData ? JSON.stringify(params.previousData) : null,
    params.newData ? JSON.stringify(params.newData) : null
  );
}

function mapItemRow(row: Record<string, unknown>): InventoryItem {
  const currentStock = Number(row.current_stock);
  const minimumStock = Number(row.minimum_stock);
  return {
    id: Number(row.id),
    code: String(row.code),
    name: String(row.name),
    categoryId: Number(row.category_id),
    categoryName: String(row.category_name),
    unit: String(row.unit),
    currentStock,
    minimumStock,
    location: String(row.location),
    description: row.description ? String(row.description) : null,
    isArchived: Boolean(row.is_archived),
    stockStatus: getStockStatus(currentStock, minimumStock),
    transactionCount:
      row.transaction_count !== undefined ? Number(row.transaction_count) : undefined,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

function mapTransactionRow(row: Record<string, unknown>): StockTransaction {
  return {
    id: Number(row.id),
    transactionCode: String(row.transaction_code),
    itemId: Number(row.item_id),
    itemCode: String(row.item_code),
    itemName: String(row.item_name),
    itemUnit: String(row.item_unit),
    categoryName: String(row.category_name),
    type: row.type as 'IN' | 'OUT',
    quantity: Number(row.quantity),
    stockBefore: Number(row.stock_before),
    stockAfter: Number(row.stock_after),
    transactionDate: String(row.transaction_date),
    source: row.source as StockTransaction['source'],
    description: String(row.purpose_or_description || ''),
    purchaseId: row.purchase_id ? Number(row.purchase_id) : null,
    purchaseNumber: row.purchase_number ? String(row.purchase_number) : null,
    createdById: Number(row.created_by),
    createdByName: String(row.created_by_name),
    createdAt: String(row.created_at),
  };
}

function mapActivityRow(row: Record<string, unknown>): ActivityLog {
  const parseJson = (val: unknown) => {
    if (!val || typeof val !== 'string') return null;
    try {
      return JSON.parse(val) as Record<string, unknown>;
    } catch {
      return null;
    }
  };
  return {
    id: Number(row.id),
    userId: Number(row.user_id),
    userName: String(row.user_name),
    actionType: String(row.action_type),
    module: String(row.module),
    objectName: String(row.object_name),
    objectId: row.object_id ? String(row.object_id) : null,
    description: String(row.description),
    previousData: parseJson(row.previous_data),
    newData: parseJson(row.new_data),
    createdAt: String(row.created_at),
  };
}

function mapPurchaseRow(row: Record<string, unknown>): Purchase {
  return {
    id: Number(row.id),
    purchaseNumber: String(row.purchase_number),
    purchaseDate: String(row.purchase_date),
    supplierName: String(row.supplier_name),
    description: row.description ? String(row.description) : null,
    totalAmount: Number(row.total_amount),
    itemCount: Number(row.item_count || 0),
    totalQuantity: Number(row.total_quantity || 0),
    receiptFilename: row.receipt_filename ? String(row.receipt_filename) : null,
    receiptOriginalName: row.receipt_original_name ? String(row.receipt_original_name) : null,
    receiptMime: row.receipt_mime ? String(row.receipt_mime) : null,
    status: row.status as Purchase['status'],
    stockInGenerated: Boolean(row.stock_in_generated),
    reversedAt: row.reversed_at ? String(row.reversed_at) : null,
    reversalReason: row.reversal_reason ? String(row.reversal_reason) : null,
    createdById: Number(row.created_by),
    createdByName: String(row.created_by_name),
    confirmedByName: row.confirmed_by_name ? String(row.confirmed_by_name) : null,
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

// ============================================================================
// DASHBOARD & ALERTS
// ============================================================================
export function getDashboardSummary(db: Database.Database): DashboardSummary {
  const itemAgg = db
    .prepare(`
      SELECT
        COUNT(*) AS total_item_types,
        COALESCE(SUM(current_stock), 0) AS total_stock_overall,
        COALESCE(SUM(CASE WHEN current_stock > minimum_stock THEN 1 ELSE 0 END), 0) AS healthy_stock_count,
        COALESCE(SUM(CASE WHEN current_stock > 0 AND current_stock <= minimum_stock THEN 1 ELSE 0 END), 0) AS low_stock_count,
        COALESCE(SUM(CASE WHEN current_stock = 0 THEN 1 ELSE 0 END), 0) AS out_of_stock_count
      FROM items
      WHERE is_archived = 0
    `)
    .get() as Record<string, number>;

  const txAgg = db
    .prepare(`
      SELECT
        COALESCE(SUM(CASE WHEN type = 'IN' THEN quantity ELSE 0 END), 0) AS total_stock_in,
        COALESCE(SUM(CASE WHEN type = 'OUT' THEN quantity ELSE 0 END), 0) AS total_stock_out
      FROM stock_transactions
    `)
    .get() as Record<string, number>;

  const purchaseAgg = db
    .prepare(`
      SELECT
        COUNT(*) AS confirmed_purchase_count,
        COALESCE(SUM(total_amount), 0) AS total_purchase_amount
      FROM purchases
      WHERE status = 'Confirmed'
    `)
    .get() as Record<string, number>;

  let totalFixedAssets = 0;
  try {
    const assetRow = db
      .prepare('SELECT COUNT(*) AS cnt FROM assets WHERE is_archived = 0')
      .get() as { cnt: number } | undefined;
    totalFixedAssets = Number(assetRow?.cnt || 0);
  } catch {
    totalFixedAssets = 0;
  }

  // Build last 6 months series dynamically from DB
  const monthRows = db
    .prepare(`
      SELECT
        substr(transaction_date, 1, 7) AS month,
        COALESCE(SUM(CASE WHEN type = 'IN' THEN quantity ELSE 0 END), 0) AS stock_in,
        COALESCE(SUM(CASE WHEN type = 'OUT' THEN quantity ELSE 0 END), 0) AS stock_out
      FROM stock_transactions
      GROUP BY substr(transaction_date, 1, 7)
      ORDER BY month DESC
      LIMIT 6
    `)
    .all() as Array<{ month: string; stock_in: number; stock_out: number }>;

  const monthNames = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const monthlyMovements = monthRows.reverse().map((r) => {
    const [yr, mo] = r.month.split('-');
    const label = `${monthNames[Math.max(0, Number(mo) - 1)] || mo} ${yr}`;
    return {
      month: r.month,
      label,
      stockIn: Number(r.stock_in),
      stockOut: Number(r.stock_out),
    };
  });

  const categoryDistribution = (
    db
      .prepare(`
        SELECT c.name AS category_name,
               COUNT(i.id) AS item_count,
               COALESCE(SUM(i.current_stock), 0) AS total_stock
        FROM categories c
        LEFT JOIN items i ON i.category_id = c.id AND i.is_archived = 0
        GROUP BY c.id
        ORDER BY total_stock DESC
      `)
      .all() as Array<{ category_name: string; item_count: number; total_stock: number }>
  ).map((r) => ({
    categoryName: r.category_name,
    itemCount: Number(r.item_count),
    totalStock: Number(r.total_stock),
  }));

  const lowStockRows = db
    .prepare(`
      SELECT i.*, c.name AS category_name
      FROM items i
      JOIN categories c ON c.id = i.category_id
      WHERE i.is_archived = 0 AND i.current_stock <= i.minimum_stock
      ORDER BY i.current_stock ASC, i.name ASC
      LIMIT 15
    `)
    .all() as Record<string, unknown>[];

  const recentActivityRows = db
    .prepare(`
      SELECT * FROM activity_logs
      ORDER BY created_at DESC, id DESC
      LIMIT 8
    `)
    .all() as Record<string, unknown>[];

  const recentTxRows = db
    .prepare(`
      SELECT t.*, i.code AS item_code, i.name AS item_name, i.unit AS item_unit,
             c.name AS category_name, u.full_name AS created_by_name,
             p.purchase_number AS purchase_number
      FROM stock_transactions t
      JOIN items i ON i.id = t.item_id
      JOIN categories c ON c.id = i.category_id
      JOIN users u ON u.id = t.created_by
      LEFT JOIN purchases p ON p.id = t.purchase_id
      ORDER BY t.transaction_date DESC, t.id DESC
      LIMIT 8
    `)
    .all() as Record<string, unknown>[];

  return {
    cards: {
      totalItemTypes: Number(itemAgg.total_item_types || 0),
      totalStockOverall: Number(itemAgg.total_stock_overall || 0),
      healthyStockCount: Number(itemAgg.healthy_stock_count || 0),
      lowStockCount: Number(itemAgg.low_stock_count || 0),
      outOfStockCount: Number(itemAgg.out_of_stock_count || 0),
      totalStockIn: Number(txAgg.total_stock_in || 0),
      totalStockOut: Number(txAgg.total_stock_out || 0),
      totalPurchaseAmount: Number(purchaseAgg?.total_purchase_amount || 0),
      confirmedPurchaseCount: Number(purchaseAgg?.confirmed_purchase_count || 0),
      totalFixedAssets,
    },
    monthlyMovements,
    categoryDistribution,
    lowStockItems: lowStockRows.map(mapItemRow),
    recentActivities: recentActivityRows.map(mapActivityRow),
    recentTransactions: recentTxRows.map(mapTransactionRow),
  };
}

export function getStockAlerts(db: Database.Database): InventoryItem[] {
  const rows = db
    .prepare(`
      SELECT i.*, c.name AS category_name
      FROM items i
      JOIN categories c ON c.id = i.category_id
      WHERE i.is_archived = 0 AND i.current_stock <= i.minimum_stock
      ORDER BY i.current_stock ASC, i.name ASC
    `)
    .all() as Record<string, unknown>[];
  return rows.map(mapItemRow);
}

// ============================================================================
// CATEGORIES
// ============================================================================
export function listCategories(db: Database.Database): Category[] {
  const rows = db
    .prepare(`
      SELECT c.*, COUNT(i.id) AS item_count
      FROM categories c
      LEFT JOIN items i ON i.category_id = c.id AND i.is_archived = 0
      GROUP BY c.id
      ORDER BY c.name ASC
    `)
    .all() as Record<string, unknown>[];

  return rows.map((r) => ({
    id: Number(r.id),
    name: String(r.name),
    description: r.description ? String(r.description) : null,
    itemCount: Number(r.item_count || 0),
    createdAt: String(r.created_at),
  }));
}

export function createCategory(
  db: Database.Database,
  actor: AuthUser,
  input: { name: string; description?: string }
): Category {
  const name = input.name.trim();
  const exists = db.prepare('SELECT id FROM categories WHERE lower(name) = lower(?)').get(name);
  if (exists) {
    throw new ServiceError('Nama kategori sudah terdaftar.', 409);
  }
  const res = db
    .prepare('INSERT INTO categories (name, description) VALUES (?, ?)')
    .run(name, input.description?.trim() || null);
  const id = Number(res.lastInsertRowid);

  recordActivity(db, {
    user: actor,
    actionType: 'CREATE',
    module: 'Pengaturan',
    objectName: name,
    objectId: id,
    description: `Admin ${actor.fullName} menambahkan kategori barang "${name}".`,
    newData: { name, description: input.description?.trim() || null },
  });

  const created = db.prepare('SELECT * FROM categories WHERE id = ?').get(id) as Record<string, unknown>;
  return {
    id,
    name: String(created.name),
    description: created.description ? String(created.description) : null,
    itemCount: 0,
    createdAt: String(created.created_at),
  };
}

export function deleteCategory(db: Database.Database, actor: AuthUser, categoryId: number) {
  const existing = db.prepare('SELECT * FROM categories WHERE id = ?').get(categoryId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    throw new ServiceError('Kategori tidak ditemukan.', 404);
  }
  const usedCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM items WHERE category_id = ?').get(categoryId) as {
      cnt: number;
    }
  ).cnt;
  if (usedCount > 0) {
    throw new ServiceError(
      `Kategori "${existing.name}" masih digunakan oleh ${usedCount} barang dan tidak dapat dihapus.`,
      409
    );
  }
  db.prepare('DELETE FROM categories WHERE id = ?').run(categoryId);
  recordActivity(db, {
    user: actor,
    actionType: 'DELETE',
    module: 'Pengaturan',
    objectName: String(existing.name),
    objectId: categoryId,
    description: `Admin ${actor.fullName} menghapus kategori "${existing.name}".`,
    previousData: { name: existing.name },
  });
}

// ============================================================================
// INVENTORY ITEMS (MODULE 02)
// ============================================================================
export function generateNextItemCode(db: Database.Database): string {
  const rows = db.prepare('SELECT code FROM items').all() as Array<{ code: string }>;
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
    const candidate = `BRG-${String(candidateNum).padStart(4, '0')}`;
    const exists = db.prepare('SELECT id FROM items WHERE upper(code) = ?').get(candidate);
    if (!exists) return candidate;
    candidateNum += 1;
  }
}

export function listItems(
  db: Database.Database,
  params: {
    search?: string;
    categoryId?: number;
    stockStatus?: string;
    includeArchived?: boolean;
    sortBy?: string;
    sortDir?: 'asc' | 'desc';
    page?: number;
    pageSize?: number;
  }
): { data: InventoryItem[]; pagination: PaginationMeta; nextCode: string } {
  const where: string[] = [];
  const bind: unknown[] = [];

  if (!params.includeArchived) {
    where.push('i.is_archived = 0');
  }
  if (params.search && params.search.trim()) {
    where.push('(lower(i.code) LIKE lower(?) OR lower(i.name) LIKE lower(?) OR lower(i.location) LIKE lower(?))');
    const q = `%${params.search.trim()}%`;
    bind.push(q, q, q);
  }
  if (params.categoryId) {
    where.push('i.category_id = ?');
    bind.push(params.categoryId);
  }
  if (params.stockStatus === 'Habis') {
    where.push('i.current_stock = 0');
  } else if (params.stockStatus === 'Menipis') {
    where.push('i.current_stock > 0 AND i.current_stock <= i.minimum_stock');
  } else if (params.stockStatus === 'Aman') {
    where.push('i.current_stock > i.minimum_stock');
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const sortColumns: Record<string, string> = {
    code: 'i.code',
    name: 'i.name',
    category: 'c.name',
    currentStock: 'i.current_stock',
    minimumStock: 'i.minimum_stock',
    location: 'i.location',
    createdAt: 'i.created_at',
  };
  const orderCol = sortColumns[params.sortBy || 'code'] || 'i.code';
  const orderDir = params.sortDir === 'desc' ? 'DESC' : 'ASC';

  const page = Math.max(1, params.page || 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize || 10));
  const offset = (page - 1) * pageSize;

  const total = (
    db
      .prepare(`SELECT COUNT(*) AS cnt FROM items i JOIN categories c ON c.id = i.category_id ${whereSql}`)
      .get(...bind) as { cnt: number }
  ).cnt;

  const rows = db
    .prepare(`
      SELECT i.*, c.name AS category_name,
             (SELECT COUNT(*) FROM stock_transactions st WHERE st.item_id = i.id) AS transaction_count
      FROM items i
      JOIN categories c ON c.id = i.category_id
      ${whereSql}
      ORDER BY ${orderCol} ${orderDir}, i.id ASC
      LIMIT ? OFFSET ?
    `)
    .all(...bind, pageSize, offset) as Record<string, unknown>[];

  return {
    data: rows.map(mapItemRow),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
    nextCode: generateNextItemCode(db),
  };
}

export function getItemDetail(db: Database.Database, itemId: number) {
  const row = db
    .prepare(`
      SELECT i.*, c.name AS category_name,
             (SELECT COUNT(*) FROM stock_transactions st WHERE st.item_id = i.id) AS transaction_count
      FROM items i
      JOIN categories c ON c.id = i.category_id
      WHERE i.id = ?
    `)
    .get(itemId) as Record<string, unknown> | undefined;

  if (!row) {
    throw new ServiceError('Barang tidak ditemukan.', 404);
  }

  const txRows = db
    .prepare(`
      SELECT t.*, i.code AS item_code, i.name AS item_name, i.unit AS item_unit,
             c.name AS category_name, u.full_name AS created_by_name,
             p.purchase_number AS purchase_number
      FROM stock_transactions t
      JOIN items i ON i.id = t.item_id
      JOIN categories c ON c.id = i.category_id
      JOIN users u ON u.id = t.created_by
      LEFT JOIN purchases p ON p.id = t.purchase_id
      WHERE t.item_id = ?
      ORDER BY t.transaction_date DESC, t.id DESC
      LIMIT 25
    `)
    .all(itemId) as Record<string, unknown>[];

  return {
    item: mapItemRow(row),
    transactions: txRows.map(mapTransactionRow),
  };
}

export function createItem(
  db: Database.Database,
  actor: AuthUser,
  input: {
    code?: string;
    name: string;
    categoryId: number;
    unit: string;
    initialStock: number;
    minimumStock: number;
    location: string;
    description?: string;
  }
): InventoryItem {
  const rawCode = (input.code ?? '').trim().toUpperCase();
  const code = rawCode || generateNextItemCode(db);
  const name = input.name.trim();

  if (input.initialStock < 0 || !Number.isInteger(input.initialStock)) {
    throw new ServiceError('Stok awal tidak boleh bernilai negatif.', 400);
  }
  if (input.minimumStock < 0 || !Number.isInteger(input.minimumStock)) {
    throw new ServiceError('Minimum stok tidak boleh bernilai negatif.', 400);
  }

  const dup = db.prepare('SELECT id FROM items WHERE upper(code) = ?').get(code);
  if (dup) {
    throw new ServiceError(`Kode barang "${code}" sudah digunakan.`, 409);
  }

  const cat = db.prepare('SELECT id FROM categories WHERE id = ?').get(input.categoryId);
  if (!cat) {
    throw new ServiceError('Kategori barang tidak valid.', 400);
  }

  const runTx = db.transaction(() => {
    const res = db
      .prepare(`
        INSERT INTO items (code, name, category_id, unit, current_stock, minimum_stock, location, description)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      `)
      .run(
        code,
        name,
        input.categoryId,
        input.unit.trim(),
        input.initialStock,
        input.minimumStock,
        input.location.trim(),
        input.description?.trim() || null
      );

    const itemId = Number(res.lastInsertRowid);

    if (input.initialStock > 0) {
      db.prepare(`
        INSERT INTO stock_transactions (
          transaction_code, item_id, type, quantity, stock_before, stock_after,
          transaction_date, source, purpose_or_description, created_by
        ) VALUES (?, ?, 'IN', ?, 0, ?, date('now'), 'Manual', 'Stok awal saat pendaftaran barang', ?)
      `).run(generateCode('TRX-IN'), itemId, input.initialStock, input.initialStock, actor.id);
    }

    recordActivity(db, {
      user: actor,
      actionType: 'CREATE',
      module: 'Data Barang',
      objectName: name,
      objectId: code,
      description: `Admin ${actor.fullName} menambahkan barang baru ${name} (${code}) dengan stok awal ${input.initialStock} ${input.unit}.`,
      newData: {
        code,
        name,
        categoryId: input.categoryId,
        unit: input.unit.trim(),
        currentStock: input.initialStock,
        minimumStock: input.minimumStock,
        location: input.location.trim(),
      },
    });

    return itemId;
  });

  const itemId = runTx();
  return getItemDetail(db, itemId).item;
}

export function updateItem(
  db: Database.Database,
  actor: AuthUser,
  itemId: number,
  input: {
    code: string;
    name: string;
    categoryId: number;
    unit: string;
    minimumStock: number;
    location: string;
    description?: string;
  }
): InventoryItem {
  const existing = db
    .prepare('SELECT * FROM items WHERE id = ?')
    .get(itemId) as Record<string, unknown> | undefined;
  if (!existing) {
    throw new ServiceError('Barang tidak ditemukan.', 404);
  }

  const code = input.code.trim().toUpperCase();
  const dup = db
    .prepare('SELECT id FROM items WHERE upper(code) = ? AND id != ?')
    .get(code, itemId);
  if (dup) {
    throw new ServiceError(`Kode barang "${code}" sudah digunakan barang lain.`, 409);
  }

  const cat = db.prepare('SELECT id FROM categories WHERE id = ?').get(input.categoryId);
  if (!cat) {
    throw new ServiceError('Kategori barang tidak valid.', 400);
  }

  if (input.minimumStock < 0 || !Number.isInteger(input.minimumStock)) {
    throw new ServiceError('Minimum stok harus berupa angka >= 0.', 400);
  }

  const runTx = db.transaction(() => {
    db.prepare(`
      UPDATE items
      SET code = ?, name = ?, category_id = ?, unit = ?, minimum_stock = ?,
          location = ?, description = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      code,
      input.name.trim(),
      input.categoryId,
      input.unit.trim(),
      input.minimumStock,
      input.location.trim(),
      input.description?.trim() || null,
      itemId
    );

    recordActivity(db, {
      user: actor,
      actionType: 'UPDATE',
      module: 'Data Barang',
      objectName: input.name.trim(),
      objectId: code,
      description: `Admin ${actor.fullName} memperbarui informasi barang ${input.name.trim()} (${code}).`,
      previousData: {
        code: existing.code,
        name: existing.name,
        categoryId: existing.category_id,
        unit: existing.unit,
        minimumStock: existing.minimum_stock,
        location: existing.location,
      },
      newData: {
        code,
        name: input.name.trim(),
        categoryId: input.categoryId,
        unit: input.unit.trim(),
        minimumStock: input.minimumStock,
        location: input.location.trim(),
      },
    });
  });

  runTx();
  return getItemDetail(db, itemId).item;
}

export function deleteItem(db: Database.Database, actor: AuthUser, itemId: number) {
  const existing = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    throw new ServiceError('Barang tidak ditemukan.', 404);
  }

  const txCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM stock_transactions WHERE item_id = ?').get(itemId) as {
      cnt: number;
    }
  ).cnt;
  const purchaseCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM purchase_items WHERE item_id = ?').get(itemId) as {
      cnt: number;
    }
  ).cnt;

  if (txCount > 0 || purchaseCount > 0) {
    throw new ServiceError(
      'Barang memiliki riwayat transaksi atau belanja sehingga tidak dapat dihapus permanen. Gunakan fitur Arsipkan sebagai gantinya.',
      409,
      'HAS_HISTORY'
    );
  }

  const runTx = db.transaction(() => {
    db.prepare('DELETE FROM items WHERE id = ?').run(itemId);
    recordActivity(db, {
      user: actor,
      actionType: 'DELETE',
      module: 'Data Barang',
      objectName: String(existing.name),
      objectId: String(existing.code),
      description: `Admin ${actor.fullName} menghapus barang ${existing.name} (${existing.code}).`,
      previousData: { code: existing.code, name: existing.name },
    });
  });

  runTx();
}

export function setItemArchiveState(
  db: Database.Database,
  actor: AuthUser,
  itemId: number,
  archive: boolean
): InventoryItem {
  const existing = db.prepare('SELECT * FROM items WHERE id = ?').get(itemId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    throw new ServiceError('Barang tidak ditemukan.', 404);
  }

  const runTx = db.transaction(() => {
    db.prepare(`UPDATE items SET is_archived = ?, updated_at = datetime('now') WHERE id = ?`).run(
      archive ? 1 : 0,
      itemId
    );
    recordActivity(db, {
      user: actor,
      actionType: archive ? 'ARCHIVE' : 'RESTORE',
      module: 'Data Barang',
      objectName: String(existing.name),
      objectId: String(existing.code),
      description: archive
        ? `Admin ${actor.fullName} mengarsipkan barang ${existing.name} (${existing.code}).`
        : `Admin ${actor.fullName} memulihkan barang ${existing.name} (${existing.code}) dari arsip.`,
      previousData: { isArchived: Boolean(existing.is_archived) },
      newData: { isArchived: archive },
    });
  });

  runTx();
  return getItemDetail(db, itemId).item;
}

// ============================================================================
// STOCK IN & STOCK OUT (MODULES 03 & 04)
// ============================================================================
export function listStockTransactions(
  db: Database.Database,
  params: {
    type: 'IN' | 'OUT';
    search?: string;
    source?: string;
    startDate?: string;
    endDate?: string;
    itemId?: number;
    page?: number;
    pageSize?: number;
  }
): { data: StockTransaction[]; pagination: PaginationMeta } {
  const where: string[] = ['t.type = ?'];
  const bind: unknown[] = [params.type];

  if (params.search && params.search.trim()) {
    where.push(
      '(lower(t.transaction_code) LIKE lower(?) OR lower(i.code) LIKE lower(?) OR lower(i.name) LIKE lower(?) OR lower(t.purpose_or_description) LIKE lower(?))'
    );
    const q = `%${params.search.trim()}%`;
    bind.push(q, q, q, q);
  }
  if (params.source && params.source.trim()) {
    where.push('t.source = ?');
    bind.push(params.source.trim());
  }
  if (params.itemId) {
    where.push('t.item_id = ?');
    bind.push(params.itemId);
  }
  if (params.startDate) {
    where.push('t.transaction_date >= ?');
    bind.push(params.startDate);
  }
  if (params.endDate) {
    where.push('t.transaction_date <= ?');
    bind.push(params.endDate);
  }

  const whereSql = `WHERE ${where.join(' AND ')}`;
  const page = Math.max(1, params.page || 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize || 10));
  const offset = (page - 1) * pageSize;

  const total = (
    db
      .prepare(
        `SELECT COUNT(*) AS cnt
         FROM stock_transactions t
         JOIN items i ON i.id = t.item_id
         ${whereSql}`
      )
      .get(...bind) as { cnt: number }
  ).cnt;

  const rows = db
    .prepare(`
      SELECT t.*, i.code AS item_code, i.name AS item_name, i.unit AS item_unit,
             c.name AS category_name, u.full_name AS created_by_name,
             p.purchase_number AS purchase_number
      FROM stock_transactions t
      JOIN items i ON i.id = t.item_id
      JOIN categories c ON c.id = i.category_id
      JOIN users u ON u.id = t.created_by
      LEFT JOIN purchases p ON p.id = t.purchase_id
      ${whereSql}
      ORDER BY t.transaction_date DESC, t.id DESC
      LIMIT ? OFFSET ?
    `)
    .all(...bind, pageSize, offset) as Record<string, unknown>[];

  return {
    data: rows.map(mapTransactionRow),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export function createManualStockIn(
  db: Database.Database,
  actor: AuthUser,
  input: {
    itemId: number;
    quantity: number;
    transactionDate: string;
    description: string;
  }
): StockTransaction {
  const runTx = db.transaction(() => {
    const item = db
      .prepare('SELECT * FROM items WHERE id = ?')
      .get(input.itemId) as Record<string, unknown> | undefined;

    if (!item) {
      throw new ServiceError('Barang tidak ditemukan.', 404);
    }
    if (Boolean(item.is_archived)) {
      throw new ServiceError('Barang yang diarsipkan tidak dapat menerima transaksi Stock In.', 400);
    }

    const prevStock = Number(item.current_stock);
    let nextStock: number;
    try {
      nextStock = calculateStockIn(prevStock, input.quantity);
    } catch (err) {
      throw new ServiceError((err as Error).message, 400);
    }

    const txCode = generateCode('TRX-IN');
    const txRes = db
      .prepare(`
        INSERT INTO stock_transactions (
          transaction_code, item_id, type, quantity, stock_before, stock_after,
          transaction_date, source, purpose_or_description, purchase_id, created_by
        ) VALUES (?, ?, 'IN', ?, ?, ?, ?, 'Manual', ?, NULL, ?)
      `)
      .run(
        txCode,
        input.itemId,
        input.quantity,
        prevStock,
        nextStock,
        input.transactionDate,
        input.description.trim() || 'Penambahan stok manual',
        actor.id
      );

    db.prepare(`UPDATE items SET current_stock = ?, updated_at = datetime('now') WHERE id = ?`).run(
      nextStock,
      input.itemId
    );

    recordActivity(db, {
      user: actor,
      actionType: 'STOCK_IN',
      module: 'Stock In',
      objectName: String(item.name),
      objectId: txCode,
      description: `Admin ${actor.fullName} melakukan Stock In +${input.quantity} ${item.unit} untuk ${item.name} (Stok: ${prevStock} -> ${nextStock}).`,
      previousData: { currentStock: prevStock },
      newData: { currentStock: nextStock, quantity: input.quantity, transactionCode: txCode },
    });

    return Number(txRes.lastInsertRowid);
  });

  const txId = runTx();
  const row = db
    .prepare(`
      SELECT t.*, i.code AS item_code, i.name AS item_name, i.unit AS item_unit,
             c.name AS category_name, u.full_name AS created_by_name,
             p.purchase_number AS purchase_number
      FROM stock_transactions t
      JOIN items i ON i.id = t.item_id
      JOIN categories c ON c.id = i.category_id
      JOIN users u ON u.id = t.created_by
      LEFT JOIN purchases p ON p.id = t.purchase_id
      WHERE t.id = ?
    `)
    .get(txId) as Record<string, unknown>;

  return mapTransactionRow(row);
}

export function createManualStockOut(
  db: Database.Database,
  actor: AuthUser,
  input: {
    itemId: number;
    quantity: number;
    transactionDate: string;
    purpose: string;
  }
): StockTransaction {
  const runTx = db.transaction(() => {
    const item = db
      .prepare('SELECT * FROM items WHERE id = ?')
      .get(input.itemId) as Record<string, unknown> | undefined;

    if (!item) {
      throw new ServiceError('Barang tidak ditemukan.', 404);
    }
    if (Boolean(item.is_archived)) {
      throw new ServiceError('Barang yang diarsipkan tidak dapat melakukan transaksi Stock Out.', 400);
    }

    const prevStock = Number(item.current_stock);
    let nextStock: number;
    try {
      nextStock = calculateStockOut(prevStock, input.quantity);
    } catch (err) {
      throw new ServiceError((err as Error).message, 400, 'INSUFFICIENT_STOCK');
    }

    const txCode = generateCode('TRX-OUT');
    const txRes = db
      .prepare(`
        INSERT INTO stock_transactions (
          transaction_code, item_id, type, quantity, stock_before, stock_after,
          transaction_date, source, purpose_or_description, purchase_id, created_by
        ) VALUES (?, ?, 'OUT', ?, ?, ?, ?, 'Manual', ?, NULL, ?)
      `)
      .run(
        txCode,
        input.itemId,
        input.quantity,
        prevStock,
        nextStock,
        input.transactionDate,
        input.purpose.trim(),
        actor.id
      );

    db.prepare(`UPDATE items SET current_stock = ?, updated_at = datetime('now') WHERE id = ?`).run(
      nextStock,
      input.itemId
    );

    recordActivity(db, {
      user: actor,
      actionType: 'STOCK_OUT',
      module: 'Stock Out',
      objectName: String(item.name),
      objectId: txCode,
      description: `Admin ${actor.fullName} melakukan Stock Out -${input.quantity} ${item.unit} untuk ${item.name} (${input.purpose.trim()}). Stok: ${prevStock} -> ${nextStock}.`,
      previousData: { currentStock: prevStock },
      newData: { currentStock: nextStock, quantity: input.quantity, transactionCode: txCode },
    });

    return Number(txRes.lastInsertRowid);
  });

  const txId = runTx();
  const row = db
    .prepare(`
      SELECT t.*, i.code AS item_code, i.name AS item_name, i.unit AS item_unit,
             c.name AS category_name, u.full_name AS created_by_name,
             p.purchase_number AS purchase_number
      FROM stock_transactions t
      JOIN items i ON i.id = t.item_id
      JOIN categories c ON c.id = i.category_id
      JOIN users u ON u.id = t.created_by
      LEFT JOIN purchases p ON p.id = t.purchase_id
      WHERE t.id = ?
    `)
    .get(txId) as Record<string, unknown>;

  return mapTransactionRow(row);
}

// ============================================================================
// MONTHLY PURCHASES (MODULE 06)
// ============================================================================
export function listPurchases(
  db: Database.Database,
  params: {
    search?: string;
    month?: string;
    status?: string;
    page?: number;
    pageSize?: number;
  }
): { data: Purchase[]; pagination: PaginationMeta } {
  const where: string[] = [];
  const bind: unknown[] = [];

  if (params.search && params.search.trim()) {
    where.push(
      '(lower(p.purchase_number) LIKE lower(?) OR lower(p.supplier_name) LIKE lower(?) OR lower(coalesce(p.description, "")) LIKE lower(?))'
    );
    const q = `%${params.search.trim()}%`;
    bind.push(q, q, q);
  }
  if (params.month && /^\d{4}-\d{2}$/.test(params.month)) {
    where.push('substr(p.purchase_date, 1, 7) = ?');
    bind.push(params.month);
  }
  if (params.status && ['Draft', 'Confirmed', 'Cancelled'].includes(params.status)) {
    where.push('p.status = ?');
    bind.push(params.status);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const page = Math.max(1, params.page || 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize || 10));
  const offset = (page - 1) * pageSize;

  const total = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM purchases p ${whereSql}`).get(...bind) as { cnt: number }
  ).cnt;

  const rows = db
    .prepare(`
      SELECT p.*,
             u.full_name AS created_by_name,
             uc.full_name AS confirmed_by_name,
             (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count,
             (SELECT COALESCE(SUM(pi.quantity), 0) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS total_quantity
      FROM purchases p
      JOIN users u ON u.id = p.created_by
      LEFT JOIN users uc ON uc.id = p.confirmed_by
      ${whereSql}
      ORDER BY p.purchase_date DESC, p.id DESC
      LIMIT ? OFFSET ?
    `)
    .all(...bind, pageSize, offset) as Record<string, unknown>[];

  return {
    data: rows.map(mapPurchaseRow),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
  };
}

export function getPurchaseDetail(db: Database.Database, purchaseId: number): Purchase {
  const row = db
    .prepare(`
      SELECT p.*,
             u.full_name AS created_by_name,
             uc.full_name AS confirmed_by_name,
             (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count,
             (SELECT COALESCE(SUM(pi.quantity), 0) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS total_quantity
      FROM purchases p
      JOIN users u ON u.id = p.created_by
      LEFT JOIN users uc ON uc.id = p.confirmed_by
      WHERE p.id = ?
    `)
    .get(purchaseId) as Record<string, unknown> | undefined;

  if (!row) {
    throw new ServiceError('Data belanja bulanan tidak ditemukan.', 404);
  }

  const itemRows = db
    .prepare(`
      SELECT pi.*, i.code AS item_code, i.name AS item_name
      FROM purchase_items pi
      JOIN items i ON i.id = pi.item_id
      WHERE pi.purchase_id = ?
      ORDER BY pi.id ASC
    `)
    .all(purchaseId) as Record<string, unknown>[];

  const txRows = db
    .prepare(`
      SELECT t.*, i.code AS item_code, i.name AS item_name, i.unit AS item_unit,
             c.name AS category_name, u.full_name AS created_by_name,
             p.purchase_number AS purchase_number
      FROM stock_transactions t
      JOIN items i ON i.id = t.item_id
      JOIN categories c ON c.id = i.category_id
      JOIN users u ON u.id = t.created_by
      LEFT JOIN purchases p ON p.id = t.purchase_id
      WHERE t.purchase_id = ?
      ORDER BY t.id ASC
    `)
    .all(purchaseId) as Record<string, unknown>[];

  const purchase = mapPurchaseRow(row);
  purchase.items = itemRows.map(
    (r): PurchaseItem => ({
      id: Number(r.id),
      purchaseId: Number(r.purchase_id),
      itemId: Number(r.item_id),
      itemCode: String(r.item_code),
      itemName: String(r.item_name),
      quantity: Number(r.quantity),
      unit: String(r.unit),
      unitPrice: Number(r.unit_price),
      subtotal: Number(r.subtotal),
    })
  );
  purchase.linkedTransactions = txRows.map(mapTransactionRow);

  return purchase;
}

export function createPurchase(
  db: Database.Database,
  actor: AuthUser,
  input: {
    purchaseDate: string;
    supplierName: string;
    description?: string;
    items: Array<{ itemId: number; quantity: number; unitPrice: number }>;
  }
): Purchase {
  if (!input.items || input.items.length === 0) {
    throw new ServiceError('Minimal harus memilih 1 barang dalam transaksi belanja.', 400);
  }

  const runTx = db.transaction(() => {
    const validatedLines: Array<{
      itemId: number;
      quantity: number;
      unit: string;
      unitPrice: number;
      subtotal: number;
    }> = [];

    for (const line of input.items) {
      const item = db
        .prepare('SELECT id, name, unit, is_archived FROM items WHERE id = ?')
        .get(line.itemId) as Record<string, unknown> | undefined;
      if (!item) {
        throw new ServiceError(`Barang dengan ID ${line.itemId} tidak ditemukan.`, 400);
      }
      if (Boolean(item.is_archived)) {
        throw new ServiceError(`Barang "${item.name}" sedang diarsipkan dan tidak dapat dibeli.`, 400);
      }
      const subtotal = calculatePurchaseItemSubtotal(line.quantity, line.unitPrice);
      validatedLines.push({
        itemId: line.itemId,
        quantity: line.quantity,
        unit: String(item.unit),
        unitPrice: line.unitPrice,
        subtotal,
      });
    }

    const totalAmount = calculatePurchaseTotal(validatedLines);
    const purchaseNumber = generateCode('BLJ');

    const pRes = db
      .prepare(`
        INSERT INTO purchases (
          purchase_number, purchase_date, supplier_name, description,
          total_amount, status, stock_in_generated, created_by
        ) VALUES (?, ?, ?, ?, ?, 'Draft', 0, ?)
      `)
      .run(
        purchaseNumber,
        input.purchaseDate,
        input.supplierName.trim(),
        input.description?.trim() || null,
        totalAmount,
        actor.id
      );

    const purchaseId = Number(pRes.lastInsertRowid);
    const insertLine = db.prepare(`
      INSERT INTO purchase_items (purchase_id, item_id, quantity, unit, unit_price, subtotal)
      VALUES (?, ?, ?, ?, ?, ?)
    `);

    for (const line of validatedLines) {
      insertLine.run(
        purchaseId,
        line.itemId,
        line.quantity,
        line.unit,
        line.unitPrice,
        line.subtotal
      );
    }

    recordActivity(db, {
      user: actor,
      actionType: 'CREATE',
      module: 'Belanja Bulanan',
      objectName: purchaseNumber,
      objectId: purchaseId,
      description: `Admin ${actor.fullName} membuat draf belanja bulanan ${purchaseNumber} (${input.supplierName.trim()}) dengan ${validatedLines.length} item.`,
      newData: { purchaseNumber, supplierName: input.supplierName.trim(), totalAmount, status: 'Draft' },
    });

    return purchaseId;
  });

  const purchaseId = runTx();
  return getPurchaseDetail(db, purchaseId);
}

export function updateDraftPurchase(
  db: Database.Database,
  actor: AuthUser,
  purchaseId: number,
  input: {
    purchaseDate: string;
    supplierName: string;
    description?: string;
    items: Array<{ itemId: number; quantity: number; unitPrice: number }>;
  }
): Purchase {
  if (!input.items || input.items.length === 0) {
    throw new ServiceError('Minimal harus memiliki 1 barang dalam transaksi belanja.', 400);
  }

  const runTx = db.transaction(() => {
    const existing = db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId) as
      | Record<string, unknown>
      | undefined;

    if (!existing) {
      throw new ServiceError('Data belanja tidak ditemukan.', 404);
    }
    if (existing.status !== 'Draft') {
      throw new ServiceError(
        'Belanja yang sudah dikonfirmasi atau dibatalkan tidak dapat diubah langsung. Gunakan proses koreksi/pembatalan terkontrol.',
        409
      );
    }

    const validatedLines: Array<{
      itemId: number;
      quantity: number;
      unit: string;
      unitPrice: number;
      subtotal: number;
    }> = [];

    for (const line of input.items) {
      const item = db
        .prepare('SELECT id, name, unit, is_archived FROM items WHERE id = ?')
        .get(line.itemId) as Record<string, unknown> | undefined;
      if (!item) {
        throw new ServiceError(`Barang dengan ID ${line.itemId} tidak ditemukan.`, 400);
      }
      if (Boolean(item.is_archived)) {
        throw new ServiceError(`Barang "${item.name}" sedang diarsipkan.`, 400);
      }
      const subtotal = calculatePurchaseItemSubtotal(line.quantity, line.unitPrice);
      validatedLines.push({
        itemId: line.itemId,
        quantity: line.quantity,
        unit: String(item.unit),
        unitPrice: line.unitPrice,
        subtotal,
      });
    }

    const totalAmount = calculatePurchaseTotal(validatedLines);

    db.prepare(`
      UPDATE purchases
      SET purchase_date = ?, supplier_name = ?, description = ?, total_amount = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(
      input.purchaseDate,
      input.supplierName.trim(),
      input.description?.trim() || null,
      totalAmount,
      purchaseId
    );

    db.prepare('DELETE FROM purchase_items WHERE purchase_id = ?').run(purchaseId);
    const insertLine = db.prepare(`
      INSERT INTO purchase_items (purchase_id, item_id, quantity, unit, unit_price, subtotal)
      VALUES (?, ?, ?, ?, ?, ?)
    `);
    for (const line of validatedLines) {
      insertLine.run(
        purchaseId,
        line.itemId,
        line.quantity,
        line.unit,
        line.unitPrice,
        line.subtotal
      );
    }

    recordActivity(db, {
      user: actor,
      actionType: 'UPDATE',
      module: 'Belanja Bulanan',
      objectName: String(existing.purchase_number),
      objectId: purchaseId,
      description: `Admin ${actor.fullName} memperbarui draf belanja ${existing.purchase_number}.`,
      previousData: { supplierName: existing.supplier_name, totalAmount: existing.total_amount },
      newData: { supplierName: input.supplierName.trim(), totalAmount },
    });
  });

  runTx();
  return getPurchaseDetail(db, purchaseId);
}

export function attachPurchaseReceipt(
  db: Database.Database,
  actor: AuthUser,
  purchaseId: number,
  receipt: { storedFilename: string; originalName: string; mimeType: string }
): Purchase {
  const existing = db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    throw new ServiceError('Data belanja tidak ditemukan.', 404);
  }
  if (existing.status === 'Cancelled') {
    throw new ServiceError('Tidak dapat mengunggah struk ke belanja yang sudah dibatalkan.', 409);
  }

  db.transaction(() => {
    db.prepare(`
      UPDATE purchases
      SET receipt_filename = ?, receipt_original_name = ?, receipt_mime = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(receipt.storedFilename, receipt.originalName, receipt.mimeType, purchaseId);

    recordActivity(db, {
      user: actor,
      actionType: 'UPLOAD_RECEIPT',
      module: 'Belanja Bulanan',
      objectName: String(existing.purchase_number),
      objectId: purchaseId,
      description: `Admin ${actor.fullName} mengunggah bukti struk "${receipt.originalName}" untuk ${existing.purchase_number}.`,
      newData: { receiptOriginalName: receipt.originalName },
    });
  })();

  return getPurchaseDetail(db, purchaseId);
}

export function confirmPurchase(
  db: Database.Database,
  actor: AuthUser,
  purchaseId: number
): Purchase {
  const runTx = db.transaction(() => {
    const purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId) as
      | Record<string, unknown>
      | undefined;

    if (!purchase) {
      throw new ServiceError('Data belanja tidak ditemukan.', 404);
    }

    if (purchase.status === 'Confirmed' || Boolean(purchase.stock_in_generated)) {
      throw new ServiceError(
        'Belanja ini sudah dikonfirmasi dan Stock In sudah dibuat sebelumnya. Konfirmasi ganda tidak diperbolehkan.',
        409,
        'ALREADY_CONFIRMED'
      );
    }

    if (purchase.status === 'Cancelled') {
      throw new ServiceError('Belanja yang sudah dibatalkan tidak dapat dikonfirmasi.', 409);
    }

    const lines = db
      .prepare('SELECT * FROM purchase_items WHERE purchase_id = ? ORDER BY id ASC')
      .all(purchaseId) as Array<Record<string, unknown>>;

    if (lines.length === 0) {
      throw new ServiceError('Tidak dapat mengonfirmasi belanja tanpa item barang.', 400);
    }

    // Check existing linked stock_in transactions as an extra duplicate safeguard
    const existingLinked = (
      db
        .prepare("SELECT COUNT(*) AS cnt FROM stock_transactions WHERE purchase_id = ? AND type = 'IN'")
        .get(purchaseId) as { cnt: number }
    ).cnt;
    if (existingLinked > 0) {
      throw new ServiceError('Transaksi Stock In untuk belanja ini sudah pernah dibuat.', 409, 'DUPLICATE_STOCK_IN');
    }

    const insertTx = db.prepare(`
      INSERT INTO stock_transactions (
        transaction_code, item_id, type, quantity, stock_before, stock_after,
        transaction_date, source, purpose_or_description, purchase_id, created_by
      ) VALUES (?, ?, 'IN', ?, ?, ?, ?, 'Belanja Bulanan', ?, ?, ?)
    `);
    const updateItemStock = db.prepare(
      `UPDATE items SET current_stock = ?, updated_at = datetime('now') WHERE id = ?`
    );

    const summaryItems: Array<{ itemId: number; itemName: string; added: number; stockAfter: number }> = [];

    for (const line of lines) {
      const itemId = Number(line.item_id);
      const qty = Number(line.quantity);
      const item = db
        .prepare('SELECT id, name, unit, current_stock, is_archived FROM items WHERE id = ?')
        .get(itemId) as Record<string, unknown> | undefined;

      if (!item) {
        throw new ServiceError(`Barang ID ${itemId} tidak ditemukan saat konfirmasi.`, 400);
      }
      if (Boolean(item.is_archived)) {
        throw new ServiceError(
          `Barang "${item.name}" telah diarsipkan. Pulihkan barang atau ubah draf belanja terlebih dahulu.`,
          400
        );
      }

      const prevStock = Number(item.current_stock);
      const nextStock = calculateStockIn(prevStock, qty);

      insertTx.run(
        generateCode('TRX-IN'),
        itemId,
        qty,
        prevStock,
        nextStock,
        String(purchase.purchase_date),
        `Otomatis dari Belanja Bulanan ${purchase.purchase_number} (${purchase.supplier_name})`,
        purchaseId,
        actor.id
      );

      updateItemStock.run(nextStock, itemId);
      summaryItems.push({
        itemId,
        itemName: String(item.name),
        added: qty,
        stockAfter: nextStock,
      });
    }

    db.prepare(`
      UPDATE purchases
      SET status = 'Confirmed',
          stock_in_generated = 1,
          confirmed_by = ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(actor.id, purchaseId);

    recordActivity(db, {
      user: actor,
      actionType: 'CONFIRM',
      module: 'Belanja Bulanan',
      objectName: String(purchase.purchase_number),
      objectId: purchaseId,
      description: `Admin ${actor.fullName} mengonfirmasi belanja ${purchase.purchase_number} dan menghasilkan ${lines.length} transaksi Stock In otomatis.`,
      previousData: { status: 'Draft', stockInGenerated: false },
      newData: { status: 'Confirmed', stockInGenerated: true, items: summaryItems },
    });
  });

  runTx();
  return getPurchaseDetail(db, purchaseId);
}

export function cancelOrReversePurchase(
  db: Database.Database,
  actor: AuthUser,
  purchaseId: number,
  reason: string
): Purchase {
  const cleanReason = reason.trim();
  if (!cleanReason) {
    throw new ServiceError('Alasan pembatalan/koreksi wajib diisi.', 400);
  }

  const runTx = db.transaction(() => {
    const purchase = db.prepare('SELECT * FROM purchases WHERE id = ?').get(purchaseId) as
      | Record<string, unknown>
      | undefined;

    if (!purchase) {
      throw new ServiceError('Data belanja tidak ditemukan.', 404);
    }

    if (purchase.status === 'Cancelled') {
      throw new ServiceError('Belanja ini sudah dibatalkan sebelumnya.', 409);
    }

    if (purchase.status === 'Draft') {
      db.prepare(`
        UPDATE purchases
        SET status = 'Cancelled', reversal_reason = ?, reversed_at = datetime('now'), updated_at = datetime('now')
        WHERE id = ?
      `).run(cleanReason, purchaseId);

      recordActivity(db, {
        user: actor,
        actionType: 'CANCEL',
        module: 'Belanja Bulanan',
        objectName: String(purchase.purchase_number),
        objectId: purchaseId,
        description: `Admin ${actor.fullName} membatalkan draf belanja ${purchase.purchase_number}. Alasan: ${cleanReason}`,
        previousData: { status: 'Draft' },
        newData: { status: 'Cancelled', reason: cleanReason },
      });
      return;
    }

    // Controlled reversal for Confirmed purchases: reverses stock via linked OUT adjustment transactions
    const lines = db
      .prepare('SELECT * FROM purchase_items WHERE purchase_id = ? ORDER BY id ASC')
      .all(purchaseId) as Array<Record<string, unknown>>;

    const insertReversalTx = db.prepare(`
      INSERT INTO stock_transactions (
        transaction_code, item_id, type, quantity, stock_before, stock_after,
        transaction_date, source, purpose_or_description, purchase_id, created_by
      ) VALUES (?, ?, 'OUT', ?, ?, ?, date('now'), 'Penyesuaian', ?, ?, ?)
    `);
    const updateItemStock = db.prepare(
      `UPDATE items SET current_stock = ?, updated_at = datetime('now') WHERE id = ?`
    );

    for (const line of lines) {
      const itemId = Number(line.item_id);
      const qty = Number(line.quantity);
      const item = db
        .prepare('SELECT id, name, current_stock FROM items WHERE id = ?')
        .get(itemId) as Record<string, unknown> | undefined;

      if (!item) {
        throw new ServiceError(`Barang ID ${itemId} tidak ditemukan saat koreksi.`, 400);
      }

      const prevStock = Number(item.current_stock);
      let nextStock: number;
      try {
        nextStock = calculateStockOut(prevStock, qty);
      } catch {
        throw new ServiceError(
          `Koreksi gagal: stok saat ini untuk "${item.name}" (${prevStock}) lebih kecil dari jumlah belanja (${qty}) karena sebagian barang sudah keluar.`,
          409,
          'REVERSAL_INSUFFICIENT_STOCK'
        );
      }

      insertReversalTx.run(
        generateCode('TRX-REV'),
        itemId,
        qty,
        prevStock,
        nextStock,
        `Koreksi/Reversal Belanja ${purchase.purchase_number}: ${cleanReason}`,
        purchaseId,
        actor.id
      );

      updateItemStock.run(nextStock, itemId);
    }

    db.prepare(`
      UPDATE purchases
      SET status = 'Cancelled', reversal_reason = ?, reversed_at = datetime('now'), updated_at = datetime('now')
      WHERE id = ?
    `).run(cleanReason, purchaseId);

    recordActivity(db, {
      user: actor,
      actionType: 'REVERSE',
      module: 'Belanja Bulanan',
      objectName: String(purchase.purchase_number),
      objectId: purchaseId,
      description: `Admin ${actor.fullName} melakukan koreksi/pembatalan terkontrol pada belanja ${purchase.purchase_number} dan mengembalikan stok secara otomatis. Alasan: ${cleanReason}`,
      previousData: { status: 'Confirmed' },
      newData: { status: 'Cancelled', reason: cleanReason },
    });
  });

  runTx();
  return getPurchaseDetail(db, purchaseId);
}

// ============================================================================
// REPORTS (MODULE 07)
// ============================================================================
export function getInventoryReports(
  db: Database.Database,
  filters: {
    startDate?: string;
    endDate?: string;
    month?: string;
    itemId?: number;
    categoryId?: number;
  }
) {
  let effectiveStart = filters.startDate;
  let effectiveEnd = filters.endDate;
  if (filters.month && /^\d{4}-\d{2}$/.test(filters.month)) {
    effectiveStart = `${filters.month}-01`;
    const [yr, mo] = filters.month.split('-').map(Number);
    const lastDay = new Date(yr, mo, 0).getDate();
    effectiveEnd = `${filters.month}-${String(lastDay).padStart(2, '0')}`;
  }

  // A. Stock Report
  const itemWhere = ['i.is_archived = 0'];
  const itemBind: unknown[] = [];
  if (filters.itemId) {
    itemWhere.push('i.id = ?');
    itemBind.push(filters.itemId);
  }
  if (filters.categoryId) {
    itemWhere.push('i.category_id = ?');
    itemBind.push(filters.categoryId);
  }

  const stockReport = (
    db
      .prepare(`
        SELECT i.*, c.name AS category_name
        FROM items i
        JOIN categories c ON c.id = i.category_id
        WHERE ${itemWhere.join(' AND ')}
        ORDER BY i.code ASC
      `)
      .all(...itemBind) as Record<string, unknown>[]
  ).map(mapItemRow);

  // B & C. Stock In & Stock Out Reports
  const buildTxReport = (type: 'IN' | 'OUT') => {
    const w = ['t.type = ?'];
    const b: unknown[] = [type];
    if (effectiveStart) {
      w.push('t.transaction_date >= ?');
      b.push(effectiveStart);
    }
    if (effectiveEnd) {
      w.push('t.transaction_date <= ?');
      b.push(effectiveEnd);
    }
    if (filters.itemId) {
      w.push('t.item_id = ?');
      b.push(filters.itemId);
    }
    if (filters.categoryId) {
      w.push('i.category_id = ?');
      b.push(filters.categoryId);
    }

    return (
      db
        .prepare(`
          SELECT t.*, i.code AS item_code, i.name AS item_name, i.unit AS item_unit,
                 c.name AS category_name, u.full_name AS created_by_name,
                 p.purchase_number AS purchase_number
          FROM stock_transactions t
          JOIN items i ON i.id = t.item_id
          JOIN categories c ON c.id = i.category_id
          JOIN users u ON u.id = t.created_by
          LEFT JOIN purchases p ON p.id = t.purchase_id
          WHERE ${w.join(' AND ')}
          ORDER BY t.transaction_date DESC, t.id DESC
        `)
        .all(...b) as Record<string, unknown>[]
    ).map(mapTransactionRow);
  };

  const stockInReport = buildTxReport('IN');
  const stockOutReport = buildTxReport('OUT');

  // D. Monthly Purchase Report
  const pWhere: string[] = ['1=1'];
  const pBind: unknown[] = [];
  if (effectiveStart) {
    pWhere.push('p.purchase_date >= ?');
    pBind.push(effectiveStart);
  }
  if (effectiveEnd) {
    pWhere.push('p.purchase_date <= ?');
    pBind.push(effectiveEnd);
  }
  if (filters.itemId) {
    pWhere.push('EXISTS (SELECT 1 FROM purchase_items pi WHERE pi.purchase_id = p.id AND pi.item_id = ?)');
    pBind.push(filters.itemId);
  }
  if (filters.categoryId) {
    pWhere.push(
      'EXISTS (SELECT 1 FROM purchase_items pi JOIN items i ON i.id = pi.item_id WHERE pi.purchase_id = p.id AND i.category_id = ?)'
    );
    pBind.push(filters.categoryId);
  }

  const purchaseReport = (
    db
      .prepare(`
        SELECT p.*,
               u.full_name AS created_by_name,
               uc.full_name AS confirmed_by_name,
               (SELECT COUNT(*) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count,
               (SELECT COALESCE(SUM(pi.quantity), 0) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS total_quantity
        FROM purchases p
        JOIN users u ON u.id = p.created_by
        LEFT JOIN users uc ON uc.id = p.confirmed_by
        WHERE ${pWhere.join(' AND ')}
        ORDER BY p.purchase_date DESC, p.id DESC
      `)
      .all(...pBind) as Record<string, unknown>[]
  ).map(mapPurchaseRow);

  // E. Inventory Summary
  const totalIncomingQuantity = stockInReport.reduce((acc, r) => acc + r.quantity, 0);
  const totalOutgoingQuantity = stockOutReport.reduce((acc, r) => acc + r.quantity, 0);
  const totalCurrentStock = stockReport.reduce((acc, r) => acc + r.currentStock, 0);
  const totalPurchaseValue = purchaseReport
    .filter((p) => p.status === 'Confirmed')
    .reduce((acc, p) => acc + p.totalAmount, 0);

  return {
    summary: {
      totalIncomingQuantity,
      totalOutgoingQuantity,
      totalCurrentStock,
      totalPurchaseValue,
      totalItemsTracked: stockReport.length,
      confirmedPurchasesCount: purchaseReport.filter((p) => p.status === 'Confirmed').length,
    },
    stockReport,
    stockInReport,
    stockOutReport,
    purchaseReport,
  };
}

// ============================================================================
// ACTIVITY LOGS (MODULE 08)
// ============================================================================
export function listActivityLogs(
  db: Database.Database,
  params: {
    search?: string;
    userId?: number;
    module?: string;
    actionType?: string;
    startDate?: string;
    endDate?: string;
    page?: number;
    pageSize?: number;
  }
): { data: ActivityLog[]; pagination: PaginationMeta; filters: { users: Array<{ id: number; fullName: string }>; modules: string[]; actionTypes: string[] } } {
  const where: string[] = [];
  const bind: unknown[] = [];

  if (params.search && params.search.trim()) {
    where.push(
      '(lower(user_name) LIKE lower(?) OR lower(object_name) LIKE lower(?) OR lower(description) LIKE lower(?))'
    );
    const q = `%${params.search.trim()}%`;
    bind.push(q, q, q);
  }
  if (params.userId) {
    where.push('user_id = ?');
    bind.push(params.userId);
  }
  if (params.module && params.module.trim()) {
    where.push('module = ?');
    bind.push(params.module.trim());
  }
  if (params.actionType && params.actionType.trim()) {
    where.push('action_type = ?');
    bind.push(params.actionType.trim());
  }
  if (params.startDate) {
    where.push('date(created_at) >= ?');
    bind.push(params.startDate);
  }
  if (params.endDate) {
    where.push('date(created_at) <= ?');
    bind.push(params.endDate);
  }

  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';
  const page = Math.max(1, params.page || 1);
  const pageSize = Math.min(100, Math.max(1, params.pageSize || 15));
  const offset = (page - 1) * pageSize;

  const total = (
    db.prepare(`SELECT COUNT(*) AS cnt FROM activity_logs ${whereSql}`).get(...bind) as { cnt: number }
  ).cnt;

  const rows = db
    .prepare(`
      SELECT * FROM activity_logs
      ${whereSql}
      ORDER BY created_at DESC, id DESC
      LIMIT ? OFFSET ?
    `)
    .all(...bind, pageSize, offset) as Record<string, unknown>[];

  const users = (
    db.prepare('SELECT id, full_name FROM users ORDER BY full_name ASC').all() as Array<{
      id: number;
      full_name: string;
    }>
  ).map((u) => ({ id: u.id, fullName: u.full_name }));

  const modules = (
    db.prepare('SELECT DISTINCT module FROM activity_logs ORDER BY module ASC').all() as Array<{
      module: string;
    }>
  ).map((m) => m.module);

  const actionTypes = (
    db.prepare('SELECT DISTINCT action_type FROM activity_logs ORDER BY action_type ASC').all() as Array<{
      action_type: string;
    }>
  ).map((a) => a.action_type);

  return {
    data: rows.map(mapActivityRow),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.max(1, Math.ceil(total / pageSize)),
    },
    filters: { users, modules, actionTypes },
  };
}

// ============================================================================
// USER MANAGEMENT (MODULE 09 — ADMIN ONLY)
// ============================================================================
export function listUsers(db: Database.Database): AuthUser[] {
  const rows = db
    .prepare(
      `SELECT id, full_name, username, email, role, status, created_at, updated_at
       FROM users ORDER BY role ASC, full_name ASC`
    )
    .all() as Record<string, unknown>[];
  return rows.map(mapUserRow);
}

export function createUser(
  db: Database.Database,
  actor: AuthUser,
  input: {
    fullName: string;
    username: string;
    email: string;
    password: string;
    role: UserRole;
    status: 'ACTIVE' | 'INACTIVE';
  }
): AuthUser {
  const username = input.username.trim().toLowerCase();
  const email = input.email.trim().toLowerCase();

  const dupUser = db
    .prepare('SELECT id FROM users WHERE lower(username) = ? OR lower(email) = ?')
    .get(username, email);
  if (dupUser) {
    throw new ServiceError('Username atau email sudah terdaftar.', 409);
  }

  const passwordHash = hashPassword(input.password);
  const runTx = db.transaction(() => {
    const res = db
      .prepare(`
        INSERT INTO users (full_name, username, email, password_hash, role, status)
        VALUES (?, ?, ?, ?, ?, ?)
      `)
      .run(input.fullName.trim(), username, email, passwordHash, input.role, input.status);
    const id = Number(res.lastInsertRowid);

    recordActivity(db, {
      user: actor,
      actionType: 'CREATE',
      module: 'Manajemen Pengguna',
      objectName: input.fullName.trim(),
      objectId: id,
      description: `Admin ${actor.fullName} membuat akun pengguna baru ${input.fullName.trim()} (${username}) dengan peran ${input.role}.`,
      newData: { fullName: input.fullName.trim(), username, email, role: input.role, status: input.status },
    });

    return id;
  });

  const userId = runTx();
  const created = db
    .prepare('SELECT id, full_name, username, email, role, status, created_at, updated_at FROM users WHERE id = ?')
    .get(userId) as Record<string, unknown>;
  return mapUserRow(created);
}

function ensureNotLastActiveAdmin(
  db: Database.Database,
  targetUser: Record<string, unknown>,
  nextRole: UserRole,
  nextStatus: 'ACTIVE' | 'INACTIVE'
) {
  const wasActiveAdmin = targetUser.role === 'ADMIN' && targetUser.status === 'ACTIVE';
  const remainsActiveAdmin = nextRole === 'ADMIN' && nextStatus === 'ACTIVE';
  if (wasActiveAdmin && !remainsActiveAdmin) {
    const activeAdminCount = (
      db
        .prepare("SELECT COUNT(*) AS cnt FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE'")
        .get() as { cnt: number }
    ).cnt;
    if (activeAdminCount <= 1) {
      throw new ServiceError(
        'Tidak dapat mengubah peran atau menonaktifkan Admin aktif terakhir dalam sistem.',
        409,
        'LAST_ACTIVE_ADMIN'
      );
    }
  }
}

export function updateUser(
  db: Database.Database,
  actor: AuthUser,
  userId: number,
  input: {
    fullName: string;
    username: string;
    email: string;
    role: UserRole;
    status: 'ACTIVE' | 'INACTIVE';
  }
): AuthUser {
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    throw new ServiceError('Pengguna tidak ditemukan.', 404);
  }

  ensureNotLastActiveAdmin(db, existing, input.role, input.status);

  const username = input.username.trim().toLowerCase();
  const email = input.email.trim().toLowerCase();
  const dup = db
    .prepare('SELECT id FROM users WHERE (lower(username) = ? OR lower(email) = ?) AND id != ?')
    .get(username, email, userId);
  if (dup) {
    throw new ServiceError('Username atau email sudah digunakan oleh pengguna lain.', 409);
  }

  db.transaction(() => {
    db.prepare(`
      UPDATE users
      SET full_name = ?, username = ?, email = ?, role = ?, status = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(input.fullName.trim(), username, email, input.role, input.status, userId);

    const roleChanged = existing.role !== input.role;
    recordActivity(db, {
      user: actor,
      actionType: roleChanged ? 'ROLE_CHANGE' : 'UPDATE',
      module: 'Manajemen Pengguna',
      objectName: input.fullName.trim(),
      objectId: userId,
      description: roleChanged
        ? `Admin ${actor.fullName} mengubah peran ${input.fullName.trim()} dari ${existing.role} menjadi ${input.role}.`
        : `Admin ${actor.fullName} memperbarui data akun ${input.fullName.trim()} (${username}).`,
      previousData: {
        fullName: existing.full_name,
        username: existing.username,
        email: existing.email,
        role: existing.role,
        status: existing.status,
      },
      newData: {
        fullName: input.fullName.trim(),
        username,
        email,
        role: input.role,
        status: input.status,
      },
    });
  })();

  const updated = db
    .prepare('SELECT id, full_name, username, email, role, status, created_at, updated_at FROM users WHERE id = ?')
    .get(userId) as Record<string, unknown>;
  return mapUserRow(updated);
}

export function resetUserPassword(
  db: Database.Database,
  actor: AuthUser,
  userId: number,
  newPassword: string
) {
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    throw new ServiceError('Pengguna tidak ditemukan.', 404);
  }

  const hash = hashPassword(newPassword);
  db.transaction(() => {
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      hash,
      userId
    );
    recordActivity(db, {
      user: actor,
      actionType: 'RESET_PASSWORD',
      module: 'Manajemen Pengguna',
      objectName: String(existing.full_name),
      objectId: userId,
      description: `Admin ${actor.fullName} mereset kata sandi untuk akun ${existing.full_name} (${existing.username}).`,
    });
  })();
}

export function toggleUserStatus(
  db: Database.Database,
  actor: AuthUser,
  userId: number,
  nextStatus: 'ACTIVE' | 'INACTIVE'
): AuthUser {
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as
    | Record<string, unknown>
    | undefined;
  if (!existing) {
    throw new ServiceError('Pengguna tidak ditemukan.', 404);
  }

  ensureNotLastActiveAdmin(db, existing, existing.role as UserRole, nextStatus);

  db.transaction(() => {
    db.prepare(`UPDATE users SET status = ?, updated_at = datetime('now') WHERE id = ?`).run(
      nextStatus,
      userId
    );
    recordActivity(db, {
      user: actor,
      actionType: nextStatus === 'ACTIVE' ? 'ACTIVATE' : 'DEACTIVATE',
      module: 'Manajemen Pengguna',
      objectName: String(existing.full_name),
      objectId: userId,
      description:
        nextStatus === 'ACTIVE'
          ? `Admin ${actor.fullName} mengaktifkan kembali akun ${existing.full_name}.`
          : `Admin ${actor.fullName} menonaktifkan akun ${existing.full_name}.`,
      previousData: { status: existing.status },
      newData: { status: nextStatus },
    });
  })();

  const updated = db
    .prepare('SELECT id, full_name, username, email, role, status, created_at, updated_at FROM users WHERE id = ?')
    .get(userId) as Record<string, unknown>;
  return mapUserRow(updated);
}

// ============================================================================
// APP SETTINGS
// ============================================================================
export function getAppSettings(db: Database.Database): AppSettings {
  const rows = db.prepare('SELECT key, value FROM app_settings').all() as Array<{
    key: string;
    value: string;
  }>;
  const map = new Map(rows.map((r) => [r.key, r.value]));
  return {
    companyName: map.get('companyName') || 'Web Inventoris PeTIK Depok',
    defaultMinimumStock: Number(map.get('defaultMinimumStock') || 7),
    currency: map.get('currency') || 'IDR',
    lowStockAlertEnabled: (map.get('lowStockAlertEnabled') || 'true') === 'true',
    receiptMaxSizeMb: Number(map.get('receiptMaxSizeMb') || 5),
  };
}

export function updateAppSettings(
  db: Database.Database,
  actor: AuthUser,
  input: AppSettings
): AppSettings {
  const prev = getAppSettings(db);
  const upsert = db.prepare(`
    INSERT INTO app_settings (key, value, updated_at)
    VALUES (?, ?, datetime('now'))
    ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = datetime('now')
  `);

  db.transaction(() => {
    upsert.run('companyName', input.companyName.trim());
    upsert.run('defaultMinimumStock', String(input.defaultMinimumStock));
    upsert.run('currency', input.currency.trim() || 'IDR');
    upsert.run('lowStockAlertEnabled', String(Boolean(input.lowStockAlertEnabled)));
    upsert.run('receiptMaxSizeMb', String(input.receiptMaxSizeMb));

    recordActivity(db, {
      user: actor,
      actionType: 'UPDATE',
      module: 'Pengaturan',
      objectName: 'Pengaturan Aplikasi',
      description: `Admin ${actor.fullName} memperbarui pengaturan aplikasi.`,
      previousData: prev as unknown as Record<string, unknown>,
      newData: input as unknown as Record<string, unknown>,
    });
  })();

  return getAppSettings(db);
}
