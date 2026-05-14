// ============================================================
//  TOPGAME ADMIN — talks to Flask API
// ============================================================

// state
let games = [];
let packages = [];
let orders = [];
let settings = {};
let pendingImageFile = null;  // pending game cover upload

// ============================================================
//  API HELPERS
// ============================================================
async function api(path, opts = {}) {
  const res = await fetch('/api' + path, {
    headers: opts.body && !(opts.body instanceof FormData) ? { 'Content-Type': 'application/json' } : {},
    credentials: 'same-origin',
    ...opts,
  });
  if (res.status === 401) {
    document.getElementById('app').classList.remove('active');
    document.getElementById('login').style.display = 'flex';
    throw new Error('unauthorized');
  }
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'request_failed');
  }
  return res.json();
}

const apiGet = (p) => api(p);
const apiPost = (p, body) => api(p, { method: 'POST', body: JSON.stringify(body) });
const apiPut = (p, body) => api(p, { method: 'PUT', body: JSON.stringify(body) });
const apiPatch = (p, body) => api(p, { method: 'PATCH', body: JSON.stringify(body) });
const apiDelete = (p) => api(p, { method: 'DELETE' });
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
function fmtTime(iso) {
  const d = new Date(iso);
  const diff = (Date.now() - d.getTime()) / 1000;
  if (diff < 60) return Math.round(diff) + ' วินาทีก่อน';
  if (diff < 3600) return Math.round(diff / 60) + ' นาทีก่อน';
  if (diff < 86400) return Math.round(diff / 3600) + ' ชม.ก่อน';
  return d.toLocaleDateString('th-TH');
}
function statusBadge(s) {
  const map = {
    pending:   ['badge-pending',   'รอตรวจ'],
    review:    ['badge-review',    'ตรวจสอบ'],
    paid:      ['badge-paid',      'สำเร็จ'],
    cancelled: ['badge-cancelled', 'ยกเลิก']
  };
  const [cls, label] = map[s] || ['badge-pending', s];
  return `<span class="badge ${cls}">${label}</span>`;
}
function getGame(id) { return games.find(g => g.id === id); }
function getPackage(id) { return packages.find(p => p.id === id); }

function toast(msg, isErr) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.className = isErr ? 'show error' : 'show';
  setTimeout(() => t.className = '', 2800);
}

// ============================================================
//  AUTH
// ============================================================
document.getElementById('loginForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  try {
    await apiPost('/login', {
      username: document.getElementById('loginUser').value,
      password: document.getElementById('loginPass').value,
    });
    showApp();
  } catch (err) {
    toast('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง', true);
  }
});

document.getElementById('logoutBtn').addEventListener('click', async () => {
  await apiPost('/logout', {});
  closeSidebar();
  document.getElementById('app').classList.remove('active');
  document.getElementById('login').style.display = 'flex';
  document.getElementById('loginPass').value = '';
});

async function showApp() {
  document.getElementById('login').style.display = 'none';
  document.getElementById('app').classList.add('active');
  await loadAll();
}

async function checkAuth() {
  try {
    const me = await apiGet('/me');
    if (me.logged_in) showApp();
  } catch (e) {}
}
checkAuth();

// ============================================================
//  DATA LOADING
// ============================================================
async function loadAll() {
  try {
    [games, packages, orders, settings] = await Promise.all([
      apiGet('/games'),
      apiGet('/packages'),
      apiGet('/orders'),
      apiGet('/settings'),
    ]);
    renderDashboard();
    renderGames();
    fillPackageGameSelects();
    renderPackages();
    renderOrders();
    renderSettings();
    setupLogoUpload();
    applyLogoEverywhere();
  } catch (err) {
    if (err.message !== 'unauthorized') toast('โหลดข้อมูลล้มเหลว: ' + err.message, true);
  }
}

// ============================================================
//  NAVIGATION
// ============================================================
document.querySelectorAll('.nav-item[data-page]').forEach(btn => {
  btn.addEventListener('click', () => navigateTo(btn.dataset.page));
});
async function navigateTo(page) {
  document.querySelectorAll('.nav-item[data-page]').forEach(b => {
    b.classList.toggle('active', b.dataset.page === page);
  });
  document.querySelectorAll('.page').forEach(p => {
    p.classList.toggle('active', p.id === 'page-' + page);
  });
  // Auto-close sidebar on mobile after navigation
  closeSidebar();
  // refresh data on navigate
  if (page === 'dashboard' || page === 'orders') {
    orders = await apiGet('/orders');
    if (page === 'dashboard') renderDashboard();
    if (page === 'orders') renderOrders();
  }
}

// Mobile sidebar drawer toggle
function toggleSidebar() {
  const sb = document.querySelector('.sidebar');
  const ov = document.querySelector('.sidebar-overlay');
  const isOpen = sb.classList.toggle('open');
  ov.classList.toggle('active', isOpen);
  document.body.style.overflow = isOpen ? 'hidden' : '';
}
function closeSidebar() {
  const sb = document.querySelector('.sidebar');
  const ov = document.querySelector('.sidebar-overlay');
  sb.classList.remove('open');
  ov.classList.remove('active');
  document.body.style.overflow = '';
}

// ============================================================
//  DASHBOARD
// ============================================================
async function renderDashboard() {
  let stats;
  try {
    stats = await apiGet('/stats');
  } catch { return; }

  document.getElementById('dashStats').innerHTML = `
    <div class="stat-card">
      <div class="stat-label">ออเดอร์รอตรวจ</div>
      <div class="stat-value" style="color: var(--warn);">${stats.pending}</div>
      <div class="stat-meta">รวม pending + review</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">สำเร็จวันนี้</div>
      <div class="stat-value" style="color: var(--success);">${stats.paid_today_count}</div>
      <div class="stat-meta">ออเดอร์ที่ส่งของแล้ว</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">รายได้วันนี้</div>
      <div class="stat-value">${fmtMoney(stats.revenue_today)}</div>
      <div class="stat-meta">จาก ${stats.paid_today_count} ออเดอร์</div>
    </div>
    <div class="stat-card">
      <div class="stat-label">เกมในระบบ</div>
      <div class="stat-value">${stats.games_count}</div>
      <div class="stat-meta">${stats.packages_count} แพ็คเกจรวม</div>
    </div>
  `;

  const recent = orders.slice(0, 5);
  document.getElementById('dashOrdersTable').innerHTML = renderOrderTable(recent);
}

// ============================================================
//  ORDERS
// ============================================================
function renderOrders() {
  document.getElementById('ordersTable').innerHTML = renderOrderTable(orders);
}

function renderOrderTable(list) {
  if (list.length === 0) return `<div class="empty"><p>ยังไม่มีออเดอร์</p></div>`;
  return `
    <table>
      <thead>
        <tr><th>เลขออเดอร์</th><th>เกม</th><th>แพ็คเกจ</th><th>ยอด</th><th>เวลา</th><th>สถานะ</th><th></th></tr>
      </thead>
      <tbody>
        ${list.map(o => {
          const hasSlip = !!o.slip_path;
          return `
            <tr>
              <td>
                <span class="mono" style="color: var(--text-muted); font-size: 12px;">#${o.id}</span>
                ${hasSlip ? `<span title="มีสลิปแนบ" style="margin-left: 6px; color: var(--accent);">●</span>` : ''}
              </td>
              <td>${o.game_name || '—'}</td>
              <td>${o.package_name || '—'}</td>
              <td><strong>${fmtMoney(o.amount)}</strong></td>
              <td style="color: var(--text-muted);">${fmtTime(o.created_at)}</td>
              <td>${statusBadge(o.status)}</td>
              <td><button class="btn btn-sm" onclick="viewOrder('${o.id}')">ดู</button></td>
            </tr>
          `;
        }).join('')}
      </tbody>
    </table>
  `;
}

async function viewOrder(id) {
  let o;
  try {
    o = await apiGet('/orders/' + id);
  } catch {
    toast('โหลดออเดอร์ไม่สำเร็จ', true);
    return;
  }

  document.getElementById('orderModalBody').innerHTML = `
    <div style="display: grid; gap: 12px; font-size: 13px;">
      <div style="display: flex; justify-content: space-between;"><span style="color: var(--text-muted);">เลขออเดอร์</span><span class="mono">#${o.id}</span></div>
      <div style="display: flex; justify-content: space-between;"><span style="color: var(--text-muted);">เกม</span><span>${o.game_name || '—'}</span></div>
      <div style="display: flex; justify-content: space-between;"><span style="color: var(--text-muted);">แพ็คเกจ</span><span>${o.package_name || '—'}</span></div>
      <div style="display: flex; justify-content: space-between;"><span style="color: var(--text-muted);">ข้อมูลผู้เล่น</span><span class="mono">${o.customer_data}</span></div>
      <div style="display: flex; justify-content: space-between;"><span style="color: var(--text-muted);">เบอร์ติดต่อ</span><span class="mono">${o.contact}</span></div>
      <div style="display: flex; justify-content: space-between;"><span style="color: var(--text-muted);">ยอด</span><strong>${fmtMoney(o.amount)}</strong></div>
      <div style="display: flex; justify-content: space-between;"><span style="color: var(--text-muted);">สถานะ</span>${statusBadge(o.status)}</div>
      <div style="display: flex; justify-content: space-between;"><span style="color: var(--text-muted);">เวลาสั่งซื้อ</span><span>${new Date(o.created_at).toLocaleString('th-TH')}</span></div>
      ${o.submitted_at ? `<div style="display: flex; justify-content: space-between;"><span style="color: var(--text-muted);">เวลาแจ้งโอน</span><span>${new Date(o.submitted_at).toLocaleString('th-TH')}</span></div>` : ''}
    </div>

    <div style="margin-top: 20px; padding-top: 20px; border-top: 1px solid var(--border);">
      <div style="display: flex; justify-content: space-between; align-items: center; margin-bottom: 12px;">
        <span style="font-family: 'Sora', sans-serif; font-weight: 600; font-size: 14px;">สลิปการโอนเงิน</span>
        ${o.slip_path ? `<button class="btn btn-sm" onclick="viewSlipFull('${o.id}', '${o.slip_path}', ${o.amount})">ดูเต็มจอ ↗</button>` : ''}
      </div>
      ${o.slip_path ? `
        <div style="background: var(--bg); border: 1px solid var(--border); border-radius: 10px; padding: 8px; cursor: zoom-in;" onclick="viewSlipFull('${o.id}', '${o.slip_path}', ${o.amount})">
          <img src="${o.slip_path}" alt="สลิป" style="width: 100%; max-height: 400px; object-fit: contain; border-radius: 6px; display: block;">
        </div>
      ` : `
        <div style="padding: 24px; text-align: center; background: var(--bg); border: 1px dashed var(--border-strong); border-radius: 10px; color: var(--text-muted); font-size: 13px;">
          ${o.status === 'pending' ? 'ลูกค้ายังไม่ได้แจ้งโอน' : 'ไม่มีสลิปแนบ'}
        </div>
      `}
    </div>

    ${o.status === 'pending' || o.status === 'review' ? `
      <div style="display: flex; gap: 8px; margin-top: 20px;">
        <button class="btn btn-primary" onclick="updateOrderStatus('${o.id}', 'paid')">✓ อนุมัติ + ส่งไอเทม</button>
        <button class="btn btn-danger" onclick="updateOrderStatus('${o.id}', 'cancelled')">ยกเลิก</button>
      </div>
    ` : ''}
  `;
  document.getElementById('orderModal').classList.add('active');
}

function viewSlipFull(id, path, amount) {
  document.getElementById('slipLightbox').classList.add('active');
  document.getElementById('slipLightboxImg').src = path;
  document.getElementById('slipLightboxCaption').textContent = `สลิป #${id} · ${fmtMoney(amount)}`;
}

async function updateOrderStatus(id, status) {
  try {
    await apiPatch(`/orders/${id}/status`, { status });
    closeModal('orderModal');
    orders = await apiGet('/orders');
    renderOrders();
    renderDashboard();
    toast(status === 'paid' ? 'อนุมัติออเดอร์เรียบร้อย' : 'ยกเลิกออเดอร์แล้ว');
  } catch (err) {
    toast('ผิดพลาด: ' + err.message, true);
  }
}

// ============================================================
//  GAMES
// ============================================================
function renderGames() {
  const grid = document.getElementById('gamesGrid');
  grid.innerHTML = games.map(g => `
    <div class="game-card">
      <div class="game-cover" style="${g.image_path ? `background-image:url('${g.image_path}')` : `background:${g.color || '#1a1d26'}`}">
        ${g.image_path ? '' : `<div class="game-cover-fallback">${g.name.slice(0,2).toUpperCase()}</div>`}
      </div>
      <div class="game-info">
        <div class="game-name">${g.name}</div>
        <div class="game-meta">${g.package_count || 0} แพ็คเกจ</div>
        <div class="game-actions">
          <button class="btn btn-sm" onclick="openGameModal(${g.id})">แก้ไข</button>
          <button class="btn btn-sm btn-danger" onclick="deleteGame(${g.id})">ลบ</button>
        </div>
      </div>
    </div>
  `).join('') + `
    <button class="add-game-card" onclick="openGameModal()">
      <svg fill="none" stroke="currentColor" viewBox="0 0 24 24" stroke-width="2"><path stroke-linecap="round" d="M12 4v16m8-8H4"/></svg>
      <span>เพิ่มเกมใหม่</span>
    </button>
  `;
}

function openGameModal(id) {
  pendingImageFile = null;
  if (id) {
    const g = getGame(id);
    document.getElementById('gameModalTitle').textContent = 'แก้ไขเกม';
    document.getElementById('gameId').value = g.id;
    document.getElementById('gameName').value = g.name;
    document.getElementById('gameDesc').value = g.description || '';
    document.getElementById('gameFields').value = g.fields || '';
    setImagePreview(g.image_path || '');
  } else {
    document.getElementById('gameModalTitle').textContent = 'เพิ่มเกมใหม่';
    document.getElementById('gameId').value = '';
    document.getElementById('gameName').value = '';
    document.getElementById('gameDesc').value = '';
    document.getElementById('gameFields').value = '';
    setImagePreview('');
  }
  document.getElementById('gameImageFile').value = '';
  document.getElementById('gameModal').classList.add('active');
}

function setImagePreview(url) {
  const el = document.getElementById('gameImageUpload');
  if (url) {
    el.classList.add('has-image');
    el.style.backgroundImage = `url('${url}')`;
    el.querySelector('.image-upload-text').textContent = 'คลิกเพื่อเปลี่ยนรูป';
  } else {
    el.classList.remove('has-image');
    el.style.backgroundImage = '';
    el.querySelector('.image-upload-text').textContent = 'คลิกเพื่ออัปโหลดรูป (JPG/PNG/WEBP)';
  }
}

document.getElementById('gameImageFile').addEventListener('change', (e) => {
  const file = e.target.files[0];
  if (!file) return;
  if (file.size > 5 * 1024 * 1024) {
    toast('รูปต้องไม่เกิน 5MB', true);
    return;
  }
  pendingImageFile = file;
  // local preview
  const reader = new FileReader();
  reader.onload = (ev) => setImagePreview(ev.target.result);
  reader.readAsDataURL(file);
});

async function saveGame() {
  const id = document.getElementById('gameId').value;
  const name = document.getElementById('gameName').value.trim();
  const description = document.getElementById('gameDesc').value.trim();
  const fields = document.getElementById('gameFields').value.trim() || 'Player ID';
  if (!name) { toast('กรุณากรอกชื่อเกม', true); return; }

  try {
    let gameId;
    if (id) {
      const existing = getGame(parseInt(id));
      await apiPut(`/games/${id}`, {
        name, description, fields,
        image_path: existing.image_path,
        color: existing.color,
      });
      gameId = id;
    } else {
      const colors = ['#ff5b6e','#60a5fa','#ffb547','#c6ff3d','#a78bfa','#f472b6'];
      const result = await apiPost('/games', {
        name, description, fields,
        color: colors[games.length % colors.length],
      });
      gameId = result.id;
    }

    if (pendingImageFile) {
      await apiUpload(`/games/${gameId}/image`, pendingImageFile);
      pendingImageFile = null;
    }

    games = await apiGet('/games');
    closeModal('gameModal');
    renderGames();
    fillPackageGameSelects();
    renderDashboard();
    toast('บันทึกเกมเรียบร้อย');
  } catch (err) {
    toast('ผิดพลาด: ' + err.message, true);
  }
}

async function deleteGame(id) {
  if (!confirm('ลบเกมนี้? แพ็คเกจของเกมนี้จะถูกลบไปด้วย')) return;
  try {
    await apiDelete(`/games/${id}`);
    [games, packages] = await Promise.all([apiGet('/games'), apiGet('/packages')]);
    renderGames();
    fillPackageGameSelects();
    renderPackages();
    renderDashboard();
    toast('ลบเกมแล้ว');
  } catch (err) {
    toast('ผิดพลาด: ' + err.message, true);
  }
}

// ============================================================
//  PACKAGES
// ============================================================
function fillPackageGameSelects() {
  const opts = '<option value="all">— ทุกเกม —</option>' +
    games.map(g => `<option value="${g.id}">${g.name}</option>`).join('');
  document.getElementById('packageGameFilter').innerHTML = opts;
  document.getElementById('packageGameId').innerHTML =
    games.map(g => `<option value="${g.id}">${g.name}</option>`).join('');
}

function renderPackages() {
  const filter = document.getElementById('packageGameFilter').value;
  let pkgs = packages;
  if (filter && filter !== 'all') pkgs = pkgs.filter(p => p.game_id === parseInt(filter));

  const html = pkgs.length === 0
    ? `<div class="empty"><p>ยังไม่มีแพ็คเกจ</p></div>`
    : `
      <table>
        <thead><tr><th>เกม</th><th>ชื่อแพ็คเกจ</th><th>ราคาขาย</th><th>ต้นทุน</th><th>กำไร</th><th>หมายเหตุ</th><th></th></tr></thead>
        <tbody>
          ${pkgs.map(p => {
            const profit = p.cost ? p.price - p.cost : null;
            return `
              <tr>
                <td>${p.game_name || '—'}</td>
                <td><strong>${p.name}</strong></td>
                <td>${fmtMoney(p.price)}</td>
                <td style="color: var(--text-muted);">${p.cost ? fmtMoney(p.cost) : '—'}</td>
                <td style="color: var(--success);">${profit !== null ? fmtMoney(profit) : '—'}</td>
                <td style="color: var(--text-muted);">${p.note || '—'}</td>
                <td>
                  <button class="btn btn-sm" onclick="openPackageModal(${p.id})">แก้ไข</button>
                  <button class="btn btn-sm btn-danger" onclick="deletePackage(${p.id})">ลบ</button>
                </td>
              </tr>
            `;
          }).join('')}
        </tbody>
      </table>
    `;
  document.getElementById('packagesTable').innerHTML = html;
}

function openPackageModal(id) {
  if (games.length === 0) { toast('กรุณาเพิ่มเกมก่อน', true); return; }
  if (id) {
    const p = getPackage(id);
    document.getElementById('packageModalTitle').textContent = 'แก้ไขแพ็คเกจ';
    document.getElementById('packageId').value = p.id;
    document.getElementById('packageGameId').value = p.game_id;
    document.getElementById('packageName').value = p.name;
    document.getElementById('packagePrice').value = p.price;
    document.getElementById('packageCost').value = p.cost || '';
    document.getElementById('packageNote').value = p.note || '';
  } else {
    document.getElementById('packageModalTitle').textContent = 'เพิ่มแพ็คเกจ';
    document.getElementById('packageId').value = '';
    const filter = document.getElementById('packageGameFilter').value;
    document.getElementById('packageGameId').value = (filter && filter !== 'all') ? filter : games[0].id;
    document.getElementById('packageName').value = '';
    document.getElementById('packagePrice').value = '';
    document.getElementById('packageCost').value = '';
    document.getElementById('packageNote').value = '';
  }
  document.getElementById('packageModal').classList.add('active');
}

async function savePackage() {
  const id = document.getElementById('packageId').value;
  const body = {
    game_id: parseInt(document.getElementById('packageGameId').value),
    name: document.getElementById('packageName').value.trim(),
    price: parseFloat(document.getElementById('packagePrice').value),
    cost: parseFloat(document.getElementById('packageCost').value) || 0,
    note: document.getElementById('packageNote').value.trim(),
  };
  if (!body.name || isNaN(body.price)) { toast('กรุณากรอกชื่อและราคา', true); return; }

  try {
    if (id) await apiPut(`/packages/${id}`, body);
    else await apiPost('/packages', body);
    [packages, games] = await Promise.all([apiGet('/packages'), apiGet('/games')]);
    closeModal('packageModal');
    renderPackages();
    renderGames();
    renderDashboard();
    toast('บันทึกแพ็คเกจเรียบร้อย');
  } catch (err) {
    toast('ผิดพลาด: ' + err.message, true);
  }
}

async function deletePackage(id) {
  if (!confirm('ลบแพ็คเกจนี้?')) return;
  try {
    await apiDelete(`/packages/${id}`);
    [packages, games] = await Promise.all([apiGet('/packages'), apiGet('/games')]);
    renderPackages();
    renderGames();
    renderDashboard();
    toast('ลบแพ็คเกจแล้ว');
  } catch (err) {
    toast('ผิดพลาด: ' + err.message, true);
  }
}

// ============================================================
//  SETTINGS
// ============================================================
function renderSettings() {
  document.getElementById('setShopName').value = settings.shop_name || '';
  document.getElementById('setShopTagline').value = settings.shop_tagline || '';
  document.getElementById('setContact').value = settings.contact || '';
  document.getElementById('setBank').value = settings.bank || 'ไทยพาณิชย์ (SCB)';
  document.getElementById('setAccountNumber').value = settings.account_number || '';
  document.getElementById('setAccountName').value = settings.account_name || '';
  document.getElementById('setApiKey').value = settings.slipok_api_key || '';
  document.getElementById('setBranchId').value = settings.slipok_branch_id || '';
  document.getElementById('setHowToOrder').value = settings.how_to_order || '';
  applyLogoEverywhere();
}

function applyLogoEverywhere() {
  // Settings page logo preview
  const preview = document.getElementById('logoPreview');
  if (preview) {
    if (settings.shop_logo) {
      preview.innerHTML = `<img src="${settings.shop_logo}?t=${Date.now()}" alt="logo" style="width:100%;height:100%;object-fit:cover;">`;
      preview.style.background = 'transparent';
    } else {
      preview.innerHTML = (settings.shop_name || 'TG').slice(0, 2).toUpperCase();
      preview.style.background = 'var(--accent)';
    }
  }
  // Bank icon preview in settings
  const bankPreview = document.getElementById('bankIconPreview');
  if (bankPreview) {
    if (settings.bank_icon) {
      bankPreview.innerHTML = `<img src="${settings.bank_icon}?t=${Date.now()}" alt="bank" style="width:100%;height:100%;object-fit:cover;">`;
      bankPreview.style.background = 'transparent';
      bankPreview.style.borderStyle = 'solid';
    } else {
      bankPreview.innerHTML = 'ไม่มี';
      bankPreview.style.background = 'var(--bg)';
      bankPreview.style.borderStyle = 'dashed';
    }
  }
  // Sidebar logo (and mobile header logo — they share the same class)
  document.querySelectorAll('.sidebar-logo-mark').forEach(sidebar => {
    if (settings.shop_logo) {
      sidebar.innerHTML = `<img src="${settings.shop_logo}" alt="logo">`;
      sidebar.classList.add('has-image');
    } else {
      sidebar.innerHTML = 'TG';
      sidebar.classList.remove('has-image');
    }
  });
  // Login logo
  const loginLogo = document.querySelector('.login-logo-mark');
  if (loginLogo) {
    if (settings.shop_logo) {
      loginLogo.innerHTML = `<img src="${settings.shop_logo}" alt="logo">`;
      loginLogo.classList.add('has-image');
    } else {
      loginLogo.innerHTML = 'TG';
      loginLogo.classList.remove('has-image');
    }
  }
  document.title = (settings.shop_name || 'TopGame') + ' Admin';
}

// Generic image upload helper for settings
async function uploadSettingImage(key, file, maxMB) {
  if (file.size > maxMB * 1024 * 1024) {
    toast(`ไฟล์ต้องไม่เกิน ${maxMB}MB`, true);
    return false;
  }
  try {
    const result = await apiUpload(`/settings/image/${key}`, file);
    settings[key] = result.path;
    applyLogoEverywhere();
    return true;
  } catch (err) {
    toast('อัปโหลดล้มเหลว: ' + err.message, true);
    return false;
  }
}

async function deleteSettingImage(key) {
  try {
    await api(`/settings/image/${key}`, { method: 'DELETE' });
    settings[key] = '';
    applyLogoEverywhere();
    return true;
  } catch (err) {
    toast('ผิดพลาด: ' + err.message, true);
    return false;
  }
}

// Wire upload inputs once on first load
function setupLogoUpload() {
  // Shop logo
  const logoInput = document.getElementById('logoFile');
  if (logoInput && !logoInput._wired) {
    logoInput._wired = true;
    logoInput.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (await uploadSettingImage('shop_logo', file, 2)) toast('อัปโหลดโลโก้สำเร็จ');
      logoInput.value = '';
    });
  }
  // Bank icon
  const bankInput = document.getElementById('bankIconFile');
  if (bankInput && !bankInput._wired) {
    bankInput._wired = true;
    bankInput.addEventListener('change', async (e) => {
      const file = e.target.files[0];
      if (!file) return;
      if (await uploadSettingImage('bank_icon', file, 1)) toast('อัปโหลดไอคอนธนาคารสำเร็จ');
      bankInput.value = '';
    });
  }
}

async function removeLogo() {
  if (!settings.shop_logo) { toast('ยังไม่มีโลโก้', true); return; }
  if (!confirm('ลบโลโก้? จะกลับไปใช้ตัวอักษรย่อชื่อร้าน')) return;
  if (await deleteSettingImage('shop_logo')) toast('ลบโลโก้แล้ว');
}

async function removeBankIcon() {
  if (!settings.bank_icon) { toast('ยังไม่มีไอคอน', true); return; }
  if (!confirm('ลบไอคอนธนาคาร?')) return;
  if (await deleteSettingImage('bank_icon')) toast('ลบไอคอนแล้ว');
}

async function saveSettings() {
  const body = {
    shop_name: document.getElementById('setShopName').value,
    shop_tagline: document.getElementById('setShopTagline').value,
    contact: document.getElementById('setContact').value,
    bank: document.getElementById('setBank').value,
    account_number: document.getElementById('setAccountNumber').value,
    account_name: document.getElementById('setAccountName').value,
    slipok_api_key: document.getElementById('setApiKey').value,
    slipok_branch_id: document.getElementById('setBranchId').value,
    how_to_order: document.getElementById('setHowToOrder').value,
  };
  try {
    await apiPut('/settings', body);
    settings = await apiGet('/settings');
    applyLogoEverywhere();
    toast('บันทึกการตั้งค่าเรียบร้อย');
  } catch (err) {
    toast('ผิดพลาด: ' + err.message, true);
  }
}

// ============================================================
//  MODAL HELPERS
// ============================================================
function openModal(id) {
  document.getElementById(id).classList.add('active');
  if (id === 'exportModal') {
    setExportPreset('this_month');
  }
}
function closeModal(id) {
  document.getElementById(id).classList.remove('active');
}
document.querySelectorAll('.modal-overlay').forEach(o => {
  o.addEventListener('click', (e) => {
    if (e.target === o) o.classList.remove('active');
  });
});

// ============================================================
//  EXPORT
// ============================================================
function setExportPreset(preset) {
  const today = new Date();
  const fromInput = document.getElementById('exportFrom');
  const toInput = document.getElementById('exportTo');
  const fmt = (d) => d.toISOString().slice(0, 10);

  if (preset === 'this_month') {
    fromInput.value = fmt(new Date(today.getFullYear(), today.getMonth(), 1));
    toInput.value = fmt(today);
  } else if (preset === 'last_month') {
    const firstOfLast = new Date(today.getFullYear(), today.getMonth() - 1, 1);
    const lastOfLast = new Date(today.getFullYear(), today.getMonth(), 0);
    fromInput.value = fmt(firstOfLast);
    toInput.value = fmt(lastOfLast);
  } else if (preset === 'this_year') {
    fromInput.value = fmt(new Date(today.getFullYear(), 0, 1));
    toInput.value = fmt(today);
  } else if (preset === 'all') {
    fromInput.value = '';
    toInput.value = '';
  }
}

function doExport() {
  const from = document.getElementById('exportFrom').value;
  const to = document.getElementById('exportTo').value;
  const status = document.getElementById('exportStatus').value;
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (status) params.set('status', status);

  // Trigger download via hidden anchor — preserves session cookies
  const url = '/api/orders/export?' + params.toString();
  const a = document.createElement('a');
  a.href = url;
  a.download = '';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);

  closeModal('exportModal');
  toast('กำลังดาวน์โหลดไฟล์ CSV...');
}

// ============================================================
//  SOCKET.IO — real-time events
// ============================================================
const socket = io();

socket.on('connect', () => {
  setLiveStatus(true);
});

socket.on('disconnect', () => {
  setLiveStatus(false);
});

function setLiveStatus(online) {
  const dot = document.getElementById('liveDot');
  const text = document.getElementById('liveText');
  const indicator = document.getElementById('liveIndicator');
  if (online) {
    dot.style.background = 'var(--success)';
    dot.style.boxShadow = '0 0 8px var(--success)';
    text.textContent = 'live';
    indicator.title = 'เชื่อมต่อแล้ว — รับการแจ้งเตือนแบบเรียลไทม์';
  } else {
    dot.style.background = 'var(--text-dim)';
    dot.style.boxShadow = 'none';
    text.textContent = 'offline';
    indicator.title = 'หลุดการเชื่อมต่อ';
  }
}

// ตอน admin login สำเร็จ → reconnect socket เพื่อเข้า admin room
async function reconnectSocket() {
  socket.disconnect();
  socket.connect();
}

// New order arrives → refresh + show notification
socket.on('order:new', async (data) => {
  try {
    orders = await apiGet('/orders');
    renderOrders();
    renderDashboard();
    toast(`🔔 ออเดอร์ใหม่: #${data.order_id} (${fmtMoney(data.amount)})`);
    flashNavItem('orders');
  } catch (e) {}
});

// Order updated (slip uploaded or status changed)
socket.on('order:updated', async (data) => {
  try {
    orders = await apiGet('/orders');
    renderOrders();
    renderDashboard();
    if (data.action === 'slip_uploaded') {
      toast(`📷 มีสลิปใหม่: #${data.order_id}`);
      flashNavItem('orders');
    }
  } catch (e) {}
});

// Games changed by another admin tab
socket.on('games:changed', async (data) => {
  try {
    games = await apiGet('/games');
    renderGames();
    fillPackageGameSelects();
    renderDashboard();
  } catch (e) {}
});

// Packages changed
socket.on('packages:changed', async (data) => {
  try {
    [packages, games] = await Promise.all([apiGet('/packages'), apiGet('/games')]);
    renderPackages();
    renderGames();
    renderDashboard();
  } catch (e) {}
});

// Settings changed
socket.on('settings:changed', async () => {
  try {
    settings = await apiGet('/settings');
    renderSettings();
    applyLogoEverywhere();
  } catch (e) {}
});

// Pulse the nav item to draw attention
function flashNavItem(page) {
  const btn = document.querySelector(`.nav-item[data-page="${page}"]`);
  if (!btn) return;
  btn.style.transition = 'all 0.3s';
  const original = btn.style.background;
  btn.style.background = 'var(--accent)';
  btn.style.color = 'var(--bg)';
  setTimeout(() => {
    btn.style.background = original;
    btn.style.color = '';
  }, 600);
}

// reconnect socket after login (so it joins admin room)
const _showApp = showApp;
showApp = async function() {
  await _showApp();
  reconnectSocket();
};
