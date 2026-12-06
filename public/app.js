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
    openingBalance: 0
  },
  classes: [],
  publicOrders: [],
  mgrOrders: [],
  managers: [],
  invites: [],
  expenses: [],
  cloudMode: false,
  custSelectedClassId: 'all',
  mgrSelectedClassId: 'all',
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

document.addEventListener('DOMContentLoaded', async () => {
  syncThemeUI();
  renderDriveLinkRows();
  bindEvents();
  initGsapAnimations();

  const params = new URLSearchParams(window.location.search);
  const inviteToken = params.get('invite');
  const deepMssv = (params.get('mssv') || '').trim();
  const deepOrderId = (params.get('order') || '').trim();
  const deepOrdersCsv = (params.get('orders') || '').trim();
  const deepOrderIds = deepOrdersCsv
    ? deepOrdersCsv.split(',').map(s => s.trim()).filter(Boolean)
    : (deepOrderId ? [deepOrderId] : []);
  const deepPay = params.get('pay') === '1';
  const deepResubmit = params.get('resubmit') === '1';

  if (deepMssv) {
    const sameSaved = state.savedStudent && String(state.savedStudent.studentId || '').trim().toLowerCase() === deepMssv.toLowerCase();
    saveStudentLocal(
      sameSaved ? state.savedStudent.name : '',
      deepMssv,
      sameSaved ? state.savedStudent.className : '',
      sameSaved ? state.savedStudent.email : ''
    );
  }
  if (deepOrderIds.length > 0) deepLinkTargetOrderIds = new Set(deepOrderIds);

  applySavedStudentToForm();
  const hadCache = hydratePublicCache();

  const startupTasks = [refreshPublicData(hadCache)];
  if (state.token) startupTasks.push(checkExistingSession());
  if (inviteToken) startupTasks.push(checkInviteToken(inviteToken));
  await Promise.all(startupTasks);

  if (deepOrderIds.length > 0 || deepPay || deepResubmit) {
    const matchedTargets = deepOrderIds.length > 0
      ? state.publicOrders.filter(o => deepLinkTargetOrderIds.has(o.id))
      : [];
    const primaryTarget = matchedTargets[0]
      || (deepPay ? state.publicOrders.find(o => Number(o.quotePrice || 0) > 0 && !o.isPaid) : null)
      || (deepResubmit ? state.publicOrders.find(o => o.status === 'error') : null);

    if (primaryTarget) {
      const cardEl = document.querySelector(`.cust-order-card[data-order-id="${primaryTarget.id}"]`);
      if (cardEl && typeof cardEl.scrollIntoView === 'function') {
        cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }

    if (deepPay) {
      const payPool = matchedTargets.length > 0
        ? matchedTargets.filter(o => Number(o.quotePrice || 0) > 0)
        : state.publicOrders.filter(o => Number(o.quotePrice || 0) > 0 && !o.isPaid);
      const unpaidPool = payPool.filter(o => !o.isPaid);
      if (unpaidPool.length >= 2) {
        openBulkQrPayModal(unpaidPool.map(o => o.id));
      } else if (unpaidPool.length === 1) {
        openQrPayModal(unpaidPool[0].id);
      } else if (payPool.length >= 2) {
        openBulkQrPayModal(payPool.map(o => o.id));
      } else if (payPool.length === 1) {
        openQrPayModal(payPool[0].id);
      }
    } else if (primaryTarget && (deepResubmit || primaryTarget.status === 'error') && primaryTarget.status === 'error') {
      openResubmitModal(primaryTarget.id);
    }

    const sidForUrl = deepMssv || (state.savedStudent && state.savedStudent.studentId) || '';
    if (window.history && typeof window.history.replaceState === 'function') {
      const cleanUrl = sidForUrl ? `/?mssv=${encodeURIComponent(sidForUrl)}` : '/';
      window.history.replaceState({}, '', cleanUrl);
    }
  }

  setInterval(() => {
    if (state.view === 'customer') refreshPublicData(true);
  }, 30000);
});

function bindEvents() {
  document.getElementById('orderSubmitForm').addEventListener('submit', handleOrderSubmit);
  document.getElementById('loginForm').addEventListener('submit', handleLoginSubmit);
  document.getElementById('quoteForm').addEventListener('submit', handleSaveQuote);
  document.getElementById('errorForm').addEventListener('submit', handleSaveErrorReport);
  document.getElementById('resubmitForm').addEventListener('submit', handleResubmitSubmit);
  document.getElementById('classModalForm').addEventListener('submit', handleClassModalSubmit);
  document.getElementById('createInviteForm').addEventListener('submit', handleCreateInvite);
  document.getElementById('createManagerForm').addEventListener('submit', handleCreateManager);
  document.getElementById('acceptInviteForm').addEventListener('submit', handleAcceptInvite);
  document.getElementById('bankPricingForm').addEventListener('submit', handleSaveBankAndPricing);
  document.getElementById('myBankForm').addEventListener('submit', handleSaveMyBank);
  document.getElementById('mgrBankForm').addEventListener('submit', handleSaveMgrBank);
  document.getElementById('settingsForm').addEventListener('submit', handleSaveSettings);
  document.getElementById('changePassForm').addEventListener('submit', handleChangePassword);
  document.getElementById('expenseForm')?.addEventListener('submit', handleAddExpense);
  document.getElementById('openingBalanceForm')?.addEventListener('submit', handleSaveOpeningBalance);
}

// =========================================================
// HELPERS
// =========================================================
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

// =========================================================
// CUSTOMER FLOW
// =========================================================
function renderPublicState(animateCards) {
  applySettingsUI();
  renderClassDatalist();
  renderSavedStudentBanner();
  renderCustomerClassTabs();
  renderCustomerOrders(animateCards);
}

function hydratePublicCache() {
  try {
    const raw = localStorage.getItem('p3d_public_cache');
    if (!raw) return false;
    const cached = JSON.parse(raw);
    const sid = state.savedStudent && state.savedStudent.studentId ? state.savedStudent.studentId.trim().toLowerCase() : '';
    if (String(cached.studentId || '').toLowerCase() !== sid) return false;
    state.settings = { ...state.settings, ...(cached.settings || {}) };
    state.classes = Array.isArray(cached.classes) ? cached.classes : [];
    state.publicOrders = Array.isArray(cached.orders) ? cached.orders : [];
    if (typeof cached.pendingCount === 'number') state.pendingCount = cached.pendingCount;
    renderPublicState(true);
    return true;
  } catch {
    return false;
  }
}

async function refreshPublicData(silent = false) {
  try {
    const sid = state.savedStudent && state.savedStudent.studentId ? state.savedStudent.studentId.trim() : '';
    const url = sid ? (`/api/public/bootstrap?studentId=${encodeURIComponent(sid)}`) : '/api/public/bootstrap';
    const data = await apiFetch(url);
    state.settings = { ...state.settings, ...(data.settings || {}) };
    state.classes = data.classes || [];
    state.publicOrders = data.orders || [];
    if (typeof data.pendingCount === 'number') state.pendingCount = data.pendingCount;

    try {
      localStorage.setItem('p3d_public_cache', JSON.stringify({
        studentId: sid.toLowerCase(),
        settings: data.settings || {},
        classes: state.classes,
        orders: state.publicOrders,
        pendingCount: state.pendingCount
      }));
    } catch {}

    renderPublicState(!silent);
  } catch (err) {
    if (!silent) showToast('Không tải được dữ liệu: ' + err.message, 'error');
  }
}

function applySettingsUI() {
  document.getElementById('brandCompanyName').textContent = state.settings.companyName || 'Xưởng in 3D FPOLY';
  document.title = (state.settings.companyName || 'Xưởng in 3D FPOLY') + ' — Gửi Link File & Quản Lý In 3D';
  const annWrap = document.getElementById('heroAnnouncementWrap');
  const annEl = document.getElementById('heroAnnouncement');
  if (annEl) {
    annEl.textContent = state.settings.announcement || '';
  }
  if (annWrap) {
    annWrap.classList.toggle('hidden', !state.settings.announcement);
  }
  const matSelect = document.getElementById('inpMaterial');
  if (state.settings.defaultMaterials && matSelect) {
    const cur = matSelect.value;
    const mats = state.settings.defaultMaterials.split(',').map(x => x.trim()).filter(Boolean);
    if (mats.length > 0) {
      matSelect.innerHTML = mats.map(m => `<option value="${esc(m)}">${esc(m)}</option>`).join('') + '<option value="Khác">Khác</option>';
      if (mats.includes(cur)) matSelect.value = cur;
    }
  }
}

function renderClassDatalist() {
  const dl = document.getElementById('classDatalist');
  dl.innerHTML = state.classes.map(c => `<option value="${esc(c.name)}">`).join('');

  const chips = document.getElementById('quickClassChips');
  if (state.classes.length === 0) {
    chips.innerHTML = '';
  } else {
    chips.innerHTML = '<span class="muted-text" style="font-size:12px;margin-right:4px;">Chọn nhanh lớp:</span>' +
      state.classes.slice(0, 8).map(c => `<button type="button" class="chip-btn" onclick="pickClassChip('${esc(c.name)}')">${esc(c.name)}</button>`).join('');
  }
}

function pickClassChip(name) {
  document.getElementById('inpClassName').value = name;
}

function applySavedStudentToForm() {
  if (!state.savedStudent) return;
  if (state.savedStudent.name) document.getElementById('inpStudentName').value = state.savedStudent.name;
  if (state.savedStudent.studentId) document.getElementById('inpStudentId').value = state.savedStudent.studentId;
  if (state.savedStudent.className) document.getElementById('inpClassName').value = state.savedStudent.className;
  const emailEl = document.getElementById('inpCustomerEmail');
  if (emailEl && state.savedStudent.email) emailEl.value = state.savedStudent.email;
}

function renderSavedStudentBanner() {
  const unlockBox = document.getElementById('myMssvUnlockBox');
  const workspace = document.getElementById('custTrackerWorkspace');
  const refreshBtn = document.getElementById('btnCustRefresh');
  const banner = document.getElementById('mySavedBanner');
  const hasSid = Boolean(state.savedStudent && state.savedStudent.studentId);

  if (unlockBox) unlockBox.classList.toggle('hidden', hasSid);
  if (workspace) workspace.classList.toggle('hidden', !hasSid);
  if (refreshBtn) refreshBtn.classList.toggle('hidden', !hasSid);
  if (!hasSid) {
    if (banner) banner.classList.add('hidden');
    return;
  }

  const myFiles = state.publicOrders.filter(o => o.isMine);
  const firstOrder = myFiles[0];
  const displayName = (state.savedStudent.name || (firstOrder && firstOrder.studentName) || '').trim();
  document.getElementById('mySavedInfo').textContent =
    `${displayName ? displayName + ' ' : ''}(${state.savedStudent.studentId}) — ${myFiles.length} đơn của bạn`;

  const bulkBtn = document.getElementById('btnCustomerBulkQr');
  if (bulkBtn) {
    const unpaidQuoted = myFiles.filter(o => Number(o.quotePrice || 0) > 0 && !o.isPaid);
    if (unpaidQuoted.length >= 2) {
      const total = unpaidQuoted.reduce((s, o) => s + Math.round(Number(o.quotePrice || 0)), 0);
      bulkBtn.textContent = `Trả gộp ${unpaidQuoted.length} đơn (${formatMoney(total)})`;
      bulkBtn.classList.remove('hidden');
    } else {
      bulkBtn.classList.add('hidden');
    }
  }
  if (banner) banner.classList.remove('hidden');
}

async function unlockCustomerByMssv() {
  const input = document.getElementById('myMssvUnlockInput');
  const sid = input ? input.value.trim() : '';
  if (!sid) {
    showToast('Vui lòng nhập MSSV của bạn!', 'error');
    if (input) input.focus();
    return;
  }
  deepLinkTargetOrderIds = new Set();
  state.custSelectedClassId = 'all';
  const statusFilter = document.getElementById('custStatusFilter');
  if (statusFilter) statusFilter.value = 'all';
  saveStudentLocal('', sid, '', '');
  if (input) input.value = '';
  await refreshPublicData(false);
  const mineCount = state.publicOrders.length;
  showToast(mineCount > 0 ? `Tìm thấy ${mineCount} đơn của MSSV ${sid}` : `Chưa có đơn nào thuộc MSSV ${sid}`, mineCount > 0 ? 'success' : 'info');
}

async function clearSavedStudent() {
  localStorage.removeItem('p3d_student');
  localStorage.removeItem('p3d_public_cache');
  state.savedStudent = null;
  state.publicOrders = [];
  state.custSelectedClassId = 'all';
  deepLinkTargetOrderIds = new Set();
  if (window.history && typeof window.history.replaceState === 'function' && window.location.search.includes('mssv=')) {
    window.history.replaceState({}, '', '/');
  }
  renderPublicState(false);
  const input = document.getElementById('myMssvUnlockInput');
  if (input) {
    input.value = '';
    input.focus();
  }
}

async function handleOrderSubmit(e) {
  e.preventDefault();
  const studentName = document.getElementById('inpStudentName').value.trim();
  const studentId = document.getElementById('inpStudentId').value.trim();
  const className = document.getElementById('inpClassName').value.trim();
  const emailInput = document.getElementById('inpCustomerEmail');
  const customerEmail = emailInput ? emailInput.value.trim().toLowerCase() : '';
  const material = document.getElementById('inpMaterial').value;
  const color = document.getElementById('inpColor').value.trim();
  const quantity = Number(document.getElementById('inpQuantity').value) || 1;
  const customerNote = document.getElementById('inpCustomerNote').value.trim();

  if (!studentName || !studentId || !className || !customerEmail) {
    showToast('Vui lòng nhập đầy đủ Tên, MSSV, Lớp và Email!', 'error');
    return;
  }

  const items = state.driveRows
    .map(r => ({ fileName: (r.fileName || '').trim() || 'File in 3D', driveLink: (r.driveLink || '').trim() }))
    .filter(r => r.driveLink);

  if (items.length === 0) {
    showToast('Vui lòng dán ít nhất 1 Link Google Drive!', 'error');
    return;
  }

  const btn = document.getElementById('btnSubmitOrder');
  btn.disabled = true;
  btn.innerHTML = '<span>Đang gửi đơn...</span>';

  try {
    const data = await apiFetch('/api/public/orders', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ studentName, studentId, customerEmail, className, material, color, quantity, customerNote, items })
    });

    saveStudentLocal(studentName, studentId, className, customerEmail);
    state.driveRows = [{ fileName: '', driveLink: '' }];
    renderDriveLinkRows();
    document.getElementById('inpCustomerNote').value = '';
    showToast(data.message || 'Gửi đơn thành công!', 'success');

    await refreshPublicData(true);
    if (data.orders && data.orders[0]) {
      state.custSelectedClassId = data.orders[0].classId;
      renderCustomerClassTabs();
      renderCustomerOrders();
    }
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    btn.disabled = false;
    btn.innerHTML = '<span>Gửi Đơn In</span>';
  }
}

function renderCustomerClassTabs() {
  const container = document.getElementById('custClassTabs');
  if (!container) return;
  const counts = {};
  for (const o of state.publicOrders) {
    counts[o.classId] = (counts[o.classId] || 0) + 1;
  }
  const classIdsWithOrders = Object.keys(counts);
  if (classIdsWithOrders.length <= 1) {
    container.classList.add('hidden');
    container.innerHTML = '';
    return;
  }

  container.classList.remove('hidden');
  let html = `<button class="class-tab ${state.custSelectedClassId === 'all' ? 'active' : ''}" onclick="selectCustomerClass('all')">
    Tất cả lớp <span class="count-pill">${state.publicOrders.length}</span>
  </button>`;

  for (const c of state.classes) {
    const cnt = counts[c.id] || 0;
    if (!cnt) continue;
    html += `<button class="class-tab ${state.custSelectedClassId === c.id ? 'active' : ''}" onclick="selectCustomerClass('${esc(c.id)}')">
      ${esc(c.name)} <span class="count-pill">${cnt}</span>
    </button>`;
  }
  container.innerHTML = html;
}

function selectCustomerClass(clsId) {
  state.custSelectedClassId = clsId;
  renderCustomerClassTabs();
  renderCustomerOrders(true);
}

function isOrderCompleted(o) {
  return Boolean(o && (o.isPrinted || o.status === 'done' || o.status === 'delivered'));
}

function isOrderActiveInQueue(o) {
  return Boolean(o) && !isOrderCompleted(o) && o.status !== 'error' && o.status !== 'on_bed' && o.status !== 'printing';
}

function orderTimestampMs(o) {
  const t = o && o.createdAt ? Date.parse(o.createdAt) : 0;
  return Number.isNaN(t) ? 0 : t;
}

function buildClassQueueMap(orders) {
  const indexMap = new Map();
  const byClass = new Map();
  (orders || []).forEach((o, idx) => {
    indexMap.set(o.id, idx);
    if (!isOrderActiveInQueue(o)) return;
    const key = o.classId || o.className || 'unassigned';
    if (!byClass.has(key)) byClass.set(key, []);
    byClass.get(key).push(o);
  });

  const queueMap = new Map();
  for (const list of byClass.values()) {
    list.sort((a, b) => {
      const diff = orderTimestampMs(a) - orderTimestampMs(b);
      if (diff !== 0) return diff;
      // Preserve earliest creation when rows arrive newest-first from API
      return (indexMap.get(b.id) || 0) - (indexMap.get(a.id) || 0);
    });
    list.forEach((o, i) => {
      queueMap.set(o.id, { rank: i + 1, total: list.length, className: o.className || '' });
    });
  }
  return queueMap;
}

function sortOrdersByQueueMode(list, mode, singleClassView) {
  if (mode !== 'fifo_class') return [...list];
  const tierOf = (o) => {
    if (isOrderActiveInQueue(o)) return 0;
    if (o.status === 'on_bed' || o.status === 'printing') return 1;
    if (o.status === 'error') return 2;
    return 3;
  };
  return [...list].sort((a, b) => {
    const ta = tierOf(a);
    const tb = tierOf(b);
    if (ta !== tb) return ta - tb;
    if (ta === 0) {
      if (!singleClassView) {
        const clsCmp = String(a.className || '').localeCompare(String(b.className || ''), 'vi');
        if (clsCmp !== 0) return clsCmp;
      }
      return orderTimestampMs(a) - orderTimestampMs(b);
    }
    if (ta === 1 || ta === 2) {
      return orderTimestampMs(a) - orderTimestampMs(b);
    }
    return orderTimestampMs(b) - orderTimestampMs(a);
  });
}

function getOrderQueueInfo(o, fallbackQueueMap) {
  if (o && typeof o.queueRank === 'number' && o.queueRank > 0) {
    return { rank: o.queueRank, total: o.queueTotal || o.queueRank, className: o.className || '' };
  }
  return fallbackQueueMap ? fallbackQueueMap.get(o.id) : null;
}

function renderCustomerOrders(animate = true) {
  const statusEl = document.getElementById('custStatusFilter');
  const statusF = statusEl ? statusEl.value : 'all';
  const sortEl = document.getElementById('custSortOrder');
  const sortMode = sortEl ? sortEl.value : 'newest';
  const listEl = document.getElementById('custOrdersList');
  if (!listEl) return;

  if (!state.savedStudent || !state.savedStudent.studentId) {
    listEl.innerHTML = '';
    return;
  }

  const viewerSidLower = state.savedStudent.studentId.trim().toLowerCase();
  const mineOrders = state.publicOrders.filter(o =>
    o.isMine || String(o.studentId || '').trim().toLowerCase() === viewerSidLower
  );

  const fallbackQueueMap = buildClassQueueMap(mineOrders);
  const singleClassView = state.custSelectedClassId !== 'all';

  const filtered = mineOrders.filter(o => {
    if (singleClassView && o.classId !== state.custSelectedClassId) return false;
    if (statusF === 'error' && o.status !== 'error') return false;
    if (statusF === 'pending' && (o.isPrinted || o.status === 'on_bed' || o.status === 'printing' || o.status === 'delivered' || o.status === 'error')) return false;
    if (statusF === 'on_bed' && o.status !== 'on_bed') return false;
    if (statusF === 'printing' && o.status !== 'printing') return false;
    if (statusF === 'done' && !o.isPrinted) return false;
    return true;
  });

  if (filtered.length === 0) {
    listEl.innerHTML = mineOrders.length === 0
      ? `<div class="empty-state">Chưa tìm thấy đơn nào của MSSV <code>${esc(state.savedStudent.studentId)}</code>. Nếu bạn vừa cần gửi đơn mới, hãy điền form ở cột bên trái nhé!</div>`
      : '<div class="empty-state">Không có đơn nào khớp bộ lọc trạng thái đang chọn.</div>';
    return;
  }

  const sorted = sortOrdersByQueueMode(filtered, sortMode, singleClassView);

  listEl.innerHTML = sorted.map(o => {
    const isMine = true;
    const isErr = o.status === 'error';
    const priceStr = formatMoney(o.quotePrice);
    const hasPrice = o.quotePrice !== null && o.quotePrice !== undefined && Number(o.quotePrice) > 0;
    const qInfo = getOrderQueueInfo(o, fallbackQueueMap);
    const isTargeted = deepLinkTargetOrderIds.has(o.id);

    return `
      <div class="cust-order-card is-mine ${o.isPrinted ? 'is-done' : ''} ${isErr ? 'is-error' : ''} ${isTargeted ? 'is-targeted' : ''}" data-order-id="${esc(o.id)}">
        <div class="cust-order-main">
          <div class="cust-order-title">
            ${qInfo ? `<span class="queue-badge ${qInfo.rank === 1 ? 'is-top' : ''}" title="Thứ tự in trong lớp (${qInfo.rank}/${qInfo.total})">Ưu tiên #${qInfo.rank}${qInfo.className ? ' • ' + esc(qInfo.className) : ''}</span>` : ''}
            <span>${esc(o.fileName)}</span>
            ${statusBadgeHtml(o)}
            ${o.isPaid ? (o.paymentMethod === 'cash' ? '<span class="badge badge-green">Đã TT (Tiền mặt)</span>' : '<span class="badge badge-blue">Đã TT (CK)</span>') : ''}
            ${o.resubmitCount > 0 && o.status === 'pending' ? '<span class="badge badge-blue">Đã gửi lại link</span>' : ''}
            ${isMine ? '<span class="tag-me">Của bạn</span>' : ''}
          </div>
          <div class="cust-order-sub">
            <strong>${esc(o.studentName)}</strong> • <code>${esc(o.studentId)}</code> • <strong>${esc(o.className)}</strong>
          </div>
          <div class="cust-order-sub">
            ${esc(o.material || 'PLA')}${o.color ? ' • ' + esc(o.color) : ''} • SL: ${o.quantity || 1} • ${formatTime(o.createdAt)}
          </div>
          ${isMine ? renderCustomerNoteHtml(o.customerNote) : ''}
          ${isErr && isMine ? `
            <div class="error-callout">
              <div><strong>Lỗi:</strong> ${esc(o.errorReason || 'File cần chỉnh sửa lại')}</div>
              <div style="margin-top:8px;">
                <button type="button" class="btn btn-danger btn-xs" onclick="openResubmitModal('${esc(o.id)}')">Gửi lại link mới</button>
              </div>
            </div>
          ` : (isErr ? '<div class="muted-text" style="color:var(--danger);margin-top:4px;">File lỗi (nhập MSSV ở trên để xem &amp; sửa)</div>' : '')}
        </div>
        <div class="cust-order-quote">
          ${isMine ? (
            priceStr
              ? `<div class="price-tag">${priceStr}</div>`
              : `<div class="price-pending">Chờ báo giá</div>`
          ) : (
            o.hasQuote
              ? `<div class="price-locked">Đã báo giá</div>`
              : `<div class="price-pending">Chờ báo giá</div>`
          )}
          ${isMine && (o.weightGrams || o.printHours) ? `<div class="muted-text">${o.weightGrams ? o.weightGrams + 'g' : ''}${o.weightGrams && o.printHours ? ' • ' : ''}${o.printHours ? o.printHours + 'h' : ''}</div>` : ''}
          ${isMine && o.quoteNote ? `<div class="muted-text" style="max-width:220px;">${esc(o.quoteNote)}</div>` : ''}
          ${hasPrice && !o.isPaid ? `
            <button type="button" class="btn btn-primary btn-xs" style="margin-top:4px;" onclick="openQrPayModal('${esc(o.id)}')">Thanh Toán QR</button>
          ` : ''}
        </div>
      </div>
    `;
  }).join('');

  if (animate) animateCustomerCards();
  else if (hasGsap()) ScrollTrigger.refresh();
}

// =========================================================
// CUSTOMER RESUBMIT LINK & VIETQR PAYMENT MODAL
// =========================================================
function openResubmitModal(orderId) {
  const o = state.publicOrders.find(x => x.id === orderId);
  if (!o) return;
  document.getElementById('resubmitOrderId').value = o.id;
  document.getElementById('resubmitErrorBanner').innerHTML =
    `<strong>Lỗi xưởng báo cho "${esc(o.fileName)}":</strong><br/>${esc(o.errorReason || 'Vui lòng sửa lại file và gửi link mới')}`;
  document.getElementById('resubmitStudentId').value =
    (state.savedStudent && state.savedStudent.studentId) ? state.savedStudent.studentId : (o.studentId || '');
  document.getElementById('resubmitFileName').value = o.fileName || '';
  document.getElementById('resubmitDriveLink').value = '';
  document.getElementById('resubmitNote').value = '';
  openModal('resubmitModal');
  setTimeout(() => document.getElementById('resubmitDriveLink')?.focus(), 160);
}

async function handleResubmitSubmit(e) {
  e.preventDefault();
  const id = document.getElementById('resubmitOrderId').value;
  const studentId = document.getElementById('resubmitStudentId').value.trim();
  const fileName = document.getElementById('resubmitFileName').value.trim();
  const driveLink = document.getElementById('resubmitDriveLink').value.trim();
  const customerNote = document.getElementById('resubmitNote').value.trim();
  const btn = document.getElementById('btnSubmitResubmit');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Đang cập nhật...';
  }

  try {
    const payload = { studentId, driveLink, fileName };
    if (customerNote) payload.customerNote = customerNote;
    const res = await apiFetch('/api/public/orders/' + encodeURIComponent(id) + '/resubmit', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });

    const patchNormalized = (prev) => ({
      ...prev,
      ...(res.order || {}),
      driveLink,
      fileName: fileName || (res.order && res.order.fileName) || prev.fileName,
      status: 'pending',
      isPrinted: false,
      errorReason: '',
      resubmitCount: (res.order && typeof res.order.resubmitCount === 'number')
        ? res.order.resubmitCount
        : (Number(prev.resubmitCount || 0) + 1)
    });

    state.publicOrders = state.publicOrders.map(o => (o.id === id ? patchNormalized(o) : o));
    if (Array.isArray(state.mgrOrders) && state.mgrOrders.length > 0) {
      state.mgrOrders = state.mgrOrders.map(o => (o.id === id ? patchNormalized(o) : o));
    }
    deepLinkTargetOrderIds.delete(id);
    const statusFilter = document.getElementById('custStatusFilter');
    if (statusFilter && statusFilter.value === 'error') statusFilter.value = 'all';

    try { localStorage.removeItem('p3d_public_cache'); } catch {}
    closeModal('resubmitModal');
    renderPublicState(false);
    if (state.session) renderManagerOrders();
    showToast(res.message || 'Đã cập nhật link mới! Đơn trở về Chờ xử lý.', 'success');
    await refreshPublicData(true);
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Gửi Lại Link Mới';
    }
  }
}

function openQrPayModal(orderId) {
  stopQrPaymentPolling();
  const o = state.publicOrders.find(x => x.id === orderId);
  if (!o) return;
  const box = document.getElementById('qrPayContent');
  if (o.isPaid) {
    openModal('qrPayModal');
    showQrPaymentSuccess(o);
    return;
  }
  const bankCode = (state.settings.bankCode || '').trim();
  const accNo = (state.settings.bankAccountNo || '').trim();
  const accName = (state.settings.bankAccountName || '').trim();
  const amount = Math.round(Number(o.quotePrice || 0));

  if (!bankCode || !accNo) {
    box.innerHTML = `
      <div class="info-callout" style="text-align:left;">
        <strong>Chủ xưởng chưa cài đặt tài khoản ngân hàng QR.</strong><br/>
        Số tiền đơn <strong>${esc(o.fileName)}</strong> của bạn là: <strong>${formatMoney(amount)}</strong>.<br/>
        Vui lòng liên hệ quản lý xưởng để nhận thông tin chuyển khoản nhé!
      </div>
    `;
    openModal('qrPayModal');
    return;
  }

  const addInfo = `IN3D ${o.studentId} ${o.id}`.replace(/[^a-zA-Z0-9 _-]/g, '');
  const qrUrl = `https://img.vietqr.io/image/${encodeURIComponent(bankCode)}-${encodeURIComponent(accNo)}-compact2.png?amount=${amount}&addInfo=${encodeURIComponent(addInfo)}&accountName=${encodeURIComponent(accName)}`;
  const bankLabel = BANK_NAMES[bankCode] || bankCode;

  box.innerHTML = `
    <img class="qr-img" src="${qrUrl}" alt="Mã QR Chuyển khoản VietQR" />
    <div class="muted-text">Mở App Ngân hàng bất kỳ và quét mã — tự động điền đúng số tiền &amp; nội dung CK</div>
    <div class="qr-details">
      <div class="qr-detail-row">
        <span>Ngân hàng:</span>
        <strong>${esc(bankLabel)}</strong>
      </div>
      <div class="qr-detail-row">
        <span>Số tài khoản:</span>
        <span><strong>${esc(accNo)}</strong> <button type="button" class="btn btn-outline btn-xs" onclick="copyText('${esc(accNo)}')">Copy</button></span>
      </div>
      ${accName ? `<div class="qr-detail-row"><span>Chủ tài khoản:</span><strong>${esc(accName)}</strong></div>` : ''}
      <div class="qr-detail-row">
        <span>Số tiền:</span>
        <span><strong style="color:var(--danger);font-size:15px;">${formatMoney(amount)}</strong> <button type="button" class="btn btn-outline btn-xs" onclick="copyText('${amount}')">Copy</button></span>
      </div>
      <div class="qr-detail-row">
        <span>Nội dung CK:</span>
        <span><code>${esc(addInfo)}</code> <button type="button" class="btn btn-outline btn-xs" onclick="copyText('${esc(addInfo)}')">Copy</button></span>
      </div>
    </div>
    ${renderWaitStatusHtml('Đang tự động kiểm tra chuyển khoản mỗi 3 giây...')}
  `;
  openModal('qrPayModal');
  startQrPaymentPolling(o);
}

function renderWaitStatusHtml(label) {
  return `
    <div class="qr-wait-status" role="status" aria-live="polite">
      <svg class="qr-wait-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <circle cx="12" cy="12" r="9" />
        <polyline points="12 7 12 12 15 14" />
      </svg>
      <span>${esc(label)}</span>
    </div>
  `;
}

function renderSuccessStageHtml({ title, descHtml, metaLabelHtml, metaAmount, btnText, onClickExpr }) {
  return `
    <div class="pay-success-stage" role="status" aria-live="polite">
      <div class="pay-check-circle" aria-hidden="true">
        <svg class="pay-check-svg" viewBox="0 0 48 48">
          <path class="pay-check-path" d="M11 25l9 9 17-19" />
        </svg>
      </div>
      <div class="pay-success-title">${esc(title)}</div>
      <p class="pay-success-desc">${descHtml}</p>
      <div class="pay-success-meta">
        <span>${metaLabelHtml}</span>
        <strong>${formatMoney(metaAmount)}</strong>
      </div>
      <button type="button" class="btn btn-primary btn-sm" onclick="${esc(onClickExpr)}">${esc(btnText)}</button>
    </div>
  `;
}

function openBulkQrPayModal(targetIds = null) {
  stopQrPaymentPolling();
  const mineUnpaid = state.publicOrders.filter(o =>
    (o.isMine || (state.savedStudent && String(o.studentId || '').trim().toLowerCase() === state.savedStudent.studentId.trim().toLowerCase()))
    && Number(o.quotePrice || 0) > 0
    && !o.isPaid
  );
  const ordersToPay = Array.isArray(targetIds) && targetIds.length > 0
    ? state.publicOrders.filter(o => targetIds.includes(o.id) && Number(o.quotePrice || 0) > 0)
    : mineUnpaid;

  if (ordersToPay.length === 0) {
    showToast('Không có đơn nào chưa thanh toán để tạo QR gộp.', 'info');
    return;
  }
  if (ordersToPay.length === 1) {
    openQrPayModal(ordersToPay[0].id);
    return;
  }

  const allAlreadyPaid = ordersToPay.every(o => o.isPaid);
  const amount = ordersToPay.reduce((s, o) => s + Math.round(Number(o.quotePrice || 0)), 0);
  const studentId = (ordersToPay[0].studentId || (state.savedStudent && state.savedStudent.studentId) || '').trim();
  if (allAlreadyPaid) {
    openModal('qrPayModal');
    showBulkQrPaymentSuccess(ordersToPay, amount);
    return;
  }

  const box = document.getElementById('qrPayContent');
  const bankCode = (state.settings.bankCode || '').trim();
  const accNo = (state.settings.bankAccountNo || '').trim();
  const accName = (state.settings.bankAccountName || '').trim();

  if (!bankCode || !accNo) {
    box.innerHTML = `
      <div class="info-callout" style="text-align:left;">
        <strong>Chủ xưởng chưa cài đặt tài khoản ngân hàng QR.</strong><br/>
        Tổng ${ordersToPay.length} đơn của bạn: <strong>${formatMoney(amount)}</strong>.<br/>
        Vui lòng liên hệ quản lý xưởng để nhận thông tin chuyển khoản nhé!
      </div>
    `;
    openModal('qrPayModal');
    return;
  }

  const addInfo = `IN3D GOP ${studentId}`.replace(/[^a-zA-Z0-9 _-]/g, '');
  const qrUrl = `https://img.vietqr.io/image/${encodeURIComponent(bankCode)}-${encodeURIComponent(accNo)}-compact2.png?amount=${amount}&addInfo=${encodeURIComponent(addInfo)}&accountName=${encodeURIComponent(accName)}`;
  const bankLabel = BANK_NAMES[bankCode] || bankCode;
  const itemsListHtml = ordersToPay
    .map(o => `<div class="qr-detail-row"><span>${esc(o.fileName)}</span><strong>${formatMoney(o.quotePrice)}</strong></div>`)
    .join('');

  box.innerHTML = `
    <img class="qr-img" src="${qrUrl}" alt="Mã QR Thanh Toán Gộp VietQR" />
    <div class="muted-text">Quét <strong>1 lần duy nhất</strong> để thanh toán gộp ${ordersToPay.length} đơn (${esc(studentId)})</div>
    <div class="qr-details">
      ${itemsListHtml}
      <hr style="border:0;border-top:1px solid var(--border);margin:4px 0;" />
      <div class="qr-detail-row"><span>Ngân hàng:</span><strong>${esc(bankLabel)}</strong></div>
      <div class="qr-detail-row">
        <span>Số tài khoản:</span>
        <span><strong>${esc(accNo)}</strong> <button type="button" class="btn btn-outline btn-xs" onclick="copyText('${esc(accNo)}')">Copy</button></span>
      </div>
      ${accName ? `<div class="qr-detail-row"><span>Chủ tài khoản:</span><strong>${esc(accName)}</strong></div>` : ''}
      <div class="qr-detail-row">
        <span>Tổng cộng (${ordersToPay.length} đơn):</span>
        <span><strong style="color:var(--danger);font-size:15px;">${formatMoney(amount)}</strong> <button type="button" class="btn btn-outline btn-xs" onclick="copyText('${amount}')">Copy</button></span>
      </div>
      <div class="qr-detail-row">
        <span>Nội dung CK:</span>
        <span><code>${esc(addInfo)}</code> <button type="button" class="btn btn-outline btn-xs" onclick="copyText('${esc(addInfo)}')">Copy</button></span>
      </div>
    </div>
    ${renderWaitStatusHtml('Đang tự động kiểm tra thanh toán gộp mỗi 3 giây...')}
  `;
  openModal('qrPayModal');
  startBatchQrPaymentPolling(ordersToPay, amount);
}

function startBatchQrPaymentPolling(ordersToPay, totalAmount) {
  const ids = ordersToPay.map(o => o.id);
  const key = 'BATCH:' + ids.join(',');
  qrActiveOrderId = key;
  let checking = false;
  qrPollTimer = setInterval(async () => {
    const modalEl = document.getElementById('qrPayModal');
    if (qrActiveOrderId !== key || !modalEl || modalEl.classList.contains('hidden')) {
      stopQrPaymentPolling();
      return;
    }
    if (checking) return;
    checking = true;
    try {
      const res = await fetch('/api/public/orders/batch-payment-status?ids=' + encodeURIComponent(ids.join(',')), {
        cache: 'no-store'
      });
      if (!res.ok) return;
      const data = await res.json();
      if (qrActiveOrderId !== key) return;
      if (data && data.allPaid) {
        ordersToPay.forEach(o => { o.isPaid = true; });
        showBulkQrPaymentSuccess(ordersToPay, totalAmount);
      }
    } catch (_) {
      // Ignore transient network errors while polling
    } finally {
      checking = false;
    }
  }, 3000);
}

function showBulkQrPaymentSuccess(ordersToPay, totalAmount) {
  if (qrPollTimer) {
    clearInterval(qrPollTimer);
    qrPollTimer = null;
  }
  const box = document.getElementById('qrPayContent');
  if (!box) return;
  box.innerHTML = renderSuccessStageHtml({
    title: `Đã thanh toán gộp ${ordersToPay.length} đơn thành công!`,
    descHtml: `Hệ thống đã ghi nhận chuyển khoản cho toàn bộ <strong>${ordersToPay.length} bản in</strong>. Đang quay lại danh sách đơn...`,
    metaLabelHtml: `Số đơn: <strong>${ordersToPay.length} đơn</strong>`,
    metaAmount: Math.round(Number(totalAmount || 0)),
    btnText: 'Về danh sách đơn ngay',
    onClickExpr: 'finishQrSuccessReturn()'
  });
  if (qrSuccessTimer) clearTimeout(qrSuccessTimer);
  qrSuccessTimer = setTimeout(() => {
    finishQrSuccessReturn();
  }, 2400);
}

function startQrPaymentPolling(order) {
  qrActiveOrderId = order.id;
  let checking = false;
  qrPollTimer = setInterval(async () => {
    const modalEl = document.getElementById('qrPayModal');
    if (qrActiveOrderId !== order.id || !modalEl || modalEl.classList.contains('hidden')) {
      stopQrPaymentPolling();
      return;
    }
    if (checking) return;
    checking = true;
    try {
      const res = await fetch(`/api/public/orders/${encodeURIComponent(order.id)}/payment-status`, {
        cache: 'no-store'
      });
      if (!res.ok) return;
      const data = await res.json();
      if (qrActiveOrderId !== order.id) return;
      if (data && data.isPaid) {
        order.isPaid = true;
        order.paymentMethod = data.paymentMethod || 'bank_transfer';
        showQrPaymentSuccess(order);
      }
    } catch (_) {
      // Ignore transient network errors while polling
    } finally {
      checking = false;
    }
  }, 3000);
}

function showQrPaymentSuccess(order) {
  if (qrPollTimer) {
    clearInterval(qrPollTimer);
    qrPollTimer = null;
  }
  const box = document.getElementById('qrPayContent');
  if (!box) return;
  const amount = Math.round(Number(order.quotePrice || 0));
  box.innerHTML = renderSuccessStageHtml({
    title: 'Đã thanh toán thành công!',
    descHtml: `Hệ thống đã ghi nhận chuyển khoản cho đơn <strong>${esc(order.fileName)}</strong>. Đang quay lại danh sách đơn...`,
    metaLabelHtml: `Mã đơn: <code>${esc(order.id)}</code>`,
    metaAmount: amount,
    btnText: 'Về danh sách đơn ngay',
    onClickExpr: 'finishQrSuccessReturn()'
  });
  if (qrSuccessTimer) clearTimeout(qrSuccessTimer);
  qrSuccessTimer = setTimeout(() => {
    finishQrSuccessReturn();
  }, 2400);
}

async function finishQrSuccessReturn() {
  closeModal('qrPayModal');
  await refreshPublicData(true);
}

// =========================================================
// AUTH & INVITE FLOW
// =========================================================
async function handleLoginSubmit(e) {
  e.preventDefault();
  const username = document.getElementById('loginUsername').value.trim();
  const password = document.getElementById('loginPassword').value;
  try {
    const data = await apiFetch('/api/auth/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password })
    });
    state.token = data.token;
    state.session = data.session;
    localStorage.setItem('p3d_token', state.token);
    showToast('Đăng nhập quản lý thành công!', 'success');
    showManagerDashboardUI();
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function checkExistingSession() {
  try {
    const data = await apiFetch('/api/auth/me');
    state.session = data.session;
    showManagerDashboardUI();
  } catch {
    state.token = '';
    state.session = null;
    localStorage.removeItem('p3d_token');
  }
}

function showManagerDashboardUI() {
  if (!state.session) {
    document.getElementById('managerLoginBox').classList.remove('hidden');
    document.getElementById('managerDashboard').classList.add('hidden');
    return;
  }
  document.getElementById('managerLoginBox').classList.add('hidden');
  document.getElementById('managerDashboard').classList.remove('hidden');
  document.getElementById('mgrDisplayName').textContent = state.session.name;
  document.getElementById('mgrAvatar').textContent = (state.session.name || 'A').charAt(0).toUpperCase();
  const isOwner = state.session.role === 'owner';
  document.getElementById('mgrRoleBadge').textContent = isOwner ? 'Chủ xưởng' : 'Đồng quản lý';
  document.getElementById('mgrUsernameLine').textContent = '@' + state.session.username;

  // Enforce role-based UI visibility
  document.getElementById('subtabTeam').classList.toggle('hidden', !isOwner);
  document.getElementById('ownerBankPricingSection')?.classList.toggle('hidden', !isOwner);
  document.getElementById('ownerCompanySection')?.classList.toggle('hidden', !isOwner);
  document.getElementById('ownerExpenseFormWrap')?.classList.toggle('hidden', !isOwner);
  document.getElementById('managerExpenseNotice')?.classList.toggle('hidden', isOwner);
  document.getElementById('finExpenseActCol')?.classList.toggle('hidden', !isOwner);
  document.querySelectorAll('#bulkBar button[onclick*="mark_paid"], #bulkBar button[onclick*="settle_commission"]').forEach(btn => {
    btn.classList.toggle('hidden', !isOwner);
  });
  if (!isOwner && state.mgrSubtab === 'team') {
    switchManagerSubtab('orders');
  }
}

function isOwnerSession() {
  return Boolean(state.session && state.session.role === 'owner');
}

async function logoutManager() {
  try { await apiFetch('/api/auth/logout', { method: 'POST' }); } catch {}
  state.token = '';
  state.session = null;
  localStorage.removeItem('p3d_token');
  showManagerDashboardUI();
  showToast('Đã đăng xuất.');
}

async function checkInviteToken(token) {
  try {
    const data = await apiFetch('/api/auth/invite-info?token=' + encodeURIComponent(token));
    if (data.valid) {
      document.getElementById('acceptInviteToken').value = token;
      document.getElementById('inviteModalDesc').textContent =
        `${data.createdBy} đã mời bạn tham gia quản lý "${data.companyName}" với vai trò ${data.role === 'owner' ? 'Chủ xưởng' : 'Đồng quản lý'}.`;
      openModal('inviteModal');
    }
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleAcceptInvite(e) {
  e.preventDefault();
  const token = document.getElementById('acceptInviteToken').value;
  const name = document.getElementById('accName').value.trim();
  const username = document.getElementById('accUsername').value.trim();
  const password = document.getElementById('accPassword').value;

  try {
    const data = await apiFetch('/api/auth/accept-invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, name, username, password })
    });
    state.token = data.token;
    state.session = data.session;
    localStorage.setItem('p3d_token', state.token);
    closeModal('inviteModal');
    window.history.replaceState({}, document.title, '/');
    showToast('Kích hoạt quyền quản lý thành công!', 'success');
    switchMainView('manager');
    showManagerDashboardUI();
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// =========================================================
// MANAGER DASHBOARD
// =========================================================
async function loadManagerDashboard(animate = false) {
  if (!state.session) return;
  try {
    const data = await apiFetch('/api/admin/dashboard');
    state.session = data.session;
    state.settings = { ...state.settings, ...(data.settings || {}) };
    state.classes = data.classes || [];
    state.mgrOrders = data.orders || [];
    state.managers = data.managers || [];
    state.invites = data.invites || [];
    state.expenses = data.expenses || [];
    state.cloudMode = Boolean(data.cloudMode);
    state.mailStatus = data.mailStatus || { configured: false, provider: 'none', senderDisplay: '' };
    state.backupMeta = data.backupMeta || { lastBackupAt: '', targetEmail: '', summary: '' };

    showManagerDashboardUI();
    renderManagerStats();
    renderManagerClassSidebar();
    renderManagerOrders();
    renderCommissionPanel();
    renderFinancePanel();
    renderTeamPanel();
    applySettingsUI();
    if (animate) animateManagerEntrance();
    else if (hasGsap()) setTimeout(() => ScrollTrigger.refresh(), 40);
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderManagerStats() {
  const orders = state.mgrOrders;
  const total = orders.length;
  const pending = orders.filter(o => o.status === 'pending' || o.status === 'on_bed' || o.status === 'printing').length;
  const errCnt = orders.filter(o => o.status === 'error').length;
  const done = orders.filter(o => o.isPrinted || o.status === 'done' || o.status === 'delivered').length;
  const paidRevenue = orders.reduce((acc, o) => acc + (o.isPaid && o.quotePrice ? Number(o.quotePrice) : 0), 0);

  document.getElementById('statTotal').textContent = total;
  document.getElementById('statPending').textContent = pending;
  document.getElementById('statError').textContent = errCnt;
  document.getElementById('statDone').textContent = done;
  document.getElementById('statRevenue').textContent = paidRevenue.toLocaleString('vi-VN') + ' đ';
}

function renderManagerClassSidebar() {
  const listEl = document.getElementById('mgrClassList');
  const totalCount = state.mgrOrders.length;
  const totalDone = state.mgrOrders.filter(o => o.isPrinted).length;

  let html = `
    <div class="mgr-class-item ${state.mgrSelectedClassId === 'all' ? 'active' : ''}" onclick="selectManagerClass('all')">
      <div>
        <div class="mgr-class-name">Tất cả các lớp</div>
        <div class="mgr-class-meta">${totalCount} đơn • ${totalDone} xong</div>
      </div>
    </div>
  `;

  for (const c of state.classes) {
    const clsOrders = state.mgrOrders.filter(o => o.classId === c.id);
    const doneCnt = clsOrders.filter(o => o.isPrinted).length;
    html += `
      <div class="mgr-class-item ${state.mgrSelectedClassId === c.id ? 'active' : ''}" onclick="selectManagerClass('${esc(c.id)}')">
        <div style="min-width:0;flex:1;">
          <div class="mgr-class-name">${esc(c.name)}</div>
          <div class="mgr-class-meta">${clsOrders.length} đơn • ${doneCnt} xong</div>
        </div>
        <div class="mgr-class-actions" onclick="event.stopPropagation()">
          <button class="btn btn-outline btn-xs" title="Đổi tên lớp" onclick="openRenameClassModal('${esc(c.id)}')">Sửa</button>
          ${clsOrders.length === 0 ? `<button class="btn btn-danger-outline btn-xs" title="Xóa lớp trống" onclick="deleteClass('${esc(c.id)}')">Xóa</button>` : ''}
        </div>
      </div>
    `;
  }
  listEl.innerHTML = html;

  const currentCls = state.classes.find(c => c.id === state.mgrSelectedClassId);
  document.getElementById('currentClassHeading').textContent = currentCls ? ('Lớp: ' + currentCls.name) : 'Tất cả các lớp';
  document.getElementById('btnRenameCurrentClass').classList.toggle('hidden', !currentCls);
}

function selectManagerClass(clsId) {
  state.mgrSelectedClassId = clsId;
  state.bulkIds.clear();
  updateBulkBar();
  renderManagerClassSidebar();
  renderManagerOrders();
}

function renderManagerOrders() {
  const q = document.getElementById('mgrSearchInput').value.trim().toLowerCase();
  const statusF = document.getElementById('mgrStatusFilter').value;
  const sortEl = document.getElementById('mgrSortOrder');
  const sortMode = sortEl ? sortEl.value : 'fifo_class';
  const tbody = document.getElementById('mgrOrdersTbody');

  const queueMap = buildClassQueueMap(state.mgrOrders);
  const singleClassView = state.mgrSelectedClassId !== 'all';

  const filtered = state.mgrOrders.filter(o => {
    if (singleClassView && o.classId !== state.mgrSelectedClassId) return false;
    if (statusF === 'unquoted' && o.quotePrice !== null && o.quotePrice !== undefined) return false;
    else if (statusF === 'unpaid' && o.isPaid) return false;
    else if (statusF !== 'all' && statusF !== 'unquoted' && statusF !== 'unpaid' && o.status !== statusF) return false;
    if (q) {
      const hay = `${o.studentName} ${o.studentId} ${o.className} ${o.fileName}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    tbody.innerHTML = '<tr><td colspan="7"><div class="empty-state">Không có đơn in nào trong mục này.</div></td></tr>';
    return;
  }

  const sorted = sortOrdersByQueueMode(filtered, sortMode, singleClassView);

  const classOptions = (selectedId) => state.classes.map(c =>
    `<option value="${esc(c.id)}" ${c.id === selectedId ? 'selected' : ''}>${esc(c.name)}</option>`
  ).join('');

  const mgrOptions = (selectedMgrId) => {
    let opts = `<option value="">Chưa gán</option>`;
    for (const m of state.managers) {
      opts += `<option value="${esc(m.id)}" ${m.id === selectedMgrId ? 'selected' : ''}>${esc(m.name)}</option>`;
    }
    return opts;
  };

  tbody.innerHTML = sorted.map(o => {
    const checked = state.bulkIds.has(o.id) ? 'checked' : '';
    const isErr = o.status === 'error';
    const hasQuote = o.quotePrice !== null && o.quotePrice !== undefined && o.quotePrice !== '';
    const qInfo = queueMap.get(o.id);
    return `
      <tr class="${isErr ? 'row-error' : (o.isPrinted ? 'row-done' : '')}">
        <td>
          <input type="checkbox" ${checked} onchange="toggleBulkRow('${esc(o.id)}', this.checked)" />
        </td>
        <td>
          <div><strong>${esc(o.studentName)}</strong></div>
          <div class="muted-text">MSSV: <code>${esc(o.studentId)}</code></div>
          ${o.customerEmail ? `<div class="muted-text mono-text" style="font-size:11.5px;">${esc(o.customerEmail)}</div>` : ''}
          <div style="margin-top:4px;">
            <select class="status-mini-select" title="Chuyển lớp" onchange="changeOrderClass('${esc(o.id)}', this.value)">
              ${classOptions(o.classId)}
            </select>
          </div>
        </td>
        <td class="col-file-drive">
          <div>
            ${qInfo ? `<span class="queue-badge ${qInfo.rank === 1 ? 'is-top' : ''}" title="Thứ tự in theo lớp (${qInfo.rank}/${qInfo.total})">Ưu tiên #${qInfo.rank}${!singleClassView && qInfo.className ? ' • ' + esc(qInfo.className) : ''}</span> ` : ''}
            <strong>${esc(o.fileName)}</strong>
            ${o.resubmitCount > 0 ? `<span class="badge badge-blue">Gửi lại lần ${o.resubmitCount}</span>` : ''}
          </div>
          <div class="muted-text">${formatTime(o.createdAt)}</div>
          <div style="margin-top:5px;display:flex;gap:5px;flex-wrap:wrap;">
            <button type="button" class="btn btn-success btn-xs" onclick="downloadRenamedOrder('${esc(o.id)}', this)">Tải file</button>
            <a class="btn btn-primary btn-xs" href="${esc(o.driveLink)}" target="_blank" rel="noopener noreferrer" onclick="copyOrderStudentTag('${esc(o.id)}', true)" title="Mở Google Drive và tự động copy HoTen_MSSV_Lop">Drive</a>
            <button type="button" class="btn btn-outline btn-xs" onclick="copyOrderStudentTag('${esc(o.id)}')" title="Copy không dấu, không cách, kèm lớp">Copy Tên+MSSV+Lớp</button>
          </div>
          ${renderCustomerNoteHtml(o.customerNote)}
          ${isErr && o.errorReason ? `<div class="error-callout">${esc(o.errorReason)}</div>` : ''}
        </td>
        <td class="col-specs">
          <div><strong>${esc(o.material || 'PLA')}</strong>${o.color ? ' • ' + esc(o.color) : ''}</div>
          <div class="muted-text" style="margin-top:2px;">SL: <strong>${o.quantity || 1}</strong></div>
        </td>
        <td>
          <div class="inline-quote-wrap">
            <input type="number" class="inline-price-input" id="price_${esc(o.id)}" value="${o.quotePrice !== null && o.quotePrice !== undefined ? o.quotePrice : ''}" placeholder="Giá VNĐ" min="0" step="1000" />
            <button type="button" class="btn btn-outline btn-xs" title="Lưu giá nhanh" onclick="saveInlinePrice('${esc(o.id)}')">Lưu</button>
            <button type="button" class="btn btn-primary btn-xs" title="Tính tiền theo gram/giờ" onclick="openQuoteModal('${esc(o.id)}')">Tính</button>
          </div>
          ${(o.weightGrams || o.printHours) ? `<div class="muted-text" style="margin-top:3px;">${o.weightGrams || 0}g • ${o.printHours || 0}h</div>` : ''}
          ${o.quoteNote ? `<div class="muted-text" style="margin-top:2px;">${esc(o.quoteNote)}</div>` : ''}
        </td>
        <td>
          <div style="display:flex;flex-direction:column;gap:5px;align-items:flex-start;">
            <button type="button" class="done-toggle-btn ${o.isPrinted ? 'checked' : ''}" ${(!hasQuote && !o.isPrinted) ? 'style="opacity:0.65;" title="Cần báo giá trước khi tích đã in xong"' : ''} onclick="togglePrinted('${esc(o.id)}', ${!o.isPrinted})">
              ${o.isPrinted ? 'Đã in xong' : (hasQuote ? 'Đánh dấu đã in' : 'Báo giá trước')}
            </button>
            ${isOwnerSession() ? `
              <select class="status-mini-select" title="Trạng thái thanh toán" onchange="changeOrderPaymentMethod('${esc(o.id)}', this.value)">
                <option value="" ${!o.isPaid ? 'selected' : ''}>Chưa thanh toán</option>
                <option value="transfer" ${o.isPaid && o.paymentMethod !== 'cash' ? 'selected' : ''}>Đã TT (CK)</option>
                <option value="cash" ${o.isPaid && o.paymentMethod === 'cash' ? 'selected' : ''}>Đã TT (Tiền mặt)</option>
              </select>
            ` : `
              <span class="badge ${o.isPaid ? (o.paymentMethod === 'cash' ? 'badge-green' : 'badge-blue') : 'badge-gray'}">
                ${o.isPaid ? (o.paymentMethod === 'cash' ? 'Đã TT (Tiền mặt)' : 'Đã TT (CK)') : 'Chưa thanh toán'}
              </span>
            `}
            <select class="status-mini-select" onchange="changeOrderStatus('${esc(o.id)}', this.value)">
              <option value="pending" ${o.status === 'pending' ? 'selected' : ''}>Chờ xử lý</option>
              <option value="on_bed" ${o.status === 'on_bed' ? 'selected' : ''}>Đã đưa lên bàn in</option>
              <option value="error" ${o.status === 'error' ? 'selected' : ''}>File lỗi</option>
              <option value="printing" ${o.status === 'printing' ? 'selected' : ''}>Đang in</option>
              <option value="done" ${o.status === 'done' ? 'selected' : ''}>Đã in xong</option>
              <option value="delivered" ${o.status === 'delivered' ? 'selected' : ''}>Đã giao khách</option>
            </select>
            ${isOwnerSession() ? `
              <select class="status-mini-select" title="Người phụ trách chia hoa hồng" onchange="changeOrderAssignee('${esc(o.id)}', this.value)">
                ${mgrOptions(o.assignedToId)}
              </select>
            ` : `
              <span class="badge badge-gray">${esc(o.assignedToName || 'Chưa gán')}</span>
            `}
            ${o.commissionPaid ? '<span class="badge badge-green">Đã trả hoa hồng</span>' : ''}
          </div>
        </td>
        <td class="col-actions">
          <div style="display:flex;flex-direction:column;gap:5px;">
            <button type="button" class="btn btn-outline btn-xs" onclick="openErrorModal('${esc(o.id)}')">Báo lỗi</button>
            ${isErr ? `<button type="button" class="btn btn-primary btn-xs" onclick="openErrorModal('${esc(o.id)}')">Mail lỗi</button>` : ''}
            ${(o.isPrinted || o.status === 'done' || o.status === 'delivered') ? `<button type="button" class="btn btn-success btn-xs" onclick="openDoneMailModal('${esc(o.id)}')">Mail xong</button>` : ''}
            <button type="button" class="btn btn-danger-outline btn-xs" onclick="deleteOrder('${esc(o.id)}')">Xóa</button>
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function toUnaccentedCompact(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[<>:"/\\|?*\x00-\x1f\s]+/g, '')
    .trim();
}

function buildCompactOrderTag(o) {
  if (!o) return '';
  return [
    toUnaccentedCompact(o.studentName),
    toUnaccentedCompact(o.studentId),
    toUnaccentedCompact(o.className)
  ].filter(Boolean).join('_');
}

function copyOrderStudentTag(orderId, fromDrive = false) {
  const o = state.mgrOrders.find(x => x.id === orderId);
  if (!o) return;
  const tag = buildCompactOrderTag(o);
  if (!tag) return;
  copyText(tag, fromDrive ? `Đã mở Drive & copy: ${tag}` : `Đã copy: ${tag}`);
}

async function downloadRenamedOrder(orderId, btnEl) {
  const origText = btnEl ? btnEl.textContent : '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = 'Đang tải...';
  }
  try {
    const res = await fetch('/api/admin/orders/' + encodeURIComponent(orderId) + '/download', {
      headers: { 'Authorization': 'Bearer ' + state.token }
    });
    if (!res.ok) {
      let msg = 'Không tải tự động được file này.';
      try {
        const j = await res.json();
        if (j && j.error) msg = j.error;
      } catch {}
      throw new Error(msg);
    }

    const customHeader = res.headers.get('X-Download-Filename');
    let headerFilename = '';
    if (customHeader) {
      try { headerFilename = decodeURIComponent(customHeader); } catch { headerFilename = customHeader; }
    }
    const o = state.mgrOrders.find(x => x.id === orderId);
    const extMatch = (headerFilename && headerFilename.match(/(\.[a-zA-Z0-9]{1,8})$/))
      || (o && o.fileName ? o.fileName.match(/(\.[a-zA-Z0-9]{1,8})$/) : null);
    const ext = extMatch ? extMatch[1] : '.stl';
    const baseTag = buildCompactOrderTag(o);
    const filename = baseTag ? `${baseTag}${ext}` : (headerFilename || 'model.stl');

    const blob = await res.blob();
    const blobUrl = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = blobUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 5000);
    showToast('Đã tải xuống: ' + filename, 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = origText;
    }
  }
}

function hasOrderQuote(order) {
  return Boolean(order && order.quotePrice !== null && order.quotePrice !== undefined && order.quotePrice !== '');
}

function focusOrderPriceInput(orderId) {
  const input = document.getElementById('price_' + orderId);
  if (input) {
    input.focus();
    input.select();
  }
}

function showAutoDoneMailToast(baseText, mailResult) {
  if (!mailResult) {
    showToast(baseText, 'success');
    return;
  }
  if (mailResult.sent > 0) {
    const extra = mailResult.failed > 0 ? ` (${mailResult.failed} mail lỗi)` : '';
    const countLabel = mailResult.sent > 1 ? `${mailResult.sent} email` : 'email';
    showToast(`${baseText} Đã tự động gửi ${countLabel} cho khách!${extra}`, mailResult.failed > 0 ? 'info' : 'success');
    return;
  }
  if (mailResult.notConfigured) {
    showToast(`${baseText} (Chưa cài Gmail tự động trên Vercel, có thể dùng nút Mail xong.)`, 'info');
    return;
  }
  if (mailResult.failed > 0) {
    showToast(`${baseText} Nhưng gửi mail tự động lỗi — hãy dùng nút "Mail xong" để gửi tay.`, 'error');
    return;
  }
  if (mailResult.skippedNoEmail > 0) {
    showToast(`${baseText} (Đơn chưa có email khách.)`, 'info');
    return;
  }
  showToast(baseText, 'success');
}

async function togglePrinted(orderId, newVal) {
  const order = state.mgrOrders.find(x => x.id === orderId);
  if (newVal && !hasOrderQuote(order)) {
    showToast('Vui lòng báo giá cho đơn hàng trước khi tích đã in xong!', 'error');
    focusOrderPriceInput(orderId);
    return;
  }
  try {
    const res = await apiFetch('/api/admin/orders/' + encodeURIComponent(orderId), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ isPrinted: newVal })
    });
    if (newVal) {
      showAutoDoneMailToast('Đã tích hoàn thành in!', res.mailResult);
    } else {
      showToast('Đã bỏ tích hoàn thành.', 'success');
    }
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function togglePaid(orderId, newVal) {
  return changeOrderPaymentMethod(orderId, newVal ? 'transfer' : '');
}

async function changeOrderPaymentMethod(orderId, paymentMethod) {
  try {
    await apiFetch('/api/admin/orders/' + encodeURIComponent(orderId), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ paymentMethod })
    });
    const msg = paymentMethod === 'cash'
      ? 'Đã xác nhận khách trả tiền mặt (vẫn chia hoa hồng QR cho quản lý)!'
      : (paymentMethod === 'transfer'
        ? 'Đã đánh dấu khách đã chuyển khoản!'
        : 'Đã chuyển về chưa thanh toán.');
    showToast(msg, 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function changeOrderStatus(orderId, newStatus) {
  if (newStatus === 'error') {
    openErrorModal(orderId);
    return;
  }
  const order = state.mgrOrders.find(x => x.id === orderId);
  if ((newStatus === 'done' || newStatus === 'delivered') && !hasOrderQuote(order)) {
    showToast('Vui lòng báo giá cho đơn hàng trước khi chuyển sang Đã in xong / Đã giao!', 'error');
    renderManagerOrders();
    focusOrderPriceInput(orderId);
    return;
  }
  try {
    const res = await apiFetch('/api/admin/orders/' + encodeURIComponent(orderId), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(newStatus !== 'error' ? { status: newStatus, errorReason: '' } : { status: newStatus })
    });
    if (newStatus === 'done') {
      showAutoDoneMailToast('Đã cập nhật Đã in xong!', res.mailResult);
    } else {
      showToast('Đã cập nhật trạng thái!', 'success');
    }
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
    renderManagerOrders();
  }
}

async function changeOrderClass(orderId, newClassId) {
  try {
    await apiFetch('/api/admin/orders/' + encodeURIComponent(orderId), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ classId: newClassId })
    });
    showToast('Đã chuyển đơn sang lớp mới!', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function saveInlinePrice(orderId) {
  const val = document.getElementById('price_' + orderId).value;
  try {
    await apiFetch('/api/admin/orders/' + encodeURIComponent(orderId), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ quotePrice: val === '' ? null : Number(val) })
    });
    showToast('Đã lưu báo giá cho khách!', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// =========================================================
// AUTO-CALCULATE QUOTE MODAL (GRAM / HOUR)
// =========================================================
function openQuoteModal(orderId) {
  const o = state.mgrOrders.find(x => x.id === orderId);
  if (!o) return;
  const ppg = Number(state.settings.pricePerGram || 0);
  const pph = Number(state.settings.pricePerHour || 0);
  const base = Number(state.settings.baseFee || 0);
  const qty = Number(o.quantity || 1);

  document.getElementById('quoteOrderId').value = o.id;
  document.getElementById('quoteOrderQty').value = qty;
  document.getElementById('quoteMultiplyQty').checked = true;
  document.getElementById('quoteMultiplyLabel').textContent = `Nhân theo số lượng bản (× ${qty})`;
  document.getElementById('calcRateInfo').textContent =
    `Đơn giá hiện tại: ${ppg.toLocaleString('vi-VN')} đ/gram + ${pph.toLocaleString('vi-VN')} đ/giờ` +
    (base > 0 ? ` + ${base.toLocaleString('vi-VN')} đ phí cố định` : '');

  document.getElementById('quoteGramsInput').value = (o.weightGrams !== null && o.weightGrams !== undefined) ? o.weightGrams : '';
  document.getElementById('quoteHoursInput').value = (o.printHours !== null && o.printHours !== undefined) ? o.printHours : '';
  document.getElementById('quotePriceInput').value = (o.quotePrice !== null && o.quotePrice !== undefined) ? o.quotePrice : '';
  document.getElementById('quoteNoteInput').value = o.quoteNote || '';
  document.getElementById('quoteOrderSummary').innerHTML =
    `<strong>${esc(o.fileName)}</strong><br/>Khách: ${esc(o.studentName)} (${esc(o.studentId)}) • Lớp: ${esc(o.className)} • SL: ${qty}`;
  openModal('quoteModal');
}

function recalcQuotePrice() {
  const gVal = document.getElementById('quoteGramsInput').value;
  const hVal = document.getElementById('quoteHoursInput').value;
  if (gVal === '' && hVal === '') return;

  const grams = Number(gVal || 0);
  const hours = Number(hVal || 0);
  const ppg = Number(state.settings.pricePerGram || 0);
  const pph = Number(state.settings.pricePerHour || 0);
  const base = Number(state.settings.baseFee || 0);
  const qty = document.getElementById('quoteMultiplyQty').checked ? (Number(document.getElementById('quoteOrderQty').value) || 1) : 1;

  const rawTotal = (grams * ppg + hours * pph + base) * qty;
  const rounded = Math.round(rawTotal / 500) * 500;
  document.getElementById('quotePriceInput').value = rounded;

  const parts = [];
  if (grams > 0) parts.push(`${grams}g`);
  if (hours > 0) parts.push(`${hours}h in`);
  if (qty > 1) parts.push(`SL ${qty}`);
  const noteInput = document.getElementById('quoteNoteInput');
  if (!noteInput.value || noteInput.dataset.auto === '1') {
    noteInput.value = parts.join(' • ');
    noteInput.dataset.auto = '1';
  }
}

function setQuickPrice(price) {
  document.getElementById('quotePriceInput').value = price;
}

async function handleSaveQuote(e) {
  e.preventDefault();
  const id = document.getElementById('quoteOrderId').value;
  const gVal = document.getElementById('quoteGramsInput').value;
  const hVal = document.getElementById('quoteHoursInput').value;
  const priceVal = document.getElementById('quotePriceInput').value;
  const noteVal = document.getElementById('quoteNoteInput').value.trim();

  try {
    await apiFetch('/api/admin/orders/' + encodeURIComponent(id), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        weightGrams: gVal === '' ? null : Number(gVal),
        printHours: hVal === '' ? null : Number(hVal),
        quotePrice: priceVal === '' ? null : Number(priceVal),
        quoteNote: noteVal
      })
    });
    document.getElementById('quoteNoteInput').dataset.auto = '';
    closeModal('quoteModal');
    showToast('Đã tính và gửi báo giá cho khách!', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// =========================================================
// REPORT FILE ERROR MODAL (MANAGER)
// =========================================================
let lastErrorMailText = '';
let activeDoneMailRecipient = '';

function buildComposeLinks(to, subject, body) {
  const cleanTo = String(to || '').trim();
  const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(cleanTo)}&su=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  const mailtoUrl = `mailto:${encodeURIComponent(cleanTo)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
  return { to: cleanTo, subject, body, gmailUrl, mailtoUrl };
}

function buildOrderDeepLink(order, action = '') {
  const url = new URL(window.location.origin + '/');
  if (order && order.studentId) url.searchParams.set('mssv', order.studentId);
  if (order && order.id) url.searchParams.set('order', order.id);
  if (action === true || action === 'pay') url.searchParams.set('pay', '1');
  else if (action === 'resubmit') url.searchParams.set('resubmit', '1');
  return url.toString();
}

function buildErrorMailContent(order, reason) {
  const studio = state.settings.companyName || 'Xưởng in 3D FPOLY';
  const subject = `[${studio}] File in 3D "${order.fileName}" bị lỗi - Lớp ${order.className}`;
  const orderLink = buildOrderDeepLink(order, 'resubmit');
  const body = [
    `Chào ${order.studentName} (${order.studentId}),`,
    ``,
    `File "${order.fileName}" (Lớp ${order.className}) bạn gửi tới ${studio} hiện gặp lỗi kỹ thuật nên chưa thể in:`,
    `- Lý do lỗi: ${reason}`,
    ``,
    `Bạn vui lòng chỉnh sửa lại file (hoặc bật quyền xem công khai Google Drive), sau đó bấm thẳng vào link bên dưới để đến đúng đơn của bạn và hiện sẵn ô cập nhật Link Google Drive mới:`,
    orderLink,
    ``,
    `Trân trọng,`,
    studio
  ].join('\n');
  return buildComposeLinks(order && order.customerEmail, subject, body);
}

function buildDoneMailContent(order) {
  const studio = state.settings.companyName || 'Xưởng in 3D FPOLY';
  const subject = `[${studio}] Bản in "${order.fileName}" đã in xong - Lớp ${order.className}`;
  const price = Number(order.quotePrice || 0);
  const shouldAutoPay = price > 0 && !order.isPaid;
  const orderLink = buildOrderDeepLink(order, shouldAutoPay ? 'pay' : '');
  const lines = [
    `Chào ${order.studentName} (${order.studentId}),`,
    ``,
    `Bản in 3D "${order.fileName}" (Lớp ${order.className}, SL: ${order.quantity || 1}) của bạn đã được ${studio} in xong!`
  ];
  if (price > 0) {
    if (order.isPaid) {
      lines.push(
        `- Thanh toán: Đã xác nhận (${price.toLocaleString('vi-VN')} đ).`,
        `- Xem lại đơn hàng của bạn tại: ${orderLink}`
      );
    } else {
      lines.push(
        `- Chi phí in: ${price.toLocaleString('vi-VN')} đ`,
        `- Bấm vào link sau để mở thẳng đơn và hiện mã QR thanh toán:`,
        `  ${orderLink}`,
        `  (Hoặc thanh toán tiền mặt khi đến xưởng nhận sản phẩm.)`
      );
    }
  } else {
    lines.push(`- Xem đơn hàng của bạn tại: ${orderLink}`);
  }
  lines.push(
    ``,
    `Bạn vui lòng liên hệ xưởng để nhận sản phẩm nhé.`,
    ``,
    `Trân trọng,`,
    studio
  );
  return buildComposeLinks(order && order.customerEmail, subject, lines.join('\n'));
}

function buildBulkOrderDeepLink(studentId, orderIds, action = '') {
  const url = new URL(window.location.origin + '/');
  if (studentId) url.searchParams.set('mssv', studentId);
  const cleanIds = (orderIds || []).filter(Boolean);
  if (cleanIds.length === 1) url.searchParams.set('order', cleanIds[0]);
  else if (cleanIds.length >= 2) url.searchParams.set('orders', cleanIds.join(','));
  if (action === true || action === 'pay') url.searchParams.set('pay', '1');
  else if (action === 'resubmit') url.searchParams.set('resubmit', '1');
  return url.toString();
}

function buildBulkDoneMailContent(orders) {
  const studio = state.settings.companyName || 'Xưởng in 3D FPOLY';
  const first = orders[0];
  const subject = `[${studio}] ${orders.length} bản in của bạn đã in xong - Lớp ${first.className}`;
  const unpaidOrders = orders.filter(o => Number(o.quotePrice || 0) > 0 && !o.isPaid);
  const targetForLink = unpaidOrders.length > 0 ? unpaidOrders : orders;
  const orderLink = buildBulkOrderDeepLink(first.studentId, targetForLink.map(o => o.id), unpaidOrders.length > 0 ? 'pay' : '');
  const totalUnpaid = unpaidOrders.reduce((s, o) => s + Math.round(Number(o.quotePrice || 0)), 0);

  const lines = [
    `Chào ${first.studentName} (${first.studentId}),`,
    ``,
    `${orders.length} bản in 3D (Lớp ${first.className}) của bạn đã được ${studio} in xong:`,
    ...orders.map((o, idx) => {
      const p = Math.round(Number(o.quotePrice || 0));
      const pText = p > 0 ? ` — ${p.toLocaleString('vi-VN')} đ${o.isPaid ? ' (Đã TT)' : ''}` : '';
      return `  ${idx + 1}. "${o.fileName}" (SL: ${o.quantity || 1})${pText}`;
    })
  ];
  if (totalUnpaid > 0) {
    lines.push(
      ``,
      `- Tổng cần thanh toán (${unpaidOrders.length} đơn chưa TT): ${totalUnpaid.toLocaleString('vi-VN')} đ`,
      `- Bấm vào link sau để mở thẳng mã QR thanh toán gộp 1 lần:`,
      `  ${orderLink}`,
      `  (Hoặc thanh toán tiền mặt khi đến xưởng nhận sản phẩm.)`
    );
  } else {
    lines.push(``, `- Xem lại các đơn hàng của bạn tại: ${orderLink}`);
  }
  lines.push(``, `Bạn vui lòng liên hệ xưởng để nhận sản phẩm nhé.`, ``, `Trân trọng,`, studio);
  return buildComposeLinks(first.customerEmail, subject, lines.join('\n'));
}

function openBulkDoneMailModal(customIds = null) {
  const ids = Array.isArray(customIds) && customIds.length > 0 ? customIds : Array.from(state.bulkIds);
  if (ids.length === 0) {
    showToast('Vui lòng tích chọn ít nhất 1 đơn của khách!', 'error');
    return;
  }
  const orders = state.mgrOrders.filter(o => ids.includes(o.id));
  if (orders.length === 0) return;
  if (orders.length === 1) {
    openDoneMailModal(orders[0].id);
    return;
  }

  const distinctSids = new Set(orders.map(o => String(o.studentId || '').trim().toLowerCase()));
  if (distinctSids.size > 1) {
    showToast('Vui lòng chỉ chọn các đơn của cùng 1 sinh viên (cùng MSSV) để gửi mail gộp!', 'error');
    return;
  }

  const info = buildBulkDoneMailContent(orders);
  activeDoneMailRecipient = info.to;
  const first = orders[0];
  document.getElementById('doneMailSummary').innerHTML = info.to
    ? `<strong>Mail gộp ${orders.length} đơn tới:</strong> <code>${esc(info.to)}</code> • ${esc(first.studentName)} (${esc(first.studentId)})`
    : `<strong>Chưa có Email khách</strong> (${esc(first.studentName)} - ${orders.length} đơn).`;
  document.getElementById('doneMailSubject').value = info.subject;
  document.getElementById('doneMailBody').value = info.body;
  syncDoneMailLinks();
  openModal('doneMailModal');
}

function openDoneMailModal(orderId) {
  const o = state.mgrOrders.find(x => x.id === orderId);
  if (!o) return;
  const info = buildDoneMailContent(o);
  activeDoneMailRecipient = info.to;

  document.getElementById('doneMailSummary').innerHTML = info.to
    ? `<strong>Người nhận:</strong> <code>${esc(info.to)}</code> • ${esc(o.studentName)} (${esc(o.studentId)})`
    : `<strong>Đơn chưa có Email khách</strong> (${esc(o.studentName)}).`;

  document.getElementById('doneMailSubject').value = info.subject;
  document.getElementById('doneMailBody').value = info.body;
  syncDoneMailLinks();
  openModal('doneMailModal');
}

function syncDoneMailLinks() {
  const subject = document.getElementById('doneMailSubject').value;
  const body = document.getElementById('doneMailBody').value;
  const links = buildComposeLinks(activeDoneMailRecipient, subject, body);
  document.getElementById('btnOpenGmailDone').href = links.gmailUrl;
  document.getElementById('btnOpenMailtoDone').href = links.mailtoUrl;
}

function copyDoneMailBody() {
  const subject = document.getElementById('doneMailSubject').value;
  const body = document.getElementById('doneMailBody').value;
  copyText(`Người nhận: ${activeDoneMailRecipient || '(Chưa có email)'}\nTiêu đề: ${subject}\n\n${body}`);
}

function showErrorMailBox(order, reason) {
  const sec = document.getElementById('errorMailSection');
  if (!sec || !order) return;
  const cleanReason = String(reason || '').trim() || '(Chưa nhập nội dung lỗi)';
  const info = buildErrorMailContent(order, cleanReason);
  lastErrorMailText = `Người nhận: ${info.to || '(Chưa có email)'}\nTiêu đề: ${info.subject}\n\n${info.body}`;

  const preview = document.getElementById('errorMailPreview');
  preview.innerHTML = info.to
    ? `<strong>Mail tới:</strong> <code>${esc(info.to)}</code>`
    : `<strong>Đơn chưa có Email khách</strong> — vẫn có thể bấm "Lưu &amp; Mở Gmail" để tự điền.`;

  document.getElementById('btnOpenGmailError').href = info.gmailUrl;
  document.getElementById('btnOpenMailtoError').href = info.mailtoUrl;
  sec.classList.remove('hidden');
}

function syncErrorMailPreview() {
  const id = document.getElementById('errorOrderId')?.value;
  const o = state.mgrOrders.find(x => x.id === id);
  if (!o) return;
  const reason = document.getElementById('errorReasonInput')?.value || '';
  showErrorMailBox(o, reason);
}

function copyErrorMailBody() {
  const reason = document.getElementById('errorReasonInput')?.value.trim();
  if (!reason) {
    showToast('Vui lòng nhập hoặc chọn nội dung báo lỗi trước!', 'error');
    document.getElementById('errorReasonInput')?.focus();
    return;
  }
  syncErrorMailPreview();
  if (!lastErrorMailText) return;
  copyText(lastErrorMailText);
}

function openErrorModal(orderId) {
  const o = state.mgrOrders.find(x => x.id === orderId);
  if (!o) return;
  document.getElementById('errorOrderId').value = o.id;
  document.getElementById('errorOrderSummary').innerHTML =
    `<strong>${esc(o.fileName)}</strong><br/>Khách: ${esc(o.studentName)} (${esc(o.studentId)}) • Lớp: ${esc(o.className)}${o.customerEmail ? ` • ${esc(o.customerEmail)}` : ''}`;
  document.getElementById('errorReasonInput').value = o.errorReason || '';
  showErrorMailBox(o, o.errorReason || '');
  openModal('errorModal');
}

function pickErrorReason(text) {
  document.getElementById('errorReasonInput').value = text;
  syncErrorMailPreview();
}

async function persistErrorReport(id, errorReason) {
  await apiFetch('/api/admin/orders/' + encodeURIComponent(id), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'error', errorReason })
  });
}

function handleErrorMailClick(e, channelLabel) {
  const id = document.getElementById('errorOrderId')?.value;
  const errorReason = document.getElementById('errorReasonInput')?.value.trim();
  if (!errorReason) {
    if (e) e.preventDefault();
    showToast('Vui lòng nhập hoặc chọn nội dung báo lỗi trước khi gửi mail!', 'error');
    document.getElementById('errorReasonInput')?.focus();
    return false;
  }
  syncErrorMailPreview();
  setTimeout(() => closeModal('errorModal'), 120);

  const existing = state.mgrOrders.find(x => x.id === id);
  const needsSave = !existing || existing.status !== 'error' || (existing.errorReason || '').trim() !== errorReason;
  if (needsSave && id) {
    persistErrorReport(id, errorReason)
      .then(() => {
        showToast(`Đã lưu báo lỗi & mở ${channelLabel} cho khách!`, 'success');
        return loadManagerDashboard();
      })
      .catch((err) => showToast(err.message, 'error'));
  }
  return true;
}

async function handleSaveErrorReport(e) {
  e.preventDefault();
  const id = document.getElementById('errorOrderId').value;
  const errorReason = document.getElementById('errorReasonInput').value.trim();
  if (!errorReason) return;

  try {
    await persistErrorReport(id, errorReason);
    closeModal('errorModal');
    showToast('Đã lưu báo lỗi!', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function deleteOrder(orderId) {
  if (!confirm('Bạn chắc chắn muốn xóa đơn in này?')) return;
  try {
    await apiFetch('/api/admin/orders/' + encodeURIComponent(orderId), { method: 'DELETE' });
    showToast('Đã xóa đơn.', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// BULK SELECTION
function toggleBulkRow(id, checked) {
  if (checked) state.bulkIds.add(id);
  else state.bulkIds.delete(id);
  updateBulkBar();
}

function toggleSelectAll(checked) {
  state.bulkIds.clear();
  if (checked) {
    for (const o of state.mgrOrders) {
      if (state.mgrSelectedClassId === 'all' || o.classId === state.mgrSelectedClassId) {
        state.bulkIds.add(o.id);
      }
    }
  }
  updateBulkBar();
  renderManagerOrders();
}

function clearBulkSelection() {
  state.bulkIds.clear();
  document.getElementById('chkSelectAll').checked = false;
  updateBulkBar();
  renderManagerOrders();
}

function updateBulkBar() {
  const bar = document.getElementById('bulkBar');
  document.getElementById('bulkCount').textContent = state.bulkIds.size;
  bar.classList.toggle('hidden', state.bulkIds.size === 0);
}

async function runBulkAction(action) {
  if (state.bulkIds.size === 0) return;
  const selectedIds = Array.from(state.bulkIds);
  try {
    const data = await apiFetch('/api/admin/orders/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ids: selectedIds })
    });
    clearBulkSelection();
    if (action === 'mark_done') {
      const baseMsg = data.skippedUnquoted > 0
        ? `Đã hoàn thành ${data.updated} đơn (bỏ qua ${data.skippedUnquoted} đơn chưa báo giá).`
        : `Đã đánh dấu hoàn thành ${data.updated} đơn!`;
      showAutoDoneMailToast(baseMsg, data.mailResult);
    } else if (data.skippedUnquoted > 0) {
      showToast(`Đã cập nhật ${data.updated} đơn (bỏ qua ${data.skippedUnquoted} đơn chưa báo giá).`, 'info');
    } else {
      showToast('Đã cập nhật hàng loạt thành công!', 'success');
    }
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// =========================================================
// CLASS MANAGEMENT
// =========================================================
function openCreateClassModal() {
  document.getElementById('classModalTitle').textContent = 'Thêm Lớp Mới';
  document.getElementById('classModalId').value = '';
  document.getElementById('classModalName').value = '';
  document.getElementById('classModalDesc').value = '';
  document.getElementById('classModalHint').classList.add('hidden');
  openModal('classModal');
}

function openRenameClassModal(clsId) {
  const cls = state.classes.find(c => c.id === clsId);
  if (!cls) return;
  document.getElementById('classModalTitle').textContent = 'Đổi Tên Lớp';
  document.getElementById('classModalId').value = cls.id;
  document.getElementById('classModalName').value = cls.name;
  document.getElementById('classModalDesc').value = cls.description || '';
  document.getElementById('classModalHint').classList.remove('hidden');
  openModal('classModal');
}

function renameSelectedClass() {
  if (state.mgrSelectedClassId !== 'all') openRenameClassModal(state.mgrSelectedClassId);
}

async function handleClassModalSubmit(e) {
  e.preventDefault();
  const id = document.getElementById('classModalId').value;
  const name = document.getElementById('classModalName').value.trim();
  const description = document.getElementById('classModalDesc').value.trim();
  if (!name) return;

  try {
    if (id) {
      const res = await apiFetch('/api/admin/classes/' + encodeURIComponent(id), {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description })
      });
      if (res.merged && res.cls) state.mgrSelectedClassId = res.cls.id;
      showToast(res.message || 'Đã đổi tên lớp!', 'success');
    } else {
      await apiFetch('/api/admin/classes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, description })
      });
      showToast('Đã tạo lớp mới!', 'success');
    }
    closeModal('classModal');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function deleteClass(clsId) {
  if (!confirm('Xóa lớp trống này?')) return;
  try {
    await apiFetch('/api/admin/classes/' + encodeURIComponent(clsId), { method: 'DELETE' });
    if (state.mgrSelectedClassId === clsId) state.mgrSelectedClassId = 'all';
    showToast('Đã xóa lớp.', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// =========================================================
// TEAM / SHARE QUYỀN QUẢN LÝ
// =========================================================
async function handleCreateInvite(e) {
  e.preventDefault();
  const label = document.getElementById('inviteLabel').value.trim() || 'Đồng quản lý';
  const role = document.getElementById('inviteRole').value;
  try {
    const data = await apiFetch('/api/admin/team/invite', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ label, role })
    });
    const url = window.location.origin + '/?invite=' + data.invite.token;
    document.getElementById('generatedInviteUrl').value = url;
    document.getElementById('generatedInviteBox').classList.remove('hidden');
    document.getElementById('inviteLabel').value = '';
    showToast('Đã tạo link share quyền quản lý!', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleCreateManager(e) {
  e.preventDefault();
  const name = document.getElementById('newMgrName').value.trim();
  const username = document.getElementById('newMgrUsername').value.trim();
  const password = document.getElementById('newMgrPassword').value;
  const role = document.getElementById('newMgrRole').value;

  try {
    await apiFetch('/api/admin/team/create', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, username, password, role })
    });
    document.getElementById('newMgrName').value = '';
    document.getElementById('newMgrUsername').value = '';
    document.getElementById('newMgrPassword').value = '';
    showToast(`Đã tạo tài khoản quản lý "${username}"!`, 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderTeamPanel() {
  const invEl = document.getElementById('invitesList');
  if (state.invites.length === 0) {
    invEl.innerHTML = '<div class="muted-text">Chưa có link mời nào.</div>';
  } else {
    invEl.innerHTML = state.invites.map(i => {
      const url = window.location.origin + '/?invite=' + i.token;
      const used = !!i.usedBy;
      return `
        <div class="list-item-box">
          <div>
            <div><strong>${esc(i.label)}</strong> <span class="badge ${used ? 'badge-gray' : 'badge-green'}">${used ? 'Đã dùng bởi @' + esc(i.usedBy) : 'Đang chờ nhận'}</span></div>
            <div class="muted-text">Tạo bởi ${esc(i.createdBy)} • ${formatTime(i.createdAt)}</div>
          </div>
          <div style="display:flex;gap:6px;">
            ${!used ? `<button class="btn btn-outline btn-xs" onclick="copyText('${esc(url)}')">Copy Link</button>` : ''}
            <button class="btn btn-danger-outline btn-xs" onclick="revokeInvite('${esc(i.token)}')">Xóa</button>
          </div>
        </div>
      `;
    }).join('');
  }

  const mgrEl = document.getElementById('managersList');
  mgrEl.innerHTML = state.managers.map(m => {
    const isSelf = state.session && m.id === state.session.managerId;
    const rate = m.commissionRate !== null && m.commissionRate !== undefined ? m.commissionRate : (state.settings.commissionRate ?? 30);
    const bankLabel = m.bankCode && m.bankAccountNo ? `${m.bankCode} · ${m.bankAccountNo}` : 'Chưa nhập STK';
    return `
      <div class="list-item-box">
        <div>
          <div>
            <strong>${esc(m.name)}</strong> (<code>@${esc(m.username)}</code>)
            <span class="badge ${m.role === 'owner' ? 'badge-purple' : 'badge-blue'}">${m.role === 'owner' ? 'Chủ xưởng' : 'Đồng quản lý'}</span>
            <span class="badge badge-amber">Hoa hồng ${rate}%</span>
            ${!m.active ? '<span class="badge badge-gray">Đã khóa</span>' : ''}
          </div>
          <div class="muted-text">STK nhận 30%: <code>${esc(bankLabel)}</code> • Tạo bởi: ${esc(m.createdBy || 'system')}</div>
        </div>
        <div style="display:flex;gap:6px;">
          <button class="btn btn-outline btn-xs" onclick="openManagerBankModal('${esc(m.id)}')">STK / %</button>
          ${!isSelf ? `
            <button class="btn btn-outline btn-xs" onclick="toggleManagerActive('${esc(m.id)}', ${!m.active})">${m.active ? 'Tạm khóa' : 'Mở khóa'}</button>
            <button class="btn btn-danger-outline btn-xs" onclick="deleteManager('${esc(m.id)}')">Thu hồi</button>
          ` : '<span class="muted-text">(Bạn)</span>'}
        </div>
      </div>
    `;
  }).join('');
}

async function revokeInvite(token) {
  try {
    await apiFetch('/api/admin/team/invites/' + encodeURIComponent(token), { method: 'DELETE' });
    showToast('Đã xóa link mời.');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function toggleManagerActive(id, active) {
  try {
    await apiFetch('/api/admin/team/' + encodeURIComponent(id), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ active })
    });
    showToast(active ? 'Đã mở khóa tài khoản!' : 'Đã tạm khóa tài khoản.');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function deleteManager(id) {
  if (!confirm('Thu hồi quyền và xóa tài khoản quản lý này?')) return;
  try {
    await apiFetch('/api/admin/team/' + encodeURIComponent(id), { method: 'DELETE' });
    showToast('Đã thu hồi quyền quản lý.');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// =========================================================
// SETTINGS: BANK QR, AUTO-PRICING & COMPANY INFO
// =========================================================
function populateSettingsForm() {
  const shareEl = document.getElementById('shareOriginUrl');
  if (shareEl) shareEl.value = window.location.origin;
  const box = document.getElementById('storageStatusBox');
  if (box) {
    box.textContent = state.cloudMode ? 'Supabase Cloud' : 'JSON local';
  }

  document.getElementById('setBankCode').value = state.settings.bankCode || '';
  document.getElementById('setBankAccountNo').value = state.settings.bankAccountNo || '';
  document.getElementById('setBankAccountName').value = state.settings.bankAccountName || '';
  document.getElementById('setPricePerGram').value = state.settings.pricePerGram ?? 1500;
  document.getElementById('setPricePerHour').value = state.settings.pricePerHour ?? 10000;
  document.getElementById('setBaseFee').value = state.settings.baseFee ?? 0;
  document.getElementById('setCommissionRate').value = state.settings.commissionRate ?? 30;

  const me = state.managers.find(m => state.session && m.id === state.session.managerId);
  if (me) {
    document.getElementById('myBankCode').value = me.bankCode || '';
    document.getElementById('myBankAccountNo').value = me.bankAccountNo || '';
    document.getElementById('myBankAccountName').value = me.bankAccountName || '';
  }
  validateMyBankForm();

  document.getElementById('setCompanyName').value = state.settings.companyName || '';
  document.getElementById('setAnnouncement').value = state.settings.announcement || '';
  document.getElementById('setMaterials').value = state.settings.defaultMaterials || '';
  renderWebhookSettingsUI();
  renderAutoMailSettingsUI();
  renderBackupSettingsUI();
}

function renderBackupSettingsUI() {
  const box = document.getElementById('backupStatusBox');
  if (!box) return;
  const meta = state.backupMeta || {};
  const lastLine = meta.lastBackupAt
    ? `Lần gần nhất: <strong>${esc(formatTime(meta.lastBackupAt))}</strong>${meta.summary ? ` (${esc(meta.summary)})` : ''}${meta.targetEmail ? ` → <code>${esc(meta.targetEmail)}</code>` : ''}.`
    : 'Chưa có lần sao lưu tự động nào được ghi nhận.';
  box.innerHTML = `${lastLine}<br/><span class="muted-text">Lịch tự động: mỗi ngày lúc 08:00 sáng gửi file <code>.json</code> về Gmail xưởng &amp; giữ Supabase hoạt động liên tục.</span>`;
}

async function downloadBackupJson() {
  try {
    const res = await fetch('/api/admin/backup/export', {
      cache: 'no-store',
      headers: { 'Authorization': 'Bearer ' + state.token }
    });
    if (!res.ok) {
      let msg = 'Không tải được file sao lưu.';
      try { const j = await res.json(); if (j && j.error) msg = j.error; } catch {}
      throw new Error(msg);
    }
    const blob = await res.blob();
    const today = new Date().toISOString().slice(0, 10);
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `print3d-backup-${today}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast('Đã tải file sao lưu JSON!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function sendBackupNow() {
  const btn = document.getElementById('btnSendBackupNow');
  const orig = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Đang sao lưu...';
  }
  try {
    const res = await apiFetch('/api/admin/backup/send-now', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    if (res.backupMeta) state.backupMeta = res.backupMeta;
    renderBackupSettingsUI();
    showToast(res.message || 'Đã gửi bản sao lưu về Gmail!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = orig;
    }
  }
}

async function restoreBackupFromFile() {
  const inp = document.getElementById('restoreBackupFileInput');
  const file = inp && inp.files ? inp.files[0] : null;
  if (!file) {
    showToast('Vui lòng chọn file backup (.json) trước!', 'error');
    return;
  }
  if (!confirm(`Khôi phục dữ liệu còn thiếu từ "${file.name}"? Các đơn hàng hiện có sẽ được giữ nguyên.`)) {
    return;
  }
  const btn = document.getElementById('btnRestoreBackup');
  const orig = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Đang khôi phục...';
  }
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const res = await apiFetch('/api/admin/backup/restore', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ backup: parsed })
    });
    inp.value = '';
    showToast(res.message || 'Khôi phục thành công!', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message || 'File backup không hợp lệ!', 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = orig;
    }
  }
}

function renderAutoMailSettingsUI() {
  const box = document.getElementById('mailConfigStatusBox');
  if (!box) return;
  const ms = state.mailStatus || {};
  if (ms.configured) {
    const label = ms.provider === 'gmail' ? 'Gmail App Password' : 'Resend';
    box.innerHTML = `<strong>Trạng thái:</strong> Đã bật gửi tự động (${esc(label)}: <code>${esc(ms.senderDisplay || ms.senderEmail)}</code>).`;
  } else {
    box.innerHTML = `<strong>Trạng thái:</strong> Chưa cấu hình <code>GMAIL_USER</code> &amp; <code>GMAIL_APP_PASSWORD</code> trên Vercel. Khi tích Đã in xong vẫn có thể dùng nút "Mail xong".`;
  }
}

async function testAutoEmail() {
  const btn = document.getElementById('btnTestAutoEmail');
  const to = (document.getElementById('testMailRecipient')?.value || '').trim();
  const orig = btn ? btn.textContent : '';
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Đang gửi...';
  }
  try {
    const res = await apiFetch('/api/admin/settings/test-email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(to ? { to } : {})
    });
    showToast(res.message || 'Đã gửi email thử thành công!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = orig;
    }
  }
}

function getFullWebhookUrl() {
  const sec = (state.settings && state.settings.webhookSecret) ? String(state.settings.webhookSecret).trim() : '';
  if (!sec) return '';
  return `${window.location.origin}/api/webhooks/bank-notify?secret=${encodeURIComponent(sec)}`;
}

function renderWebhookSettingsUI() {
  const inp = document.getElementById('setWebhookUrl');
  const copyBtn = document.getElementById('btnCopyWebhookUrl');
  if (!inp) return;
  const fullUrl = getFullWebhookUrl();
  inp.value = fullUrl;
  if (copyBtn) copyBtn.disabled = !fullUrl;
}

function copyWebhookUrl() {
  const fullUrl = getFullWebhookUrl();
  if (!fullUrl) {
    showToast('Vui lòng bấm "Tạo / Đổi Link Bảo Mật" trước!', 'error');
    return;
  }
  copyText(fullUrl);
}

async function generateWebhookSecret() {
  if (state.settings.webhookSecret && !confirm('Đổi link bảo mật mới sẽ làm link cũ trên MacroDroid ngừng hoạt động. Tiếp tục?')) {
    return;
  }
  try {
    const data = await apiFetch('/api/admin/settings/webhook-secret', { method: 'POST' });
    state.settings.webhookSecret = data.webhookSecret || '';
    renderWebhookSettingsUI();
    showToast('Đã tạo Link Webhook MacroDroid mới!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function testBankWebhook() {
  const fullUrl = getFullWebhookUrl();
  if (!fullUrl) {
    showToast('Vui lòng bấm "Tạo / Đổi Link Bảo Mật" trước!', 'error');
    return;
  }
  try {
    const res = await fetch(fullUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: 'VCB Digibank: Số dư TK +50,000 VND lúc 11:05:00' })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error((data && data.error) || 'Webhook phản hồi lỗi');
    }
    showToast('Kết nối Webhook OK! (Đã lọc bỏ giao dịch mẫu ngoài web đúng như thiết kế)', 'success');
  } catch (err) {
    showToast('Lỗi test Webhook: ' + err.message, 'error');
  }
}

function isBankInputValid(bankCode, accNo) {
  const cleanAcc = String(accNo || '').replace(/\s+/g, '');
  return Boolean(bankCode) && /^[A-Za-z0-9]{6,20}$/.test(cleanAcc);
}

function validateMyBankForm() {
  const bank = document.getElementById('myBankCode').value;
  const acc = document.getElementById('myBankAccountNo').value;
  const ok = isBankInputValid(bank, acc);
  const btn = document.getElementById('btnSaveMyBank');
  const hint = document.getElementById('myBankHint');
  if (btn) btn.disabled = !ok;
  if (hint) {
    hint.textContent = ok
      ? '✓ STK hợp lệ, bạn có thể bấm Lưu ngay.'
      : 'Hãy chọn ngân hàng và nhập đủ STK (6–20 ký tự, không dấu cách) để lưu.';
    hint.style.color = ok ? 'var(--ok)' : 'var(--ink-muted)';
  }
}

function validateMgrBankForm() {
  const bank = document.getElementById('mgrBankCode').value;
  const acc = document.getElementById('mgrBankAccNo').value;
  const ok = isBankInputValid(bank, acc);
  const btn = document.getElementById('btnSaveMgrBank');
  const hint = document.getElementById('mgrBankHint');
  if (btn) btn.disabled = !ok;
  if (hint) {
    hint.textContent = ok
      ? '✓ STK hợp lệ, bạn có thể bấm Lưu Thông Tin.'
      : 'Vui lòng chọn ngân hàng và nhập đầy đủ STK (6–20 ký tự, không dấu cách) trước khi lưu.';
    hint.style.color = ok ? 'var(--ok)' : 'var(--ink-muted)';
  }
}

async function handleSaveBankAndPricing(e) {
  e.preventDefault();
  try {
    const data = await apiFetch('/api/admin/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bankCode: document.getElementById('setBankCode').value,
        bankAccountNo: document.getElementById('setBankAccountNo').value.trim(),
        bankAccountName: document.getElementById('setBankAccountName').value.trim(),
        pricePerGram: Number(document.getElementById('setPricePerGram').value || 0),
        pricePerHour: Number(document.getElementById('setPricePerHour').value || 0),
        baseFee: Number(document.getElementById('setBaseFee').value || 0),
        commissionRate: Number(document.getElementById('setCommissionRate').value ?? 30)
      })
    });
    state.settings = { ...state.settings, ...(data.settings || {}) };
    showToast('Đã lưu tài khoản ngân hàng QR & bảng giá tự động!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleSaveMyBank(e) {
  e.preventDefault();
  if (!state.session) return;
  const bankCode = document.getElementById('myBankCode').value;
  const bankAccountNo = document.getElementById('myBankAccountNo').value.replace(/\s+/g, '').trim();
  if (!isBankInputValid(bankCode, bankAccountNo)) {
    showToast('Vui lòng chọn ngân hàng và nhập đúng STK (6–20 ký tự) trước khi lưu!', 'error');
    return;
  }
  try {
    await apiFetch('/api/admin/team/' + encodeURIComponent(state.session.managerId), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        bankCode,
        bankAccountNo,
        bankAccountName: document.getElementById('myBankAccountName').value.trim()
      })
    });
    showToast('Đã lưu STK nhận hoa hồng của bạn!', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// =========================================================
// COMMISSION 30% & PAYOUT QR LOGIC
// =========================================================
async function changeOrderAssignee(orderId, assignedToId) {
  try {
    await apiFetch('/api/admin/orders/' + encodeURIComponent(orderId), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assignedToId })
    });
    showToast('Đã cập nhật người phụ trách đơn!', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function toggleOrderCommissionPaid(orderId, newVal) {
  try {
    await apiFetch('/api/admin/orders/' + encodeURIComponent(orderId), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ commissionPaid: newVal })
    });
    showToast(newVal ? 'Đã đánh dấu trả hoa hồng 30%!' : 'Đã chuyển về chưa trả hoa hồng.', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function getOrderCommissionRate(order) {
  const defaultRate = Number(state.settings.commissionRate ?? 30);
  if (!order.assignedToId) return defaultRate;
  const mgr = state.managers.find(m => m.id === order.assignedToId);
  if (mgr && mgr.commissionRate !== null && mgr.commissionRate !== undefined) {
    return Number(mgr.commissionRate);
  }
  return defaultRate;
}

function matchesMonthFilter(iso, mode) {
  if (mode === 'all') return true;
  if (!iso) return false;
  const d = new Date(iso);
  if (isNaN(d.getTime())) return true;
  const now = new Date();
  if (mode === 'this_month') {
    return d.getFullYear() === now.getFullYear() && d.getMonth() === now.getMonth();
  }
  if (mode === 'last_month') {
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    return d.getFullYear() === prev.getFullYear() && d.getMonth() === prev.getMonth();
  }
  return true;
}

function renderCommissionPanel() {
  const filterSel = document.getElementById('commFilterManager');
  if (!filterSel) return;
  const prevVal = filterSel.value || 'all';
  filterSel.innerHTML = '<option value="all">Tất cả quản lý</option>' +
    state.managers.map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('') +
    '<option value="unassigned">Chưa gán phụ trách</option>';
  if ([...filterSel.options].some(op => op.value === prevVal)) filterSel.value = prevVal;

  const monthMode = document.getElementById('commMonthFilter').value;
  const mgrFilter = filterSel.value;
  const paidFilter = document.getElementById('commPaidFilter').value;
  const defaultRate = Number(state.settings.commissionRate ?? 30);

  document.getElementById('commMgrPctLabel').textContent = defaultRate + '%';
  document.getElementById('commShopPctLabel').textContent = (100 - defaultRate) + '%';

  // Completed orders with quotePrice > 0 (so co-managers can see both paid & awaiting-payment orders)
  const completedWithPrice = state.mgrOrders.filter(o =>
    o.isPrinted && Number(o.quotePrice || 0) > 0 && matchesMonthFilter(o.createdAt, monthMode)
  );
  // Eligible for commission payout: printed AND customer paid
  const eligibleAll = completedWithPrice.filter(o => o.isPaid);

  let sumRev = 0;
  let sumMgrComm = 0;
  let sumUnpaid = 0;

  const perMgr = {};
  for (const m of state.managers) {
    perMgr[m.id] = {
      mgr: m,
      rate: m.commissionRate !== null && m.commissionRate !== undefined ? Number(m.commissionRate) : defaultRate,
      count: 0,
      rev: 0,
      commTotal: 0,
      commUnpaid: 0,
      commPaid: 0,
      unpaidIds: []
    };
  }

  for (const o of eligibleAll) {
    const price = Number(o.quotePrice || 0);
    const rate = getOrderCommissionRate(o);
    const comm = Math.round(price * rate / 100);
    sumRev += price;
    sumMgrComm += comm;
    if (!o.commissionPaid) sumUnpaid += comm;

    if (o.assignedToId && perMgr[o.assignedToId]) {
      const bucket = perMgr[o.assignedToId];
      bucket.count++;
      bucket.rev += price;
      bucket.commTotal += comm;
      if (o.commissionPaid) {
        bucket.commPaid += comm;
      } else {
        bucket.commUnpaid += comm;
        bucket.unpaidIds.push(o.id);
      }
    }
  }

  document.getElementById('commTotalRev').textContent = sumRev.toLocaleString('vi-VN') + ' đ';
  document.getElementById('commShopShare').textContent = (sumRev - sumMgrComm).toLocaleString('vi-VN') + ' đ';
  document.getElementById('commMgrTotal').textContent = sumMgrComm.toLocaleString('vi-VN') + ' đ';
  document.getElementById('commUnpaidTotal').textContent = sumUnpaid.toLocaleString('vi-VN') + ' đ';

  // Render per-manager cards
  const ownerView = isOwnerSession();
  const cardsEl = document.getElementById('commManagersSummary');
  cardsEl.innerHTML = Object.values(perMgr).map(b => {
    const m = b.mgr;
    const isSelf = state.session && m.id === state.session.managerId;
    const hasBank = Boolean(m.bankCode && m.bankAccountNo);
    const canEditBank = ownerView || isSelf;
    return `
      <div class="comm-mgr-card">
        <div class="comm-mgr-head">
          <div>
            <div><strong>${esc(m.name)}</strong> <span class="badge ${m.role === 'owner' ? 'badge-purple' : 'badge-blue'}">${m.role === 'owner' ? 'Chủ xưởng' : 'Quản lý'}</span></div>
            <div class="muted-text mono-text">Mức chia: ${b.rate}% · ${hasBank ? esc(m.bankCode + ' ' + m.bankAccountNo) : 'Chưa có STK'}</div>
          </div>
          ${canEditBank ? `<button type="button" class="btn btn-outline btn-xs" onclick="openManagerBankModal('${esc(m.id)}')">${ownerView ? '✏️ STK / %' : '✏️ Nhập STK'}</button>` : ''}
        </div>
        <div class="comm-metrics">
          <div>
            <span class="muted-text">Đơn hợp lệ (${b.count})</span>
            <strong>${b.rev.toLocaleString('vi-VN')} đ</strong>
          </div>
          <div>
            <span class="muted-text">Tổng hoa hồng (${b.rate}%)</span>
            <strong>${b.commTotal.toLocaleString('vi-VN')} đ</strong>
          </div>
          <div>
            <span class="muted-text">Chưa trả (Cần CK)</span>
            <strong style="color:var(--danger);">${b.commUnpaid.toLocaleString('vi-VN')} đ</strong>
          </div>
          <div>
            <span class="muted-text">Đã quyết toán</span>
            <strong style="color:var(--ok);">${b.commPaid.toLocaleString('vi-VN')} đ</strong>
          </div>
        </div>
        <div class="comm-actions">
          ${b.commUnpaid > 0 && (ownerView || isSelf) ? `
            <button type="button" class="btn btn-primary btn-xs" onclick="openCommissionPayoutModal('${esc(m.id)}', '${esc(b.unpaidIds.join(','))}', ${b.commUnpaid})">
              ${ownerView ? `QR Trả ${b.commUnpaid.toLocaleString('vi-VN')}đ` : `QR Nhận ${b.commUnpaid.toLocaleString('vi-VN')}đ`}
            </button>
          ` : (b.commUnpaid > 0 ? `<span class="badge badge-amber">Chờ Chủ xưởng CK ${b.commUnpaid.toLocaleString('vi-VN')}đ</span>` : `<span class="badge badge-green">Đã quyết toán hết</span>`)}
        </div>
      </div>
    `;
  }).join('');

  // Render breakdown table
  const filteredRows = completedWithPrice.filter(o => {
    if (mgrFilter === 'unassigned' && o.assignedToId) return false;
    else if (mgrFilter !== 'all' && mgrFilter !== 'unassigned' && o.assignedToId !== mgrFilter) return false;
    if (paidFilter === 'unpaid' && (!o.isPaid || o.commissionPaid)) return false;
    if (paidFilter === 'paid' && (!o.isPaid || !o.commissionPaid)) return false;
    if (paidFilter === 'waiting_customer' && o.isPaid) return false;
    return true;
  });

  const tbody = document.getElementById('commOrdersTbody');
  if (filteredRows.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6"><div class="empty-state">Chưa có đơn nào đã hoàn thành in và có báo giá trong mục này.</div></td></tr>';
    return;
  }

  tbody.innerHTML = filteredRows.map(o => {
    const price = Number(o.quotePrice || 0);
    const rate = getOrderCommissionRate(o);
    const comm = Math.round(price * rate / 100);
    const shop = price - comm;
    const isSelfOrder = state.session && o.assignedToId === state.session.managerId;
    const canViewOrderQr = o.isPaid && !o.commissionPaid && o.assignedToId && (ownerView || isSelfOrder);

    return `
      <tr class="${o.commissionPaid ? 'row-done' : ''}">
        <td>
          <div><strong>${esc(o.fileName)}</strong></div>
          <div class="muted-text">${esc(o.studentName)} (${esc(o.studentId)}) • ${esc(o.className)}</div>
          <div style="margin-top:4px;display:flex;gap:4px;flex-wrap:wrap;">
            <span class="badge badge-green">Đã hoàn thành</span>
            ${o.isPaid
              ? (o.paymentMethod === 'cash'
                ? '<span class="badge badge-green">Tiền mặt</span>'
                : '<span class="badge badge-blue">Chuyển khoản</span>')
              : '<span class="badge badge-amber">Chờ khách TT</span>'}
          </div>
        </td>
        <td>
          ${o.assignedToName ? `<strong>${esc(o.assignedToName)}</strong> <span class="badge badge-amber">${rate}%</span>` : '<span class="badge badge-red">Chưa gán</span>'}
        </td>
        <td class="mono-text"><strong>${price.toLocaleString('vi-VN')} đ</strong></td>
        <td class="mono-text">${shop.toLocaleString('vi-VN')} đ</td>
        <td class="mono-text" style="color:var(--accent-text);"><strong>${comm.toLocaleString('vi-VN')} đ</strong></td>
        <td>
          <div style="display:flex;flex-direction:column;gap:5px;align-items:flex-start;">
            ${!o.isPaid ? '<span class="badge badge-gray">Chờ khách TT</span>' : (
              ownerView ? `
                <button type="button" class="done-toggle-btn ${o.commissionPaid ? 'checked' : ''}" onclick="toggleOrderCommissionPaid('${esc(o.id)}', ${!o.commissionPaid})">
                  ${o.commissionPaid ? 'Đã trả ' + rate + '%' : 'Đánh dấu đã trả'}
                </button>
              ` : `
                <span class="badge ${o.commissionPaid ? 'badge-green' : 'badge-amber'}">${o.commissionPaid ? 'Đã nhận ' + rate + '%' : 'Chờ chuyển'}</span>
              `
            )}
            ${canViewOrderQr ? `
              <button type="button" class="btn btn-primary btn-xs" onclick="openCommissionPayoutModal('${esc(o.assignedToId)}', '${esc(o.id)}', ${comm})">
                QR ${comm.toLocaleString('vi-VN')}đ
              </button>
            ` : ''}
          </div>
        </td>
      </tr>
    `;
  }).join('');
}

function openManagerBankModal(mgrId) {
  const m = state.managers.find(x => x.id === mgrId);
  if (!m) return;
  const ownerView = isOwnerSession();
  const isSelf = state.session && m.id === state.session.managerId;
  if (!ownerView && !isSelf) {
    showToast('Bạn chỉ có quyền cập nhật STK của chính mình.', 'error');
    return;
  }

  document.getElementById('mgrBankTargetId').value = m.id;
  document.getElementById('mgrBankModalTitle').textContent = ownerView ? ('STK & Hoa Hồng: ' + m.name) : ('Cập Nhật STK Nhận Hoa Hồng: ' + m.name);
  document.getElementById('mgrBankCode').value = m.bankCode || '';
  document.getElementById('mgrBankAccNo').value = m.bankAccountNo || '';
  document.getElementById('mgrBankAccName').value = m.bankAccountName || '';

  const rateGroup = document.getElementById('mgrCommRateGroup');
  const rateReadonly = document.getElementById('mgrCommRateReadonly');
  const effectiveRate = (m.commissionRate !== null && m.commissionRate !== undefined) ? m.commissionRate : (state.settings.commissionRate ?? 30);

  if (ownerView) {
    rateGroup.classList.remove('hidden');
    rateReadonly.classList.add('hidden');
    document.getElementById('mgrCommRateInput').value = (m.commissionRate !== null && m.commissionRate !== undefined) ? m.commissionRate : '';
  } else {
    rateGroup.classList.add('hidden');
    rateReadonly.classList.remove('hidden');
    rateReadonly.innerHTML = `Mức chia hoa hồng của bạn: <strong>${effectiveRate}%</strong> (chỉ Chủ xưởng mới có quyền thay đổi).`;
  }

  validateMgrBankForm();
  openModal('mgrBankModal');
}

async function handleSaveMgrBank(e) {
  e.preventDefault();
  const id = document.getElementById('mgrBankTargetId').value;
  const bankCode = document.getElementById('mgrBankCode').value;
  const bankAccountNo = document.getElementById('mgrBankAccNo').value.replace(/\s+/g, '').trim();

  if (!isBankInputValid(bankCode, bankAccountNo)) {
    showToast('Vui lòng chọn ngân hàng và nhập đầy đủ STK (6–20 ký tự) trước khi lưu!', 'error');
    return;
  }

  const payload = {
    bankCode,
    bankAccountNo,
    bankAccountName: document.getElementById('mgrBankAccName').value.trim()
  };

  if (isOwnerSession()) {
    const rateVal = document.getElementById('mgrCommRateInput').value;
    payload.commissionRate = rateVal === '' ? null : Number(rateVal);
  }

  try {
    await apiFetch('/api/admin/team/' + encodeURIComponent(id), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    closeModal('mgrBankModal');
    showToast('Đã lưu thông tin STK thành công!', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function openCommissionPayoutModal(mgrId, idsCsv, amount) {
  stopCommPayoutPolling();
  const m = state.managers.find(x => x.id === mgrId);
  if (!m) return;
  const box = document.getElementById('commPayoutContent');
  const orderIds = idsCsv ? idsCsv.split(',').filter(Boolean) : [];
  const rounded = Math.round(Number(amount || 0));
  const rate = (m.commissionRate !== null && m.commissionRate !== undefined) ? Number(m.commissionRate) : Number(state.settings.commissionRate ?? 30);
  const ownerView = isOwnerSession();

  if (!m.bankCode || !m.bankAccountNo) {
    box.innerHTML = `
      <div class="info-callout" style="text-align:left;">
        <strong>${esc(m.name)}</strong> chưa nhập số tài khoản ngân hàng.<br/>
        Tổng hoa hồng (${rate}%) cần trả: <strong>${rounded.toLocaleString('vi-VN')} đ</strong> (${orderIds.length} đơn).<br/><br/>
        ${(ownerView || (state.session && m.id === state.session.managerId)) ? `
          <button type="button" class="btn btn-primary btn-sm" onclick="closeModal('commPayoutModal'); openManagerBankModal('${esc(m.id)}')">Nhập STK cho ${esc(m.name)} ngay</button>
        ` : ''}
      </div>
    `;
    openModal('commPayoutModal');
    return;
  }

  const cashCount = orderIds.filter(oid => {
    const ord = state.mgrOrders.find(x => x.id === oid);
    return ord && ord.paymentMethod === 'cash';
  }).length;
  const addInfo = (orderIds.length === 1 ? `HH ${m.username} ${orderIds[0]}` : `HOA HONG ${rate} ${m.username}`).replace(/[^a-zA-Z0-9 _-]/g, '');
  const qrUrl = `https://img.vietqr.io/image/${encodeURIComponent(m.bankCode)}-${encodeURIComponent(m.bankAccountNo)}-compact2.png?amount=${rounded}&addInfo=${encodeURIComponent(addInfo)}&accountName=${encodeURIComponent(m.bankAccountName || '')}`;
  const bankLabel = BANK_NAMES[m.bankCode] || m.bankCode;

  box.innerHTML = `
    <img class="qr-img" src="${qrUrl}" alt="QR Trả Hoa Hồng VietQR" />
    <div class="muted-text">Quét để chuyển tổng hoa hồng ${rate}% (${orderIds.length} đơn) cho <strong>${esc(m.name)}</strong></div>
    ${cashCount > 0 ? `<div class="info-callout" style="width:100%;text-align:left;">Bao gồm <strong>${cashCount} đơn khách trả tiền mặt</strong> — vẫn tạo QR chuyển ${rate}% hoa hồng.</div>` : ''}
    <div class="qr-details">
      <div class="qr-detail-row"><span>Ngân hàng:</span><strong>${esc(bankLabel)}</strong></div>
      <div class="qr-detail-row"><span>Số tài khoản:</span><span><strong>${esc(m.bankAccountNo)}</strong> <button type="button" class="btn btn-outline btn-xs" onclick="copyText('${esc(m.bankAccountNo)}')">Copy</button></span></div>
      ${m.bankAccountName ? `<div class="qr-detail-row"><span>Chủ tài khoản:</span><strong>${esc(m.bankAccountName)}</strong></div>` : ''}
      <div class="qr-detail-row"><span>Số tiền (${rate}%):</span><strong style="color:var(--danger);font-size:15px;">${rounded.toLocaleString('vi-VN')} đ</strong></div>
      <div class="qr-detail-row"><span>Nội dung CK:</span><code>${esc(addInfo)}</code></div>
    </div>
    ${renderWaitStatusHtml('Đang tự động kiểm tra chuyển khoản quyết toán mỗi 3 giây...')}
    ${ownerView ? `
      <button type="button" class="btn btn-success btn-lg" style="width:100%;" onclick="settleCommissionOrders('${esc(m.id)}', '${esc(idsCsv)}')">
        Xác Nhận Thủ Công (Quyết Toán ${orderIds.length} Đơn)
      </button>
    ` : `
      <div class="info-callout" style="width:100%;text-align:left;">
        Đưa mã QR này cho <strong>Chủ xưởng</strong> quét để chuyển khoản đúng ${rounded.toLocaleString('vi-VN')} đ hoa hồng cho bạn.
      </div>
    `}
  `;
  openModal('commPayoutModal');
  startCommPayoutPolling(m, orderIds, rounded);
}

function startCommPayoutPolling(mgr, orderIds, amount) {
  const key = `${mgr.id}:${orderIds.join(',')}`;
  commActiveKey = key;
  let checking = false;
  commPollTimer = setInterval(async () => {
    const modalEl = document.getElementById('commPayoutModal');
    if (commActiveKey !== key || !modalEl || modalEl.classList.contains('hidden')) {
      stopCommPayoutPolling();
      return;
    }
    if (checking || !state.token) return;
    checking = true;
    try {
      const params = new URLSearchParams({ managerId: mgr.id });
      if (orderIds.length > 0) params.set('orderIds', orderIds.join(','));
      const res = await fetch('/api/admin/commission/status?' + params.toString(), {
        cache: 'no-store',
        headers: { Authorization: 'Bearer ' + state.token }
      });
      if (!res.ok) return;
      const data = await res.json();
      if (commActiveKey !== key) return;
      if (data && data.settled) {
        showCommPayoutSuccess(mgr, orderIds, amount);
      }
    } catch (_) {
      // Ignore transient network errors while polling
    } finally {
      checking = false;
    }
  }, 3000);
}

function showCommPayoutSuccess(mgr, orderIds, amount) {
  if (commPollTimer) {
    clearInterval(commPollTimer);
    commPollTimer = null;
  }
  const box = document.getElementById('commPayoutContent');
  if (!box) return;
  box.innerHTML = renderSuccessStageHtml({
    title: 'Đã quyết toán hoa hồng thành công!',
    descHtml: `Hệ thống đã tự động xác nhận chuyển khoản hoa hồng cho <strong>${esc(mgr.name)}</strong> (${orderIds.length} đơn).`,
    metaLabelHtml: `Người nhận: <code>${esc(mgr.username)}</code>`,
    metaAmount: Math.round(Number(amount || 0)),
    btnText: 'Về bảng Hoa hồng ngay',
    onClickExpr: 'finishCommSuccessReturn()'
  });
  if (commSuccessTimer) clearTimeout(commSuccessTimer);
  commSuccessTimer = setTimeout(() => {
    finishCommSuccessReturn();
  }, 2400);
}

async function finishCommSuccessReturn() {
  closeModal('commPayoutModal');
  showToast('Đã tự động tích quyết toán hoa hồng thành công!', 'success');
  await loadManagerDashboard();
}

async function settleCommissionOrders(mgrId, idsCsv) {
  stopCommPayoutPolling();
  const orderIds = idsCsv ? idsCsv.split(',').filter(Boolean) : [];
  try {
    await apiFetch('/api/admin/commission/settle', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ managerId: mgrId, orderIds })
    });
    closeModal('commPayoutModal');
    showToast('Đã quyết toán hoa hồng thành công!', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleSaveSettings(e) {
  e.preventDefault();
  try {
    const data = await apiFetch('/api/admin/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        companyName: document.getElementById('setCompanyName').value.trim(),
        announcement: document.getElementById('setAnnouncement').value.trim(),
        defaultMaterials: document.getElementById('setMaterials').value.trim()
      })
    });
    state.settings = { ...state.settings, ...(data.settings || {}) };
    applySettingsUI();
    showToast('Đã lưu cài đặt công ty!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function handleChangePassword(e) {
  e.preventDefault();
  const oldPassword = document.getElementById('oldPass').value;
  const newPassword = document.getElementById('newPass').value;
  try {
    await apiFetch('/api/auth/change-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ oldPassword, newPassword })
    });
    document.getElementById('oldPass').value = '';
    document.getElementById('newPass').value = '';
    showToast('Đã đổi mật khẩu thành công!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

// =========================================================
// TỔNG THU & TỔNG CHI (FINANCE LEDGER)
// =========================================================
function computeFinanceSnapshot() {
  const paidOrders = (state.mgrOrders || []).filter(o => o.isPaid && o.quotePrice && Number(o.quotePrice) > 0);
  let grossTotal = 0;
  let transferNetIncome = 0;
  let cashNetIncome = 0;
  let totalCommission = 0;
  let paidCommission = 0;

  const enrichedPaid = paidOrders.map(o => {
    const price = Number(o.quotePrice || 0);
    const rate = o.assignedToId ? getOrderCommissionRate(o) : 0;
    const comm = o.assignedToId ? Math.round(price * rate / 100) : 0;
    const shopNet = Math.max(0, price - comm);
    grossTotal += price;
    totalCommission += comm;
    if (o.paymentMethod === 'cash') cashNetIncome += shopNet;
    else transferNetIncome += shopNet;
    if (o.commissionPaid) paidCommission += comm;
    return { o, price, rate, comm, shopNet };
  });

  const totalIncome = transferNetIncome + cashNetIncome;
  const totalExpense = (state.expenses || []).reduce((acc, ex) => acc + Number(ex.amount || 0), 0);
  const openingBalance = Number(state.settings.openingBalance || 0);
  const webNet = totalIncome - totalExpense;
  const netBalance = openingBalance + webNet;

  return {
    enrichedPaid,
    grossTotal,
    transferNetIncome,
    cashNetIncome,
    totalIncome,
    totalExpense,
    totalCommission,
    paidCommission,
    openingBalance,
    webNet,
    netBalance
  };
}

function renderFinancePanel() {
  const incEl = document.getElementById('finTotalIncome');
  if (!incEl) return;

  const ownerView = isOwnerSession();
  const {
    enrichedPaid,
    grossTotal,
    transferNetIncome,
    cashNetIncome,
    totalIncome,
    totalExpense,
    totalCommission,
    paidCommission,
    openingBalance,
    webNet,
    netBalance
  } = computeFinanceSnapshot();

  incEl.textContent = totalIncome.toLocaleString('vi-VN') + ' đ';
  const splitEl = document.getElementById('finIncomeSplit');
  if (splitEl) {
    splitEl.textContent = `Gốc: ${grossTotal.toLocaleString('vi-VN')} đ · CK: ${transferNetIncome.toLocaleString('vi-VN')} đ · Mặt: ${cashNetIncome.toLocaleString('vi-VN')} đ`;
  }
  document.getElementById('finTotalExpense').textContent = totalExpense.toLocaleString('vi-VN') + ' đ';
  const netEl = document.getElementById('finNetBalance');
  netEl.textContent = netBalance.toLocaleString('vi-VN') + ' đ';
  netEl.style.color = netBalance >= 0 ? 'var(--ok)' : 'var(--danger)';
  const openingNoteEl = document.getElementById('finOpeningNote');
  if (openingNoteEl) {
    openingNoteEl.textContent = `Trước khi lập web: ${openingBalance >= 0 ? '+' : ''}${openingBalance.toLocaleString('vi-VN')} đ · Trên web: ${webNet >= 0 ? '+' : ''}${webNet.toLocaleString('vi-VN')} đ`;
  }
  const editOpeningBtn = document.getElementById('btnEditOpeningBalance');
  if (editOpeningBtn) {
    editOpeningBtn.classList.toggle('hidden', !ownerView);
  }
  document.getElementById('finPaidCommission').textContent = totalCommission.toLocaleString('vi-VN') + ' đ';
  const commNoteEl = document.getElementById('finCommNote');
  if (commNoteEl) {
    commNoteEl.textContent = `Đã trả: ${paidCommission.toLocaleString('vi-VN')} đ · Chờ: ${Math.max(0, totalCommission - paidCommission).toLocaleString('vi-VN')} đ`;
  }

  const expTbody = document.getElementById('expensesTbody');
  if (!state.expenses || state.expenses.length === 0) {
    expTbody.innerHTML = `<tr><td colspan="${ownerView ? 3 : 2}"><div class="empty-state">Chưa có khoản chi nào được ghi nhận.</div></td></tr>`;
  } else {
    expTbody.innerHTML = state.expenses.map(ex => `
      <tr>
        <td>
          <div><strong>${esc(ex.title)}</strong></div>
          <div class="muted-text">${ex.note ? esc(ex.note) + ' • ' : ''}${formatTime(ex.createdAt)}${ex.createdBy ? ' • ' + esc(ex.createdBy) : ''}</div>
        </td>
        <td class="mono-text" style="color:var(--danger);font-weight:600;">−${Number(ex.amount || 0).toLocaleString('vi-VN')} đ</td>
        ${ownerView ? `<td><button type="button" class="btn btn-danger-outline btn-xs" onclick="deleteExpense('${esc(ex.id)}')">Xóa</button></td>` : ''}
      </tr>
    `).join('');
  }

  const incTbody = document.getElementById('incomeOrdersTbody');
  if (enrichedPaid.length === 0) {
    incTbody.innerHTML = '<tr><td colspan="3"><div class="empty-state">Chưa có đơn nào được tích Đã thanh toán.</div></td></tr>';
  } else {
    incTbody.innerHTML = enrichedPaid.map(({ o, price, rate, comm, shopNet }) => `
      <tr>
        <td>
          <div><strong>${esc(o.fileName)}</strong></div>
          <div class="muted-text">${esc(o.studentName)} (${esc(o.studentId)}) • ${esc(o.className)}</div>
        </td>
        <td>
          ${o.paymentMethod === 'cash'
            ? '<span class="badge badge-green">Tiền mặt</span>'
            : '<span class="badge badge-blue">Chuyển khoản</span>'}
        </td>
        <td>
          <div class="mono-text" style="color:var(--ok);font-weight:600;">+${shopNet.toLocaleString('vi-VN')} đ</div>
          <div class="muted-text" style="font-size:11.5px;">${o.assignedToId ? `Gốc ${price.toLocaleString('vi-VN')}đ − HH ${comm.toLocaleString('vi-VN')}đ (${rate}%)` : `Gốc ${price.toLocaleString('vi-VN')}đ · Chưa gán QL (0% HH)`}</div>
        </td>
      </tr>
    `).join('');
  }
}

async function handleAddExpense(e) {
  e.preventDefault();
  const title = document.getElementById('expTitle').value.trim();
  const amount = Number(document.getElementById('expAmount').value);
  const note = document.getElementById('expNote').value.trim();
  if (!title || Number.isNaN(amount) || amount <= 0) {
    showToast('Vui lòng nhập tên khoản chi và số tiền hợp lệ!', 'error');
    return;
  }
  try {
    await apiFetch('/api/admin/expenses', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title, amount, note })
    });
    document.getElementById('expTitle').value = '';
    document.getElementById('expAmount').value = '';
    document.getElementById('expNote').value = '';
    showToast('Đã thêm khoản chi!', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function deleteExpense(id) {
  if (!confirm('Xóa khoản chi này?')) return;
  try {
    await apiFetch('/api/admin/expenses/' + encodeURIComponent(id), { method: 'DELETE' });
    showToast('Đã xóa khoản chi.', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function openOpeningBalanceModal() {
  const { webNet, openingBalance } = computeFinanceSnapshot();
  document.getElementById('inpOpeningBalance').value = openingBalance;
  document.getElementById('inpRealBankNow').value = openingBalance + webNet;
  document.getElementById('openingBalanceFormulaInfo').innerHTML =
    `Số liệu phát sinh trên web (Thu sau HH − Chi): <strong>${webNet.toLocaleString('vi-VN')} đ</strong>.<br/>` +
    `Quỹ thực tế hiển thị sẽ bằng: <strong>Trước khi lập web + (${webNet.toLocaleString('vi-VN')} đ)</strong>.`;
  openModal('openingBalanceModal');
}

function calcOpeningFromRealBank() {
  const realVal = Number(document.getElementById('inpRealBankNow').value);
  if (Number.isNaN(realVal)) {
    showToast('Vui lòng nhập số tiền thực tế hiện có!', 'error');
    return;
  }
  const { webNet } = computeFinanceSnapshot();
  document.getElementById('inpOpeningBalance').value = Math.round(realVal - webNet);
}

async function handleSaveOpeningBalance(e) {
  e.preventDefault();
  const val = Number(document.getElementById('inpOpeningBalance').value);
  if (Number.isNaN(val)) {
    showToast('Số dư không hợp lệ!', 'error');
    return;
  }
  try {
    await apiFetch('/api/admin/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ openingBalance: Math.round(val) })
    });
    closeModal('openingBalanceModal');
    showToast('Đã cập nhật số dư trước khi lập web!', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}
