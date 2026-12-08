const API = window.API_BASE || '';
const WALLET_KEY = 'ourclub.wallet';
const TOKEN_KEY = 'ourclub.token';
const $ = (s) => document.querySelector(s);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- 로그인 상태 ----
// 카카오 로그인 후 서버가 /#token=... 으로 돌려보냅니다.
if (location.hash.startsWith('#token=')) {
  localStorage.setItem(TOKEN_KEY, location.hash.slice(7));
  history.replaceState(null, '', location.pathname + location.search);
}
let me = null;
let authConfig = { kakao: false, devLogin: false };

async function api(path, { method = 'GET', body } = {}) {
  const headers = {};
  const token = localStorage.getItem(TOKEN_KEY);
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API}${path}`, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) { localStorage.removeItem(TOKEN_KEY); setMe(null); }
  if (!res.ok) throw Object.assign(new Error((data.errors || [data.error]).filter(Boolean).join(', ') || '요청 실패'), { status: res.status });
  return data;
}

function setMe(user) {
  me = user;
  $('#who').hidden = !me;
  $('#who').textContent = me ? `${me.nickname}${me.role === 'admin' ? ' (관리자)' : ''}` : '';
  $('#login-btn').hidden = !!me;
  $('#logout-btn').hidden = !me;
  $('#add-login').hidden = !!me;
  $('#add').hidden = !me;
  $('#mine-wrap').hidden = !me;
  $('#review-tab').hidden = me?.role !== 'admin';
  if (!me && !$('#tab-review').hidden) switchTab('find');
  if (me) loadMine();
}

async function loadMe() {
  try { authConfig = await api('/api/auth/config'); } catch { /* 오프라인 */ }
  if (!localStorage.getItem(TOKEN_KEY)) return setMe(null);
  try { setMe(await api('/api/me')); } catch { setMe(null); }
}

function openLogin() {
  $('#kakao-login').href = `${API}/auth/kakao`;
  $('#kakao-login').hidden = !authConfig.kakao;
  $('#dev-login').hidden = !authConfig.devLogin;
  $('#login-none').hidden = authConfig.kakao || authConfig.devLogin;
  $('#login-dialog').showModal();
}

// ---- 내 쿠폰함 (기기 저장) ----
const wallet = {
  all: () => JSON.parse(localStorage.getItem(WALLET_KEY) || '[]'),
  save(c) {
    const list = wallet.all().filter((x) => x.id !== c.id);
    list.unshift({ ...c, savedAt: new Date().toISOString() });
    localStorage.setItem(WALLET_KEY, JSON.stringify(list));
  },
  remove(id) {
    localStorage.setItem(WALLET_KEY, JSON.stringify(wallet.all().filter((x) => x.id !== id)));
  },
};

const STATUS = { pending: '검수 대기', approved: '공개됨', rejected: '반려됨' };

function card(c, mode = 'list') {
  const exp = c.expiresAt ? `~${esc(c.expiresAt)}` : '기한 없음';
  let meta = exp;
  if (mode === 'list') meta += ` · ${c.downloads}명 받음`;
  if (mode === 'review' && c.ownerName) meta += ` · 등록: ${esc(c.ownerName)}`;
  let actions = '';
  if (mode === 'list') actions = `<button data-download="${c.id}">받기</button>`;
  if (mode === 'wallet') actions = `<button data-show="${c.id}">코드 보기</button>
    <button class="ghost" data-remove="${c.id}">삭제</button>`;
  if (mode === 'review' && c.status === 'pending') actions = `<button data-approve="${c.id}">승인</button>
    <button class="ghost" data-reject="${c.id}">반려</button>`;
  const status = (mode === 'mine' || mode === 'review')
    ? `<span class="status status-${c.status}">${STATUS[c.status]}</span>` : '';
  const extra = [];
  if (mode === 'review') {
    extra.push(`<p class="code-inline">코드: ${esc(c.code)}</p>`);
    if (c.url) extra.push(`<p class="meta">링크: <a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.url)}</a></p>`);
  }
  if (c.status === 'rejected' && c.rejectReason) extra.push(`<p class="reason">반려 사유: ${esc(c.rejectReason)}</p>`);
  return `<li class="card" data-id="${c.id}">
    <div class="card-body">
      <span class="badge">${esc(c.category)}</span> ${status}
      <h3>${esc(c.title)}</h3>
      <p class="brand">${esc(c.brand)}</p>
      ${c.description ? `<p class="desc">${esc(c.description)}</p>` : ''}
      ${extra.join('')}
      <p class="meta">${meta}</p>
      <form class="reject-form" data-reject-form="${c.id}" hidden>
        <input name="reason" placeholder="반려 사유 (등록자에게 보여요)" maxlength="200" required>
        <button type="submit">반려하기</button>
      </form>
    </div>
    ${actions ? `<div class="actions">${actions}</div>` : ''}
  </li>`;
}

const emptyLi = (text) => `<li class="empty">${text}</li>`;

async function search() {
  const params = new URLSearchParams({ q: $('#q').value.trim(), category: $('#category').value });
  try {
    const rows = await api(`/api/coupons?${params}`);
    $('#list').innerHTML = rows.length ? rows.map((c) => card(c)).join('') : emptyLi('검색 결과가 없어요.');
  } catch {
    $('#list').innerHTML = emptyLi('쿠폰을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.');
  }
}

async function loadMine() {
  try {
    const rows = await api('/api/my/coupons');
    $('#mine').innerHTML = rows.length ? rows.map((c) => card(c, 'mine')).join('') : emptyLi('아직 등록한 쿠폰이 없어요.');
  } catch { /* 로그아웃되었거나 오프라인 */ }
}

let reviewStatus = 'pending';
async function loadReview() {
  for (const b of document.querySelectorAll('[data-review]')) {
    if (b.dataset.review === reviewStatus) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  try {
    const rows = await api(`/api/admin/coupons?status=${reviewStatus}`);
    $('#review').innerHTML = rows.length ? rows.map((c) => card(c, 'review')).join('') : emptyLi('해당하는 쿠폰이 없어요.');
  } catch (e) {
    $('#review').innerHTML = emptyLi(esc(e.message));
  }
}

function renderWallet() {
  const rows = wallet.all();
  $('#wallet').innerHTML = rows.length ? rows.map((c) => card(c, 'wallet')).join('') : emptyLi('아직 받은 쿠폰이 없어요.');
}

function showCode(c) {
  $('#cd-title').textContent = `${c.brand} · ${c.title}`;
  $('#cd-code').textContent = c.code;
  $('#cd-meta').textContent = c.url ? `사용처: ${c.url}` : '';
  $('#code-dialog').showModal();
}

async function download(id) {
  try {
    const c = await api(`/api/coupons/${id}/download`, { method: 'POST' });
    wallet.save(c);
    showCode(c);
    search();
  } catch {
    alert('쿠폰을 받지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

async function review(id, action, reason) {
  try {
    await api(`/api/admin/coupons/${id}/${action}`, { method: 'POST', body: reason ? { reason } : {} });
    loadReview();
    search();
  } catch (e) {
    alert(e.message);
  }
}

function switchTab(name) {
  for (const t of document.querySelectorAll('.tab')) t.hidden = t.id !== `tab-${name}`;
  for (const b of document.querySelectorAll('.tabs button')) {
    if (b.dataset.tab === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  if (name === 'wallet') renderWallet();
  if (name === 'add' && me) loadMine();
  if (name === 'review') loadReview();
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  const d = t.dataset;
  if (d.tab) switchTab(d.tab);
  if (d.download) download(Number(d.download));
  if (d.show) showCode(wallet.all().find((c) => c.id === Number(d.show)));
  if (d.remove) { wallet.remove(Number(d.remove)); renderWallet(); }
  if (d.login !== undefined) openLogin();
  if (d.review) { reviewStatus = d.review; loadReview(); }
  if (d.approve) review(Number(d.approve), 'approve');
  if (d.reject) {
    const f = document.querySelector(`[data-reject-form="${d.reject}"]`);
    f.hidden = false;
    f.reason.focus();
  }
});

document.addEventListener('submit', (e) => {
  const f = e.target.closest('[data-reject-form]');
  if (!f) return;
  e.preventDefault();
  review(Number(f.dataset.rejectForm), 'reject', f.reason.value.trim());
});

$('#login-btn').addEventListener('click', openLogin);
$('#login-close').addEventListener('click', () => $('#login-dialog').close());
$('#logout-btn').addEventListener('click', async () => {
  try { await api('/api/auth/logout', { method: 'POST' }); } catch { /* 무시 */ }
  localStorage.removeItem(TOKEN_KEY);
  setMe(null);
});
$('#dev-login').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target;
  try {
    const { token, user } = await api('/api/auth/dev-login', {
      method: 'POST', body: { nickname: f.nickname.value, admin: f.admin.checked } });
    localStorage.setItem(TOKEN_KEY, token);
    setMe(user);
    $('#login-dialog').close();
  } catch (err) {
    alert(err.message);
  }
});

$('#cd-close').addEventListener('click', () => $('#code-dialog').close());
$('#cd-copy').addEventListener('click', async () => {
  await navigator.clipboard?.writeText($('#cd-code').textContent);
  $('#cd-copy').textContent = '복사됨';
  setTimeout(() => { $('#cd-copy').textContent = '코드 복사'; }, 1500);
});

let timer;
$('#q').addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(search, 250); });
$('#category').addEventListener('change', search);
$('#search').addEventListener('submit', (e) => { e.preventDefault(); search(); });

$('#add').addEventListener('submit', async (e) => {
  e.preventDefault();
  const msg = $('#add-msg');
  try {
    const c = await api('/api/coupons', { method: 'POST', body: Object.fromEntries(new FormData(e.target)) });
    msg.textContent = c.status === 'approved' ? '등록되어 바로 공개됐어요.' : '등록됐어요. 관리자 검수 후 공개돼요.';
    e.target.reset();
    loadMine();
    search();
  } catch (err) {
    msg.textContent = err.status ? err.message : '등록하지 못했어요. 인터넷 연결을 확인해 주세요.';
  }
});

const updateNet = () => { $('#net').hidden = navigator.onLine; };
window.addEventListener('online', () => { updateNet(); search(); });
window.addEventListener('offline', updateNet);
updateNet();

if ('serviceWorker' in navigator && !window.Capacitor) {
  navigator.serviceWorker.register('sw.js');
}

loadMe();
search();
