import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import type Database from 'better-sqlite3';
import type { AuthUser, UserRole } from '../shared/types.ts';

const TOKEN_TTL_MS = 12 * 60 * 60 * 1000; // 12 hours
const SESSION_SIGNING_KEY =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

export interface AuthenticatedRequest extends Request {
  authUser?: AuthUser;
}

interface TokenPayload {
  uid: number;
  role: UserRole;
  iat: number;
  exp: number;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!storedHash || !storedHash.includes(':')) {
    return false;
  }
  const [salt, keyHex] = storedHash.split(':');
  if (!salt || !keyHex) return false;
  try {
    const keyBuf = Buffer.from(keyHex, 'hex');
    const derivedBuf = crypto.scryptSync(password, salt, 64);
    if (keyBuf.length !== derivedBuf.length) return false;
    return crypto.timingSafeEqual(keyBuf, derivedBuf);
  } catch {
    return false;
  }
}

export function constantTimeCompare(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function signSessionToken(user: { id: number; role: UserRole }): string {
  const now = Date.now();
  const payload: TokenPayload = {
    uid: user.id,
    role: user.role,
    iat: now,
    exp: now + TOKEN_TTL_MS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token: string): TokenPayload | null {
  if (!token || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, signature] = parts;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SIGNING_KEY)
    .update(encodedPayload)
    .digest('base64url');

  const sigBuf = Buffer.from(signature, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const payload = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as TokenPayload;
    if (!payload || typeof payload.uid !== 'number' || typeof payload.exp !== 'number') {
      return null;
    }
    if (Date.now() > payload.exp) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function mapUserRow(row: Record<string, unknown>): AuthUser {
  return {
    id: Number(row.id),
    fullName: String(row.full_name),
    username: String(row.username),
    email: String(row.email),
    role: row.role as UserRole,
    status: row.status as AuthUser['status'],
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  };
}

export function createAuthMiddleware(db: Database.Database) {
  const requireAuth = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      res.status(401).json({ error: 'Sesi tidak ditemukan. Silakan masuk kembali.' });
      return;
    }

    const token = authHeader.slice('Bearer '.length).trim();
    const payload = verifySessionToken(token);
    if (!payload) {
      res.status(401).json({ error: 'Token sesi tidak valid atau sudah kedaluwarsa.' });
      return;
    }

    const row = db
      .prepare(
        `SELECT id, full_name, username, email, role, status, created_at, updated_at
         FROM users WHERE id = ?`
      )
      .get(payload.uid) as Record<string, unknown> | undefined;

    if (!row) {
      res.status(401).json({ error: 'Akun pengguna tidak ditemukan.' });
      return;
    }

    if (row.status !== 'ACTIVE') {
      res.status(403).json({ error: 'Akun Anda sedang dinonaktifkan. Hubungi Admin.' });
      return;
    }

    req.authUser = mapUserRow(row);
    next();
  };

  const requireAdmin = (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      res.status(401).json({ error: 'Autentikasi diperlukan.' });
      return;
    }
    if (req.authUser.role !== 'ADMIN') {
      res.status(403).json({
        error: 'Akses ditolak (HTTP 403). Hanya peran Admin yang berwenang melakukan tindakan ini.',
      });
      return;
    }
    next();
  };

  return { requireAuth, requireAdmin };
}
