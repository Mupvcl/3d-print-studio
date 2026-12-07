document.addEventListener('DOMContentLoaded', async () => {
  syncThemeUI();
  renderDriveLinkRows();
  bindEvents();
  initGsapAnimations();

  const params = new URLSearchParams(window.location.search);
  const inviteToken = params.get('invite');
  const deepMssv = (params.get('mssv') || '').trim();
  const deepOrderId = (params.get('order') || '').trim();
  const deepOrdersCsv = (params.get('orders') || '').trim();
  const deepOrderIds = deepOrdersCsv
    ? deepOrdersCsv.split(',').map(s => s.trim()).filter(Boolean)
    : (deepOrderId ? [deepOrderId] : []);
  const deepPay = params.get('pay') === '1';
  const deepResubmit = params.get('resubmit') === '1';

  if (deepMssv) {
    const sameSaved = state.savedStudent && String(state.savedStudent.studentId || '').trim().toLowerCase() === deepMssv.toLowerCase();
    saveStudentLocal(
      sameSaved ? state.savedStudent.name : '',
      deepMssv,
      sameSaved ? state.savedStudent.className : '',
      sameSaved ? state.savedStudent.email : ''
    );
  }
  if (deepOrderIds.length > 0) deepLinkTargetOrderIds = new Set(deepOrderIds);

  applySavedStudentToForm();
  const hadCache = hydratePublicCache();

  const shouldShowWelcome = !inviteToken && !deepPay && !deepResubmit;
  if (shouldShowWelcome && document.getElementById('welcomeNoticeModal')) {
    openModal('welcomeNoticeModal');
  }

  const startupTasks = [refreshPublicData(hadCache)];
  if (state.token) startupTasks.push(checkExistingSession());
  if (inviteToken) startupTasks.push(checkInviteToken(inviteToken));
  await Promise.all(startupTasks);

  if (deepOrderIds.length > 0 || deepPay || deepResubmit) {
    const matchedTargets = deepOrderIds.length > 0
      ? state.publicOrders.filter(o => deepLinkTargetOrderIds.has(o.id))
      : [];
    const primaryTarget = matchedTargets[0]
      || (deepPay ? state.publicOrders.find(o => Number(o.quotePrice || 0) > 0 && !o.isPaid) : null)
      || (deepResubmit ? state.publicOrders.find(o => o.status === 'error') : null);

    if (primaryTarget) {
      const cardEl = document.querySelector(`.cust-order-card[data-order-id="${primaryTarget.id}"]`);
      if (cardEl && typeof cardEl.scrollIntoView === 'function') {
        cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }

    if (deepPay) {
      const payPool = matchedTargets.length > 0
        ? matchedTargets.filter(o => Number(o.quotePrice || 0) > 0)
        : state.publicOrders.filter(o => Number(o.quotePrice || 0) > 0 && !o.isPaid);
      const unpaidPool = payPool.filter(o => !o.isPaid);
      if (unpaidPool.length >= 2) {
        openBulkQrPayModal(unpaidPool.map(o => o.id));
      } else if (unpaidPool.length === 1) {
        openQrPayModal(unpaidPool[0].id);
      } else if (payPool.length >= 2) {
        openBulkQrPayModal(payPool.map(o => o.id));
      } else if (payPool.length === 1) {
        openQrPayModal(payPool[0].id);
      }
    } else if (primaryTarget && (deepResubmit || primaryTarget.status === 'error') && primaryTarget.status === 'error') {
      openResubmitModal(primaryTarget.id);
    }

    const sidForUrl = deepMssv || (state.savedStudent && state.savedStudent.studentId) || '';
    if (window.history && typeof window.history.replaceState === 'function') {
      const cleanUrl = sidForUrl ? `/?mssv=${encodeURIComponent(sidForUrl)}` : '/';
      window.history.replaceState({}, '', cleanUrl);
    }
  }

  const isManagerInputBusy = () => {
    if (typeof document === 'undefined') return true;
    if (document.hidden) return true;
    if (state.bulkIds && state.bulkIds.size > 0) return true;
    if (document.querySelector('.modal:not(.hidden)')) return true;
    const active = document.activeElement;
    if (active && active.closest('#managerDashboard') && /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName)) {
      return true;
    }
    return false;
  };

  setInterval(() => {
    if (state.view === 'customer') {
      if (!document.hidden) refreshPublicData(true);
    } else if (state.view === 'manager' && state.session) {
      if (!isManagerInputBusy()) loadManagerDashboard(false, true);
    }
  }, 25000);
});

function bindEvents() {
  document.getElementById('orderSubmitForm').addEventListener('submit', handleOrderSubmit);
  document.getElementById('loginForm').addEventListener('submit', handleLoginSubmit);
  document.getElementById('quoteForm').addEventListener('submit', handleSaveQuote);
  document.getElementById('errorForm').addEventListener('submit', handleSaveErrorReport);
  document.getElementById('resubmitForm').addEventListener('submit', handleResubmitSubmit);
  document.getElementById('classModalForm').addEventListener('submit', handleClassModalSubmit);
  document.getElementById('createInviteForm').addEventListener('submit', handleCreateInvite);
  document.getElementById('createManagerForm').addEventListener('submit', handleCreateManager);
  document.getElementById('acceptInviteForm').addEventListener('submit', handleAcceptInvite);
  document.getElementById('bankPricingForm').addEventListener('submit', handleSaveBankAndPricing);
  document.getElementById('myBankForm').addEventListener('submit', handleSaveMyBank);
  document.getElementById('mgrBankForm').addEventListener('submit', handleSaveMgrBank);
  document.getElementById('settingsForm').addEventListener('submit', handleSaveSettings);
  document.getElementById('changePassForm').addEventListener('submit', handleChangePassword);
  document.getElementById('expenseForm')?.addEventListener('submit', handleAddExpense);
  document.getElementById('openingBalanceForm')?.addEventListener('submit', handleSaveOpeningBalance);
  document.getElementById('spoolForm')?.addEventListener('submit', handleAddSpool);
}

