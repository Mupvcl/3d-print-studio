const express = require('express');
const { wrap } = require('./shared');
const { getPayableForMember, buildSettlePatchForMember } = require('../commission');

async function verifyWebhookSecret(req, dbApi) {
  const settings = await dbApi.getSettings();
  const expectedSecret = String(settings.webhookSecret || '').trim();
  if (!expectedSecret) {
    return { ok: false, status: 403, error: 'Chưa tạo mã bảo mật Webhook trong Cài đặt.' };
  }

  const bodyObj = (req.body && typeof req.body === 'object') ? req.body : {};
  const authHeader = String(req.headers.authorization || '');
  const bearerSecret = authHeader.toLowerCase().startsWith('bearer ') ? authHeader.slice(7).trim() : '';
  const providedSecret = String(
    req.headers['x-webhook-secret']
    || req.query.secret
    || bodyObj.secret
    || bearerSecret
    || ''
  ).trim();

  if (!providedSecret || providedSecret !== expectedSecret) {
    return { ok: false, status: 401, error: 'Sai mã bảo mật Webhook.' };
  }
  return { ok: true, settings, bodyObj };
}

function extractRawWebhookText(req, bodyObj) {
  if (typeof req.body === 'string') return req.body;
  const preferred = [
    bodyObj.title,
    bodyObj.not_title,
    bodyObj.text,
    bodyObj.not_text,
    bodyObj.notification,
    bodyObj.bigText,
    bodyObj.not_big_text,
    bodyObj.message,
    bodyObj.sms_message,
    bodyObj.content,
    bodyObj.body,
    bodyObj.data
  ].filter((v) => typeof v === 'string' && v.trim()).join(' ').trim();
  if (preferred) return preferred;

  const extra = [];
  for (const [k, v] of Object.entries(bodyObj || {})) {
    if (k === 'secret' || k === 'amount' || k === 'txId') continue;
    if (typeof v === 'string' && v.trim()) extra.push(v.trim());
  }
  if (extra.length > 0) return extra.join(' ');
  return String((req.query && (req.query.text || req.query.message || req.query.msg)) || '').trim();
}

function findMatchedManagerByComm(managers, commParsed) {
  if (!commParsed || !commParsed.targetUsername) return null;
  const target = commParsed.targetUsername.toLowerCase();
  return managers.find((m) => String(m.username || '').trim().toLowerCase() === target) || null;
}

function createWebhooksRouter({ dbApi, mailer, parsers, nowIso }) {
  const router = express.Router();

  router.post('/api/webhooks/bank-notify', wrap(async (req, res) => {
    const auth = await verifyWebhookSecret(req, dbApi);
    if (!auth.ok) return res.status(auth.status).json({ ok: false, error: auth.error });

    const { settings, bodyObj } = auth;
    const rawText = extractRawWebhookText(req, bodyObj);
    const fp = parsers.createTxFingerprint(rawText, bodyObj);

    if (fp && dbApi.hasWebhookFingerprint && await dbApi.hasWebhookFingerprint(fp)) {
      await dbApi.addWebhookLog?.({
        channel: 'bank',
        rawText,
        txFingerprint: fp,
        matched: true,
        status: 'duplicate_ignored',
        reason: 'idempotent_skip'
      });
      return res.json({ ok: true, duplicate: true, reason: 'idempotent_skip' });
    }

    const commParsed = parsers.parseCommissionNotification(rawText, bodyObj.amount);
    if (!commParsed.ignored) {
      const [managers, orders] = await Promise.all([dbApi.getManagers(), dbApi.getOrders()]);
      const mgr = findMatchedManagerByComm(managers, commParsed);
      if (!mgr) {
        await dbApi.addWebhookLog?.({ channel: 'commission', rawText, txFingerprint: fp, matched: false, status: 'ignored', reason: 'manager_not_found' });
        return res.json({ ok: true, type: 'commission', matched: false, reason: 'manager_not_found' });
      }

      const defaultRate = Number(settings.commissionRate ?? 30);
      const mgrMap = new Map(managers.map((m) => [m.id, m]));
      const now = nowIso();

      let targetOrders = [];
      if (commParsed.orderRef) {
        const compactRef = commParsed.orderRef.replace(/-/g, '').toUpperCase();
        const one = orders.find((o) => String(o.id || '').replace(/-/g, '').toUpperCase() === compactRef);
        if (!one) {
          await dbApi.addWebhookLog?.({ channel: 'commission', rawText, txFingerprint: fp, matched: false, status: 'ignored', reason: 'order_not_found', orderId: commParsed.orderRef });
          return res.json({ ok: true, type: 'commission', matched: false, reason: 'order_not_found', orderRef: commParsed.orderRef });
        }
        const payable = getPayableForMember(one, mgr.id, mgrMap, defaultRate);
        if (payable.totalAmount <= 0) {
          return res.json({ ok: true, type: 'commission', matched: false, reason: 'manager_mismatch', orderId: one.id, managerId: mgr.id });
        }
        if (payable.unpaidAmount <= 0) {
          return res.json({ ok: true, type: 'commission', matched: true, alreadySettled: true, orderId: one.id, managerId: mgr.id });
        }
        if (!one.isPrinted || !one.isPaid || Number(one.quotePrice || 0) <= 0) {
          return res.json({ ok: true, type: 'commission', matched: true, settled: false, reason: 'order_not_eligible', orderId: one.id });
        }
        targetOrders = [one];
      } else {
        targetOrders = orders.filter((o) =>
          o.isPrinted
          && o.isPaid
          && Number(o.quotePrice || 0) > 0
          && getPayableForMember(o, mgr.id, mgrMap, defaultRate).unpaidAmount > 0
        );
        if (targetOrders.length === 0) {
          return res.json({ ok: true, type: 'commission', matched: true, alreadySettled: true, managerId: mgr.id });
        }
      }

      const expectedCommission = targetOrders.reduce(
        (sum, o) => sum + getPayableForMember(o, mgr.id, mgrMap, defaultRate).unpaidAmount,
        0
      );
      if (expectedCommission <= 0 || commParsed.amount < expectedCommission) {
        await dbApi.addWebhookLog?.({ channel: 'commission', rawText, txFingerprint: fp, matched: true, status: 'rejected', reason: 'insufficient_amount', orderId: targetOrders.map((o) => o.id).join(',') });
        return res.json({ ok: true, type: 'commission', matched: true, settled: false, reason: 'insufficient_amount', managerId: mgr.id, received: commParsed.amount, expected: expectedCommission });
      }

      const settledIds = [];
      for (const ord of targetOrders) {
        const settlePatch = buildSettlePatchForMember(ord, mgr.id, now);
        if (Object.keys(settlePatch).length > 0) {
          await dbApi.updateOrder(ord.id, { ...settlePatch, updatedAt: now });
          settledIds.push(ord.id);
        }
      }
      await dbApi.addWebhookLog?.({ channel: 'commission', rawText, txFingerprint: fp, matched: true, status: 'applied', reason: 'commission_settled', orderId: settledIds.join(',') });
      return res.json({ ok: true, type: 'commission', matched: true, settled: true, settledCount: settledIds.length, managerId: mgr.id, orderIds: settledIds, amount: commParsed.amount });
    }

    const bulkParsed = parsers.parseBulkOrderNotification(rawText, bodyObj.amount);
    if (!bulkParsed.ignored) {
      const orders = await dbApi.getOrders();
      const targetSidLower = bulkParsed.studentId.toLowerCase();
      const allUnpaid = orders.filter((o) =>
        String(o.studentId || '').trim().toLowerCase() === targetSidLower
        && !o.isPaid
        && Number(o.quotePrice || 0) > 0
      );

      if (allUnpaid.length === 0) {
        const anyMine = orders.some((o) => String(o.studentId || '').trim().toLowerCase() === targetSidLower);
        if (!anyMine) {
          await dbApi.addWebhookLog?.({ channel: 'bulk_order', rawText, txFingerprint: fp, matched: false, status: 'ignored', reason: 'student_orders_not_found' });
          return res.json({ ok: true, type: 'bulk_order', matched: false, reason: 'student_orders_not_found', studentId: bulkParsed.studentId });
        }
        return res.json({ ok: true, type: 'bulk_order', matched: true, alreadyPaid: true, studentId: bulkParsed.studentId });
      }

      const sumQuote = (list) => list.reduce((s, o) => s + Math.round(Number(o.quotePrice || 0)), 0);
      const totalAll = sumQuote(allUnpaid);
      const doneUnpaid = allUnpaid.filter((o) => o.isPrinted || o.status === 'done' || o.status === 'delivered');
      const totalDone = sumQuote(doneUnpaid);

      let toPay = null;
      if (totalAll > 0 && bulkParsed.amount >= totalAll) toPay = allUnpaid;
      else if (doneUnpaid.length > 0 && totalDone > 0 && bulkParsed.amount >= totalDone) toPay = doneUnpaid;
      else {
        const singleMatch = allUnpaid.find((o) => Math.round(Number(o.quotePrice || 0)) === bulkParsed.amount);
        if (singleMatch) toPay = [singleMatch];
      }

      if (!toPay || toPay.length === 0) {
        await dbApi.addWebhookLog?.({ channel: 'bulk_order', rawText, txFingerprint: fp, matched: true, status: 'rejected', reason: 'insufficient_amount', orderId: bulkParsed.studentId });
        return res.json({ ok: true, type: 'bulk_order', matched: true, paid: false, reason: 'insufficient_amount', studentId: bulkParsed.studentId, received: bulkParsed.amount, expected: totalAll });
      }

      const now = nowIso();
      const paidIds = [];
      for (const ord of toPay) {
        await dbApi.updateOrder(ord.id, { isPaid: true, paymentMethod: 'transfer', paidAt: ord.paidAt || now, updatedAt: now });
        paidIds.push(ord.id);
      }
      await dbApi.addWebhookLog?.({ channel: 'bulk_order', rawText, txFingerprint: fp, matched: true, status: 'applied', reason: 'bulk_paid', orderId: paidIds.join(',') });
      return res.json({ ok: true, type: 'bulk_order', matched: true, paid: true, paidCount: paidIds.length, orderIds: paidIds, studentId: bulkParsed.studentId, amount: bulkParsed.amount });
    }

    const parsed = parsers.parseBankNotification(rawText, bodyObj.amount);
    if (parsed.ignored) {
      if (parsed.reason === 'no_order_id' && typeof parsers.matchUnpaidOrdersByNameAndAmount === 'function') {
        const allOrders = await dbApi.getOrders();
        const fallback = parsers.matchUnpaidOrdersByNameAndAmount(rawText, allOrders, bodyObj.amount);
        if (fallback.matched && fallback.orders.length > 0) {
          const paidNow = nowIso();
          const paidIds = [];
          for (const ord of fallback.orders) {
            await dbApi.updateOrder(ord.id, {
              isPaid: true,
              paymentMethod: 'transfer',
              paidAt: ord.paidAt || paidNow,
              updatedAt: paidNow
            });
            paidIds.push(ord.id);
          }
          await dbApi.addWebhookLog?.({
            channel: 'bank_name_match',
            rawText,
            txFingerprint: fp,
            matched: true,
            status: 'applied',
            reason: fallback.matchMode,
            orderId: paidIds.join(',')
          });
          return res.json({
            ok: true,
            matched: true,
            paid: true,
            fallbackMatch: fallback.matchMode,
            paidCount: paidIds.length,
            orderId: paidIds[0],
            orderIds: paidIds,
            amount: fallback.amount
          });
        }
        await dbApi.addWebhookLog?.({
          channel: 'bank',
          rawText,
          txFingerprint: fp,
          matched: false,
          status: 'ignored',
          reason: fallback.reason || parsed.reason,
          orderId: ''
        });
        return res.json({ ok: true, ignored: true, reason: fallback.reason || parsed.reason });
      }
      await dbApi.addWebhookLog?.({ channel: 'bank', rawText, txFingerprint: fp, matched: false, status: 'ignored', reason: parsed.reason, orderId: parsed.orderRef || '' });
      return res.json({ ok: true, ignored: true, reason: parsed.reason });
    }

    const orders = await dbApi.getOrders();
    const compactRef = parsed.orderRef.replace(/-/g, '').toUpperCase();
    const matchedOrder = orders.find((o) => String(o.id || '').replace(/-/g, '').toUpperCase() === compactRef);
    if (!matchedOrder) {
      await dbApi.addWebhookLog?.({ channel: 'bank', rawText, txFingerprint: fp, matched: false, status: 'ignored', reason: 'order_not_found', orderId: parsed.orderRef });
      return res.json({ ok: true, matched: false, reason: 'order_not_found', orderRef: parsed.orderRef });
    }
    if (matchedOrder.isPaid) {
      return res.json({ ok: true, matched: true, alreadyPaid: true, orderId: matchedOrder.id });
    }

    const expectedAmount = Number(matchedOrder.quotePrice || 0);
    if (expectedAmount <= 0 || parsed.amount < expectedAmount) {
      await dbApi.addWebhookLog?.({ channel: 'bank', rawText, txFingerprint: fp, matched: true, status: 'rejected', reason: 'insufficient_amount', orderId: matchedOrder.id });
      return res.json({ ok: true, matched: true, paid: false, reason: 'insufficient_amount', orderId: matchedOrder.id, received: parsed.amount, expected: expectedAmount });
    }

    const paidNow = nowIso();
    await dbApi.updateOrder(matchedOrder.id, { isPaid: true, paymentMethod: 'transfer', paidAt: matchedOrder.paidAt || paidNow, updatedAt: paidNow });
    await dbApi.addWebhookLog?.({ channel: 'bank', rawText, txFingerprint: fp, matched: true, status: 'applied', reason: 'order_paid', orderId: matchedOrder.id });
    res.json({ ok: true, matched: true, paid: true, orderId: matchedOrder.id, amount: parsed.amount });
  }));

  return router;
}

module.exports = { createWebhooksRouter, findMatchedManagerByComm };
