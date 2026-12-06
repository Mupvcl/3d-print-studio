function wrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function isQuotedPrice(val) {
  return val !== null && val !== undefined && val !== '' && !Number.isNaN(Number(val));
}

async function getSessionFromReq(req, dbApi) {
  let token = '';
  const auth = req.headers.authorization || '';
  if (auth.toLowerCase().startsWith('bearer ')) {
    token = auth.slice(7).trim();
  }
  if (!token || token.startsWith('__SYSTEM_')) return null;

  const [sess, managers] = await Promise.all([
    dbApi.getSession(token),
    dbApi.getManagers()
  ]);
  if (!sess) return null;

  if (sess.expiresAt && new Date(sess.expiresAt).getTime() < Date.now()) {
    await dbApi.deleteSession(token);
    return null;
  }

  const mgr = managers.find((m) => m.id === sess.managerId);
  if (!mgr || !mgr.active) return null;

  sess.name = mgr.name;
  sess.role = mgr.role;
  return sess;
}

function createAuthMiddleware(dbApi) {
  const requireManager = wrap(async (req, res, next) => {
    const sess = await getSessionFromReq(req, dbApi);
    if (!sess) {
      return res.status(401).json({ error: 'Bạn cần đăng nhập tài khoản Quản lý để thực hiện thao tác này.' });
    }
    req.managerSession = sess;
    next();
  });

  function requireOwner(req, res, next) {
    if (!req.managerSession || req.managerSession.role !== 'owner') {
      return res.status(403).json({ error: 'Chỉ Chủ xưởng mới có quyền thực hiện thao tác này.' });
    }
    next();
  }

  return { requireManager, requireOwner };
}

async function auditAction(dbApi, session, action, targetId = '', details = '') {
  if (!dbApi.addAuditLog) return;
  await dbApi.addAuditLog({
    actorId: session ? session.managerId : 'SYSTEM',
    actorName: session ? session.name : 'System',
    action,
    targetId,
    details
  }).catch(() => {});
}

async function deductFilamentForOrder(order, dbApi, nowIso) {
  if (!order || order.filamentDeducted || !dbApi.getSpools || !dbApi.updateSpool) {
    return null;
  }
  const weightPerUnit = Number(order.weightGrams || 0);
  const qty = Math.max(1, Number(order.quantity || 1));
  const usedGrams = Math.round(weightPerUnit * qty * 10) / 10;
  if (!usedGrams || usedGrams <= 0) return null;

  const spools = await dbApi.getSpools();
  const activeSpools = spools.filter((s) => s.active !== false && Number(s.remainingGrams || 0) > 0);
  if (activeSpools.length === 0) return null;

  const matLower = String(order.material || 'PLA').trim().toLowerCase();
  const colorLower = String(order.color || '').trim().toLowerCase();

  // Match material + color first, then material alone
  const matched = activeSpools.find((s) =>
    String(s.material || '').trim().toLowerCase() === matLower
    && colorLower
    && String(s.color || '').trim().toLowerCase() === colorLower
  ) || activeSpools.find((s) =>
    String(s.material || '').trim().toLowerCase() === matLower
  );

  if (!matched) return null;
  const nextRemaining = Math.max(0, Math.round((Number(matched.remainingGrams || 0) - usedGrams) * 10) / 10);
  await dbApi.updateSpool(matched.id, { remainingGrams: nextRemaining, updatedAt: nowIso() });
  await dbApi.updateOrder(order.id, { filamentDeducted: true, updatedAt: nowIso() });
  return { spoolId: matched.id, spoolName: matched.name, usedGrams, nextRemaining };
}

async function finalizePrintedOrders(orders, { dbApi, mailer, nowIso, baseUrl }) {
  const list = Array.isArray(orders) ? orders.filter(Boolean) : [];
  if (list.length === 0) return { mailResult: null, filamentDeductions: [] };

  const filamentDeductions = [];
  for (const ord of list) {
    const ded = await deductFilamentForOrder(ord, dbApi, nowIso);
    if (ded) filamentDeductions.push(ded);
  }

  const [settings, classes] = await Promise.all([dbApi.getSettings(), dbApi.getClasses()]);
  const classMap = new Map(classes.map((c) => [c.id, c.name]));
  const enriched = list.map((item) => ({
    ...item,
    className: (item.classId && classMap.get(item.classId)) || item.className
  }));
  const mailResult = await mailer.sendDoneEmailsForOrders(enriched, settings, baseUrl);
  return { mailResult, filamentDeductions };
}

module.exports = {
  wrap,
  isQuotedPrice,
  getSessionFromReq,
  createAuthMiddleware,
  auditAction,
  deductFilamentForOrder,
  finalizePrintedOrders
};
