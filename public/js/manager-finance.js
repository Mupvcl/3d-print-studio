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
  const managerOnly = state.session && state.session.role === 'manager';
  const prevVal = filterSel.value || 'all';
  if (managerOnly) {
    filterSel.innerHTML = `<option value="${esc(state.session.managerId)}">${esc(state.session.name)} (Của bạn)</option>`;
    filterSel.value = state.session.managerId;
  } else {
    filterSel.innerHTML = '<option value="all">Tất cả quản lý</option>' +
      state.managers.map(m => `<option value="${esc(m.id)}">${esc(m.name)}</option>`).join('') +
      '<option value="unassigned">Chưa gán phụ trách</option>';
    if ([...filterSel.options].some(op => op.value === prevVal)) filterSel.value = prevVal;
  }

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
    if (m.role === 'supervisor') continue;
    if (managerOnly && m.id !== state.session.managerId) continue;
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
            <div><strong>${esc(m.name)}</strong> <span class="badge ${getRoleBadgeClass(m.role)}">${getRoleDisplayLabel(m.role)}</span></div>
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
  populateFinanceMonthSelect();
}

function populateFinanceMonthSelect() {
  const sel = document.getElementById('finExportMonth');
  if (!sel) return;
  const currentVal = sel.value;
  const months = new Set();
  const thisMonth = new Date().toISOString().slice(0, 7);
  months.add(thisMonth);
  for (const o of (state.mgrOrders || [])) {
    const m = String(o.createdAt || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(m)) months.add(m);
  }
  for (const ex of (state.expenses || [])) {
    const m = String(ex.createdAt || '').slice(0, 7);
    if (/^\d{4}-\d{2}$/.test(m)) months.add(m);
  }
  const sorted = Array.from(months).sort((a, b) => b.localeCompare(a));
  sel.innerHTML = '<option value="">Tất cả các tháng</option>' + sorted.map((m) => {
    const [y, mm] = m.split('-');
    return `<option value="${esc(m)}">Tháng ${mm}/${y}</option>`;
  }).join('');
  if (currentVal && sorted.includes(currentVal)) sel.value = currentVal;
}

function renderSpoolsPanel() {
  const tbody = document.getElementById('spoolsTbody');
  if (!tbody) return;
  const ownerView = isOwnerSession();
  const spools = state.spools || [];
  const lowSpools = spools.filter((s) => Number(s.remainingGrams || 0) <= Number(s.lowThresholdGrams || 150));
  const alertEl = document.getElementById('spoolLowAlert');
  if (alertEl) {
    if (lowSpools.length > 0) {
      alertEl.classList.remove('hidden');
      alertEl.innerHTML = `Sắp hết nhựa: <strong>${lowSpools.map((s) => `${esc(s.name || s.material)} (${Math.round(Number(s.remainingGrams || 0))}g)`).join(', ')}</strong>`;
    } else {
      alertEl.classList.add('hidden');
      alertEl.textContent = '';
    }
  }

  if (spools.length === 0) {
    tbody.innerHTML = `<tr><td colspan="${ownerView ? 4 : 3}"><div class="empty-state">Chưa khai báo cuộn nhựa nào. Thêm cuộn nhựa để hệ thống tự trừ gram khi hoàn thành đơn.</div></td></tr>`;
    return;
  }

  tbody.innerHTML = spools.map((s) => {
    const rem = Math.round(Number(s.remainingGrams || 0));
    const init = Math.max(1, Math.round(Number(s.initialGrams || 1000)));
    const pct = Math.min(100, Math.max(0, Math.round((rem / init) * 100)));
    const isLow = rem <= Number(s.lowThresholdGrams || 150);
    return `
      <tr class="${isLow ? 'row-error' : ''}">
        <td>
          <div><strong>${esc(s.name || s.material)}</strong></div>
          <div class="muted-text">${esc(s.material)}${s.color ? ' • ' + esc(s.color) : ''}</div>
        </td>
        <td>
          <div class="mono-text" style="font-weight:700;color:${isLow ? 'var(--danger)' : 'var(--ok)'};">${rem}g / ${init}g (${pct}%)</div>
          <div class="spool-bar-track"><div class="spool-bar-fill ${isLow ? 'is-low' : ''}" style="width:${pct}%"></div></div>
        </td>
        <td>${isLow ? '<span class="badge badge-red">Sắp hết</span>' : '<span class="badge badge-green">Sẵn sàng</span>'}</td>
        ${ownerView ? `
          <td>
            <div style="display:flex;gap:4px;flex-wrap:wrap;">
              <button type="button" class="btn btn-outline btn-xs" onclick="adjustSpoolGrams('${esc(s.id)}', ${Math.max(0, rem - 100)})" title="Trừ 100g">-100g</button>
              <button type="button" class="btn btn-outline btn-xs" onclick="adjustSpoolGrams('${esc(s.id)}', ${rem + 1000})" title="Nạp thêm 1000g">+1kg</button>
              <button type="button" class="btn btn-danger-outline btn-xs" onclick="deleteSpool('${esc(s.id)}')">Xóa</button>
            </div>
          </td>
        ` : ''}
      </tr>
    `;
  }).join('');
}

async function handleAddSpool(e) {
  e.preventDefault();
  const material = document.getElementById('spoolMaterial').value.trim();
  const color = document.getElementById('spoolColor').value.trim();
  const nameInput = document.getElementById('spoolBrand').value.trim();
  const name = nameInput || [material, color].filter(Boolean).join(' ').trim();
  const initialGrams = Number(document.getElementById('spoolGrams').value || 1000);
  if (!name || !material || Number.isNaN(initialGrams) || initialGrams <= 0) {
    showToast('Vui lòng nhập chất liệu và số gram hợp lệ!', 'error');
    return;
  }
  try {
    await apiFetch('/api/admin/spools', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name, material, color, initialGrams, remainingGrams: initialGrams })
    });
    document.getElementById('spoolColor').value = '';
    document.getElementById('spoolBrand').value = '';
    showToast('Đã thêm cuộn nhựa vào kho!', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function adjustSpoolGrams(id, newGrams) {
  try {
    await apiFetch('/api/admin/spools/' + encodeURIComponent(id), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ remainingGrams: Math.max(0, Math.round(Number(newGrams))) })
    });
    showToast('Đã cập nhật tồn kho nhựa!', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
}

async function deleteSpool(id) {
  if (!confirm('Xóa cuộn nhựa này khỏi danh sách?')) return;
  try {
    await apiFetch('/api/admin/spools/' + encodeURIComponent(id), { method: 'DELETE' });
    showToast('Đã xóa cuộn nhựa.', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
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

