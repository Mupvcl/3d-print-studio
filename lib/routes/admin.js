const express = require('express');
const path = require('path');
const { wrap, isQuotedPrice, auditAction, finalizePrintedOrders } = require('./shared');
const {
  normalizeTeamRole,
  getActivePrimaryOwner,
  getOrderCommissionBreakdown,
  getPayableForMember,
  buildSettlePatchForMember,
  isOrderAllCommissionSettled
} = require('../commission');

function sanitizeDownloadSegment(str) {
  return String(str || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function escapeCsvCell(val) {
  const s = String(val === null || val === undefined ? '' : val);
  return `"${s.replace(/"/g, '""')}"`;
}

function canAccessOrder(session, order) {
  return Boolean(session && order);
}

const ACCOUNTANT_ALLOWED_KEYS = new Set([
  'weightGrams',
  'printHours',
  'quotePrice',
  'quoteNote',
  'status',
  'errorReason',
  'sendErrorEmail',
  'skipAutoMail',
  'sendQuoteMail',
  'skipQuoteMail'
]);

const TECHNICIAN_ALLOWED_KEYS = new Set([
  'status',
  'isPrinted',
  'printerName',
  'errorReason',
  'sendErrorEmail',
  'skipAutoMail'
]);

function createAdminRouter({ dbApi, mailer, security, parsers, nowIso, newId, requireManager, requireOwner }) {
  const router = express.Router();

  router.get('/api/admin/dashboard', requireManager, wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const includeArchived = req.query.includeArchived === '1';
    const [settings, classes, allOrders, managers, invites, expenses, backupMeta, spools, webhookLogs, auditLogs] = await Promise.all([
      dbApi.getSettings(),
      dbApi.getClasses(),
      dbApi.getOrders(),
      dbApi.getManagers(),
      dbApi.getInvites(),
      dbApi.getExpenses(),
      dbApi.getBackupMeta(),
      dbApi.getSpools ? dbApi.getSpools() : Promise.resolve([]),
      dbApi.getWebhookLogs ? dbApi.getWebhookLogs(40) : Promise.resolve([]),
      dbApi.getAuditLogs ? dbApi.getAuditLogs(50) : Promise.resolve([])
    ]);

    const normRole = normalizeTeamRole(req.managerSession.role);
    const isOwner = normRole === 'owner';

    const classMap = new Map(classes.map((c) => [c.id, c.name]));
    const cutoffMs = Date.now() - 90 * 86400 * 1000;
    let archivedCount = 0;

    const orders = [];
    for (const o of allOrders) {
      if (o.classId && classMap.has(o.classId)) o.className = classMap.get(o.classId);
      const isClosedDone = Boolean(o.isPrinted && o.isPaid && isOrderAllCommissionSettled(o));
      const ts = Date.parse(o.createdAt || '') || Date.now();
      if (!includeArchived && isClosedDone && ts < cutoffMs) {
        archivedCount++;
        continue;
      }
      orders.push(o);
    }

    const safeManagers = managers.map((m) => {
      const mNormRole = normalizeTeamRole(m.role);
      const canSeeBank = isOwner || m.id === req.managerSession.managerId;
      return {
        id: m.id,
        username: m.username,
        name: m.name,
        role: mNormRole,
        active: m.active,
        bankCode: canSeeBank ? (m.bankCode || '') : '',
        bankAccountNo: canSeeBank ? (m.bankAccountNo || '') : '',
        bankAccountName: canSeeBank ? (m.bankAccountName || '') : '',
        commissionRate: (isOwner || m.id === req.managerSession.managerId)
          ? (m.commissionRate !== null && m.commissionRate !== undefined ? Number(m.commissionRate) : null)
          : null,
        createdAt: m.createdAt,
        createdBy: m.createdBy
      };
    });

    const safeSettings = isOwner ? settings : { ...settings, webhookSecret: '' };

    res.json({
      session: { ...req.managerSession, role: normRole },
      settings: safeSettings,
      classes,
      orders,
      archivedCount,
      managers: safeManagers,
      invites: isOwner ? invites : [],
      expenses: isOwner ? expenses : [],
      spools: isOwner ? spools : [],
      webhookLogs: isOwner ? webhookLogs : [],
      auditLogs: isOwner ? auditLogs : [],
      cloudMode: dbApi.isCloud(),
      mailStatus: mailer.getMailStatus(),
      cronProtected: Boolean(process.env.CRON_SECRET),
      backupMeta: isOwner ? backupMeta : { lastBackupAt: backupMeta.lastBackupAt, summary: backupMeta.summary }
    });
  }));

  router.get('/api/admin/logs', requireManager, requireOwner, wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const [webhookLogs, auditLogs] = await Promise.all([
      dbApi.getWebhookLogs ? dbApi.getWebhookLogs(80) : Promise.resolve([]),
      dbApi.getAuditLogs ? dbApi.getAuditLogs(80) : Promise.resolve([])
    ]);
    res.json({ webhookLogs, auditLogs });
  }));

  router.post('/api/admin/orders/bulk', requireManager, wrap(async (req, res) => {
    const action = String(req.body.action || '');
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map(String) : [];
    const printerNameInput = req.body.printerName !== undefined ? String(req.body.printerName || '').trim() : undefined;
    if (ids.length === 0) return res.status(400).json({ error: 'Chưa chọn đơn nào.' });

    const normRole = normalizeTeamRole(req.managerSession.role);
    const isOwner = normRole === 'owner';

    if (normRole === 'accountant') {
      return res.status(403).json({ error: 'Tài khoản Kế toán chỉ kiểm tra file, báo giá và báo lỗi file.' });
    }
    if (!isOwner && !['mark_on_bed', 'mark_printing', 'mark_done', 'mark_delivered'].includes(action)) {
      return res.status(403).json({ error: 'Chỉ Quản lý mới có quyền xác nhận thanh toán, phân công hoặc quyết toán hoa hồng.' });
    }

    const targetOrders = await Promise.all(ids.map((id) => dbApi.getOrderById(id)));
    if (normRole === 'technician') {
      if (targetOrders.some((o) => o && !o.isPaid)) {
        return res.status(403).json({ error: 'Kỹ thuật chỉ thao tác được với đơn đã chuyển khoản (mục Đã chuyển khoản).' });
      }
      if (targetOrders.some((o) => o && o.assignedToId && o.assignedToId !== req.managerSession.managerId)) {
        return res.status(403).json({ error: 'Có đơn đang do kỹ thuật viên khác phụ trách. Chỉ Quản lý mới có thể chuyển người.' });
      }
    }

    const managers = await dbApi.getManagers();
    const primaryOwner = getActivePrimaryOwner(managers);

    let assignTarget = { id: '', name: '' };
    if (action === 'assign_printer') {
      const aid = String(req.body.assignedToId || '').trim();
      if (aid) {
        const found = managers.find((m) => m.id === aid && m.active !== false);
        if (!found) return res.status(400).json({ error: 'Không tìm thấy người in hợp lệ.' });
        assignTarget = { id: found.id, name: found.name };
      }
    }

    let updated = 0;
    let skippedUnquoted = 0;
    const newlyPrintedIds = [];

    for (let idx = 0; idx < ids.length; idx++) {
      const id = ids[idx];
      const existing = targetOrders[idx];
      if (!existing) continue;
      const patch = { updatedAt: nowIso() };
      if ((existing.commissionModel || 'split_3') === 'split_3' && !existing.managerId && primaryOwner) {
        patch.managerId = primaryOwner.id;
        patch.managerName = primaryOwner.name;
      }

      if (action === 'mark_done') {
        if (!isQuotedPrice(existing.quotePrice)) {
          skippedUnquoted++;
          continue;
        }
        const wasPrinted = Boolean(existing.isPrinted || existing.status === 'done' || existing.status === 'delivered');
        patch.status = 'done';
        patch.isPrinted = true;
        patch.errorReason = '';
        patch.printedAt = nowIso();
        patch.printedBy = req.managerSession.name;
        if (!existing.assignedToId) {
          patch.assignedToId = req.managerSession.managerId;
          patch.assignedToName = req.managerSession.name;
        }
        if (!wasPrinted) newlyPrintedIds.push(id);
      } else if (action === 'mark_on_bed') {
        patch.status = 'on_bed';
        patch.isPrinted = false;
        patch.errorReason = '';
        if (printerNameInput !== undefined) patch.printerName = printerNameInput;
        if (!existing.assignedToId) {
          patch.assignedToId = req.managerSession.managerId;
          patch.assignedToName = req.managerSession.name;
        }
      } else if (action === 'mark_printing') {
        patch.status = 'printing';
        patch.isPrinted = false;
        patch.errorReason = '';
        if (printerNameInput !== undefined) patch.printerName = printerNameInput;
        if (!existing.assignedToId) {
          patch.assignedToId = req.managerSession.managerId;
          patch.assignedToName = req.managerSession.name;
        }
      } else if (action === 'mark_delivered') {
        if (!isQuotedPrice(existing.quotePrice)) {
          skippedUnquoted++;
          continue;
        }
        patch.status = 'delivered';
        patch.isPrinted = true;
        patch.errorReason = '';
        patch.printedAt = existing.printedAt || nowIso();
        if (!existing.assignedToId) {
          patch.assignedToId = req.managerSession.managerId;
          patch.assignedToName = req.managerSession.name;
        }
      } else if (action === 'mark_paid') {
        patch.isPaid = true;
        patch.paymentMethod = 'transfer';
        patch.paidAt = existing.paidAt || nowIso();
      } else if (action === 'mark_paid_cash') {
        patch.isPaid = true;
        patch.paymentMethod = 'cash';
        patch.paidAt = existing.paidAt || nowIso();
      } else if (action === 'settle_commission') {
        if ((existing.commissionModel || 'split_3') === 'split_3') {
          if (existing.quotedById) {
            patch.quoteCommissionPaid = true;
            patch.quoteCommissionPaidAt = nowIso();
          }
          if (existing.assignedToId) {
            patch.commissionPaid = true;
            patch.commissionPaidAt = nowIso();
          }
          if (existing.managerId || patch.managerId) {
            patch.managerCommissionPaid = true;
            patch.managerCommissionPaidAt = nowIso();
          }
        } else {
          patch.commissionPaid = true;
          patch.commissionPaidAt = nowIso();
        }
      } else if (action === 'assign_printer') {
        patch.assignedToId = assignTarget.id;
        patch.assignedToName = assignTarget.name;
      } else {
        continue;
      }
      const r = await dbApi.updateOrder(id, patch);
      if (r) updated++;
    }

    await auditAction(dbApi, req.managerSession, `bulk_${action}`, `${updated}_orders`, ids.slice(0, 6).join(','));

    let mailResult = null;
    let filamentDeductions = [];
    if (action === 'mark_done' && newlyPrintedIds.length > 0) {
      const freshOrders = await dbApi.getOrders();
      const idSet = new Set(newlyPrintedIds);
      const targets = freshOrders.filter((item) => idSet.has(item.id) && item.isPrinted);
      const finRes = await finalizePrintedOrders(targets, {
        dbApi,
        mailer,
        nowIso,
        baseUrl: mailer.resolveBaseUrl(req)
      });
      mailResult = finRes.mailResult;
      filamentDeductions = finRes.filamentDeductions;
    }

    res.json({ updated, skippedUnquoted, mailResult, filamentDeductions });
  }));

  router.patch('/api/admin/orders/:id', requireManager, wrap(async (req, res) => {
    const o = await dbApi.getOrderById(req.params.id);
    if (!o) return res.status(404).json({ error: 'Không tìm thấy đơn hàng.' });
    const wasPrintedBefore = Boolean(o.isPrinted || o.status === 'done' || o.status === 'delivered');

    const body = req.body || {};
    const normRole = normalizeTeamRole(req.managerSession.role);
    const isOwner = normRole === 'owner';
    const bodyKeys = Object.keys(body);

    if (normRole === 'accountant') {
      const allowedAll = bodyKeys.length > 0 && bodyKeys.every((k) => ACCOUNTANT_ALLOWED_KEYS.has(k));
      if (!allowedAll || ('status' in body && body.status !== 'error')) {
        return res.status(403).json({ error: 'Kế toán chỉ được xem file, báo giá và báo lỗi file.' });
      }
      const editingQuote = ['quotePrice', 'weightGrams', 'printHours', 'quoteNote'].some((k) => k in body);
      if (editingQuote) {
        if (o.isPaid || o.isPrinted) {
          return res.status(403).json({ error: 'Đơn đã thanh toán hoặc đã in, chỉ Quản lý mới được chỉnh sửa báo giá.' });
        }
        if (o.quotedById && o.quotedById !== req.managerSession.managerId) {
          return res.status(403).json({ error: 'Đơn này đã được Kế toán khác báo giá.' });
        }
      }
    } else if (normRole === 'technician') {
      const allowedAll = bodyKeys.length > 0 && bodyKeys.every((k) => TECHNICIAN_ALLOWED_KEYS.has(k));
      if (!allowedAll) {
        return res.status(403).json({ error: 'Kỹ thuật chỉ được cập nhật trạng thái bàn in, máy in và báo lỗi file.' });
      }
      if (!o.isPaid) {
        return res.status(403).json({ error: 'Đơn này chưa thanh toán — Kỹ thuật chỉ xem ước lượng, chưa được đưa lên bàn in.' });
      }
      if (o.assignedToId && o.assignedToId !== req.managerSession.managerId) {
        return res.status(403).json({ error: 'Đơn này đang do kỹ thuật viên khác phụ trách.' });
      }
    }

    const managers = await dbApi.getManagers();
    const patch = { updatedAt: nowIso() };
    if ((o.commissionModel || 'split_3') === 'split_3' && !o.managerId && !('managerId' in body)) {
      const fallbackOwner = isOwner
        ? managers.find((m) => m.id === req.managerSession.managerId)
        : getActivePrimaryOwner(managers);
      if (fallbackOwner) {
        patch.managerId = fallbackOwner.id;
        patch.managerName = fallbackOwner.name;
      }
    }

    const effectivePrice = 'quotePrice' in body ? body.quotePrice : o.quotePrice;
    const markingPrinted = Boolean(body.isPrinted === true || body.status === 'done' || body.status === 'delivered');
    if (markingPrinted && !isQuotedPrice(effectivePrice)) {
      return res.status(400).json({ error: 'Vui lòng báo giá cho đơn hàng trước khi tích đã in xong!' });
    }

    if (body.isPrinted !== undefined && body.isPrinted !== null) {
      const printed = Boolean(body.isPrinted);
      patch.isPrinted = printed;
      if (printed) {
        if (o.status !== 'delivered') patch.status = 'done';
        patch.errorReason = '';
        patch.printedAt = nowIso();
        patch.printedBy = req.managerSession.name;
        if (!o.assignedToId && !body.assignedToId) {
          patch.assignedToId = req.managerSession.managerId;
          patch.assignedToName = req.managerSession.name;
        }
      } else {
        if (o.status === 'done' || o.status === 'delivered') patch.status = 'pending';
        patch.printedAt = '';
      }
    }

    if (body.isPaid !== undefined && body.isPaid !== null) {
      if (!isOwner) {
        return res.status(403).json({ error: 'Chỉ Quản lý mới được xác nhận trạng thái thanh toán.' });
      }
      patch.isPaid = Boolean(body.isPaid);
      if (!patch.isPaid) {
        patch.paymentMethod = '';
        patch.paidAt = '';
      } else {
        if (!body.paymentMethod && !o.paymentMethod) patch.paymentMethod = 'transfer';
        patch.paidAt = o.paidAt || nowIso();
      }
    }

    if ('paymentMethod' in body) {
      if (!isOwner) {
        return res.status(403).json({ error: 'Chỉ Quản lý mới được đổi hình thức thanh toán.' });
      }
      const pm = String(body.paymentMethod || '').trim();
      if (pm === 'cash' || pm === 'transfer') {
        patch.paymentMethod = pm;
        patch.isPaid = true;
        patch.paidAt = o.paidAt || nowIso();
      } else if (pm === '') {
        patch.paymentMethod = '';
        patch.isPaid = false;
        patch.paidAt = '';
      }
    }

    if (body.commissionPaid !== undefined && body.commissionPaid !== null) {
      if (!isOwner) {
        return res.status(403).json({ error: 'Chỉ Quản lý mới được quyết toán hoa hồng.' });
      }
      patch.commissionPaid = Boolean(body.commissionPaid);
      patch.commissionPaidAt = patch.commissionPaid ? nowIso() : '';
    }
    if (body.quoteCommissionPaid !== undefined && body.quoteCommissionPaid !== null) {
      if (!isOwner) return res.status(403).json({ error: 'Chỉ Quản lý mới được quyết toán hoa hồng.' });
      patch.quoteCommissionPaid = Boolean(body.quoteCommissionPaid);
      patch.quoteCommissionPaidAt = patch.quoteCommissionPaid ? nowIso() : '';
    }
    if (body.managerCommissionPaid !== undefined && body.managerCommissionPaid !== null) {
      if (!isOwner) return res.status(403).json({ error: 'Chỉ Quản lý mới được quyết toán hoa hồng.' });
      patch.managerCommissionPaid = Boolean(body.managerCommissionPaid);
      patch.managerCommissionPaidAt = patch.managerCommissionPaid ? nowIso() : '';
    }

    const resolveMemberField = (rawId) => {
      const tid = String(rawId || '').trim();
      if (!tid) return { id: '', name: '' };
      const found = managers.find((m) => m.id === tid && m.active !== false);
      return found ? { id: found.id, name: found.name } : null;
    };

    if ('assignedToId' in body) {
      if (!isOwner) {
        return res.status(403).json({ error: 'Chỉ Quản lý mới được phân công lại kỹ thuật viên.' });
      }
      const resM = resolveMemberField(body.assignedToId);
      if (resM) {
        patch.assignedToId = resM.id;
        patch.assignedToName = resM.name;
      }
      await auditAction(dbApi, req.managerSession, 'assign_printer', o.id, patch.assignedToName || 'Chưa gán');
    }
    if ('quotedById' in body) {
      if (!isOwner) return res.status(403).json({ error: 'Chỉ Quản lý mới được gán người báo giá.' });
      const resM = resolveMemberField(body.quotedById);
      if (resM) {
        patch.quotedById = resM.id;
        patch.quotedBy = resM.name;
      }
    }
    if ('managerId' in body) {
      if (!isOwner) return res.status(403).json({ error: 'Chỉ Quản lý mới được gán người quản lý đơn.' });
      const resM = resolveMemberField(body.managerId);
      if (resM) {
        patch.managerId = resM.id;
        patch.managerName = resM.name;
      }
    }

    if ('printerName' in body) {
      patch.printerName = String(body.printerName || '').trim();
    }

    if (body.status && ['pending', 'on_bed', 'printing', 'done', 'delivered', 'error'].includes(body.status)) {
      patch.status = body.status;
      patch.isPrinted = body.status === 'done' || body.status === 'delivered';
      if (body.status === 'error') {
        patch.isPrinted = false;
      } else if (body.errorReason === undefined) {
        patch.errorReason = '';
      }
      if (['on_bed', 'printing', 'done', 'delivered'].includes(body.status) && !o.assignedToId && !patch.assignedToId) {
        patch.assignedToId = req.managerSession.managerId;
        patch.assignedToName = req.managerSession.name;
      }
      if (patch.isPrinted && !o.printedAt) {
        patch.printedAt = nowIso();
        patch.printedBy = req.managerSession.name;
      }
    }

    if ('errorReason' in body) patch.errorReason = String(body.errorReason || '').trim();
    if ('weightGrams' in body) {
      if (body.weightGrams === null || body.weightGrams === '') patch.weightGrams = null;
      else {
        const g = Number(body.weightGrams);
        if (!Number.isNaN(g) && g >= 0) patch.weightGrams = g;
      }
    }
    if ('printHours' in body) {
      if (body.printHours === null || body.printHours === '') patch.printHours = null;
      else {
        const h = Number(body.printHours);
        if (!Number.isNaN(h) && h >= 0) patch.printHours = h;
      }
    }
    if ('quotePrice' in body) {
      if (body.quotePrice === null || body.quotePrice === '') {
        patch.quotePrice = null;
      } else {
        const p = Number(body.quotePrice);
        if (!Number.isNaN(p) && p >= 0) {
          patch.quotePrice = p;
          if (!('quotedById' in patch) && (normRole === 'accountant' || !o.quotedById)) {
            patch.quotedBy = req.managerSession.name;
            patch.quotedById = req.managerSession.managerId;
          } else if (!o.quotedBy) {
            patch.quotedBy = req.managerSession.name;
          }
        }
      }
    }
    if (body.quoteNote !== undefined && body.quoteNote !== null) {
      patch.quoteNote = String(body.quoteNote).trim();
    }
    if (body.classId) {
      const classes = await dbApi.getClasses();
      const newCls = classes.find((c) => c.id === String(body.classId));
      if (newCls && newCls.id !== o.classId) {
        patch.classId = newCls.id;
        patch.className = newCls.name;
      }
    }

    const updated = await dbApi.updateOrder(o.id, patch);

    if ('quotePrice' in body || 'isPaid' in body || 'paymentMethod' in body || body.status === 'error') {
      await auditAction(dbApi, req.managerSession, 'update_order', o.id, Object.keys(body).join(','));
    }

    let mailResult = null;
    let errorMailResult = null;
    let quoteMailResult = null;
    let filamentDeductions = [];
    if (!wasPrintedBefore && updated && updated.isPrinted) {
      const finRes = await finalizePrintedOrders([updated], {
        dbApi,
        mailer,
        nowIso,
        baseUrl: mailer.resolveBaseUrl(req)
      });
      mailResult = finRes.mailResult;
      filamentDeductions = finRes.filamentDeductions;
    } else if (
      updated
      && updated.status === 'error'
      && body.skipAutoMail !== true
      && (body.sendErrorEmail === true || o.status !== 'error' || String(o.errorReason || '').trim() !== String(updated.errorReason || '').trim())
      && typeof mailer.sendErrorEmailForOrder === 'function'
    ) {
      const [settings, classes] = await Promise.all([dbApi.getSettings(), dbApi.getClasses()]);
      const classMap = new Map(classes.map((c) => [c.id, c.name]));
      const enrichedErrOrder = {
        ...updated,
        className: (updated.classId && classMap.get(updated.classId)) || updated.className
      };
      errorMailResult = await mailer.sendErrorEmailForOrder(enrichedErrOrder, settings, mailer.resolveBaseUrl(req));
    } else if (
      updated
      && 'quotePrice' in body
      && isQuotedPrice(updated.quotePrice)
      && Number(updated.quotePrice) > 0
      && !updated.isPaid
      && !updated.isPrinted
      && updated.status !== 'error'
      && body.skipQuoteMail !== true
      && (body.sendQuoteMail === true || !isQuotedPrice(o.quotePrice) || Number(o.quotePrice) !== Number(updated.quotePrice))
      && typeof mailer.sendQuoteEmailForOrder === 'function'
    ) {
      const [settings, classes] = await Promise.all([dbApi.getSettings(), dbApi.getClasses()]);
      const classMap = new Map(classes.map((c) => [c.id, c.name]));
      const enrichedQuoteOrder = {
        ...updated,
        className: (updated.classId && classMap.get(updated.classId)) || updated.className
      };
      quoteMailResult = await mailer.sendQuoteEmailForOrder(enrichedQuoteOrder, settings, mailer.resolveBaseUrl(req));
    }
    res.json({ order: updated, mailResult, errorMailResult, quoteMailResult, filamentDeductions });
  }));

  router.get('/api/admin/orders/:id/download', requireManager, wrap(async (req, res) => {
    const o = await dbApi.getOrderById(req.params.id);
    if (!o) return res.status(404).json({ error: 'Không tìm thấy đơn hàng.' });
    if (!canAccessOrder(req.managerSession, o)) {
      return res.status(403).json({ error: 'Bạn chỉ có quyền tải file của các đơn hàng có tên mình quản lý.' });
    }

    const parsed = security.extractDriveFileId(o.driveLink);
    if (parsed.error) return res.status(400).json({ error: parsed.error });

    const MAX_BYTES = Math.floor(4.2 * 1024 * 1024);
    let driveUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(parsed.fileId)}`;
    let driveRes = await fetch(driveUrl, { redirect: 'follow' });

    const contentType = (driveRes.headers.get('content-type') || '').toLowerCase();
    if (contentType.includes('text/html')) {
      const html = await driveRes.text();
      const confirmMatch = html.match(/name="confirm"\s+value="([^"]+)"/i) || html.match(/confirm=([0-9A-Za-z_-]+)/i);
      const uuidMatch = html.match(/name="uuid"\s+value="([^"]+)"/i);
      if (confirmMatch) {
        let confirmUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(parsed.fileId)}&export=download&confirm=${encodeURIComponent(confirmMatch[1])}`;
        if (uuidMatch) confirmUrl += `&uuid=${encodeURIComponent(uuidMatch[1])}`;
        driveRes = await fetch(confirmUrl, { redirect: 'follow' });
        const ct2 = (driveRes.headers.get('content-type') || '').toLowerCase();
        if (ct2.includes('text/html')) {
          return res.status(403).json({ error: 'Không tải tự động được (file có thể chưa bật quyền xem công khai). Hãy bấm "Drive"!' });
        }
      } else {
        return res.status(403).json({ error: 'File Google Drive chưa bật quyền "Bất kỳ ai có đường liên kết". Hãy bấm "Drive" để mở trực tiếp!' });
      }
    }

    const lenHeader = Number(driveRes.headers.get('content-length') || 0);
    if (lenHeader > MAX_BYTES) {
      return res.status(413).json({ error: 'File lớn hơn 4.2MB (vượt giới hạn Vercel Free). Hãy bấm "Drive" để tải trực tiếp!' });
    }

    const buf = Buffer.from(await driveRes.arrayBuffer());
    if (buf.length > MAX_BYTES) {
      return res.status(413).json({ error: 'File lớn hơn 4.2MB (vượt giới hạn Vercel Free). Hãy bấm "Drive" để tải trực tiếp!' });
    }

    const driveCd = driveRes.headers.get('content-disposition') || '';
    const driveOrigName = parsers.parseContentDispositionFilename(driveCd);
    const driveExt = path.extname(driveOrigName || '');
    const orderExt = path.extname(o.fileName || '');
    const ext = driveExt || orderExt || '.stl';

    const cleanStudent = sanitizeDownloadSegment(o.studentName) || 'Khach';
    const cleanSid = sanitizeDownloadSegment(o.studentId) || 'MSSV';
    const rawDetail = (o.fileName && o.fileName !== 'File in 3D')
      ? path.basename(o.fileName, path.extname(o.fileName))
      : (driveOrigName ? path.basename(driveOrigName, driveExt) : '');
    const cleanDetail = sanitizeDownloadSegment(rawDetail);
    const finalName = cleanDetail ? `${cleanStudent} - ${cleanSid} - ${cleanDetail}${ext}` : `${cleanStudent} - ${cleanSid}${ext}`;

    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('X-Download-Filename', encodeURIComponent(finalName));
    res.setHeader('Content-Disposition', `attachment; filename="model${ext}"; filename*=UTF-8''${encodeURIComponent(finalName)}`);
    res.send(buf);
  }));

  router.delete('/api/admin/orders/:id', requireManager, wrap(async (req, res) => {
    if (normalizeTeamRole(req.managerSession.role) !== 'owner') {
      return res.status(403).json({ error: 'Chỉ Quản lý mới có quyền xóa đơn hàng.' });
    }
    const existing = await dbApi.getOrderById(req.params.id);
    if (!existing) return res.status(404).json({ error: 'Không tìm thấy đơn hàng.' });
    await dbApi.deleteOrder(req.params.id);
    await auditAction(dbApi, req.managerSession, 'delete_order', req.params.id, `${existing.studentId} - ${existing.fileName}`);
    res.json({ ok: true });
  }));

  // CLASSES
  router.post('/api/admin/classes', requireManager, wrap(async (req, res) => {
    if (req.managerSession.role !== 'owner') {
      return res.status(403).json({ error: 'Chỉ Chủ xưởng mới được tạo, sửa hoặc xóa lớp.' });
    }
    const name = String(req.body.name || '').trim();
    const description = String(req.body.description || '').trim();
    if (!name) return res.status(400).json({ error: 'Tên lớp không được để trống.' });
    const classes = await dbApi.getClasses();
    if (classes.some((c) => c.name.trim().toLowerCase() === name.toLowerCase())) {
      return res.status(400).json({ error: 'Tên lớp này đã tồn tại.' });
    }
    const cls = await dbApi.createClass({ id: newId('CLS'), name, description, createdAt: nowIso() });
    res.json({ cls });
  }));

  router.patch('/api/admin/classes/:id', requireManager, wrap(async (req, res) => {
    if (req.managerSession.role !== 'owner') {
      return res.status(403).json({ error: 'Chỉ Chủ xưởng mới được tạo, sửa hoặc xóa lớp.' });
    }
    const classes = await dbApi.getClasses();
    const cls = classes.find((c) => c.id === req.params.id);
    if (!cls) return res.status(404).json({ error: 'Không tìm thấy lớp.' });
    const newName = String(req.body.name || '').trim();
    const desc = req.body.description !== undefined ? String(req.body.description).trim() : null;
    if (!newName) return res.status(400).json({ error: 'Tên lớp mới không được để trống.' });

    const existingOther = classes.find((c) => c.id !== cls.id && c.name.trim().toLowerCase() === newName.toLowerCase());
    if (existingOther) {
      await dbApi.updateOrdersByClass(cls.id, existingOther.id, existingOther.name);
      await dbApi.deleteClass(cls.id);
      return res.json({ cls: existingOther, merged: true, message: `Đã gộp vào lớp ${existingOther.name}` });
    }

    const patch = { name: newName };
    if (desc !== null) patch.description = desc;
    await dbApi.updateClass(cls.id, patch);
    await dbApi.updateOrdersByClass(cls.id, cls.id, newName);
    cls.name = newName;
    if (desc !== null) cls.description = desc;
    res.json({ cls, merged: false, message: 'Đã đổi tên lớp thành công!' });
  }));

  router.delete('/api/admin/classes/:id', requireManager, wrap(async (req, res) => {
    if (req.managerSession.role !== 'owner') {
      return res.status(403).json({ error: 'Chỉ Chủ xưởng mới được tạo, sửa hoặc xóa lớp.' });
    }
    const [classes, orders] = await Promise.all([dbApi.getClasses(), dbApi.getOrders()]);
    const cls = classes.find((c) => c.id === req.params.id);
    if (!cls) return res.status(404).json({ error: 'Không tìm thấy lớp.' });
    if (orders.some((o) => o.classId === cls.id)) {
      return res.status(400).json({ error: 'Lớp vẫn còn đơn hàng, hãy chuyển hoặc xóa đơn trước khi xóa lớp.' });
    }
    await dbApi.deleteClass(cls.id);
    res.json({ ok: true });
  }));

  // TEAM
  router.post('/api/admin/team/create', requireManager, requireOwner, wrap(async (req, res) => {
    const name = String(req.body.name || '').trim();
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    const role = normalizeTeamRole(req.body.role);
    if (!name || !username || !password) return res.status(400).json({ error: 'Vui lòng nhập đầy đủ Tên, Tên đăng nhập và Mật khẩu.' });
    if (password.length < 4) return res.status(400).json({ error: 'Mật khẩu phải từ 4 ký tự trở lên.' });
    const managers = await dbApi.getManagers();
    if (managers.some((m) => m.username.toLowerCase() === username.toLowerCase())) {
      return res.status(400).json({ error: 'Tên đăng nhập đã tồn tại.' });
    }
    const mgr = await dbApi.createManager({
      id: newId('MGR'),
      username,
      name,
      passwordHash: security.hashPassword(password),
      role,
      active: true,
      createdAt: nowIso(),
      createdBy: req.managerSession.name
    });
    await auditAction(dbApi, req.managerSession, 'create_manager', mgr.id, `@${mgr.username} (${mgr.role})`);
    res.json({
      manager: { id: mgr.id, username: mgr.username, name: mgr.name, role: mgr.role, active: mgr.active, createdAt: mgr.createdAt, createdBy: mgr.createdBy }
    });
  }));

  router.post('/api/admin/team/invite', requireManager, requireOwner, wrap(async (req, res) => {
    const label = String(req.body.label || 'Nhân sự mới').trim();
    const role = normalizeTeamRole(req.body.role);
    const inv = await dbApi.createInvite({
      token: require('crypto').randomBytes(8).toString('hex'),
      label,
      role,
      createdBy: req.managerSession.name,
      createdAt: nowIso(),
      active: true,
      usedBy: '',
      usedAt: ''
    });
    res.json({ invite: inv });
  }));

  router.delete('/api/admin/team/invites/:token', requireManager, requireOwner, wrap(async (req, res) => {
    await dbApi.deleteInvite(req.params.token);
    res.json({ ok: true });
  }));

  router.patch('/api/admin/team/:id', requireManager, wrap(async (req, res) => {
    const managers = await dbApi.getManagers();
    const mgr = managers.find((m) => m.id === req.params.id);
    if (!mgr) return res.status(404).json({ error: 'Không tìm thấy quản lý.' });
    const isSelf = mgr.id === req.managerSession.managerId;
    const isOwner = req.managerSession.role === 'owner';
    if (!isOwner && !isSelf) return res.status(403).json({ error: 'Bạn chỉ có thể cập nhật số tài khoản của chính mình.' });

    const patch = {};
    if (req.body.active !== undefined && req.body.active !== null) {
      if (!isOwner) return res.status(403).json({ error: 'Chỉ Chủ xưởng mới được khóa/mở tài khoản.' });
      if (isSelf) return res.status(400).json({ error: 'Không thể tự khóa tài khoản đang đăng nhập.' });
      patch.active = Boolean(req.body.active);
      if (!patch.active) await dbApi.deleteSessionsByManager(mgr.id);
    }
    const normTeamRole = req.body.role !== undefined ? normalizeTeamRole(req.body.role) : null;
    if (normTeamRole && ['owner', 'accountant', 'technician'].includes(normTeamRole)) {
      if (!isOwner) return res.status(403).json({ error: 'Chỉ Quản lý mới được đổi vai trò.' });
      if (!isSelf) patch.role = normTeamRole;
    }
    const updatingBank = req.body.bankCode !== undefined || req.body.bankAccountNo !== undefined || req.body.bankAccountName !== undefined;
    if (updatingBank) {
      const bankCode = String(req.body.bankCode !== undefined ? req.body.bankCode : (mgr.bankCode || '')).trim().toUpperCase();
      const accNo = parsers.cleanBankAccountNo(req.body.bankAccountNo !== undefined ? req.body.bankAccountNo : (mgr.bankAccountNo || ''));
      if (!bankCode || !parsers.isValidBankAccountNo(accNo)) {
        return res.status(400).json({ error: 'Vui lòng chọn Ngân hàng và nhập đầy đủ Số tài khoản (6–20 ký tự, không dấu cách) trước khi lưu.' });
      }
      patch.bankCode = bankCode;
      patch.bankAccountNo = accNo;
      if (req.body.bankAccountName !== undefined) patch.bankAccountName = parsers.normalizeAsciiUpper(req.body.bankAccountName);
    }
    if ('commissionRate' in req.body) {
      if (!isOwner) return res.status(403).json({ error: 'Chỉ Chủ xưởng mới được chỉnh sửa tỷ lệ % hoa hồng.' });
      if (req.body.commissionRate === null || req.body.commissionRate === '') {
        patch.commissionRate = null;
      } else {
        const r = Number(req.body.commissionRate);
        if (Number.isNaN(r) || r < 0 || r > 100) return res.status(400).json({ error: 'Tỷ lệ hoa hồng phải nằm trong khoảng 0% đến 100%.' });
        patch.commissionRate = r;
      }
    }
    await dbApi.updateManager(mgr.id, patch);
    res.json({ ok: true });
  }));

  router.delete('/api/admin/team/:id', requireManager, requireOwner, wrap(async (req, res) => {
    const managers = await dbApi.getManagers();
    const mgr = managers.find((m) => m.id === req.params.id);
    if (!mgr) return res.status(404).json({ error: 'Không tìm thấy.' });
    if (mgr.id === req.managerSession.managerId) return res.status(400).json({ error: 'Không thể tự xóa chính mình.' });
    const activeOwners = managers.filter((m) => m.role === 'owner' && m.active).length;
    if (mgr.role === 'owner' && activeOwners <= 1) return res.status(400).json({ error: 'Phải giữ ít nhất 1 Chủ xưởng (owner).' });
    await dbApi.deleteManager(mgr.id);
    await auditAction(dbApi, req.managerSession, 'delete_manager', mgr.id, `@${mgr.username}`);
    res.json({ ok: true });
  }));

  // COMMISSION
  router.get('/api/admin/commission/status', requireManager, wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const managerId = String(req.query.managerId || '').trim();
    const orderIds = String(req.query.orderIds || '').split(',').map((s) => s.trim()).filter(Boolean);
    const [settings, orders, managers] = await Promise.all([
      dbApi.getSettings(),
      dbApi.getOrders(),
      dbApi.getManagers()
    ]);
    const mgrMap = new Map(managers.map((m) => [m.id, m]));
    const defaultRate = Number(settings.commissionRate ?? 30);
    const isOwner = normalizeTeamRole(req.managerSession.role) === 'owner';

    if (managerId && !isOwner && managerId !== req.managerSession.managerId) {
      return res.status(403).json({ error: 'Bạn chỉ có thể kiểm tra hoa hồng của chính mình.' });
    }

    if (orderIds.length > 0) {
      const idSet = new Set(orderIds);
      const matched = orders.filter((o) => idSet.has(o.id));
      const settledCount = matched.filter((o) => {
        if (managerId) {
          const p = getPayableForMember(o, managerId, mgrMap, defaultRate);
          return p.totalAmount > 0 && p.unpaidAmount === 0;
        }
        return isOrderAllCommissionSettled(o);
      }).length;
      return res.json({ settled: matched.length > 0 && settledCount >= matched.length, settledCount, totalCount: matched.length });
    }
    if (managerId) {
      const unpaid = orders.filter((o) => {
        if (!o.isPrinted || !o.isPaid || Number(o.quotePrice || 0) <= 0) return false;
        return getPayableForMember(o, managerId, mgrMap, defaultRate).unpaidAmount > 0;
      });
      return res.json({ settled: unpaid.length === 0, unpaidCount: unpaid.length });
    }
    res.status(400).json({ error: 'Thiếu managerId hoặc orderIds.' });
  }));

  router.post('/api/admin/commission/settle', requireManager, requireOwner, wrap(async (req, res) => {
    const orderIds = Array.isArray(req.body.orderIds) ? req.body.orderIds.map(String) : [];
    const managerId = String(req.body.managerId || '').trim();
    const slot = String(req.body.slot || '').trim();
    const now = nowIso();
    let settled = 0;

    const orders = await dbApi.getOrders();
    const targets = orderIds.length > 0
      ? orders.filter((o) => orderIds.includes(o.id))
      : orders.filter((o) => o.isPrinted && o.isPaid && Number(o.quotePrice || 0) > 0);

    for (const o of targets) {
      let patch = {};
      if (slot === 'quote' && o.quotedById && !o.quoteCommissionPaid) {
        patch = { quoteCommissionPaid: true, quoteCommissionPaidAt: now };
      } else if (slot === 'tech' && o.assignedToId && !o.commissionPaid) {
        patch = { commissionPaid: true, commissionPaidAt: now };
      } else if (slot === 'manager' && o.managerId && !o.managerCommissionPaid) {
        patch = { managerCommissionPaid: true, managerCommissionPaidAt: now };
      } else if (managerId) {
        patch = buildSettlePatchForMember(o, managerId, now);
      } else if (orderIds.length > 0) {
        if (o.quotedById && !o.quoteCommissionPaid) {
          patch.quoteCommissionPaid = true;
          patch.quoteCommissionPaidAt = now;
        }
        if (o.assignedToId && !o.commissionPaid) {
          patch.commissionPaid = true;
          patch.commissionPaidAt = now;
        }
        if (o.managerId && !o.managerCommissionPaid) {
          patch.managerCommissionPaid = true;
          patch.managerCommissionPaidAt = now;
        }
      }

      if (Object.keys(patch).length > 0) {
        patch.updatedAt = now;
        const updated = await dbApi.updateOrder(o.id, patch);
        if (updated) settled++;
      }
    }
    await auditAction(dbApi, req.managerSession, 'settle_commission', managerId || `${settled}_orders`, `settled=${settled}`);
    res.json({ settled });
  }));

  // EXPENSES
  router.post('/api/admin/expenses', requireManager, requireOwner, wrap(async (req, res) => {
    const title = String(req.body.title || '').trim();
    const amount = Number(req.body.amount);
    const note = String(req.body.note || '').trim();
    if (!title) return res.status(400).json({ error: 'Vui lòng nhập tên khoản chi.' });
    if (Number.isNaN(amount) || amount <= 0) return res.status(400).json({ error: 'Số tiền chi phải lớn hơn 0.' });
    const expense = await dbApi.createExpense({
      id: newId('EXP'),
      title,
      amount: Math.round(amount),
      note,
      createdBy: req.managerSession.name,
      createdAt: nowIso()
    });
    await auditAction(dbApi, req.managerSession, 'create_expense', expense.id, `${title}: ${expense.amount}`);
    res.json({ expense });
  }));

  router.delete('/api/admin/expenses/:id', requireManager, requireOwner, wrap(async (req, res) => {
    await dbApi.deleteExpense(req.params.id);
    await auditAction(dbApi, req.managerSession, 'delete_expense', req.params.id, '');
    res.json({ ok: true });
  }));

  // FILAMENT SPOOLS
  router.post('/api/admin/spools', requireManager, requireOwner, wrap(async (req, res) => {
    const material = String(req.body.material || 'PLA').trim() || 'PLA';
    const color = String(req.body.color || '').trim();
    const rawName = String(req.body.name || req.body.brand || '').trim();
    const name = rawName || [material, color].filter(Boolean).join(' ').trim();
    const initialGrams = Math.max(1, Number(req.body.initialGrams || 1000));
    const remainingGrams = req.body.remainingGrams !== undefined ? Math.max(0, Number(req.body.remainingGrams)) : initialGrams;
    const lowThresholdGrams = req.body.lowThresholdGrams !== undefined ? Math.max(0, Number(req.body.lowThresholdGrams)) : 150;
    if (!name) return res.status(400).json({ error: 'Vui lòng nhập tên cuộn nhựa.' });

    const spool = await dbApi.createSpool({
      id: newId('FIL'),
      name,
      material,
      color,
      initialGrams,
      remainingGrams,
      lowThresholdGrams,
      active: true,
      createdAt: nowIso(),
      updatedAt: nowIso()
    });
    res.status(201).json({ spool });
  }));

  router.patch('/api/admin/spools/:id', requireManager, requireOwner, wrap(async (req, res) => {
    const patch = { updatedAt: nowIso() };
    if (req.body.name !== undefined) patch.name = String(req.body.name || '').trim();
    if (req.body.material !== undefined) patch.material = String(req.body.material || 'PLA').trim();
    if (req.body.color !== undefined) patch.color = String(req.body.color || '').trim();
    if (req.body.remainingGrams !== undefined) patch.remainingGrams = Math.max(0, Number(req.body.remainingGrams || 0));
    if (req.body.lowThresholdGrams !== undefined) patch.lowThresholdGrams = Math.max(0, Number(req.body.lowThresholdGrams || 0));
    if (req.body.active !== undefined) patch.active = Boolean(req.body.active);

    const spool = await dbApi.updateSpool(req.params.id, patch);
    if (!spool) return res.status(404).json({ error: 'Không tìm thấy cuộn nhựa.' });
    res.json({ spool });
  }));

  router.delete('/api/admin/spools/:id', requireManager, requireOwner, wrap(async (req, res) => {
    await dbApi.deleteSpool(req.params.id);
    res.json({ ok: true });
  }));

  // SETTINGS & TEST EMAIL
  router.patch('/api/admin/settings', requireManager, requireOwner, wrap(async (req, res) => {
    const patch = {};
    if (req.body.companyName && String(req.body.companyName).trim()) patch.companyName = String(req.body.companyName).trim();
    if (req.body.announcement !== undefined) patch.announcement = String(req.body.announcement || '').trim();
    if (req.body.defaultMaterials !== undefined) patch.defaultMaterials = String(req.body.defaultMaterials || '').trim();
    if (req.body.printers !== undefined) patch.printers = String(req.body.printers || '').trim();
    if (req.body.strictClassList !== undefined) patch.strictClassList = Boolean(req.body.strictClassList);

    if (req.body.bankCode !== undefined || req.body.bankAccountNo !== undefined) {
      const bCode = String(req.body.bankCode !== undefined ? req.body.bankCode : '').trim().toUpperCase();
      const bNo = parsers.cleanBankAccountNo(req.body.bankAccountNo !== undefined ? req.body.bankAccountNo : '');
      if (bCode || bNo) {
        if (!bCode || !parsers.isValidBankAccountNo(bNo)) {
          return res.status(400).json({ error: 'Vui lòng chọn Ngân hàng và nhập đúng Số tài khoản (6–20 ký tự).' });
        }
      }
      if (req.body.bankCode !== undefined) patch.bankCode = bCode;
      if (req.body.bankAccountNo !== undefined) patch.bankAccountNo = bNo;
    }
    if (req.body.bankAccountName !== undefined) patch.bankAccountName = parsers.normalizeAsciiUpper(req.body.bankAccountName);
    if (req.body.pricePerGram !== undefined && !Number.isNaN(Number(req.body.pricePerGram))) patch.pricePerGram = Math.max(0, Number(req.body.pricePerGram));
    if (req.body.pricePerHour !== undefined && !Number.isNaN(Number(req.body.pricePerHour))) patch.pricePerHour = Math.max(0, Number(req.body.pricePerHour));
    if (req.body.baseFee !== undefined && !Number.isNaN(Number(req.body.baseFee))) patch.baseFee = Math.max(0, Number(req.body.baseFee));
    if (req.body.commissionRate !== undefined && !Number.isNaN(Number(req.body.commissionRate))) patch.commissionRate = Math.min(100, Math.max(0, Number(req.body.commissionRate)));
    if (req.body.openingBalance !== undefined && !Number.isNaN(Number(req.body.openingBalance))) patch.openingBalance = Math.round(Number(req.body.openingBalance));

    const settings = await dbApi.updateSettings(patch);
    await auditAction(dbApi, req.managerSession, 'update_settings', 'app_settings', Object.keys(patch).join(','));
    res.json({ settings });
  }));

  router.post('/api/admin/settings/webhook-secret', requireManager, requireOwner, wrap(async (req, res) => {
    const webhookSecret = require('crypto').randomBytes(12).toString('hex');
    const settings = await dbApi.updateSettings({ webhookSecret });
    await auditAction(dbApi, req.managerSession, 'rotate_webhook_secret', 'app_settings', '');
    res.json({ webhookSecret: settings.webhookSecret });
  }));

  router.post('/api/admin/settings/test-email', requireManager, requireOwner, wrap(async (req, res) => {
    const status = mailer.getMailStatus();
    if (!status.configured) {
      return res.status(400).json({ error: 'Chưa cấu hình biến môi trường GMAIL_USER và GMAIL_APP_PASSWORD trên Vercel.' });
    }
    const targetEmail = String((req.body && req.body.to) || status.senderEmail || '').trim();
    if (!mailer.isEmailAddress(targetEmail)) {
      return res.status(400).json({ error: 'Địa chỉ email nhận thử không hợp lệ!' });
    }
    const settings = await dbApi.getSettings();
    const studio = settings.companyName || 'Xưởng in 3D FPOLY';
    await mailer.sendMailMessage({
      to: targetEmail,
      fromName: studio,
      subject: `[${studio}] Kiểm tra gửi email tự động`,
      text: `Xin chào,\n\nĐây là email kiểm tra từ hệ thống ${studio}.\nNếu bạn nhận được email này nghĩa là chức năng tự động gửi mail khi tích Đã in xong đã hoạt động bình thường.\n\nTrân trọng,\n${studio}`
    });
    res.json({ ok: true, to: targetEmail, message: `Đã gửi email thử tới ${targetEmail}!` });
  }));

  // CSV EXPORT (UTF-8 BOM FOR EXCEL, OPTIONAL ?month=YYYY-MM)
  router.get('/api/admin/export/csv', requireManager, requireOwner, wrap(async (req, res) => {
    const scope = String(req.query.scope || 'orders');
    const rawMonth = String(req.query.month || '').trim();
    const monthFilter = /^\d{4}-\d{2}$/.test(rawMonth) ? rawMonth : '';
    const matchMonth = (isoStr) => !monthFilter || String(isoStr || '').slice(0, 7) === monthFilter;

    const [settings, allOrders, managers, allExpenses] = await Promise.all([
      dbApi.getSettings(),
      dbApi.getOrders(),
      dbApi.getManagers(),
      dbApi.getExpenses()
    ]);

    const orders = allOrders.filter((o) => matchMonth(o.createdAt));
    const expenses = allExpenses.filter((ex) => matchMonth(ex.createdAt));
    const mgrMap = new Map(managers.map((m) => [m.id, m]));
    const defaultRate = Number(settings.commissionRate ?? 30);
    const fileSuffix = monthFilter || nowIso().slice(0, 10);

    if (scope === 'finance') {
      const header = ['Loại', 'Ngày', 'Mã', 'Tên/Nội dung', 'Khách/Người tạo', 'Hình thức', 'Tiền gốc (đ)', 'Hoa hồng (đ)', 'Xưởng thực thu/chi (đ)'];
      const rows = [header.map(escapeCsvCell).join(',')];

      let totalGross = 0;
      let totalComm = 0;
      let totalShopNet = 0;

      for (const o of orders.filter((x) => x.isPaid && Number(x.quotePrice || 0) > 0)) {
        const bd = getOrderCommissionBreakdown(o, mgrMap, defaultRate);
        const price = bd.price;
        const comm = bd.totalComm;
        const net = bd.shopShare;
        totalGross += price;
        totalComm += comm;
        totalShopNet += net;
        rows.push([
          'Thu',
          (o.createdAt || '').slice(0, 10),
          o.id,
          o.fileName,
          `${o.studentName} (${o.studentId})`,
          o.paymentMethod === 'cash' ? 'Tiền mặt' : 'Chuyển khoản',
          price,
          comm,
          net
        ].map(escapeCsvCell).join(','));
      }
      for (const ex of expenses) {
        const amt = Math.round(Number(ex.amount || 0));
        totalShopNet -= amt;
        rows.push([
          'Chi',
          (ex.createdAt || '').slice(0, 10),
          ex.id,
          ex.title + (ex.note ? ` (${ex.note})` : ''),
          ex.createdBy || '',
          'Chi xưởng',
          0,
          0,
          -amt
        ].map(escapeCsvCell).join(','));
      }
      rows.push([
        'TỔNG CỘNG',
        monthFilter || 'Tất cả',
        '',
        'Tổng thu chi trong kỳ',
        '',
        '',
        totalGross,
        totalComm,
        totalShopNet
      ].map(escapeCsvCell).join(','));

      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="thu-chi-xuong-in-${fileSuffix}.csv"`);
      return res.send('\uFEFF' + rows.join('\r\n'));
    }

    const header = ['Mã đơn', 'Ngày tạo', 'Lớp', 'MSSV', 'Họ tên', 'Email', 'Tên file', 'Chất liệu', 'Màu', 'SL', 'Gram', 'Giờ in', 'Giá báo (đ)', 'Trạng thái', 'Đã TT', 'Hình thức TT', 'Mô hình HH', 'Kế toán báo giá', 'Kỹ thuật in', 'Quản lý', 'Đã trả hết HH', 'Ghi chú'];
    const rows = [header.map(escapeCsvCell).join(',')];
    for (const o of orders) {
      rows.push([
        o.id,
        o.createdAt,
        o.className,
        o.studentId,
        o.studentName,
        o.customerEmail || '',
        o.fileName,
        o.material,
        o.color || '',
        o.quantity || 1,
        o.weightGrams ?? '',
        o.printHours ?? '',
        o.quotePrice ?? '',
        o.status,
        o.isPaid ? 'Có' : 'Chưa',
        o.isPaid ? (o.paymentMethod === 'cash' ? 'Tiền mặt' : 'CK') : '',
        o.commissionModel === 'legacy_30' ? 'Đơn cũ 30%' : 'Chia 3 (10%x3)',
        o.quotedBy || '',
        o.assignedToName || '',
        o.managerName || '',
        isOrderAllCommissionSettled(o) ? 'Có' : 'Chưa',
        o.customerNote || ''
      ].map(escapeCsvCell).join(','));
    }
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="don-in-3d-${fileSuffix}.csv"`);
    res.send('\uFEFF' + rows.join('\r\n'));
  }));

  return router;
}

module.exports = { createAdminRouter };
