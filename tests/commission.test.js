const test = require('node:test');
const assert = require('node:assert/strict');
const {
  normalizeTeamRole,
  getOrderCommissionBreakdown,
  getPayableForMember,
  buildSettlePatchForMember,
  isOrderAllCommissionSettled
} = require('../lib/commission');

test('normalizeTeamRole maps new and legacy role aliases cleanly', () => {
  assert.equal(normalizeTeamRole('owner'), 'owner');
  assert.equal(normalizeTeamRole('accountant'), 'accountant');
  assert.equal(normalizeTeamRole('manager'), 'accountant');
  assert.equal(normalizeTeamRole('technician'), 'technician');
  assert.equal(normalizeTeamRole('supervisor'), 'technician');
});

test('split_3 divides 30% commission equally into 10% Accountant + 10% Tech + 10% Manager', () => {
  const mgrs = new Map([
    ['MGR-ACC', { id: 'MGR-ACC', name: 'Kế toán A', role: 'accountant' }],
    ['MGR-TECH', { id: 'MGR-TECH', name: 'Kỹ thuật B', role: 'technician' }],
    ['MGR-OWN', { id: 'MGR-OWN', name: 'Quản lý C', role: 'owner' }]
  ]);
  const order = {
    id: 'ORD-1',
    quotePrice: 120000,
    commissionModel: 'split_3',
    quotedById: 'MGR-ACC',
    quotedBy: 'Kế toán A',
    quoteCommissionPaid: false,
    assignedToId: 'MGR-TECH',
    assignedToName: 'Kỹ thuật B',
    commissionPaid: false,
    managerId: 'MGR-OWN',
    managerName: 'Quản lý C',
    managerCommissionPaid: false
  };

  const bd = getOrderCommissionBreakdown(order, mgrs, 30);
  assert.equal(bd.totalComm, 36000);
  assert.equal(bd.shopShare, 84000);
  assert.equal(bd.shares.length, 3);
  assert.deepEqual(bd.shares.map((s) => s.amount), [12000, 12000, 12000]);
  assert.equal(isOrderAllCommissionSettled(order), false);

  const patchAcc = buildSettlePatchForMember(order, 'MGR-ACC', '2026-12-08T12:00:00');
  assert.equal(patchAcc.quoteCommissionPaid, true);
  assert.equal(patchAcc.commissionPaid, undefined);
  assert.equal(patchAcc.managerCommissionPaid, undefined);

  // If owner acts as both Accountant and Manager on an order, owner gets both 10% shares (20%)
  const selfActOrder = { ...order, quotedById: 'MGR-OWN', quotedBy: 'Quản lý C' };
  const ownerPayable = getPayableForMember(selfActOrder, 'MGR-OWN', mgrs, 30);
  assert.equal(ownerPayable.unpaidAmount, 24000);
});

test('legacy_30 preserves pre-migration paid orders as single-recipient 30%', () => {
  const mgrs = new Map([
    ['MGR-1', { id: 'MGR-1', name: 'Cũ 1', role: 'accountant', commissionRate: 30 }]
  ]);
  const legacyOrder = {
    id: 'ORD-OLD',
    quotePrice: 100000,
    commissionModel: 'legacy_30',
    assignedToId: 'MGR-1',
    assignedToName: 'Cũ 1',
    commissionPaid: true
  };
  const bd = getOrderCommissionBreakdown(legacyOrder, mgrs, 30);
  assert.equal(bd.model, 'legacy_30');
  assert.equal(bd.totalComm, 30000);
  assert.equal(bd.shopShare, 70000);
  assert.equal(bd.unpaidComm, 0);
  assert.equal(isOrderAllCommissionSettled(legacyOrder), true);
});
