const crypto = require('crypto');

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password || ''), salt, 64).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

function legacyHashPassword(password) {
  return crypto.createHash('sha256').update(`print3d_salt_${String(password || '')}`, 'utf8').digest('hex');
}

function verifyPassword(password, storedHash) {
  const stored = String(storedHash || '');
  const raw = String(password || '');
  if (!stored || !raw) return { ok: false, needsUpgrade: false };

  if (stored.startsWith('scrypt:')) {
    const parts = stored.split(':');
    if (parts.length !== 3) return { ok: false, needsUpgrade: false };
    const [, salt, hexKey] = parts;
    try {
      const expectedBuf = Buffer.from(hexKey, 'hex');
      const actualBuf = crypto.scryptSync(raw, salt, expectedBuf.length);
      const match = expectedBuf.length === actualBuf.length && crypto.timingSafeEqual(expectedBuf, actualBuf);
      return { ok: match, needsUpgrade: false };
    } catch {
      return { ok: false, needsUpgrade: false };
    }
  }

  // Legacy SHA-256 compatibility — seamlessly upgrades to scrypt on next login
  const legacyBuf = Buffer.from(legacyHashPassword(raw), 'utf8');
  const storedBuf = Buffer.from(stored, 'utf8');
  const match = legacyBuf.length === storedBuf.length && crypto.timingSafeEqual(legacyBuf, storedBuf);
  return { ok: match, needsUpgrade: match };
}

function getClientIp(req) {
  const xff = String((req && req.headers && req.headers['x-forwarded-for']) || '').split(',')[0].trim();
  if (xff) return xff;
  return (req && (req.ip || (req.socket && req.socket.remoteAddress))) || 'unknown';
}

function createRateLimiter({ windowMs = 60000, max = 20, blockMs = 0 } = {}) {
  const hits = new Map();

  function prune(now) {
    if (hits.size < 500) return;
    for (const [k, rec] of hits.entries()) {
      if (now >= rec.resetAt && (!rec.blockedUntil || now >= rec.blockedUntil)) {
        hits.delete(k);
      }
    }
  }

  function check(key) {
    const now = Date.now();
    prune(now);
    const rec = hits.get(key);
    if (rec && rec.blockedUntil && now < rec.blockedUntil) {
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((rec.blockedUntil - now) / 1000))
      };
    }
    if (!rec || now >= rec.resetAt) {
      hits.set(key, { count: 1, resetAt: now + windowMs, blockedUntil: 0 });
      return { allowed: true, remaining: Math.max(0, max - 1) };
    }
    rec.count += 1;
    if (rec.count > max) {
      if (blockMs > 0) rec.blockedUntil = now + blockMs;
      const until = rec.blockedUntil || rec.resetAt;
      return {
        allowed: false,
        retryAfterSec: Math.max(1, Math.ceil((until - now) / 1000))
      };
    }
    return { allowed: true, remaining: Math.max(0, max - rec.count) };
  }

  function reset(key) {
    hits.delete(key);
  }

  return { check, reset };
}

function isValidHttpUrl(str) {
  try {
    const u = new URL(String(str || '').trim());
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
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

async function checkDriveLinkPublicAccess(rawUrl, customFetch = null) {
  const cleanUrl = String(rawUrl || '').trim();
  if (!/drive\.google\.com/i.test(cleanUrl)) {
    return { accessible: true, checked: false };
  }
  const parsed = extractDriveFileId(cleanUrl);
  if (!parsed.fileId) {
    // Folders or custom Drive links are allowed cleanly
    return { accessible: true, checked: false };
  }
  const fetchImpl = customFetch || global.fetch;
  if (typeof fetchImpl !== 'function') return { accessible: true, checked: false };

  try {
    const testUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(parsed.fileId)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    let resp;
    try {
      resp = await fetchImpl(testUrl, { method: 'HEAD', redirect: 'manual', signal: controller.signal });
    } finally {
      clearTimeout(timer);
    }

    const location = String((resp.headers && resp.headers.get && resp.headers.get('location')) || '');
    if (resp.status >= 300 && resp.status < 400 && /accounts\.google\.com|ServiceLogin/i.test(location)) {
      return {
        accessible: false,
        reason: 'Link Google Drive này chưa bật quyền xem công khai ("Bất kỳ ai có đường liên kết"). Vui lòng mở chia sẻ rồi gửi lại!'
      };
    }
    if (resp.status === 401 || resp.status === 403) {
      return {
        accessible: false,
        reason: 'Link Google Drive đang bị khóa quyền truy cập. Hãy bật "Bất kỳ ai có đường liên kết đều có thể xem".'
      };
    }
    if (resp.status === 404) {
      return {
        accessible: false,
        reason: 'File Google Drive không tồn tại hoặc đã bị xóa (Lỗi 404). Vui lòng kiểm tra lại link!'
      };
    }
    return { accessible: true, checked: true };
  } catch {
    // Fail open if network/Google blocks HEAD from server
    return { accessible: true, checked: false };
  }
}

module.exports = {
  hashPassword,
  legacyHashPassword,
  verifyPassword,
  getClientIp,
  createRateLimiter,
  isValidHttpUrl,
  extractDriveFileId,
  checkDriveLinkPublicAccess
};
