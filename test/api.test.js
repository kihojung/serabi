import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { openDb, seed } from '../server/db.js';
import { createHandler } from '../server/app.js';

let server, base;
before(async () => {
  const db = openDb();
  seed(db);
  server = createServer(createHandler(db));
  await new Promise((r) => server.listen(0, r));
  base = `http://localhost:${server.address().port}`;
});
after(() => server.close());

const post = (path, body) => fetch(base + path, {
  method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });

test('목록은 코드를 노출하지 않는다', async () => {
  const rows = await (await fetch(`${base}/api/coupons`)).json();
  assert.equal(rows.length, 3);
  assert.ok(rows.every((r) => !('code' in r)));
});

test('검색어와 카테고리로 거른다', async () => {
  const byQ = await (await fetch(`${base}/api/coupons?q=${encodeURIComponent('아메리카노')}`)).json();
  assert.equal(byQ.length, 1);
  const byCat = await (await fetch(`${base}/api/coupons?category=${encodeURIComponent('쇼핑')}`)).json();
  assert.deepEqual(byCat.map((c) => c.brand), ['샘플몰']);
});

test('쿠폰 등록', async () => {
  const res = await post('/api/coupons', { title: '피자 무료', brand: '테스트피자', code: 'PZ-1', category: '음식' });
  assert.equal(res.status, 201);
  const c = await res.json();
  assert.equal(c.title, '피자 무료');
  assert.ok(!('code' in c));
});

test('필수값이 없으면 400', async () => {
  const res = await post('/api/coupons', { title: '코드 없음' });
  assert.equal(res.status, 400);
  assert.ok((await res.json()).errors.length >= 2);
});

test('다운로드하면 코드가 오고 횟수가 오른다', async () => {
  const res = await post('/api/coupons/1/download', {});
  assert.equal(res.status, 200);
  const c = await res.json();
  assert.equal(c.code, 'CAFE-FREE-001');
  assert.equal(c.downloads, 1);
});

test('만료된 쿠폰은 목록에서 빠진다', async () => {
  await post('/api/coupons', { title: '지난 쿠폰', brand: '옛날', code: 'OLD', expiresAt: '2000-01-01' });
  const rows = await (await fetch(`${base}/api/coupons?q=${encodeURIComponent('지난')}`)).json();
  assert.equal(rows.length, 0);
});

test('없는 쿠폰과 경로 탈출', async () => {
  assert.equal((await post('/api/coupons/999/download', {})).status, 404);
  assert.equal((await fetch(`${base}/..%2fpackage.json`)).status, 403);
});

test('PWA 파일 제공', async () => {
  const html = await fetch(`${base}/`);
  assert.match(await html.text(), /manifest\.webmanifest/);
  const m = await fetch(`${base}/manifest.webmanifest`);
  assert.equal(m.headers.get('content-type'), 'application/manifest+json');
  assert.equal((await fetch(`${base}/sw.js`)).status, 200);
});
