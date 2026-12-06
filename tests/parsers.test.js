const test = require('node:test');
const assert = require('node:assert/strict');
const parsers = require('../lib/parsers');

test('parseBankNotification matches incoming MB/VCB credit and ignores outgoing debits', () => {
  const ok = parsers.parseBankNotification('TK 0912xxx GD +35,000VND lúc 10:20 ND: ORD-AB12CD34', null);
  assert.equal(ok.ignored, false);
  assert.equal(ok.orderRef, 'ORD-AB12CD34');
  assert.equal(ok.amount, 35000);

  const outgoing = parsers.parseBankNotification('TK 0912xxx GD -35,000VND chuyen di ORD-AB12CD34', null);
  assert.equal(outgoing.ignored, true);
  assert.equal(outgoing.reason, 'outgoing_tx');
});

test('parseCommissionNotification handles both single-order HH and lump-sum HOA HONG', () => {
  const single = parsers.parseCommissionNotification('Bien dong +15.000 đ ND: HH namth ORD-99AA88BB');
  assert.equal(single.ignored, false);
  assert.equal(single.targetUsername, 'namth');
  assert.equal(single.orderRef, 'ORD-99AA88BB');
  assert.equal(single.amount, 15000);

  const lump = parsers.parseCommissionNotification('Nhan +120,000 VND ND: HOA HONG 30 tranhoangnam');
  assert.equal(lump.ignored, false);
  assert.equal(lump.targetUsername, 'tranhoangnam');
  assert.equal(lump.orderRef, '');
  assert.equal(lump.amount, 120000);
});

test('parseBulkOrderNotification matches studentId across bulk payment messages', () => {
  const res = parsers.parseBulkOrderNotification('GD +90,000 VND IN3D GOP PS38112');
  assert.equal(res.ignored, false);
  assert.equal(res.studentId, 'PS38112');
  assert.equal(res.amount, 90000);
});

test('createTxFingerprint stabilizes whitespace and prioritizes txId', () => {
  const f1 = parsers.createTxFingerprint('MB  +50000   ORD-11223344', {});
  const f2 = parsers.createTxFingerprint('MB +50000 ORD-11223344', {});
  assert.equal(f1, f2);

  const fTx = parsers.createTxFingerprint('anything', { txId: 'FT2612345' });
  assert.equal(fTx, 'tx:FT2612345');
});
