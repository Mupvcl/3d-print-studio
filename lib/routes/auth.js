const crypto = require('crypto');
const express = require('express');
const { wrap, getSessionFromReq, auditAction } = require('./shared');

function createAuthRouter({ dbApi, security, requireManager }) {
  const router = express.Router();
  const loginLimiter = security.createRateLimiter({ windowMs: 5 * 60 * 1000, max: 8, blockMs: 5 * 60 * 1000 });

  router.post('/api/auth/login', wrap(async (req, res) => {
    const username = String(req.body.username || '').trim();
    const password = String(req.body.password || '');
    if (!username || !password) {
      return res.status(400).json({ error: 'Vui lòng nhập tên đăng nhập và mật khẩu.' });
    }

    const rateKey = `login:${security.getClientIp(req)}:${username.toLowerCase()}`;
    const limit = loginLimiter.check(rateKey);
    if (!limit.allowed) {
      return res.status(429).json({
        error: `Đăng nhập sai quá nhiều lần. Vui lòng thử lại sau ${limit.retryAfterSec} giây.`
      });
    }

    const managers = await dbApi.getManagers();
    const mgr = managers.find((m) => m.username.toLowerCase() === username.toLowerCase());
    const verified = mgr ? security.verifyPassword(password, mgr.passwordHash) : { ok: false, needsUpgrade: false };
    if (!mgr || !verified.ok) {
      return res.status(401).json({ error: 'Sai tên đăng nhập hoặc mật khẩu.' });
    }
    if (!mgr.active) {
      return res.status(403).json({ error: 'Tài khoản quản lý này đã bị tạm khóa.' });
    }

    loginLimiter.reset(rateKey);
    if (verified.needsUpgrade) {
      await dbApi.updateManager(mgr.id, { passwordHash: security.hashPassword(password) }).catch(() => {});
    }

    const sess = {
      token: crypto.randomBytes(24).toString('hex'),
      managerId: mgr.id,
      username: mgr.username,
      name: mgr.name,
      role: mgr.role,
      expiresAt: new Date(Date.now() + 14 * 86400 * 1000).toISOString().slice(0, 19)
    };
    await dbApi.createSession(sess);
    await auditAction(dbApi, sess, 'login', mgr.id, `@${mgr.username}`);
    res.json({ token: sess.token, session: sess });
  }));

  router.post('/api/auth/logout', wrap(async (req, res) => {
    const sess = await getSessionFromReq(req, dbApi);
    if (sess) await dbApi.deleteSession(sess.token);
    res.json({ ok: true });
  }));

  router.get('/api/auth/me', wrap(async (req, res) => {
    const sess = await getSessionFromReq(req, dbApi);
    if (!sess) return res.status(401).json({ error: 'Chưa đăng nhập hoặc phiên hết hạn' });
    res.json({ session: sess });
  }));

  router.get('/api/auth/invite-info', wrap(async (req, res) => {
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

  router.post('/api/auth/accept-invite', wrap(async (req, res) => {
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

    const normRole = inv.role === 'owner' ? 'owner' : (inv.role === 'supervisor' ? 'supervisor' : 'manager');
    const mgr = await dbApi.createManager({
      id: require('../db').newId('MGR'),
      username,
      name,
      passwordHash: security.hashPassword(password),
      role: normRole,
      active: true,
      createdAt: require('../db').nowIso(),
      createdBy: `invite:${inv.createdBy}`
    });
    await dbApi.updateInvite(inv.token, {
      usedBy: username,
      usedAt: require('../db').nowIso(),
      active: false
    });

    const sess = {
      token: crypto.randomBytes(24).toString('hex'),
      managerId: mgr.id,
      username: mgr.username,
      name: mgr.name,
      role: mgr.role,
      expiresAt: new Date(Date.now() + 14 * 86400 * 1000).toISOString().slice(0, 19)
    };
    await dbApi.createSession(sess);
    await auditAction(dbApi, sess, 'accept_invite', mgr.id, `role=${mgr.role}`);
    res.json({ token: sess.token, session: sess });
  }));

  router.post('/api/auth/change-password', requireManager, wrap(async (req, res) => {
    const oldPass = String(req.body.oldPassword !== undefined ? req.body.oldPassword : (req.body.oldPass || ''));
    const newPass = String(req.body.newPassword !== undefined ? req.body.newPassword : (req.body.newPass || ''));
    if (newPass.length < 4) {
      return res.status(400).json({ error: 'Mật khẩu mới phải từ 4 ký tự trở lên.' });
    }
    const managers = await dbApi.getManagers();
    const mgr = managers.find((m) => m.id === req.managerSession.managerId);
    const verified = mgr ? security.verifyPassword(oldPass, mgr.passwordHash) : { ok: false };
    if (!mgr || !verified.ok) {
      return res.status(400).json({ error: 'Mật khẩu cũ không đúng.' });
    }
    await dbApi.updateManager(mgr.id, { passwordHash: security.hashPassword(newPass) });
    await auditAction(dbApi, req.managerSession, 'change_password', mgr.id, `@${mgr.username}`);
    res.json({ message: 'Đã đổi mật khẩu thành công!' });
  }));

  return router;
}

module.exports = { createAuthRouter };
