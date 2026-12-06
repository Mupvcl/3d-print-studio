const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const security = require('../lib/security');

test('hashPassword & verifyPassword use salted scrypt and detect legacy SHA-256 upgrade', () => {
  const h1 = security.hashPassword('Fpoly@2026');
  const h2 = security.hashPassword('Fpoly@2026');
  assert.ok(h1.startsWith('scrypt:'));
  assert.notEqual(h1, h2);

  const okNew = security.verifyPassword('Fpoly@2026', h1);
  assert.equal(okNew.ok, true);
  assert.equal(okNew.needsUpgrade, false);

  const badNew = security.verifyPassword('wrongpass', h1);
  assert.equal(badNew.ok, false);

  const legacy = crypto.createHash('sha256').update('print3d_salt_legacy123', 'utf8').digest('hex');
  const okLegacy = security.verifyPassword('legacy123', legacy);
  assert.equal(okLegacy.ok, true);
  assert.equal(okLegacy.needsUpgrade, true);
});

test('createRateLimiter enforces max hits and supports reset', () => {
  const limiter = security.createRateLimiter({ windowMs: 10000, max: 3, blockMs: 5000 });
  assert.equal(limiter.check('ip1').allowed, true);
  assert.equal(limiter.check('ip1').allowed, true);
  assert.equal(limiter.check('ip1').allowed, true);
  const blocked = limiter.check('ip1');
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);

  limiter.reset('ip1');
  assert.equal(limiter.check('ip1').allowed, true);
});

test('extractDriveFileId parses file URLs and rejects folders', () => {
  const f1 = security.extractDriveFileId('https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view?usp=sharing');
  assert.equal(f1.fileId, '1AbCdEfGhIjKlMnOpQrStUv');

  const f2 = security.extractDriveFileId('https://drive.google.com/open?id=1ZyXwVuTsRqPoNmLkJiHgFe');
  assert.equal(f2.fileId, '1ZyXwVuTsRqPoNmLkJiHgFe');

  const folder = security.extractDriveFileId('https://drive.google.com/drive/folders/1AbCdEfGhIjKlMnOp');
  assert.ok(folder.error);
});

test('checkDriveLinkPublicAccess flags private redirect and 403/404, allows 200 and non-Drive links', async () => {
  const nonDrive = await security.checkDriveLinkPublicAccess('https://example.com/model.stl');
  assert.equal(nonDrive.accessible, true);

  const privRedirect = await security.checkDriveLinkPublicAccess(
    'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view',
    async () => ({
      status: 302,
      headers: { get: (k) => (k === 'location' ? 'https://accounts.google.com/ServiceLogin?continue=...' : '') }
    })
  );
  assert.equal(privRedirect.accessible, false);

  const notFound = await security.checkDriveLinkPublicAccess(
    'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view',
    async () => ({ status: 404, headers: { get: () => '' } })
  );
  assert.equal(notFound.accessible, false);

  const publicOk = await security.checkDriveLinkPublicAccess(
    'https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUv/view',
    async () => ({ status: 200, headers: { get: () => '' } })
  );
  assert.equal(publicOk.accessible, true);
});
