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

  // 8. Supervisor role: can ONLY assign printer (assignedToId), all other mutations blocked (403)
  const mkMgrRes = await fetch(`${baseUrl}/api/admin/team/create`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Thợ In 1', username: 'printer1', password: 'pass1234', role: 'manager' })
  });
  assert.equal(mkMgrRes.status, 200);
  const { manager: printerMgr } = await mkMgrRes.json();

  const mkSupRes = await fetch(`${baseUrl}/api/admin/team/create`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Giám Sát 1', username: 'giamsat1', password: 'pass1234', role: 'supervisor' })
  });
  assert.equal(mkSupRes.status, 200);
  const supLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'giamsat1', password: 'pass1234' })
  });
  const { token: supToken, session: supSession } = await supLogin.json();
  assert.equal(supSession.role, 'supervisor');

  // Supervisor CAN assign printer individually & in bulk
  const supAssign = await fetch(`${baseUrl}/api/admin/orders/${createdOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${supToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ assignedToId: printerMgr.id })
  });
  assert.equal(supAssign.status, 200);
  const supAssignBody = await supAssign.json();
  assert.equal(supAssignBody.order.assignedToId, printerMgr.id);
  assert.equal(supAssignBody.order.assignedToName, 'Thợ In 1');

  const supBulkAssign = await fetch(`${baseUrl}/api/admin/orders/bulk`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${supToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'assign_printer', ids: [createdOrder.id], assignedToId: '' })
  });
  assert.equal(supBulkAssign.status, 200);

  // Supervisor CANNOT edit price, status, delete, classes, or run mark_done bulk
  const supForbiddenQuote = await fetch(`${baseUrl}/api/admin/orders/${createdOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${supToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ quotePrice: 99000 })
  });
  assert.equal(supForbiddenQuote.status, 403);

  const supForbiddenBulk = await fetch(`${baseUrl}/api/admin/orders/bulk`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${supToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'mark_done', ids: [createdOrder.id] })
  });
  assert.equal(supForbiddenBulk.status, 403);

  const supForbiddenDelete = await fetch(`${baseUrl}/api/admin/orders/${createdOrder.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${supToken}` }
  });
  assert.equal(supForbiddenDelete.status, 403);

  // 9. Manager role isolation: can ONLY view & operate on orders assigned to themselves
  const mkMgr2Res = await fetch(`${baseUrl}/api/admin/team/create`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'Thợ In 2', username: 'printer2', password: 'pass1234', role: 'manager' })
  });
  assert.equal(mkMgr2Res.status, 200);
  const { manager: printerMgr2 } = await mkMgr2Res.json();

  // Assign createdOrder to printerMgr2; create a second order and assign it to printerMgr
  const assignOtherRes = await fetch(`${baseUrl}/api/admin/orders/${createdOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ assignedToId: printerMgr2.id })
  });
  assert.equal(assignOtherRes.status, 200);

  const ownSubRes = await fetch(`${baseUrl}/api/public/orders`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      className: 'MD19301',
      studentId: 'PH99999',
      studentName: 'Le Van C',
      customerEmail: 'levanc@fpt.edu.vn',
      material: 'PLA',
      items: [{ fileName: 'bracket.stl', driveLink: 'https://drive.google.com/file/d/own999/view', quantity: 1 }]
    })
  });
  assert.equal(ownSubRes.status, 200);
  const { orders: [ownOrder] } = await ownSubRes.json();

  const assignOwnRes = await fetch(`${baseUrl}/api/admin/orders/${ownOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ assignedToId: printerMgr.id })
  });
  assert.equal(assignOwnRes.status, 200);

  const mgr1Login = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: 'printer1', password: 'pass1234' })
  });
  const { token: mgr1Token, session: mgr1Session } = await mgr1Login.json();
  assert.equal(mgr1Session.role, 'manager');

  const mgr1DashRes = await fetch(`${baseUrl}/api/admin/dashboard`, {
    headers: { Authorization: `Bearer ${mgr1Token}` }
  });
  assert.equal(mgr1DashRes.status, 200);
  const mgr1Dash = await mgr1DashRes.json();
  assert.deepEqual(mgr1Dash.orders.map((o) => o.id), [ownOrder.id]);
  assert.deepEqual(mgr1Dash.expenses, []);

  // Allowed on own assigned order
  const mgr1PatchOwn = await fetch(`${baseUrl}/api/admin/orders/${ownOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${mgr1Token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ quotePrice: 30000, status: 'printing' })
  });
  assert.equal(mgr1PatchOwn.status, 200);

  // Forbidden on another manager's order (PATCH, DELETE, download, bulk, classes)
  const mgr1PatchOther = await fetch(`${baseUrl}/api/admin/orders/${createdOrder.id}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${mgr1Token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'printing' })
  });
  assert.equal(mgr1PatchOther.status, 403);

  const mgr1DeleteOther = await fetch(`${baseUrl}/api/admin/orders/${createdOrder.id}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${mgr1Token}` }
  });
  assert.equal(mgr1DeleteOther.status, 403);

  const mgr1DlOther = await fetch(`${baseUrl}/api/admin/orders/${createdOrder.id}/download`, {
    headers: { Authorization: `Bearer ${mgr1Token}` }
  });
  assert.equal(mgr1DlOther.status, 403);

  const mgr1BulkMixed = await fetch(`${baseUrl}/api/admin/orders/bulk`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${mgr1Token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'mark_printing', ids: [ownOrder.id, createdOrder.id] })
  });
  assert.equal(mgr1BulkMixed.status, 403);

  const mgr1CreateClass = await fetch(`${baseUrl}/api/admin/classes`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${mgr1Token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: 'NEW_CLASS' })
  });
  assert.equal(mgr1CreateClass.status, 403);
});
