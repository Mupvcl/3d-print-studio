// =========================================================
// STATE & CONFIG
// =========================================================
const state = {
  view: 'customer', // 'customer' | 'manager'
  mgrSubtab: 'orders', // 'orders' | 'team' | 'settings'
  token: localStorage.getItem('p3d_token') || '',
  session: null,
  settings: {
    companyName: 'Xưởng in 3D FPOLY',
    announcement: '',
    defaultMaterials: 'PLA,PETG,ABS,Resin,TPU',
    bankCode: '',
    bankAccountNo: '',
    bankAccountName: '',
    pricePerGram: 1500,
    pricePerHour: 10000,
    baseFee: 0,
    openingBalance: 0,
    strictClassList: false
  },
  classes: [],
  publicOrders: [],
  mgrOrders: [],
  archivedCount: 0,
  includeArchived: false,
  managers: [],
  invites: [],
  expenses: [],
  spools: [],
  webhookLogs: [],
  auditLogs: [],
  cloudMode: false,
  cronProtected: false,
  custSelectedClassId: 'all',
  mgrSelectedClassId: 'all',
  techTab: 'paid', // 'paid' | 'estimate'
  driveRows: [{ fileName: '', driveLink: '' }],
  bulkIds: new Set(),
  savedStudent: loadSavedStudent()
};

let qrPollTimer = null;
let qrSuccessTimer = null;
let qrActiveOrderId = null;
let commPollTimer = null;
let commSuccessTimer = null;
let commActiveKey = null;
let deepLinkTargetOrderIds = new Set();

function stopQrPaymentPolling() {
  if (qrPollTimer) {
    clearInterval(qrPollTimer);
    qrPollTimer = null;
  }
  if (qrSuccessTimer) {
    clearTimeout(qrSuccessTimer);
    qrSuccessTimer = null;
  }
  qrActiveOrderId = null;
}

function stopCommPayoutPolling() {
  if (commPollTimer) {
    clearInterval(commPollTimer);
    commPollTimer = null;
  }
  if (commSuccessTimer) {
    clearTimeout(commSuccessTimer);
    commSuccessTimer = null;
  }
  commActiveKey = null;
}

const BANK_NAMES = {
  MB: 'MB Bank (Quân Đội)',
  VCB: 'Vietcombank',
  TCB: 'Techcombank',
  ICB: 'VietinBank',
  BIDV: 'BIDV',
  ACB: 'ACB',
  TPB: 'TPBank',
  VPB: 'VPBank',
  STB: 'Sacombank',
  VBA: 'Agribank',
  VIB: 'VIB',
  MSB: 'MSB',
  OCB: 'OCB',
  SHB: 'SHB',
  CAKE: 'Cake by VPBank',
  TIMO: 'Timo'
};

function loadSavedStudent() {
  try {
    const raw = localStorage.getItem('p3d_student');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveStudentLocal(name, studentId, className, email) {
  const prevEmail = state.savedStudent && state.savedStudent.email ? state.savedStudent.email : '';
  const obj = { name, studentId, className, email: email !== undefined ? email : prevEmail };
  state.savedStudent = obj;
  localStorage.setItem('p3d_student', JSON.stringify(obj));
}

// =========================================================
// INITIALIZATION
// =========================================================
let custBatchTriggers = [];
let mgrBatchTriggers = [];
let initialHeroAnimated = false;

function hasGsap() {
  if (typeof gsap === 'undefined' || typeof ScrollTrigger === 'undefined') return false;
  if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) return false;
  return true;
}

function initGsapAnimations() {
  if (!hasGsap()) return;
  gsap.registerPlugin(ScrollTrigger);

  // 1. Scroll progress bar under topbar
  gsap.to('#scrollProgressBar', {
    scaleX: 1,
    ease: 'none',
    scrollTrigger: {
      trigger: document.documentElement,
      start: 'top top',
      end: 'bottom bottom',
      scrub: 0.2
    }
  });

  // 2. Topbar glass elevation on scroll
  ScrollTrigger.create({
    start: 'top -24',
    onEnter: () => document.querySelector('.topbar')?.classList.add('scrolled'),
    onLeaveBack: () => document.querySelector('.topbar')?.classList.remove('scrolled')
  });

  // 3. Clean card entrance
  if (!initialHeroAnimated) {
    initialHeroAnimated = true;
    const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
    if (document.querySelector('#heroAnnouncementWrap')) {
      tl.from('#heroAnnouncementWrap', { y: 12, opacity: 0, duration: 0.4, clearProps: 'transform,opacity' });
    }
    tl.from('#customerView .upload-card, #customerView .tracker-card', { y: 20, opacity: 0, duration: 0.45, stagger: 0.08, clearProps: 'transform,opacity' }, '-=0.2');
  }
}

function animateCustomerCards() {
  if (!hasGsap()) return;
  custBatchTriggers.forEach(t => t.kill());
  custBatchTriggers = [];

  const cards = document.querySelectorAll('#custOrdersList .cust-order-card');
  if (!cards.length) return;

  gsap.set(cards, { opacity: 0, y: 26 });
  custBatchTriggers = ScrollTrigger.batch(cards, {
    start: 'top 93%',
    once: true,
    onEnter: (batch) => {
      gsap.to(batch, {
        opacity: 1,
        y: 0,
        duration: 0.48,
        stagger: 0.06,
        ease: 'power3.out',
        overwrite: true,
        clearProps: 'transform,opacity'
      });
    }
  });
  ScrollTrigger.refresh();
}

function animateManagerEntrance() {
  if (!hasGsap()) return;
  gsap.from('#mgrPanelOrders .stat-card', {
    y: 20,
    opacity: 0,
    duration: 0.42,
    stagger: 0.06,
    ease: 'power2.out',
    clearProps: 'transform,opacity'
  });
  animateManagerTableRows();
}

function animateManagerTableRows() {
  if (!hasGsap()) return;
  mgrBatchTriggers.forEach(t => t.kill());
  mgrBatchTriggers = [];

  const rows = document.querySelectorAll('#mgrOrdersTbody tr');
  if (!rows.length) return;
  gsap.set(rows, { opacity: 0, y: 16 });
  mgrBatchTriggers = ScrollTrigger.batch(rows, {
    start: 'top 95%',
    once: true,
    onEnter: (batch) => {
      gsap.to(batch, {
        opacity: 1,
        y: 0,
        duration: 0.35,
        stagger: 0.04,
        ease: 'power2.out',
        overwrite: true,
        clearProps: 'transform,opacity'
      });
    }
  });
  ScrollTrigger.refresh();
}

function syncThemeUI() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const moon = document.getElementById('themeIconMoon');
  const sun = document.getElementById('themeIconSun');
  const label = document.getElementById('themeToggleLabel');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (moon) moon.classList.toggle('hidden', isDark);
  if (sun) sun.classList.toggle('hidden', !isDark);
  if (label) label.textContent = isDark ? 'Sáng' : 'Tối';
  if (meta) meta.setAttribute('content', isDark ? '#12100E' : '#F37021');
}

function toggleTheme() {
  const isDark = document.documentElement.getAttribute('data-theme') === 'dark';
  const next = isDark ? 'light' : 'dark';
  if (next === 'dark') {
    document.documentElement.setAttribute('data-theme', 'dark');
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
  try { localStorage.setItem('p3d_theme', next); } catch {}
  syncThemeUI();
}


// =========================================================
// HELPERS
// =========================================================
function normalizeClientRole(role) {
  const r = String(role || '').trim().toLowerCase();
  if (r === 'owner' || r === 'admin') return 'owner';
  if (r === 'technician' || r === 'tech' || r === 'supervisor') return 'technician';
  return 'accountant';
}

function getClientCommissionBreakdown(order) {
  const price = Math.round(Number((order && order.quotePrice) || 0));
  const totalRate = Number(state.settings.commissionRate ?? 30);
  const model = (order && order.commissionModel === 'legacy_30') ? 'legacy_30' : 'split_3';
  if (price <= 0) {
    return { model, totalRate, price: 0, shares: [], totalComm: 0, paidComm: 0, unpaidComm: 0, shopShare: 0 };
  }

  if (model === 'legacy_30') {
    if (!order.assignedToId) {
      return { model, totalRate, price, shares: [], totalComm: 0, paidComm: 0, unpaidComm: 0, shopShare: price };
    }
    const mgr = (state.managers || []).find(m => m.id === order.assignedToId);
    const rate = (mgr && mgr.commissionRate !== null && mgr.commissionRate !== undefined) ? Number(mgr.commissionRate) : totalRate;
    const amount = Math.round(price * rate / 100);
    const paid = Boolean(order.commissionPaid);
    const shares = [{
      slot: 'legacy',
      label: 'Đơn cũ (30%)',
      userId: order.assignedToId,
      userName: order.assignedToName || (mgr ? mgr.name : ''),
      rate,
      amount,
      paid
    }];
    return { model, totalRate, price, shares, totalComm: amount, paidComm: paid ? amount : 0, unpaidComm: paid ? 0 : amount, shopShare: Math.max(0, price - amount) };
  }

  const roleRate = Math.round((totalRate / 3) * 100) / 100;
  const perShare = Math.round(price * roleRate / 100);
  const shares = [];
  if (order.quotedById) {
    const m = (state.managers || []).find(x => x.id === order.quotedById);
    shares.push({
      slot: 'quote',
      label: 'Kế toán (10%)',
      userId: order.quotedById,
      userName: order.quotedBy || (m ? m.name : ''),
      rate: roleRate,
      amount: perShare,
      paid: Boolean(order.quoteCommissionPaid)
    });
  }
  if (order.assignedToId) {
    const m = (state.managers || []).find(x => x.id === order.assignedToId);
    shares.push({
      slot: 'tech',
      label: 'Kỹ thuật (10%)',
      userId: order.assignedToId,
      userName: order.assignedToName || (m ? m.name : ''),
      rate: roleRate,
      amount: perShare,
      paid: Boolean(order.commissionPaid)
    });
  }
  if (order.managerId) {
    const m = (state.managers || []).find(x => x.id === order.managerId);
    shares.push({
      slot: 'manager',
      label: 'Quản lý (10%)',
      userId: order.managerId,
      userName: order.managerName || (m ? m.name : ''),
      rate: roleRate,
      amount: perShare,
      paid: Boolean(order.managerCommissionPaid)
    });
  }
  const totalComm = shares.reduce((s, x) => s + x.amount, 0);
  const paidComm = shares.reduce((s, x) => s + (x.paid ? x.amount : 0), 0);
  return {
    model,
    totalRate,
    price,
    shares,
    totalComm,
    paidComm,
    unpaidComm: totalComm - paidComm,
    shopShare: Math.max(0, price - totalComm)
  };
}

function getClientPayableForMember(order, memberId) {
  const bd = getClientCommissionBreakdown(order);
  const matching = bd.shares.filter(s => s.userId === memberId);
  const unpaidShares = matching.filter(s => !s.paid);
  return {
    model: bd.model,
    shares: matching,
    unpaidShares,
    totalAmount: matching.reduce((sum, s) => sum + s.amount, 0),
    unpaidAmount: unpaidShares.reduce((sum, s) => sum + s.amount, 0),
    paidAmount: matching.filter(s => s.paid).reduce((sum, s) => sum + s.amount, 0)
  };
}

function showToast(msg, type = 'info') {
  const container = document.getElementById('toastContainer');
  const el = document.createElement('div');
  el.className = 'toast' + (type === 'success' ? ' toast-success' : type === 'error' ? ' toast-error' : '');
  el.textContent = msg;
  container.appendChild(el);
  setTimeout(() => el.remove(), 3600);
}

function esc(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMoney(val) {
  if (val === null || val === undefined || val === '') return null;
  const n = Number(val);
  if (isNaN(n)) return null;
  return n.toLocaleString('vi-VN') + ' đ';
}

function formatTime(iso) {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    const pad = (x) => String(x).padStart(2, '0');
    return `${pad(d.getHours())}:${pad(d.getMinutes())} ${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
  } catch {
    return iso;
  }
}

function toggleOrderNoteClamp(el) {
  const textEl = el && el.querySelector('.order-note-text');
  if (textEl) textEl.classList.toggle('is-clamped');
}

function renderCustomerNoteHtml(note) {
  const clean = String(note || '').trim();
  if (!clean) return '';
  const isLong = clean.length > 90;
  return `<div class="order-note-box${isLong ? ' is-expandable' : ''}"${isLong ? ' title="Bấm để xem toàn bộ ghi chú" onclick="toggleOrderNoteClamp(this)"' : ''}><span class="order-note-label">Ghi chú:</span><span class="order-note-text${isLong ? ' is-clamped' : ''}">${esc(clean)}</span></div>`;
}

function statusBadgeHtml(order) {
  if (order.status === 'error') return '<span class="badge badge-red">File lỗi</span>';
  if (order.status === 'delivered') return '<span class="badge badge-purple">Đã giao</span>';
  if (order.isPrinted || order.status === 'done') return '<span class="badge badge-green">Đã in xong</span>';
  if (order.status === 'printing') return '<span class="badge badge-blue">Đang in</span>';
  if (order.status === 'on_bed') return '<span class="badge badge-teal">Đã đưa lên bàn in</span>';
  return '<span class="badge badge-amber">Chờ xử lý</span>';
}

async function apiFetch(url, options = {}) {
  const headers = options.headers ? { ...options.headers } : {};
  if (state.token) {
    headers['Authorization'] = 'Bearer ' + state.token;
  }
  const res = await fetch(url, { cache: 'no-store', ...options, headers });
  const text = await res.text();
  let data = {};
  try { data = text ? JSON.parse(text) : {}; } catch { data = { error: text }; }
  if (!res.ok) {
    throw new Error(data.error || ('Lỗi HTTP ' + res.status));
  }
  return data;
}

function switchMainView(view) {
  state.view = view;
  document.getElementById('customerView').classList.toggle('hidden', view !== 'customer');
  document.getElementById('managerView').classList.toggle('hidden', view !== 'manager');
  document.getElementById('navCustomerBtn').classList.toggle('active', view === 'customer');
  document.getElementById('navManagerBtn').classList.toggle('active', view === 'manager');

  if (view === 'customer') {
    refreshPublicData();
  } else if (state.session) {
    loadManagerDashboard(true);
  }
  if (hasGsap()) setTimeout(() => ScrollTrigger.refresh(), 60);
}

function switchManagerSubtab(subtab) {
  state.mgrSubtab = subtab;
  document.getElementById('mgrPanelOrders').classList.toggle('hidden', subtab !== 'orders');
  document.getElementById('mgrPanelCommission').classList.toggle('hidden', subtab !== 'commission');
  document.getElementById('mgrPanelFinance')?.classList.toggle('hidden', subtab !== 'finance');
  document.getElementById('mgrPanelTeam').classList.toggle('hidden', subtab !== 'team');
  document.getElementById('mgrPanelSettings').classList.toggle('hidden', subtab !== 'settings');

  document.getElementById('subtabOrders').classList.toggle('active', subtab === 'orders');
  document.getElementById('subtabCommission').classList.toggle('active', subtab === 'commission');
  document.getElementById('subtabFinance')?.classList.toggle('active', subtab === 'finance');
  document.getElementById('subtabTeam').classList.toggle('active', subtab === 'team');
  document.getElementById('subtabSettings').classList.toggle('active', subtab === 'settings');

  if (subtab === 'settings') populateSettingsForm();
  if (subtab === 'commission') renderCommissionPanel();
  if (subtab === 'finance') renderFinancePanel();
  if (hasGsap()) {
    const activePanel = subtab === 'orders'
      ? '#mgrPanelOrders'
      : subtab === 'commission'
        ? '#mgrPanelCommission'
        : subtab === 'finance'
          ? '#mgrPanelFinance'
          : subtab === 'team'
            ? '#mgrPanelTeam'
            : '#mgrPanelSettings';
    gsap.from(`${activePanel} .card`, { y: 18, opacity: 0, duration: 0.35, stagger: 0.06, ease: 'power2.out', clearProps: 'transform,opacity' });
    setTimeout(() => ScrollTrigger.refresh(), 60);
  }
}

function openModal(id) {
  const modal = document.getElementById(id);
  modal.classList.remove('hidden');
  if (hasGsap()) {
    const box = modal.querySelector('.modal-box');
    if (box) {
      gsap.fromTo(box, { scale: 0.93, y: 16, opacity: 0 }, { scale: 1, y: 0, opacity: 1, duration: 0.25, ease: 'back.out(1.4)', clearProps: 'transform,opacity' });
    }
  }
}
function closeModal(id) {
  if (id === 'qrPayModal') stopQrPaymentPolling();
  if (id === 'commPayoutModal') stopCommPayoutPolling();
  document.getElementById(id).classList.add('hidden');
}

function copyInputValue(inputId) {
  const el = document.getElementById(inputId);
  el.select();
  navigator.clipboard.writeText(el.value).then(() => {
    showToast('Đã copy vào clipboard!', 'success');
  }).catch(() => {
    document.execCommand('copy');
    showToast('Đã copy!', 'success');
  });
}

function syncCopyFallback(text) {
  try {
    const ta = document.createElement('textarea');
    ta.value = String(text || '');
    ta.setAttribute('readonly', '');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.left = '-9999px';
    document.body.appendChild(ta);
    ta.select();
    ta.setSelectionRange(0, ta.value.length);
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}

function copyText(text, customMsg = 'Đã copy!') {
  const val = String(text || '');
  const synced = syncCopyFallback(val);
  if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
    navigator.clipboard.writeText(val).then(() => {
      showToast(customMsg, 'success');
    }).catch(() => {
      if (synced) showToast(customMsg, 'success');
      else showToast('Không thể copy tự động, vui lòng copy tay.', 'error');
    });
  } else if (synced) {
    showToast(customMsg, 'success');
  }
}

// =========================================================
// DRIVE LINK ROWS (CUSTOMER FORM)
// =========================================================
function addDriveLinkRow() {
  state.driveRows.push({ fileName: '', driveLink: '' });
  renderDriveLinkRows();
}

function removeDriveLinkRow(idx) {
  if (state.driveRows.length <= 1) return;
  state.driveRows.splice(idx, 1);
  renderDriveLinkRows();
}

function updateDriveRow(idx, field, val) {
  if (state.driveRows[idx]) state.driveRows[idx][field] = val;
}

function renderDriveLinkRows() {
  const container = document.getElementById('driveLinksContainer');
  container.innerHTML = state.driveRows.map((row, idx) => `
    <div class="drive-link-row">
      <div class="drive-link-top">
        <input type="text" placeholder="Tên chi tiết / Tên file (VD: Tay_robot.stl)" value="${esc(row.fileName)}" oninput="updateDriveRow(${idx}, 'fileName', this.value)" />
        ${state.driveRows.length > 1 ? `<button type="button" class="btn btn-danger-outline btn-xs" onclick="removeDriveLinkRow(${idx})">Xóa</button>` : ''}
      </div>
      <input type="text" required placeholder="Dán Link Google Drive vào đây (https://drive.google.com/...)" value="${esc(row.driveLink)}" oninput="updateDriveRow(${idx}, 'driveLink', this.value)" />
    </div>
  `).join('');
}

