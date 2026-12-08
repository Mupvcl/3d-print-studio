const express = require('express');
const { wrap } = require('./shared');

function buildQueueRankMap(activeOrders) {
  const indexMap = new Map();
  const waiting = [];
  (activeOrders || []).forEach((o, idx) => {
    indexMap.set(o.id, idx);
    const isDone = Boolean(o.isPrinted || o.status === 'done' || o.status === 'delivered');
    if (isDone || o.status === 'error' || o.status === 'on_bed' || o.status === 'printing') return;
    waiting.push(o);
  });

  const tsPaid = (o) => Date.parse(o.paidAt || o.updatedAt || o.createdAt || '') || 0;
  const tsCreated = (o) => Date.parse(o.createdAt || '') || 0;

  waiting.sort((a, b) => {
    const aPaid = Boolean(a.isPaid);
    const bPaid = Boolean(b.isPaid);
    if (aPaid !== bPaid) return aPaid ? -1 : 1;
    const diff = aPaid ? (tsPaid(a) - tsPaid(b)) : (tsCreated(a) - tsCreated(b));
    if (diff !== 0) return diff;
    return (indexMap.get(b.id) || 0) - (indexMap.get(a.id) || 0);
  });

  const queueMap = new Map();
  waiting.forEach((o, i) => {
    queueMap.set(o.id, { rank: i + 1, total: waiting.length, isPaid: Boolean(o.isPaid) });
  });
  return queueMap;
}

function createPublicRouter({ dbApi, security, nowIso, newId }) {
  const router = express.Router();
  const orderSubmitLimiter = security.createRateLimiter({ windowMs: 60000, max: 12, blockMs: 60000 });
  const resubmitLimiter = security.createRateLimiter({ windowMs: 60000, max: 12, blockMs: 60000 });

  router.get('/api/public/orders/batch-payment-status', wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const orderIds = String(req.query.ids || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (orderIds.length === 0) return res.status(400).json({ error: 'Thiếu danh sách mã đơn.' });

    const orders = await dbApi.getOrders('public');
    const idSet = new Set(orderIds);
    const matched = orders.filter((o) => idSet.has(o.id));
    if (matched.length === 0) return res.status(404).json({ error: 'Không tìm thấy đơn hàng.' });

    const paidCount = matched.filter((o) => o.isPaid).length;
    res.json({
      allPaid: matched.length > 0 && paidCount >= matched.length,
      paidCount,
      totalCount: matched.length,
      paidIds: matched.filter((o) => o.isPaid).map((o) => o.id)
    });
  }));

  router.get('/api/public/orders/:id/payment-status', wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const orderId = String(req.params.id || '').trim();
    if (!orderId) return res.status(400).json({ error: 'Thiếu mã đơn.' });
    const status = await dbApi.getOrderPaymentStatus(orderId);
    if (!status) return res.status(404).json({ error: 'Không tìm thấy đơn hàng.' });
    res.json(status);
  }));

  router.get('/api/public/bootstrap', wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const viewerSid = String(req.query.studentId || '').trim();
    const [settings, classes, pendingCount, studentOrders, queueOrders] = await Promise.all([
      dbApi.getSettings(),
      dbApi.getClasses(),
      dbApi.getPendingOrderCount(),
      viewerSid ? dbApi.getOrdersByStudentId(viewerSid) : Promise.resolve([]),
      viewerSid ? dbApi.getActiveClassQueueOrders() : Promise.resolve([])
    ]);

    const classMap = new Map(classes.map((c) => [c.id, c.name]));
    const queueMap = viewerSid ? buildQueueRankMap(queueOrders) : new Map();

    const publicOrders = studentOrders.map((o) => {
      const hasQuote = o.quotePrice !== null && o.quotePrice !== undefined;
      const q = queueMap.get(o.id);
      return {
        id: o.id,
        studentName: o.studentName,
        studentId: o.studentId,
        customerEmail: o.customerEmail || '',
        classId: o.classId,
        className: classMap.get(o.classId) || o.className || 'Chưa phân lớp',
        fileName: o.fileName,
        hasDriveLink: Boolean(o.driveLink),
        material: o.material,
        color: o.color,
        quantity: o.quantity,
        customerNote: o.customerNote,
        status: o.status,
        isPrinted: o.isPrinted,
        isPaid: o.isPaid,
        paymentMethod: o.paymentMethod || '',
        paidAt: o.paidAt || '',
        isMine: true,
        hasQuote,
        queueRank: q ? q.rank : null,
        queueTotal: q ? q.total : 0,
        queuePaid: q ? q.isPaid : Boolean(o.isPaid),
        weightGrams: o.weightGrams,
        printHours: o.printHours,
        quotePrice: o.quotePrice,
        quoteNote: o.quoteNote,
        errorReason: o.errorReason,
        resubmitCount: o.resubmitCount || 0,
        printerName: o.printerName || '',
        createdAt: o.createdAt,
        printedAt: o.printedAt
      };
    });

    const publicSettings = {
      companyName: settings.companyName,
      announcement: settings.announcement,
      defaultMaterials: settings.defaultMaterials,
      bankCode: settings.bankCode,
      bankAccountNo: settings.bankAccountNo,
      bankAccountName: settings.bankAccountName,
      strictClassList: Boolean(settings.strictClassList)
    };

    res.json({ settings: publicSettings, classes, orders: publicOrders, pendingCount });
  }));

  router.post('/api/public/orders', wrap(async (req, res) => {
    const ip = security.getClientIp(req);
    const limit = orderSubmitLimiter.check(`submit:${ip}`);
    if (!limit.allowed) {
      return res.status(429).json({
        error: `Bạn gửi đơn quá nhanh. Vui lòng thử lại sau ${limit.retryAfterSec} giây.`
      });
    }

    const body = req.body || {};
    const studentName = String(body.studentName || '').trim();
    const studentId = String(body.studentId || '').trim();
    const customerEmail = String(body.customerEmail || '').trim().toLowerCase();
    const classNameInput = String(body.className || '').trim();
    const classIdInput = String(body.classId || '').trim();
    const material = String(body.material || 'PLA').trim() || 'PLA';
    const color = String(body.color || '').trim();
    const quantity = Math.min(999, Math.max(1, parseInt(body.quantity, 10) || 1));
    const customerNote = String(body.customerNote || '').trim();

    let items = [];
    if (Array.isArray(body.items) && body.items.length > 0) {
      items = body.items.slice(0, 15);
    } else if (body.driveLink) {
      items = [{ fileName: body.fileName || 'File in 3D', driveLink: body.driveLink }];
    }

    if (!studentName || !studentId || (!classNameInput && !classIdInput)) {
      return res.status(400).json({ error: 'Vui lòng nhập đầy đủ Tên, Lớp và Mã số sinh viên!' });
    }
    if (customerEmail && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(customerEmail)) {
      return res.status(400).json({ error: 'Địa chỉ Email chưa đúng định dạng!' });
    }
    if (items.length === 0) {
      return res.status(400).json({ error: 'Vui lòng dán ít nhất 1 Link Google Drive!' });
    }

    for (const it of items) {
      const link = String(it.driveLink || '').trim();
      if (!security.isValidHttpUrl(link)) {
        return res.status(400).json({ error: 'Link không hợp lệ! Vui lòng dán đúng đường dẫn bắt đầu bằng https://...' });
      }
      const accessCheck = await security.checkDriveLinkPublicAccess(link);
      if (!accessCheck.accessible) {
        return res.status(400).json({ error: accessCheck.reason });
      }
    }

    const [settings, classes, managers] = await Promise.all([
      dbApi.getSettings(),
      dbApi.getClasses(),
      dbApi.getManagers ? dbApi.getManagers() : Promise.resolve([])
    ]);
    const primaryOwner = require('../commission').getActivePrimaryOwner(managers);
    let targetClass = null;
    if (classIdInput) targetClass = classes.find((c) => c.id === classIdInput);
    if (!targetClass && classNameInput) {
      targetClass = classes.find((c) => c.name.trim().toLowerCase() === classNameInput.toLowerCase());
    }
    if (!targetClass) {
      if (settings.strictClassList) {
        return res.status(400).json({ error: 'Lớp này chưa có trong danh sách của xưởng. Vui lòng chọn đúng tên lớp có sẵn!' });
      }
      targetClass = await dbApi.createClass({
        id: newId('CLS'),
        name: classNameInput || 'Chưa phân lớp',
        description: 'Tạo tự động khi khách gửi đơn',
        createdAt: nowIso()
      });
    }

    const created = [];
    for (const it of items) {
      const link = String(it.driveLink || '').trim();
      const fName = String(it.fileName || '').trim() || 'File in 3D';
      const order = {
        id: newId('ORD'),
        studentName,
        studentId,
        customerEmail,
        classId: targetClass.id,
        className: targetClass.name,
        fileName: fName,
        driveLink: link,
        material,
        color,
        quantity,
        customerNote,
        status: 'pending',
        isPrinted: false,
        isPaid: false,
        paymentMethod: '',
        weightGrams: null,
        printHours: null,
        quotePrice: null,
        quoteNote: '',
        errorReason: '',
        resubmitCount: 0,
        quotedBy: '',
        quotedById: '',
        quoteCommissionPaid: false,
        quoteCommissionPaidAt: '',
        printedBy: '',
        assignedToId: '',
        assignedToName: '',
        commissionPaid: false,
        commissionPaidAt: '',
        managerId: primaryOwner ? primaryOwner.id : '',
        managerName: primaryOwner ? primaryOwner.name : '',
        managerCommissionPaid: false,
        managerCommissionPaidAt: '',
        commissionModel: 'split_3',
        printerName: '',
        filamentDeducted: false,
        createdAt: nowIso(),
        updatedAt: nowIso(),
        printedAt: ''
      };
      await dbApi.createOrder(order);
      created.push(order);
    }

    res.json({
      message: `Đã gửi thành công ${created.length} link file!`,
      orders: created
    });
  }));

  router.post('/api/public/orders/:id/resubmit', wrap(async (req, res) => {
    const ip = security.getClientIp(req);
    const limit = resubmitLimiter.check(`resubmit:${ip}`);
    if (!limit.allowed) {
      return res.status(429).json({
        error: `Bạn thao tác quá nhanh. Vui lòng thử lại sau ${limit.retryAfterSec} giây.`
      });
    }

    const o = await dbApi.getOrderById(req.params.id);
    if (!o) return res.status(404).json({ error: 'Không tìm thấy đơn hàng.' });

    const body = req.body || {};
    const studentId = String(body.studentId || '').trim();
    const driveLink = String(body.driveLink || '').trim();
    const fileName = String(body.fileName || '').trim();
    const customerNote = body.customerNote !== undefined ? String(body.customerNote).trim() : undefined;

    if (!studentId || studentId.toLowerCase() !== String(o.studentId || '').trim().toLowerCase()) {
      return res.status(403).json({ error: 'Mã số sinh viên (MSSV) không khớp với đơn hàng này.' });
    }
    if (!security.isValidHttpUrl(driveLink)) {
      return res.status(400).json({ error: 'Link Google Drive mới không hợp lệ (phải bắt đầu bằng https://...).' });
    }
    const accessCheck = await security.checkDriveLinkPublicAccess(driveLink);
    if (!accessCheck.accessible) {
      return res.status(400).json({ error: accessCheck.reason });
    }

    const now = nowIso();
    const patch = {
      driveLink,
      status: 'pending',
      isPrinted: false,
      errorReason: '',
      resubmitCount: Number(o.resubmitCount || 0) + 1,
      createdAt: now,
      updatedAt: now
    };
    if (fileName) patch.fileName = fileName;
    if (customerNote !== undefined) patch.customerNote = customerNote;

    const updated = await dbApi.updateOrder(o.id, patch);
    res.json({ message: 'Đã cập nhật Link Drive mới! Xưởng sẽ kiểm tra lại sớm.', order: updated });
  }));

  return router;
}

module.exports = { createPublicRouter, buildQueueRankMap };
