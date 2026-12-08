const API = window.API_BASE || '';
const WALLET_KEY = 'ourclub.wallet';
const $ = (s) => document.querySelector(s);

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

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

function card(c, { saved = false } = {}) {
  const exp = c.expiresAt ? `~${esc(c.expiresAt)}` : '기한 없음';
  return `<li class="card">
    <div class="card-body">
      <span class="badge">${esc(c.category)}</span>
      <h3>${esc(c.title)}</h3>
      <p class="brand">${esc(c.brand)}</p>
      ${c.description ? `<p class="desc">${esc(c.description)}</p>` : ''}
      <p class="meta">${exp}${saved ? '' : ` · ${c.downloads}명 받음`}</p>
    </div>
    ${saved
      ? `<div class="actions"><button data-show="${c.id}">코드 보기</button>
         <button class="ghost" data-remove="${c.id}">삭제</button></div>`
      : `<div class="actions"><button data-download="${c.id}">받기</button></div>`}
  </li>`;
}

async function search() {
  const params = new URLSearchParams({ q: $('#q').value.trim(), category: $('#category').value });
  const list = $('#list');
  try {
    const res = await fetch(`${API}/api/coupons?${params}`);
    const rows = await res.json();
    list.innerHTML = rows.length ? rows.map((c) => card(c)).join('') : '<li class="empty">검색 결과가 없어요.</li>';
  } catch {
    list.innerHTML = '<li class="empty">쿠폰을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.</li>';
  }
}

function renderWallet() {
  const rows = wallet.all();
  $('#wallet').innerHTML = rows.length ? rows.map((c) => card(c, { saved: true })).join('')
    : '<li class="empty">아직 받은 쿠폰이 없어요.</li>';
}

function showCode(c) {
  $('#cd-title').textContent = `${c.brand} · ${c.title}`;
  $('#cd-code').textContent = c.code;
  $('#cd-meta').textContent = c.url ? `사용처: ${c.url}` : '';
  $('#code-dialog').showModal();
}

async function download(id) {
  try {
    const res = await fetch(`${API}/api/coupons/${id}/download`, { method: 'POST' });
    if (!res.ok) throw new Error();
    const c = await res.json();
    wallet.save(c);
    showCode(c);
    search();
  } catch {
    alert('쿠폰을 받지 못했어요. 잠시 후 다시 시도해 주세요.');
  }
}

function switchTab(name) {
  for (const t of document.querySelectorAll('.tab')) t.hidden = t.id !== `tab-${name}`;
  for (const b of document.querySelectorAll('.tabs button')) {
    if (b.dataset.tab === name) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  }
  if (name === 'wallet') renderWallet();
}

document.addEventListener('click', (e) => {
  const t = e.target.closest('button');
  if (!t) return;
  if (t.dataset.tab) switchTab(t.dataset.tab);
  if (t.dataset.download) download(Number(t.dataset.download));
  if (t.dataset.show) showCode(wallet.all().find((c) => c.id === Number(t.dataset.show)));
  if (t.dataset.remove) { wallet.remove(Number(t.dataset.remove)); renderWallet(); }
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
  const body = Object.fromEntries(new FormData(e.target));
  const msg = $('#add-msg');
  try {
    const res = await fetch(`${API}/api/coupons`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    });
    const data = await res.json();
    if (!res.ok) { msg.textContent = (data.errors || [data.error]).join(', '); return; }
    msg.textContent = '등록됐어요. 쿠폰 찾기에서 볼 수 있어요.';
    e.target.reset();
    search();
  } catch {
    msg.textContent = '등록하지 못했어요. 인터넷 연결을 확인해 주세요.';
  }
});

const updateNet = () => { $('#net').hidden = navigator.onLine; };
window.addEventListener('online', () => { updateNet(); search(); });
window.addEventListener('offline', updateNet);
updateNet();

if ('serviceWorker' in navigator && !window.Capacitor) {
  navigator.serviceWorker.register('sw.js');
}

search();
