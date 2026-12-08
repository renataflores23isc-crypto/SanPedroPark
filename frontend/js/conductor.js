(function () {
  const api = window.SanPedroApi;
  const stallSelect = document.getElementById('stall-select');
  const form = document.getElementById('parking-form');
  const message = document.getElementById('message');
  const receipt = document.getElementById('receipt');
  const driverLayout = document.getElementById('driver-layout');
  const hoursSelect = document.getElementById('hours');
  const extraHours = document.getElementById('extra-hours');
  const savedVehicleField = document.getElementById('saved-vehicle-field');
  const savedVehicleSelect = document.getElementById('saved-vehicle-select');
  const recentSessions = document.getElementById('recent-sessions');
  const recentSessionsMessage = document.getElementById('recent-sessions-message');
  const recentSessionsList = document.getElementById('recent-sessions-list');
  const finalizeSessionButton = document.getElementById('finalize-session-button');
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
  let activeSessionId = null;
  let activeSessionStall = '';
  let activeSessionFinalizationToken = null;
  let activeSessionData = null;
  let activePaymentLabel = '';
  let activeSessionCanExtend = false;
  let isFinalizingSession = false;
  let finishModalReturnFocus = null;
  let pendingPayment = null;
  let extensionContext = null;
  let extensionQuoteRequest = 0;
  let cashPaymentTimer = null;
  let isConfirmingPayment = false;
  let ticketStorageKey = '';
  let ticketOwnerId = null;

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
    const ownerId = user && user.id !== undefined && user.id !== null ? String(user.id) : null;
    return {
      key: ownerId === null ? 'spp_ticket_guest' : `spp_ticket_user_${ownerId}`,
      ownerId: ownerId
    };
  }

  function updateDriverLayout() {
    const hasVisibleRightPanel = !receipt.hidden || !cashPaymentModal.hidden;
    driverLayout.classList.toggle('layout-sin-ticket', !hasVisibleRightPanel);
  }

  function removeStoredTicket() {
    try {
      window.localStorage.removeItem(ticketStorageKey);
    } catch (error) {
      showMessage(`No se pudo limpiar el ticket guardado: ${error.message}`, 'error');
    }
  }

  function persistTicketSnapshot(storageKey, ownerId, session, paymentLabel, pending) {
    try {
      window.localStorage.setItem(storageKey, JSON.stringify({
        ownerId: ownerId,
        session: session,
        paymentLabel: paymentLabel,
        pendingPayment: pending
      }));
    } catch (error) {
      showMessage(`No se pudo guardar el ticket en este dispositivo: ${error.message}`, 'error');
    }
  }

  function persistTicketState() {
    if (!ticketStorageKey) {
      return;
    }
    if (!activeSessionData && !pendingPayment) {
      removeStoredTicket();
      return;
    }
    const pending = pendingPayment
      ? {
          type: pendingPayment.type,
          session: pendingPayment.session || null,
          sessionId: pendingPayment.sessionId || null,
          payment: pendingPayment.payment
        }
      : null;
    persistTicketSnapshot(ticketStorageKey, ticketOwnerId, activeSessionData, activePaymentLabel, pending);
  }

  function restoreTicketState() {
    let stored;
    try {
      stored = window.localStorage.getItem(ticketStorageKey);
    } catch (error) {
      showMessage(`No se pudo leer el ticket guardado: ${error.message}`, 'error');
      updateDriverLayout();
      return;
    }
    if (!stored) {
      updateDriverLayout();
      return;
    }
    let state;
    try {
      state = JSON.parse(stored);
    } catch (error) {
      removeStoredTicket();
      showMessage(`No se pudo recuperar el ticket guardado porque sus datos estaban dañados: ${error.message}`, 'error');
      updateDriverLayout();
      return;
    }
    if (!state || state.ownerId !== ticketOwnerId) {
      removeStoredTicket();
      updateDriverLayout();
      return;
    }
    if (state.pendingPayment && state.pendingPayment.payment) {
      pendingPayment = {
        type: state.pendingPayment.type,
        session: state.pendingPayment.session || null,
        sessionId: state.pendingPayment.sessionId || null,
        payment: state.pendingPayment.payment,
        statusElement: null
      };
    }
    if (state.session && state.session.id_sesion) {
      const session = state.session;
      const paymentLabel = state.paymentLabel || paymentMethodLabel(session.metodo_pago);
      showReceipt(session, paymentLabel, Number(session.duracion_minutos) / 60);
    }
    if (pendingPayment) {
      if (pendingPayment.type === 'session') {
        form.reset();
        submitButton.textContent = 'Continuar pago pendiente';
      }
      openPendingPayment();
    } else {
      persistTicketState();
    }
    updateDriverLayout();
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
    const valid = {
      holder: holder.value.trim().length > 0,
      number: /^\d{16}$/.test(numberDigits),
      expiry: expiryValid,
      cvv: /^\d{3,4}$/.test(cvv.value)
    };

    setCardFieldError(holder, valid.holder ? '' : 'Ingresa el nombre del titular.', showErrors);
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
    if (!sessions.length) {
      setStatusMessage(recentSessionsMessage, 'Todavía no tienes estacionamientos registrados.', 'info');
      return;
    }
    setStatusMessage(recentSessionsMessage, '', '');

    sessions.forEach(function (session) {
      const item = document.createElement('article');
      item.className = 'recent-session';
      item.dataset.sessionId = String(session.id_sesion);
      const heading = document.createElement('div');
      heading.className = 'recent-session-heading';
      const title = document.createElement('h3');
      title.textContent = `Cajón ${session.cajon} · ${session.placas}`;
      const status = document.createElement('span');
      const isActive = session.puede_extender;
      status.className = `recent-session-status${isActive ? ' is-active' : ''}`;
      status.textContent = isActive ? 'Activa' : (session.estado === 'activa' ? 'Vencida' : (session.estado || 'Finalizada'));
      heading.append(title, status);

      const details = document.createElement('p');
      details.className = 'recent-session-dates';
      details.textContent = `Inicio: ${formatDate(session.fecha_hora_inicio)} · Vence: ${formatDate(session.fecha_hora_vencimiento)}`;
      const vehicle = document.createElement('p');
      vehicle.className = 'recent-session-vehicle';
      vehicle.textContent = [session.marca, session.modelo, session.tipo_vehiculo].filter(Boolean).join(' ') || 'Vehículo';

      const paymentsTitle = document.createElement('strong');
      paymentsTitle.className = 'recent-session-payments-title';
      paymentsTitle.textContent = `Pagos · Total ${formatCurrency(session.monto_total)}`;
      const payments = document.createElement('ul');
      payments.className = 'recent-session-payments';
      session.pagos.forEach(function (payment) {
        const paymentItem = document.createElement('li');
        paymentItem.textContent = `${formatCurrency(payment.monto)} · ${payment.metodo_pago.replace(/_/g, ' ')} · ${formatDate(payment.fecha_hora_pago)} · ${payment.estado_transaccion}`;
        payments.appendChild(paymentItem);
      });
      if (!session.pagos.length) {
        const paymentItem = document.createElement('li');
        paymentItem.textContent = 'Sin pagos registrados';
        payments.appendChild(paymentItem);
      }
      item.append(heading, vehicle, details, paymentsTitle, payments);

      if (isActive) {
        const extendButton = document.createElement('button');
        extendButton.type = 'button';
        extendButton.className = 'recent-session-extend';
        extendButton.textContent = 'Extender tiempo';
        const extendMessage = document.createElement('p');
        extendMessage.className = 'recent-session-message muted';
        extendMessage.setAttribute('role', 'status');
        if (pendingPayment && pendingPayment.type === 'extension' &&
            String(pendingPayment.sessionId) === String(session.id_sesion)) {
          pendingPayment.statusElement = extendMessage;
        }
        extendButton.addEventListener('click', function () {
          extendParkingSession(session.id_sesion, extendButton, extendMessage);
        });
        item.append(extendButton, extendMessage);
      }
      recentSessionsList.appendChild(item);
    });
    persistTicketState();
  }

  async function loadDriverAccountData() {
    const user = currentDriver();
    if (!user) {
      savedVehicles = [];
      fillSavedVehicleOptions();
      recentSessions.hidden = true;
      recentSessionsList.replaceChildren();
      setStatusMessage(recentSessionsMessage, '', '');
      return;
    }

    recentSessions.hidden = false;
    setStatusMessage(recentSessionsMessage, 'Cargando tus estacionamientos…', 'info');
    try {
      const results = await Promise.all([
        api.getUserVehicles(user.id),
        api.getUserSessions(user.id)
      ]);
      if (!currentDriver() || currentDriver().id !== user.id) {
        return;
      }
      savedVehicles = results[0];
      fillSavedVehicleOptions();
      renderRecentSessions(results[1]);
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
    document.getElementById('receipt-end').textContent = formatDate(session.fecha_hora_vencimiento);
    document.getElementById('receipt-amount').textContent = formatCurrency(session.monto_total);
    document.getElementById('receipt-payment').textContent =
      `${activePaymentLabel} · ${Number(session.duracion_minutos) / 60} h`;
    updateCountdown(session.fecha_hora_vencimiento);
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
    receipt.hidden = true;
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
      form.reset();
      showMessage('El pago venció y la reserva se liberará automáticamente.', 'error');
      loadStalls(false).catch(function (error) {
        showMessage(`El pago venció, pero no se pudo actualizar la lista de cajones: ${error.message}`, 'error');
      });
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
    if (pendingPayment && pendingPayment.type === 'session') {
      submitButton.textContent = 'Continuar pago pendiente';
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
    if (pendingPayment && pendingPayment.type === 'session') {
      submitButton.textContent = 'Continuar pago pendiente';
    }
    if (pendingPayment) {
      if (pendingPayment.statusElement) {
        setStatusMessage(pendingPayment.statusElement, 'El pago sigue pendiente; se agregará el tiempo cuando lo confirmes.', 'info');
      }
      showMessage('El pago sigue pendiente. Puedes continuar antes de que venza la reserva de 15 minutos.', 'info');
    }
  }

  async function confirmPendingPayment(source) {
    if (!pendingPayment || isConfirmingPayment) {
      return;
    }
    const expiresAt = new Date(pendingPayment.payment.fecha_hora_expiracion).getTime();
    if (Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
      expirePendingPayment();
      return;
    }
    isConfirmingPayment = true;
    simulateCashPaymentButton.disabled = true;
    confirmCardPaymentButton.disabled = true;
    closeCashPaymentButton.disabled = true;
    cancelCardPaymentButton.disabled = true;
    const isCardPayment = source === 'card';
    const statusElement = isCardPayment ? cardPaymentMessage : cashPaymentMessage;
    try {
      if (isCardPayment) {
        setStatusMessage(statusElement, 'Procesando pago con el banco…', 'info');
        await new Promise(function (resolve) {
          window.setTimeout(resolve, 1500);
        });
        const cardExpiry = new Date(pendingPayment.payment.fecha_hora_expiracion).getTime();
        if (Number.isFinite(cardExpiry) && cardExpiry <= Date.now()) {
          expirePendingPayment();
          return;
        }
        resetCardForm();
      } else {
        setStatusMessage(statusElement, 'Confirmando el pago recibido en tienda…', 'info');
      }

      const operation = pendingPayment;
      const operationStorageKey = ticketStorageKey;
      const operationOwnerId = ticketOwnerId;
      const priorSession = activeSessionData;
      const result = operation.type === 'session'
        ? await api.confirmSessionPayment(operation.session.id_sesion, operation.session.guest_finalization_token)
        : await api.confirmExtensionPayment(operation.sessionId, operation.payment.id_pago);
      if (operation.type === 'session') {
        result.guest_finalization_token = operation.session.guest_finalization_token;
      }
      if (ticketStorageKey !== operationStorageKey) {
        const completedSession = operation.type === 'session'
          ? result
          : Object.assign({}, priorSession || {}, result);
        persistTicketSnapshot(
          operationStorageKey,
          operationOwnerId,
          completedSession,
          paymentMethodLabel(result.metodo_pago),
          null
        );
        return;
      }
      if (operation.type === 'session') {
        const paymentSelect = document.getElementById('payment-method');
        const paymentLabel = paymentMethodLabel(result.metodo_pago);
        showReceipt(result, paymentLabel, Number(result.duracion_minutos) / 60);
        form.reset();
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
      extensionPaymentModal.hidden = true;
      cashPaymentModal.hidden = true;
      cardPaymentModal.hidden = true;
      receipt.hidden = !activeSessionData;
      updateDriverLayout();
      if (cashPaymentTimer !== null) {
        window.clearInterval(cashPaymentTimer);
        cashPaymentTimer = null;
      }
      persistTicketState();
      await Promise.all([loadStalls(false), loadDriverAccountData()]);
    } catch (error) {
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
    const caption = document.querySelector('.ticket-caption');
    const status = document.querySelector('.ticket-status');
    if (countdownTimer) {
      window.clearInterval(countdownTimer);
    }

    function render() {
      const remainingSeconds = Math.max(0, Math.ceil((new Date(expiresAt).getTime() - Date.now()) / 1000));
      if (!Number.isFinite(remainingSeconds)) {
        caption.textContent = 'Sesión activa';
        return;
      }
      const hours = Math.floor(remainingSeconds / 3600);
      const minutes = Math.floor((remainingSeconds % 3600) / 60);
      const seconds = remainingSeconds % 60;
      caption.textContent = remainingSeconds
        ? `Tiempo restante: ${hours} h ${minutes} min ${seconds} s`
        : 'El tiempo de estacionamiento ha vencido.';
      if (status) {
        status.textContent = remainingSeconds ? 'Sesión activa' : 'Sesión vencida';
      }
    }

    render();
    countdownTimer = window.setInterval(render, 1000);
  }

  function showReceipt(session, paymentLabel, durationHours) {
    activeSessionData = session;
    activeSessionId = session.id_sesion;
    activeSessionStall = session.identificador;
    activeSessionFinalizationToken = session.guest_finalization_token || null;
    activePaymentLabel = paymentLabel.split(' · ')[0];
    activeSessionCanExtend = Boolean(currentDriver());
    document.getElementById('extend-button').hidden = !activeSessionCanExtend;
    setStatusMessage(
      document.getElementById('extend-message'),
      activeSessionCanExtend
        ? 'Elige tiempo adicional y paga antes de ampliar tu sesión.'
        : 'Inicia sesión antes de estacionarte para guardar y extender esta sesión.',
      'info'
    );
    document.getElementById('receipt-stall').textContent =
      `#${session.id_sesion} · ${session.identificador}`;
    document.getElementById('receipt-plates').textContent = session.placas;
    document.getElementById('receipt-payment').textContent =
      `${paymentLabel} · ${durationHours} h`;
    document.getElementById('receipt-start').textContent = formatDate(session.fecha_hora_inicio);
    document.getElementById('receipt-end').textContent = formatDate(session.fecha_hora_vencimiento);
    document.getElementById('receipt-amount').textContent = formatCurrency(session.monto);
    receipt.hidden = false;
    updateDriverLayout();
    updateCountdown(session.fecha_hora_vencimiento);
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
    isFinalizingSession = true;
    cancelFinishSessionButton.disabled = true;
    confirmFinishSessionButton.disabled = true;
    setStatusMessage(finishSessionMessage, 'Finalizando la sesión…', 'info');

    try {
      await api.finalizeSession(sessionId, activeSessionFinalizationToken);
      if (ticketStorageKey !== operationStorageKey) {
        return;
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
      receipt.hidden = true;
      updateDriverLayout();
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
    if (!pendingPayment) {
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
    if (pendingPayment && pendingPayment.type === 'session') {
      openPendingPayment();
      return;
    }
    if (!validateParkingForm(true)) {
      showMessage('Corrige los campos marcados antes de continuar.', 'error');
      return;
    }
    const stall = selectedStall();
    const makeModel = makeModelInput.value.trim().replace(/\s+/g, ' ').split(' ');
    const paymentSelect = document.getElementById('payment-method');
    const durationHours = Number(hoursSelect.value);
    submitButton.disabled = true;
    showMessage('Reservando el cajón mientras preparas el pago…', 'info');

    try {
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
      const session = await api.createSession(sessionData);
      pendingPayment = {
        type: 'session',
        session: session,
        payment: session
      };
      persistTicketState();
      submitButton.textContent = 'Continuar pago pendiente';
      showMessage('Cajón reservado temporalmente. Confirma el pago dentro de los próximos 15 minutos.', 'info');
      await loadStalls(false);
      openPendingPayment();
    } catch (error) {
      if (error.message.indexOf('Esta placa ya tiene una sesión activa en el cajón ') === 0) {
        setFieldError(plateInput, error.message, true);
      }
      showMessage(error.message, 'error');
    } finally {
      submitButton.disabled = false;
    }
  });

  const extendButton = document.getElementById('extend-button');
  const extendMessage = document.getElementById('extend-message');
  finalizeSessionButton.addEventListener('click', openFinishSessionModal);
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
  extendButton.addEventListener('click', function () {
    if (!activeSessionId || !activeSessionCanExtend) {
      setStatusMessage(extendMessage, 'Las extensiones requieren que inicies sesión antes de crear el estacionamiento.', 'error');
      return;
    }
    extendParkingSession(activeSessionId, extendButton, extendMessage);
  });
  switchTicketIdentity();
  loadDriverAccountData();

  loadStalls(true).catch(function (error) {
    showMessage(`No se pudieron cargar los cajones: ${error.message}`, 'error');
    stallSelect.disabled = true;
  });
})();
