const test = require('node:test');
const assert = require('node:assert/strict');
const { buildQueueRankMap } = require('../lib/routes/public');

test('buildQueueRankMap puts paid orders at the top by paidAt ASC, then unpaid orders by createdAt ASC', () => {
  const map = buildQueueRankMap([
    { id: 'ORD-UNPAID-1', classId: 'CLS-1', status: 'pending', isPrinted: false, isPaid: false, createdAt: '2026-12-07T08:00:00.000Z' },
    { id: 'ORD-PAID-LATE', classId: 'CLS-2', status: 'pending', isPrinted: false, isPaid: true, createdAt: '2026-12-07T08:30:00.000Z', paidAt: '2026-12-07T10:20:00.000Z' },
    { id: 'ORD-DONE', classId: 'CLS-1', status: 'done', isPrinted: true, isPaid: true, createdAt: '2026-12-07T07:00:00.000Z', paidAt: '2026-12-07T07:05:00.000Z' },
    { id: 'ORD-PAID-FIRST', classId: 'CLS-3', status: 'pending', isPrinted: false, isPaid: true, createdAt: '2026-12-07T09:00:00.000Z', paidAt: '2026-12-07T10:05:00.000Z' },
    { id: 'ORD-UNPAID-2', classId: 'CLS-1', status: 'pending', isPrinted: false, isPaid: false, createdAt: '2026-12-07T09:30:00.000Z' }
  ]);

  assert.equal(map.has('ORD-DONE'), false);
  // Customer who submitted at 09:00 but paid first (10:05) is #1!
  assert.deepEqual(map.get('ORD-PAID-FIRST'), { rank: 1, total: 4, isPaid: true });
  // Customer who paid second (10:20) is #2!
  assert.deepEqual(map.get('ORD-PAID-LATE'), { rank: 2, total: 4, isPaid: true });
  // Unpaid customers rank after all paid orders by createdAt ASC
  assert.deepEqual(map.get('ORD-UNPAID-1'), { rank: 3, total: 4, isPaid: false });
  assert.deepEqual(map.get('ORD-UNPAID-2'), { rank: 4, total: 4, isPaid: false });
});
