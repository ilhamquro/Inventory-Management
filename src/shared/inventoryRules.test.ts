import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateAssetDepreciation,
  calculatePurchaseItemSubtotal,
  calculatePurchaseTotal,
  calculateStockIn,
  calculateStockOut,
  getStockStatus,
  isLandCategoryName,
  validateReceiptFile,
} from './inventoryRules';

test('getStockStatus classifies Aman, Menipis, and Habis with default and custom minimumStock', () => {
  assert.equal(getStockStatus(0), 'Habis');
  assert.equal(getStockStatus(1), 'Menipis');
  assert.equal(getStockStatus(7), 'Menipis');
  assert.equal(getStockStatus(8), 'Aman');

  // Custom minimum stock threshold
  assert.equal(getStockStatus(10, 12), 'Menipis');
  assert.equal(getStockStatus(13, 12), 'Aman');
  assert.equal(getStockStatus(0, 12), 'Habis');
});

test('calculateStockIn increments stock and rejects non-positive quantities', () => {
  assert.equal(calculateStockIn(10, 5), 15);
  assert.equal(calculateStockIn(0, 20), 20);
  assert.throws(() => calculateStockIn(10, 0));
  assert.throws(() => calculateStockIn(10, -3));
});

test('calculateStockOut decrements stock and blocks exceeding available stock', () => {
  assert.equal(calculateStockOut(15, 5), 10);
  assert.equal(calculateStockOut(5, 5), 0);
  assert.throws(() => calculateStockOut(5, 6), /Stok tidak mencukupi/);
  assert.throws(() => calculateStockOut(0, 1), /Stok tidak mencukupi/);
  assert.throws(() => calculateStockOut(10, 0));
});

test('calculatePurchaseItemSubtotal and calculatePurchaseTotal compute exact totals', () => {
  assert.equal(calculatePurchaseItemSubtotal(4, 58000), 232000);
  assert.equal(
    calculatePurchaseTotal([
      { quantity: 4, unitPrice: 58000 },
      { quantity: 10, unitPrice: 12500 },
    ]),
    357000
  );
  assert.throws(() => calculatePurchaseItemSubtotal(0, 50000));
  assert.throws(() => calculatePurchaseItemSubtotal(2, -100));
});

test('validateReceiptFile checks extension, MIME type, size, and magic bytes', () => {
  const validPng = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const validPdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]);
  const validJpg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
  const fakeScript = new Uint8Array([0x3c, 0x73, 0x63, 0x72, 0x69, 0x70, 0x74]);

  assert.equal(validateReceiptFile('nota.png', 'image/png', validPng).ok, true);
  assert.equal(validateReceiptFile('struk.pdf', 'application/pdf', validPdf).ok, true);
  assert.equal(validateReceiptFile('foto.jpeg', 'image/jpeg', validJpg).ok, true);

  // Reject spoofed extension / magic bytes
  assert.equal(validateReceiptFile('evil.png', 'image/png', fakeScript).ok, false);
  // Reject disallowed extension
  assert.equal(validateReceiptFile('script.html', 'text/html', fakeScript).ok, false);
  // Reject oversized file
  assert.equal(validateReceiptFile('big.png', 'image/png', validPng, 4).ok, false);
});

test('calculateAssetDepreciation handles Straight Line formula, residual value floor, 100% cap, and non-depreciable Land', () => {
  assert.equal(isLandCategoryName('Tanah'), true);
  assert.equal(isLandCategoryName('Lahan Parkir'), true);
  assert.equal(isLandCategoryName('Komputer & Server'), false);

  // 1. Non-depreciable asset (e.g. Land)
  const landDep = calculateAssetDepreciation({
    purchasePrice: 2_500_000_000,
    residualValue: 2_500_000_000,
    usefulLifeYears: 0,
    purchaseDate: '2020-01-15',
    referenceDate: '2026-01-15',
    isDepreciable: false,
  });
  assert.equal(landDep.assetStatus, 'Tidak Disusutkan');
  assert.equal(landDep.depreciationPercentage, 0);
  assert.equal(landDep.accumulatedDepreciation, 0);
  assert.equal(landDep.currentBookValue, 2_500_000_000);
  assert.equal(landDep.depreciationEndDate, null);

  // 2. Straight Line asset halfway through useful life (2 of 4 years)
  // Annual Depreciation = (100,000,000 - 20,000,000) / 4 = 20,000,000
  // Accumulated = 20,000,000 * 2 = 40,000,000 (50%)
  // Current Book Value = 100,000,000 - 40,000,000 = 60,000,000
  const activeDep = calculateAssetDepreciation({
    purchasePrice: 100_000_000,
    residualValue: 20_000_000,
    usefulLifeYears: 4,
    purchaseDate: '2024-06-01',
    referenceDate: '2026-06-01',
    isDepreciable: true,
    depreciationMethod: 'STRAIGHT_LINE',
    timeBasis: 'MONTHLY',
  });
  assert.equal(activeDep.annualDepreciation, 20_000_000);
  assert.equal(activeDep.accumulatedDepreciation, 40_000_000);
  assert.equal(activeDep.currentBookValue, 60_000_000);
  assert.equal(activeDep.depreciationPercentage, 50);
  assert.equal(activeDep.assetStatus, 'Dalam Penyusutan');
  assert.equal(activeDep.depreciationEndDate, '2028-06-01');

  // 3. Completed depreciation clamps at 100% and never drops below residual value
  const finishedDep = calculateAssetDepreciation({
    purchasePrice: 50_000_000,
    residualValue: 5_000_000,
    usefulLifeYears: 4,
    purchaseDate: '2019-01-10',
    referenceDate: '2026-06-01',
    isDepreciable: true,
  });
  assert.equal(finishedDep.depreciationPercentage, 100);
  assert.equal(finishedDep.accumulatedDepreciation, 45_000_000);
  assert.equal(finishedDep.currentBookValue, 5_000_000);
  assert.equal(finishedDep.assetStatus, 'Selesai');
});
