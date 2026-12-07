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

test('matchUnpaidOrdersByNameAndAmount matches ZaloPay/#SP# transfers safely when ORD code is stripped', () => {
  const orders = [
    { id: 'ORD-11111111', studentName: 'Hà Lê Nhật Tuấn', studentId: 'PS48111', quotePrice: 94000, isPaid: false },
    { id: 'ORD-22222222', studentName: 'Nguyễn Văn B', studentId: 'PS48222', quotePrice: 55000, isPaid: false },
    { id: 'ORD-33333333', studentName: 'Hà Lê Nhật Tuấn', studentId: 'PS48111', quotePrice: 30000, isPaid: true }
  ];

  const matched = parsers.matchUnpaidOrdersByNameAndAmount(
    'Thông báo VCB Số dư TK VCB 1055***785 +94,000 VND lúc 07-12-2026 17:32:08. Ref HA LE NHAT TUAN chuyen tien#SP#02009704',
    orders
  );
  assert.equal(matched.matched, true);
  assert.equal(matched.matchMode, 'name_single');
  assert.equal(matched.orders[0].id, 'ORD-11111111');

  const mismatchAmt = parsers.matchUnpaidOrdersByNameAndAmount(
    'Thông báo VCB +28,000 VND Ref HA LE NHAT TUAN chuyen tien#SP#',
    orders
  );
  assert.equal(mismatchAmt.matched, false);
});
