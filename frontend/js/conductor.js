(function () {
  const api = window.SanPedroApi;
  const stallSelect = document.getElementById('stall-select');
  const form = document.getElementById('parking-form');
  const message = document.getElementById('message');
  const receipt = document.getElementById('receipt');
  const latestTicketList = document.getElementById('latest-ticket-list');
  const activeTicketsList = document.getElementById('active-tickets-list');
  const activeTicketsEmpty = document.getElementById('active-tickets-empty');
  const activeTicketCount = document.getElementById('active-ticket-count');
  const ticketManagement = document.getElementById('ticket-management');
  const activeTicketsTab = document.getElementById('tickets-active-tab');
  const historyTicketsTab = document.getElementById('tickets-history-tab');
  const ticketTabs = [activeTicketsTab, historyTicketsTab];
  const driverLayout = document.getElementById('driver-layout');
  const hoursSelect = document.getElementById('hours');
  const extraHours = document.getElementById('extra-hours');
  const savedVehicleField = document.getElementById('saved-vehicle-field');
  const savedVehicleSelect = document.getElementById('saved-vehicle-select');
  const recentSessionsMessage = document.getElementById('recent-sessions-message');
  const recentSessionsList = document.getElementById('recent-sessions-list');
  const finishSessionModal = document.getElementById('finish-session-modal');
  const finishSessionConfirmation = document.getElementById('finish-session-confirmation');
  const finishSessionMessage = document.getElementById('finish-session-message');
  const cancelFinishSessionButton = document.getElementById('cancel-finish-session');
  const confirmFinishSessionButton = document.getElementById('confirm-finish-session');
  const extensionPaymentModal = document.getElementById('extension-payment-modal');
  const extensionDurationSelect = document.getElementById('extension-duration');
  const extensionPaymentMethodSelect = document.getElementById('extension-payment-method');
  const extensionPaymentAmount = document.getElementById('extension-payment-amount');
  const extensionPaymentMessage = document.getElementById('extension-payment-message');
  const continueExtensionPaymentButton = document.getElementById('continue-extension-payment');
  const cashPaymentModal = document.getElementById('cash-payment-modal');
  const cashPaymentMessage = document.getElementById('cash-payment-message');
  const cashPaymentExpiry = document.getElementById('cash-payment-expiry');
  const simulateCashPaymentButton = document.getElementById('simulate-cash-payment');
  const closeCashPaymentButton = document.getElementById('close-cash-payment');
  const cardPaymentModal = document.getElementById('card-payment-modal');
  const cardPaymentForm = document.getElementById('card-payment-form');
  const cardPaymentMessage = document.getElementById('card-payment-message');
  const confirmCardPaymentButton = document.getElementById('confirm-card-payment');
  const cancelCardPaymentButton = document.getElementById('cancel-card-payment');
  const qrPanel = document.getElementById('qr-scanner-panel');
  const qrInput = document.getElementById('qr-code-input');
  const qrStatus = document.getElementById('qr-camera-status');
  const cameraFrame = document.getElementById('qr-camera-frame');
  const qrReaderContainer = document.getElementById('qr-reader');
  const submitButton = form.querySelector('[type="submit"]');
  const plateInput = document.getElementById('plates');
  const makeModelInput = document.getElementById('make-model');
  const vehicleTypeSelect = document.getElementById('vehicle-type');
  const durationChoices = document.querySelector('.duration-choices');
  const platePattern = /^(?:[A-Z]{3}-?\d{3}-?[A-Z]|[A-Z]{2}-?\d{4}-?[A-Z]|[A-Z]-?\d{3}-?[A-Z]{2})$/;
  const personNamePattern = /^[A-Za-zÁÉÍÓÚáéíóúÑñÜü\s]+$/;
  const vehicleTypes = ['Carro', 'Camioneta', 'Moto'];
  let stalls = [];
  let activeStallSessions = [];
  let cameraStream = null;
  let scanCanvas = null;
  let scanContext = null;
  let scanAnimationFrame = null;
  let scanStartedAt = 0;
  let lastFrameScanAt = 0;
  let scannerOpen = false;
  let scanHandled = false;
  let scanHintShown = false;
  let countdownTimer = null;
  let savedVehicles = [];
  let tickets = [];
  let activeSessionId = null;
  let activeSessionStall = '';
  let activeSessionFinalizationToken = null;
  let activeSessionData = null;
  let activePaymentLabel = '';
  let activeSessionCanExtend = false;
  let isFinalizingSession = false;
  let finishModalReturnFocus = null;
  let pendingPayment = null;
  let cardSessionDraft = null;
  let extensionContext = null;
  let extensionQuoteRequest = 0;
  let cashPaymentTimer = null;
  let isConfirmingPayment = false;
  let ticketStorageKey = '';
  let ticketOwnerId = null;
  let isSyncingTickets = false;
  let lastTicketSyncAt = 0;

  function formatCurrency(amount) {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN'
    }).format(Number(amount) || 0);
  }

  function showMessage(text, kind) {
    message.textContent = text;
    message.hidden = !text;
    message.classList.toggle('is-error', kind === 'error');
    message.classList.toggle('is-info', kind === 'info');
    message.classList.toggle('is-success', kind === 'success');
    message.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  }

  function currentAuthUser() {
    return window.SanPedroAuth && window.SanPedroAuth.getSession();
  }

  function ticketIdentity(user) {
    const ownerId = user && window.SanPedroAuth.normalizeRole(user.rol) === 'conductor' &&
      user.id !== undefined && user.id !== null
      ? String(user.id)
      : null;
    return {
      key: ownerId === null ? 'spp_tickets_guest' : `spp_tickets_user_${ownerId}`,
      ownerId: ownerId
    };
  }

  function updateDriverLayout() {
    const hasTickets = tickets.length > 0;
    receipt.hidden = !hasTickets;
    driverLayout.classList.toggle('layout-sin-ticket', !hasTickets);
  }

  function getTicket(sessionId) {
    return tickets.find(function (ticket) {
      return String(ticket.session.id_sesion) === String(sessionId);
    }) || null;
  }

  function selectTicket(ticket) {
    activeSessionData = ticket ? ticket.session : null;
    activeSessionId = ticket ? ticket.session.id_sesion : null;
    activeSessionStall = ticket ? (ticket.session.identificador || ticket.session.cajon || '') : '';
    activeSessionFinalizationToken = ticket
      ? ticket.session.guest_finalization_token || null
      : null;
    activePaymentLabel = ticket
      ? ticket.paymentLabel || paymentMethodLabel(ticket.session.metodo_pago)
      : '';
    pendingPayment = ticket ? ticket.pendingPayment || null : null;
    activeSessionCanExtend = Boolean(ticket && ticket.session.estado === 'activa' && currentDriver());
  }

  function syncSelectedTicket() {
    if (!activeSessionId) {
      return;
    }
    const ticket = getTicket(activeSessionId);
    if (!ticket) {
      return;
    }
    ticket.session = activeSessionData || ticket.session;
    ticket.paymentLabel = activePaymentLabel || ticket.paymentLabel;
    ticket.pendingPayment = pendingPayment || null;
  }

  function serializablePendingPayment(pending) {
    if (!pending) {
      return null;
    }
    return {
      type: pending.type,
      session: pending.session || null,
      sessionId: pending.sessionId || null,
      payment: pending.payment || null
    };
  }

  function persistTicketSnapshot(storageKey, ownerId, snapshots) {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(snapshots.map(function (ticket) {
        return {
          ownerId: ownerId,
          session: ticket.session,
          paymentLabel: ticket.paymentLabel,
          pendingPayment: serializablePendingPayment(ticket.pendingPayment)
        };
      })));
    } catch (error) {
      showMessage(`No se pudo guardar el ticket en este dispositivo: ${error.message}`, 'error');
    }
  }

  function persistTicketForIdentity(storageKey, ownerId, ticket) {
    try {
      const stored = window.localStorage.getItem(storageKey);
      const parsed = stored ? JSON.parse(stored) : [];
      const snapshots = Array.isArray(parsed) ? parsed : [parsed];
      const next = snapshots.filter(function (snapshot) {
        return snapshot && snapshot.ownerId === ownerId &&
          String(snapshot.session && snapshot.session.id_sesion) !== String(ticket.session.id_sesion);
      });
      next.unshift({
        ownerId: ownerId,
        session: ticket.session,
        paymentLabel: ticket.paymentLabel,
        pendingPayment: serializablePendingPayment(ticket.pendingPayment)
      });
      window.localStorage.setItem(storageKey, JSON.stringify(next));
    } catch (error) {
      showMessage(`No se pudo guardar el ticket en este dispositivo: ${error.message}`, 'error');
    }
  }

  function persistTicketState() {
    if (!ticketStorageKey) {
      return;
    }
    syncSelectedTicket();
    persistTicketSnapshot(ticketStorageKey, ticketOwnerId, tickets);
  }

  function renderTickets() {
    latestTicketList.replaceChildren();
    activeTicketsList.replaceChildren();
    const activeTickets = tickets.filter(function (ticket) {
      return ticket.session.estado === 'activa' &&
        !(ticket.pendingPayment && ticket.pendingPayment.type === 'session');
    });
    activeTicketCount.textContent = `(${activeTickets.length})`;
    activeTicketsEmpty.hidden = activeTickets.length > 0;
    if (tickets.length) {
      latestTicketList.appendChild(createTicketCard(tickets[0]));
      activeTickets.forEach(function (ticket) {
        activeTicketsList.appendChild(createTicketCard(ticket));
      });
    }
    updateDriverLayout();
    updateTicketTimers();
  }

  function activateTicketTab(selectedTab, focusTab) {
    ticketTabs.forEach(function (tab) {
      const selected = tab === selectedTab;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
    });
    if (focusTab) {
      selectedTab.focus();
    }
  }

  function createTicketCard(ticket) {
    const session = ticket.session;
    const pending = ticket.pendingPayment && ticket.pendingPayment.type === 'session';
    const pendingInStore = pending &&
      ticket.pendingPayment.payment.metodo_pago === 'efectivo_simulado';
    const card = document.createElement('article');
    card.className = 'active-ticket';
    card.dataset.sessionId = String(session.id_sesion);
    card.dataset.pending = String(Boolean(pending));

    const heading = document.createElement('div');
    heading.className = 'ticket-title';
    const name = document.createElement('h3');
    name.textContent = pending ? 'Ficha de estacionamiento' : 'Ticket oficial pagado';
    const status = document.createElement('span');
    status.className = `ticket-status${pending ? ' is-pending' : ''}`;
    status.textContent = pendingInStore
      ? 'Pendiente de pago en tienda'
      : 'Sesión activa';
    heading.append(name, status);

    const reference = document.createElement('div');
    reference.className = 'ticket-reference';
    const referenceLabel = document.createElement('small');
    referenceLabel.textContent = 'Folio · Cajón';
    const referenceValue = document.createElement('strong');
    const folio = session.referencia ||
      (ticket.pendingPayment && ticket.pendingPayment.payment.referencia) ||
      `#${session.id_sesion}`;
    referenceValue.textContent = `${folio} · ${session.identificador || session.cajon || '—'}`;
    reference.append(referenceLabel, referenceValue);

    const details = document.createElement('div');
    details.className = 'receipt-grid';
    [
      ['Placas', session.placas],
      ['Inicio', formatDate(session.fecha_hora_inicio)],
      ['Vencimiento', formatDate(session.fecha_hora_vencimiento)],
      ['Pago', ticket.paymentLabel || paymentMethodLabel(session.metodo_pago)],
      ['Monto', formatCurrency(session.monto || session.monto_total)]
    ].forEach(function (entry) {
      const item = document.createElement('div');
      item.className = 'receipt-item';
      const label = document.createElement('small');
      label.textContent = entry[0];
      const value = document.createElement('strong');
      value.textContent = entry[1] || '—';
      item.append(label, value);
      details.appendChild(item);
    });

    const progress = document.createElement('div');
    progress.className = 'ticket-progress';
    progress.setAttribute('role', 'img');
    progress.setAttribute('aria-label', 'Tiempo restante de estacionamiento');
    const progressBar = document.createElement('span');
    progress.appendChild(progressBar);
    const caption = document.createElement('p');
    caption.className = 'ticket-caption';
    const expiryValue = pending
      ? ticket.pendingPayment.payment.fecha_hora_expiracion
      : session.fecha_hora_vencimiento;
    caption.dataset.expiry = String(new Date(expiryValue).getTime());
    const started = new Date(session.fecha_hora_inicio).getTime();
    const expiry = new Date(expiryValue).getTime();
    caption.dataset.started = String(started);
    caption.dataset.duration = String(Math.max(0, expiry - started) / 60000);

    const actions = document.createElement('div');
    actions.className = 'ticket-actions';
    if (pending) {
      const payButton = document.createElement('button');
      payButton.type = 'button';
      payButton.dataset.ticketAction = 'pay';
      payButton.dataset.sessionId = String(session.id_sesion);
      payButton.textContent = 'Simular pago recibido en tienda';
      const cancelButton = document.createElement('button');
      cancelButton.type = 'button';
      cancelButton.className = 'secondary';
      cancelButton.dataset.ticketAction = 'cancel';
      cancelButton.dataset.sessionId = String(session.id_sesion);
      cancelButton.textContent = 'Cancelar ficha';
      const actionMessage = document.createElement('p');
      actionMessage.className = 'help ticket-action-message';
      actionMessage.setAttribute('role', 'status');
      actionMessage.setAttribute('aria-live', 'polite');
      actions.append(payButton, cancelButton, actionMessage);
    } else {
      const extendButton = document.createElement('button');
      extendButton.type = 'button';
      extendButton.dataset.ticketAction = 'extend';
      extendButton.dataset.sessionId = String(session.id_sesion);
      extendButton.textContent = 'Extender tiempo';
      const extendStatus = document.createElement('p');
      extendStatus.className = 'help ticket-action-message';
      extendStatus.setAttribute('role', 'status');
      const finishButton = document.createElement('button');
      finishButton.type = 'button';
      finishButton.className = 'finish-session-button';
      finishButton.dataset.ticketAction = 'finish';
      finishButton.dataset.sessionId = String(session.id_sesion);
      finishButton.textContent = 'Liberar cajón';
      actions.append(extendButton, extendStatus, finishButton);
    }
    card.append(heading, reference, details, progress, caption, actions);
    return card;
  }

  function updateTicketTimers() {
    if (tickets.length && countdownTimer === null) {
      countdownTimer = window.setInterval(updateTicketTimers, 1000);
    } else if (!tickets.length && countdownTimer !== null) {
      window.clearInterval(countdownTimer);
      countdownTimer = null;
    }
    document.querySelectorAll('.active-ticket').forEach(function (card) {
      const caption = card.querySelector('.ticket-caption');
      const progressBar = card.querySelector('.ticket-progress span');
      const expiry = Number(caption.dataset.expiry);
      const remainingSeconds = Math.max(0, Math.ceil((expiry - Date.now()) / 1000));
      const isPending = card.dataset.pending === 'true';
      const status = card.querySelector('.ticket-status');
      if (!Number.isFinite(expiry)) {
        caption.textContent = 'Tiempo restante no disponible.';
        return;
      }
      const hours = Math.floor(remainingSeconds / 3600);
      const minutes = Math.floor((remainingSeconds % 3600) / 60);
      const seconds = remainingSeconds % 60;
      caption.textContent = remainingSeconds
        ? `Tiempo restante: ${hours} h ${minutes} min ${seconds} s`
        : isPending ? 'La ficha venció; sincronizando su estado.' : 'El tiempo de estacionamiento ha vencido.';
      const durationMs = Number(caption.dataset.duration) * 60000;
      const elapsedMs = Math.max(0, Date.now() - Number(caption.dataset.started));
      progressBar.style.width = durationMs > 0
        ? `${Math.max(0, Math.min(100, 100 * (1 - elapsedMs / durationMs)))}%`
        : '0%';
      status.textContent = remainingSeconds
        ? isPending
          ? 'Pendiente de pago en tienda'
          : 'Sesión activa'
        : isPending ? 'Ficha vencida' : 'Sesión vencida';
    });
    if (Date.now() - lastTicketSyncAt >= 30000 && tickets.some(function (ticket) {
      return new Date(
        ticket.pendingPayment && ticket.pendingPayment.type === 'session'
          ? ticket.pendingPayment.payment.fecha_hora_expiracion
          : ticket.session.fecha_hora_vencimiento
      ).getTime() <= Date.now();
    })) {
      synchronizeTickets();
    }
  }

  async function synchronizeTickets() {
    if (isSyncingTickets || !ticketStorageKey || tickets.length === 0) {
      return;
    }
    isSyncingTickets = true;
    lastTicketSyncAt = Date.now();
    const syncKey = ticketStorageKey;
    const ticketCountBeforeSync = tickets.length;
    try {
      const refreshedTickets = await Promise.all(tickets.map(async function (ticket) {
        let session;
        try {
          session = await api.getSession(
            ticket.session.id_sesion,
            ticket.session.guest_finalization_token
          );
        } catch (error) {
          if (error.status === 403 || error.status === 404) {
            return null;
          }
          throw error;
        }
        if (!['activa', 'pendiente_pago'].includes(session.estado) ||
            new Date(session.fecha_hora_vencimiento).getTime() <= Date.now()) {
          if (ticketOwnerId === null &&
              ['finalizada', 'vencida'].includes(session.estado) &&
              session.estado_transaccion === 'aprobado') {
            saveGuestRecentSession({
              session: Object.assign({}, ticket.session, session)
            });
          }
          return null;
        }
        const updated = Object.assign({}, ticket, {
          session: Object.assign({}, ticket.session, session)
        });
        if (session.estado === 'pendiente_pago') {
          updated.pendingPayment = {
            type: 'session',
            session: updated.session,
            payment: Object.assign({}, ticket.pendingPayment && ticket.pendingPayment.payment, session)
          };
        } else {
          updated.pendingPayment = null;
          updated.paymentLabel = paymentMethodLabel(session.metodo_pago);
        }
        return updated;
      }));
      if (ticketStorageKey !== syncKey) {
        return;
      }
      tickets = refreshedTickets.filter(Boolean);
      if (activeSessionId) {
        const selected = getTicket(activeSessionId);
        selectTicket(selected);
      }
      persistTicketState();
      renderTickets();
      if (tickets.length < ticketCountBeforeSync) {
        await loadStalls(false);
      }
      await loadDriverAccountData();
    } catch (error) {
      if (ticketStorageKey === syncKey) {
        showMessage(`No se pudieron sincronizar tus tickets: ${error.message}`, 'error');
      }
    } finally {
      isSyncingTickets = false;
    }
  }

  function restoreTicketState() {
    let stored;
    const legacyStorageKey = ticketOwnerId === null
      ? 'spp_ticket_guest'
      : `spp_ticket_user_${ticketOwnerId}`;
    try {
      stored = window.localStorage.getItem(ticketStorageKey);
      if (!stored) {
        stored = window.localStorage.getItem(legacyStorageKey);
      }
    } catch (error) {
      showMessage(`No se pudo leer el ticket guardado: ${error.message}`, 'error');
      updateDriverLayout();
      return;
    }
    let state;
    try {
      state = stored ? JSON.parse(stored) : [];
    } catch (error) {
      try {
        window.localStorage.removeItem(ticketStorageKey);
      } catch (storageError) {
        showMessage(`No se pudo limpiar el ticket dañado: ${storageError.message}`, 'error');
      }
      showMessage(`No se pudo recuperar el ticket guardado porque sus datos estaban dañados: ${error.message}`, 'error');
      updateDriverLayout();
      return;
    }
    const snapshots = Array.isArray(state) ? state : [state];
    snapshots.filter(function (snapshot) {
      return snapshot && snapshot.ownerId === ticketOwnerId && snapshot.session &&
        snapshot.session.estado === 'pendiente_pago' &&
        (!snapshot.pendingPayment || !snapshot.pendingPayment.payment ||
          snapshot.pendingPayment.payment.metodo_pago !== 'efectivo_simulado');
    }).forEach(function (snapshot) {
      api.getSession(
        snapshot.session.id_sesion,
        snapshot.session.guest_finalization_token
      ).then(function (session) {
        if (session.estado === 'pendiente_pago' && session.metodo_pago !== 'efectivo_simulado') {
          return api.cancelPendingSession(
            session.id_sesion,
            snapshot.session.guest_finalization_token
          );
        }
        return null;
      }).catch(function (error) {
        showMessage(`No se pudo verificar ni liberar una ficha antigua de tarjeta: ${error.message}`, 'error');
      });
    });
    tickets = snapshots.filter(function (snapshot) {
      return snapshot && snapshot.ownerId === ticketOwnerId && snapshot.session &&
        snapshot.session.id_sesion;
    }).map(function (snapshot) {
      const oldPending = snapshot.pendingPayment;
      return {
        session: snapshot.session,
        paymentLabel: snapshot.paymentLabel || paymentMethodLabel(snapshot.session.metodo_pago),
        pendingPayment: snapshot.session.estado === 'pendiente_pago' &&
          oldPending && oldPending.payment &&
          oldPending.payment.metodo_pago === 'efectivo_simulado'
          ? Object.assign({}, oldPending, { statusElement: null })
          : null
      };
    }).filter(function (ticket) {
      return ticket.session.estado === 'activa' ||
        (ticket.session.estado === 'pendiente_pago' &&
          ticket.pendingPayment && ticket.pendingPayment.type === 'session');
    });
    if (tickets.length) {
      selectTicket(tickets[0]);
    }
    renderTickets();
    persistTicketState();
    synchronizeTickets();
  }

  function switchTicketIdentity() {
    const identity = ticketIdentity(currentAuthUser());
    if (identity.key === ticketStorageKey) {
      return;
    }

    persistTicketState();
    if (countdownTimer !== null) {
      window.clearInterval(countdownTimer);
      countdownTimer = null;
    }
    if (cashPaymentTimer !== null) {
      window.clearInterval(cashPaymentTimer);
      cashPaymentTimer = null;
    }
    activeSessionId = null;
    activeSessionStall = '';
    activeSessionFinalizationToken = null;
    activeSessionData = null;
    activePaymentLabel = '';
    activeSessionCanExtend = false;
    pendingPayment = null;
    cardSessionDraft = null;
    tickets = [];
    extensionContext = null;
    isFinalizingSession = false;
    cancelFinishSessionButton.disabled = false;
    confirmFinishSessionButton.disabled = false;
    receipt.hidden = true;
    cashPaymentModal.hidden = true;
    cardPaymentModal.hidden = true;
    extensionPaymentModal.hidden = true;
    finishSessionModal.hidden = true;

    ticketStorageKey = identity.key;
    ticketOwnerId = identity.ownerId;
    restoreTicketState();
    updateDriverLayout();
  }

  function setStatusMessage(element, text, kind) {
    element.textContent = text;
    element.classList.toggle('is-error', kind === 'error');
    element.classList.toggle('is-info', kind === 'info');
    element.classList.toggle('is-success', kind === 'success');
  }

  function paymentMethodLabel(method) {
    if (method === 'efectivo_simulado') {
      return 'Efectivo en tienda';
    }
    if (method === 'transferencia_simulada') {
      return 'Billetera digital';
    }
    if (method === 'saldo_simulado') {
      return 'Saldo simulado';
    }
    return 'Tarjeta bancaria';
  }

  function setCardFieldError(input, text, showErrors) {
    const error = document.getElementById(`${input.id}-error`);
    const shouldShow = Boolean(text && (showErrors || input.value.trim() || error.textContent));
    input.classList.toggle('input-error', shouldShow);
    input.setAttribute('aria-invalid', String(shouldShow));
    error.textContent = shouldShow ? text : '';
    error.hidden = !shouldShow;
    return shouldShow;
  }

  function validateCardPayment(showErrors) {
    const holder = document.getElementById('card-holder');
    const number = document.getElementById('card-number');
    const expiry = document.getElementById('card-expiry');
    const cvv = document.getElementById('card-cvv');
    const numberDigits = number.value.replace(/\D/g, '');
    const expiryMatch = /^(\d{2})\/(\d{2})$/.exec(expiry.value);
    const month = expiryMatch ? Number(expiryMatch[1]) : 0;
    const year = expiryMatch ? Number(expiryMatch[2]) : -1;
    const currentYear = new Date().getFullYear() % 100;
    const currentMonth = new Date().getMonth() + 1;
    const expiryValid = Boolean(expiryMatch) && month >= 1 && month <= 12 &&
      (year > currentYear || (year === currentYear && month >= currentMonth));
    const holderName = holder.value.trim();
    const valid = {
      holder: personNamePattern.test(holderName),
      number: /^\d{16}$/.test(numberDigits),
      expiry: expiryValid,
      cvv: /^\d{3,4}$/.test(cvv.value)
    };

    setCardFieldError(holder, valid.holder ? '' : 'El nombre solo debe contener letras y espacios.', showErrors);
    setCardFieldError(number, valid.number ? '' : 'Ingresa los 16 dígitos de la tarjeta.', showErrors);
    setCardFieldError(expiry, valid.expiry ? '' : 'Ingresa un vencimiento válido en formato MM/AA.', showErrors);
    setCardFieldError(cvv, valid.cvv ? '' : 'Ingresa un CVV de 3 o 4 dígitos.', showErrors);
    return valid.holder && valid.number && valid.expiry && valid.cvv;
  }

  function updateCardVisual() {
    const holder = document.getElementById('card-holder').value.trim();
    const digits = document.getElementById('card-number').value.replace(/\D/g, '');
    const expiry = document.getElementById('card-expiry').value;
    document.getElementById('card-visual-holder').textContent = holder || 'NOMBRE DEL TITULAR';
    document.getElementById('card-visual-number').textContent = digits.length
      ? `•••• •••• •••• ${digits.slice(-4).padStart(4, '•')}`
      : '•••• •••• •••• ••••';
    document.getElementById('card-visual-expiry').textContent = expiry || 'MM/AA';
  }

  function formatBarcode(reference) {
    const barcode = document.getElementById('cash-payment-barcode');
    const namespace = 'http://www.w3.org/2000/svg';
    barcode.replaceChildren();
    barcode.setAttribute('viewBox', '0 0 360 70');
    let x = 10;
    String(reference).split('').forEach(function (character) {
      const bits = character.charCodeAt(0).toString(2).padStart(8, '0');
      bits.split('').forEach(function (bit) {
        if (bit === '1') {
          const bar = document.createElementNS(namespace, 'rect');
          bar.setAttribute('x', String(x));
          bar.setAttribute('y', '5');
          bar.setAttribute('width', '2');
          bar.setAttribute('height', '45');
          bar.setAttribute('fill', '#111827');
          barcode.appendChild(bar);
        }
        x += 3;
      });
    });
    const caption = document.createElementNS(namespace, 'text');
    caption.setAttribute('x', '180');
    caption.setAttribute('y', '65');
    caption.setAttribute('text-anchor', 'middle');
    caption.setAttribute('font-size', '10');
    caption.setAttribute('font-family', 'monospace');
    caption.textContent = reference;
    barcode.appendChild(caption);
  }

  function selectedStall() {
    return stalls.find(function (stall) {
      return stall.identificador === stallSelect.value;
    }) || null;
  }

  function normalizePlate(plate) {
    return String(plate || '').toUpperCase().replace(/[-\s]/g, '');
  }

  function activeSessionForPlate(plate) {
    const normalizedPlate = normalizePlate(plate);
    return activeStallSessions.find(function (session) {
      return normalizePlate(session.placas) === normalizedPlate;
    }) || null;
  }

  function getErrorMessage(field, control) {
    let error = field.querySelector('.error-message[data-error-for="' + control.id + '"]');
    if (!error) {
      error = document.createElement('span');
      error.className = 'error-message';
      error.dataset.errorFor = control.id;
      error.id = control.id + '-error';
      error.setAttribute('role', 'alert');
      const anchor = control.closest('.stall-select-row') || control;
      anchor.insertAdjacentElement('afterend', error);
      control.setAttribute('aria-describedby', error.id);
    }
    return error;
  }

  function setFieldError(control, errorText, showEmptyError) {
    const field = control.closest('.field');
    const error = getErrorMessage(field, control);
    const hasValue = Boolean(control.value.trim());
    const shouldShow = Boolean(errorText && (showEmptyError || hasValue || error.textContent));
    control.classList.toggle('input-error', shouldShow);
    control.setAttribute('aria-invalid', String(shouldShow));
    error.textContent = shouldShow ? errorText : '';
    error.hidden = !shouldShow;
    return !shouldShow;
  }

  function vehicleDescriptionIsValid(value) {
    const normalized = value.trim().replace(/\s+/g, ' ');
    return normalized.length >= 3 &&
      /[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]/.test(normalized) &&
      /^[A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+(?:[ -][A-Za-zÁÉÍÓÚÜÑáéíóúüñ0-9]+)*$/.test(normalized);
  }

  function validateParkingForm(showEmptyErrors) {
    const stallIsValid = Boolean(selectedStall());
    setFieldError(stallSelect, stallIsValid ? '' : 'Selecciona un cajón disponible.', showEmptyErrors);

    const plateFormatIsValid = platePattern.test(plateInput.value);
    const existingPlateSession = plateFormatIsValid ? activeSessionForPlate(plateInput.value) : null;
    const platesAreValid = plateFormatIsValid && !existingPlateSession;
    const plateError = existingPlateSession
      ? `Esta placa ya tiene una sesión activa en el cajón ${existingPlateSession.identificador}. Finaliza esa sesión antes de registrar otro cajón.`
      : 'Formato de placa inválido. Usa un formato mexicano válido como ABC-123-A o AB-1234-A.';
    setFieldError(plateInput, platesAreValid ? '' : plateError, showEmptyErrors);

    const makeModelIsValid = vehicleDescriptionIsValid(makeModelInput.value);
    setFieldError(makeModelInput, makeModelIsValid ? '' : 'Ingresa una marca y modelo válidos (mínimo 3 caracteres, con letras).', showEmptyErrors);

    const vehicleTypeIsValid = vehicleTypes.includes(vehicleTypeSelect.value);
    setFieldError(vehicleTypeSelect, vehicleTypeIsValid ? '' : 'Selecciona un tipo de vehículo válido.', showEmptyErrors);

    const validDurations = Array.from(hoursSelect.options).map(function (option) {
      return option.value;
    });
    const durationIsValid = validDurations.includes(hoursSelect.value);
    const durationError = getErrorMessage(durationChoices.closest('.field'), durationChoices);
    const showDurationError = !durationIsValid && (showEmptyErrors || Boolean(hoursSelect.value) || Boolean(durationError.textContent));
    durationChoices.classList.toggle('input-error', showDurationError);
    durationChoices.setAttribute('aria-invalid', String(showDurationError));
    durationChoices.setAttribute('aria-describedby', durationError.id);
    durationError.textContent = showDurationError ? 'Selecciona una duración válida.' : '';
    durationError.hidden = !showDurationError;

    return stallIsValid && platesAreValid && makeModelIsValid && vehicleTypeIsValid && durationIsValid;
  }

  function updateTotal() {
    const stall = selectedStall();
    const rateLabel = document.getElementById('rate-label');
    const total = document.getElementById('total');
    const duration = Number(hoursSelect.value) || 0;
    const rate = stall ? Number(stall.tarifa_por_hora) : 0;

    rateLabel.textContent = stall ? formatCurrency(rate) : '';
    total.textContent = stall ? formatCurrency(rate * duration) : '';
  }

  function fillStallOptions() {
    stallSelect.replaceChildren();
    const placeholderOption = document.createElement('option');
    placeholderOption.value = '';
    placeholderOption.textContent = stalls.length ? 'Selecciona un cajón disponible' : 'No hay cajones disponibles';
    placeholderOption.disabled = true;
    placeholderOption.selected = true;
    stallSelect.appendChild(placeholderOption);

    stalls.forEach(function (stall) {
      const option = document.createElement('option');
      option.value = stall.identificador;
      option.textContent = `${stall.identificador} · ${stall.zona} · ${formatCurrency(stall.tarifa_por_hora)} / hora`;
      stallSelect.appendChild(option);
    });

    stallSelect.disabled = stalls.length === 0;
    updateTotal();
  }

  function fillQrSimulator() {
    const options = document.getElementById('qr-simulator-options');
    options.replaceChildren();
    stalls.forEach(function (stall) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = `${stall.identificador} · ${stall.zona}`;
      button.addEventListener('click', function () {
        selectStall(stall);
      });
      options.appendChild(button);
    });
  }

  async function loadStalls(validateCurrentPlate) {
    const response = await api.getStalls(false);
    activeStallSessions = response.filter(function (stall) {
      return stall.id_sesion && stall.placas;
    });
    stalls = response.filter(function (stall) {
      return stall.estado_registro === 'activo' && stall.estado_actual === 'disponible';
    });
    fillStallOptions();
    fillQrSimulator();
    if (validateCurrentPlate !== false) {
      validateParkingForm(false);
    }
    if (stalls.length === 0) {
      showMessage('No hay cajones disponibles en este momento.', 'info');
    } else {
      showMessage('', '');
    }
  }

  function selectStall(stall) {
    stallSelect.value = stall.identificador;
    updateTotal();
    closeScanner();
    showMessage(`Cajón ${stall.identificador} seleccionado.`, 'success');
  }

  function normalizeQrValue(rawValue) {
    const value = String(rawValue || '').trim();
    if (!value) {
      return [];
    }

    let candidates = [value.toUpperCase()];
    try {
      const url = new URL(value, window.location.href);
      ['cajon', 'stall', 'id'].forEach(function (key) {
        const parameter = url.searchParams.get(key);
        if (parameter) {
          candidates.push(parameter.trim().toUpperCase());
        }
      });
    } catch (error) {
      // The QR value may be a short code rather than a URL.
    }

    const compactCode = value.toUpperCase().match(/C-?0*(\d+)/);
    if (compactCode) {
      candidates.push(`C-${compactCode[1].padStart(2, '0')}`);
    }
    return candidates;
  }

  function findStallByQrValue(rawValue) {
    const candidates = normalizeQrValue(rawValue);
    return stalls.find(function (availableStall) {
      return candidates.indexOf(String(availableStall.identificador || '').trim().toUpperCase()) !== -1 ||
        candidates.indexOf(String(availableStall.codigo_qr || '').trim().toUpperCase()) !== -1;
    }) || null;
  }

  async function stopCamera() {
    if (scanAnimationFrame !== null) {
      window.cancelAnimationFrame(scanAnimationFrame);
      scanAnimationFrame = null;
    }
    if (cameraStream) {
      cameraStream.getTracks().forEach(function (track) {
        track.stop();
      });
      cameraStream = null;
    }
    qrReaderContainer.pause();
    qrReaderContainer.srcObject = null;
    scanCanvas = null;
    scanContext = null;
    cameraFrame.classList.remove('camera-ready');
  }

  function scanQrFrame(timestamp) {
    if (!scannerOpen || scanHandled || !cameraStream) {
      return;
    }
    if (timestamp - lastFrameScanAt < 180) {
      scanAnimationFrame = window.requestAnimationFrame(scanQrFrame);
      return;
    }
    lastFrameScanAt = timestamp;

    if (qrReaderContainer.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA &&
        qrReaderContainer.videoWidth > 0 && qrReaderContainer.videoHeight > 0) {
      const scale = Math.min(1, 960 / qrReaderContainer.videoWidth);
      const width = Math.round(qrReaderContainer.videoWidth * scale);
      const height = Math.round(qrReaderContainer.videoHeight * scale);
      if (!scanCanvas) {
        scanCanvas = document.createElement('canvas');
        scanContext = scanCanvas.getContext('2d', { willReadFrequently: true });
      }
      if (scanCanvas.width !== width || scanCanvas.height !== height) {
        scanCanvas.width = width;
        scanCanvas.height = height;
      }

      try {
        scanContext.drawImage(qrReaderContainer, 0, 0, width, height);
        const frame = scanContext.getImageData(0, 0, width, height);
        const result = window.jsQR(frame.data, frame.width, frame.height, {
          inversionAttempts: 'attemptBoth'
        });
        if (result && result.data) {
          scanHandled = true;
          scanAnimationFrame = null;
          useQrValue(result.data, true).catch(function (error) {
            console.error('No se pudo procesar el código QR.', error);
            qrStatus.textContent = 'El QR se detectó, pero no se pudo procesar.';
            qrStatus.classList.add('is-error');
          });
          return;
        }
      } catch (error) {
        console.error('Falló el análisis del fotograma de cámara.', error);
        qrStatus.textContent = 'La cámara está activa, pero el navegador no pudo analizar la imagen.';
        qrStatus.classList.add('is-error');
        stopCamera();
        return;
      }
    }

    if (!scanHintShown && Date.now() - scanStartedAt > 7000) {
      qrStatus.textContent = 'Sigo buscando el QR: acércalo, evita reflejos y mantenlo dentro del marco.';
      scanHintShown = true;
    }
    scanAnimationFrame = window.requestAnimationFrame(scanQrFrame);
  }

  async function useQrValue(rawValue, fromCamera) {
    if (fromCamera) {
      qrInput.value = String(rawValue || '').trim();
      qrStatus.textContent = `QR leído: ${qrInput.value}. Verificando cajón…`;
      await stopCamera();
    }
    const stall = findStallByQrValue(rawValue);
    if (!stall) {
      qrStatus.textContent = fromCamera
        ? `El QR sí se leyó (${String(rawValue).trim()}), pero no coincide con un cajón disponible.`
        : 'No se encontró un cajón disponible con ese código.';
      qrStatus.classList.add('is-error');
      return false;
    }

    qrStatus.classList.remove('is-error');
    selectStall(stall);
    return true;
  }

  async function startCamera() {
    const isLoopback = ['localhost', '127.0.0.1', '::1'].includes(window.location.hostname);
    if (!window.jsQR) {
      qrStatus.textContent = 'No se pudo cargar el lector QR. Puedes ingresar el código del cajón manualmente.';
      qrStatus.classList.add('is-error');
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      qrStatus.textContent = !window.isSecureContext && !isLoopback
        ? 'El navegador no habilitó la cámara en esta dirección HTTP. Intenta con HTTPS o ingresa el código manualmente.'
        : 'El escaneo de cámara no está disponible; ingresa el código del cajón manualmente.';
      qrStatus.classList.add('is-error');
      return;
    }

    try {
      qrStatus.classList.remove('is-error');
      qrStatus.textContent = 'Activando la cámara trasera…';
      if (!scannerOpen) {
        return;
      }
      scanHandled = false;
      cameraStream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        }
      });
      if (!scannerOpen) {
        await stopCamera();
        return;
      }
      qrReaderContainer.srcObject = cameraStream;
      await qrReaderContainer.play();
      cameraFrame.classList.add('camera-ready');
      qrStatus.textContent = 'Cámara activa. Coloca el QR dentro del marco.';
      scanStartedAt = Date.now();
      lastFrameScanAt = 0;
      scanHintShown = false;
      scanAnimationFrame = window.requestAnimationFrame(scanQrFrame);
    } catch (error) {
      await stopCamera();
      if (scannerOpen) {
        const blockedByHttp = !window.isSecureContext && !isLoopback &&
          ['NotAllowedError', 'SecurityError', 'TypeError'].includes(error.name);
        qrStatus.textContent = blockedByHttp
          ? 'El navegador bloqueó la cámara desde esta dirección HTTP. Intenta con HTTPS o ingresa el código manualmente.'
          : `No se pudo iniciar la cámara (${error.name || 'error'}). Revisa el permiso e inténtalo de nuevo.`;
        qrStatus.classList.add('is-error');
      }
    }
  }

  function openScanner() {
    scannerOpen = true;
    qrPanel.hidden = false;
    document.getElementById('open-qr-scanner').setAttribute('aria-expanded', 'true');
    qrStatus.classList.remove('is-error');
    qrStatus.textContent = 'Apunta la cámara al QR o escribe el código del cajón.';
    startCamera();
  }

  async function closeScanner() {
    scannerOpen = false;
    try {
      await stopCamera();
    } catch (error) {
      console.error('No se pudo apagar completamente la cámara del escáner QR.', error);
    } finally {
      qrPanel.hidden = true;
      document.getElementById('open-qr-scanner').setAttribute('aria-expanded', 'false');
    }
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('es-MX');
  }

  function currentDriver() {
    const user = window.SanPedroAuth && window.SanPedroAuth.getSession();
    return user && window.SanPedroAuth.normalizeRole(user.rol) === 'conductor' ? user : null;
  }

  function fillSavedVehicleOptions() {
    savedVehicleSelect.replaceChildren();
    const placeholder = document.createElement('option');
    placeholder.value = '';
    placeholder.textContent = 'Selecciona un vehículo para autocompletar';
    savedVehicleSelect.appendChild(placeholder);
    savedVehicles.forEach(function (vehicle) {
      const option = document.createElement('option');
      option.value = String(vehicle.id_vehiculo);
      const description = [vehicle.placas, [vehicle.marca, vehicle.modelo].filter(Boolean).join(' ')].filter(Boolean);
      option.textContent = description.join(' · ');
      savedVehicleSelect.appendChild(option);
    });
    savedVehicleField.hidden = savedVehicles.length === 0;
  }

  function renderRecentSessions(sessions) {
    recentSessionsList.replaceChildren();
    const historySessions = sessions.filter(function (session) {
      return ['activa', 'pendiente_pago', 'finalizada', 'vencida'].includes(session.estado);
    });
    if (!historySessions.length) {
      setStatusMessage(recentSessionsMessage, 'Todavía no tienes tickets registrados.', 'info');
      return;
    }
    setStatusMessage(recentSessionsMessage, '', '');

    historySessions.forEach(function (session) {
      const payments = Array.isArray(session.pagos) ? session.pagos : [];
      const approvedPayments = payments.filter(function (payment) {
        return payment.estado_transaccion === 'aprobado';
      });
      const relevantPayments = payments.filter(function (payment) {
        return ['aprobado', 'pendiente'].includes(payment.estado_transaccion);
      });
      const basePayment = payments.find(function (payment) {
        return payment.duracion_extension_minutos === null ||
          payment.duracion_extension_minutos === undefined;
      }) || payments[0];
      const statusLabel = session.estado === 'activa'
        ? 'Activa'
        : session.estado === 'pendiente_pago' ? 'Pendiente de pago' : 'Finalizada';
      const row = document.createElement('tr');
      const values = [
        session.referencia || (basePayment && basePayment.referencia) || `#${session.id_sesion}`,
        session.cajon || session.identificador || '—',
        session.placas || '—',
        `Inicio: ${formatDate(session.fecha_hora_inicio)} · Fin: ${formatDate(session.fecha_hora_salida || session.fecha_hora_vencimiento)}`,
        relevantPayments.map(function (payment) {
          return paymentMethodLabel(payment.metodo_pago);
        }).filter(function (label, index, labels) {
          return labels.indexOf(label) === index;
        }).join(', ') || paymentMethodLabel(session.metodo_pago),
        formatCurrency(session.monto_total !== undefined
          ? session.monto_total
          : approvedPayments.reduce(function (total, payment) {
            return total + Number(payment.monto || 0);
          }, 0)),
        statusLabel
      ];
      values.forEach(function (value, index) {
        const cell = document.createElement('td');
        if (index === values.length - 1) {
          const badge = document.createElement('span');
          badge.className = `history-status${session.estado === 'activa' ? ' is-active' : session.estado === 'pendiente_pago' ? ' is-pending' : ''}`;
          badge.textContent = value;
          cell.appendChild(badge);
        } else {
          cell.textContent = value;
        }
        row.appendChild(cell);
      });
      recentSessionsList.appendChild(row);
    });
    persistTicketState();
  }

  function saveGuestRecentSession(ticket) {
    if (ticketOwnerId !== null) {
      return;
    }
    const session = ticket.session;
    let history;
    try {
      history = JSON.parse(window.localStorage.getItem('spp_recent_sessions_guest') || '[]');
      if (!Array.isArray(history)) {
        throw new Error('El historial guardado no tiene el formato esperado.');
      }
      const recent = Object.assign({}, session, {
        cajon: session.identificador || session.cajon,
        estado: session.estado === 'vencida' ? 'vencida' : 'finalizada',
        puede_extender: false,
        monto_total: Number(session.monto) || 0,
        pagos: [{
          monto: Number(session.monto) || 0,
          metodo_pago: session.metodo_pago || 'tarjeta_simulada',
          fecha_hora_pago: session.fecha_hora_pago || session.fecha_hora_inicio,
          estado_transaccion: 'aprobado',
          referencia: session.referencia
        }]
      });
      delete recent.guest_finalization_token;
      history = history.filter(function (item) {
        return String(item.id_sesion) !== String(session.id_sesion);
      });
      history.unshift(recent);
      window.localStorage.setItem('spp_recent_sessions_guest', JSON.stringify(history));
    } catch (error) {
      showMessage(`No se pudo guardar el estacionamiento reciente: ${error.message}`, 'error');
    }
  }

  function restoreAccountTickets(sessions) {
    const previousTickets = tickets;
    tickets = sessions.filter(function (session) {
      return session.estado === 'activa' || session.estado === 'pendiente_pago';
    }).map(function (session) {
      const payments = Array.isArray(session.pagos) ? session.pagos : [];
      const pendingPayment = payments.find(function (payment) {
        return payment.estado_transaccion === 'pendiente';
      });
      if (session.estado === 'pendiente_pago' &&
          (!pendingPayment || pendingPayment.metodo_pago !== 'efectivo_simulado')) {
        return null;
      }
      const paidPayment = payments.find(function (payment) {
        return payment.estado_transaccion === 'aprobado';
      });
      const payment = pendingPayment || paidPayment || {};
      const ticketSession = Object.assign({}, session, {
        identificador: session.cajon || session.identificador,
        monto: Number(session.monto_total) || Number(payment.monto) || 0,
        metodo_pago: payment.metodo_pago || session.metodo_pago,
        referencia: payment.referencia || session.referencia
      });
      const previous = previousTickets.find(function (ticket) {
        return String(ticket.session.id_sesion) === String(session.id_sesion);
      });
      return {
        session: ticketSession,
        paymentLabel: paymentMethodLabel(ticketSession.metodo_pago),
        pendingPayment: session.estado === 'pendiente_pago'
          ? {
            type: 'session',
            session: ticketSession,
            payment: Object.assign({}, pendingPayment, {
              fecha_hora_expiracion: session.fecha_hora_vencimiento
            })
          }
          : previous && previous.pendingPayment && previous.pendingPayment.type === 'extension'
            ? previous.pendingPayment
            : null
      };
    }).filter(Boolean);
    const selected = getTicket(activeSessionId) || tickets[0] || null;
    selectTicket(selected);
    persistTicketState();
    renderTickets();
  }

  async function loadDriverAccountData() {
    const user = currentDriver();
    if (!user) {
      savedVehicles = [];
      fillSavedVehicleOptions();
      try {
        const guestHistory = JSON.parse(window.localStorage.getItem('spp_recent_sessions_guest') || '[]');
        if (!Array.isArray(guestHistory)) {
          throw new Error('El historial guardado no tiene el formato esperado.');
        }
        const sessionsById = new Map(guestHistory.map(function (session) {
          return [String(session.id_sesion), session];
        }));
        tickets.forEach(function (ticket) {
          const session = ticket.session;
          const pending = ticket.pendingPayment && ticket.pendingPayment.type === 'session';
          const payment = pending ? ticket.pendingPayment.payment : session;
          sessionsById.set(String(session.id_sesion), Object.assign({}, session, {
            cajon: session.identificador || session.cajon,
            monto_total: pending ? 0 : Number(session.monto || session.monto_total) || 0,
            pagos: [{
              monto: Number(payment.monto) || 0,
              metodo_pago: payment.metodo_pago || session.metodo_pago || 'tarjeta_simulada',
              estado_transaccion: pending ? 'pendiente' : 'aprobado',
              fecha_hora_pago: payment.fecha_hora_pago || null,
              referencia: payment.referencia || session.referencia
            }]
          }));
        });
        renderRecentSessions(Array.from(sessionsById.values()));
      } catch (error) {
        setStatusMessage(recentSessionsMessage, `No se pudo cargar tu historial: ${error.message}`, 'error');
      }
      return;
    }

    recentSessionsList.replaceChildren();
    setStatusMessage(recentSessionsMessage, 'Cargando tus estacionamientos…', 'info');
    try {
      const results = await Promise.all([
        api.getUserVehicles(user.id),
        api.getUserSessions(user.id)
      ]);
      if (!currentDriver() || currentDriver().id !== user.id) {
        return;
      }
      const legacyCardPendingSessions = results[1].filter(function (session) {
        return session.estado === 'pendiente_pago' &&
          Array.isArray(session.pagos) &&
          session.pagos.some(function (payment) {
            return payment.estado_transaccion === 'pendiente' &&
              payment.metodo_pago !== 'efectivo_simulado';
          });
      });
      const cancellationResults = await Promise.all(legacyCardPendingSessions.map(async function (session) {
        try {
          await api.cancelPendingSession(session.id_sesion, null);
          return null;
        } catch (error) {
          return error;
        }
      }));
      const cancellationError = cancellationResults.find(Boolean);
      if (cancellationError) {
        showMessage(`No se pudo liberar una ficha de tarjeta antigua: ${cancellationError.message}`, 'error');
      }
      const accountSessions = results[1].filter(function (session) {
        return session.estado !== 'pendiente_pago' ||
          !Array.isArray(session.pagos) ||
          !session.pagos.some(function (payment) {
            return payment.estado_transaccion === 'pendiente' &&
              payment.metodo_pago !== 'efectivo_simulado';
          });
      });
      savedVehicles = results[0];
      fillSavedVehicleOptions();
      restoreAccountTickets(accountSessions);
      renderRecentSessions(accountSessions);
    } catch (error) {
      setStatusMessage(recentSessionsMessage, `No se pudo cargar tu historial: ${error.message}`, 'error');
    }
  }

  function updateReceiptAfterExtension(session) {
    if (String(session.id_sesion) !== String(activeSessionId)) {
      return;
    }
    activePaymentLabel = paymentMethodLabel(session.metodo_pago);
    activeSessionData = Object.assign({}, activeSessionData || {}, session);
    updateCountdown(session.fecha_hora_vencimiento);
    renderTickets();
    persistTicketState();
  }

  function resetCardForm() {
    cardPaymentForm.reset();
    ['card-holder', 'card-number', 'card-expiry', 'card-cvv'].forEach(function (id) {
      const input = document.getElementById(id);
      setCardFieldError(input, '', false);
    });
    updateCardVisual();
  }

  function openCardPayment() {
    resetCardForm();
    setStatusMessage(cardPaymentMessage, '', '');
    confirmCardPaymentButton.disabled = false;
    cancelCardPaymentButton.disabled = false;
    cardPaymentModal.hidden = false;
    document.getElementById('card-holder').focus();
  }

  function startCashExpiryCountdown(expiresAt) {
    if (cashPaymentTimer !== null) {
      window.clearInterval(cashPaymentTimer);
    }
    const expiresAtMs = new Date(expiresAt).getTime();
    function render() {
      const remainingSeconds = Math.max(0, Math.ceil((expiresAtMs - Date.now()) / 1000));
      if (!Number.isFinite(expiresAtMs)) {
        cashPaymentExpiry.textContent = 'Vigencia: 15 minutos desde la emisión de la ficha.';
        return;
      }
      if (remainingSeconds === 0) {
        expirePendingPayment();
        return;
      }
      const minutes = Math.floor(remainingSeconds / 60);
      const seconds = remainingSeconds % 60;
      cashPaymentExpiry.textContent = `Vigencia: 15 minutos · Tiempo restante: ${minutes}:${String(seconds).padStart(2, '0')}`;
    }
    render();
    if (cashPaymentTimer === null) {
      cashPaymentTimer = window.setInterval(render, 1000);
    }
  }

  function openCashPayment(payment) {
    document.getElementById('cash-payment-reference').textContent = payment.referencia;
    document.getElementById('cash-payment-amount').textContent = formatCurrency(payment.monto);
    formatBarcode(payment.referencia);
    simulateCashPaymentButton.disabled = false;
    setStatusMessage(cashPaymentMessage, '', '');
    cashPaymentModal.hidden = false;
    updateDriverLayout();
    startCashExpiryCountdown(payment.fecha_hora_expiracion);
    document.getElementById('close-cash-payment').focus();
  }

  function openPendingPayment() {
    if (!pendingPayment) {
      return;
    }
    const expiresAt = new Date(pendingPayment.payment.fecha_hora_expiracion).getTime();
    if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
      expirePendingPayment();
      return;
    }
    if (pendingPayment.payment.metodo_pago === 'efectivo_simulado') {
      openCashPayment(pendingPayment.payment);
    } else {
      openCardPayment();
    }
  }

  function expirePendingPayment() {
    const expiredPayment = pendingPayment;
    pendingPayment = null;
    cardPaymentModal.hidden = true;
    cashPaymentModal.hidden = true;
    receipt.hidden = !activeSessionData;
    updateDriverLayout();
    if (cashPaymentTimer !== null) {
      window.clearInterval(cashPaymentTimer);
      cashPaymentTimer = null;
    }
    if (expiredPayment && expiredPayment.type === 'session') {
      submitButton.textContent = 'Continuar al pago';
      tickets = tickets.filter(function (ticket) {
        return String(ticket.session.id_sesion) !== String(expiredPayment.session.id_sesion);
      });
      if (tickets.length) {
        selectTicket(tickets[0]);
      } else {
        selectTicket(null);
      }
      showMessage('El pago venció y la reserva se liberará automáticamente.', 'error');
      loadStalls(false).catch(function (error) {
        showMessage(`El pago venció, pero no se pudo actualizar la lista de cajones: ${error.message}`, 'error');
      });
      renderTickets();
    } else if (expiredPayment && expiredPayment.statusElement) {
      setStatusMessage(expiredPayment.statusElement, 'La ficha de pago venció. Inicia una nueva solicitud de extensión.', 'error');
      showMessage('La ficha de pago venció. No se agregó tiempo a la sesión.', 'error');
    }
    persistTicketState();
  }

  function closeCashPayment() {
    cashPaymentModal.hidden = true;
    receipt.hidden = !activeSessionData;
    updateDriverLayout();
    if (cashPaymentTimer !== null) {
      window.clearInterval(cashPaymentTimer);
      cashPaymentTimer = null;
    }
    if (pendingPayment) {
      if (pendingPayment.statusElement) {
        setStatusMessage(pendingPayment.statusElement, 'El pago sigue pendiente; se agregará el tiempo cuando lo confirmes.', 'info');
      }
      showMessage('El pago sigue pendiente. Completa la operación dentro de los 15 minutos de vigencia.', 'info');
    } else {
      showMessage('La ficha de pago venció. La reserva se liberará automáticamente.', 'error');
    }
    persistTicketState();
  }

  function closeCardPayment() {
    cardPaymentModal.hidden = true;
    resetCardForm();
    if (cardSessionDraft) {
      cardSessionDraft = null;
      showMessage('No se creó ningún estacionamiento. Puedes volver a validar y continuar al pago.', 'info');
      return;
    }
    if (pendingPayment) {
      if (pendingPayment.statusElement) {
        setStatusMessage(pendingPayment.statusElement, 'El pago sigue pendiente; se agregará el tiempo cuando lo confirmes.', 'info');
      }
      showMessage('El pago sigue pendiente. Puedes continuar antes de que venza la reserva de 15 minutos.', 'info');
    }
  }

  async function confirmPendingPayment(source) {
    const newSessionDraft = source === 'card' ? cardSessionDraft : null;
    if ((!pendingPayment && !newSessionDraft) || isConfirmingPayment) {
      return;
    }
    const currentPayment = !newSessionDraft && pendingPayment && pendingPayment.payment;
    const expiresAt = currentPayment
      ? new Date(currentPayment.fecha_hora_expiracion).getTime()
      : NaN;
    if (currentPayment && Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
      expirePendingPayment();
      return;
    }
    isConfirmingPayment = true;
    simulateCashPaymentButton.disabled = true;
    confirmCardPaymentButton.disabled = true;
    closeCashPaymentButton.disabled = true;
    cancelCardPaymentButton.disabled = true;
    const isCardPayment = source === 'card';
    const statusElement = isCardPayment
      ? cardPaymentMessage
      : pendingPayment.statusElement || cashPaymentMessage;
    try {
      if (isCardPayment) {
        setStatusMessage(statusElement, 'Confirmando el pago y activando tu estacionamiento…', 'info');
      } else {
        setStatusMessage(statusElement, 'Confirmando el pago recibido en tienda…', 'info');
      }

      const operation = newSessionDraft
        ? Object.assign({ type: 'new-session' }, newSessionDraft)
        : pendingPayment;
      const operationStorageKey = operation.storageKey || ticketStorageKey;
      let session = operation.session || null;
      let result;
      if (operation.type === 'new-session') {
        session = await api.createSession(operation.sessionData);
        result = session;
        cardSessionDraft = null;
        if (ticketStorageKey !== operationStorageKey) {
          persistTicketForIdentity(operationStorageKey, operation.ownerId, {
            session: session,
            paymentLabel: paymentMethodLabel(session.metodo_pago),
            pendingPayment: null
          });
          cardPaymentModal.hidden = true;
          return;
        }
      } else if (operation.type === 'session') {
        result = await api.confirmSessionPayment(
          operation.session.id_sesion,
          operation.session.guest_finalization_token
        );
      } else {
        result = await api.confirmExtensionPayment(operation.sessionId, operation.payment.id_pago);
      }
      if (operation.type === 'session' || operation.type === 'new-session') {
        result.guest_finalization_token = session.guest_finalization_token;
        result.referencia = result.referencia || session.referencia;
      }
      if (ticketStorageKey !== operationStorageKey) {
        if (operation.type === 'new-session') {
          persistTicketForIdentity(operationStorageKey, operation.ownerId, {
            session: result,
            paymentLabel: paymentMethodLabel(result.metodo_pago),
            pendingPayment: null
          });
        }
        return;
      }
      if (operation.type === 'session' || operation.type === 'new-session') {
        const selectedTicket = getTicket(session.id_sesion);
        if (selectedTicket) {
          selectTicket(selectedTicket);
        }
        const paymentSelect = document.getElementById('payment-method');
        const paymentLabel = paymentMethodLabel(result.metodo_pago);
        showReceipt(result, paymentLabel);
        form.reset();
        resetCardForm();
        submitButton.textContent = 'Continuar al pago';
        showMessage('Pago confirmado. Tu sesión y ticket están activos.', 'success');
        paymentSelect.value = result.metodo_pago;
      } else {
        updateReceiptAfterExtension(result);
        if (operation.statusElement) {
          setStatusMessage(
            operation.statusElement,
            `Extensión pagada. Nuevo vencimiento: ${formatDate(result.fecha_hora_vencimiento)} · Cargo: ${formatCurrency(result.monto)}.`,
            'success'
          );
        }
        showMessage(`Extensión confirmada por ${Number(result.duracion_agregada_minutos)} minutos. Cargo: ${formatCurrency(result.monto)}.`, 'success');
      }

      pendingPayment = null;
      cardSessionDraft = null;
      extensionPaymentModal.hidden = true;
      cashPaymentModal.hidden = true;
      cardPaymentModal.hidden = true;
      updateDriverLayout();
      if (cashPaymentTimer !== null) {
        window.clearInterval(cashPaymentTimer);
        cashPaymentTimer = null;
      }
      persistTicketState();
      renderTickets();
      await Promise.all([loadStalls(false), loadDriverAccountData()]);
    } catch (error) {
      if (newSessionDraft && ticketStorageKey !== newSessionDraft.storageKey) {
        return;
      }
      setStatusMessage(statusElement, error.message, 'error');
      simulateCashPaymentButton.disabled = !isCardPayment &&
        pendingPayment &&
        new Date(pendingPayment.payment.fecha_hora_expiracion).getTime() <= Date.now();
      confirmCardPaymentButton.disabled = false;
    } finally {
      closeCashPaymentButton.disabled = false;
      cancelCardPaymentButton.disabled = false;
      isConfirmingPayment = false;
    }
  }

  async function updateExtensionQuote() {
    if (!extensionContext) {
      return;
    }
    const requestId = ++extensionQuoteRequest;
    continueExtensionPaymentButton.disabled = true;
    extensionPaymentAmount.textContent = 'Calculando…';
    setStatusMessage(extensionPaymentMessage, 'Consultando la tarifa vigente…', 'info');
    try {
      const quote = await api.quoteSessionExtension(
        extensionContext.sessionId,
        Number(extensionDurationSelect.value)
      );
      if (requestId !== extensionQuoteRequest) {
        return;
      }
      extensionPaymentAmount.textContent = formatCurrency(quote.costo);
      setStatusMessage(extensionPaymentMessage, 'El cobro se realizará antes de agregar el tiempo.', 'info');
      continueExtensionPaymentButton.disabled = false;
    } catch (error) {
      if (requestId !== extensionQuoteRequest) {
        return;
      }
      extensionPaymentAmount.textContent = '—';
      setStatusMessage(extensionPaymentMessage, error.message, 'error');
    }
  }

  function extendParkingSession(sessionId, button, statusElement) {
    if (!currentDriver()) {
      setStatusMessage(statusElement, 'Inicia sesión como conductor para extender esta sesión.', 'error');
      return;
    }
    extensionContext = { sessionId: sessionId, button: button, statusElement: statusElement };
    extensionDurationSelect.value = '30';
    extensionPaymentMethodSelect.value = 'tarjeta_simulada';
    setStatusMessage(statusElement, 'Elige una duración y método de pago.', 'info');
    extensionPaymentModal.hidden = false;
    updateExtensionQuote();
    extensionDurationSelect.focus();
  }

  function updateCountdown(expiresAt) {
    updateTicketTimers();
  }

  function showReceipt(session, paymentLabel) {
    pendingPayment = null;
    activeSessionData = session;
    activeSessionId = session.id_sesion;
    activeSessionStall = session.identificador || session.cajon || '';
    activeSessionFinalizationToken = session.guest_finalization_token || null;
    activePaymentLabel = paymentLabel.split(' · ')[0];
    activeSessionCanExtend = Boolean(currentDriver());
    const ticket = getTicket(session.id_sesion);
    if (ticket) {
      ticket.session = session;
      ticket.paymentLabel = activePaymentLabel;
    } else {
      tickets.unshift({
        session: session,
        paymentLabel: activePaymentLabel,
        pendingPayment: null
      });
    }
    updateDriverLayout();
    updateCountdown(session.fecha_hora_vencimiento);
    renderTickets();
    persistTicketState();
  }

  function openFinishSessionModal() {
    if (!activeSessionId) {
      return;
    }
    finishModalReturnFocus = document.activeElement;
    finishSessionConfirmation.textContent =
      `¿Estás seguro de que deseas finalizar tu sesión y liberar el cajón ${activeSessionStall}? Esta acción no se puede deshacer.`;
    setStatusMessage(finishSessionMessage, '', '');
    finishSessionModal.hidden = false;
    cancelFinishSessionButton.focus();
  }

  function closeFinishSessionModal(restoreFocus) {
    if (isFinalizingSession && restoreFocus) {
      return;
    }
    finishSessionModal.hidden = true;
    setStatusMessage(finishSessionMessage, '', '');
    if (restoreFocus && finishModalReturnFocus && typeof finishModalReturnFocus.focus === 'function') {
      finishModalReturnFocus.focus();
    }
  }

  async function finalizeActiveSession() {
    if (!activeSessionId || isFinalizingSession) {
      return;
    }

    const sessionId = activeSessionId;
    const stallIdentifier = activeSessionStall;
    const operationStorageKey = ticketStorageKey;
    const finishingTicket = getTicket(sessionId);
    isFinalizingSession = true;
    cancelFinishSessionButton.disabled = true;
    confirmFinishSessionButton.disabled = true;
    setStatusMessage(finishSessionMessage, 'Finalizando la sesión…', 'info');

    try {
      const finalizedSession = await api.finalizeSession(sessionId, activeSessionFinalizationToken);
      if (ticketStorageKey !== operationStorageKey) {
        return;
      }
      if (finishingTicket) {
        finishingTicket.session.estado = finalizedSession.estado;
        finishingTicket.session.fecha_hora_salida = finalizedSession.fecha_hora_salida;
        saveGuestRecentSession(finishingTicket);
      }
      closeFinishSessionModal(false);
      if (countdownTimer !== null) {
        window.clearInterval(countdownTimer);
        countdownTimer = null;
      }
      activeSessionId = null;
      activeSessionStall = '';
      activeSessionFinalizationToken = null;
      activeSessionData = null;
      activePaymentLabel = '';
      activeSessionCanExtend = false;
      if (pendingPayment && pendingPayment.type === 'extension' &&
          String(pendingPayment.sessionId) === String(sessionId)) {
        pendingPayment = null;
        cashPaymentModal.hidden = true;
        if (cashPaymentTimer !== null) {
          window.clearInterval(cashPaymentTimer);
          cashPaymentTimer = null;
        }
      }
      tickets = tickets.filter(function (ticket) {
        return String(ticket.session.id_sesion) !== String(sessionId);
      });
      selectTicket(tickets[0] || null);
      renderTickets();
      persistTicketState();
      showMessage(`Sesión finalizada. El cajón ${stallIdentifier} quedó liberado.`, 'success');
      plateInput.focus();

      try {
        await loadStalls(false);
        if (ticketStorageKey !== operationStorageKey) {
          return;
        }
        showMessage(`Sesión finalizada. El cajón ${stallIdentifier} quedó liberado.`, 'success');
      } catch (error) {
        showMessage(`La sesión terminó, pero no se pudo actualizar la lista de cajones: ${error.message}`, 'error');
      }
      await loadDriverAccountData();
    } catch (error) {
      if (ticketStorageKey !== operationStorageKey) {
        return;
      }
      setStatusMessage(finishSessionMessage, `No se pudo finalizar la sesión: ${error.message}`, 'error');
      cancelFinishSessionButton.disabled = false;
      confirmFinishSessionButton.disabled = false;
      isFinalizingSession = false;
      return;
    }

    isFinalizingSession = false;
    cancelFinishSessionButton.disabled = false;
    confirmFinishSessionButton.disabled = false;
  }

  async function cancelPendingTicket(ticket, button, quiet) {
    if (!ticket || !ticket.pendingPayment || ticket.pendingPayment.type !== 'session') {
      return false;
    }
    const operationStorageKey = ticketStorageKey;
    if (button) {
      button.disabled = true;
    }
    try {
      await api.cancelPendingSession(
        ticket.session.id_sesion,
        ticket.session.guest_finalization_token
      );
    } catch (error) {
      if (ticketStorageKey !== operationStorageKey) {
        return false;
      }
      if (button) {
        button.disabled = false;
      }
      showMessage(`No se pudo cancelar la ficha: ${error.message}`, 'error');
      return false;
    }
    if (ticketStorageKey !== operationStorageKey) {
      return false;
    }
    if (pendingPayment && pendingPayment.type === 'session' &&
        String(pendingPayment.session.id_sesion) === String(ticket.session.id_sesion)) {
      pendingPayment = null;
      submitButton.textContent = 'Continuar al pago';
      cashPaymentModal.hidden = true;
      if (cashPaymentTimer !== null) {
        window.clearInterval(cashPaymentTimer);
        cashPaymentTimer = null;
      }
    }
    tickets = tickets.filter(function (item) {
      return String(item.session.id_sesion) !== String(ticket.session.id_sesion);
    });
    selectTicket(tickets[0] || null);
    renderTickets();
    persistTicketState();
    if (!quiet) {
      showMessage(`La ficha del cajón ${ticket.session.identificador || ticket.session.cajon} fue cancelada.`, 'success');
    }
    try {
      await Promise.all([loadStalls(false), loadDriverAccountData()]);
    } catch (error) {
      showMessage(`La ficha se canceló, pero no se pudieron actualizar los datos: ${error.message}`, 'error');
    }
    return true;
  }

  function handleTicketAction(event) {
    const button = event.target.closest('[data-ticket-action]');
    if (!button) {
      return;
    }
    const ticket = getTicket(button.dataset.sessionId);
    if (!ticket) {
      return;
    }
    selectTicket(ticket);
    if (button.dataset.ticketAction === 'pay') {
      const actionMessage = button.parentElement.querySelector('.ticket-action-message');
      ticket.pendingPayment.statusElement = actionMessage;
      if (ticket.pendingPayment.payment.metodo_pago === 'efectivo_simulado') {
        confirmPendingPayment('cash');
      } else {
        openPendingPayment();
      }
    } else if (button.dataset.ticketAction === 'cancel') {
      cancelPendingTicket(ticket, button);
    } else if (button.dataset.ticketAction === 'extend') {
      const status = button.parentElement.querySelector('.ticket-action-message');
      extendParkingSession(ticket.session.id_sesion, button, status);
    } else if (button.dataset.ticketAction === 'finish') {
      openFinishSessionModal();
    }
  }

  savedVehicleSelect.addEventListener('change', function () {
    const vehicle = savedVehicles.find(function (item) {
      return String(item.id_vehiculo) === savedVehicleSelect.value;
    });
    if (!vehicle) {
      return;
    }
    plateInput.value = String(vehicle.placas || '').toUpperCase().replace(/\s+/g, '');
    makeModelInput.value = [vehicle.marca, vehicle.modelo].filter(Boolean).join(' ');
    vehicleTypeSelect.value = vehicle.tipo_vehiculo || '';
    validateParkingForm(false);
  });
  window.addEventListener('sanpedropark:auth-change', function () {
    switchTicketIdentity();
    loadDriverAccountData();
  });
  stallSelect.addEventListener('change', function () {
    updateTotal();
    validateParkingForm(false);
  });
  plateInput.addEventListener('input', function () {
    const normalized = plateInput.value.toUpperCase().replace(/\s+/g, '');
    if (plateInput.value !== normalized) {
      plateInput.value = normalized;
    }
    validateParkingForm(false);
  });
  makeModelInput.addEventListener('input', function () {
    validateParkingForm(false);
  });
  vehicleTypeSelect.addEventListener('change', function () {
    validateParkingForm(false);
  });
  hoursSelect.addEventListener('input', updateTotal);
  hoursSelect.addEventListener('change', function () {
    updateTotal();
    validateParkingForm(false);
  });
  extraHours.addEventListener('change', function () {
    updateTotal();
    validateParkingForm(false);
  });
  document.querySelectorAll('[data-duration]').forEach(function (choice) {
    choice.addEventListener('click', function () {
      window.setTimeout(function () {
        validateParkingForm(false);
      }, 0);
    });
  });
  document.getElementById('open-qr-scanner').addEventListener('click', openScanner);
  document.getElementById('close-qr-scanner').addEventListener('click', closeScanner);
  document.getElementById('submit-qr-code').addEventListener('click', function () {
    useQrValue(qrInput.value);
  });
  qrInput.addEventListener('keydown', function (event) {
    if (event.key === 'Enter') {
      event.preventDefault();
      useQrValue(qrInput.value);
    }
  });
  qrPanel.addEventListener('click', function (event) {
    if (event.target === qrPanel) {
      closeScanner();
    }
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !qrPanel.hidden) {
      closeScanner();
    }
  });
  document.getElementById('card-holder').addEventListener('input', function () {
    const holder = document.getElementById('card-holder');
    holder.value = holder.value.replace(/[^A-Za-zÁÉÍÓÚáéíóúÑñÜü\s]/g, '');
    updateCardVisual();
    validateCardPayment(false);
  });
  document.getElementById('card-number').addEventListener('input', function (event) {
    const digits = event.currentTarget.value.replace(/\D/g, '').slice(0, 16);
    event.currentTarget.value = (digits.match(/.{1,4}/g) || []).join(' ');
    updateCardVisual();
    validateCardPayment(false);
  });
  document.getElementById('card-expiry').addEventListener('input', function (event) {
    const digits = event.currentTarget.value.replace(/\D/g, '').slice(0, 4);
    event.currentTarget.value = digits.length > 2
      ? `${digits.slice(0, 2)}/${digits.slice(2)}`
      : digits;
    updateCardVisual();
    validateCardPayment(false);
  });
  document.getElementById('card-cvv').addEventListener('input', function (event) {
    event.currentTarget.value = event.currentTarget.value.replace(/\D/g, '').slice(0, 4);
    validateCardPayment(false);
  });
  cardPaymentForm.addEventListener('submit', function (event) {
    event.preventDefault();
    if (!validateCardPayment(true)) {
      const invalidInput = cardPaymentForm.querySelector('.input-error');
      if (invalidInput) {
        invalidInput.focus();
      }
      return;
    }
    if (!pendingPayment && !cardSessionDraft) {
      setStatusMessage(cardPaymentMessage, 'No hay un pago pendiente por confirmar.', 'error');
      return;
    }
    confirmPendingPayment('card');
  });
  cancelCardPaymentButton.addEventListener('click', closeCardPayment);
  closeCashPaymentButton.addEventListener('click', closeCashPayment);
  simulateCashPaymentButton.addEventListener('click', function () {
    confirmPendingPayment('cash');
  });
  extensionDurationSelect.addEventListener('change', updateExtensionQuote);
  extensionPaymentMethodSelect.addEventListener('change', updateExtensionQuote);
  document.getElementById('cancel-extension-payment').addEventListener('click', function () {
    extensionPaymentModal.hidden = true;
    if (extensionContext) {
      setStatusMessage(extensionContext.statusElement, 'Extensión cancelada antes de generar el pago.', 'info');
      extensionContext.button.focus();
    }
    extensionContext = null;
  });
  continueExtensionPaymentButton.addEventListener('click', async function () {
    if (!extensionContext || continueExtensionPaymentButton.disabled) {
      return;
    }
    const context = extensionContext;
    continueExtensionPaymentButton.disabled = true;
    context.button.disabled = true;
    setStatusMessage(extensionPaymentMessage, 'Generando el pago pendiente…', 'info');
    try {
      const payment = await api.createExtensionPayment(
        context.sessionId,
        Number(extensionDurationSelect.value),
        extensionPaymentMethodSelect.value
      );
      pendingPayment = {
        type: 'extension',
        sessionId: context.sessionId,
        payment: payment,
        statusElement: context.statusElement
      };
      persistTicketState();
      extensionPaymentModal.hidden = true;
      setStatusMessage(
        context.statusElement,
        payment.metodo_pago === 'efectivo_simulado'
          ? 'Ficha de pago generada. El tiempo se agregará cuando confirmes el pago.'
          : 'Completa el pago con tarjeta para agregar el tiempo.',
        'info'
      );
      openPendingPayment();
    } catch (error) {
      setStatusMessage(extensionPaymentMessage, error.message, 'error');
    } finally {
      context.button.disabled = false;
      continueExtensionPaymentButton.disabled = false;
    }
  });

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (!validateParkingForm(true)) {
      showMessage('Corrige los campos marcados antes de continuar.', 'error');
      return;
    }
    const stall = selectedStall();
    const makeModel = makeModelInput.value.trim().replace(/\s+/g, ' ').split(' ');
    const paymentSelect = document.getElementById('payment-method');
    const durationHours = Number(hoursSelect.value);
    const operationStorageKey = ticketStorageKey;
    const operationOwnerId = ticketOwnerId;
    const sessionData = {
      identificador: stall.identificador,
      placas: plateInput.value,
      marca: makeModel[0] || '',
      modelo: makeModel.slice(1).join(' ') || null,
      tipo_vehiculo: document.getElementById('vehicle-type').value,
      horas: durationHours,
      metodo_pago: paymentSelect.value
    };
    const user = window.SanPedroAuth && window.SanPedroAuth.getSession();
    if (user && window.SanPedroAuth.normalizeRole(user.rol) === 'conductor') {
      sessionData.id_usuario = user.id;
    }

    const pendingCashTickets = tickets.filter(function (ticket) {
      return ticket.pendingPayment &&
        ticket.pendingPayment.type === 'session' &&
        ticket.pendingPayment.payment.metodo_pago === 'efectivo_simulado';
    });
    if (pendingCashTickets.length) {
      const stallNames = pendingCashTickets.map(function (ticket) {
        return ticket.session.identificador || ticket.session.cajon || '—';
      });
      const shouldReplace = window.confirm(pendingCashTickets.length === 1
        ? `Tienes una ficha de pago en efectivo pendiente sin pagar (Cajón ${stallNames[0]}). Si continúas, se cancelará esa ficha pendiente y perderás la reserva anterior. ¿Deseas continuar?`
        : `Tienes ${pendingCashTickets.length} fichas de pago en efectivo pendientes sin pagar (Cajones ${stallNames.join(', ')}). Si continúas, se cancelarán esas fichas y perderás las reservas anteriores. ¿Deseas continuar?`);
      if (!shouldReplace) {
        return;
      }
      submitButton.disabled = true;
      let allCancelled = true;
      for (let index = 0; index < pendingCashTickets.length; index += 1) {
        const ticket = getTicket(pendingCashTickets[index].session.id_sesion) ||
          pendingCashTickets[index];
        const wasCancelled = await cancelPendingTicket(ticket, null, true);
        if (!wasCancelled) {
          allCancelled = false;
          break;
        }
      }
      submitButton.disabled = false;
      if (!allCancelled) {
        return;
      }
    }

    if (paymentSelect.value === 'tarjeta_simulada') {
      cardSessionDraft = {
        sessionData: sessionData,
        storageKey: operationStorageKey,
        ownerId: operationOwnerId
      };
      showMessage('Completa los datos de tu tarjeta para registrar el estacionamiento.', 'info');
      openCardPayment();
      return;
    }

    submitButton.disabled = true;
    showMessage('Generando la ficha de pago en tienda…', 'info');
    try {
      const session = await api.createSession(sessionData);
      const newTicket = {
        session: session,
        paymentLabel: paymentMethodLabel(session.metodo_pago),
        pendingPayment: {
          type: 'session',
          session: session,
          payment: session
        }
      };
      if (ticketStorageKey !== operationStorageKey) {
        persistTicketForIdentity(operationStorageKey, operationOwnerId, newTicket);
        return;
      }
      pendingPayment = newTicket.pendingPayment;
      tickets.unshift(newTicket);
      selectTicket(tickets[0]);
      persistTicketState();
      renderTickets();
      showMessage('Ficha generada. Realiza el pago en tienda dentro de los próximos 15 minutos.', 'info');
      openPendingPayment();
      await loadStalls(false);
    } catch (error) {
      if (error.message.indexOf('Esta placa ya tiene una sesión activa en el cajón ') === 0) {
        setFieldError(plateInput, error.message, true);
      }
      showMessage(error.message, 'error');
    } finally {
      submitButton.disabled = false;
    }
  });

  receipt.addEventListener('click', handleTicketAction);
  ticketManagement.addEventListener('click', function (event) {
    if (event.target.closest('[data-ticket-action]')) {
      handleTicketAction(event);
    }
  });
  ticketTabs.forEach(function (tab, index) {
    tab.addEventListener('click', function () {
      activateTicketTab(tab, false);
    });
    tab.addEventListener('keydown', function (event) {
      let nextIndex = index;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        nextIndex = (index + 1) % ticketTabs.length;
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        nextIndex = (index - 1 + ticketTabs.length) % ticketTabs.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = ticketTabs.length - 1;
      } else {
        return;
      }
      event.preventDefault();
      activateTicketTab(ticketTabs[nextIndex], true);
    });
  });
  cancelFinishSessionButton.addEventListener('click', function () {
    closeFinishSessionModal(true);
  });
  confirmFinishSessionButton.addEventListener('click', finalizeActiveSession);
  finishSessionModal.addEventListener('click', function (event) {
    if (event.target === finishSessionModal) {
      closeFinishSessionModal(true);
    }
  });
  document.addEventListener('keydown', function (event) {
    if (event.key === 'Escape' && !finishSessionModal.hidden) {
      closeFinishSessionModal(true);
    }
  });
  switchTicketIdentity();
  loadDriverAccountData();

  loadStalls(true).catch(function (error) {
    showMessage(`No se pudieron cargar los cajones: ${error.message}`, 'error');
    stallSelect.disabled = true;
  });
})();
