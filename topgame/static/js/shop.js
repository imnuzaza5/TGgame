// ============================================================
//  TOPGAME SHOP — talks to Flask API
// ============================================================
let games = [];
let packages = [];
let settings = {};
let currentCustomer = null;  // null when guest, {id, username, ...} when logged in
let currentOrder = { game_id: null, package_id: null, customer_data: '', contact: '' };
let pendingOrderId = null;
let pendingSlipFile = null;

// ============================================================
//  API
// ============================================================
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    headers: opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {},
    credentials: 'same-origin',
    ...opts,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.message || err.error || 'request_failed');
  }
  return res.json();
}
const apiGet = (p) => api(p);
const apiPost = (p, body) => api(p, { method: 'POST', body: JSON.stringify(body) });
const apiUpload = (p, file) => {
  const fd = new FormData();
  fd.append('file', file);
  return api(p, { method: 'POST', body: fd });
};

// ============================================================
//  HELPERS
// ============================================================
function fmtMoney(n) {
  return new Intl.NumberFormat('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 2 }).format(n) + ' ฿';
}
function getGame(id) { return games.find(g => g.id === id); }
function getPackage(id) { return packages.find(p => p.id === id); }
function packagesOfGame(gid) { return packages.filter(p => p.game_id === gid); }

function toast(msg, isErr) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = isErr ? 'show error' : 'show';
  setTimeout(() => t.className = '', 2800);
}

function statusBadge(s) {
  const map = {
    pending:   ['badge-pending',   'รอชำระ'],
    review:    ['badge-review',    'รอตรวจสอบ'],
    paid:      ['badge-paid',      'สำเร็จ'],
    cancelled: ['badge-cancelled', 'ยกเลิก']
  };
  const [cls, label] = map[s] || ['badge-pending', s];
  return `<span class="badge ${cls}">${label}</span>`;
}

function applySettings() {
  document.title = `${settings.shop_name || 'TopGame'} — ${settings.shop_tagline || ''}`;
  const logoMark = document.getElementById('navLogoMark');
  if (settings.shop_logo) {
    logoMark.innerHTML = `<img src="${settings.shop_logo}" alt="logo">`;
    logoMark.classList.add('has-image');
  } else {
    logoMark.innerHTML = (settings.shop_name || 'TG').slice(0, 2).toUpperCase();
    logoMark.classList.remove('has-image');
  }
  const ln = document.getElementById('navLogoText');
  ln.firstChild.textContent = settings.shop_name || 'TopGame.shop';
  document.getElementById('heroTagline').textContent = (settings.shop_tagline || '') + ' โอนเงิน รอรับไอเทมได้ภายใน 5 นาที';
  document.getElementById('footerShop').textContent = `© ${settings.shop_name || 'TopGame'} — ${settings.shop_tagline || ''}`;
}

// ============================================================
//  NAVIGATION
// ============================================================
async function navigateTo(page) {
  document.querySelectorAll('.page').forEach(p => p.classList.remove('active'));
  document.getElementById('page-' + page).classList.add('active');
  window.scrollTo({ top: 0, behavior: 'smooth' });
  if (page === 'home') {
    await loadInitialData();
  }
  if (page === 'my-orders') {
    await loadMyOrders();
  }
  // close any open dropdown
  document.querySelectorAll('.account-menu').forEach(m => m.classList.remove('open'));
}

// ============================================================
//  LOAD DATA
// ============================================================
async function loadInitialData() {
  try {
    const [g, p, s, me] = await Promise.all([
      apiGet('/games'),
      apiGet('/packages'),
      apiGet('/settings'),
      apiGet('/customer/me'),
    ]);
    games = g;
    packages = p;
    settings = s;
    currentCustomer = me.logged_in ? me : null;
    applySettings();
    renderNavAccount();
    renderHome();
  } catch (err) {
    toast('โหลดข้อมูลล้มเหลว: ' + err.message, true);
  }
}

// ============================================================
//  HOME
// ============================================================
function renderHome() {
  document.getElementById('statGames').textContent = games.length;
  const grid = document.getElementById('homeGamesGrid');
  if (games.length === 0) {
    grid.innerHTML = `<div class="empty" style="grid-column: 1 / -1;"><p>ยังไม่มีเกมในระบบ</p></div>`;
  } else {
    grid.innerHTML = games.map(g => {
      const minPrice = g.min_price;
      return `
        <div class="game-card" onclick="openGame(${g.id})">
          <div class="game-cover" style="${g.image_path ? `background-image:url('${g.image_path}')` : `background:${g.color || '#1a1d26'}`}">
            ${g.image_path ? '' : `<div class="game-cover-fallback">${g.name.slice(0,2).toUpperCase()}</div>`}
            <div class="game-cover-overlay"></div>
          </div>
          <div class="game-info">
            <div class="game-name">${g.name}</div>
            <div class="game-meta">
              <span>${g.package_count || 0} แพ็คเกจ</span>
              <span class="price">${minPrice !== null ? 'เริ่ม ' + fmtMoney(minPrice) : 'เร็วๆ นี้'}</span>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }
  renderHowToOrder();
}

function escapeHtml(text) {
  const div = document.createElement('div');
  div.textContent = text;
  return div.innerHTML;
}

function renderHowToOrder() {
  const container = document.getElementById('howToOrderContent');
  if (!container) return;
  const text = (settings.how_to_order || '').trim();
  if (!text) {
    container.innerHTML = `<div class="how-empty">ยังไม่มีข้อมูลวิธีสั่งซื้อ</div>`;
    return;
  }

  // Split by blank lines into blocks
  const blocks = text.split(/\n\s*\n/).map(b => b.trim()).filter(Boolean);

  // Try to parse each block as "N. title\ndescription"
  const steps = blocks.map(block => {
    // Match "1." or "1)" at start
    const match = block.match(/^(\d+)[.)]\s*(.+?)(?:\n([\s\S]+))?$/);
    if (match) {
      return {
        num: match[1],
        title: match[2].trim(),
        desc: (match[3] || '').trim(),
      };
    }
    return null;
  });

  // If all blocks parsed as steps → render as numbered cards
  if (steps.every(Boolean) && steps.length > 0) {
    container.innerHTML = `<div class="how-steps">${
      steps.map(s => `
        <div class="how-step">
          <div class="how-step-num">${s.num}</div>
          <div class="how-step-content">
            <div class="how-step-title">${escapeHtml(s.title)}</div>
            ${s.desc ? `<div class="how-step-desc">${escapeHtml(s.desc)}</div>` : ''}
          </div>
        </div>
      `).join('')
    }</div>`;
  } else {
    // Plain text fallback — preserve line breaks
    container.innerHTML = `<div class="how-plain">${escapeHtml(text)}</div>`;
  }
}

// ============================================================
//  ORDER
// ============================================================
function openGame(gameId) {
  const g = getGame(gameId);
  if (!g) return;
  currentOrder = { game_id: gameId, package_id: null, customer_data: '', contact: '' };

  document.getElementById('orderBreadcrumb').textContent = g.name;
  document.getElementById('orderGameName').textContent = g.name;
  document.getElementById('orderGameDesc').textContent = g.description || '';
  const cover = document.getElementById('orderGameCover');
  if (g.image_path) {
    cover.style.background = `url('${g.image_path}') center/cover`;
    cover.innerHTML = '';
  } else {
    cover.style.background = g.color || '#1a1d26';
    cover.innerHTML = `<div style="width:100%;height:100%;display:flex;align-items:center;justify-content:center;font-family:'Sora',sans-serif;font-weight:800;font-size:24px;color:rgba(0,0,0,0.4);">${g.name.slice(0,2).toUpperCase()}</div>`;
  }

  const pkgs = packagesOfGame(gameId);
  const pgrid = document.getElementById('packageGrid');
  if (pkgs.length === 0) {
    pgrid.innerHTML = `<div class="empty" style="grid-column: 1 / -1;"><p>ยังไม่มีแพ็คเกจสำหรับเกมนี้</p></div>`;
  } else {
    pgrid.innerHTML = pkgs.map(p => `
      <div class="package-option" data-pid="${p.id}" onclick="selectPackage(${p.id})">
        <div class="package-name">${p.name}</div>
        <div class="package-price">${fmtMoney(p.price)}</div>
        ${p.note ? `<div class="package-note">${p.note}</div>` : ''}
      </div>
    `).join('');
  }

  const fieldNames = (g.fields || 'Player ID').split(',').map(s => s.trim());
  document.getElementById('customerFields').innerHTML = fieldNames.map((f, i) => `
    <input type="text" placeholder="${f}" data-field="${i}" oninput="updateCustomerData()" style="margin-bottom: 10px;">
  `).join('');

  document.getElementById('contactInput').value = currentCustomer?.phone || '';
  currentOrder.contact = currentCustomer?.phone || '';
  document.getElementById('sumGame').textContent = g.name;
  document.getElementById('sumPackage').textContent = '—';
  document.getElementById('sumTotal').textContent = '0 ฿';
  document.getElementById('orderConfirmBtn').disabled = true;

  navigateTo('order');
}

function selectPackage(pid) {
  currentOrder.package_id = pid;
  document.querySelectorAll('.package-option').forEach(el => {
    el.classList.toggle('selected', parseInt(el.dataset.pid) === pid);
  });
  const p = getPackage(pid);
  document.getElementById('sumPackage').textContent = p.name;
  document.getElementById('sumTotal').textContent = fmtMoney(p.price);
  validateOrder();
}

function updateCustomerData() {
  const inputs = document.querySelectorAll('#customerFields input');
  const vals = Array.from(inputs).map(i => i.value.trim()).filter(Boolean);
  currentOrder.customer_data = vals.join(' / ');
  validateOrder();
}

document.getElementById('contactInput').addEventListener('input', (e) => {
  currentOrder.contact = e.target.value.trim();
  validateOrder();
});

function validateOrder() {
  const inputs = document.querySelectorAll('#customerFields input');
  const allFilled = Array.from(inputs).every(i => i.value.trim().length > 0);
  const valid = currentOrder.package_id && allFilled && currentOrder.contact.length >= 9;
  document.getElementById('orderConfirmBtn').disabled = !valid;
}

async function confirmOrder() {
  try {
    const result = await apiPost('/orders', currentOrder);
    pendingOrderId = result.order_id;
    showPayment(result.order_id, result.amount);
  } catch (err) {
    toast('สั่งซื้อล้มเหลว: ' + err.message, true);
  }
}

// ============================================================
//  PAYMENT
// ============================================================
function showPayment(orderId, amount) {
  pendingSlipFile = null;
  document.getElementById('payOrderId').textContent = '#' + orderId;
  document.getElementById('payBankName').textContent = settings.bank || 'ธนาคาร';
  document.getElementById('payAmount').textContent = fmtMoney(amount);
  document.getElementById('payAccount').textContent = settings.account_number || '—';
  document.getElementById('payHolder').textContent = settings.account_name || '—';

  // Bank icon (if uploaded by admin)
  const wrap = document.getElementById('payBankIconWrap');
  const img = document.getElementById('payBankIcon');
  if (settings.bank_icon) {
    img.src = settings.bank_icon;
    wrap.style.display = 'flex';
  } else {
    wrap.style.display = 'none';
  }

  const up = document.getElementById('slipUpload');
  up.classList.remove('has-file');
  up.style.backgroundImage = '';
  up.querySelector('.upload-text').textContent = '📷 คลิกเพื่อเลือกรูปสลิป';
  document.getElementById('slipFile').value = '';
  document.getElementById('paymentSubmitBtn').disabled = true;

  navigateTo('payment');
}

function copyAccount() {
  const text = settings.account_number || '';
  if (!text) { toast('ไม่มีเลขบัญชี', true); return; }
  copyText(text)
    .then(() => toast('คัดลอกเลขบัญชีแล้ว'))
    .catch(() => toast('คัดลอกไม่สำเร็จ', true));
}

// Robust clipboard copy that works on non-HTTPS / LAN IPs
// (navigator.clipboard requires a secure context — this falls back to execCommand)
function copyText(text) {
  // Modern API — only works on HTTPS or localhost
  if (navigator.clipboard && window.isSecureContext) {
    return navigator.clipboard.writeText(text);
  }
  // Legacy fallback — works everywhere including LAN IP
  return new Promise((resolve, reject) => {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '0';
    ta.style.left = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, text.length);
    try {
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      ok ? resolve() : reject(new Error('execCommand failed'));
    } catch (err) {
      document.body.removeChild(ta);
      reject(err);
    }
  });
}

document.getElementById('slipFile').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    toast('ไฟล์ต้องไม่เกิน 5MB', true);
    return;
  }
  pendingSlipFile = file;
  const reader = new FileReader();
  reader.onload = (ev) => {
    const up = document.getElementById('slipUpload');
    up.classList.add('has-file');
    up.style.backgroundImage = `url('${ev.target.result}')`;
    up.querySelector('.upload-text').textContent = '✓ เปลี่ยนรูปสลิป';
    document.getElementById('paymentSubmitBtn').disabled = false;
  };
  reader.readAsDataURL(file);
});

async function submitPayment() {
  if (!pendingSlipFile) { toast('กรุณาเลือกรูปสลิป', true); return; }
  try {
    await apiUpload(`/orders/${pendingOrderId}/slip`, pendingSlipFile);
    const order = await apiGet('/orders/' + pendingOrderId);
    showSuccess(order);
  } catch (err) {
    toast('แจ้งโอนล้มเหลว: ' + err.message, true);
  }
}

// ============================================================
//  SUCCESS
// ============================================================
function showSuccess(order) {
  document.getElementById('successInfo').innerHTML = `
    <div class="success-info-row"><span>เลขออเดอร์</span><span class="mono">#${order.id}</span></div>
    <div class="success-info-row"><span>เกม</span><span>${order.game_name || '—'}</span></div>
    <div class="success-info-row"><span>แพ็คเกจ</span><span>${order.package_name || '—'}</span></div>
    <div class="success-info-row"><span>ยอด</span><strong>${fmtMoney(order.amount)}</strong></div>
    <div class="success-info-row"><span>สถานะ</span><span style="color: var(--info);">รอตรวจสอบสลิป</span></div>
  `;
  navigateTo('success');
}

// ============================================================
//  CUSTOMER AUTH
// ============================================================
function renderNavAccount() {
  const container = document.getElementById('navAccount');
  if (currentCustomer) {
    const initial = currentCustomer.username.slice(0, 1).toUpperCase();
    container.innerHTML = `
      <div class="account-menu" id="accountMenu">
        <button class="account-trigger" onclick="toggleAccountMenu(event)">
          <div class="account-avatar">${initial}</div>
          <span>${currentCustomer.username}</span>
          <svg width="12" height="12" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2"><path stroke-linecap="round" d="M19 9l-7 7-7-7"/></svg>
        </button>
        <div class="account-dropdown">
          <a onclick="navigateTo('my-orders')">
            <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"/></svg>
            ออเดอร์ของฉัน
          </a>
          <a href="/admin" target="_blank">
            <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"/><path stroke-linecap="round" stroke-linejoin="round" d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"/></svg>
            หน้าแอดมิน
          </a>
          <hr>
          <a onclick="customerLogout()" class="danger">
            <svg width="16" height="16" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2"><path stroke-linecap="round" stroke-linejoin="round" d="M17 16l4-4m0 0l-4-4m4 4H7m6 4v1a3 3 0 01-3 3H6a3 3 0 01-3-3V7a3 3 0 013-3h4a3 3 0 013 3v1"/></svg>
            ออกจากระบบ
          </a>
        </div>
      </div>
    `;
  } else {
    container.innerHTML = `
      <button class="account-btn" onclick="openModal('loginModal')">
        <svg width="14" height="14" fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2.5"><path stroke-linecap="round" stroke-linejoin="round" d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"/></svg>
        เข้าสู่ระบบ
      </button>
    `;
  }
}

function toggleAccountMenu(e) {
  e.stopPropagation();
  document.getElementById('accountMenu').classList.toggle('open');
}
document.addEventListener('click', () => {
  document.querySelectorAll('.account-menu').forEach(m => m.classList.remove('open'));
});

function openModal(id) {
  document.getElementById(id).classList.add('active');
}
function closeModal(id) {
  document.getElementById(id).classList.remove('active');
}
document.querySelectorAll('.modal-overlay').forEach(o => {
  o.addEventListener('click', (e) => {
    if (e.target === o) o.classList.remove('active');
  });
});

async function customerLogin() {
  const username = document.getElementById('loginUsername').value.trim();
  const password = document.getElementById('loginPassword').value;
  if (!username || !password) { toast('กรุณากรอกข้อมูลให้ครบ', true); return; }
  try {
    await apiPost('/customer/login', { username, password });
    currentCustomer = await apiGet('/customer/me');
    closeModal('loginModal');
    document.getElementById('loginPassword').value = '';
    renderNavAccount();
    toast(`ยินดีต้อนรับ ${currentCustomer.username}!`);
  } catch (err) {
    toast(err.message || 'เข้าสู่ระบบล้มเหลว', true);
  }
}

async function customerRegister() {
  const username = document.getElementById('regUsername').value.trim();
  const password = document.getElementById('regPassword').value;
  const email = document.getElementById('regEmail').value.trim();
  const phone = document.getElementById('regPhone').value.trim();
  if (username.length < 3) { toast('ชื่อผู้ใช้ต้องมีอย่างน้อย 3 ตัวอักษร', true); return; }
  if (password.length < 6) { toast('รหัสผ่านต้องมีอย่างน้อย 6 ตัวอักษร', true); return; }
  try {
    await apiPost('/customer/register', { username, password, email, phone });
    currentCustomer = await apiGet('/customer/me');
    closeModal('registerModal');
    document.getElementById('customerRegisterForm').reset();
    renderNavAccount();
    toast(`สมัครสมาชิกสำเร็จ! ยินดีต้อนรับ ${currentCustomer.username}`);
  } catch (err) {
    toast(err.message || 'สมัครสมาชิกล้มเหลว', true);
  }
}

async function customerLogout() {
  try {
    await apiPost('/customer/logout', {});
    currentCustomer = null;
    renderNavAccount();
    if (document.getElementById('page-my-orders').classList.contains('active')) {
      navigateTo('home');
    }
    toast('ออกจากระบบแล้ว');
  } catch (err) {
    toast('ผิดพลาด: ' + err.message, true);
  }
}

// ============================================================
//  MY ORDERS
// ============================================================
async function loadMyOrders() {
  const container = document.getElementById('myOrdersList');
  if (!currentCustomer) {
    container.innerHTML = `
      <div class="empty">
        <p style="margin-bottom: 16px;">กรุณาเข้าสู่ระบบเพื่อดูประวัติการสั่งซื้อ</p>
        <button class="btn-primary-lg" style="max-width: 240px; margin: 0 auto;" onclick="openModal('loginModal')">เข้าสู่ระบบ</button>
      </div>
    `;
    return;
  }

  try {
    const orders = await apiGet('/customer/orders');
    if (orders.length === 0) {
      container.innerHTML = `
        <div class="empty">
          <p style="margin-bottom: 16px;">ยังไม่มีออเดอร์</p>
          <button class="btn-primary-lg" style="max-width: 240px; margin: 0 auto;" onclick="navigateTo('home')">เริ่มเติมเกม</button>
        </div>
      `;
      return;
    }
    container.innerHTML = `<div class="my-orders-list">${
      orders.map(o => {
        const game = games.find(g => g.id === o.game_id);
        const cover = game?.image_path
          ? `style="background-image:url('${game.image_path}')"`
          : `style="background:${game?.color || '#1a1d26'}"`;
        const fallback = game?.image_path ? '' : (game?.name.slice(0, 2).toUpperCase() || '?');
        return `
          <div class="order-row">
            <div class="order-row-cover" ${cover}>${fallback}</div>
            <div class="order-row-info">
              <h4>${o.game_name || '—'} · ${o.package_name || '—'}</h4>
              <div class="order-row-meta">
                <span class="mono">#${o.id}</span>
                <span>${o.customer_data}</span>
                <span>${new Date(o.created_at).toLocaleString('th-TH')}</span>
              </div>
            </div>
            <div class="order-row-amount">${fmtMoney(o.amount)}</div>
            ${statusBadge(o.status)}
          </div>
        `;
      }).join('')
    }</div>`;
  } catch (err) {
    container.innerHTML = `<div class="empty"><p>โหลดออเดอร์ล้มเหลว: ${err.message}</p></div>`;
  }
}

// ============================================================
//  SOCKET.IO — live updates from admin
// ============================================================
const socket = io();

// Refresh data silently when admin changes things
async function silentRefresh() {
  try {
    const [g, p, s] = await Promise.all([
      apiGet('/games'),
      apiGet('/packages'),
      apiGet('/settings'),
    ]);
    games = g;
    packages = p;
    settings = s;
    applySettings();
    // Only re-render home if user is on home page (don't disrupt other pages)
    if (document.getElementById('page-home').classList.contains('active')) {
      renderHome();
    }
  } catch (e) {}
}

socket.on('games:changed', silentRefresh);
socket.on('packages:changed', silentRefresh);
socket.on('settings:changed', silentRefresh);

// If customer is viewing their own orders, refresh on status change
socket.on('order:updated', async (data) => {
  if (currentCustomer && document.getElementById('page-my-orders').classList.contains('active')) {
    await loadMyOrders();
    if (data.action === 'status_changed' && data.status === 'paid') {
      toast(`✓ ออเดอร์ #${data.order_id} ได้รับการอนุมัติแล้ว!`);
    }
  }
});

// ============================================================
//  INIT
// ============================================================
loadInitialData();
