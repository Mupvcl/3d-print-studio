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

function paidTimestampMs(o) {
  const t = o ? Date.parse(o.paidAt || o.updatedAt || o.createdAt || '') : 0;
  return Number.isNaN(t) ? 0 : t;
}

function buildClassQueueMap(orders) {
  const indexMap = new Map();
  const waiting = [];
  (orders || []).forEach((o, idx) => {
    indexMap.set(o.id, idx);
    if (!isOrderActiveInQueue(o)) return;
    waiting.push(o);
  });

  waiting.sort((a, b) => {
    const aPaid = Boolean(a.isPaid);
    const bPaid = Boolean(b.isPaid);
    if (aPaid !== bPaid) return aPaid ? -1 : 1;
    const diff = aPaid ? (paidTimestampMs(a) - paidTimestampMs(b)) : (orderTimestampMs(a) - orderTimestampMs(b));
    if (diff !== 0) return diff;
    // Preserve earliest creation when rows arrive newest-first from API
    return (indexMap.get(b.id) || 0) - (indexMap.get(a.id) || 0);
  });

  const queueMap = new Map();
  waiting.forEach((o, i) => {
    queueMap.set(o.id, { rank: i + 1, total: waiting.length, isPaid: Boolean(o.isPaid) });
  });
  return queueMap;
}

function sortOrdersByQueueMode(list, mode) {
  if (mode === 'newest') {
    return [...list].sort((a, b) => orderTimestampMs(b) - orderTimestampMs(a));
  }
  if (mode === 'oldest_all') {
    return [...list].sort((a, b) => orderTimestampMs(a) - orderTimestampMs(b));
  }
  if (mode === 'fifo_time') {
    const tierTime = (o) => {
      if (isOrderActiveInQueue(o)) return 0;
      if (o.status === 'on_bed' || o.status === 'printing') return 1;
      if (o.status === 'error') return 2;
      return 3;
    };
    return [...list].sort((a, b) => {
      const ta = tierTime(a);
      const tb = tierTime(b);
      if (ta !== tb) return ta - tb;
      if (ta <= 2) return orderTimestampMs(a) - orderTimestampMs(b);
      return orderTimestampMs(b) - orderTimestampMs(a);
    });
  }

  // Default ('fifo_paid'): Paid waiting orders at top sorted by paidAt ASC (earliest payment first!),
  // then in-progress, then unpaid waiting orders by createdAt ASC, then error, then completed.
  const tierPaid = (o) => {
    if (isOrderActiveInQueue(o) && o.isPaid) return 0;
    if (o.status === 'on_bed' || o.status === 'printing') return 1;
    if (isOrderActiveInQueue(o) && !o.isPaid) return 2;
    if (o.status === 'error') return 3;
    return 4;
  };
  return [...list].sort((a, b) => {
    const ta = tierPaid(a);
    const tb = tierPaid(b);
    if (ta !== tb) return ta - tb;
    if (ta === 0) return paidTimestampMs(a) - paidTimestampMs(b);
    if (ta === 1) return (Boolean(a.isPaid) !== Boolean(b.isPaid)) ? (a.isPaid ? -1 : 1) : (paidTimestampMs(a) - paidTimestampMs(b));
    if (ta === 2 || ta === 3) return orderTimestampMs(a) - orderTimestampMs(b);
    return orderTimestampMs(b) - orderTimestampMs(a);
  });
}

function getOrderQueueInfo(o, fallbackQueueMap) {
  if (o && typeof o.queueRank === 'number' && o.queueRank > 0) {
    return { rank: o.queueRank, total: o.queueTotal || o.queueRank, isPaid: Boolean(o.queuePaid || o.isPaid) };
  }
  return fallbackQueueMap ? fallbackQueueMap.get(o.id) : null;
}

function renderCustomerOrders(animate = true) {
  const statusEl = document.getElementById('custStatusFilter');
  const statusF = statusEl ? statusEl.value : 'all';
  const sortEl = document.getElementById('custSortOrder');
  const sortMode = sortEl ? sortEl.value : 'fifo_paid';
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

  const sorted = sortOrdersByQueueMode(filtered, sortMode);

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
            ${qInfo ? `<span class="queue-badge ${qInfo.isPaid ? 'is-top' : ''}" title="${qInfo.isPaid ? 'Đã thanh toán — ưu tiên lên đầu theo thứ tự chuyển tiền' : 'Chờ thanh toán — thanh toán QR để tự động lên đầu hàng chờ'}">${qInfo.isPaid ? `Ưu tiên in #${qInfo.rank}/${qInfo.total} • Đã TT` : `Chờ TT • #${qInfo.rank}/${qInfo.total}`}</span>` : ''}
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
    <div class="qr-warn-note">Lưu ý: Nên quét QR bằng <strong>App Ngân hàng</strong> và giữ nguyên nội dung chuyển khoản (tránh chuyển qua ví ZaloPay/ShopeePay nếu app tự đổi nội dung làm mất mã đơn).</div>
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
    <div class="qr-warn-note">Lưu ý: Nên quét QR bằng <strong>App Ngân hàng</strong> và giữ nguyên nội dung chuyển khoản (tránh chuyển qua ví ZaloPay/ShopeePay nếu app tự đổi nội dung làm mất mã đơn).</div>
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

const TOY_SAMPLES = [
  {
    src: '/images/toy-1.jpg',
    title: 'Mô hình Chibi Bình An',
    material: 'Resin',
    desc: 'In Resin độ phân giải cao, hoàn thiện bề mặt nhám mịn và sơn màu chuẩn mô hình sưu tầm (Collectible Figurine).'
  },
  {
    src: '/images/toy-2.jpg',
    title: 'Mô hình Chibi Hoa Huệ',
    material: 'Resin',
    desc: 'Tượng mô hình ngồi phong cách blind-box, sắc nét từng lọn tóc và cánh hoa nhỏ.'
  },
  {
    src: '/images/toy-3.jpg',
    title: 'Mô hình Lão Sư Quy Đảo',
    material: 'Resin',
    desc: 'Nhiều chi tiết mảnh như gọng kính, quạt xếp, vòng tay và mai rùa tách khối rõ ràng.'
  },
  {
    src: '/images/toy-4.jpg',
    title: 'Mô hình Khủng Long Tạp Dề',
    material: 'PLA',
    desc: 'Phù hợp in cả Resin lẫn nhựa PLA màu pastel, hoàn thiện mịn như đồ chơi trưng bày bàn làm việc.'
  }
];

function openToyPreviewModal(index) {
  const item = TOY_SAMPLES[index];
  if (!item) return;
  const img = document.getElementById('toyPreviewImg');
  const titleEl = document.getElementById('toyPreviewTitle');
  const descEl = document.getElementById('toyPreviewDesc');
  const btn = document.getElementById('btnUseToyMaterial');
  if (titleEl) titleEl.textContent = item.title;
  if (img) {
    img.src = item.src;
    img.alt = item.title;
  }
  if (descEl) descEl.textContent = item.desc;
  if (btn) {
    btn.textContent = `Đặt in bằng chất liệu ${item.material}`;
    btn.onclick = () => applyToySampleToOrder(item.material);
  }
  openModal('toyPreviewModal');
}

function applyToySampleToOrder(material) {
  closeModal('toyPreviewModal');
  const matSelect = document.getElementById('inpMaterial');
  if (matSelect) {
    const hasOpt = Array.from(matSelect.options).some((o) => o.value === material);
    if (hasOpt) matSelect.value = material;
  }
  const nameInp = document.getElementById('inpStudentName');
  if (nameInp && typeof nameInp.scrollIntoView === 'function') {
    nameInp.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => nameInp.focus(), 200);
  }
  showToast(`Đã chọn chất liệu ${material} — dán link Drive mô hình của bạn để đặt in!`, 'success');
}

