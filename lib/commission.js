function normalizeTeamRole(role) {
  const r = String(role || '').trim().toLowerCase();
  if (r === 'owner' || r === 'admin') return 'owner';
  if (r === 'technician' || r === 'tech' || r === 'supervisor') return 'technician';
  if (r === 'accountant' || r === 'manager') return 'accountant';
  return 'accountant';
}

function getRoleDisplayLabel(role) {
  const norm = normalizeTeamRole(role);
  if (norm === 'owner') return 'Quản lý';
  if (norm === 'technician') return 'Kỹ thuật';
  return 'Kế toán';
}

function getCommissionModel(order) {
  if (order && order.commissionModel === 'legacy_30') return 'legacy_30';
  if (order && order.commissionModel === 'split_3') return 'split_3';
  return 'split_3';
}

function getActivePrimaryOwner(managers = []) {
  return (managers || []).find((m) => m && m.active !== false && normalizeTeamRole(m.role) === 'owner') || null;
}

function getMemberCustomRate(managersById, memberId, defaultTotalRate) {
  const mgr = memberId && managersById ? managersById.get(memberId) : null;
  if (mgr && mgr.commissionRate !== null && mgr.commissionRate !== undefined) {
    return Number(mgr.commissionRate);
  }
  return Number(defaultTotalRate ?? 30);
}

/**
 * Compute per-role commission shares for an order.
 * - legacy_30: single recipient (assignedToId) receives full rate (default 30%).
 * - split_3: 30% pool split equally into 3 x 10% (quote/accountant, tech/assignedTo, manager/owner).
 */
function getOrderCommissionBreakdown(order, managersById, defaultTotalRate = 30) {
  const price = Math.round(Number((order && order.quotePrice) || 0));
  const totalRate = Number(defaultTotalRate ?? 30);
  const model = getCommissionModel(order);

  if (price <= 0) {
    return { model, totalRate, price: 0, shares: [], totalComm: 0, paidComm: 0, unpaidComm: 0, shopShare: 0 };
  }

  if (model === 'legacy_30') {
    if (!order.assignedToId) {
      return { model, totalRate, price, shares: [], totalComm: 0, paidComm: 0, unpaidComm: 0, shopShare: price };
    }
    const rate = getMemberCustomRate(managersById, order.assignedToId, totalRate);
    const amount = Math.round((price * rate) / 100);
    const paid = Boolean(order.commissionPaid);
    const mgrObj = managersById ? managersById.get(order.assignedToId) : null;
    const shares = [{
      slot: 'legacy',
      label: 'Đơn cũ (30%)',
      userId: order.assignedToId,
      userName: order.assignedToName || (mgrObj ? mgrObj.name : ''),
      rate,
      amount,
      paid,
      paidAt: order.commissionPaidAt || ''
    }];
    return {
      model,
      totalRate,
      price,
      shares,
      totalComm: amount,
      paidComm: paid ? amount : 0,
      unpaidComm: paid ? 0 : amount,
      shopShare: Math.max(0, price - amount)
    };
  }

  // split_3: equal 3-way split (default 10% + 10% + 10% = 30%)
  const roleRate = Math.round((totalRate / 3) * 100) / 100;
  const perShareAmount = Math.round((price * roleRate) / 100);
  const shares = [];

  if (order.quotedById) {
    const m = managersById ? managersById.get(order.quotedById) : null;
    shares.push({
      slot: 'quote',
      label: 'Kế toán (Báo giá)',
      userId: order.quotedById,
      userName: order.quotedBy || (m ? m.name : ''),
      rate: roleRate,
      amount: perShareAmount,
      paid: Boolean(order.quoteCommissionPaid),
      paidAt: order.quoteCommissionPaidAt || ''
    });
  }

  if (order.assignedToId) {
    const m = managersById ? managersById.get(order.assignedToId) : null;
    shares.push({
      slot: 'tech',
      label: 'Kỹ thuật (In 3D)',
      userId: order.assignedToId,
      userName: order.assignedToName || (m ? m.name : ''),
      rate: roleRate,
      amount: perShareAmount,
      paid: Boolean(order.commissionPaid),
      paidAt: order.commissionPaidAt || ''
    });
  }

  if (order.managerId) {
    const m = managersById ? managersById.get(order.managerId) : null;
    shares.push({
      slot: 'manager',
      label: 'Quản lý',
      userId: order.managerId,
      userName: order.managerName || (m ? m.name : ''),
      rate: roleRate,
      amount: perShareAmount,
      paid: Boolean(order.managerCommissionPaid),
      paidAt: order.managerCommissionPaidAt || ''
    });
  }

  const totalComm = shares.reduce((s, x) => s + x.amount, 0);
  const paidComm = shares.reduce((s, x) => s + (x.paid ? x.amount : 0), 0);
  const unpaidComm = totalComm - paidComm;
  return {
    model,
    totalRate,
    price,
    shares,
    totalComm,
    paidComm,
    unpaidComm,
    shopShare: Math.max(0, price - totalComm)
  };
}

function getPayableForMember(order, memberId, managersById, defaultTotalRate = 30) {
  const breakdown = getOrderCommissionBreakdown(order, managersById, defaultTotalRate);
  const matching = breakdown.shares.filter((s) => s.userId === memberId);
  const unpaidShares = matching.filter((s) => !s.paid);
  const paidShares = matching.filter((s) => s.paid);
  return {
    model: breakdown.model,
    shares: matching,
    unpaidShares,
    paidShares,
    totalAmount: matching.reduce((sum, s) => sum + s.amount, 0),
    unpaidAmount: unpaidShares.reduce((sum, s) => sum + s.amount, 0),
    paidAmount: paidShares.reduce((sum, s) => sum + s.amount, 0)
  };
}

function buildSettlePatchForMember(order, memberId, nowIsoStr) {
  const patch = {};
  const model = getCommissionModel(order);
  if (model === 'legacy_30') {
    if (order.assignedToId === memberId && !order.commissionPaid) {
      patch.commissionPaid = true;
      patch.commissionPaidAt = nowIsoStr;
    }
    return patch;
  }

  if (order.quotedById === memberId && !order.quoteCommissionPaid) {
    patch.quoteCommissionPaid = true;
    patch.quoteCommissionPaidAt = nowIsoStr;
  }
  if (order.assignedToId === memberId && !order.commissionPaid) {
    patch.commissionPaid = true;
    patch.commissionPaidAt = nowIsoStr;
  }
  if (order.managerId === memberId && !order.managerCommissionPaid) {
    patch.managerCommissionPaid = true;
    patch.managerCommissionPaidAt = nowIsoStr;
  }
  return patch;
}

function isOrderAllCommissionSettled(order) {
  const model = getCommissionModel(order);
  if (model === 'legacy_30') {
    return !order.assignedToId || Boolean(order.commissionPaid);
  }
  const qDone = !order.quotedById || Boolean(order.quoteCommissionPaid);
  const tDone = !order.assignedToId || Boolean(order.commissionPaid);
  const mDone = !order.managerId || Boolean(order.managerCommissionPaid);
  return qDone && tDone && mDone;
}

module.exports = {
  normalizeTeamRole,
  getRoleDisplayLabel,
  getCommissionModel,
  getActivePrimaryOwner,
  getOrderCommissionBreakdown,
  getPayableForMember,
  buildSettlePatchForMember,
  isOrderAllCommissionSettled
};
