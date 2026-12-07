const test = require('node:test');
const assert = require('node:assert/strict');
const { buildQueueRankMap } = require('../lib/routes/public');

test('buildQueueRankMap ranks pending orders globally by earliest createdAt across classes', () => {
  const map = buildQueueRankMap([
    { id: 'ORD-B', classId: 'CLS-2', status: 'pending', isPrinted: false, createdAt: '2026-12-07T10:05:00.000Z' },
    { id: 'ORD-DONE', classId: 'CLS-1', status: 'done', isPrinted: true, createdAt: '2026-12-07T09:00:00.000Z' },
    { id: 'ORD-A', classId: 'CLS-1', status: 'pending', isPrinted: false, createdAt: '2026-12-07T10:01:00.000Z' },
    { id: 'ORD-C', classId: 'CLS-3', status: 'pending', isPrinted: false, createdAt: '2026-12-07T10:10:00.000Z' }
  ]);

  assert.equal(map.has('ORD-DONE'), false);
  assert.deepEqual(map.get('ORD-A'), { rank: 1, total: 3 });
  assert.deepEqual(map.get('ORD-B'), { rank: 2, total: 3 });
  assert.deepEqual(map.get('ORD-C'), { rank: 3, total: 3 });
});
