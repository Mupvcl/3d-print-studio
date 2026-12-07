const crypto = require('crypto');

function parseVndNumber(rawStr) {
  if (!rawStr) return 0;
  let cleaned = String(rawStr).trim().replace(/[.,]00$/, '');
  cleaned = cleaned.replace(/[.,\s]/g, '');
  const n = Number(cleaned);
  return (!Number.isNaN(n) && n > 0) ? n : 0;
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

function extractIncomingVndAmount(text, explicitAmount = null) {
  const hasPlusAmount = /\+\s*[0-9][0-9.,]{1,15}/.test(text);
  const hasExplicitOutgoing = /(?:^|[\s:])-\s*[0-9][0-9.,]{2,15}\s*(?:vnd|vnđ|đ|d)?/i.test(text)
    || /\b(?:chuyển đi|thanh toán đi|trừ tiền|ghi nợ)\b/i.test(text);

  if (!hasPlusAmount && hasExplicitOutgoing) {
    return { errorReason: 'outgoing_tx', amount: 0 };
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
    return { errorReason: 'no_incoming_amount', amount: 0 };
  }
  return { errorReason: '', amount };
}

function parseBankNotification(rawText, explicitAmount = null) {
  const text = String(rawText || '').trim();
  if (!text) return { ignored: true, reason: 'empty_text' };

  const orderMatch = text.match(/(?:^|[^A-Z0-9])ORD-?([A-Z0-9]{6,12})(?=$|[^A-Z0-9])/i);
  if (!orderMatch) {
    return { ignored: true, reason: 'no_order_id' };
  }
  const orderRef = 'ORD-' + orderMatch[1].toUpperCase();
  const parsedAmt = extractIncomingVndAmount(text, explicitAmount);
  if (parsedAmt.errorReason) {
    return { ignored: true, reason: parsedAmt.errorReason, orderRef };
  }
  return { ignored: false, orderRef, amount: parsedAmt.amount };
}

function parseCommissionNotification(rawText, explicitAmount = null) {
  const text = String(rawText || '').trim();
  if (!text) return { ignored: true, reason: 'empty_text' };

  const norm = normalizeAsciiUpper(text);
  let targetUsername = '';
  let orderRef = '';

  const singleMatch = norm.match(/\bHH\s+([A-Z0-9_.-]{2,32})\s+ORD-?([A-Z0-9]{6,12})\b/);
  if (singleMatch) {
    targetUsername = singleMatch[1].toLowerCase();
    orderRef = 'ORD-' + singleMatch[2];
  } else {
    const lumpMatch = norm.match(/\bHOA\s*HONG\s+(?:[0-9]{1,3}\s+)?([A-Z0-9_.-]{2,32})\b/);
    if (lumpMatch) {
      targetUsername = lumpMatch[1].toLowerCase();
    }
  }

  if (!targetUsername) {
    return { ignored: true, reason: 'no_commission_pattern' };
  }

  const parsedAmt = extractIncomingVndAmount(text, explicitAmount);
  if (parsedAmt.errorReason) {
    return { ignored: true, reason: parsedAmt.errorReason, targetUsername, orderRef };
  }
  return { ignored: false, targetUsername, orderRef, amount: parsedAmt.amount };
}

function parseBulkOrderNotification(rawText, explicitAmount = null) {
  const text = String(rawText || '').trim();
  if (!text) return { ignored: true, reason: 'empty_text' };

  const norm = normalizeAsciiUpper(text);
  const gopMatch = norm.match(/\bIN3D\s*GOP\s+([A-Z0-9]{3,24})\b/);
  const truncatedQrMatch = !/(?:^|[^A-Z0-9])ORD-?[A-Z0-9]{6,12}/.test(norm)
    ? norm.match(/(?:^|[^A-Z0-9])IN3D\s+([A-Z]{1,4}[0-9]{3,10})(?=$|[^A-Z0-9])/)
    : null;
  const studentId = gopMatch ? gopMatch[1] : (truncatedQrMatch ? truncatedQrMatch[1] : '');
  if (!studentId) {
    return { ignored: true, reason: 'no_bulk_pattern' };
  }

  const parsedAmt = extractIncomingVndAmount(text, explicitAmount);
  if (parsedAmt.errorReason) {
    return { ignored: true, reason: parsedAmt.errorReason, studentId };
  }
  return { ignored: false, studentId, amount: parsedAmt.amount };
}

function parsePrinterNotification(bodyObj, rawText) {
  const obj = (bodyObj && typeof bodyObj === 'object') ? bodyObj : {};
  const text = String(rawText || '').trim();
  const explicitPrinter = String(obj.printer || obj.printerName || '').trim();
  const explicitFile = String(obj.fileName || obj.filename || obj.jobName || '').trim();
  const explicitIds = Array.isArray(obj.orderIds) ? obj.orderIds.map(String).filter(Boolean) : [];
  const stateVal = String(obj.state || obj.status || obj.event || '').trim().toLowerCase();

  const combined = [text, explicitFile, explicitPrinter].filter(Boolean).join(' ');
  const norm = normalizeAsciiUpper(combined);

  // Detect whether notification signals completion (from FlashMaker, LAN agent, or Automate)
  const isDoneEvent = stateVal === 'finish' || stateVal === 'finished' || stateVal === 'completed' || stateVal === 'complete' || stateVal === 'done'
    || /\b(COMPLETED|COMPLETE|FINISHED|FINISH|DONE|PRINT FINISHED|IN XONG|HOAN THANH)\b/.test(norm);

  if (!isDoneEvent && explicitIds.length === 0) {
    return { ignored: true, reason: 'not_completion_event' };
  }

  const orderRefs = [];
  const ordMatches = combined.match(/\bORD-?[A-Z0-9]{6,12}\b/gi) || [];
  for (const m of ordMatches) {
    const normalized = 'ORD-' + m.toUpperCase().replace(/^ORD-?/, '');
    if (!orderRefs.includes(normalized)) orderRefs.push(normalized);
  }
  for (const eid of explicitIds) {
    if (!orderRefs.includes(eid)) orderRefs.push(eid);
  }

  let printerName = explicitPrinter;
  if (!printerName) {
    const mPrinter = combined.match(/(?:Máy|May|Ban|Bàn|Printer)\s*([0-9A-Za-z_-]{1,16})/i);
    if (mPrinter) printerName = mPrinter[0].trim();
  }

  const studentIds = [];
  const sidMatches = combined.match(/\b(?:PS|PD|PC|PH|PP|PK|SE|SS|SA|HE|HA|QE|CE|CS)[0-9]{4,8}\b/gi) || [];
  for (const s of sidMatches) {
    const upper = s.toUpperCase();
    if (!studentIds.includes(upper)) studentIds.push(upper);
  }

  return {
    ignored: false,
    printerName,
    fileName: explicitFile,
    orderRefs,
    studentIds,
    rawText: combined
  };
}

function createTxFingerprint(rawText, bodyObj) {
  const obj = (bodyObj && typeof bodyObj === 'object') ? bodyObj : {};
  const explicitId = String(obj.txId || obj.transactionId || obj.reference || '').trim();
  if (explicitId) return `tx:${explicitId}`;
  const clean = String(rawText || '').replace(/\s+/g, ' ').trim();
  if (!clean) return '';
  return 'sha1:' + crypto.createHash('sha1').update(clean, 'utf8').digest('hex').slice(0, 24);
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

function matchUnpaidOrdersByNameAndAmount(rawText, orders, explicitAmount = null) {
  const text = String(rawText || '').trim();
  if (!text) return { matched: false, reason: 'empty_text', orders: [], amount: 0 };

  const parsedAmt = extractIncomingVndAmount(text, explicitAmount);
  if (parsedAmt.errorReason) {
    return { matched: false, reason: parsedAmt.errorReason, orders: [], amount: 0 };
  }
  const amount = parsedAmt.amount;
  const normText = ` ${normalizeAsciiUpper(text).replace(/[^A-Z0-9]+/g, ' ').trim()} `;

  const unpaid = (orders || []).filter((o) => !o.isPaid && Number(o.quotePrice || 0) > 0);
  const byStudent = new Map();
  for (const o of unpaid) {
    const normName = normalizeAsciiUpper(o.studentName).replace(/[^A-Z0-9]+/g, ' ').trim();
    if (!normName || normName.split(' ').length < 2) continue;
    if (!normText.includes(` ${normName} `)) continue;
    const key = String(o.studentId || normName).trim().toLowerCase();
    if (!byStudent.has(key)) byStudent.set(key, []);
    byStudent.get(key).push(o);
  }

  const candidateGroups = [];
  for (const list of byStudent.values()) {
    const exactSingle = list.filter((o) => Math.round(Number(o.quotePrice || 0)) === amount);
    if (exactSingle.length === 1) {
      candidateGroups.push({ mode: 'name_single', orders: exactSingle });
      continue;
    }
    const totalSum = list.reduce((s, o) => s + Math.round(Number(o.quotePrice || 0)), 0);
    if (list.length >= 2 && totalSum === amount) {
      candidateGroups.push({ mode: 'name_bulk', orders: list });
    }
  }

  if (candidateGroups.length === 1) {
    return {
      matched: true,
      matchMode: candidateGroups[0].mode,
      orders: candidateGroups[0].orders,
      amount
    };
  }
  if (candidateGroups.length > 1) {
    return { matched: false, reason: 'ambiguous_name_amount', orders: [], amount };
  }
  return { matched: false, reason: 'no_order_id', orders: [], amount };
}

module.exports = {
  parseVndNumber,
  normalizeAsciiUpper,
  cleanBankAccountNo,
  isValidBankAccountNo,
  parseBankNotification,
  parseCommissionNotification,
  parseBulkOrderNotification,
  parsePrinterNotification,
  matchUnpaidOrdersByNameAndAmount,
  createTxFingerprint,
  parseContentDispositionFilename
};
