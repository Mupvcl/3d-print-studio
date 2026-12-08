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
    const normRole = normalizeClientRole(m.role);
    const defaultTotal = Number(state.settings.commissionRate ?? 30);
    const perRolePct = Math.round((defaultTotal / 3) * 100) / 100;
    const bankLabel = m.bankCode && m.bankAccountNo ? `${m.bankCode} · ${m.bankAccountNo}` : 'Chưa nhập STK';
    const roleScope = normRole === 'owner'
      ? 'Toàn quyền xưởng + 10% Quản lý'
      : (normRole === 'technician' ? 'Nhận đơn đã CK để in + 10% Kỹ thuật' : 'Xem file & báo giá + 10% Kế toán');
    return `
      <div class="list-item-box">
        <div>
          <div>
            <strong>${esc(m.name)}</strong> (<code>@${esc(m.username)}</code>)
            <span class="badge ${getRoleBadgeClass(m.role)}">${getRoleDisplayLabel(m.role)}</span>
            <span class="badge badge-amber">${perRolePct}%/đơn</span>
            ${!m.active ? '<span class="badge badge-gray">Đã khóa</span>' : ''}
          </div>
          <div class="muted-text">${roleScope} · STK: <code>${esc(bankLabel)}</code></div>
        </div>
        <div style="display:flex;gap:6px;flex-wrap:wrap;align-items:center;">
          <button class="btn btn-outline btn-xs" onclick="openManagerBankModal('${esc(m.id)}')">STK / %</button>
          ${!isSelf ? `
            <select class="status-mini-select" title="Đổi vai trò" onchange="changeManagerRole('${esc(m.id)}', this.value)">
              <option value="accountant" ${normRole === 'accountant' ? 'selected' : ''}>Kế toán</option>
              <option value="technician" ${normRole === 'technician' ? 'selected' : ''}>Kỹ thuật</option>
              <option value="owner" ${normRole === 'owner' ? 'selected' : ''}>Quản lý</option>
            </select>
            <button class="btn btn-outline btn-xs" onclick="toggleManagerActive('${esc(m.id)}', ${!m.active})">${m.active ? 'Tạm khóa' : 'Mở khóa'}</button>
            <button class="btn btn-danger-outline btn-xs" onclick="deleteManager('${esc(m.id)}')">Thu hồi</button>
          ` : '<span class="muted-text">(Bạn)</span>'}
        </div>
      </div>
    `;
  }).join('');
}

async function changeManagerRole(id, role) {
  try {
    await apiFetch('/api/admin/team/' + encodeURIComponent(id), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ role })
    });
    showToast('Đã cập nhật vai trò thành công!', 'success');
    await loadManagerDashboard();
  } catch (err) {
    showToast(err.message, 'error');
  }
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
  const strictEl = document.getElementById('setStrictClassList');
  if (strictEl) strictEl.checked = Boolean(state.settings.strictClassList);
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
  const cronBadge = state.cronProtected
    ? ' · Đang bật <code>CRON_SECRET</code>'
    : ' · <span style="color:var(--warn);">Khuyên cài thêm <code>CRON_SECRET</code> trên Vercel</span>';
  box.innerHTML = `${lastLine}<br/><span class="muted-text">Lịch tự động: mỗi ngày lúc 08:00 sáng gửi file <code>.json</code> về Gmail xưởng &amp; giữ Supabase hoạt động liên tục${cronBadge}.</span>`;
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


async function handleSaveSettings(e) {
  e.preventDefault();
  try {
    const strictEl = document.getElementById('setStrictClassList');
    const data = await apiFetch('/api/admin/settings', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        companyName: document.getElementById('setCompanyName').value.trim(),
        announcement: document.getElementById('setAnnouncement').value.trim(),
        defaultMaterials: document.getElementById('setMaterials').value.trim(),
        strictClassList: strictEl ? Boolean(strictEl.checked) : false
      })
    });
    state.settings = { ...state.settings, ...(data.settings || {}) };
    applySettingsUI();
    showToast('Đã lưu cài đặt xưởng!', 'success');
  } catch (err) {
    showToast(err.message, 'error');
  }
}

function renderSystemLogsPanel() {
  const whEl = document.getElementById('webhookLogsList');
  const auEl = document.getElementById('auditLogsList');
  if (whEl) {
    const wh = state.webhookLogs || [];
    whEl.innerHTML = wh.length === 0
      ? '<div class="muted-text">Chưa có log Webhook nào.</div>'
      : wh.slice(0, 20).map((x) => `
          <div class="log-entry">
            <div class="log-entry-head">
              <span class="badge ${x.status === 'applied' ? 'badge-green' : (x.status === 'rejected' ? 'badge-red' : 'badge-gray')}">${esc(x.status)}</span>
              <strong>${esc(x.channel || 'bank')}</strong>
              <span class="muted-text">${esc(formatTime(x.createdAt))}</span>
            </div>
            <div class="muted-text mono-text" style="font-size:11.5px;word-break:break-word;">${esc((x.rawText || '').slice(0, 140))}${x.reason ? ' · ' + esc(x.reason) : ''}</div>
          </div>
        `).join('');
  }
  if (auEl) {
    const au = state.auditLogs || [];
    auEl.innerHTML = au.length === 0
      ? '<div class="muted-text">Chưa có nhật ký thao tác nào.</div>'
      : au.slice(0, 20).map((x) => `
          <div class="log-entry">
            <div class="log-entry-head">
              <strong>${esc(x.actorName || 'Quản lý')}</strong>
              <code>${esc(x.action)}</code>
              <span class="muted-text">${esc(formatTime(x.createdAt))}</span>
            </div>
            <div class="muted-text" style="font-size:11.5px;">${x.targetId ? esc(x.targetId) + ' · ' : ''}${esc(x.detail || '')}</div>
          </div>
        `).join('');
  }
}

async function refreshSystemLogs() {
  try {
    const res = await apiFetch('/api/admin/logs');
    state.webhookLogs = res.webhookLogs || [];
    state.auditLogs = res.auditLogs || [];
    renderSystemLogsPanel();
    showToast('Đã làm mới nhật ký hệ thống!', 'success');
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

