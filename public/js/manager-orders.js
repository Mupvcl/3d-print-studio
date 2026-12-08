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

function getRoleDisplayLabel(role) {
  const norm = normalizeClientRole(role);
  if (norm === 'owner') return 'Quản lý';
  if (norm === 'technician') return 'Kỹ thuật';
  return 'Kế toán';
}

function getRoleBadgeClass(role) {
  const norm = normalizeClientRole(role);
  if (norm === 'owner') return 'badge-purple';
  if (norm === 'technician') return 'badge-blue';
  return 'badge-amber';
}

function isOwnerSession() {
  return Boolean(state.session && normalizeClientRole(state.session.role) === 'owner');
}

function isAccountantSession() {
  return Boolean(state.session && normalizeClientRole(state.session.role) === 'accountant');
}

function isTechnicianSession() {
  return Boolean(state.session && normalizeClientRole(state.session.role) === 'technician');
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
  const isOwner = isOwnerSession();
  const isTech = isTechnicianSession();
  const isAccountant = isAccountantSession();

  document.getElementById('mgrRoleBadge').textContent = getRoleDisplayLabel(state.session.role);
  document.getElementById('mgrRoleBadge').className = 'role-badge';
  document.getElementById('mgrUsernameLine').textContent = '@' + state.session.username;

  // Enforce role-based UI visibility
  document.getElementById('subtabCommission')?.classList.remove('hidden');
  document.getElementById('subtabFinance')?.classList.toggle('hidden', !isOwner);
  document.getElementById('subtabTeam').classList.toggle('hidden', !isOwner);
  document.getElementById('btnAddClass')?.classList.toggle('hidden', !isOwner);
  document.getElementById('btnRenameCurrentClass')?.classList.toggle('hidden', !isOwner);
  document.getElementById('settingsQuickBar')?.classList.toggle('hidden', !isOwner);
  document.getElementById('myBankSection')?.classList.remove('hidden');
  document.getElementById('ownerBankPricingSection')?.classList.toggle('hidden', !isOwner);
  document.getElementById('ownerCompanySection')?.classList.toggle('hidden', !isOwner);
  document.getElementById('ownerExpenseFormWrap')?.classList.toggle('hidden', !isOwner);
  document.getElementById('managerExpenseNotice')?.classList.toggle('hidden', isOwner);
  document.getElementById('finExpenseActCol')?.classList.toggle('hidden', !isOwner);
  document.getElementById('btnExportOrdersCsv')?.classList.toggle('hidden', !isOwner);
  document.getElementById('btnExportFinanceCsv')?.classList.toggle('hidden', !isOwner);
  document.getElementById('finExportMonth')?.classList.toggle('hidden', !isOwner);
  document.getElementById('spoolFormWrap')?.classList.toggle('hidden', !isOwner);
  document.getElementById('finSpoolActCol')?.classList.toggle('hidden', !isOwner);
  document.getElementById('bulkAssignWrap')?.classList.toggle('hidden', !isOwner);
  document.getElementById('techOrderTabs')?.classList.toggle('hidden', !isTech);

  const noticeEl = document.getElementById('roleWorkflowNotice');
  if (noticeEl) {
    if (isAccountant) {
      noticeEl.innerHTML = '<strong>Vai trò Kế toán (10%):</strong> Xem/tải file để tính tiền &amp; bấm <strong>Báo giá (gửi QR)</strong> hoặc <strong>Báo lỗi file</strong>. Chỉ <strong>Quản lý</strong> mới được tích đã thanh toán.';
      noticeEl.classList.remove('hidden');
    } else if (isTech) {
      if (state.techTab === 'estimate') {
        noticeEl.innerHTML = '<strong>Tab Ước Lượng (Chưa CK):</strong> Khách chưa chuyển khoản — chỉ xem thông số để ước lượng tải máy, chưa thể đưa lên bàn in.';
      } else {
        noticeEl.innerHTML = '<strong>Vai trò Kỹ thuật (10%):</strong> Tiếp nhận đơn <strong>Đã chuyển khoản</strong> theo thứ tự ưu tiên để đưa lên bàn in, theo dõi in &amp; đánh dấu hoàn thành (hoặc Báo lỗi nếu file hỏng khi slice).';
      }
      noticeEl.classList.remove('hidden');
    } else {
      noticeEl.classList.add('hidden');
    }
  }

  document.querySelectorAll('#bulkBar > button').forEach(btn => {
    const onClk = btn.getAttribute('onclick') || '';
    if (onClk.includes('clearBulkSelection')) return;
    if (isAccountant || (isTech && state.techTab === 'estimate')) {
      btn.classList.add('hidden');
    } else if (onClk.includes('mark_paid') || onClk.includes('settle_commission')) {
      btn.classList.toggle('hidden', !isOwner);
    } else {
      btn.classList.remove('hidden');
    }
  });
  if (!isOwner && (state.mgrSubtab === 'team' || state.mgrSubtab === 'finance')) {
    switchManagerSubtab('orders');
  }
}

function switchTechOrderTab(tab) {
  state.techTab = tab === 'estimate' ? 'estimate' : 'paid';
  state.bulkIds.clear();
  updateBulkBar();
  showManagerDashboardUI();
  renderManagerClassSidebar();
  renderManagerOrders();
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
        `${data.createdBy} đã mời bạn tham gia "${data.companyName}" với vai trò ${getRoleDisplayLabel(data.role)}.`;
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
async function loadManagerDashboard(animate = false, silent = false) {
  if (!state.session) return;
  try {
    const query = state.includeArchived ? '?includeArchived=1' : '';
    const data = await apiFetch('/api/admin/dashboard' + query);
    state.session = data.session;
    state.settings = { ...state.settings, ...(data.settings || {}) };
    state.classes = data.classes || [];
    state.mgrOrders = data.orders || [];
    state.archivedCount = Number(data.archivedCount || 0);
    state.managers = data.managers || [];
    state.invites = data.invites || [];
    state.expenses = data.expenses || [];
    state.spools = data.spools || [];
    state.webhookLogs = data.webhookLogs || [];
    state.auditLogs = data.auditLogs || [];
    state.cloudMode = Boolean(data.cloudMode);
    state.cronProtected = Boolean(data.cronProtected);
    state.mailStatus = data.mailStatus || { configured: false, provider: 'none', senderDisplay: '' };
    state.backupMeta = data.backupMeta || { lastBackupAt: '', targetEmail: '', summary: '' };

    const archBtn = document.getElementById('btnToggleArchivedOrders');
    if (archBtn) {
      if (state.includeArchived) {
        archBtn.classList.remove('hidden');
        archBtn.textContent = 'Chỉ xem 90 ngày gần nhất';
      } else if (state.archivedCount > 0) {
        archBtn.classList.remove('hidden');
        archBtn.textContent = `Hiện thêm ${state.archivedCount} đơn cũ (>90 ngày)`;
      } else {
        archBtn.classList.add('hidden');
      }
    }

    showManagerDashboardUI();
    renderManagerStats();
    renderManagerClassSidebar();
    renderManagerOrders();
    renderCommissionPanel();
    renderFinancePanel();
    if (typeof renderSpoolsPanel === 'function') renderSpoolsPanel();
    renderTeamPanel();
    applySettingsUI();
    if (typeof renderSystemLogsPanel === 'function') renderSystemLogsPanel();
    if (animate) animateManagerEntrance();
    else if (hasGsap()) setTimeout(() => ScrollTrigger.refresh(), 40);
  } catch (err) {
    if (!silent) showToast(err.message, 'error');
  }
}

async function toggleArchivedOrders() {
  state.includeArchived = !state.includeArchived;
  await loadManagerDashboard();
}

async function exportCsv(scope = 'orders', monthSelectId = '') {
  try {
    const monthVal = monthSelectId ? (document.getElementById(monthSelectId)?.value || '') : '';
    const qs = new URLSearchParams({ scope });
    if (monthVal) qs.set('month', monthVal);
    const res = await fetch('/api/admin/export/csv?' + qs.toString(), {
      cache: 'no-store',
      headers: { 'Authorization': 'Bearer ' + state.token }
    });
    if (!res.ok) {
      let msg = 'Không xuất được file CSV.';
      try { const j = await res.json(); if (j && j.error) msg = j.error; } catch {}
      throw new Error(msg);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const suffix = monthVal || new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `${scope === 'finance' ? 'thu-chi-xuong-in' : 'don-in-3d'}-${suffix}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    showToast(`Đã xuất file Excel (${scope === 'finance' ? 'Thu & Chi' : 'Đơn hàng'}${monthVal ? ' tháng ' + monthVal : ''})!`, 'success');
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

function getVisibleRoleOrders() {
  const all = state.mgrOrders || [];
  if (isTechnicianSession()) {
    return state.techTab === 'estimate'
      ? all.filter(o => !o.isPaid)
      : all.filter(o => Boolean(o.isPaid));
  }
  return all;
}

function renderManagerClassSidebar() {
  const listEl = document.getElementById('mgrClassList');
  const roleOrders = getVisibleRoleOrders();
  const totalCount = roleOrders.length;
  const totalDone = roleOrders.filter(o => o.isPrinted).length;
  const ownerOnly = isOwnerSession();

  if (isTechnicianSession()) {
    const paidCnt = (state.mgrOrders || []).filter(o => Boolean(o.isPaid)).length;
    const estCnt = (state.mgrOrders || []).filter(o => !o.isPaid).length;
    const paidBadge = document.getElementById('techPaidCount');
    const estBadge = document.getElementById('techEstimateCount');
    if (paidBadge) paidBadge.textContent = paidCnt;
    if (estBadge) estBadge.textContent = estCnt;
    document.getElementById('techTabPaidBtn')?.classList.toggle('active', state.techTab !== 'estimate');
    document.getElementById('techTabEstimateBtn')?.classList.toggle('active', state.techTab === 'estimate');
  }

  let html = `
    <div class="mgr-class-item ${state.mgrSelectedClassId === 'all' ? 'active' : ''}" onclick="selectManagerClass('all')">
      <div>
        <div class="mgr-class-name">Tất cả các lớp</div>
        <div class="mgr-class-meta">${totalCount} đơn • ${totalDone} xong</div>
      </div>
    </div>
  `;

  for (const c of state.classes) {
    const clsOrders = roleOrders.filter(o => o.classId === c.id);
    if (!ownerOnly && clsOrders.length === 0) continue;
    const doneCnt = clsOrders.filter(o => o.isPrinted).length;
    html += `
      <div class="mgr-class-item ${state.mgrSelectedClassId === c.id ? 'active' : ''}" onclick="selectManagerClass('${esc(c.id)}')">
        <div style="min-width:0;flex:1;">
          <div class="mgr-class-name">${esc(c.name)}</div>
          <div class="mgr-class-meta">${clsOrders.length} đơn • ${doneCnt} xong</div>
        </div>
        ${ownerOnly ? `
          <div class="mgr-class-actions" onclick="event.stopPropagation()">
            <button class="btn btn-outline btn-xs" title="Đổi tên lớp" onclick="openRenameClassModal('${esc(c.id)}')">Sửa</button>
            ${clsOrders.length === 0 ? `<button class="btn btn-danger-outline btn-xs" title="Xóa lớp trống" onclick="deleteClass('${esc(c.id)}')">Xóa</button>` : ''}
          </div>
        ` : ''}
      </div>
    `;
  }
  listEl.innerHTML = html;

  const currentCls = state.classes.find(c => c.id === state.mgrSelectedClassId);
  const headingSuffix = isTechnicianSession()
    ? (state.techTab === 'estimate' ? ' (Ước lượng - Chưa TT)' : ' (Đã CK - Chờ & Đang in)')
    : '';
  document.getElementById('currentClassHeading').textContent = (currentCls ? ('Lớp: ' + currentCls.name) : 'Tất cả các lớp') + headingSuffix;
  document.getElementById('btnRenameCurrentClass').classList.toggle('hidden', !currentCls || !ownerOnly);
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
  const sortMode = sortEl ? sortEl.value : 'fifo_paid';
  const tbody = document.getElementById('mgrOrdersTbody');

  const roleOrders = getVisibleRoleOrders();
  const queueMap = buildClassQueueMap(state.mgrOrders);
  const singleClassView = state.mgrSelectedClassId !== 'all';

  const filtered = roleOrders.filter(o => {
    if (singleClassView && o.classId !== state.mgrSelectedClassId) return false;
    if (statusF === 'paid_waiting') {
      if (!o.isPaid || o.isPrinted || o.status === 'done' || o.status === 'delivered' || o.status === 'error') return false;
    } else if (statusF === 'unquoted') {
      if (o.quotePrice !== null && o.quotePrice !== undefined) return false;
    } else if (statusF === 'unpaid') {
      if (o.isPaid) return false;
    } else if (statusF !== 'all' && o.status !== statusF) {
      return false;
    }
    if (q) {
      const hay = `${o.studentName} ${o.studentId} ${o.className} ${o.fileName}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (filtered.length === 0) {
    const emptyMsg = isTechnicianSession() && state.techTab === 'paid'
      ? 'Chưa có đơn nào đã chuyển khoản cần in.'
      : (isTechnicianSession() && state.techTab === 'estimate'
        ? 'Chưa có đơn nào đang chờ thanh toán để ước lượng.'
        : 'Không có đơn in nào trong mục này.');
    tbody.innerHTML = `<tr><td colspan="7"><div class="empty-state">${emptyMsg}</div></td></tr>`;
    return;
  }

  const sorted = sortOrdersByQueueMode(filtered, sortMode);

  const classOptions = (selectedId) => state.classes.map(c =>
    `<option value="${esc(c.id)}" ${c.id === selectedId ? 'selected' : ''}>${esc(c.name)}</option>`
  ).join('');

  const mgrOptions = (selectedMgrId, filterFn = null, emptyLabel = 'Chưa gán') => {
    let opts = `<option value="">${emptyLabel}</option>`;
    for (const m of state.managers) {
      if (m.active === false && m.id !== selectedMgrId) continue;
      if (filterFn && !filterFn(m) && m.id !== selectedMgrId) continue;
      opts += `<option value="${esc(m.id)}" ${m.id === selectedMgrId ? 'selected' : ''}>${esc(m.name)}</option>`;
    }
    return opts;
  };

  const bulkAssignSel = document.getElementById('bulkAssigneeSelect');
  if (bulkAssignSel) {
    const curBulkVal = bulkAssignSel.value;
    bulkAssignSel.innerHTML = mgrOptions(curBulkVal, null, 'Chưa gán kỹ thuật');
  }

  const isOwner = isOwnerSession();
  const isAccountant = isAccountantSession();
  const isTech = isTechnicianSession();
  const isTechEstimate = isTech && state.techTab === 'estimate';
  const myId = state.session ? state.session.managerId : '';

  tbody.innerHTML = sorted.map(o => {
    const checked = state.bulkIds.has(o.id) ? 'checked' : '';
    const isErr = o.status === 'error';
    const hasQuote = o.quotePrice !== null && o.quotePrice !== undefined && o.quotePrice !== '';
    const qInfo = queueMap.get(o.id);
    const isLegacy = o.commissionModel === 'legacy_30';
    const canQuoteThis = isOwner || (isAccountant && !o.isPaid && !o.isPrinted && (!o.quotedById || o.quotedById === myId));
    const canPrintThis = isOwner || (isTech && o.isPaid && (!o.assignedToId || o.assignedToId === myId));
    const canReportErr = isOwner || isAccountant || (isTech && o.isPaid && (!o.assignedToId || o.assignedToId === myId));
    const canSelectRow = isOwner || (isTech && o.isPaid && (!o.assignedToId || o.assignedToId === myId));

    return `
      <tr class="${isErr ? 'row-error' : (o.isPrinted ? 'row-done' : '')}">
        <td>
          ${canSelectRow ? `<input type="checkbox" ${checked} onchange="toggleBulkRow('${esc(o.id)}', this.checked)" />` : ''}
        </td>
        <td>
          <div><strong>${esc(o.studentName)}</strong></div>
          <div class="muted-text">MSSV: <code>${esc(o.studentId)}</code></div>
          ${o.customerEmail ? `<div class="muted-text mono-text" style="font-size:11.5px;">${esc(o.customerEmail)}</div>` : ''}
          <div style="margin-top:4px;">
            ${!isOwner ? `<span class="badge badge-gray">${esc(o.className)}</span>` : `
              <select class="status-mini-select" title="Chuyển lớp" onchange="changeOrderClass('${esc(o.id)}', this.value)">
                ${classOptions(o.classId)}
              </select>
            `}
          </div>
        </td>
        <td class="col-file-drive">
          <div>
            ${qInfo ? `<span class="queue-badge ${qInfo.isPaid ? 'is-top' : ''}" title="${qInfo.isPaid ? `Đã thanh toán (${formatTime(o.paidAt || o.updatedAt)}) — ưu tiên in #${qInfo.rank}/${qInfo.total}` : `Chưa thanh toán — xếp sau đơn đã TT (${qInfo.rank}/${qInfo.total})`}">${qInfo.isPaid ? `Ưu tiên in #${qInfo.rank} • Đã TT` : `Chờ TT #${qInfo.rank}`}${!singleClassView && o.className ? ' • ' + esc(o.className) : ''}</span> ` : ''}
            <strong>${esc(o.fileName)}</strong>
            ${o.resubmitCount > 0 ? `<span class="badge badge-blue">Gửi lại lần ${o.resubmitCount}</span>` : ''}
            ${isLegacy ? '<span class="badge badge-gray" title="Đơn cũ giữ nguyên 30% trước khi đổi quy trình">Đơn cũ 30%</span>' : ''}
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
          ${canQuoteThis ? `
            <div class="inline-quote-wrap">
              <input type="number" class="inline-price-input" id="price_${esc(o.id)}" value="${o.quotePrice !== null && o.quotePrice !== undefined ? o.quotePrice : ''}" placeholder="Giá VNĐ" min="0" step="1000" />
              <button type="button" class="btn btn-outline btn-xs" title="Lưu giá nhanh &amp; gửi mail QR" onclick="saveInlinePrice('${esc(o.id)}', this)">Lưu</button>
              <button type="button" class="btn btn-primary btn-xs" title="Tính tiền theo gram/giờ" onclick="openQuoteModal('${esc(o.id)}')">Tính</button>
            </div>
          ` : `
            <div class="mono-text" style="font-weight:600;">${hasQuote ? Number(o.quotePrice).toLocaleString('vi-VN') + ' đ' : '<span class="muted-text">Chưa báo giá</span>'}</div>
          `}
          ${(o.weightGrams || o.printHours) ? `<div class="muted-text" style="margin-top:3px;">${o.weightGrams || 0}g • ${o.printHours || 0}h</div>` : ''}
          ${o.quoteNote ? `<div class="muted-text" style="margin-top:2px;">${esc(o.quoteNote)}</div>` : ''}
        </td>
        <td>
          <div style="display:flex;flex-direction:column;gap:5px;align-items:flex-start;">
            ${canPrintThis ? `
              <button type="button" class="done-toggle-btn ${o.isPrinted ? 'checked' : ''}" ${(!hasQuote && !o.isPrinted) ? 'style="opacity:0.65;" title="Cần báo giá trước khi tích đã in xong"' : ''} onclick="togglePrinted('${esc(o.id)}', ${!o.isPrinted})">
                ${o.isPrinted ? 'Đã in xong' : (hasQuote ? 'Đánh dấu đã in' : 'Báo giá trước')}
              </button>
            ` : statusBadgeHtml(o)}

            ${isOwner ? `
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

            ${canPrintThis ? `
              <select class="status-mini-select" onchange="changeOrderStatus('${esc(o.id)}', this.value)">
                <option value="pending" ${o.status === 'pending' ? 'selected' : ''}>Chờ xử lý</option>
                <option value="on_bed" ${o.status === 'on_bed' ? 'selected' : ''}>Đã đưa lên bàn in</option>
                <option value="error" ${o.status === 'error' ? 'selected' : ''}>File lỗi</option>
                <option value="printing" ${o.status === 'printing' ? 'selected' : ''}>Đang in</option>
                <option value="done" ${o.status === 'done' ? 'selected' : ''}>Đã in xong</option>
                <option value="delivered" ${o.status === 'delivered' ? 'selected' : ''}>Đã giao khách</option>
              </select>
            ` : ''}

            ${isOwner ? `
              <div style="display:flex;flex-direction:column;gap:3px;width:100%;font-size:11.5px;">
                ${!isLegacy ? `
                  <select class="status-mini-select" title="Kế toán báo giá (10%)" onchange="changeOrderRoleMember('${esc(o.id)}', 'quotedById', this.value)">
                    ${mgrOptions(o.quotedById, null, 'Kế toán: Chưa')}
                  </select>
                ` : ''}
                <select class="status-mini-select" title="${isLegacy ? 'Người phụ trách (Đơn cũ 30%)' : 'Kỹ thuật in (10%)'}" onchange="changeOrderAssignee('${esc(o.id)}', this.value)">
                  ${mgrOptions(o.assignedToId, null, isLegacy ? 'Phụ trách: Chưa' : 'Kỹ thuật: Chưa')}
                </select>
                ${!isLegacy ? `
                  <select class="status-mini-select" title="Quản lý đơn (10%)" onchange="changeOrderRoleMember('${esc(o.id)}', 'managerId', this.value)">
                    ${mgrOptions(o.managerId, m => normalizeClientRole(m.role) === 'owner', 'Quản lý: Chưa')}
                  </select>
                ` : ''}
              </div>
            ` : `
              <div class="muted-text" style="font-size:11.5px;display:flex;flex-direction:column;gap:2px;">
                ${!isLegacy && o.quotedBy ? `<span>Báo giá: <strong>${esc(o.quotedBy)}</strong></span>` : ''}
                <span>Kỹ thuật: <strong>${esc(o.assignedToName || 'Chưa nhận')}</strong></span>
                ${!isLegacy && o.managerName ? `<span>Quản lý: <strong>${esc(o.managerName)}</strong></span>` : ''}
              </div>
            `}
          </div>
        </td>
        <td class="col-actions">
          ${isTechEstimate ? `<span class="muted-text" style="font-size:11.5px;">Chờ khách CK</span>` : `
            <div style="display:flex;flex-direction:column;gap:5px;">
              ${canReportErr ? `<button type="button" class="btn btn-outline btn-xs" onclick="openErrorModal('${esc(o.id)}')">Báo lỗi</button>` : ''}
              ${(canReportErr && isErr) ? `<button type="button" class="btn btn-primary btn-xs" onclick="openErrorModal('${esc(o.id)}')">Mail lỗi</button>` : ''}
              ${((isOwner || isTech) && (o.isPrinted || o.status === 'done' || o.status === 'delivered')) ? `<button type="button" class="btn btn-success btn-xs" onclick="openDoneMailModal('${esc(o.id)}')">Mail xong</button>` : ''}
              ${isOwner ? `<button type="button" class="btn btn-danger-outline btn-xs" onclick="deleteOrder('${esc(o.id)}')">Xóa</button>` : ''}
            </div>
          `}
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

function showAutoDoneMailToast(baseText, mailResult, filamentDeductions = []) {
  let spoolNote = '';
  if (Array.isArray(filamentDeductions) && filamentDeductions.length > 0) {
    const totalDeducted = filamentDeductions.reduce((s, d) => s + Number(d.deductedGrams || 0), 0);
    if (totalDeducted > 0) spoolNote = ` · Đã trừ ${totalDeducted}g kho nhựa`;
  }
  const fullBase = baseText + spoolNote;
  if (!mailResult) {
    showToast(fullBase, 'success');
    return;
  }
  if (mailResult.sent > 0) {
    const extra = mailResult.failed > 0 ? ` (${mailResult.failed} mail lỗi)` : '';
    const countLabel = mailResult.sent > 1 ? `${mailResult.sent} email` : 'email';
    showToast(`${fullBase} Đã tự động gửi ${countLabel} cho khách!${extra}`, mailResult.failed > 0 ? 'info' : 'success');
    return;
  }
  if (mailResult.notConfigured) {
    showToast(`${fullBase} (Chưa cài Gmail tự động trên Vercel, có thể dùng nút Mail xong.)`, 'info');
    return;
  }
  if (mailResult.failed > 0) {
    showToast(`${fullBase} Nhưng gửi mail tự động lỗi — hãy dùng nút "Mail xong" để gửi tay.`, 'error');
    return;
  }
  if (mailResult.skippedNoEmail > 0) {
    showToast(`${fullBase} (Đơn chưa có email khách.)`, 'info');
    return;
  }
  showToast(fullBase, 'success');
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
      showAutoDoneMailToast('Đã tích hoàn thành in!', res.mailResult, res.filamentDeductions);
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
      showAutoDoneMailToast('Đã cập nhật Đã in xong!', res.mailResult, res.filamentDeductions);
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

function showAutoQuoteMailToast(baseText, quoteMailResult) {
  if (!quoteMailResult) {
    showToast(baseText, 'success');
    return;
  }
  if (quoteMailResult.sent > 0) {
    showToast(`${baseText} Đã tự động gửi mail báo giá + link QR cho khách!`, 'success');
    return;
  }
  if (quoteMailResult.notConfigured) {
    showToast(`${baseText} (Chưa bật Gmail tự động trên Vercel.)`, 'info');
    return;
  }
  if (quoteMailResult.skippedNoEmail > 0) {
    showToast(`${baseText} (Đơn chưa có email khách.)`, 'info');
    return;
  }
  if (quoteMailResult.failed > 0) {
    showToast(`${baseText} Nhưng gửi mail báo giá lỗi${quoteMailResult.lastError ? ': ' + quoteMailResult.lastError : '.'}`, 'error');
    return;
  }
  showToast(baseText, 'success');
}

async function saveInlinePrice(orderId, btnEl = null) {
  const val = document.getElementById('price_' + orderId).value.trim();
  const parsedPrice = val === '' ? null : Number(val);
  const sendQuoteMail = parsedPrice !== null && !Number.isNaN(parsedPrice) && parsedPrice > 0;
  const origText = btnEl ? btnEl.textContent : '';
  if (btnEl) {
    btnEl.disabled = true;
    btnEl.textContent = '...';
  }
  try {
    const res = await apiFetch('/api/admin/orders/' + encodeURIComponent(orderId), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        quotePrice: parsedPrice,
        sendQuoteMail
      })
    });
    showAutoQuoteMailToast('Đã lưu báo giá cho khách!', res && res.quoteMailResult);
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (btnEl) {
      btnEl.disabled = false;
      btnEl.textContent = origText || 'Lưu';
    }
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

  const qMailBox = document.getElementById('quoteAutoMailBox');
  const qChk = document.getElementById('quoteAutoSendChk');
  const hasCustEmail = Boolean(o.customerEmail && String(o.customerEmail).trim());
  const mailConfigured = Boolean(state.mailStatus && state.mailStatus.configured);
  if (qChk) {
    qChk.disabled = !hasCustEmail || !mailConfigured || Boolean(o.isPaid);
    qChk.checked = hasCustEmail && mailConfigured && !o.isPaid;
  }
  if (qMailBox) {
    if (o.isPaid) {
      qMailBox.innerHTML = 'Đơn này <strong>đã thanh toán</strong> — không cần gửi lại mail nhắc QR.';
    } else if (!hasCustEmail) {
      qMailBox.innerHTML = 'Đơn chưa có email khách — khách sẽ xem báo giá trực tiếp khi tra cứu theo MSSV.';
    } else if (!mailConfigured) {
      qMailBox.innerHTML = 'Chưa bật gửi Gmail tự động trên Vercel.';
    } else {
      qMailBox.innerHTML = `<strong>Tự động gửi mail báo giá:</strong> Sẽ gửi kèm link mở thẳng mã QR thanh toán tới <code>${esc(o.customerEmail)}</code>.`;
    }
  }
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
  const qChk = document.getElementById('quoteAutoSendChk');
  const sendQuoteMail = Boolean(qChk && qChk.checked && !qChk.disabled);
  const btn = document.getElementById('btnSaveQuoteModal');
  if (btn) {
    btn.disabled = true;
    btn.textContent = sendQuoteMail ? 'Đang lưu & gửi mail...' : 'Đang lưu...';
  }

  try {
    const res = await apiFetch('/api/admin/orders/' + encodeURIComponent(id), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        weightGrams: gVal === '' ? null : Number(gVal),
        printHours: hVal === '' ? null : Number(hVal),
        quotePrice: priceVal === '' ? null : Number(priceVal),
        quoteNote: noteVal,
        skipQuoteMail: !sendQuoteMail,
        sendQuoteMail
      })
    });
    document.getElementById('quoteNoteInput').dataset.auto = '';
    closeModal('quoteModal');
    showAutoQuoteMailToast('Đã tính và lưu báo giá!', res && res.quoteMailResult);
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = 'Lưu Báo Giá';
    }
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

function syncErrorSubmitButtonLabel() {
  const chk = document.getElementById('errorAutoSendChk');
  const btn = document.getElementById('btnSubmitErrorReport');
  if (!btn) return;
  const shouldSend = Boolean(chk && chk.checked && !chk.disabled);
  btn.textContent = shouldSend ? 'Lưu & Gửi Mail Báo Lỗi' : 'Lưu Báo Lỗi';
}

function openErrorModal(orderId) {
  const o = state.mgrOrders.find(x => x.id === orderId);
  if (!o) return;
  document.getElementById('errorOrderId').value = o.id;
  document.getElementById('errorOrderSummary').innerHTML =
    `<strong>${esc(o.fileName)}</strong><br/>Khách: ${esc(o.studentName)} (${esc(o.studentId)}) • Lớp: ${esc(o.className)}${o.customerEmail ? ` • ${esc(o.customerEmail)}` : ''}`;
  document.getElementById('errorReasonInput').value = o.errorReason || '';

  const mailBox = document.getElementById('errorAutoMailBox');
  const chk = document.getElementById('errorAutoSendChk');
  const hasCustomerEmail = Boolean(o.customerEmail && String(o.customerEmail).trim());
  const mailConfigured = Boolean(state.mailStatus && state.mailStatus.configured);

  if (chk) {
    chk.disabled = !hasCustomerEmail || !mailConfigured;
    chk.checked = hasCustomerEmail && mailConfigured;
  }
  if (mailBox) {
    if (!hasCustomerEmail) {
      mailBox.innerHTML = '<strong>Email khách:</strong> Đơn này chưa có địa chỉ email — sẽ lưu trạng thái File lỗi để khách thấy khi tra cứu.';
    } else if (!mailConfigured) {
      mailBox.innerHTML = `<strong>Chưa bật gửi Gmail tự động trên Vercel</strong> — hãy mở mục gửi thủ công bên dưới nếu cần gửi mail tới <code>${esc(o.customerEmail)}</code>.`;
    } else {
      mailBox.innerHTML = `<strong>Tự động gửi mail:</strong> Khi bấm Lưu, hệ thống sẽ gửi ngay thông báo kèm link nộp lại file tới <code>${esc(o.customerEmail)}</code>.`;
    }
  }
  const manualDetails = document.getElementById('errorMailSection');
  if (manualDetails && 'open' in manualDetails) {
    manualDetails.open = false;
  }

  syncErrorSubmitButtonLabel();
  showErrorMailBox(o, o.errorReason || '');
  openModal('errorModal');
}

function pickErrorReason(text) {
  document.getElementById('errorReasonInput').value = text;
  syncErrorMailPreview();
}

async function persistErrorReport(id, errorReason, autoSendEmail = true) {
  return apiFetch('/api/admin/orders/' + encodeURIComponent(id), {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      status: 'error',
      errorReason,
      skipAutoMail: !autoSendEmail,
      sendErrorEmail: Boolean(autoSendEmail)
    })
  });
}

function showAutoErrorMailToast(errorMailResult, autoSendChecked) {
  if (!autoSendChecked || !errorMailResult) {
    showToast('Đã lưu trạng thái báo lỗi!', 'success');
    return;
  }
  if (errorMailResult.sent > 0) {
    showToast('Đã lưu báo lỗi & tự động gửi mail cho khách!', 'success');
    return;
  }
  if (errorMailResult.notConfigured) {
    showToast('Đã lưu báo lỗi (chưa bật Gmail tự động trên Vercel, hãy dùng mục gửi thủ công).', 'info');
    return;
  }
  if (errorMailResult.skippedNoEmail > 0) {
    showToast('Đã lưu báo lỗi (đơn chưa có email khách).', 'info');
    return;
  }
  if (errorMailResult.failed > 0) {
    showToast(`Đã lưu báo lỗi, nhưng gửi mail tự động bị lỗi${errorMailResult.lastError ? ': ' + errorMailResult.lastError : '.'}`, 'error');
    return;
  }
  showToast('Đã lưu báo lỗi!', 'success');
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
    persistErrorReport(id, errorReason, false)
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

  const chk = document.getElementById('errorAutoSendChk');
  const autoSend = Boolean(chk && chk.checked && !chk.disabled);
  const btn = document.getElementById('btnSubmitErrorReport');
  if (btn) {
    btn.disabled = true;
    btn.textContent = autoSend ? 'Đang lưu & gửi mail...' : 'Đang lưu...';
  }

  try {
    const res = await persistErrorReport(id, errorReason, autoSend);
    closeModal('errorModal');
    showAutoErrorMailToast(res && res.errorMailResult, autoSend);
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  } finally {
    if (btn) {
      btn.disabled = false;
      syncErrorSubmitButtonLabel();
    }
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
    const myId = state.session ? state.session.managerId : '';
    const isOwner = isOwnerSession();
    const isTech = isTechnicianSession();
    for (const o of getVisibleRoleOrders()) {
      const selectable = isOwner || (isTech && o.isPaid && (!o.assignedToId || o.assignedToId === myId));
      if (selectable && (state.mgrSelectedClassId === 'all' || o.classId === state.mgrSelectedClassId)) {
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

async function runBulkAssignPrinter() {
  if (state.bulkIds.size === 0) return;
  const sel = document.getElementById('bulkAssigneeSelect');
  const assignedToId = sel ? sel.value : '';
  const selectedIds = Array.from(state.bulkIds);
  try {
    const data = await apiFetch('/api/admin/orders/bulk', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'assign_printer', ids: selectedIds, assignedToId })
    });
    clearBulkSelection();
    showToast(`Đã sắp xếp người in cho ${data.updated || selectedIds.length} đơn!`, 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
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
      showAutoDoneMailToast(baseMsg, data.mailResult, data.filamentDeductions);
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

