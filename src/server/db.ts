import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { hashPassword } from './auth.ts';

function buildMinimalReceiptPng(): Buffer {
  // Valid minimal 1x1 crisp light-gray PNG binary buffer for seeded demo receipts
  return Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
    'base64'
  );
}

function buildSampleReceiptPdf(purchaseNumber: string, supplier: string, totalText: string): Buffer {
  const safeText = `${purchaseNumber} - ${supplier} - Total ${totalText}`.replace(/[()\\]/g, '');
  const content = `BT /F1 14 Tf 50 720 Td (BUKTI BELANJA BULANAN - INVENTARISPRO) Tj 0 -28 Td /F1 11 Tf (${safeText}) Tj 0 -20 Td (Dokumen struk resmi tersimpan dalam sistem inventaris.) Tj ET`;
  const pdf = [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [3 0 R] /Count 1 >> endobj',
    '3 0 obj << /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >> endobj',
    `4 0 obj << /Length ${Buffer.byteLength(content, 'utf8')} >> stream\n${content}\nendstream endobj`,
    '5 0 obj << /Type /Font /Subtype /Type1 /BaseFont /Helvetica >> endobj',
    'xref',
    '0 6',
    '0000000000 65535 f ',
    '0000000010 00000 n ',
    '0000000060 00000 n ',
    '0000000117 00000 n ',
    '0000000248 00000 n ',
    '0000000490 00000 n ',
    'trailer << /Size 6 /Root 1 0 R >>',
    'startxref',
    '560',
    '%%EOF',
  ].join('\n');
  return Buffer.from(pdf, 'utf8');
}

export function createDatabase(dbPath: string, uploadsDir?: string): Database.Database {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  if (uploadsDir) {
    fs.mkdirSync(uploadsDir, { recursive: true });
  }

  const db = new Database(dbPath);
  db.pragma('foreign_keys = ON');
  if (dbPath !== ':memory:') {
    db.pragma('journal_mode = WAL');
  }

  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      full_name TEXT NOT NULL,
      username TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL CHECK (role IN ('ADMIN', 'USER')),
      status TEXT NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'INACTIVE')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category_id INTEGER NOT NULL REFERENCES categories(id) ON DELETE RESTRICT,
      unit TEXT NOT NULL,
      current_stock INTEGER NOT NULL DEFAULT 0 CHECK (current_stock >= 0),
      minimum_stock INTEGER NOT NULL DEFAULT 7 CHECK (minimum_stock >= 0),
      location TEXT NOT NULL,
      description TEXT,
      is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchases (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_number TEXT NOT NULL UNIQUE,
      purchase_date TEXT NOT NULL,
      supplier_name TEXT NOT NULL,
      description TEXT,
      total_amount REAL NOT NULL DEFAULT 0 CHECK (total_amount >= 0),
      receipt_filename TEXT,
      receipt_original_name TEXT,
      receipt_mime TEXT,
      status TEXT NOT NULL DEFAULT 'Draft' CHECK (status IN ('Draft', 'Confirmed', 'Cancelled')),
      stock_in_generated INTEGER NOT NULL DEFAULT 0 CHECK (stock_in_generated IN (0, 1)),
      reversed_at TEXT,
      reversal_reason TEXT,
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      confirmed_by INTEGER REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS purchase_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      purchase_id INTEGER NOT NULL REFERENCES purchases(id) ON DELETE CASCADE,
      item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      unit TEXT NOT NULL,
      unit_price REAL NOT NULL CHECK (unit_price >= 0),
      subtotal REAL NOT NULL CHECK (subtotal >= 0)
    );

    CREATE TABLE IF NOT EXISTS stock_transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_code TEXT NOT NULL UNIQUE,
      item_id INTEGER NOT NULL REFERENCES items(id) ON DELETE RESTRICT,
      type TEXT NOT NULL CHECK (type IN ('IN', 'OUT')),
      quantity INTEGER NOT NULL CHECK (quantity > 0),
      stock_before INTEGER NOT NULL CHECK (stock_before >= 0),
      stock_after INTEGER NOT NULL CHECK (stock_after >= 0),
      transaction_date TEXT NOT NULL,
      source TEXT NOT NULL DEFAULT 'Manual',
      purpose_or_description TEXT NOT NULL DEFAULT '',
      purchase_id INTEGER REFERENCES purchases(id) ON DELETE RESTRICT,
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS activity_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      user_name TEXT NOT NULL,
      action_type TEXT NOT NULL,
      module TEXT NOT NULL,
      object_name TEXT NOT NULL,
      object_id TEXT,
      description TEXT NOT NULL,
      previous_data TEXT,
      new_data TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS asset_categories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL UNIQUE,
      default_depreciable INTEGER NOT NULL DEFAULT 1 CHECK (default_depreciable IN (0, 1)),
      default_useful_life_years INTEGER NOT NULL DEFAULT 5 CHECK (default_useful_life_years >= 0),
      description TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS assets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      code TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      category_id INTEGER NOT NULL REFERENCES asset_categories(id) ON DELETE RESTRICT,
      specification TEXT NOT NULL DEFAULT '',
      location TEXT NOT NULL,
      purchase_date TEXT NOT NULL,
      purchase_price REAL NOT NULL DEFAULT 0 CHECK (purchase_price >= 0),
      useful_life_years INTEGER NOT NULL DEFAULT 0 CHECK (useful_life_years >= 0),
      residual_value REAL NOT NULL DEFAULT 0 CHECK (residual_value >= 0),
      depreciation_method TEXT NOT NULL DEFAULT 'STRAIGHT_LINE' CHECK (depreciation_method IN ('STRAIGHT_LINE', 'DECLINING_BALANCE')),
      is_depreciable INTEGER NOT NULL DEFAULT 1 CHECK (is_depreciable IN (0, 1)),
      is_archived INTEGER NOT NULL DEFAULT 0 CHECK (is_archived IN (0, 1)),
      created_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS asset_histories (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE RESTRICT,
      action_type TEXT NOT NULL,
      summary TEXT NOT NULL,
      changed_by INTEGER NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE INDEX IF NOT EXISTS idx_items_category ON items(category_id);
    CREATE INDEX IF NOT EXISTS idx_items_archived ON items(is_archived);
    CREATE INDEX IF NOT EXISTS idx_tx_item ON stock_transactions(item_id);
    CREATE INDEX IF NOT EXISTS idx_tx_type_date ON stock_transactions(type, transaction_date);
    CREATE INDEX IF NOT EXISTS idx_tx_purchase ON stock_transactions(purchase_id);
    CREATE INDEX IF NOT EXISTS idx_purchases_date_status ON purchases(purchase_date, status);
    CREATE INDEX IF NOT EXISTS idx_purchase_items_purchase ON purchase_items(purchase_id);
    CREATE INDEX IF NOT EXISTS idx_activity_created ON activity_logs(created_at DESC);
    CREATE INDEX IF NOT EXISTS idx_activity_module ON activity_logs(module, action_type);
    CREATE INDEX IF NOT EXISTS idx_assets_category ON assets(category_id);
    CREATE INDEX IF NOT EXISTS idx_assets_archived ON assets(is_archived);
    CREATE INDEX IF NOT EXISTS idx_asset_histories_asset ON asset_histories(asset_id);
  `);

  seedInitialData(db, uploadsDir);
  seedFixedAssetsData(db);
  return db;
}

function seedInitialData(db: Database.Database, _uploadsDir?: string) {
  const defaultAdminPass = process.env.ADMIN_PASSCODE?.trim() || 'bismillah 112233';
  const adminHash = hashPassword(defaultAdminPass);

  const existingIlhamKuro = db
    .prepare('SELECT id FROM users WHERE lower(username) = ?')
    .get('ilhamkuro') as { id: number } | undefined;

  const userCount = (db.prepare('SELECT COUNT(*) as cnt FROM users').get() as { cnt: number }).cnt;

  if (userCount > 0) {
    if (!existingIlhamKuro) {
      db.prepare(`
        INSERT INTO users (full_name, username, email, password_hash, role, status)
        VALUES (?, ?, ?, ?, 'ADMIN', 'ACTIVE')
      `).run('Ilham Kuro', 'ilhamkuro', 'ilhamkuro@inventaris.id', adminHash);
    }
    db.prepare(`
      UPDATE app_settings
      SET value = 'Web Inventoris PeTIK Depok'
      WHERE key = 'companyName' AND value = 'PT Nusantara Logistik Mandiri'
    `).run();
    return;
  }

  const seedTx = db.transaction(() => {
    // 1. Seed Default Admin Account (username: ilhamkuro)
    db.prepare(`
      INSERT INTO users (full_name, username, email, password_hash, role, status)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(
      'Ilham Kuro',
      'ilhamkuro',
      'ilhamkuro@inventaris.id',
      adminHash,
      'ADMIN',
      'ACTIVE'
    );

    // 2. Seed App Settings
    const insertSetting = db.prepare(`
      INSERT INTO app_settings (key, value) VALUES (?, ?)
      ON CONFLICT(key) DO NOTHING
    `);
    insertSetting.run('companyName', 'Web Inventoris PeTIK Depok');
    insertSetting.run('defaultMinimumStock', '7');
    insertSetting.run('currency', 'IDR');
    insertSetting.run('lowStockAlertEnabled', 'true');
    insertSetting.run('receiptMaxSizeMb', '5');

    // 3. Seed Default Item Categories (no dummy items, transactions, or purchases)
    const insertCategory = db.prepare(`
      INSERT INTO categories (name, description) VALUES (?, ?)
      ON CONFLICT(name) DO NOTHING
    `);
    insertCategory.run('Alat Tulis Kantor', 'Kertas, pulpen, map, dan kebutuhan administrasi');
    insertCategory.run('Elektronik & IT', 'Aksesori komputer, tinta printer, kabel, dan baterai');
    insertCategory.run('Kemasan & Logistik', 'Kardus packing, lakban, bubble wrap, dan label pengiriman');
    insertCategory.run('Kebersihan & Pantry', 'Tisu, sabun cuci tangan, dan perlengkapan ruang kerja');
  });

  seedTx();
}

function seedFixedAssetsData(db: Database.Database) {
  const catCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM asset_categories').get() as { cnt: number }
  ).cnt;
  if (catCount > 0) {
    return;
  }

  const seedAssetsTx = db.transaction(() => {
    const upsertSetting = db.prepare(`
      INSERT INTO app_settings (key, value, updated_at)
      VALUES (?, ?, datetime('now'))
      ON CONFLICT(key) DO NOTHING
    `);
    upsertSetting.run('asset_default_depreciation_method', 'STRAIGHT_LINE');
    upsertSetting.run('asset_depreciation_time_basis', 'MONTHLY');
    upsertSetting.run('asset_land_non_depreciable_default', 'true');
    upsertSetting.run('asset_default_residual_percentage', '10');

    const insertAssetCategory = db.prepare(`
      INSERT INTO asset_categories (name, default_depreciable, default_useful_life_years, description)
      VALUES (?, ?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET description = excluded.description
    `);

    const categoriesSeed: Array<[string, number, number, string]> = [
      ['Tanah', 0, 0, 'Lahan dan kavling tanah milik organisasi (tidak disusutkan secara default)'],
      ['Bangunan & Gedung', 1, 20, 'Gedung kantor, gudang logistik, dan fasilitas bangunan permanen'],
      ['Kendaraan Operasional', 1, 8, 'Mobil boks distribusi, kendaraan operasional, dan armada kurir'],
      ['Komputer & Server', 1, 4, 'Workstation desktop, server on-premise, dan perangkat jaringan'],
      ['Laptop & Perangkat Mobile', 1, 4, 'Laptop staf, tablet gudang, dan terminal scanner'],
      ['Printer & Pemindai', 1, 4, 'Printer laser, printer dokumen berkapasitas tinggi, dan scanner'],
      ['Furnitur & Meubelair', 1, 8, 'Meja kerja, kursi ergonomis, lemari arsip besi, dan rak rapat'],
      ['Peralatan Kantor', 1, 5, 'Mesin penghancur kertas, proyektor, AC ruang kerja, dan UPS'],
    ];

    for (const [name, dep, life, desc] of categoriesSeed) {
      insertAssetCategory.run(name, dep, life, desc);
    }
  });

  seedAssetsTx();
}

