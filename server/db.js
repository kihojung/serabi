import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function openDb(file = ':memory:') {
  if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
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
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);
  return db;
}

const COLUMNS = `id, title, brand, category, description, url, expires_at AS expiresAt,
  downloads, created_at AS createdAt`;

export function listCoupons(db, { q = '', category = '', includeExpired = false } = {}) {
  const where = [];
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
  const sql = `SELECT ${COLUMNS} FROM coupons
    ${where.length ? 'WHERE ' + where.join(' AND ') : ''}
    ORDER BY downloads DESC, id DESC LIMIT 100`;
  return db.prepare(sql).all(params);
}

export function getCoupon(db, id) {
  return db.prepare(`SELECT ${COLUMNS} FROM coupons WHERE id = ?`).get(id);
}

export function createCoupon(db, c) {
  const r = db.prepare(`INSERT INTO coupons (title, brand, category, description, code, url, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)`).run(
    c.title, c.brand, c.category || '기타', c.description || '', c.code, c.url || '', c.expiresAt || null);
  return getCoupon(db, Number(r.lastInsertRowid));
}

export function downloadCoupon(db, id) {
  const r = db.prepare('UPDATE coupons SET downloads = downloads + 1 WHERE id = ?').run(id);
  if (r.changes === 0) return null;
  const row = db.prepare(`SELECT ${COLUMNS}, code FROM coupons WHERE id = ?`).get(id);
  return row;
}

export function seed(db) {
  const n = db.prepare('SELECT COUNT(*) AS n FROM coupons').get().n;
  if (n > 0) return;
  const samples = [
    { title: '아메리카노 1잔 무료', brand: '샘플카페', category: '카페', description: '첫 방문 고객 대상', code: 'CAFE-FREE-001' },
    { title: '배송비 무료 쿠폰', brand: '샘플몰', category: '쇼핑', description: '1만원 이상 구매 시', code: 'SHIP-0000' },
    { title: '팝콘 무료 업그레이드', brand: '샘플시네마', category: '문화', description: '평일 관람 시 사용', code: 'POP-UP-24' },
  ];
  for (const s of samples) createCoupon(db, s);
}
