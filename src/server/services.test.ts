import test from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs';
import { createDatabase } from './db';
import { createApiApp } from './app';
import {
  cancelOrReversePurchase,
  confirmPurchase,
  createItem,
  createManualStockIn,
  createManualStockOut,
  createPurchase,
  deleteItem,
  getItemDetail,
  listActivityLogs,
  listUsers,
  setItemArchiveState,
  toggleUserStatus,
} from './services';
import {
  createFixedAsset,
  deleteFixedAsset,
  getFixedAssetDetail,
  getFixedAssetReports,
  listAssetCategories,
  listFixedAssets,
  setFixedAssetArchiveState,
  updateFixedAsset,
} from './assetServices';

function createTestDb() {
  const db = createDatabase(':memory:');
  const admin = listUsers(db).find((u) => u.role === 'ADMIN')!;
  return { db, admin };
}

test('Stock In increases stock, Stock Out decreases stock and blocks exceeding available stock', () => {
  const { db, admin } = createTestDb();
  const created = createItem(db, admin, {
    code: 'TST-001',
    name: 'Barang Uji Stok',
    categoryId: 1,
    unit: 'Pcs',
    initialStock: 10,
    minimumStock: 7,
    location: 'Rak Uji',
  });
  assert.equal(created.currentStock, 10);

  const txIn = createManualStockIn(db, admin, {
    itemId: created.id,
    quantity: 5,
    transactionDate: '2026-12-01',
    description: 'Penambahan uji',
  });
  assert.equal(txIn.stockBefore, 10);
  assert.equal(txIn.stockAfter, 15);
  assert.equal(getItemDetail(db, created.id).item.currentStock, 15);

  // Exceeding stock must fail and leave stock untouched
  assert.throws(
    () =>
      createManualStockOut(db, admin, {
        itemId: created.id,
        quantity: 20,
        transactionDate: '2026-12-01',
        purpose: 'Melebihi stok',
      }),
    /Stok tidak mencukupi/
  );
  assert.equal(getItemDetail(db, created.id).item.currentStock, 15);

  const txOut = createManualStockOut(db, admin, {
    itemId: created.id,
    quantity: 9,
    transactionDate: '2026-12-01',
    purpose: 'Pemakaian operasional',
  });
  assert.equal(txOut.stockAfter, 6);
  assert.equal(getItemDetail(db, created.id).item.stockStatus, 'Menipis');
});

test('Purchase confirmation atomically generates Stock In once, prevents duplicates, and supports controlled reversal', () => {
  const { db, admin } = createTestDb();
  const item = createItem(db, admin, {
    code: 'TST-PUR',
    name: 'Kertas Uji Belanja',
    categoryId: 1,
    unit: 'Rim',
    initialStock: 2,
    minimumStock: 7,
    location: 'Rak B',
  });

  // 1. Draft purchase must NOT change stock
  const draft = createPurchase(db, admin, {
    purchaseDate: '2026-12-02',
    supplierName: 'Toko Uji Jaya',
    description: 'Pengadaan uji',
    items: [{ itemId: item.id, quantity: 10, unitPrice: 50000 }],
  });
  assert.equal(draft.status, 'Draft');
  assert.equal(draft.totalAmount, 500000);
  assert.equal(getItemDetail(db, item.id).item.currentStock, 2);

  // 2. Confirm purchase -> stock increases atomically & linked Stock In is created
  const confirmed = confirmPurchase(db, admin, draft.id);
  assert.equal(confirmed.status, 'Confirmed');
  assert.equal(confirmed.stockInGenerated, true);
  assert.equal(confirmed.linkedTransactions?.length, 1);
  assert.equal(confirmed.linkedTransactions?.[0].source, 'Belanja Bulanan');
  assert.equal(getItemDetail(db, item.id).item.currentStock, 12);

  // 3. Re-confirming must throw and NOT duplicate Stock In
  assert.throws(() => confirmPurchase(db, admin, draft.id), /sudah dikonfirmasi/);
  assert.equal(getItemDetail(db, item.id).item.currentStock, 12);

  // 4. Controlled reversal restores stock and preserves full transaction history
  const reversed = cancelOrReversePurchase(db, admin, draft.id, 'Kesalahan input supplier');
  assert.equal(reversed.status, 'Cancelled');
  assert.equal(getItemDetail(db, item.id).item.currentStock, 2);
  assert.equal(reversed.linkedTransactions?.length, 2); // original IN + reversal OUT
});

test('Item with historical transactions cannot be deleted, only archived; last active Admin cannot be deactivated', () => {
  const { db, admin } = createTestDb();
  const item = createItem(db, admin, {
    code: 'TST-DEL',
    name: 'Barang Riwayat',
    categoryId: 1,
    unit: 'Pcs',
    initialStock: 5,
    minimumStock: 7,
    location: 'Rak C',
  });

  // Initial stock > 0 created a Stock In transaction, so deletion must be blocked
  assert.throws(() => deleteItem(db, admin, item.id), /tidak dapat dihapus permanen/);

  const archived = setItemArchiveState(db, admin, item.id, true);
  assert.equal(archived.isArchived, true);

  // Prevent deactivating last active Admin
  assert.throws(() => toggleUserStatus(db, admin, admin.id, 'INACTIVE'), /Admin aktif terakhir/);

  // Activity logs recorded automatically
  const logs = listActivityLogs(db, { pageSize: 20 });
  assert.ok(logs.data.some((l) => l.actionType === 'ARCHIVE' && l.objectId === 'TST-DEL'));
});

test('Initial database has zero dummy items/assets and auto-generates sequential IDs (BRG-0001, AST-0001) when creating records', () => {
  const { db, admin } = createTestDb();
  assert.equal(admin.username, 'ilhamkuro');

  const firstItem = createItem(db, admin, {
    name: 'Barang Otomatis Pertama',
    categoryId: 1,
    unit: 'Pcs',
    initialStock: 5,
    minimumStock: 3,
    location: 'Rak A-01',
  });
  assert.equal(firstItem.code, 'BRG-0001');

  const secondItem = createItem(db, admin, {
    name: 'Barang Otomatis Kedua',
    categoryId: 1,
    unit: 'Box',
    initialStock: 10,
    minimumStock: 4,
    location: 'Rak A-02',
  });
  assert.equal(secondItem.code, 'BRG-0002');
});

test('Fixed Asset Management ("Inventori Aset") keeps assets separate from regular inventory, enforces Land non-depreciable default, auto-generates AST-0001, and protects assets with history from deletion', () => {
  const { db, admin } = createTestDb();
  const categories = listAssetCategories(db);
  const landCat = categories.find((c) => c.name === 'Tanah')!;
  const computerCat = categories.find((c) => c.name.includes('Komputer'))!;

  // Verify database starts with 0 dummy assets
  assert.equal(listFixedAssets(db).summary.totalAssets, 0);

  // 1. Land asset defaults to non-depreciable ("Tidak Disusutkan") and auto-fills AST-0001
  const landAsset = createFixedAsset(db, admin, {
    name: 'Tanah Kavling Gudang Barat',
    categoryId: landCat.id,
    specification: 'Luas 450 m2 SHGB',
    location: 'Kawasan Industri Barat',
    purchaseDate: '2022-03-01',
    purchasePrice: 900_000_000,
  });
  assert.equal(landAsset.code, 'AST-0001');
  assert.equal(landAsset.isDepreciable, false);
  assert.equal(landAsset.assetStatus, 'Tidak Disusutkan');
  assert.equal(landAsset.currentBookValue, 900_000_000);

  // Freshly created asset without modification history records can be deleted cleanly
  deleteFixedAsset(db, admin, landAsset.id);

  // 2. Depreciable asset creation & update creates history -> blocks permanent deletion
  const serverAsset = createFixedAsset(db, admin, {
    code: 'AST-TST-SRV',
    name: 'Server Database Backup',
    categoryId: computerCat.id,
    specification: '2U Rack Server 64GB RAM',
    location: 'Ruang Server',
    purchaseDate: '2024-01-15',
    purchasePrice: 40_000_000,
    usefulLifeYears: 4,
    residualValue: 4_000_000,
    isDepreciable: true,
  });
  assert.equal(serverAsset.isDepreciable, true);
  assert.equal(serverAsset.annualDepreciation, 9_000_000);
  assert.equal(serverAsset.assetStatus, 'Dalam Penyusutan');

  // Create another active asset to verify summary and reports after archiving serverAsset
  createFixedAsset(db, admin, {
    name: 'Laptop Operasional Gudang',
    categoryId: computerCat.id,
    specification: 'Core i7 16GB RAM',
    location: 'Gudang Utama',
    purchaseDate: '2025-01-10',
    purchasePrice: 15_000_000,
    usefulLifeYears: 4,
    residualValue: 1_500_000,
    isDepreciable: true,
  });

  // Updating the asset records an asset_histories entry
  const updated = updateFixedAsset(db, admin, serverAsset.id, {
    code: 'AST-TST-SRV',
    name: 'Server Database Backup Utama',
    categoryId: computerCat.id,
    specification: '2U Rack Server 128GB RAM Upgrade',
    location: 'Ruang Server Utama',
    purchaseDate: '2024-01-15',
    purchasePrice: 40_000_000,
    usefulLifeYears: 4,
    residualValue: 4_000_000,
    isDepreciable: true,
  });
  assert.equal(updated.location, 'Ruang Server Utama');
  assert.ok((getFixedAssetDetail(db, serverAsset.id).histories.length ?? 0) >= 1);

  // Now deleting must be blocked with HAS_ASSET_HISTORY
  assert.throws(() => deleteFixedAsset(db, admin, serverAsset.id), /tidak dapat dihapus permanen/);

  // Archiving works and preserves history
  const archivedAsset = setFixedAssetArchiveState(db, admin, serverAsset.id, true);
  assert.equal(archivedAsset.isArchived, true);

  // Verify summary & reports calculate from actual DB records
  const listed = listFixedAssets(db);
  assert.equal(listed.summary.totalAssets, 1);
  const report = getFixedAssetReports(db);
  assert.ok(report.byCategory.length > 0);
  assert.ok(report.byLocation.length > 0);
});

test('Direct Admin login (ilhamkuro / bismillah 112233), Admin adding USER role in Manajemen Pengguna, and HTTP 403 enforcement for USER role on write routes', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'inv-test-'));
  const db = createDatabase(':memory:', tmpDir);
  const app = createApiApp(db, tmpDir);

  const server = await new Promise<import('node:http').Server>((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });

  try {
    const addr = server.address() as { port: number };
    const base = `http://127.0.0.1:${addr.port}`;

    // 1. Setup status should immediately return needsSetup: false (direct login screen)
    const statusRes = await fetch(`${base}/api/auth/setup-status`);
    assert.equal(statusRes.status, 200);
    const statusData = (await statusRes.json()) as { needsSetup: boolean };
    assert.equal(statusData.needsSetup, false);

    // 2. Direct login as default Admin: ilhamkuro / bismillah 112233
    const loginAdminRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'ilhamkuro', password: 'bismillah 112233' }),
    });
    assert.equal(loginAdminRes.status, 200);
    const adminAuth = (await loginAdminRes.json()) as {
      token: string;
      user: { username: string; role: string };
    };
    assert.equal(adminAuth.user.username, 'ilhamkuro');
    assert.equal(adminAuth.user.role, 'ADMIN');

    // 3. Admin adds a new USER role account in Manajemen Pengguna
    const createUserRes = await fetch(`${base}/api/users`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${adminAuth.token}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        fullName: 'Sari Wulandari',
        username: 'sariuser',
        email: 'sari@inventaris.id',
        password: 'user-password-123',
        role: 'USER',
        status: 'ACTIVE',
      }),
    });
    assert.equal(createUserRes.status, 201);

    // 4. Login as the newly created read-only User (sariuser)
    const loginUserRes = await fetch(`${base}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: 'sariuser', password: 'user-password-123' }),
    });
    assert.equal(loginUserRes.status, 200);
    const userAuth = (await loginUserRes.json()) as { token: string; user: { role: string } };
    assert.equal(userAuth.user.role, 'USER');

    // User CAN read dashboard, items, and fixed assets
    const dashRes = await fetch(`${base}/api/dashboard`, {
      headers: { Authorization: `Bearer ${userAuth.token}` },
    });
    assert.equal(dashRes.status, 200);

    const assetsRes = await fetch(`${base}/api/assets`, {
      headers: { Authorization: `Bearer ${userAuth.token}` },
    });
    assert.equal(assetsRes.status, 200);

    // User gets HTTP 403 on write operations & Admin-only routes
    const writeEndpoints: Array<[string, string, unknown]> = [
      ['POST', '/api/items', { code: 'NO-1', name: 'X', categoryId: 1, unit: 'Pcs', initialStock: 1, minimumStock: 7, location: 'A' }],
      ['POST', '/api/stock-in', { itemId: 1, quantity: 1, transactionDate: '2026-12-01', description: 'X' }],
      ['POST', '/api/stock-out', { itemId: 1, quantity: 1, transactionDate: '2026-12-01', purpose: 'X' }],
      ['POST', '/api/purchases', { purchaseDate: '2026-12-01', supplierName: 'S', items: [{ itemId: 1, quantity: 1, unitPrice: 100 }] }],
      ['GET', '/api/users', undefined],
      ['PUT', '/api/settings', { companyName: 'Hack', defaultMinimumStock: 5, currency: 'IDR', lowStockAlertEnabled: true, receiptMaxSizeMb: 5 }],
      ['POST', '/api/assets', { code: 'AST-HACK', name: 'Aset', categoryId: 1, specification: 'Spec', location: 'Loc', purchaseDate: '2026-01-01', purchasePrice: 1000000 }],
      ['PUT', '/api/assets/1', { code: 'AST-001', name: 'Aset', categoryId: 1, specification: 'Spec', location: 'Loc', purchaseDate: '2026-01-01', purchasePrice: 1000000 }],
      ['DELETE', '/api/assets/1', undefined],
      ['PUT', '/api/assets/settings', { defaultMethod: 'STRAIGHT_LINE', timeBasis: 'MONTHLY', landNonDepreciableDefault: true, defaultResidualPercentage: 10 }],
    ];

    for (const [method, url, body] of writeEndpoints) {
      const r = await fetch(`${base}${url}`, {
        method,
        headers: {
          Authorization: `Bearer ${userAuth.token}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
      assert.equal(r.status, 403, `Expected 403 for USER ${method} ${url}, got ${r.status}`);
    }

    // Even Admin cannot delete Activity Log
    const delLogRes = await fetch(`${base}/api/activity-logs/1`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminAuth.token}` },
    });
    assert.equal(delLogRes.status, 403);
  } finally {
    server.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

