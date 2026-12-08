import { readFile } from 'node:fs/promises';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listCoupons, getCoupon, createCoupon, downloadCoupon } from './db.js';

const PUBLIC_DIR = resolve(fileURLToPath(new URL('../public', import.meta.url)));
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon',
};

function send(res, status, body, headers = {}) {
  const isJson = typeof body !== 'string' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    'Content-Type': isJson ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    ...headers,
  });
  res.end(isJson ? JSON.stringify(body) : body);
}

async function readJson(req, limit = 32 * 1024) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('요청이 너무 큽니다'), { status: 413 });
    chunks.push(chunk);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw Object.assign(new Error('JSON 형식이 아닙니다'), { status: 400 }); }
}

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

export function validateCoupon(body) {
  const c = {
    title: str(body.title, 100), brand: str(body.brand, 50), category: str(body.category, 20) || '기타',
    description: str(body.description, 500), code: str(body.code, 100), url: str(body.url, 500),
    expiresAt: str(body.expiresAt, 10) || null,
  };
  const errors = [];
  if (!c.title) errors.push('title(쿠폰 이름)은 필수입니다');
  if (!c.brand) errors.push('brand(브랜드)는 필수입니다');
  if (!c.code) errors.push('code(쿠폰 코드)는 필수입니다');
  if (c.url && !/^https?:\/\//.test(c.url)) errors.push('url은 http(s)로 시작해야 합니다');
  if (c.expiresAt && !/^\d{4}-\d{2}-\d{2}$/.test(c.expiresAt)) errors.push('expiresAt은 YYYY-MM-DD 형식입니다');
  return { coupon: c, errors };
}

async function serveStatic(req, res, pathname) {
  const rel = pathname === '/' ? 'index.html' : decodeURIComponent(pathname).replace(/^\/+/, '');
  const file = normalize(join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + sep)) return send(res, 403, 'Forbidden');
  try {
    const data = await readFile(file);
    const headers = { 'Content-Type': TYPES[extname(file)] || 'application/octet-stream' };
    if (rel === 'sw.js') headers['Cache-Control'] = 'no-cache';
    res.writeHead(200, headers);
    res.end(data);
  } catch {
    send(res, 404, 'Not found');
  }
}

export function createHandler(db) {
  return async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const { pathname } = url;
    try {
      if (req.method === 'OPTIONS') return send(res, 204, '');
      if (pathname === '/api/coupons' && req.method === 'GET') {
        return send(res, 200, listCoupons(db, {
          q: str(url.searchParams.get('q'), 50), category: str(url.searchParams.get('category'), 20),
        }));
      }
      if (pathname === '/api/coupons' && req.method === 'POST') {
        const { coupon, errors } = validateCoupon(await readJson(req));
        if (errors.length) return send(res, 400, { errors });
        return send(res, 201, createCoupon(db, coupon));
      }
      const m = pathname.match(/^\/api\/coupons\/(\d+)(\/download)?$/);
      if (m) {
        const id = Number(m[1]);
        if (!m[2] && req.method === 'GET') {
          const c = getCoupon(db, id);
          return c ? send(res, 200, c) : send(res, 404, { error: '쿠폰이 없습니다' });
        }
        if (m[2] && req.method === 'POST') {
          const c = downloadCoupon(db, id);
          return c ? send(res, 200, c) : send(res, 404, { error: '쿠폰이 없습니다' });
        }
      }
      if (pathname.startsWith('/api/')) return send(res, 404, { error: '없는 API입니다' });
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
      return serveStatic(req, res, pathname);
    } catch (err) {
      return send(res, err.status || 500, { error: err.status ? err.message : '서버 오류' });
    }
  };
}
