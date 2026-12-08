const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const crypto = require('node:crypto');
const { createApp } = require('../lib/createApp');
const security = require('../lib/security');

function createInMemoryDb() {
  const legacyAdminHash = crypto.createHash('sha256').update('print3d_salt_admin123', 'utf8').digest('hex');
  const state = {
    settings: {
      companyName: 'Test Print Lab',
      announcement: '',
      defaultMaterials: 'PLA,PETG',
      bankCode: 'MB',
      bankAccountNo: '0912345678',
      bankAccountName: 'CHU XUONG',
      pricePerGram: 1500,
      pricePerHour: 10000,
      baseFee: 0,
      commissionRate: 30,
      openingBalance: 0,
      strictClassList: false,
      webhookSecret: 'sec_test_123'
    },
    classes: [{ id: 'CLS-1', name: 'MD19301', description: 'Lop test', createdAt: '2026-12-01T10:00:00.000Z' }],
    orders: [],
    managers: [
      {
        id: 'MGR-ADMIN',
        username: 'admin',
        name: 'Chủ Xưởng',
        role: 'owner',
        active: true,
        passwordHash: legacyAdminHash,
        createdAt: '2026-12-01T00:00:00.000Z'
      }
    ],
    sessions: [],
    invites: [],
    expenses: [],
    spools: [],
    webhookLogs: [],
    auditLogs: [],
    backupMeta: { lastBackupAt: '', targetEmail: '', summary: '' }
  };

  return {
    state,
    isCloud: () => false,
    getSettings: async () => ({ ...state.settings }),
    updateSettings: async (patch) => {
      Object.assign(state.settings, patch);
      return { ...state.settings };
    },
    getClasses: async () => [...state.classes],
    createClass: async (cls) => { state.classes.push(cls); return cls; },
    getOrders: async () => [...state.orders],
    getOrdersByStudentId: async (sid) => state.orders.filter((o) => o.studentId.toLowerCase() === String(sid).toLowerCase()),
    getActiveClassQueueOrders: async () => state.orders.filter((o) => !o.isPrinted && o.status !== 'error'),
    getPendingOrderCount: async () => state.orders.filter((o) => !o.isPrinted && o.status !== 'error').length,
    getOrderById: async (id) => state.orders.find((o) => o.id === id) || null,
    getOrderPaymentStatus: async (id) => {
      const o = state.orders.find((x) => x.id === id);
      return o ? { id: o.id, isPaid: Boolean(o.isPaid), paymentMethod: o.paymentMethod || '' } : null;
    },
    createOrder: async (o) => { state.orders.unshift(o); return o; },
    updateOrder: async (id, patch) => {
      const idx = state.orders.findIndex((o) => o.id === id);
      if (idx === -1) return null;
      state.orders[idx] = { ...state.orders[idx], ...patch };
      return state.orders[idx];
    },
    deleteOrder: async (id) => { state.orders = state.orders.filter((o) => o.id !== id); },
    getManagers: async () => [...state.managers],
    createManager: async (m) => { state.managers.push(m); return m; },
    updateManager: async (id, patch) => {
      const idx = state.managers.findIndex((m) => m.id === id);
      if (idx === -1) return null;
      state.managers[idx] = { ...state.managers[idx], ...patch };
      return state.managers[idx];
    },
    getSessions: async () => [...state.sessions],
    createSession: async (s) => { state.sessions.push(s); return s; },
    getSession: async (token) => state.sessions.find((s) => s.token === token) || null,
    deleteSession: async (token) => { state.sessions = state.sessions.filter((s) => s.token !== token); },
    cleanupExpiredSessions: async () => 0,
    getInvites: async () => [...state.invites],
    getExpenses: async () => [...state.expenses],
    getSpools: async () => [...state.spools],
    createSpool: async (sp) => { state.spools.push(sp); return sp; },
    updateSpool: async (id, patch) => {
      const idx = state.spools.findIndex((s) => s.id === id);
      if (idx === -1) return null;
      state.spools[idx] = { ...state.spools[idx], ...patch };
      return state.spools[idx];
    },
    deleteSpool: async (id) => { state.spools = state.spools.filter((s) => s.id !== id); },
    hasWebhookFingerprint: async (fp) => state.webhookLogs.some((l) => l.txFingerprint === fp && l.status !== 'duplicate_ignored'),
    addWebhookLog: async (entry) => { state.webhookLogs.unshift({ id: `WH-${state.webhookLogs.length + 1}`, createdAt: new Date().toISOString(), ...entry }); },
    getWebhookLogs: async () => [...state.webhookLogs],
    addAuditLog: async (entry) => { state.auditLogs.unshift({ id: `AU-${state.auditLogs.length + 1}`, createdAt: new Date().toISOString(), ...entry }); },
    getAuditLogs: async () => [...state.auditLogs],
    getBackupMeta: async () => ({ ...state.backupMeta }),
    setBackupMeta: async (meta) => { Object.assign(state.backupMeta, meta); }
  };
}

test('End-to-end API flow: scrypt login upgrade, Bearer auth, strict class, webhook idempotency, filament deduct & monthly CSV', async (t) => {
  const dbApi = createInMemoryDb();
  const sentEmails = [];
  const sentErrorEmails = [];
  const sentQuoteEmails = [];
  const mockMailer = {
    resolveBaseUrl: () => 'https://example.test',
    getMailStatus: () => ({ configured: true, provider: 'gmail', senderDisplay: 'test@gmail.com', senderEmail: 'test@gmail.com' }),
    sendDoneEmailsForOrders: async (ordersList) => {
      for (const o of ordersList) sentEmails.push(o.id);
      return { sent: ordersList.length, failed: 0, skippedNoEmail: 0 };
    },
    sendErrorEmailForOrder: async (order) => {
      sentErrorEmails.push({ id: order.id, reason: order.errorReason });
      return { sent: 1, failed: 0, skippedNoEmail: 0, notConfigured: false, lastError: '' };
    },
    sendQuoteEmailForOrder: async (order) => {
      sentQuoteEmails.push({ id: order.id, price: order.quotePrice });
      return { sent: 1, failed: 0, skippedNoEmail: 0, notConfigured: false, lastError: '' };
    }
  };
  const mockSecurity = {
    ...security,
    checkDriveLinkPublicAccess: async () => ({ accessible: true, checked: true })
  };

  const app = createApp({ dbApi, mailer: mockMailer, security: mockSecurity });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // 1. Login upgrades legacy SHA-256 hash to scrypt
  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'admin', password: 'admin123' })
  });
  assert.equal(loginRes.status, 200);
  const { token } = await loginRes.json();
  assert.ok(token);
  assert.ok(dbApi.state.managers[0].passwordHash.startsWith('scrypt:'));

  // 2. Query param token must be rejected; Bearer token must succeed
  const qRes = await fetch(`${baseUrl}/api/admin/dashboard?token=${encodeURIComponent(token)}`);
  assert.equal(qRes.status, 401);
  const bRes = await fetch(`${baseUrl}/api/admin/dashboard`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  assert.equal(bRes.status, 200);

  // 3. Create filament spool (1000g PLA) and enable strictClassList
  const spoolRes = await fetch(`${baseUrl}/api/admin/spools`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'eSUN PLA+ Đen', material: 'PLA', color: 'Đen', initialGrams: 1000 })
  });
  assert.equal(spoolRes.status, 201);

  await fetch(`${baseUrl}/api/admin/settings`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ strictClassList: true })
  });

  // Unknown class rejected when strictClassList is true
  const badOrder = await fetch(`${baseUrl}/api/public/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      studentName: 'Nguyen Van A',
      studentId: 'PS99001',
      className: 'UNKNOWN_CLASS',
      items: [{ fileName: 'gear.stl', driveLink: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view' }]
    })
  });
  assert.equal(badOrder.status, 400);

  // Known class accepted
  const goodOrderRes = await fetch(`${baseUrl}/api/public/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      studentName: 'Nguyen Van A',
      studentId: 'PS99001',
      customerEmail: 'sv@fpt.edu.vn',
      className: 'MD19301',
      material: 'PLA',
      color: 'Đen',
      items: [{ fileName: 'gear.stl', driveLink: 'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view' }]
    })
  });
  assert.equal(goodOrderRes.status, 200);
  const { orders: [createdOrder] } = await goodOrderRes.json();

  // 4. Quote auto-sends quote email + mark printed -> deducts 150g from PLA spool & sends email
  const quoteRes = await fetch(`${baseUrl}/api/admin/orders/${createdOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ weightGrams: 150, quotePrice: 45000 })
  });
  const quoteBody = await quoteRes.json();
  assert.equal(quoteBody.quoteMailResult.sent, 1);
  assert.deepEqual(sentQuoteEmails, [{ id: createdOrder.id, price: 45000 }]);

  // Re-saving same inline quotePrice with sendQuoteMail=true also dispatches QR quote email
  const quoteRes2 = await fetch(`${baseUrl}/api/admin/orders/${createdOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ quotePrice: 45000, sendQuoteMail: true })
  });
  const quoteBody2 = await quoteRes2.json();
  assert.equal(quoteBody2.quoteMailResult.sent, 1);
  assert.equal(sentQuoteEmails.length, 2);
  const printRes = await fetch(`${baseUrl}/api/admin/orders/${createdOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ isPrinted: true })
  });
  const printBody = await printRes.json();
  assert.equal(printBody.order.isPrinted, true);
  assert.equal(dbApi.state.spools[0].remainingGrams, 850);
  assert.deepEqual(sentEmails, [createdOrder.id]);

  // 5. Bank webhook pays order once and ignores duplicate repeat cleanly
  const whPayload = { text: `TK 0912 GD +45,000 VND ND: ${createdOrder.id}` };
  const wh1 = await fetch(`${baseUrl}/api/webhooks/bank-notify?secret=sec_test_123`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(whPayload)
  });
  const wh1Json = await wh1.json();
  assert.equal(wh1Json.paid, true);
  assert.ok(dbApi.state.orders.find((o) => o.id === createdOrder.id).paidAt);

  const wh2 = await fetch(`${baseUrl}/api/webhooks/bank-notify?secret=sec_test_123`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(whPayload)
  });
  const wh2Json = await wh2.json();
  assert.equal(wh2Json.duplicate, true);

  // 6. Monthly CSV Finance Export
  const monthStr = createdOrder.createdAt.slice(0, 7);
  const csvRes = await fetch(`${baseUrl}/api/admin/export/csv?scope=finance&month=${monthStr}`, {
    headers: { Authorization: `Bearer ${token}` }
  });
  assert.equal(csvRes.status, 200);
  const csvText = await csvRes.text();
  assert.ok(csvText.includes('gear.stl'));
  assert.ok(csvText.includes('TỔNG CỘNG'));
  assert.ok(csvText.includes('45000'));

  // 7. Error report auto-sends error email (and skipAutoMail skips it)
  const errRes1 = await fetch(`${baseUrl}/api/admin/orders/${createdOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'error', errorReason: 'Chưa mở quyền Drive' })
  });
  const errBody1 = await errRes1.json();
  assert.equal(errBody1.order.status, 'error');
  assert.equal(errBody1.errorMailResult.sent, 1);
  assert.deepEqual(sentErrorEmails, [{ id: createdOrder.id, reason: 'Chưa mở quyền Drive' }]);

  const errRes2 = await fetch(`${baseUrl}/api/admin/orders/${createdOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'error', errorReason: 'Lỗi lưới mới', skipAutoMail: true })
  });
  const errBody2 = await errRes2.json();
  assert.equal(errBody2.errorMailResult, null);
  assert.equal(sentErrorEmails.length, 1);

  // 8. 3-Role Workflow (Quản lý owner + Kế toán accountant + Kỹ thuật technician) & 10%/10%/10% Split Commission
  const mkAccRes = await fetch(`${baseUrl}/api/admin/team/create`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Kế Toán A', username: 'ketoana', password: 'pass1234', role: 'accountant' })
  });
  assert.equal(mkAccRes.status, 200);
  const { manager: acctUser } = await mkAccRes.json();
  assert.equal(acctUser.role, 'accountant');

  const mkTechRes = await fetch(`${baseUrl}/api/admin/team/create`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Kỹ Thuật B', username: 'kythuatb', password: 'pass1234', role: 'technician' })
  });
  assert.equal(mkTechRes.status, 200);
  const { manager: techUser } = await mkTechRes.json();
  assert.equal(techUser.role, 'technician');

  const mkTech2Res = await fetch(`${baseUrl}/api/admin/team/create`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Kỹ Thuật C', username: 'kythuatc', password: 'pass1234', role: 'technician' })
  });
  assert.equal(mkTech2Res.status, 200);

  const acctLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'ketoana', password: 'pass1234' })
  });
  const { token: acctToken } = await acctLogin.json();

  const techLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'kythuatb', password: 'pass1234' })
  });
  const { token: techToken } = await techLogin.json();

  const tech2Login = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'kythuatc', password: 'pass1234' })
  });
  const { token: tech2Token } = await tech2Login.json();

  // Customer submits a new split_3 order (auto-assigned managerId = primary owner)
  const splitSubRes = await fetch(`${baseUrl}/api/public/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      className: 'MD19301',
      studentId: 'PH88888',
      studentName: 'Tran Thi B',
      customerEmail: 'tranthib@fpt.edu.vn',
      material: 'PLA',
      items: [{ fileName: 'bracket.stl', driveLink: 'https://drive.google.com/file/d/split888/view', quantity: 1 }]
    })
  });
  assert.equal(splitSubRes.status, 200);
  const { orders: [splitOrder] } = await splitSubRes.json();
  assert.equal(splitOrder.commissionModel, 'split_3');
  assert.equal(splitOrder.managerId, dbApi.state.managers[0].id);

  // Accountant quotes unpaid order (auto-stamps quotedById), CANNOT mark paid or on_bed
  const acctQuoteRes = await fetch(`${baseUrl}/api/admin/orders/${splitOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${acctToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ quotePrice: 100000, weightGrams: 50, printHours: 2 })
  });
  assert.equal(acctQuoteRes.status, 200);
  const acctQuoteBody = await acctQuoteRes.json();
  assert.equal(acctQuoteBody.order.quotedById, acctUser.id);
  assert.equal(acctQuoteBody.order.quotedBy, 'Kế Toán A');

  const acctForbiddenPaid = await fetch(`${baseUrl}/api/admin/orders/${splitOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${acctToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ isPaid: true })
  });
  assert.equal(acctForbiddenPaid.status, 403);

  const acctForbiddenPrint = await fetch(`${baseUrl}/api/admin/orders/${splitOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${acctToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'on_bed' })
  });
  assert.equal(acctForbiddenPrint.status, 403);

  // Technician sees unpaid order for estimation, CANNOT move unpaid order onto bed (403)
  const techForbiddenUnpaid = await fetch(`${baseUrl}/api/admin/orders/${splitOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${techToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'on_bed' })
  });
  assert.equal(techForbiddenUnpaid.status, 403);

  // Only Owner confirms payment
  const ownerPayRes = await fetch(`${baseUrl}/api/admin/orders/${splitOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ paymentMethod: 'transfer' })
  });
  assert.equal(ownerPayRes.status, 200);

  // Accountant CANNOT edit price once paid (403)
  const acctForbiddenAfterPaid = await fetch(`${baseUrl}/api/admin/orders/${splitOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${acctToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ quotePrice: 120000 })
  });
  assert.equal(acctForbiddenAfterPaid.status, 403);

  // Technician B puts paid order on_bed & done (auto-claims assignedToId = techUser.id)
  const techBedRes = await fetch(`${baseUrl}/api/admin/orders/${splitOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${techToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'on_bed' })
  });
  assert.equal(techBedRes.status, 200);
  const techBedBody = await techBedRes.json();
  assert.equal(techBedBody.order.assignedToId, techUser.id);

  // Another Technician C cannot steal/modify an order already claimed by Technician B
  const tech2Hijack = await fetch(`${baseUrl}/api/admin/orders/${splitOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${tech2Token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'done' })
  });
  assert.equal(tech2Hijack.status, 403);

  const techDoneRes = await fetch(`${baseUrl}/api/admin/orders/${splitOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${techToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ isPrinted: true })
  });
  assert.equal(techDoneRes.status, 200);

  // Verify 10% Accountant (10,000đ) settled via webhook without settling Tech or Owner's 10%
  const commAcctWh = await fetch(`${baseUrl}/api/webhooks/bank-notify`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-webhook-secret': 'sec_test_123' },
    body: JSON.stringify({
      text: `TK 0123 GD +10,000VND ND: HH ketoana ${splitOrder.id} 08/12`,
      txId: 'TX-COMM-ACCT-1'
    })
  });
  assert.equal(commAcctWh.status, 200);
  const commAcctWhJson = await commAcctWh.json();
  assert.equal(commAcctWhJson.settled, true);

  const afterAcct = dbApi.state.orders.find((x) => x.id === splitOrder.id);
  assert.equal(afterAcct.quoteCommissionPaid, true);
  assert.equal(afterAcct.commissionPaid, false);
  assert.equal(afterAcct.managerCommissionPaid, false);

  // Settle Technician share (10,000đ) via commission/settle; Owner share stays unpaid until settled
  const settleTechRes = await fetch(`${baseUrl}/api/admin/commission/settle`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ managerId: techUser.id, orderIds: [splitOrder.id] })
  });
  assert.equal(settleTechRes.status, 200);

  const techStatusRes = await fetch(`${baseUrl}/api/admin/commission/status?managerId=${techUser.id}&orderIds=${splitOrder.id}`, {
    headers: { Authorization: `Bearer ${techToken}` }
  });
  const techStatusJson = await techStatusRes.json();
  assert.equal(techStatusJson.settled, true);
  assert.equal(dbApi.state.orders.find((x) => x.id === splitOrder.id).managerCommissionPaid, false);

  // Verify Accountant/Tech cannot access other member's status or delete orders or create classes
  const techForbiddenOtherStatus = await fetch(`${baseUrl}/api/admin/commission/status?managerId=${acctUser.id}`, {
    headers: { Authorization: `Bearer ${techToken}` }
  });
  assert.equal(techForbiddenOtherStatus.status, 403);

  const techForbiddenDelete = await fetch(`${baseUrl}/api/admin/orders/${splitOrder.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${techToken}` }
  });
  assert.equal(techForbiddenDelete.status, 403);

  const acctCreateClass = await fetch(`${baseUrl}/api/admin/classes`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${acctToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'NEW_CLASS' })
  });
  assert.equal(acctCreateClass.status, 403);
});
