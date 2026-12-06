const { nowIso } = require('./db');

async function buildBackupPayload(dbApi) {
  const [settings, classes, orders, managers, invites, expenses, spools] = await Promise.all([
    dbApi.getSettings(),
    dbApi.getClasses(),
    dbApi.getOrders(),
    dbApi.getManagers(),
    dbApi.getInvites(),
    dbApi.getExpenses(),
    dbApi.getSpools ? dbApi.getSpools() : Promise.resolve([])
  ]);

  return {
    format: 'print3d_backup_v1',
    exportedAt: nowIso(),
    counts: {
      classes: classes.length,
      orders: orders.length,
      managers: managers.length,
      invites: invites.length,
      expenses: expenses.length,
      spools: spools.length
    },
    data: { settings, classes, orders, managers, invites, expenses, spools }
  };
}

function buildBackupEmailContent(payload) {
  const exportedAt = payload.exportedAt || nowIso();
  const datePart = exportedAt.slice(0, 10);
  const studio = (payload.data && payload.data.settings && payload.data.settings.companyName) || 'Xưởng in 3D FPOLY';
  const counts = payload.counts || {};
  const orders = (payload.data && Array.isArray(payload.data.orders)) ? payload.data.orders : [];
  const expenses = (payload.data && Array.isArray(payload.data.expenses)) ? payload.data.expenses : [];

  const doneCount = orders.filter((o) => o.isPrinted || o.status === 'done' || o.status === 'delivered').length;
  const paidGross = orders.reduce((s, o) => s + (o.isPaid && o.quotePrice ? Number(o.quotePrice) : 0), 0);
  const totalExpense = expenses.reduce((s, ex) => s + Number(ex.amount || 0), 0);
  const filename = `print3d-backup-${datePart}.json`;
  const jsonContent = JSON.stringify(payload, null, 2);

  const subject = `[${studio}] Sao lưu dữ liệu ${datePart} (${counts.orders || 0} đơn)`;
  const text = [
    `Bản sao lưu tự động hệ thống ${studio}`,
    `Thời điểm xuất: ${exportedAt}`,
    ``,
    `Thống kê dữ liệu trong file đính kèm (${filename}):`,
    `- Lớp học: ${counts.classes || 0}`,
    `- Đơn hàng: ${counts.orders || 0} (Đã in xong: ${doneCount})`,
    `- Tổng thu ghi nhận (chưa trừ HH): ${paidGross.toLocaleString('vi-VN')} đ`,
    `- Khoản chi: ${counts.expenses || 0} (Tổng chi: ${totalExpense.toLocaleString('vi-VN')} đ)`,
    `- Tài khoản quản lý: ${counts.managers || 0}`,
    ``,
    `Cách khôi phục nếu cần: Mở trang Quản lý -> Cài Đặt & QR -> Sao Lưu & Khôi Phục -> chọn file ${filename} đính kèm.`,
    ``,
    `Trân trọng,`,
    studio
  ].join('\n');

  return { filename, jsonContent, subject, text, studio };
}

async function runBackupToEmail(dbApi, mailer, targetEmail = '') {
  const status = mailer.getMailStatus();
  if (!status.configured) {
    return {
      ok: false,
      notConfigured: true,
      error: 'Chưa cấu hình GMAIL_USER / GMAIL_APP_PASSWORD trên Vercel.'
    };
  }

  const recipient = String(targetEmail || status.senderEmail || '').trim();
  if (!mailer.isEmailAddress(recipient)) {
    return { ok: false, error: 'Địa chỉ email nhận backup không hợp lệ.' };
  }

  const payload = await buildBackupPayload(dbApi);
  const emailInfo = buildBackupEmailContent(payload);

  await mailer.sendMailMessage({
    to: recipient,
    fromName: emailInfo.studio,
    subject: emailInfo.subject,
    text: emailInfo.text,
    attachments: [
      {
        filename: emailInfo.filename,
        content: Buffer.from(emailInfo.jsonContent, 'utf8'),
        contentType: 'application/json'
      }
    ]
  });

  const summary = `${payload.counts.orders} đơn · ${payload.counts.classes} lớp · ${payload.counts.expenses} khoản chi`;
  const meta = await dbApi.saveBackupMeta({
    lastBackupAt: payload.exportedAt,
    targetEmail: recipient,
    summary
  });

  return {
    ok: true,
    filename: emailInfo.filename,
    counts: payload.counts,
    sentTo: recipient,
    backupMeta: meta
  };
}

async function restoreBackupMissingItems(payload, dbApi) {
  if (!payload || typeof payload !== 'object' || !payload.data || typeof payload.data !== 'object') {
    throw new Error('File backup không đúng định dạng JSON của hệ thống.');
  }
  if (payload.format && payload.format !== 'print3d_backup_v1') {
    throw new Error('Phiên bản file backup không tương thích.');
  }

  const data = payload.data;
  const classes = Array.isArray(data.classes) ? data.classes : [];
  const orders = Array.isArray(data.orders) ? data.orders : [];
  const expenses = Array.isArray(data.expenses) ? data.expenses : [];
  const managers = Array.isArray(data.managers) ? data.managers : [];
  const spools = Array.isArray(data.spools) ? data.spools : [];

  const [curClasses, curOrders, curExpenses, curManagers, curSpools] = await Promise.all([
    dbApi.getClasses(),
    dbApi.getOrders(),
    dbApi.getExpenses(),
    dbApi.getManagers(),
    dbApi.getSpools ? dbApi.getSpools() : Promise.resolve([])
  ]);

  const classIds = new Set(curClasses.map((c) => c.id));
  const orderIds = new Set(curOrders.map((o) => o.id));
  const expenseIds = new Set(curExpenses.map((e) => e.id));
  const managerIds = new Set(curManagers.map((m) => m.id));
  const managerUsernames = new Set(curManagers.map((m) => String(m.username || '').toLowerCase()));
  const spoolIds = new Set(curSpools.map((s) => s.id));

  let addedClasses = 0;
  let addedOrders = 0;
  let addedExpenses = 0;
  let addedManagers = 0;
  let addedSpools = 0;
  let skippedExisting = 0;

  for (const c of classes) {
    if (!c || !c.id || !c.name) continue;
    if (classIds.has(c.id)) {
      skippedExisting++;
      continue;
    }
    await dbApi.createClass({
      id: c.id,
      name: c.name,
      description: c.description || '',
      createdAt: c.createdAt || nowIso()
    });
    classIds.add(c.id);
    addedClasses++;
  }

  for (const m of managers) {
    if (!m || !m.id || !m.username || !m.passwordHash) continue;
    const uname = String(m.username).toLowerCase();
    if (managerIds.has(m.id) || managerUsernames.has(uname)) {
      skippedExisting++;
      continue;
    }
    await dbApi.createManager({
      id: m.id,
      username: m.username,
      name: m.name || m.username,
      passwordHash: m.passwordHash,
      role: m.role === 'owner' ? 'owner' : 'manager',
      active: m.active !== false,
      createdAt: m.createdAt || nowIso(),
      createdBy: m.createdBy || 'restore'
    });
    if (m.bankCode && m.bankAccountNo) {
      await dbApi.updateManager(m.id, {
        bankCode: m.bankCode,
        bankAccountNo: m.bankAccountNo,
        bankAccountName: m.bankAccountName || '',
        commissionRate: m.commissionRate ?? null
      });
    }
    managerIds.add(m.id);
    managerUsernames.add(uname);
    addedManagers++;
  }

  for (const o of orders) {
    if (!o || !o.id || !o.studentId || !o.driveLink) continue;
    if (orderIds.has(o.id)) {
      skippedExisting++;
      continue;
    }
    await dbApi.createOrder({
      ...o,
      createdAt: o.createdAt || nowIso(),
      updatedAt: o.updatedAt || nowIso()
    });
    orderIds.add(o.id);
    addedOrders++;
  }

  for (const ex of expenses) {
    if (!ex || !ex.id || !ex.title) continue;
    if (expenseIds.has(ex.id)) {
      skippedExisting++;
      continue;
    }
    await dbApi.createExpense({
      id: ex.id,
      title: ex.title,
      amount: Number(ex.amount || 0),
      note: ex.note || '',
      createdBy: ex.createdBy || 'restore',
      createdAt: ex.createdAt || nowIso()
    });
    expenseIds.add(ex.id);
    addedExpenses++;
  }

  for (const sp of spools) {
    if (!sp || !sp.id || !sp.name || !dbApi.createSpool) continue;
    if (spoolIds.has(sp.id)) {
      skippedExisting++;
      continue;
    }
    await dbApi.createSpool(sp);
    spoolIds.add(sp.id);
    addedSpools++;
  }

  return { addedClasses, addedOrders, addedExpenses, addedManagers, addedSpools, skippedExisting };
}

module.exports = {
  buildBackupPayload,
  buildBackupEmailContent,
  runBackupToEmail,
  restoreBackupMissingItems
};
