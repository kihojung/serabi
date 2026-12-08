import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { randomBytes } from 'node:crypto';

export function openDb(file = ':memory:') {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      provider TEXT NOT NULL,
      provider_id TEXT NOT NULL,
      nickname TEXT NOT NULL DEFAULT '',
      role TEXT NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE (provider, provider_id)
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS coupons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      title TEXT NOT NULL,
      brand TEXT NOT NULL,
      category TEXT NOT NULL DEFAULT '기타',
      description TEXT NOT NULL DEFAULT '',
      code TEXT NOT NULL,
      url TEXT NOT NULL DEFAULT '',
      expires_at TEXT,
      downloads INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
      owner_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reject_reason TEXT NOT NULL DEFAULT '',
      reviewed_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
      reviewed_at TEXT,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
    CREATE INDEX IF NOT EXISTS coupons_status ON coupons(status);
  `);
  return db;
}

// 공개 목록에서는 코드와 검수 정보를 숨깁니다.
const PUBLIC = `id, title, brand, category, description, url, expires_at AS expiresAt,
  downloads, created_at AS createdAt`;
const FULL = `${PUBLIC}, code, status, reject_reason AS rejectReason, reviewed_at AS reviewedAt,
  owner_id AS ownerId`;

export function listCoupons(db, { q = '', category = '', includeExpired = false } = {}) {
  const where = ["status = 'approved'"];
  const params = {};
  if (q) {
    where.push('(title LIKE :q OR brand LIKE :q OR description LIKE :q)');
    params.q = `%${q}%`;
  }
  if (category) {
    where.push('category = :category');
    params.category = category;
  }
  if (!includeExpired) where.push("(expires_at IS NULL OR expires_at >= date('now'))");
  return db.prepare(`SELECT ${PUBLIC} FROM coupons WHERE ${where.join(' AND ')}
    ORDER BY downloads DESC, id DESC LIMIT 100`).all(params);
}

export function getCoupon(db, id) {
  return db.prepare(`SELECT ${PUBLIC} FROM coupons WHERE id = ? AND status = 'approved'`).get(id);
}

export function getCouponFull(db, id) {
  return db.prepare(`SELECT ${FULL} FROM coupons WHERE id = ?`).get(id);
}

export function createCoupon(db, c, { ownerId = null, status = 'pending' } = {}) {
  const r = db.prepare(`INSERT INTO coupons
    (title, brand, category, description, code, url, expires_at, owner_id, status)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(
    c.title, c.brand, c.category || '기타', c.description || '', c.code, c.url || '',
    c.expiresAt || null, ownerId, status);
  return getCouponFull(db, Number(r.lastInsertRowid));
}

export function downloadCoupon(db, id) {
  const r = db.prepare("UPDATE coupons SET downloads = downloads + 1 WHERE id = ? AND status = 'approved'").run(id);
  if (r.changes === 0) return null;
  return db.prepare(`SELECT ${PUBLIC}, code FROM coupons WHERE id = ?`).get(id);
}

export function listMyCoupons(db, userId) {
  return db.prepare(`SELECT ${FULL} FROM coupons WHERE owner_id = ? ORDER BY id DESC LIMIT 100`).all(userId);
}

export function listForReview(db, status = 'pending') {
  return db.prepare(`SELECT ${FULL}, (SELECT nickname FROM users WHERE users.id = coupons.owner_id) AS ownerName
    FROM coupons WHERE status = ? ORDER BY id ASC LIMIT 200`).all(status);
}

export function reviewCoupon(db, id, { status, reason = '', reviewerId }) {
  const r = db.prepare(`UPDATE coupons SET status = ?, reject_reason = ?, reviewed_by = ?,
    reviewed_at = datetime('now') WHERE id = ?`).run(status, status === 'rejected' ? reason : '', reviewerId, id);
  return r.changes ? getCouponFull(db, id) : null;
}

// ---- 사용자와 세션 ----
const SESSION_DAYS = 30;

export function upsertUser(db, { provider, providerId, nickname, admin = false }) {
  db.prepare(`INSERT INTO users (provider, provider_id, nickname, role) VALUES (?, ?, ?, ?)
    ON CONFLICT (provider, provider_id) DO UPDATE SET nickname = excluded.nickname,
      role = CASE WHEN excluded.role = 'admin' THEN 'admin' ELSE users.role END`)
    .run(provider, String(providerId), nickname || '', admin ? 'admin' : 'user');
  return db.prepare('SELECT id, nickname, role, provider, provider_id AS providerId FROM users WHERE provider = ? AND provider_id = ?')
    .get(provider, String(providerId));
}

export function createSession(db, userId) {
  const token = randomBytes(32).toString('hex');
  db.prepare(`INSERT INTO sessions (token, user_id, expires_at)
    VALUES (?, ?, datetime('now', '+${SESSION_DAYS} days'))`).run(token, userId);
  return token;
}

export function userByToken(db, token) {
  if (!token) return null;
  return db.prepare(`SELECT u.id, u.nickname, u.role, u.provider, u.provider_id AS providerId FROM sessions s JOIN users u ON u.id = s.user_id
    WHERE s.token = ? AND s.expires_at > datetime('now')`).get(token) || null;
}

export function deleteSession(db, token) {
  db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
}

export function seed(db) {
  const n = db.prepare('SELECT COUNT(*) AS n FROM coupons').get().n;
  if (n > 0) return;
  const samples = [
    { title: '아메리카노 1잔 무료', brand: '샘플카페', category: '카페', description: '첫 방문 고객 대상', code: 'CAFE-FREE-001' },
    { title: '배송비 무료 쿠폰', brand: '샘플몰', category: '쇼핑', description: '1만원 이상 구매 시', code: 'SHIP-0000' },
    { title: '팝콘 무료 업그레이드', brand: '샘플시네마', category: '문화', description: '평일 관람 시 사용', code: 'POP-UP-24' },
  ];
  for (const s of samples) createCoupon(db, s, { status: 'approved' });
}
