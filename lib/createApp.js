const express = require('express');
const crypto = require('crypto');
const path = require('path');
const { dbApi, nowIso, newId, hashPassword } = require('./db');
const mailer = require('./mailer');
const { getMailStatus, resolveBaseUrl, sendMailMessage, sendDoneEmailsForOrders, isEmailAddress } = mailer;
const { buildBackupPayload, runBackupToEmail, restoreBackupMissingItems } = require('./backup');

function wrap(fn) {
  return (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);
}

function isQuotedPrice(val) {
  return val !== null && val !== undefined && val !== '' && !Number.isNaN(Number(val));
}

function parseVndNumber(rawStr) {
  if (!rawStr) return 0;
  let cleaned = String(rawStr).trim().replace(/[.,]00$/, '');
  cleaned = cleaned.replace(/[.,\s]/g, '');
  const n = Number(cleaned);
  return (!Number.isNaN(n) && n > 0) ? n : 0;
}

function parseBankNotification(rawText, explicitAmount = null) {
  const text = String(rawText || '').trim();
  if (!text) return { ignored: true, reason: 'empty_text' };

  const orderMatch = text.match(/\bORD-?([A-Z0-9]{6,12})\b/i);
  if (!orderMatch) {
    return { ignored: true, reason: 'no_order_id' };
  }
  const orderRef = 'ORD-' + orderMatch[1].toUpperCase();

  const hasPlusAmount = /\+\s*[0-9][0-9.,]{1,15}/.test(text);
  const hasExplicitOutgoing = /(?:^|[\s:])-\s*[0-9][0-9.,]{2,15}\s*(?:vnd|vnđ|đ|d)?/i.test(text)
    || /\b(?:chuyển đi|thanh toán đi|trừ tiền|ghi nợ)\b/i.test(text);

  if (!hasPlusAmount && hasExplicitOutgoing) {
    return { ignored: true, reason: 'outgoing_tx', orderRef };
  }

  let amount = 0;
  const plusMatch = text.match(/\+\s*([0-9][0-9.,]{1,15})/);
  if (plusMatch) {
    amount = parseVndNumber(plusMatch[1]);
  } else {
    const incomingPhraseMatch = text.match(/(?:nhận được|cộng|chuyển vào|biến động tăng)\s*([0-9][0-9.,]{2,15})\s*(?:vnd|vnđ|đ|d)?/i);
    if (incomingPhraseMatch) {
      amount = parseVndNumber(incomingPhraseMatch[1]);
    } else if (explicitAmount !== null && explicitAmount !== undefined && Number(explicitAmount) > 0) {
      amount = Math.round(Number(explicitAmount));
    }
  }

  if (!amount || amount <= 0) {
    return { ignored: true, reason: 'no_incoming_amount', orderRef };
  }

  return { ignored: false, orderRef, amount };
}

function parseCommissionNotification(rawText, explicitAmount = null) {
  const text = String(rawText || '').trim();
  if (!text) return { ignored: true, reason: 'empty_text' };
  // Khách chuyển tiền mua đơn thường có chữ IN3D — tránh nhận nhầm vào quyết toán hoa hồng
  if (/\bIN3D\b/i.test(text)) {
    return { ignored: true, reason: 'customer_order_marker' };
  }
  if (!/\b(?:HOA\s*HONG|HH)\b/i.test(text)) {
    return { ignored: true, reason: 'no_commission_marker' };
  }

  const orderMatch = text.match(/\bORD-?([A-Z0-9]{6,12})\b/i);
  const orderRef = orderMatch ? ('ORD-' + orderMatch[1].toUpperCase()) : '';

  const hasPlusAmount = /\+\s*[0-9][0-9.,]{1,15}/.test(text);
  // Nếu có mã ORD và dấu '+' mà không có dấu hiệu chi ra -> đó là khách chuyển vào
  const hasOutgoingHint = /(?:^|[\s:|])-\s*[0-9][0-9.,]{1,15}/.test(text)
    || /\b(?:chuyển đi|chuyển khoản|chuyển tiền|thanh toán đi|trừ tiền|trừ|ghi nợ)\b/i.test(text);
  if (hasPlusAmount && orderRef && !hasOutgoingHint) {
    return { ignored: true, reason: 'incoming_order_tx', orderRef };
  }

  const userMatch = text.match(/\b(?:HOA\s*HONG(?:\s+\d{1,3})?|HH)\s+([A-Z0-9._-]{2,32})\b/i);
  const rawCandidate = userMatch ? userMatch[1] : '';
  const usernameHint = (rawCandidate && !/^ORD-?/i.test(rawCandidate)) ? rawCandidate : '';

  // Loại bỏ phần Số dư (SD: ...) trước khi dò số tiền giao dịch
  const cleanedForAmount = text.replace(/\b(?:SD|Số dư|So du)\s*[:=]?\s*[+-]?\s*[0-9][0-9.,]{1,15}\s*(?:vnd|vnđ|đ|d)?/gi, ' ');

  let amount = 0;
  const minusMatch = cleanedForAmount.match(/(?:^|[\s:|])-\s*([0-9][0-9.,]{1,15})/);
  if (minusMatch) {
    amount = parseVndNumber(minusMatch[1]);
  } else {
    const plusMatch = cleanedForAmount.match(/\+\s*([0-9][0-9.,]{1,15})/);
    if (plusMatch) {
      amount = parseVndNumber(plusMatch[1]);
    } else {
      const phraseMatch = cleanedForAmount.match(/(?:chuyển đi|chuyển khoản|chuyển tiền|trừ tiền|trừ|ghi nợ|thanh toán|nhận được|cộng|số tiền|so tien|gd)\s*[:=]?\s*-?\s*([0-9][0-9.,]{2,15})\s*(?:vnd|vnđ|đ|d)?/i);
      if (phraseMatch) {
        amount = parseVndNumber(phraseMatch[1]);
      } else if (explicitAmount !== null && explicitAmount !== undefined && Number(explicitAmount) > 0) {
        amount = Math.round(Number(explicitAmount));
      } else {
        const currencyMatch = cleanedForAmount.match(/\b([0-9][0-9.,]{2,15})\s*(?:vnd|vnđ|đ)\b/i);
        if (currencyMatch) amount = parseVndNumber(currencyMatch[1]);
      }
    }
  }

  if (!amount || amount < 1000) {
    return { ignored: true, reason: 'no_commission_amount', usernameHint, orderRef };
  }

  return { ignored: false, usernameHint, orderRef, amount, rawText: text };
}

function findMatchedManagerByComm(managers, parsed) {
  const list = (managers || []).filter((m) => m.active !== false);
  const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (parsed.usernameHint) {
    const hintLower = parsed.usernameHint.toLowerCase();
    const exact = list.find((m) => String(m.username || '').toLowerCase() === hintLower);
    if (exact) return exact;
    const hintNorm = norm(parsed.usernameHint);
    const stripped = list.find((m) => norm(m.username) === hintNorm);
    if (stripped) return stripped;
  }
  const textNorm = norm(parsed.rawText);
  return list.find((m) => {
    const u = norm(m.username);
    return u.length >= 2 && new RegExp(`(?:hoahong\\d*|hh)${u}`).test(textNorm);
  }) || null;
}

function parseBulkOrderNotification(rawText, explicitAmount = null) {
  const text = String(rawText || '').trim();
  if (!text) return { ignored: true, reason: 'empty_text' };
  const gopMatch = text.match(/\bIN3D\s+GOP\s+([A-Z0-9._-]{3,24})\b/i);
  if (!gopMatch) {
    return { ignored: true, reason: 'no_bulk_marker' };
  }
  const studentId = gopMatch[1].trim();

  const cleanedForAmount = text.replace(/\b(?:SD|Số dư|So du)\s*[:=]?\s*[+-]?\s*[0-9][0-9.,]{1,15}\s*(?:vnd|vnđ|đ|d)?/gi, ' ');
  const hasPlusAmount = /\+\s*[0-9][0-9.,]{1,15}/.test(cleanedForAmount);
  const hasExplicitOutgoing = /(?:^|[\s:|])-\s*[0-9][0-9.,]{2,15}\s*(?:vnd|vnđ|đ|d)?/i.test(cleanedForAmount)
    || /\b(?:chuyển đi|thanh toán đi|trừ tiền|ghi nợ)\b/i.test(cleanedForAmount);

  if (!hasPlusAmount && hasExplicitOutgoing) {
    return { ignored: true, reason: 'outgoing_tx', studentId };
  }

  let amount = 0;
  const plusMatch = cleanedForAmount.match(/\+\s*([0-9][0-9.,]{1,15})/);
  if (plusMatch) {
    amount = parseVndNumber(plusMatch[1]);
  } else {
    const incomingPhraseMatch = cleanedForAmount.match(/(?:nhận được|cộng|chuyển vào|biến động tăng)\s*([0-9][0-9.,]{2,15})\s*(?:vnd|vnđ|đ|d)?/i);
    if (incomingPhraseMatch) {
      amount = parseVndNumber(incomingPhraseMatch[1]);
    } else if (explicitAmount !== null && explicitAmount !== undefined && Number(explicitAmount) > 0) {
      amount = Math.round(Number(explicitAmount));
    } else {
      const currencyMatch = cleanedForAmount.match(/\b([0-9][0-9.,]{2,15})\s*(?:vnd|vnđ|đ)\b/i);
      if (currencyMatch) amount = parseVndNumber(currencyMatch[1]);
    }
  }

  if (!amount || amount <= 0) {
    return { ignored: true, reason: 'no_incoming_amount', studentId };
  }

  return { ignored: false, studentId, amount };
}

function isValidHttpUrl(str) {
  try {
    const u = new URL(str);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

async function getSessionFromReq(req) {
  let token = '';
  const auth = req.headers.authorization || '';
  if (auth.toLowerCase().startsWith('bearer ')) {
    token = auth.slice(7).trim();
  }
  if (!token && req.query && req.query.token) {
    token = String(req.query.token);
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

const requireManager = wrap(async (req, res, next) => {
  const sess = await getSessionFromReq(req);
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

function normalizeAsciiUpper(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toUpperCase()
    .trim();
}

function cleanBankAccountNo(str) {
  return String(str || '').replace(/\s+/g, '').trim();
}

function isValidBankAccountNo(str) {
  return /^[A-Za-z0-9]{6,20}$/.test(cleanBankAccountNo(str));
}

function maskStudentId(sid) {
  const s = String(sid || '').trim();
  if (s.length <= 4) return '***';
  return s.slice(0, 2) + '*'.repeat(Math.max(2, s.length - 4)) + s.slice(-2);
}

function sanitizeDownloadSegment(str) {
  return String(str || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractDriveFileId(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return { error: 'Đơn hàng chưa có link Drive.' };
  if (/drive\.google\.com\/drive\/.*folders\//i.test(s)) {
    return { error: 'Link này là thư mục Google Drive. Vui lòng bấm "Mở Link Drive" để tải trực tiếp.' };
  }
  const m1 = s.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
  if (m1) return { fileId: m1[1] };
  const m2 = s.match(/\/d\/([a-zA-Z0-9_-]{10,})/);
  if (m2) return { fileId: m2[1] };
  try {
    const u = new URL(s);
    const idParam = u.searchParams.get('id');
    if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) {
      return { fileId: idParam };
    }
  } catch {}
  return { error: 'Link không phải link 1 file Google Drive trực tiếp. Vui lòng bấm "Mở Link Drive" để tải.' };
}

function parseContentDispositionFilename(header) {
  if (!header) return '';
  const utf8Match = header.match(/filename\*\s*=\s*UTF-8''([^;]+)/i);
  if (utf8Match) {
    try { return decodeURIComponent(utf8Match[1].trim().replace(/^"|"$/g, '')); } catch {}
  }
  const normalMatch = header.match(/filename\s*=\s*"?([^";]+)"?/i);
  if (normalMatch) return normalMatch[1].trim();
  return '';
}

function createApp() {
  const app = express();
  const publicDir = path.join(__dirname, '..', 'public');

  app.use(express.json({ limit: '4.5mb' }));
  app.use(express.urlencoded({ extended: true, limit: '256kb' }));
  app.use(express.text({ limit: '256kb' }));
  app.use((req, res, next) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, PATCH, DELETE, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Webhook-Secret');
    res.setHeader('Access-Control-Expose-Headers', 'Content-Disposition, X-Download-Filename');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
    next();
  });

  // =========================================================
  // PUBLIC ENDPOINTS
  // =========================================================
  app.get('/api/public/orders/batch-payment-status', wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const orderIds = String(req.query.ids || '').split(',').map((s) => s.trim()).filter(Boolean);
    if (orderIds.length === 0) return res.status(400).json({ error: 'Thiếu danh sách mã đơn.' });
    const idSet = new Set(orderIds);
    const orders = await dbApi.getOrders();
    const matched = orders.filter((o) => idSet.has(o.id));
    const paidCount = matched.filter((o) => o.isPaid).length;
    res.json({
      allPaid: matched.length > 0 && paidCount >= matched.length,
      paidCount,
      totalCount: matched.length
    });
  }));

  app.get('/api/public/orders/:id/payment-status', wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const orderId = String(req.params.id || '').trim();
    if (!orderId) return res.status(400).json({ error: 'Thiếu mã đơn.' });
    const status = await dbApi.getOrderPaymentStatus(orderId);
    if (!status) return res.status(404).json({ error: 'Không tìm thấy đơn hàng.' });
    res.json(status);
  }));

  app.get('/api/public/bootstrap', wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const viewerSid = String(req.query.studentId || '').trim().toLowerCase();
    const [settings, classes, orders] = await Promise.all([
      dbApi.getSettings(),
      dbApi.getClasses(),
      dbApi.getOrders('public')
    ]);

    const classMap = new Map(classes.map((c) => [c.id, c.name]));

    // Tính vị trí hàng chờ FIFO theo từng lớp trước khi lọc riêng theo MSSV khách
    const indexMap = new Map();
    const activeByClass = new Map();
    orders.forEach((o, idx) => {
      indexMap.set(o.id, idx);
      const isDone = Boolean(o.isPrinted || o.status === 'done' || o.status === 'delivered');
      if (isDone || o.status === 'error' || o.status === 'on_bed' || o.status === 'printing') return;
      const clsKey = o.classId || o.className || 'unassigned';
      if (!activeByClass.has(clsKey)) activeByClass.set(clsKey, []);
      activeByClass.get(clsKey).push(o);
    });

    const queueMap = new Map();
    for (const list of activeByClass.values()) {
      list.sort((a, b) => {
        const ta = Date.parse(a.createdAt || '') || 0;
        const tb = Date.parse(b.createdAt || '') || 0;
        if (ta !== tb) return ta - tb;
        return (indexMap.get(b.id) || 0) - (indexMap.get(a.id) || 0);
      });
      list.forEach((o, i) => {
        queueMap.set(o.id, { rank: i + 1, total: list.length });
      });
    }

    const publicOrders = !viewerSid
      ? []
      : orders
        .filter((o) => String(o.studentId || '').trim().toLowerCase() === viewerSid)
        .map((o) => {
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
            isMine: true,
            hasQuote,
            queueRank: q ? q.rank : null,
            queueTotal: q ? q.total : 0,
            weightGrams: o.weightGrams,
            printHours: o.printHours,
            quotePrice: o.quotePrice,
            quoteNote: o.quoteNote,
            errorReason: o.errorReason,
            resubmitCount: o.resubmitCount || 0,
            createdAt: o.createdAt,
            printedAt: o.printedAt
          };
        });

    const pendingCount = orders.filter((o) => !o.isPrinted && o.status !== 'delivered').length;

    const publicSettings = {
      companyName: settings.companyName,
      announcement: settings.announcement,
      defaultMaterials: settings.defaultMaterials,
      bankCode: settings.bankCode,
      bankAccountNo: settings.bankAccountNo,
      bankAccountName: settings.bankAccountName
    };

    res.json({ settings: publicSettings, classes, orders: publicOrders, pendingCount });
  }));

  app.post('/api/public/orders', wrap(async (req, res) => {
    const body = req.body || {};
    const studentName = String(body.studentName || '').trim();
    const studentId = String(body.studentId || '').trim();
    const customerEmail = String(body.customerEmail || '').trim().toLowerCase();
    const classNameInput = String(body.className || '').trim();
    const classIdInput = String(body.classId || '').trim();
    const material = String(body.material || 'PLA').trim() || 'PLA';
    const color = String(body.color || '').trim();
    const quantity = Math.max(1, parseInt(body.quantity, 10) || 1);
    const customerNote = String(body.customerNote || '').trim();

    let items = [];
    if (Array.isArray(body.items) && body.items.length > 0) {
      items = body.items;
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
      if (!isValidHttpUrl(link)) {
        return res.status(400).json({ error: 'Link không hợp lệ! Vui lòng dán đúng đường dẫn bắt đầu bằng https://...' });
      }
    }

    const classes = await dbApi.getClasses();
    let targetClass = null;
    if (classIdInput) targetClass = classes.find((c) => c.id === classIdInput);
    if (!targetClass && classNameInput) {
      targetClass = classes.find((c) => c.name.trim().toLowerCase() === classNameInput.toLowerCase());
    }
    if (!targetClass) {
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
        printedBy: '',
        assignedToId: '',
        assignedToName: '',
        commissionPaid: false,
        commissionPaidAt: '',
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

  // Khách hàng gửi lại Link Drive mới sau khi bị báo lỗi file
  app.post('/api/public/orders/:id/resubmit', wrap(async (req, res) => {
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
    if (!isValidHttpUrl(driveLink)) {
      return res.status(400).json({ error: 'Link Google Drive mới không hợp lệ (phải bắt đầu bằng https://...).' });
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

  // =========================================================
  // AUTH ENDPOINTS
  // =========================================================
  app.post('/api/auth/login', wrap(async (req, res) => {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    if (!username || !password) {
      return res.status(400).json({ error: 'Vui lòng nhập tên đăng nhập và mật khẩu.' });
    }

    const managers = await dbApi.getManagers();
    const mgr = managers.find((m) => m.username.toLowerCase() === username.toLowerCase());
    if (!mgr || mgr.passwordHash !== hashPassword(password)) {
      return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' });
    }
    if (!mgr.active) {
      return res.status(403).json({ error: 'Tài khoản quản lý này đã bị tạm khóa.' });
    }

    const sess = {
      token: crypto.randomBytes(20).toString('hex'),
      managerId: mgr.id,
      username: mgr.username,
      name: mgr.name,
      role: mgr.role,
      expiresAt: new Date(Date.now() + 14 * 86400 * 1000).toISOString().slice(0, 19)
    };
    await dbApi.createSession(sess);
    res.json({ token: sess.token, session: sess });
  }));

  app.post('/api/auth/logout', wrap(async (req, res) => {
    const sess = await getSessionFromReq(req);
    if (sess) await dbApi.deleteSession(sess.token);
    res.json({ ok: true });
  }));

  app.get('/api/auth/me', wrap(async (req, res) => {
    const sess = await getSessionFromReq(req);
    if (!sess) return res.status(401).json({ error: 'Chưa đăng nhập hoặc phiên hết hạn' });
    res.json({ session: sess });
  }));

  app.get('/api/auth/invite-info', wrap(async (req, res) => {
    const token = String(req.query.token || '');
    const [invites, settings] = await Promise.all([dbApi.getInvites(), dbApi.getSettings()]);
    const inv = invites.find((i) => i.token === token && i.active && !i.usedBy);
    if (!inv) {
      return res.status(404).json({ valid: false, error: 'Link mời không hợp lệ hoặc đã được sử dụng / thu hồi.' });
    }
    res.json({
      valid: true,
      companyName: settings.companyName,
      label: inv.label,
      role: inv.role,
      createdBy: inv.createdBy
    });
  }));

  app.post('/api/auth/accept-invite', wrap(async (req, res) => {
    const token = String(req.body.token || '').trim();
    const name = String(req.body.name || '').trim();
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');

    if (!token || !name || !username || !password) {
      return res.status(400).json({ error: 'Vui lòng điền đầy đủ Tên, Tên đăng nhập và Mật khẩu.' });
    }
    if (password.length < 4) {
      return res.status(400).json({ error: 'Mật khẩu phải có ít nhất 4 ký tự.' });
    }

    const [invites, managers] = await Promise.all([dbApi.getInvites(), dbApi.getManagers()]);
    const inv = invites.find((i) => i.token === token && i.active && !i.usedBy);
    if (!inv) {
      return res.status(404).json({ error: 'Link mời không hợp lệ hoặc đã hết hạn.' });
    }
    if (managers.some((m) => m.username.toLowerCase() === username.toLowerCase())) {
      return res.status(400).json({ error: 'Tên đăng nhập này đã tồn tại, hãy chọn tên khác.' });
    }

    const mgr = {
      id: newId('MGR'),
      username,
      name,
      passwordHash: hashPassword(password),
      role: inv.role || 'manager',
      active: true,
      createdAt: nowIso(),
      createdBy: inv.createdBy
    };
    await dbApi.createManager(mgr);
    await dbApi.updateInvite(inv.token, { usedBy: username, usedAt: nowIso(), active: false });

    const sess = {
      token: crypto.randomBytes(20).toString('hex'),
      managerId: mgr.id,
      username: mgr.username,
      name: mgr.name,
      role: mgr.role,
      expiresAt: new Date(Date.now() + 14 * 86400 * 1000).toISOString().slice(0, 19)
    };
    await dbApi.createSession(sess);
    res.json({ token: sess.token, session: sess });
  }));

  app.post('/api/auth/change-password', requireManager, wrap(async (req, res) => {
    const oldPass = String(req.body.oldPassword || '');
    const newPass = String(req.body.newPassword || '');
    if (!newPass || newPass.length < 4) {
      return res.status(400).json({ error: 'Mật khẩu mới phải từ 4 ký tự trở lên.' });
    }
    const managers = await dbApi.getManagers();
    const mgr = managers.find((m) => m.id === req.managerSession.managerId);
    if (!mgr || mgr.passwordHash !== hashPassword(oldPass)) {
      return res.status(400).json({ error: 'Mật khẩu cũ không đúng.' });
    }
    await dbApi.updateManager(mgr.id, { passwordHash: hashPassword(newPass) });
    res.json({ message: 'Đã đổi mật khẩu thành công!' });
  }));

  // =========================================================
  // ADMIN ENDPOINTS
  // =========================================================
  app.get('/api/admin/dashboard', requireManager, wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const [settings, classes, orders, managers, invites, expenses, backupMeta] = await Promise.all([
      dbApi.getSettings(),
      dbApi.getClasses(),
      dbApi.getOrders(),
      dbApi.getManagers(),
      dbApi.getInvites(),
      dbApi.getExpenses(),
      dbApi.getBackupMeta()
    ]);

    const classMap = new Map(classes.map((c) => [c.id, c.name]));
    for (const o of orders) {
      if (o.classId && classMap.has(o.classId)) o.className = classMap.get(o.classId);
    }

    const safeManagers = managers.map((m) => ({
      id: m.id,
      username: m.username,
      name: m.name,
      role: m.role,
      active: m.active,
      bankCode: m.bankCode || '',
      bankAccountNo: m.bankAccountNo || '',
      bankAccountName: m.bankAccountName || '',
      commissionRate: m.commissionRate !== null && m.commissionRate !== undefined ? Number(m.commissionRate) : null,
      createdAt: m.createdAt,
      createdBy: m.createdBy
    }));

    const safeSettings = req.managerSession.role === 'owner'
      ? settings
      : { ...settings, webhookSecret: '' };

    res.json({
      session: req.managerSession,
      settings: safeSettings,
      classes,
      orders,
      managers: safeManagers,
      invites,
      expenses,
      cloudMode: dbApi.isCloud(),
      mailStatus: getMailStatus(),
      backupMeta: req.managerSession.role === 'owner' ? backupMeta : { lastBackupAt: backupMeta.lastBackupAt, summary: backupMeta.summary }
    });
  }));

  app.post('/api/admin/orders/bulk', requireManager, wrap(async (req, res) => {
    const action = String(req.body.action || '');
    const ids = Array.isArray(req.body.ids) ? req.body.ids.map(String) : [];
    if (ids.length === 0) return res.status(400).json({ error: 'Chưa chọn đơn nào.' });

    if ((action === 'mark_paid' || action === 'mark_paid_cash' || action === 'settle_commission') && req.managerSession.role !== 'owner') {
      return res.status(403).json({ error: 'Chỉ Chủ xưởng mới được xác nhận thanh toán hoặc quyết toán hoa hồng.' });
    }

    let updated = 0;
    let skippedUnquoted = 0;
    const newlyPrintedIds = [];
    for (const id of ids) {
      const patch = { updatedAt: nowIso() };
      if (action === 'mark_done') {
        const existing = await dbApi.getOrderById(id);
        if (!existing || !isQuotedPrice(existing.quotePrice)) {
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
      } else if (action === 'mark_printing') {
        patch.status = 'printing';
        patch.isPrinted = false;
        patch.errorReason = '';
      } else if (action === 'mark_delivered') {
        const existing = await dbApi.getOrderById(id);
        if (!existing || !isQuotedPrice(existing.quotePrice)) {
          skippedUnquoted++;
          continue;
        }
        patch.status = 'delivered';
        patch.isPrinted = true;
        patch.errorReason = '';
        patch.printedAt = nowIso();
      } else if (action === 'mark_paid') {
        patch.isPaid = true;
        patch.paymentMethod = 'transfer';
      } else if (action === 'mark_paid_cash') {
        patch.isPaid = true;
        patch.paymentMethod = 'cash';
      } else if (action === 'settle_commission') {
        patch.commissionPaid = true;
        patch.commissionPaidAt = nowIso();
      } else {
        continue;
      }
      const r = await dbApi.updateOrder(id, patch);
      if (r) updated++;
    }

    let mailResult = null;
    if (action === 'mark_done' && newlyPrintedIds.length > 0) {
      const [settings, classes, freshOrders] = await Promise.all([
        dbApi.getSettings(),
        dbApi.getClasses(),
        dbApi.getOrders()
      ]);
      const classMap = new Map(classes.map((c) => [c.id, c.name]));
      const newlyPrintedSet = new Set(newlyPrintedIds);
      const targets = freshOrders
        .filter((item) => newlyPrintedSet.has(item.id) && item.isPrinted)
        .map((item) => ({
          ...item,
          className: (item.classId && classMap.get(item.classId)) || item.className
        }));
      mailResult = await sendDoneEmailsForOrders(targets, settings, resolveBaseUrl(req));
    }

    res.json({ updated, skippedUnquoted, mailResult });
  }));

  app.patch('/api/admin/orders/:id', requireManager, wrap(async (req, res) => {
    const o = await dbApi.getOrderById(req.params.id);
    if (!o) return res.status(404).json({ error: 'Không tìm thấy đơn hàng.' });
    const wasPrintedBefore = Boolean(o.isPrinted || o.status === 'done' || o.status === 'delivered');

    const body = req.body || {};
    const patch = { updatedAt: nowIso() };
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
      if (req.managerSession.role !== 'owner') {
        return res.status(403).json({ error: 'Chỉ Chủ xưởng mới được xác nhận trạng thái thanh toán.' });
      }
      patch.isPaid = Boolean(body.isPaid);
      if (!patch.isPaid) patch.paymentMethod = '';
      else if (!body.paymentMethod && !o.paymentMethod) patch.paymentMethod = 'transfer';
    }

    if ('paymentMethod' in body) {
      if (req.managerSession.role !== 'owner') {
        return res.status(403).json({ error: 'Chỉ Chủ xưởng mới được đổi hình thức thanh toán.' });
      }
      const pm = String(body.paymentMethod || '').trim();
      if (pm === 'cash' || pm === 'transfer') {
        patch.paymentMethod = pm;
        patch.isPaid = true;
      } else if (pm === '') {
        patch.paymentMethod = '';
        patch.isPaid = false;
      }
    }

    if (body.commissionPaid !== undefined && body.commissionPaid !== null) {
      if (req.managerSession.role !== 'owner') {
        return res.status(403).json({ error: 'Chỉ Chủ xưởng mới được quyết toán hoa hồng.' });
      }
      patch.commissionPaid = Boolean(body.commissionPaid);
      patch.commissionPaidAt = patch.commissionPaid ? nowIso() : '';
    }

    if ('assignedToId' in body) {
      if (req.managerSession.role !== 'owner') {
        return res.status(403).json({ error: 'Chỉ Chủ xưởng mới được thay đổi người phụ trách đơn.' });
      }
      const aid = String(body.assignedToId || '').trim();
      if (!aid) {
        patch.assignedToId = '';
        patch.assignedToName = '';
      } else {
        const managers = await dbApi.getManagers();
        const found = managers.find((m) => m.id === aid);
        if (found) {
          patch.assignedToId = found.id;
          patch.assignedToName = found.name;
        }
      }
    }

    if (body.status && ['pending', 'on_bed', 'printing', 'done', 'delivered', 'error'].includes(body.status)) {
      patch.status = body.status;
      patch.isPrinted = body.status === 'done' || body.status === 'delivered';
      if (body.status === 'error') {
        patch.isPrinted = false;
      } else if (body.errorReason === undefined) {
        patch.errorReason = '';
      }
      if (patch.isPrinted && !o.printedAt) {
        patch.printedAt = nowIso();
        patch.printedBy = req.managerSession.name;
        if (!o.assignedToId && !patch.assignedToId) {
          patch.assignedToId = req.managerSession.managerId;
          patch.assignedToName = req.managerSession.name;
        }
      }
    }

    if ('errorReason' in body) {
      patch.errorReason = String(body.errorReason || '').trim();
    }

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
          patch.quotedBy = req.managerSession.name;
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
    let mailResult = null;
    if (!wasPrintedBefore && updated && updated.isPrinted) {
      const [settings, classes] = await Promise.all([dbApi.getSettings(), dbApi.getClasses()]);
      const className = classes.find((c) => c.id === updated.classId)?.name || updated.className;
      mailResult = await sendDoneEmailsForOrders(
        [{ ...updated, className }],
        settings,
        resolveBaseUrl(req)
      );
    }
    res.json({ order: updated, mailResult });
  }));

  app.get('/api/admin/orders/:id/download', requireManager, wrap(async (req, res) => {
    const o = await dbApi.getOrderById(req.params.id);
    if (!o) return res.status(404).json({ error: 'Không tìm thấy đơn hàng.' });

    const parsed = extractDriveFileId(o.driveLink);
    if (parsed.error) {
      return res.status(400).json({ error: parsed.error });
    }

    const MAX_BYTES = Math.floor(4.2 * 1024 * 1024); // Vercel Serverless 4.5MB limit safety margin
    let driveUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(parsed.fileId)}`;
    let driveRes = await fetch(driveUrl, { redirect: 'follow' });

    const contentType = (driveRes.headers.get('content-type') || '').toLowerCase();
    let buf = null;

    if (contentType.includes('text/html')) {
      const html = await driveRes.text();
      // Check if Google Drive returned a virus-scan confirm form
      const confirmMatch = html.match(/name="confirm"\s+value="([^"]+)"/i) || html.match(/confirm=([0-9A-Za-z_-]+)/i);
      const uuidMatch = html.match(/name="uuid"\s+value="([^"]+)"/i);
      if (confirmMatch) {
        let confirmUrl = `https://drive.usercontent.google.com/download?id=${encodeURIComponent(parsed.fileId)}&export=download&confirm=${encodeURIComponent(confirmMatch[1])}`;
        if (uuidMatch) confirmUrl += `&uuid=${encodeURIComponent(uuidMatch[1])}`;
        driveRes = await fetch(confirmUrl, { redirect: 'follow' });
        const ct2 = (driveRes.headers.get('content-type') || '').toLowerCase();
        if (ct2.includes('text/html')) {
          return res.status(403).json({ error: 'Không tải tự động được (file có thể chưa bật quyền xem công khai). Hãy bấm "Mở Link Drive"!' });
        }
      } else {
        return res.status(403).json({ error: 'File Google Drive chưa bật quyền "Bất kỳ ai có đường liên kết đều có thể xem" hoặc không thể tải trực tiếp. Hãy bấm "Mở Link Drive"!' });
      }
    }

    const lenHeader = Number(driveRes.headers.get('content-length') || 0);
    if (lenHeader > MAX_BYTES) {
      return res.status(413).json({
        error: 'File lớn hơn 4.2MB (vượt giới hạn Vercel Free). Hãy bấm "Mở Link Drive" để tải trực tiếp và dùng nút "Copy Tên+MSSV"!'
      });
    }

    const arrBuf = await driveRes.arrayBuffer();
    buf = Buffer.from(arrBuf);
    if (buf.length > MAX_BYTES) {
      return res.status(413).json({
        error: 'File lớn hơn 4.2MB (vượt giới hạn Vercel Free). Hãy bấm "Mở Link Drive" để tải trực tiếp và dùng nút "Copy Tên+MSSV"!'
      });
    }

    const driveCd = driveRes.headers.get('content-disposition') || '';
    const driveOrigName = parseContentDispositionFilename(driveCd);
    const driveExt = path.extname(driveOrigName || '');
    const orderExt = path.extname(o.fileName || '');
    const ext = driveExt || orderExt || '.stl';

    const cleanStudent = sanitizeDownloadSegment(o.studentName) || 'Khach';
    const cleanSid = sanitizeDownloadSegment(o.studentId) || 'MSSV';
    const rawDetail = (o.fileName && o.fileName !== 'File in 3D')
      ? path.basename(o.fileName, path.extname(o.fileName))
      : (driveOrigName ? path.basename(driveOrigName, driveExt) : '');
    const cleanDetail = sanitizeDownloadSegment(rawDetail);

    const finalName = cleanDetail
      ? `${cleanStudent} - ${cleanSid} - ${cleanDetail}${ext}`
      : `${cleanStudent} - ${cleanSid}${ext}`;

    const encodedName = encodeURIComponent(finalName);
    res.setHeader('Content-Type', 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodedName}`);
    res.setHeader('X-Download-Filename', encodedName);
    res.send(buf);
  }));

  app.delete('/api/admin/orders/:id', requireManager, wrap(async (req, res) => {
    const o = await dbApi.getOrderById(req.params.id);
    if (!o) return res.status(404).json({ error: 'Không tìm thấy đơn.' });
    await dbApi.deleteOrder(o.id);
    res.json({ ok: true });
  }));

  app.post('/api/admin/classes', requireManager, wrap(async (req, res) => {
    const name = String(req.body.name || '').trim();
    const description = String(req.body.description || '').trim();
    if (!name) return res.status(400).json({ error: 'Tên lớp không được để trống.' });
    const classes = await dbApi.getClasses();
    if (classes.some((c) => c.name.trim().toLowerCase() === name.toLowerCase())) {
      return res.status(400).json({ error: 'Lớp này đã tồn tại.' });
    }
    const cls = await dbApi.createClass({ id: newId('CLS'), name, description, createdAt: nowIso() });
    res.json({ cls });
  }));

  app.patch('/api/admin/classes/:id', requireManager, wrap(async (req, res) => {
    const classes = await dbApi.getClasses();
    const cls = classes.find((c) => c.id === req.params.id);
    if (!cls) return res.status(404).json({ error: 'Không tìm thấy lớp.' });

    const newName = String(req.body.name || '').trim();
    const desc = req.body.description !== undefined ? String(req.body.description || '').trim() : null;
    if (!newName) return res.status(400).json({ error: 'Tên lớp mới không được để trống.' });

    const existingOther = classes.find(
      (c) => c.id !== cls.id && c.name.trim().toLowerCase() === newName.toLowerCase()
    );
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

  app.delete('/api/admin/classes/:id', requireManager, wrap(async (req, res) => {
    const [classes, orders] = await Promise.all([dbApi.getClasses(), dbApi.getOrders()]);
    const cls = classes.find((c) => c.id === req.params.id);
    if (!cls) return res.status(404).json({ error: 'Không tìm thấy lớp.' });
    if (orders.some((o) => o.classId === cls.id)) {
      return res.status(400).json({ error: 'Lớp vẫn còn đơn hàng, hãy chuyển hoặc xóa đơn trước khi xóa lớp.' });
    }
    await dbApi.deleteClass(cls.id);
    res.json({ ok: true });
  }));

  app.post('/api/admin/team/create', requireManager, requireOwner, wrap(async (req, res) => {
    const name = String(req.body.name || '').trim();
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    const role = req.body.role === 'owner' ? 'owner' : 'manager';

    if (!name || !username || !password) {
      return res.status(400).json({ error: 'Vui lòng nhập đầy đủ Tên, Tên đăng nhập và Mật khẩu.' });
    }
    if (password.length < 4) {
      return res.status(400).json({ error: 'Mật khẩu phải từ 4 ký tự trở lên.' });
    }
    const managers = await dbApi.getManagers();
    if (managers.some((m) => m.username.toLowerCase() === username.toLowerCase())) {
      return res.status(400).json({ error: 'Tên đăng nhập đã tồn tại.' });
    }

    const mgr = await dbApi.createManager({
      id: newId('MGR'),
      username,
      name,
      passwordHash: hashPassword(password),
      role,
      active: true,
      createdAt: nowIso(),
      createdBy: req.managerSession.name
    });
    res.json({
      manager: { id: mgr.id, username: mgr.username, name: mgr.name, role: mgr.role, active: mgr.active, createdAt: mgr.createdAt, createdBy: mgr.createdBy }
    });
  }));

  app.post('/api/admin/team/invite', requireManager, requireOwner, wrap(async (req, res) => {
    const label = String(req.body.label || 'Đồng quản lý mới').trim();
    const role = req.body.role === 'owner' ? 'owner' : 'manager';
    const inv = await dbApi.createInvite({
      token: crypto.randomBytes(8).toString('hex'),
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

  app.delete('/api/admin/team/invites/:token', requireManager, requireOwner, wrap(async (req, res) => {
    await dbApi.deleteInvite(req.params.token);
    res.json({ ok: true });
  }));

  app.patch('/api/admin/team/:id', requireManager, wrap(async (req, res) => {
    const managers = await dbApi.getManagers();
    const mgr = managers.find((m) => m.id === req.params.id);
    if (!mgr) return res.status(404).json({ error: 'Không tìm thấy quản lý.' });

    const isSelf = mgr.id === req.managerSession.managerId;
    const isOwner = req.managerSession.role === 'owner';
    if (!isOwner && !isSelf) {
      return res.status(403).json({ error: 'Bạn chỉ có thể cập nhật số tài khoản của chính mình.' });
    }

    const patch = {};

    if (req.body.active !== undefined && req.body.active !== null) {
      if (!isOwner) return res.status(403).json({ error: 'Chỉ Chủ xưởng mới được khóa/mở tài khoản.' });
      if (isSelf) return res.status(400).json({ error: 'Không thể tự khóa tài khoản đang đăng nhập.' });
      patch.active = Boolean(req.body.active);
      if (!patch.active) await dbApi.deleteSessionsByManager(mgr.id);
    }
    if (req.body.role === 'owner' || req.body.role === 'manager') {
      if (!isOwner) return res.status(403).json({ error: 'Chỉ Chủ xưởng mới được đổi vai trò.' });
      if (!isSelf) patch.role = req.body.role;
    }

    const updatingBank = req.body.bankCode !== undefined || req.body.bankAccountNo !== undefined || req.body.bankAccountName !== undefined;
    if (updatingBank) {
      const bankCode = String(req.body.bankCode !== undefined ? req.body.bankCode : (mgr.bankCode || '')).trim().toUpperCase();
      const accNo = cleanBankAccountNo(req.body.bankAccountNo !== undefined ? req.body.bankAccountNo : (mgr.bankAccountNo || ''));
      if (!bankCode || !isValidBankAccountNo(accNo)) {
        return res.status(400).json({ error: 'Vui lòng chọn Ngân hàng và nhập đầy đủ Số tài khoản (6–20 ký tự, không dấu cách) trước khi lưu.' });
      }
      patch.bankCode = bankCode;
      patch.bankAccountNo = accNo;
      if (req.body.bankAccountName !== undefined) {
        patch.bankAccountName = normalizeAsciiUpper(req.body.bankAccountName);
      }
    }

    if ('commissionRate' in req.body) {
      if (!isOwner) {
        return res.status(403).json({ error: 'Chỉ Chủ xưởng mới được chỉnh sửa tỷ lệ % hoa hồng.' });
      }
      if (req.body.commissionRate === null || req.body.commissionRate === '') {
        patch.commissionRate = null;
      } else {
        const r = Number(req.body.commissionRate);
        if (Number.isNaN(r) || r < 0 || r > 100) {
          return res.status(400).json({ error: 'Tỷ lệ hoa hồng phải nằm trong khoảng 0% đến 100%.' });
        }
        patch.commissionRate = r;
      }
    }

    await dbApi.updateManager(mgr.id, patch);
    res.json({ ok: true });
  }));

  app.get('/api/admin/commission/status', requireManager, wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const managerId = String(req.query.managerId || '').trim();
    const orderIds = String(req.query.orderIds || '').split(',').map((s) => s.trim()).filter(Boolean);
    const orders = await dbApi.getOrders();

    if (orderIds.length > 0) {
      const idSet = new Set(orderIds);
      const matched = orders.filter((o) => idSet.has(o.id));
      const settledCount = matched.filter((o) => o.commissionPaid).length;
      return res.json({
        settled: matched.length > 0 && settledCount >= matched.length,
        settledCount,
        totalCount: matched.length
      });
    }

    if (managerId) {
      const unpaid = orders.filter((o) => o.assignedToId === managerId && o.isPrinted && o.isPaid && Number(o.quotePrice || 0) > 0 && !o.commissionPaid);
      return res.json({
        settled: unpaid.length === 0,
        unpaidCount: unpaid.length
      });
    }

    res.status(400).json({ error: 'Thiếu managerId hoặc orderIds.' });
  }));

  app.post('/api/admin/commission/settle', requireManager, requireOwner, wrap(async (req, res) => {
    const orderIds = Array.isArray(req.body.orderIds) ? req.body.orderIds.map(String) : [];
    const managerId = String(req.body.managerId || '').trim();
    const now = nowIso();
    let settled = 0;

    if (orderIds.length > 0) {
      for (const id of orderIds) {
        const updated = await dbApi.updateOrder(id, { commissionPaid: true, commissionPaidAt: now, updatedAt: now });
        if (updated) settled++;
      }
    } else if (managerId) {
      const orders = await dbApi.getOrders();
      for (const o of orders) {
        if (o.assignedToId === managerId && o.isPrinted && o.isPaid && o.quotePrice > 0 && !o.commissionPaid) {
          await dbApi.updateOrder(o.id, { commissionPaid: true, commissionPaidAt: now, updatedAt: now });
          settled++;
        }
      }
    }
    res.json({ settled });
  }));

  app.delete('/api/admin/team/:id', requireManager, requireOwner, wrap(async (req, res) => {
    const managers = await dbApi.getManagers();
    const mgr = managers.find((m) => m.id === req.params.id);
    if (!mgr) return res.status(404).json({ error: 'Không tìm thấy.' });
    if (mgr.id === req.managerSession.managerId) {
      return res.status(400).json({ error: 'Không thể tự xóa chính mình.' });
    }
    const activeOwners = managers.filter((m) => m.role === 'owner' && m.active).length;
    if (mgr.role === 'owner' && activeOwners <= 1) {
      return res.status(400).json({ error: 'Phải giữ ít nhất 1 Chủ xưởng (owner).' });
    }
    await dbApi.deleteManager(mgr.id);
    res.json({ ok: true });
  }));

  app.post('/api/admin/expenses', requireManager, requireOwner, wrap(async (req, res) => {
    const title = String(req.body.title || '').trim();
    const amount = Number(req.body.amount);
    const note = String(req.body.note || '').trim();
    if (!title) return res.status(400).json({ error: 'Vui lòng nhập tên khoản chi.' });
    if (Number.isNaN(amount) || amount <= 0) {
      return res.status(400).json({ error: 'Số tiền chi phải lớn hơn 0.' });
    }
    const expense = await dbApi.createExpense({
      id: newId('EXP'),
      title,
      amount: Math.round(amount),
      note,
      createdBy: req.managerSession.name,
      createdAt: nowIso()
    });
    res.json({ expense });
  }));

  app.delete('/api/admin/expenses/:id', requireManager, requireOwner, wrap(async (req, res) => {
    await dbApi.deleteExpense(req.params.id);
    res.json({ ok: true });
  }));

  app.patch('/api/admin/settings', requireManager, requireOwner, wrap(async (req, res) => {
    const patch = {};
    if (req.body.companyName && String(req.body.companyName).trim()) {
      patch.companyName = String(req.body.companyName).trim();
    }
    if (req.body.announcement !== undefined) {
      patch.announcement = String(req.body.announcement || '').trim();
    }
    if (req.body.defaultMaterials !== undefined) {
      patch.defaultMaterials = String(req.body.defaultMaterials || '').trim();
    }
    if (req.body.bankCode !== undefined || req.body.bankAccountNo !== undefined) {
      const bCode = String(req.body.bankCode !== undefined ? req.body.bankCode : '').trim().toUpperCase();
      const bNo = cleanBankAccountNo(req.body.bankAccountNo !== undefined ? req.body.bankAccountNo : '');
      if (bCode || bNo) {
        if (!bCode || !isValidBankAccountNo(bNo)) {
          return res.status(400).json({ error: 'Vui lòng chọn Ngân hàng và nhập đúng Số tài khoản (6–20 ký tự).' });
        }
      }
      if (req.body.bankCode !== undefined) patch.bankCode = bCode;
      if (req.body.bankAccountNo !== undefined) patch.bankAccountNo = bNo;
    }
    if (req.body.bankAccountName !== undefined) {
      patch.bankAccountName = normalizeAsciiUpper(req.body.bankAccountName);
    }
    if (req.body.pricePerGram !== undefined && !Number.isNaN(Number(req.body.pricePerGram))) {
      patch.pricePerGram = Math.max(0, Number(req.body.pricePerGram));
    }
    if (req.body.pricePerHour !== undefined && !Number.isNaN(Number(req.body.pricePerHour))) {
      patch.pricePerHour = Math.max(0, Number(req.body.pricePerHour));
    }
    if (req.body.baseFee !== undefined && !Number.isNaN(Number(req.body.baseFee))) {
      patch.baseFee = Math.max(0, Number(req.body.baseFee));
    }
    if (req.body.commissionRate !== undefined && !Number.isNaN(Number(req.body.commissionRate))) {
      patch.commissionRate = Math.min(100, Math.max(0, Number(req.body.commissionRate)));
    }
    if (req.body.openingBalance !== undefined && !Number.isNaN(Number(req.body.openingBalance))) {
      patch.openingBalance = Math.round(Number(req.body.openingBalance));
    }
    const settings = await dbApi.updateSettings(patch);
    res.json({ settings });
  }));

  app.post('/api/admin/settings/webhook-secret', requireManager, requireOwner, wrap(async (req, res) => {
    const webhookSecret = crypto.randomBytes(12).toString('hex');
    const settings = await dbApi.updateSettings({ webhookSecret });
    res.json({ webhookSecret: settings.webhookSecret });
  }));

  app.post('/api/admin/settings/test-email', requireManager, requireOwner, wrap(async (req, res) => {
    const status = getMailStatus();
    if (!status.configured) {
      return res.status(400).json({
        error: 'Chưa cấu hình biến môi trường GMAIL_USER và GMAIL_APP_PASSWORD trên Vercel.'
      });
    }
    const targetEmail = String((req.body && req.body.to) || status.senderEmail || '').trim();
    if (!isEmailAddress(targetEmail)) {
      return res.status(400).json({ error: 'Địa chỉ email nhận thử không hợp lệ!' });
    }
    const settings = await dbApi.getSettings();
    const studio = settings.companyName || 'Xưởng in 3D FPOLY';
    await sendMailMessage({
      to: targetEmail,
      fromName: studio,
      subject: `[${studio}] Kiểm tra gửi email tự động`,
      text: `Xin chào,\n\nĐây là email kiểm tra từ hệ thống ${studio}.\nNếu bạn nhận được email này nghĩa là chức năng tự động gửi mail khi tích Đã in xong đã hoạt động bình thường.\n\nTrân trọng,\n${studio}`
    });
    res.json({ ok: true, to: targetEmail, message: `Đã gửi email thử tới ${targetEmail}!` });
  }));

  app.post('/api/webhooks/bank-notify', wrap(async (req, res) => {
    const settings = await dbApi.getSettings();
    const expectedSecret = String(settings.webhookSecret || '').trim();
    if (!expectedSecret) {
      return res.status(403).json({ ok: false, error: 'Chưa tạo mã bảo mật Webhook trong Cài đặt.' });
    }

    const bodyObj = (req.body && typeof req.body === 'object') ? req.body : {};
    const authHeader = String(req.headers.authorization || '');
    const bearerSecret = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const providedSecret = String(
      req.headers['x-webhook-secret']
      || req.query.secret
      || bodyObj.secret
      || bearerSecret
      || ''
    ).trim();

    if (!providedSecret || providedSecret !== expectedSecret) {
      return res.status(401).json({ ok: false, error: 'Sai mã bảo mật Webhook.' });
    }

    const rawText = typeof req.body === 'string'
      ? req.body
      : [
          bodyObj.title,
          bodyObj.not_title,
          bodyObj.text,
          bodyObj.not_text,
          bodyObj.notification,
          bodyObj.message,
          bodyObj.sms_message,
          bodyObj.content,
          bodyObj.body
        ].filter(Boolean).join(' ');

    const commParsed = parseCommissionNotification(rawText, bodyObj.amount);
    if (!commParsed.ignored) {
      const [managers, orders] = await Promise.all([
        dbApi.getManagers(),
        dbApi.getOrders()
      ]);
      const mgr = findMatchedManagerByComm(managers, commParsed);
      if (!mgr) {
        return res.json({ ok: true, type: 'commission', matched: false, reason: 'manager_not_found' });
      }

      const rate = (mgr.commissionRate !== null && mgr.commissionRate !== undefined)
        ? Number(mgr.commissionRate)
        : Number(settings.commissionRate ?? 30);
      const now = nowIso();

      let targetOrders = [];
      if (commParsed.orderRef) {
        const compactRef = commParsed.orderRef.replace(/-/g, '').toUpperCase();
        const one = orders.find((o) => String(o.id || '').replace(/-/g, '').toUpperCase() === compactRef);
        if (!one) {
          return res.json({ ok: true, type: 'commission', matched: false, reason: 'order_not_found', orderRef: commParsed.orderRef });
        }
        if (one.assignedToId !== mgr.id) {
          return res.json({ ok: true, type: 'commission', matched: false, reason: 'manager_mismatch', orderId: one.id, managerId: mgr.id });
        }
        if (one.commissionPaid) {
          return res.json({ ok: true, type: 'commission', matched: true, alreadySettled: true, orderId: one.id, managerId: mgr.id });
        }
        if (!one.isPrinted || !one.isPaid || Number(one.quotePrice || 0) <= 0) {
          return res.json({ ok: true, type: 'commission', matched: true, settled: false, reason: 'order_not_eligible', orderId: one.id });
        }
        targetOrders = [one];
      } else {
        targetOrders = orders.filter((o) => o.assignedToId === mgr.id && o.isPrinted && o.isPaid && Number(o.quotePrice || 0) > 0 && !o.commissionPaid);
        if (targetOrders.length === 0) {
          return res.json({ ok: true, type: 'commission', matched: true, alreadySettled: true, managerId: mgr.id });
        }
      }

      const expectedCommission = targetOrders.reduce((sum, o) => sum + Math.round(Number(o.quotePrice || 0) * rate / 100), 0);
      if (expectedCommission <= 0 || commParsed.amount < expectedCommission) {
        return res.json({
          ok: true,
          type: 'commission',
          matched: true,
          settled: false,
          reason: 'insufficient_amount',
          managerId: mgr.id,
          received: commParsed.amount,
          expected: expectedCommission
        });
      }

      const settledIds = [];
      for (const ord of targetOrders) {
        await dbApi.updateOrder(ord.id, { commissionPaid: true, commissionPaidAt: now, updatedAt: now });
        settledIds.push(ord.id);
      }

      return res.json({
        ok: true,
        type: 'commission',
        matched: true,
        settled: true,
        settledCount: settledIds.length,
        managerId: mgr.id,
        orderIds: settledIds,
        amount: commParsed.amount
      });
    }

    const bulkParsed = parseBulkOrderNotification(rawText, bodyObj.amount);
    if (!bulkParsed.ignored) {
      const orders = await dbApi.getOrders();
      const targetSidLower = bulkParsed.studentId.toLowerCase();
      const allUnpaid = orders.filter((o) =>
        String(o.studentId || '').trim().toLowerCase() === targetSidLower
        && !o.isPaid
        && Number(o.quotePrice || 0) > 0
      );

      if (allUnpaid.length === 0) {
        const anyMine = orders.some((o) => String(o.studentId || '').trim().toLowerCase() === targetSidLower);
        if (!anyMine) {
          return res.json({ ok: true, type: 'bulk_order', matched: false, reason: 'student_orders_not_found', studentId: bulkParsed.studentId });
        }
        return res.json({ ok: true, type: 'bulk_order', matched: true, alreadyPaid: true, studentId: bulkParsed.studentId });
      }

      const sumQuote = (list) => list.reduce((s, o) => s + Math.round(Number(o.quotePrice || 0)), 0);
      const totalAll = sumQuote(allUnpaid);
      const doneUnpaid = allUnpaid.filter((o) => o.isPrinted || o.status === 'done' || o.status === 'delivered');
      const totalDone = sumQuote(doneUnpaid);

      let toPay = null;
      if (totalAll > 0 && bulkParsed.amount >= totalAll) {
        toPay = allUnpaid;
      } else if (doneUnpaid.length > 0 && totalDone > 0 && bulkParsed.amount >= totalDone) {
        toPay = doneUnpaid;
      } else {
        const singleMatch = allUnpaid.find((o) => Math.round(Number(o.quotePrice || 0)) === bulkParsed.amount);
        if (singleMatch) toPay = [singleMatch];
      }

      if (!toPay || toPay.length === 0) {
        return res.json({
          ok: true,
          type: 'bulk_order',
          matched: true,
          paid: false,
          reason: 'insufficient_amount',
          studentId: bulkParsed.studentId,
          received: bulkParsed.amount,
          expected: totalAll
        });
      }

      const now = nowIso();
      const paidIds = [];
      for (const ord of toPay) {
        await dbApi.updateOrder(ord.id, { isPaid: true, paymentMethod: 'transfer', updatedAt: now });
        paidIds.push(ord.id);
      }

      return res.json({
        ok: true,
        type: 'bulk_order',
        matched: true,
        paid: true,
        paidCount: paidIds.length,
        orderIds: paidIds,
        studentId: bulkParsed.studentId,
        amount: bulkParsed.amount
      });
    }

    const parsed = parseBankNotification(rawText, bodyObj.amount);
    if (parsed.ignored) {
      return res.json({ ok: true, ignored: true, reason: parsed.reason });
    }

    const orders = await dbApi.getOrders();
    const compactRef = parsed.orderRef.replace(/-/g, '').toUpperCase();
    const matchedOrder = orders.find((o) => String(o.id || '').replace(/-/g, '').toUpperCase() === compactRef);
    if (!matchedOrder) {
      return res.json({ ok: true, matched: false, reason: 'order_not_found', orderRef: parsed.orderRef });
    }

    if (matchedOrder.isPaid) {
      return res.json({ ok: true, matched: true, alreadyPaid: true, orderId: matchedOrder.id });
    }

    const expectedAmount = Number(matchedOrder.quotePrice || 0);
    if (expectedAmount <= 0 || parsed.amount < expectedAmount) {
      return res.json({
        ok: true,
        matched: true,
        paid: false,
        reason: 'insufficient_amount',
        orderId: matchedOrder.id,
        received: parsed.amount,
        expected: expectedAmount
      });
    }

    await dbApi.updateOrder(matchedOrder.id, {
      isPaid: true,
      paymentMethod: 'transfer',
      updatedAt: nowIso()
    });

    res.json({
      ok: true,
      matched: true,
      paid: true,
      orderId: matchedOrder.id,
      amount: parsed.amount
    });
  }));

  // =========================================================
  // AUTO BACKUP & RESTORE ENDPOINTS
  // =========================================================
  app.get('/api/cron/daily-backup', wrap(async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const cronSecret = String(process.env.CRON_SECRET || '').trim();
    const settings = await dbApi.getSettings();
    const webhookSecret = String(settings.webhookSecret || '').trim();
    const authHeader = String(req.headers.authorization || '');
    const bearer = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
    const querySecret = String(req.query.secret || '').trim();
    const isVercelCronHeader = req.headers['x-vercel-cron'] === '1';

    const hasCronSecretMatch = Boolean(cronSecret && bearer === cronSecret);
    const hasWebhookSecretMatch = Boolean(webhookSecret && (querySecret === webhookSecret || bearer === webhookSecret));
    const authorized = cronSecret
      ? (hasCronSecretMatch || hasWebhookSecretMatch)
      : (isVercelCronHeader || hasWebhookSecretMatch);

    if (!authorized) {
      return res.status(401).json({ ok: false, error: 'Unauthorized backup cron trigger.' });
    }

    const meta = await dbApi.getBackupMeta();
    const lastMs = meta && meta.lastBackupAt ? Date.parse(meta.lastBackupAt) : 0;
    const hoursSinceLast = lastMs ? ((Date.now() - lastMs) / 3600000) : Infinity;
    const forceRun = req.query.force === '1' && (hasCronSecretMatch || hasWebhookSecretMatch);
    if (!forceRun && hoursSinceLast < 12) {
      // Query nhẹ giữ Supabase thức ngay cả khi bỏ qua gửi mail trùng trong 12 giờ
      await dbApi.getClasses();
      return res.json({
        ok: true,
        skipped: true,
        reason: 'already_backed_up_recently',
        lastBackupAt: meta.lastBackupAt
      });
    }

    const result = await runBackupToEmail(dbApi, mailer);
    if (!result.ok) {
      return res.json({
        ok: false,
        notConfigured: Boolean(result.notConfigured),
        error: result.error
      });
    }
    res.json({
      ok: true,
      counts: result.counts,
      lastBackupAt: result.backupMeta ? result.backupMeta.lastBackupAt : nowIso()
    });
  }));

  app.get('/api/admin/backup/export', requireManager, requireOwner, wrap(async (req, res) => {
    const payload = await buildBackupPayload(dbApi);
    const datePart = (payload.exportedAt || nowIso()).slice(0, 10);
    const filename = `print3d-backup-${datePart}.json`;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(JSON.stringify(payload, null, 2));
  }));

  app.post('/api/admin/backup/send-now', requireManager, requireOwner, wrap(async (req, res) => {
    const targetEmail = String((req.body && req.body.to) || '').trim();
    const result = await runBackupToEmail(dbApi, mailer, targetEmail);
    if (!result.ok) {
      return res.status(400).json({ error: result.error || 'Không gửi được email sao lưu.' });
    }
    res.json({
      ok: true,
      message: `Đã gửi file sao lưu (${result.filename}) tới ${result.sentTo}!`,
      backupMeta: result.backupMeta,
      counts: result.counts
    });
  }));

  app.post('/api/admin/backup/restore', requireManager, requireOwner, wrap(async (req, res) => {
    const raw = (req.body && req.body.backup) ? req.body.backup : req.body;
    const result = await restoreBackupMissingItems(raw, dbApi);
    res.json({
      ok: true,
      ...result,
      message: `Khôi phục xong: +${result.addedClasses} lớp, +${result.addedOrders} đơn, +${result.addedExpenses} khoản chi (giữ nguyên ${result.skippedExisting} mục đang có).`
    });
  }));

  app.use(express.static(publicDir));
  app.get('*', (req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).json({ error: err.message || 'Lỗi máy chủ' });
  });

  return app;
}

module.exports = { createApp, parseBankNotification, parseCommissionNotification, parseBulkOrderNotification };
