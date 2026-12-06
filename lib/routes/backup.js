const express = require('express');
const { wrap, auditAction } = require('./shared');

function createBackupRouter({ dbApi, mailer, backup, nowIso, requireManager, requireOwner }) {
  const router = express.Router();

  router.get('/api/cron/daily-backup', wrap(async (req, res) => {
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

    if (dbApi.cleanupExpiredSessions) {
      await dbApi.cleanupExpiredSessions();
    }

    const meta = await dbApi.getBackupMeta();
    const lastMs = meta && meta.lastBackupAt ? Date.parse(meta.lastBackupAt) : 0;
    const hoursSinceLast = lastMs ? ((Date.now() - lastMs) / 3600000) : Infinity;
    const forceRun = req.query.force === '1' && (hasCronSecretMatch || hasWebhookSecretMatch);
    if (!forceRun && hoursSinceLast < 12) {
      await dbApi.getClasses();
      return res.json({
        ok: true,
        skipped: true,
        reason: 'already_backed_up_recently',
        lastBackupAt: meta.lastBackupAt
      });
    }

    const result = await backup.runBackupToEmail(dbApi, mailer);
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

  router.get('/api/admin/backup/export', requireManager, requireOwner, wrap(async (req, res) => {
    const payload = await backup.buildBackupPayload(dbApi);
    const datePart = (payload.exportedAt || nowIso()).slice(0, 10);
    const filename = `print3d-backup-${datePart}.json`;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(JSON.stringify(payload, null, 2));
  }));

  router.post('/api/admin/backup/send-now', requireManager, requireOwner, wrap(async (req, res) => {
    const targetEmail = String((req.body && req.body.to) || '').trim();
    const result = await backup.runBackupToEmail(dbApi, mailer, targetEmail);
    if (!result.ok) {
      return res.status(400).json({ error: result.error || 'Không gửi được email sao lưu.' });
    }
    await auditAction(dbApi, req.managerSession, 'manual_backup_email', result.sentTo, result.filename);
    res.json({
      ok: true,
      message: `Đã gửi file sao lưu (${result.filename}) tới ${result.sentTo}!`,
      backupMeta: result.backupMeta,
      counts: result.counts
    });
  }));

  router.post('/api/admin/backup/restore', requireManager, requireOwner, wrap(async (req, res) => {
    const raw = (req.body && req.body.backup) ? req.body.backup : req.body;
    const result = await backup.restoreBackupMissingItems(raw, dbApi);
    await auditAction(dbApi, req.managerSession, 'restore_backup', 'db', `+${result.addedOrders} orders, +${result.addedExpenses} expenses`);
    res.json({
      ok: true,
      ...result,
      message: `Khôi phục xong: +${result.addedClasses} lớp, +${result.addedOrders} đơn, +${result.addedExpenses} khoản chi, +${result.addedSpools || 0} cuộn nhựa (giữ nguyên ${result.skippedExisting} mục đang có).`
    });
  }));

  return router;
}

module.exports = { createBackupRouter };
