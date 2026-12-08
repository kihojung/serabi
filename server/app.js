import { readFile } from 'node:fs/promises';
import { randomBytes } from 'node:crypto';
import { extname, join, normalize, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  listCoupons, getCoupon, createCoupon, downloadCoupon, listMyCoupons, listForReview, reviewCoupon,
  upsertUser, createSession, userByToken, deleteSession,
} from './db.js';
import { kakaoAuthorizeUrl, kakaoProfile } from './kakao.js';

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
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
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

function cookie(req, name) {
  const m = (req.headers.cookie || '').match(new RegExp(`(?:^|;\\s*)${name}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : '';
}

const bearer = (req) => (req.headers.authorization || '').match(/^Bearer\s+([0-9a-f]{64})$/i)?.[1] || '';

/**
 * config: {
 *   kakao?: { restKey, clientSecret?, redirectUri },  // 없으면 카카오 로그인 꺼짐
 *   adminKakaoIds?: string[],                         // 이 카카오 회원번호는 관리자
 *   devLogin?: boolean,                               // 개발용 로그인 (운영에서는 끄기)
 *   fetch?: typeof fetch,                             // 테스트용
 * }
 */
export function createHandler(db, config = {}) {
  const kakao = config.kakao?.restKey && config.kakao?.redirectUri ? config.kakao : null;
  const adminIds = new Set((config.adminKakaoIds || []).map(String));
  const secureCookie = kakao?.redirectUri?.startsWith('https://') ? '; Secure' : '';

  return async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const { pathname } = url;
    const token = bearer(req);
    const user = userByToken(db, token);
    const needUser = () => {
      if (!user) throw Object.assign(new Error('로그인이 필요합니다'), { status: 401 });
      return user;
    };
    const needAdmin = () => {
      if (needUser().role !== 'admin') throw Object.assign(new Error('관리자만 할 수 있습니다'), { status: 403 });
      return user;
    };

    try {
      if (req.method === 'OPTIONS') return send(res, 204, '');

      // ---- 로그인 ----
      if (pathname === '/api/auth/config' && req.method === 'GET') {
        return send(res, 200, { kakao: !!kakao, devLogin: !!config.devLogin });
      }
      if (pathname === '/api/me' && req.method === 'GET') return send(res, 200, needUser());
      if (pathname === '/api/auth/logout' && req.method === 'POST') {
        if (token) deleteSession(db, token);
        return send(res, 200, { ok: true });
      }
      if (pathname === '/api/auth/dev-login' && req.method === 'POST') {
        if (!config.devLogin) return send(res, 404, { error: '없는 API입니다' });
        const body = await readJson(req);
        const nickname = str(body.nickname, 30) || '개발자';
        const u = upsertUser(db, { provider: 'dev', providerId: nickname, nickname, admin: !!body.admin });
        return send(res, 200, { token: createSession(db, u.id), user: u });
      }
      if (pathname === '/auth/kakao' && req.method === 'GET') {
        if (!kakao) return send(res, 404, '카카오 로그인이 설정되지 않았습니다');
        const state = randomBytes(16).toString('hex');
        res.writeHead(302, {
          Location: kakaoAuthorizeUrl(kakao, state),
          'Set-Cookie': `oauth_state=${state}; Path=/auth; HttpOnly; SameSite=Lax; Max-Age=600${secureCookie}`,
        });
        return res.end();
      }
      if (pathname === '/auth/kakao/callback' && req.method === 'GET') {
        if (!kakao) return send(res, 404, '카카오 로그인이 설정되지 않았습니다');
        const state = url.searchParams.get('state');
        const code = url.searchParams.get('code');
        if (!code || !state || state !== cookie(req, 'oauth_state')) return send(res, 400, '로그인 요청이 올바르지 않습니다. 다시 시도해 주세요.');
        const p = await kakaoProfile(kakao, code, config.fetch);
        const u = upsertUser(db, { provider: 'kakao', providerId: p.providerId, nickname: p.nickname, admin: adminIds.has(p.providerId) });
        res.writeHead(302, {
          Location: `/#token=${createSession(db, u.id)}`,
          'Set-Cookie': `oauth_state=; Path=/auth; HttpOnly; SameSite=Lax; Max-Age=0${secureCookie}`,
        });
        return res.end();
      }

      // ---- 쿠폰 ----
      if (pathname === '/api/coupons' && req.method === 'GET') {
        return send(res, 200, listCoupons(db, {
          q: str(url.searchParams.get('q'), 50), category: str(url.searchParams.get('category'), 20),
        }));
      }
      if (pathname === '/api/coupons' && req.method === 'POST') {
        const u = needUser();
        const { coupon, errors } = validateCoupon(await readJson(req));
        if (errors.length) return send(res, 400, { errors });
        // 관리자가 올린 쿠폰은 바로 공개, 일반 회원은 검수 대기
        return send(res, 201, createCoupon(db, coupon, { ownerId: u.id, status: u.role === 'admin' ? 'approved' : 'pending' }));
      }
      if (pathname === '/api/my/coupons' && req.method === 'GET') {
        return send(res, 200, listMyCoupons(db, needUser().id));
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

      // ---- 관리자 검수 ----
      if (pathname === '/api/admin/coupons' && req.method === 'GET') {
        needAdmin();
        const status = url.searchParams.get('status') || 'pending';
        if (!['pending', 'approved', 'rejected'].includes(status)) return send(res, 400, { error: 'status 값이 올바르지 않습니다' });
        return send(res, 200, listForReview(db, status));
      }
      const r = pathname.match(/^\/api\/admin\/coupons\/(\d+)\/(approve|reject)$/);
      if (r && req.method === 'POST') {
        const admin = needAdmin();
        const body = await readJson(req);
        const reason = str(body.reason, 200);
        if (r[2] === 'reject' && !reason) return send(res, 400, { error: '반려 사유를 적어 주세요' });
        const c = reviewCoupon(db, Number(r[1]), {
          status: r[2] === 'approve' ? 'approved' : 'rejected', reason, reviewerId: admin.id });
        return c ? send(res, 200, c) : send(res, 404, { error: '쿠폰이 없습니다' });
      }

      if (pathname.startsWith('/api/')) return send(res, 404, { error: '없는 API입니다' });
      if (req.method !== 'GET' && req.method !== 'HEAD') return send(res, 405, 'Method not allowed');
      return serveStatic(req, res, pathname);
    } catch (err) {
      if (!err.status) console.error(err);
      return send(res, err.status || 500, { error: err.status ? err.message : '서버 오류' });
    }
  };
}
