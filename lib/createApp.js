const express = require('express');
const path = require('path');
const { dbApi, nowIso, newId } = require('./db');
const mailer = require('./mailer');
const backup = require('./backup');
const security = require('./security');
const parsers = require('./parsers');
const { createAuthMiddleware } = require('./routes/shared');
const { createPublicRouter } = require('./routes/public');
const { createAuthRouter } = require('./routes/auth');
const { createAdminRouter } = require('./routes/admin');
const { createWebhooksRouter } = require('./routes/webhooks');
const { createBackupRouter } = require('./routes/backup');

function createApp(customDeps = {}) {
  const activeDb = customDeps.dbApi || dbApi;
  const activeMailer = customDeps.mailer || mailer;
  const activeSecurity = customDeps.security || security;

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

  const { requireManager, requireOwner } = createAuthMiddleware(activeDb);
  const ctx = {
    dbApi: activeDb,
    mailer: activeMailer,
    backup,
    security: activeSecurity,
    parsers,
    nowIso,
    newId,
    requireManager,
    requireOwner
  };

  app.use(createPublicRouter(ctx));
  app.use(createAuthRouter(ctx));
  app.use(createAdminRouter(ctx));
  app.use(createWebhooksRouter(ctx));
  app.use(createBackupRouter(ctx));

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

module.exports = {
  createApp,
  parseBankNotification: parsers.parseBankNotification,
  parseCommissionNotification: parsers.parseCommissionNotification,
  parseBulkOrderNotification: parsers.parseBulkOrderNotification
};
