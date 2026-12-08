import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { openDb, seed } from '../server/db.js';
import { createHandler } from '../server/app.js';

// 카카오 API 대역: code=good 이면 회원번호 777, code=admin 이면 900
const fakeKakao = async (url, opts) => {
  if (url.includes('/oauth/token')) {
    const code = opts.body.get('code');
    if (code === 'bad') return new Response('{}', { status: 400 });
    return Response.json({ access_token: `at-${code}` });
  }
  const id = opts.headers.Authorization === 'Bearer at-admin' ? 900 : 777;
  return Response.json({ id, kakao_account: { profile: { nickname: id === 900 ? '운영자' : '카카오회원' } } });
};

let server, base;
before(async () => {
  const db = openDb();
  seed(db);
  server = createServer(createHandler(db, {
    devLogin: true,
    kakao: { restKey: 'rk', redirectUri: 'http://localhost/auth/kakao/callback' },
    adminKakaoIds: ['900'],
    fetch: fakeKakao,
  }));
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

const call = (path, { method = 'GET', body, token, headers = {} } = {}) => fetch(base + path, {
  method, redirect: 'manual',
  headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
  body: body ? JSON.stringify(body) : undefined,
});
const devLogin = async (nickname, admin = false) =>
  (await (await call('/api/auth/dev-login', { method: 'POST', body: { nickname, admin } })).json()).token;

test('목록은 코드를 노출하지 않는다', async () => {
  const rows = await (await call('/api/coupons')).json();
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => !('code' in r) && !('status' in r)));
});

test('검색어와 카테고리로 거른다', async () => {
  const byQ = await (await call(`/api/coupons?q=${encodeURIComponent('아메리카노')}`)).json();
  assert.equal(byQ.length, 1);
  const byCat = await (await call(`/api/coupons?category=${encodeURIComponent('쇼핑')}`)).json();
  assert.deepEqual(byCat.map((c) => c.brand), ['샘플몰']);
});

test('로그인 없이 등록하면 401', async () => {
  const res = await call('/api/coupons', { method: 'POST', body: { title: 'a', brand: 'b', code: 'c' } });
  assert.equal(res.status, 401);
});

test('회원 등록 쿠폰은 검수 대기이고 공개 목록에 안 나온다', async () => {
  const token = await devLogin('회원1');
  const res = await call('/api/coupons', { method: 'POST', token, body: { title: '피자 무료', brand: '테스트피자', code: 'PZ-1' } });
  assert.equal(res.status, 201);
  const c = await res.json();
  assert.equal(c.status, 'pending');
  const pub = await (await call(`/api/coupons?q=${encodeURIComponent('피자')}`)).json();
  assert.equal(pub.length, 0);
  assert.equal((await call(`/api/coupons/${c.id}/download`, { method: 'POST' })).status, 404);
  const mine = await (await call('/api/my/coupons', { token })).json();
  assert.deepEqual(mine.map((m) => [m.title, m.status]), [['피자 무료', 'pending']]);
});

test('관리자가 승인하면 공개, 반려하면 사유가 남는다', async () => {
  const user = await devLogin('회원2');
  const admin = await devLogin('관리자', true);
  const a = await (await call('/api/coupons', { method: 'POST', token: user, body: { title: '승인될 쿠폰', brand: 'A', code: 'A1' } })).json();
  const b = await (await call('/api/coupons', { method: 'POST', token: user, body: { title: '반려될 쿠폰', brand: 'B', code: 'B1' } })).json();

  assert.equal((await call('/api/admin/coupons', { token: user })).status, 403);
  const pending = await (await call('/api/admin/coupons', { token: admin })).json();
  assert.ok(pending.some((c) => c.id === a.id && c.code === 'A1' && c.ownerName === '회원2'));

  assert.equal((await call(`/api/admin/coupons/${a.id}/approve`, { method: 'POST', token: user, body: {} })).status, 403);
  assert.equal((await call(`/api/admin/coupons/${a.id}/approve`, { method: 'POST', token: admin, body: {} })).status, 200);
  assert.equal((await call(`/api/admin/coupons/${b.id}/reject`, { method: 'POST', token: admin, body: {} })).status, 400);
  assert.equal((await call(`/api/admin/coupons/${b.id}/reject`, { method: 'POST', token: admin, body: { reason: '코드가 유효하지 않음' } })).status, 200);

  const pub = await (await call('/api/coupons')).json();
  assert.ok(pub.some((c) => c.id === a.id));
  assert.ok(!pub.some((c) => c.id === b.id));
  const mine = await (await call('/api/my/coupons', { token: user })).json();
  assert.equal(mine.find((c) => c.id === b.id).rejectReason, '코드가 유효하지 않음');
});

test('관리자가 등록하면 바로 공개', async () => {
  const admin = await devLogin('관리자', true);
  const c = await (await call('/api/coupons', { method: 'POST', token: admin, body: { title: '바로 공개', brand: 'Z', code: 'Z' } })).json();
  assert.equal(c.status, 'approved');
});

test('필수값이 없으면 400', async () => {
  const token = await devLogin('회원3');
  const res = await call('/api/coupons', { method: 'POST', token, body: { title: '코드 없음' } });
  assert.equal(res.status, 400);
  assert.ok((await res.json()).errors.length >= 2);
});

test('다운로드하면 코드가 오고 횟수가 오른다', async () => {
  const res = await call('/api/coupons/1/download', { method: 'POST' });
  const c = await res.json();
  assert.equal(c.code, 'CAFE-FREE-001');
  assert.equal(c.downloads, 1);
});

test('만료된 쿠폰은 목록에서 빠진다', async () => {
  const admin = await devLogin('관리자', true);
  await call('/api/coupons', { method: 'POST', token: admin, body: { title: '지난 쿠폰', brand: '옛날', code: 'OLD', expiresAt: '2000-01-01' } });
  const rows = await (await call(`/api/coupons?q=${encodeURIComponent('지난')}`)).json();
  assert.equal(rows.length, 0);
});

test('로그아웃하면 토큰이 무효', async () => {
  const token = await devLogin('회원4');
  assert.equal((await call('/api/me', { token })).status, 200);
  await call('/api/auth/logout', { method: 'POST', token });
  assert.equal((await call('/api/me', { token })).status, 401);
});

test('카카오 로그인: state 확인, 관리자 지정', async () => {
  const start = await call('/auth/kakao');
  assert.equal(start.status, 302);
  const loc = new URL(start.headers.get('location'));
  assert.equal(loc.host, 'kauth.kakao.com');
  const state = loc.searchParams.get('state');
  const cookie = `oauth_state=${state}`;

  assert.equal((await call(`/auth/kakao/callback?code=good&state=wrong`, { headers: { cookie } })).status, 400);

  const done = await call(`/auth/kakao/callback?code=good&state=${state}`, { headers: { cookie } });
  assert.equal(done.status, 302);
  const token = done.headers.get('location').split('#token=')[1];
  const me = await (await call('/api/me', { token })).json();
  assert.deepEqual([me.nickname, me.role, me.provider, me.providerId], ['카카오회원', 'user', 'kakao', '777']);

  const adm = await call(`/auth/kakao/callback?code=admin&state=${state}`, { headers: { cookie } });
  const adminMe = await (await call('/api/me', { token: adm.headers.get('location').split('#token=')[1] })).json();
  assert.equal(adminMe.role, 'admin');
});

test('개발용 로그인은 설정이 꺼지면 없다', async () => {
  const db = openDb();
  const s = createServer(createHandler(db, {}));
  await new Promise((r) => s.listen(0, r));
  const res = await fetch(`http://localhost:${s.address().port}/api/auth/dev-login`, { method: 'POST', body: '{}' });
  s.close();
  assert.equal(res.status, 404);
});

test('없는 쿠폰과 경로 탈출', async () => {
  assert.equal((await call('/api/coupons/999/download', { method: 'POST' })).status, 404);
  assert.equal((await call('/..%2fpackage.json')).status, 403);
});

test('PWA 파일 제공', async () => {
  assert.match(await (await call('/')).text(), /manifest\.webmanifest/);
  assert.equal((await call('/manifest.webmanifest')).headers.get('content-type'), 'application/manifest+json');
  assert.equal((await call('/sw.js')).status, 200);
});
