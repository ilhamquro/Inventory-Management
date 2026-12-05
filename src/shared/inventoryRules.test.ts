import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAssetQrScanUrl,
  buildHierarchicalLocationPath,
  buildLocationQrScanUrl,
  calculateAssetDepreciation,
  calculatePurchaseItemSubtotal,
  calculatePurchaseTotal,
  calculateRestockNeeded,
  calculateStockIn,
  calculateStockOut,
  formatAssetQrPayload,
  formatLeafLocationName,
  formatLocationTransferSummary,
  formatRestockRecommendation,
  getStockStatus,
  inferLocationIconKey,
  isLandCategoryName,
  parseAssetQrScanParams,
  parseLocationQrScanParams,
  parseLocationTransferSummary,
  validateReceiptFile,
} from './inventoryRules';

test('getStockStatus classifies Healthy, Warning, and Out of Stock with default and custom minimumStock', () => {
  assert.equal(getStockStatus(0), 'Out of Stock');
  assert.equal(getStockStatus(1), 'Warning');
  assert.equal(getStockStatus(7), 'Warning');
  assert.equal(getStockStatus(8), 'Healthy');

  // Custom minimum stock threshold
  assert.equal(getStockStatus(10, 12), 'Warning');
  assert.equal(getStockStatus(13, 12), 'Healthy');
  assert.equal(getStockStatus(0, 12), 'Out of Stock');
});

test('calculateRestockNeeded and formatRestockRecommendation compute exact restock quantity to reach Healthy status', () => {
  // User example: Kopi sisa 1 sedangkan stok minimal 2 -> perlu di-stok lagi sebanyak 2
  assert.equal(calculateRestockNeeded(1, 2), 2);
  assert.equal(
    formatRestockRecommendation({ name: 'Kopi', currentStock: 1, minimumStock: 2 }),
    'Kopi sisa 1 sedangkan stok minimal 2, maka Kopi perlu di-stok lagi sebanyak 2'
  );
  assert.equal(
    formatRestockRecommendation({ name: 'Kopi', currentStock: 1, minimumStock: 2, unit: 'pack' }),
    'Kopi sisa 1 sedangkan stok minimal 2, maka Kopi perlu di-stok lagi sebanyak 2 pack'
  );

  // Out of stock item (0 with minimum 2 -> needs 3 to reach > 2)
  assert.equal(calculateRestockNeeded(0, 2), 3);
  // Item exactly at minimum stock (2 with minimum 2 -> Warning -> needs 1 to reach 3)
  assert.equal(calculateRestockNeeded(2, 2), 1);
  // Healthy item (3 with minimum 2 -> needs 0)
  assert.equal(calculateRestockNeeded(3, 2), 0);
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

test('formatLocationTransferSummary and parseLocationTransferSummary round-trip location transfers accurately', () => {
  const summaryWithNotes = formatLocationTransferSummary(
    'Gudang Utama',
    'Kantor - Ruang Meeting',
    'Untuk fasilitas rapat'
  );
  assert.equal(
    summaryWithNotes,
    'Perpindahan lokasi dari "Gudang Utama" ke "Kantor - Ruang Meeting" — Catatan: Untuk fasilitas rapat'
  );

  const parsedWithNotes = parseLocationTransferSummary(summaryWithNotes);
  assert.deepEqual(parsedWithNotes, {
    previousLocation: 'Gudang Utama',
    newLocation: 'Kantor - Ruang Meeting',
    notes: 'Untuk fasilitas rapat',
    status: 'APPROVED',
  });

  const summaryNoNotes = formatLocationTransferSummary('Lantai 1', 'Kantor - Ruang Meeting');
  const parsedNoNotes = parseLocationTransferSummary(summaryNoNotes);
  assert.deepEqual(parsedNoNotes, {
    previousLocation: 'Lantai 1',
    newLocation: 'Kantor - Ruang Meeting',
    notes: '',
    status: 'APPROVED',
  });

  const draftSummary = formatLocationTransferSummary(
    'PeTIK Depok - Dapur',
    'PeTIK Depok - Asrama - Religius',
    'Menunggu persetujuan',
    true
  );
  assert.equal(
    draftSummary,
    'Draft perpindahan lokasi dari "PeTIK Depok - Dapur" ke "PeTIK Depok - Asrama - Religius" — Catatan: Menunggu persetujuan'
  );
  assert.deepEqual(parseLocationTransferSummary(draftSummary), {
    previousLocation: 'PeTIK Depok - Dapur',
    newLocation: 'PeTIK Depok - Asrama - Religius',
    notes: 'Menunggu persetujuan',
    status: 'DRAFT',
  });
});

test('formatLeafLocationName extracts the last location segment and truncates over 10 words', () => {
  assert.equal(formatLeafLocationName('PeTIK Depok - Asrama - Religius'), 'Religius');
  assert.equal(formatLeafLocationName('PeTIK Depok - Dapur'), 'Dapur');
  assert.equal(formatLeafLocationName('PeTIK Depok - Gedung PLN Pintar - Lab PSJ'), 'Lab PSJ');
  assert.equal(formatLeafLocationName('PeTIK Depok'), 'PeTIK Depok');
  assert.equal(
    formatLeafLocationName(
      'PeTIK Depok - Ruang Server Utama Gedung Satu Dua Tiga Empat Lima Enam Tujuh Delapan'
    ),
    'Ruang Server Utama Gedung Satu Dua Tiga Empat Lima Enam...'
  );
});

test('buildAssetQrScanUrl and parseAssetQrScanParams generate a scannable browser URL and parse asset information accurately', () => {
  const url = buildAssetQrScanUrl(
    {
      id: 7,
      code: 'AST-0001',
      name: 'Meja Meeting',
      categoryName: 'Furnitur & Meubelair',
      location: 'Kantor - Ruang Meeting',
      purchaseDate: '2026-12-04',
      purchaseSource: 'Tokopedia Official',
      purchasePrice: 15_000_000,
      warrantyPeriod: '1 Tahun',
      specification: 'Kayu Jati 240x120cm',
    },
    'https://ais-dev-bsmips3626kh6elvbnggoy-1010505897105.asia-southeast1.run.app'
  );

  // Converts ais-dev- to public ais-pre- URL so smartphones can open it in browser
  assert.match(
    url,
    /^https:\/\/ais-pre-bsmips3626kh6elvbnggoy-1010505897105\.asia-southeast1\.run\.app\/\?qr=1/
  );
  assert.equal(
    formatAssetQrPayload(
      {
        id: 7,
        code: 'AST-0001',
        name: 'Meja Meeting',
        categoryName: 'Furnitur & Meubelair',
        location: 'Kantor - Ruang Meeting',
        purchaseDate: '2026-12-04',
        purchaseSource: 'Tokopedia Official',
        purchasePrice: 15_000_000,
        warrantyPeriod: '1 Tahun',
        specification: 'Kayu Jati 240x120cm',
      },
      'https://ais-dev-bsmips3626kh6elvbnggoy-1010505897105.asia-southeast1.run.app'
    ),
    url
  );

  const parsedUrl = new URL(url);
  const parsed = parseAssetQrScanParams(parsedUrl.search);
  assert.ok(parsed);
  assert.equal(parsed.id, 7);
  assert.equal(parsed.code, 'AST-0001');
  assert.equal(parsed.name, 'Meja Meeting');
  assert.equal(parsed.categoryName, 'Furnitur & Meubelair');
  assert.equal(parsed.location, 'Kantor - Ruang Meeting');
  assert.equal(parsed.purchaseYear, '2026');
  assert.equal(parsed.purchaseSource, 'Tokopedia Official');
  assert.equal(parsed.warrantyPeriod, '1 Tahun');
  assert.equal(parsed.purchasePrice, 15_000_000);
  assert.equal(parsed.specification, 'Kayu Jati 240x120cm');
  assert.match(
    parsed.headlineSummary,
    /Meja Meeting — Lokasi di Kantor - Ruang Meeting, Pembelian Tahun 2026/
  );
});

test('buildHierarchicalLocationPath, inferLocationIconKey, buildLocationQrScanUrl, and parseLocationQrScanParams handle multi-level parent-child locations and QR payloads', () => {
  const existing = [
    { id: 1, name: 'PeTIK', parentId: 0 },
    { id: 2, name: 'Kantor', parentId: 1 },
  ];

  // Root parent: PeTIK -> child: Kantor -> grandchild: Ruang Meeting
  assert.equal(buildHierarchicalLocationPath('PeTIK', 0, existing, 1), 'PeTIK');
  assert.equal(buildHierarchicalLocationPath('Kantor', 1, existing, 2), 'PeTIK - Kantor');
  assert.equal(
    buildHierarchicalLocationPath('Ruang Meeting', 2, existing, 3),
    'PeTIK - Kantor - Ruang Meeting'
  );

  // Icon inference
  assert.equal(inferLocationIconKey('Parkiran Motor'), 'parking');
  assert.equal(inferLocationIconKey('Taman Depan'), 'park');
  assert.equal(inferLocationIconKey('PeTIK - Kantor - Ruang Meeting'), 'meeting');

  // Location QR scan URL & parser
  const locQrUrl = buildLocationQrScanUrl(
    {
      id: 3,
      name: 'Ruang Meeting',
      fullPath: 'PeTIK - Kantor - Ruang Meeting',
      description: 'Ruang rapat utama lantai 1',
      iconKey: 'meeting',
    },
    [
      {
        code: 'AST-0001',
        name: 'Meja Meeting',
        categoryName: 'Furnitur',
        purchaseDate: '2026-12-04',
      },
      {
        code: 'AST-0002',
        name: 'Proyektor Epson',
        categoryName: 'Elektronik',
        purchaseDate: '2026-11-15',
      },
    ],
    'https://ais-dev-bsmips3626kh6elvbnggoy-1010505897105.asia-southeast1.run.app'
  );

  assert.match(
    locQrUrl,
    /^https:\/\/ais-pre-bsmips3626kh6elvbnggoy-1010505897105\.asia-southeast1\.run\.app\/\?qrloc=1/
  );

  const parsedLoc = parseLocationQrScanParams(new URL(locQrUrl).search);
  assert.ok(parsedLoc);
  assert.equal(parsedLoc.id, 3);
  assert.equal(parsedLoc.name, 'Ruang Meeting');
  assert.equal(parsedLoc.fullPath, 'PeTIK - Kantor - Ruang Meeting');
  assert.equal(parsedLoc.parentPath, 'PeTIK - Kantor');
  assert.equal(parsedLoc.iconKey, 'meeting');
  assert.equal(parsedLoc.assets.length, 2);
  assert.equal(parsedLoc.assets[0].code, 'AST-0001');
  assert.equal(parsedLoc.assets[0].name, 'Meja Meeting');
});



