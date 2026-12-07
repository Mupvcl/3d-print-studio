const nodemailer = require('nodemailer');

function isEmailAddress(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(email || '').trim());
}

function getGmailConfig() {
  const user = String(process.env.GMAIL_USER || '').trim();
  const pass = String(process.env.GMAIL_APP_PASSWORD || '').replace(/\s+/g, '').trim();
  if (!user || !pass) return null;
  return { user, pass };
}

function getResendConfig() {
  const apiKey = String(process.env.RESEND_API_KEY || '').trim();
  const from = String(process.env.RESEND_FROM || '').trim();
  if (!apiKey || !from) return null;
  return { apiKey, from };
}

function maskEmail(email) {
  const clean = String(email || '').trim();
  const at = clean.indexOf('@');
  if (at <= 2) return clean;
  return clean.slice(0, 2) + '***' + clean.slice(at);
}

function getMailStatus() {
  const gmail = getGmailConfig();
  if (gmail) {
    return {
      configured: true,
      provider: 'gmail',
      senderEmail: gmail.user,
      senderDisplay: maskEmail(gmail.user)
    };
  }
  const resend = getResendConfig();
  if (resend) {
    return {
      configured: true,
      provider: 'resend',
      senderEmail: resend.from,
      senderDisplay: resend.from
    };
  }
  return { configured: false, provider: 'none', senderEmail: '', senderDisplay: '' };
}

function resolveBaseUrl(req) {
  const envUrl = String(process.env.PUBLIC_BASE_URL || '').trim().replace(/\/+$/, '');
  if (envUrl) return envUrl;
  if (!req || typeof req.get !== 'function') return 'https://3d-print-studio-lovat.vercel.app';
  const protoHeader = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const hostHeader = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  if (!hostHeader) return 'https://3d-print-studio-lovat.vercel.app';
  return `${protoHeader}://${hostHeader}`;
}

function buildOrderPayUrl(baseUrl, studentId, orderIds, withPayParam) {
  const url = new URL(baseUrl.replace(/\/+$/, '') + '/');
  if (studentId) url.searchParams.set('mssv', String(studentId).trim());
  const cleanIds = (orderIds || []).filter(Boolean);
  if (cleanIds.length === 1) url.searchParams.set('order', cleanIds[0]);
  else if (cleanIds.length >= 2) url.searchParams.set('orders', cleanIds.join(','));
  if (withPayParam) url.searchParams.set('pay', '1');
  return url.toString();
}

function buildDoneEmailData(orders, settings, baseUrl) {
  const list = Array.isArray(orders) ? orders.filter(Boolean) : [];
  if (list.length === 0) return null;

  const first = list[0];
  const studio = (settings && settings.companyName) ? String(settings.companyName).trim() : 'Xưởng in 3D FPOLY';
  const to = String(first.customerEmail || '').trim();

  if (list.length === 1) {
    const o = first;
    const price = Math.round(Number(o.quotePrice || 0));
    const shouldAutoPay = price > 0 && !o.isPaid;
    const orderLink = buildOrderPayUrl(baseUrl, o.studentId, [o.id], shouldAutoPay);
    const subject = `[${studio}] Bản in "${o.fileName}" đã in xong - Lớp ${o.className}`;
    const lines = [
      `Chào ${o.studentName} (${o.studentId}),`,
      ``,
      `Bản in 3D "${o.fileName}" (Lớp ${o.className}, SL: ${o.quantity || 1}) của bạn đã được ${studio} in xong!`
    ];
    if (price > 0) {
      if (o.isPaid) {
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
    lines.push(``, `Bạn vui lòng liên hệ xưởng để nhận sản phẩm nhé.`, ``, `Trân trọng,`, studio);
    return { to, subject, text: lines.join('\n') };
  }

  const unpaidOrders = list.filter((o) => Number(o.quotePrice || 0) > 0 && !o.isPaid);
  const targetForLink = unpaidOrders.length > 0 ? unpaidOrders : list;
  const orderLink = buildOrderPayUrl(baseUrl, first.studentId, targetForLink.map((o) => o.id), unpaidOrders.length > 0);
  const totalUnpaid = unpaidOrders.reduce((sum, o) => sum + Math.round(Number(o.quotePrice || 0)), 0);
  const subject = `[${studio}] ${list.length} bản in của bạn đã in xong - Lớp ${first.className}`;

  const lines = [
    `Chào ${first.studentName} (${first.studentId}),`,
    ``,
    `${list.length} bản in 3D (Lớp ${first.className}) của bạn đã được ${studio} in xong:`,
    ...list.map((o, idx) => {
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
  return { to, subject, text: lines.join('\n') };
}

async function sendViaGmail({ to, subject, text, fromName, attachments }) {
  const gmail = getGmailConfig();
  if (!gmail) throw new Error('Chưa cấu hình GMAIL_USER hoặc GMAIL_APP_PASSWORD.');
  const transporter = nodemailer.createTransport({
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    auth: { user: gmail.user, pass: gmail.pass },
    connectionTimeout: 8000,
    greetingTimeout: 8000,
    socketTimeout: 10000
  });
  const safeName = String(fromName || 'Xưởng in 3D FPOLY').replace(/["\r\n]/g, '');
  const mailPayload = {
    from: `"${safeName}" <${gmail.user}>`,
    to,
    subject,
    text
  };
  if (Array.isArray(attachments) && attachments.length > 0) {
    mailPayload.attachments = attachments;
  }
  await transporter.sendMail(mailPayload);
}

async function sendViaResend({ to, subject, text, fromName, attachments }) {
  const resend = getResendConfig();
  if (!resend) throw new Error('Chưa cấu hình RESEND_API_KEY hoặc RESEND_FROM.');
  const safeName = String(fromName || 'Xưởng in 3D FPOLY').replace(/["\r\n]/g, '');
  const fromHeader = resend.from.includes('<') ? resend.from : `${safeName} <${resend.from}>`;
  const body = { from: fromHeader, to: [to], subject, text };
  if (Array.isArray(attachments) && attachments.length > 0) {
    body.attachments = attachments.map((att) => ({
      filename: att.filename,
      content: Buffer.isBuffer(att.content) ? att.content.toString('base64') : Buffer.from(String(att.content || ''), 'utf8').toString('base64')
    }));
  }
  const resp = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${resend.apiKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    throw new Error(`Resend HTTP ${resp.status}: ${errText || 'Không gửi được email.'}`);
  }
}

async function sendMailMessage({ to, subject, text, fromName, attachments }) {
  if (getGmailConfig()) return sendViaGmail({ to, subject, text, fromName, attachments });
  if (getResendConfig()) return sendViaResend({ to, subject, text, fromName, attachments });
  throw new Error('Chưa cấu hình dịch vụ gửi email.');
}

async function sendDoneEmailsForOrders(orders, settings, baseUrl, customSender = null) {
  const list = Array.isArray(orders) ? orders.filter(Boolean) : [];
  const status = customSender ? { configured: true, provider: 'custom' } : getMailStatus();
  if (list.length === 0) {
    return { sent: 0, skippedNoEmail: 0, failed: 0, notConfigured: !status.configured, lastError: '' };
  }
  if (!status.configured) {
    return { sent: 0, skippedNoEmail: 0, failed: 0, notConfigured: true, lastError: '' };
  }

  let skippedNoEmail = 0;
  const groups = new Map();
  for (const o of list) {
    const email = String(o.customerEmail || '').trim().toLowerCase();
    if (!isEmailAddress(email)) {
      skippedNoEmail++;
      continue;
    }
    const sid = String(o.studentId || '').trim().toLowerCase();
    const key = `${email}::${sid}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(o);
  }

  let sent = 0;
  let failed = 0;
  let lastError = '';
  const fromName = (settings && settings.companyName) ? String(settings.companyName).trim() : 'Xưởng in 3D FPOLY';
  const sender = customSender || sendMailMessage;

  for (const groupOrders of groups.values()) {
    const mailData = buildDoneEmailData(groupOrders, settings, baseUrl);
    if (!mailData || !isEmailAddress(mailData.to)) continue;
    try {
      await sender({ to: mailData.to, subject: mailData.subject, text: mailData.text, fromName });
      sent++;
    } catch (err) {
      failed++;
      lastError = err && err.message ? err.message : 'Lỗi gửi email.';
    }
  }

  return { sent, skippedNoEmail, failed, notConfigured: false, lastError };
}

function buildOrderResubmitUrl(baseUrl, studentId, orderId) {
  const url = new URL(baseUrl.replace(/\/+$/, '') + '/');
  if (studentId) url.searchParams.set('mssv', String(studentId).trim());
  if (orderId) url.searchParams.set('order', String(orderId).trim());
  url.searchParams.set('resubmit', '1');
  return url.toString();
}

function buildErrorEmailData(order, settings, baseUrl) {
  if (!order) return null;
  const studio = (settings && settings.companyName) ? String(settings.companyName).trim() : 'Xưởng in 3D FPOLY';
  const to = String(order.customerEmail || '').trim();
  const reason = String(order.errorReason || '').trim() || 'File cần chỉnh sửa lại trước khi in.';
  const orderLink = buildOrderResubmitUrl(baseUrl, order.studentId, order.id);
  const subject = `[${studio}] File in 3D "${order.fileName}" bị lỗi - Lớp ${order.className}`;
  const lines = [
    `Chào ${order.studentName} (${order.studentId}),`,
    ``,
    `File "${order.fileName}" (Lớp ${order.className}) bạn gửi tới ${studio} hiện gặp lỗi kỹ thuật nên chưa thể in:`,
    `- Lý do lỗi: ${reason}`,
    ``,
    `Bạn vui lòng chỉnh sửa lại file (hoặc bật quyền xem công khai Google Drive), sau đó bấm thẳng vào link bên dưới để đến đúng đơn của bạn và gửi lại Link Google Drive mới:`,
    `  ${orderLink}`,
    ``,
    `Trân trọng,`,
    studio
  ];
  return { to, subject, text: lines.join('\n') };
}

async function sendErrorEmailForOrder(order, settings, baseUrl, customSender = null) {
  const status = customSender ? { configured: true, provider: 'custom' } : getMailStatus();
  if (!order) {
    return { sent: 0, skippedNoEmail: 0, failed: 0, notConfigured: !status.configured, lastError: '' };
  }
  if (!status.configured) {
    return { sent: 0, skippedNoEmail: 0, failed: 0, notConfigured: true, lastError: '' };
  }
  const email = String(order.customerEmail || '').trim().toLowerCase();
  if (!isEmailAddress(email)) {
    return { sent: 0, skippedNoEmail: 1, failed: 0, notConfigured: false, lastError: '' };
  }

  const fromName = (settings && settings.companyName) ? String(settings.companyName).trim() : 'Xưởng in 3D FPOLY';
  const mailData = buildErrorEmailData(order, settings, baseUrl);
  const sender = customSender || sendMailMessage;
  try {
    await sender({ to: mailData.to, subject: mailData.subject, text: mailData.text, fromName });
    return { sent: 1, skippedNoEmail: 0, failed: 0, notConfigured: false, lastError: '' };
  } catch (err) {
    return {
      sent: 0,
      skippedNoEmail: 0,
      failed: 1,
      notConfigured: false,
      lastError: err && err.message ? err.message : 'Lỗi gửi email báo lỗi.'
    };
  }
}

function buildQuoteEmailData(order, settings, baseUrl) {
  if (!order) return null;
  const studio = (settings && settings.companyName) ? String(settings.companyName).trim() : 'Xưởng in 3D FPOLY';
  const to = String(order.customerEmail || '').trim();
  const price = Math.round(Number(order.quotePrice || 0));
  const payUrl = buildOrderPayUrl(baseUrl, order.studentId, [order.id], true);
  const subject = `[${studio}] Báo giá đơn "${order.fileName}" (${price.toLocaleString('vi-VN')} đ) - Lớp ${order.className}`;

  const specParts = [];
  if (order.weightGrams) specParts.push(`${order.weightGrams}g`);
  if (order.printHours) specParts.push(`${order.printHours}h in`);
  if (order.quoteNote) specParts.push(order.quoteNote);

  const lines = [
    `Chào ${order.studentName} (${order.studentId}),`,
    ``,
    `Đơn in 3D "${order.fileName}" (Lớp ${order.className}, SL: ${order.quantity || 1}) của bạn đã được ${studio} kiểm tra và báo giá:`,
    `- Chi phí in: ${price.toLocaleString('vi-VN')} đ${specParts.length > 0 ? ` (${specParts.join(' • ')})` : ''}`,
    ``,
    `- Bấm vào link sau để mở thẳng mã QR thanh toán cho đơn của bạn:`,
    `  ${payUrl}`,
    ``,
    `Lưu ý: Xưởng ưu tiên xếp đơn đã thanh toán lên đầu hàng chờ — bạn chuyển khoản sớm để đơn tự động được đưa lên trước khi in nhé!`,
    ``,
    `Trân trọng,`,
    studio
  ];
  return { to, subject, text: lines.join('\n') };
}

async function sendQuoteEmailForOrder(order, settings, baseUrl, customSender = null) {
  const status = customSender ? { configured: true, provider: 'custom' } : getMailStatus();
  if (!order) {
    return { sent: 0, skippedNoEmail: 0, failed: 0, notConfigured: !status.configured, lastError: '' };
  }
  if (!status.configured) {
    return { sent: 0, skippedNoEmail: 0, failed: 0, notConfigured: true, lastError: '' };
  }
  const email = String(order.customerEmail || '').trim().toLowerCase();
  if (!isEmailAddress(email)) {
    return { sent: 0, skippedNoEmail: 1, failed: 0, notConfigured: false, lastError: '' };
  }

  const fromName = (settings && settings.companyName) ? String(settings.companyName).trim() : 'Xưởng in 3D FPOLY';
  const mailData = buildQuoteEmailData(order, settings, baseUrl);
  const sender = customSender || sendMailMessage;
  try {
    await sender({ to: mailData.to, subject: mailData.subject, text: mailData.text, fromName });
    return { sent: 1, skippedNoEmail: 0, failed: 0, notConfigured: false, lastError: '' };
  } catch (err) {
    return {
      sent: 0,
      skippedNoEmail: 0,
      failed: 1,
      notConfigured: false,
      lastError: err && err.message ? err.message : 'Lỗi gửi email báo giá.'
    };
  }
}

module.exports = {
  isEmailAddress,
  getMailStatus,
  resolveBaseUrl,
  buildDoneEmailData,
  buildErrorEmailData,
  buildQuoteEmailData,
  sendMailMessage,
  sendDoneEmailsForOrders,
  sendErrorEmailForOrder,
  sendQuoteEmailForOrder
};
