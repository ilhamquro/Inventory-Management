import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import express, { type Request, type Response, type NextFunction } from 'express';
import multer from 'multer';
import { z } from 'zod';
import type Database from 'better-sqlite3';
import { validateReceiptFile } from '../shared/inventoryRules.ts';
import {
  constantTimeCompare,
  createAuthMiddleware,
  hashPassword,
  mapUserRow,
  signSessionToken,
  verifyPassword,
  type AuthenticatedRequest,
} from './auth.ts';
import {
  attachPurchaseReceipt,
  cancelOrReversePurchase,
  confirmPurchase,
  createCategory,
  createItem,
  createManualStockIn,
  createManualStockOut,
  createPurchase,
  createUser,
  deleteCategory,
  deleteItem,
  getAppSettings,
  getDashboardSummary,
  getInventoryReports,
  getItemDetail,
  getPurchaseDetail,
  getStockAlerts,
  listActivityLogs,
  listCategories,
  listItems,
  listPurchases,
  listStockTransactions,
  listUsers,
  recordActivity,
  resetUserPassword,
  ServiceError,
  setItemArchiveState,
  toggleUserStatus,
  updateAppSettings,
  updateDraftPurchase,
  updateItem,
  updateUser,
} from './services.ts';
import {
  createAssetCategory,
  createFixedAsset,
  deleteFixedAsset,
  getAssetDepreciationSettings,
  getFixedAssetDetail,
  getFixedAssetReports,
  listAssetCategories,
  listFixedAssets,
  setFixedAssetArchiveState,
  updateAssetDepreciationSettings,
  updateFixedAsset,
} from './assetServices.ts';

const setupSchema = z.object({
  adminPassword: z.string().min(6, 'Kata sandi Admin minimal 6 karakter').max(128),
  userPassword: z.string().min(6, 'Kata sandi User minimal 6 karakter').max(128),
});

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Username atau email wajib diisi'),
  password: z.string().min(1, 'Kata sandi wajib diisi'),
});

const categorySchema = z.object({
  name: z.string().trim().min(2, 'Nama kategori minimal 2 karakter').max(80),
  description: z.string().trim().max(250).optional(),
});

const itemCreateSchema = z.object({
  code: z.string().trim().max(40).optional().default(''),
  name: z.string().trim().min(2, 'Nama barang wajib diisi').max(150),
  categoryId: z.coerce.number().int().positive('Kategori wajib dipilih'),
  unit: z.string().trim().min(1, 'Satuan wajib diisi').max(30),
  initialStock: z.coerce.number().int().min(0, 'Stok awal tidak boleh negatif'),
  minimumStock: z.coerce.number().int().min(0, 'Minimum stok tidak boleh negatif').default(7),
  location: z.string().trim().min(1, 'Lokasi penyimpanan wajib diisi').max(100),
  description: z.string().trim().max(500).optional(),
});

const itemUpdateSchema = itemCreateSchema.omit({ initialStock: true }).extend({
  code: z.string().trim().min(2, 'Kode barang wajib diisi').max(40),
});

const stockInSchema = z.object({
  itemId: z.coerce.number().int().positive('Barang wajib dipilih'),
  quantity: z.coerce.number().int().positive('Jumlah harus lebih dari 0'),
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD'),
  description: z.string().trim().max(300).default(''),
});

const stockOutSchema = z.object({
  itemId: z.coerce.number().int().positive('Barang wajib dipilih'),
  quantity: z.coerce.number().int().positive('Jumlah harus lebih dari 0'),
  transactionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD'),
  purpose: z.string().trim().min(2, 'Keperluan/keterangan wajib diisi').max(300),
});

const purchasePayloadSchema = z.object({
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format tanggal harus YYYY-MM-DD'),
  supplierName: z.string().trim().min(2, 'Nama toko/supplier wajib diisi').max(150),
  description: z.string().trim().max(500).optional(),
  items: z
    .array(
      z.object({
        itemId: z.coerce.number().int().positive(),
        quantity: z.coerce.number().int().positive('Jumlah item harus > 0'),
        unitPrice: z.coerce.number().min(0, 'Harga satuan tidak boleh negatif'),
      })
    )
    .min(1, 'Minimal harus menambahkan 1 barang'),
});

const cancelPurchaseSchema = z.object({
  reason: z.string().trim().min(3, 'Alasan pembatalan minimal 3 karakter').max(300),
});

const userCreateSchema = z.object({
  fullName: z.string().trim().min(2, 'Nama lengkap wajib diisi').max(120),
  username: z
    .string()
    .trim()
    .min(3, 'Username minimal 3 karakter')
    .max(40)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Username hanya boleh berisi huruf, angka, titik, dan garis bawah'),
  email: z.string().trim().email('Format email tidak valid'),
  password: z.string().min(6, 'Kata sandi minimal 6 karakter').max(128),
  role: z.enum(['ADMIN', 'USER']),
  status: z.enum(['ACTIVE', 'INACTIVE']).default('ACTIVE'),
});

const userUpdateSchema = userCreateSchema.omit({ password: true });

const resetPasswordSchema = z.object({
  password: z.string().min(6, 'Kata sandi baru minimal 6 karakter').max(128),
});

const statusToggleSchema = z.object({
  status: z.enum(['ACTIVE', 'INACTIVE']),
});

const settingsSchema = z.object({
  companyName: z.string().trim().min(2, 'Nama perusahaan wajib diisi').max(150),
  defaultMinimumStock: z.coerce.number().int().min(1).max(1000),
  currency: z.string().trim().min(3).max(10).default('IDR'),
  lowStockAlertEnabled: z.boolean(),
  receiptMaxSizeMb: z.coerce.number().int().min(1).max(10),
});

const assetDepreciationSettingsSchema = z.object({
  defaultMethod: z.enum(['STRAIGHT_LINE', 'DECLINING_BALANCE']),
  timeBasis: z.enum(['MONTHLY', 'DAILY']),
  landNonDepreciableDefault: z.boolean(),
  defaultResidualPercentage: z.coerce.number().min(0).max(90),
});

const assetCategorySchema = z.object({
  name: z.string().trim().min(2, 'Nama kategori aset minimal 2 karakter').max(100),
  defaultDepreciable: z.boolean().optional(),
  defaultUsefulLifeYears: z.coerce.number().int().min(0).max(100).optional(),
  description: z.string().trim().max(300).optional(),
});

const assetUpsertSchema = z.object({
  code: z.string().trim().max(50).optional().default(''),
  name: z.string().trim().min(2, 'Nama Aset wajib diisi').max(160),
  categoryId: z.coerce.number().int().positive('Kategori Aset wajib dipilih'),
  specification: z.string().trim().min(2, 'Spesifikasi Aset wajib diisi').max(600),
  location: z.string().trim().min(2, 'Lokasi Aset wajib diisi').max(150),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Format Tanggal Pembelian harus YYYY-MM-DD'),
  purchasePrice: z.coerce.number().min(0, 'Harga Pembelian tidak boleh negatif'),
  usefulLifeYears: z.coerce.number().int().min(0).max(100).optional(),
  residualValue: z.coerce.number().min(0, 'Nilai Residu tidak boleh negatif').optional(),
  depreciationMethod: z.enum(['STRAIGHT_LINE', 'DECLINING_BALANCE']).optional(),
  isDepreciable: z.boolean().optional(),
});

function parseIdParam(raw: string): number {
  const num = Number(raw);
  if (!Number.isInteger(num) || num <= 0) {
    throw new ServiceError('ID tidak valid.', 400);
  }
  return num;
}

function handleError(res: Response, err: unknown) {
  if (err instanceof z.ZodError) {
    const first = err.issues[0];
    res.status(400).json({
      error: first?.message || 'Data masukan tidak valid.',
      issues: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
    });
    return;
  }
  if (err instanceof ServiceError) {
    res.status(err.statusCode).json({ error: err.message, code: err.code });
    return;
  }
  console.error('Unhandled API error:', err);
  res.status(500).json({ error: 'Terjadi kesalahan pada server. Silakan coba lagi.' });
}

export function createApiApp(db: Database.Database, uploadsDir: string) {
  fs.mkdirSync(uploadsDir, { recursive: true });
  const resolvedUploadsDir = path.resolve(uploadsDir);

  const app = express();
  app.use(express.json({ limit: '2mb' }));

  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
  });

  const { requireAuth, requireAdmin } = createAuthMiddleware(db);

  function isSetupRequired(): boolean {
    if (process.env.ADMIN_PASSCODE && process.env.ADMIN_PASSCODE.trim().length > 0) {
      return false;
    }
    const adminWithPassword = db
      .prepare("SELECT id FROM users WHERE role = 'ADMIN' AND status = 'ACTIVE' AND length(password_hash) > 0 LIMIT 1")
      .get();
    return !adminWithPassword;
  }

  // Health check
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // ============================================================================
  // AUTH ROUTES
  // ============================================================================
  app.get('/api/auth/setup-status', (_req, res) => {
    const settings = getAppSettings(db);
    res.json({
      needsSetup: isSetupRequired(),
      companyName: settings.companyName,
    });
  });

  app.post('/api/auth/setup', (req, res) => {
    try {
      if (!isSetupRequired()) {
        res.status(403).json({ error: 'Aktivasi awal sudah selesai dan terkunci.' });
        return;
      }

      const parsed = setupSchema.parse(req.body);
      const adminHash = hashPassword(parsed.adminPassword);
      const userHash = hashPassword(parsed.userPassword);

      const adminUser = db.transaction(() => {
        const stillNeeded = !db
          .prepare("SELECT id FROM users WHERE role = 'ADMIN' AND length(password_hash) > 0 LIMIT 1")
          .get();
        if (!stillNeeded) {
          throw new ServiceError('Aktivasi awal sudah diselesaikan.', 403);
        }

        db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE role = 'ADMIN'`).run(
          adminHash
        );
        db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE role = 'USER' AND length(password_hash) = 0`).run(
          userHash
        );

        const row = db
          .prepare(
            "SELECT id, full_name, username, email, role, status, created_at, updated_at FROM users WHERE role = 'ADMIN' ORDER BY id ASC LIMIT 1"
          )
          .get() as Record<string, unknown>;

        const mapped = mapUserRow(row);
        recordActivity(db, {
          user: mapped,
          actionType: 'LOGIN',
          module: 'Autentikasi',
          objectName: mapped.fullName,
          objectId: mapped.id,
          description: `Admin ${mapped.fullName} menyelesaikan aktivasi kata sandi awal dan masuk ke sistem.`,
        });
        return mapped;
      })();

      const token = signSessionToken({ id: adminUser.id, role: adminUser.role });
      res.status(201).json({ token, user: adminUser });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/auth/login', (req, res) => {
    try {
      if (isSetupRequired()) {
        res.status(400).json({
          error: 'Sistem belum diaktivasi. Silakan atur kata sandi awal terlebih dahulu.',
          code: 'SETUP_REQUIRED',
        });
        return;
      }

      const parsed = loginSchema.parse(req.body);
      const identifier = parsed.identifier.toLowerCase();

      const row = db
        .prepare('SELECT * FROM users WHERE lower(username) = ? OR lower(email) = ? LIMIT 1')
        .get(identifier, identifier) as Record<string, unknown> | undefined;

      if (!row) {
        res.status(401).json({ error: 'Username/email atau kata sandi salah.' });
        return;
      }

      if (row.status !== 'ACTIVE') {
        res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan. Hubungi Administrator.' });
        return;
      }

      const envAdminPass = process.env.ADMIN_PASSCODE?.trim();
      const storedHash = String(row.password_hash || '');
      let valid = false;

      if (row.role === 'ADMIN' && envAdminPass) {
        valid = constantTimeCompare(parsed.password, envAdminPass) || verifyPassword(parsed.password, storedHash);
      } else {
        valid = verifyPassword(parsed.password, storedHash);
      }

      if (!valid) {
        res.status(401).json({ error: 'Username/email atau kata sandi salah.' });
        return;
      }

      const user = mapUserRow(row);
      const token = signSessionToken({ id: user.id, role: user.role });

      recordActivity(db, {
        user,
        actionType: 'LOGIN',
        module: 'Autentikasi',
        objectName: user.fullName,
        objectId: user.id,
        description: `${user.role === 'ADMIN' ? 'Admin' : 'User'} ${user.fullName} masuk ke sistem.`,
      });

      res.json({ token, user });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/auth/me', requireAuth, (req: AuthenticatedRequest, res) => {
    res.json({ user: req.authUser });
  });

  app.post('/api/auth/logout', requireAuth, (req: AuthenticatedRequest, res) => {
    if (req.authUser) {
      recordActivity(db, {
        user: req.authUser,
        actionType: 'LOGOUT',
        module: 'Autentikasi',
        objectName: req.authUser.fullName,
        objectId: req.authUser.id,
        description: `${req.authUser.role === 'ADMIN' ? 'Admin' : 'User'} ${req.authUser.fullName} keluar dari sistem.`,
      });
    }
    res.json({ ok: true });
  });

  // ============================================================================
  // DASHBOARD & ALERTS (AUTH: ADMIN & USER)
  // ============================================================================
  app.get('/api/dashboard', requireAuth, (_req, res) => {
    try {
      res.json(getDashboardSummary(db));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/alerts', requireAuth, (_req, res) => {
    try {
      res.json({ data: getStockAlerts(db) });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ============================================================================
  // CATEGORIES
  // ============================================================================
  app.get('/api/categories', requireAuth, (_req, res) => {
    try {
      res.json({ data: listCategories(db) });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/categories', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const parsed = categorySchema.parse(req.body);
      const created = createCategory(db, req.authUser!, parsed);
      res.status(201).json({ data: created });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/categories/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const id = parseIdParam(req.params.id);
      deleteCategory(db, req.authUser!, id);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ============================================================================
  // INVENTORY ITEMS (MODULE 02)
  // ============================================================================
  app.get('/api/items', requireAuth, (req, res) => {
    try {
      const result = listItems(db, {
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        categoryId: req.query.categoryId ? Number(req.query.categoryId) : undefined,
        stockStatus: typeof req.query.stockStatus === 'string' ? req.query.stockStatus : undefined,
        includeArchived: req.query.includeArchived === 'true',
        sortBy: typeof req.query.sortBy === 'string' ? req.query.sortBy : undefined,
        sortDir: req.query.sortDir === 'desc' ? 'desc' : 'asc',
        page: req.query.page ? Number(req.query.page) : 1,
        pageSize: req.query.pageSize ? Number(req.query.pageSize) : 10,
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/items/:id', requireAuth, (req, res) => {
    try {
      const id = parseIdParam(req.params.id);
      res.json(getItemDetail(db, id));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/items', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const parsed = itemCreateSchema.parse(req.body);
      const created = createItem(db, req.authUser!, parsed);
      res.status(201).json({ data: created });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put('/api/items/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const id = parseIdParam(req.params.id);
      const parsed = itemUpdateSchema.parse(req.body);
      const updated = updateItem(db, req.authUser!, id, parsed);
      res.json({ data: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/items/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const id = parseIdParam(req.params.id);
      deleteItem(db, req.authUser!, id);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/items/:id/archive', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const id = parseIdParam(req.params.id);
      const updated = setItemArchiveState(db, req.authUser!, id, true);
      res.json({ data: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/items/:id/restore', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const id = parseIdParam(req.params.id);
      const updated = setItemArchiveState(db, req.authUser!, id, false);
      res.json({ data: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ============================================================================
  // STOCK IN (MODULE 03)
  // ============================================================================
  app.get('/api/stock-in', requireAuth, (req, res) => {
    try {
      const result = listStockTransactions(db, {
        type: 'IN',
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        source: typeof req.query.source === 'string' ? req.query.source : undefined,
        startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
        endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
        itemId: req.query.itemId ? Number(req.query.itemId) : undefined,
        page: req.query.page ? Number(req.query.page) : 1,
        pageSize: req.query.pageSize ? Number(req.query.pageSize) : 10,
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/stock-in', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const parsed = stockInSchema.parse(req.body);
      const created = createManualStockIn(db, req.authUser!, parsed);
      res.status(201).json({ data: created });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ============================================================================
  // STOCK OUT (MODULE 04)
  // ============================================================================
  app.get('/api/stock-out', requireAuth, (req, res) => {
    try {
      const result = listStockTransactions(db, {
        type: 'OUT',
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        source: typeof req.query.source === 'string' ? req.query.source : undefined,
        startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
        endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
        itemId: req.query.itemId ? Number(req.query.itemId) : undefined,
        page: req.query.page ? Number(req.query.page) : 1,
        pageSize: req.query.pageSize ? Number(req.query.pageSize) : 10,
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/stock-out', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const parsed = stockOutSchema.parse(req.body);
      const created = createManualStockOut(db, req.authUser!, parsed);
      res.status(201).json({ data: created });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ============================================================================
  // MONTHLY PURCHASES (MODULE 06)
  // ============================================================================
  app.get('/api/purchases', requireAuth, (req, res) => {
    try {
      const result = listPurchases(db, {
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        month: typeof req.query.month === 'string' ? req.query.month : undefined,
        status: typeof req.query.status === 'string' ? req.query.status : undefined,
        page: req.query.page ? Number(req.query.page) : 1,
        pageSize: req.query.pageSize ? Number(req.query.pageSize) : 10,
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/purchases/:id', requireAuth, (req, res) => {
    try {
      const id = parseIdParam(req.params.id);
      res.json({ data: getPurchaseDetail(db, id) });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/purchases', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const parsed = purchasePayloadSchema.parse(req.body);
      const created = createPurchase(db, req.authUser!, parsed);
      res.status(201).json({ data: created });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put('/api/purchases/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const id = parseIdParam(req.params.id);
      const parsed = purchasePayloadSchema.parse(req.body);
      const updated = updateDraftPurchase(db, req.authUser!, id, parsed);
      res.json({ data: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post(
    '/api/purchases/:id/receipt',
    requireAuth,
    requireAdmin,
    upload.single('receipt'),
    (req: AuthenticatedRequest, res) => {
      try {
        const id = parseIdParam(req.params.id);
        const file = req.file;
        if (!file) {
          res.status(400).json({ error: 'File struk wajib dilampirkan.' });
          return;
        }

        const settings = getAppSettings(db);
        const maxBytes = settings.receiptMaxSizeMb * 1024 * 1024;
        const validation = validateReceiptFile(file.originalname, file.mimetype, file.buffer, maxBytes);
        if (!validation.ok) {
          res.status(400).json({ error: validation.error });
          return;
        }

        const storedFilename = `${crypto.randomUUID()}${validation.ext}`;
        const targetPath = path.resolve(resolvedUploadsDir, storedFilename);
        if (!targetPath.startsWith(resolvedUploadsDir + path.sep)) {
          res.status(400).json({ error: 'Path penyimpanan file tidak valid.' });
          return;
        }

        fs.writeFileSync(targetPath, file.buffer);
        const updated = attachPurchaseReceipt(db, req.authUser!, id, {
          storedFilename,
          originalName: path.basename(file.originalname).slice(0, 120),
          mimeType: validation.normalizedMime,
        });

        res.json({ data: updated });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  app.get('/api/purchases/:id/receipt', requireAuth, (req, res) => {
    try {
      const id = parseIdParam(req.params.id);
      const purchase = getPurchaseDetail(db, id);
      if (!purchase.receiptFilename) {
        res.status(404).json({ error: 'Struk tidak tersedia untuk transaksi ini.' });
        return;
      }

      const safeFilename = path.basename(purchase.receiptFilename);
      const resolvedFile = path.resolve(resolvedUploadsDir, safeFilename);
      if (!resolvedFile.startsWith(resolvedUploadsDir + path.sep)) {
        res.status(403).json({ error: 'Akses file ditolak.' });
        return;
      }

      if (!fs.existsSync(resolvedFile)) {
        res.status(404).json({ error: 'File struk tidak ditemukan di penyimpanan.' });
        return;
      }

      const allowedMimes = new Set(['image/jpeg', 'image/png', 'application/pdf']);
      const safeMime =
        purchase.receiptMime && allowedMimes.has(purchase.receiptMime)
          ? purchase.receiptMime
          : 'application/octet-stream';

      res.setHeader('Content-Type', safeMime);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader(
        'Content-Disposition',
        `inline; filename="${(purchase.receiptOriginalName || safeFilename).replace(/[^a-zA-Z0-9._-]/g, '_')}"`
      );
      fs.createReadStream(resolvedFile).pipe(res);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/purchases/:id/confirm', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const id = parseIdParam(req.params.id);
      const confirmed = confirmPurchase(db, req.authUser!, id);
      res.json({ data: confirmed });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/purchases/:id/cancel', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const id = parseIdParam(req.params.id);
      const parsed = cancelPurchaseSchema.parse(req.body);
      const cancelled = cancelOrReversePurchase(db, req.authUser!, id, parsed.reason);
      res.json({ data: cancelled });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ============================================================================
  // REPORTS (MODULE 07)
  // ============================================================================
  app.get('/api/reports', requireAuth, (req, res) => {
    try {
      const report = getInventoryReports(db, {
        startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
        endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
        month: typeof req.query.month === 'string' ? req.query.month : undefined,
        itemId: req.query.itemId ? Number(req.query.itemId) : undefined,
        categoryId: req.query.categoryId ? Number(req.query.categoryId) : undefined,
      });
      res.json(report);
    } catch (err) {
      handleError(res, err);
    }
  });

  // ============================================================================
  // ACTIVITY LOGS (MODULE 08 — APPEND-ONLY, READ-ONLY FOR ALL ROLES)
  // ============================================================================
  app.get('/api/activity-logs', requireAuth, (req, res) => {
    try {
      const result = listActivityLogs(db, {
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        userId: req.query.userId ? Number(req.query.userId) : undefined,
        module: typeof req.query.module === 'string' ? req.query.module : undefined,
        actionType: typeof req.query.actionType === 'string' ? req.query.actionType : undefined,
        startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
        endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
        page: req.query.page ? Number(req.query.page) : 1,
        pageSize: req.query.pageSize ? Number(req.query.pageSize) : 15,
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.all('/api/activity-logs/:id', requireAuth, (_req, res) => {
    res.status(403).json({
      error: 'Activity Log bersifat permanen dan tidak dapat diubah atau dihapus.',
    });
  });

  // ============================================================================
  // USER MANAGEMENT (MODULE 09 — ADMIN ONLY)
  // ============================================================================
  app.get('/api/users', requireAuth, requireAdmin, (_req, res) => {
    try {
      res.json({ data: listUsers(db) });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/users', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const parsed = userCreateSchema.parse(req.body);
      const created = createUser(db, req.authUser!, parsed);
      res.status(201).json({ data: created });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put('/api/users/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const id = parseIdParam(req.params.id);
      const parsed = userUpdateSchema.parse(req.body);
      const updated = updateUser(db, req.authUser!, id, parsed);
      res.json({ data: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/users/:id/reset-password', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const id = parseIdParam(req.params.id);
      const parsed = resetPasswordSchema.parse(req.body);
      resetUserPassword(db, req.authUser!, id, parsed.password);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.patch('/api/users/:id/status', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const id = parseIdParam(req.params.id);
      const parsed = statusToggleSchema.parse(req.body);
      const updated = toggleUserStatus(db, req.authUser!, id, parsed.status);
      res.json({ data: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ============================================================================
  // APP SETTINGS
  // ============================================================================
  app.get('/api/settings', requireAuth, (_req, res) => {
    try {
      res.json({ data: getAppSettings(db) });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put('/api/settings', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const parsed = settingsSchema.parse(req.body);
      const updated = updateAppSettings(db, req.authUser!, parsed);
      res.json({ data: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  // ============================================================================
  // FIXED ASSET MANAGEMENT ("INVENTORI ASET")
  // ============================================================================
  app.get('/api/assets/settings', requireAuth, (_req, res) => {
    try {
      res.json({ data: getAssetDepreciationSettings(db) });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put(
    '/api/assets/settings',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      try {
        const parsed = assetDepreciationSettingsSchema.parse(req.body);
        const updated = updateAssetDepreciationSettings(db, req.authUser!, parsed);
        res.json({ data: updated });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  app.get('/api/assets/categories', requireAuth, (_req, res) => {
    try {
      res.json({ data: listAssetCategories(db) });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post(
    '/api/assets/categories',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      try {
        const parsed = assetCategorySchema.parse(req.body);
        const created = createAssetCategory(db, req.authUser!, parsed);
        res.status(201).json({ data: created });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  app.get('/api/assets/reports', requireAuth, (req, res) => {
    try {
      const report = getFixedAssetReports(db, {
        categoryId: req.query.categoryId ? Number(req.query.categoryId) : undefined,
        location: typeof req.query.location === 'string' ? req.query.location : undefined,
        assetStatus:
          typeof req.query.assetStatus === 'string' ? req.query.assetStatus : undefined,
        startDate: typeof req.query.startDate === 'string' ? req.query.startDate : undefined,
        endDate: typeof req.query.endDate === 'string' ? req.query.endDate : undefined,
        includeArchived: req.query.includeArchived === 'true',
      });
      res.json(report);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/assets', requireAuth, (req, res) => {
    try {
      const result = listFixedAssets(db, {
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        categoryId: req.query.categoryId ? Number(req.query.categoryId) : undefined,
        assetStatus:
          typeof req.query.assetStatus === 'string' ? req.query.assetStatus : undefined,
        location: typeof req.query.location === 'string' ? req.query.location : undefined,
        includeArchived: req.query.includeArchived === 'true',
        sortBy: typeof req.query.sortBy === 'string' ? req.query.sortBy : undefined,
        sortOrder: req.query.sortOrder === 'desc' ? 'desc' : 'asc',
        page: req.query.page ? Number(req.query.page) : 1,
        pageSize: req.query.pageSize ? Number(req.query.pageSize) : 10,
      });
      res.json(result);
    } catch (err) {
      handleError(res, err);
    }
  });

  app.get('/api/assets/:id', requireAuth, (req, res) => {
    try {
      const id = parseIdParam(req.params.id);
      res.json(getFixedAssetDetail(db, id));
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post('/api/assets', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const parsed = assetUpsertSchema.parse(req.body);
      const created = createFixedAsset(db, req.authUser!, parsed);
      res.status(201).json({ data: created });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.put('/api/assets/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const id = parseIdParam(req.params.id);
      const parsed = assetUpsertSchema.parse(req.body);
      const updated = updateFixedAsset(db, req.authUser!, id, parsed);
      res.json({ data: updated });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.delete('/api/assets/:id', requireAuth, requireAdmin, (req: AuthenticatedRequest, res) => {
    try {
      const id = parseIdParam(req.params.id);
      deleteFixedAsset(db, req.authUser!, id);
      res.json({ ok: true });
    } catch (err) {
      handleError(res, err);
    }
  });

  app.post(
    '/api/assets/:id/archive',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      try {
        const id = parseIdParam(req.params.id);
        const updated = setFixedAssetArchiveState(db, req.authUser!, id, true);
        res.json({ data: updated });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  app.post(
    '/api/assets/:id/restore',
    requireAuth,
    requireAdmin,
    (req: AuthenticatedRequest, res) => {
      try {
        const id = parseIdParam(req.params.id);
        const updated = setFixedAssetArchiveState(db, req.authUser!, id, false);
        res.json({ data: updated });
      } catch (err) {
        handleError(res, err);
      }
    }
  );

  // Multer & API error handler
  app.use((err: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (err instanceof multer.MulterError) {
      if (err.code === 'LIMIT_FILE_SIZE') {
        res.status(400).json({ error: 'Ukuran file terlalu besar.' });
        return;
      }
      res.status(400).json({ error: `Gagal mengunggah file: ${err.message}` });
      return;
    }
    if (err) {
      handleError(res, err);
      return;
    }
    next();
  });

  return app;
}
