(function () {
  const api = window.SanPedroApi;
  const stallSelect = document.getElementById('stall-select');
  const form = document.getElementById('parking-form');
  const message = document.getElementById('message');
  const receipt = document.getElementById('receipt');
  const hoursSelect = document.getElementById('hours');
  const extraHours = document.getElementById('extra-hours');
  const savedVehicleField = document.getElementById('saved-vehicle-field');
  const savedVehicleSelect = document.getElementById('saved-vehicle-select');
  const recentSessions = document.getElementById('recent-sessions');
  const recentSessionsMessage = document.getElementById('recent-sessions-message');
  const recentSessionsList = document.getElementById('recent-sessions-list');
  const qrPanel = document.getElementById('qr-scanner-panel');
  const qrInput = document.getElementById('qr-code-input');
  const qrStatus = document.getElementById('qr-camera-status');
  const cameraFrame = document.getElementById('qr-camera-frame');
  const qrReaderContainer = document.getElementById('qr-reader');
  const submitButton = form.querySelector('[type="submit"]');
  let stalls = [];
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
  let activePaymentLabel = '';
  let activeSessionCanExtend = false;

  function formatCurrency(amount) {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN'
    }).format(Number(amount) || 0);
  }

  function showMessage(text) {
    message.textContent = text;
    message.hidden = !text;
  }

  function selectedStall() {
    return stalls.find(function (stall) {
      return stall.identificador === stallSelect.value;
    }) || null;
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

  async function loadStalls() {
    const response = await api.getStalls(false);
    stalls = response.filter(function (stall) {
      return stall.estado_registro === 'activo' && stall.estado_actual === 'disponible';
    });
    fillStallOptions();
    fillQrSimulator();
    if (stalls.length === 0) {
      showMessage('No hay cajones disponibles en este momento.');
    } else {
      showMessage('');
    }
  }

  function selectStall(stall) {
    stallSelect.value = stall.identificador;
    updateTotal();
    closeScanner();
    showMessage(`Cajón ${stall.identificador} seleccionado.`);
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
      recentSessionsMessage.textContent = 'Todavía no tienes estacionamientos registrados.';
      return;
    }
    recentSessionsMessage.textContent = '';

    sessions.forEach(function (session) {
      const item = document.createElement('article');
      item.className = 'recent-session';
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
        extendButton.textContent = 'Extender +1 hora';
        const extendMessage = document.createElement('p');
        extendMessage.className = 'recent-session-message muted';
        extendMessage.setAttribute('role', 'status');
        extendButton.addEventListener('click', function () {
          extendParkingSession(session.id_sesion, extendButton, extendMessage, item);
        });
        item.append(extendButton, extendMessage);
      }
      recentSessionsList.appendChild(item);
    });
  }

  async function loadDriverAccountData() {
    const user = currentDriver();
    if (!user) {
      savedVehicles = [];
      fillSavedVehicleOptions();
      recentSessions.hidden = true;
      recentSessionsList.replaceChildren();
      recentSessionsMessage.textContent = '';
      return;
    }

    recentSessions.hidden = false;
    recentSessionsMessage.textContent = 'Cargando tus estacionamientos…';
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
      recentSessionsMessage.textContent = `No se pudo cargar tu historial: ${error.message}`;
    }
  }

  function updateReceiptAfterExtension(session) {
    if (String(session.id_sesion) !== String(activeSessionId)) {
      return;
    }
    document.getElementById('receipt-end').textContent = formatDate(session.fecha_hora_vencimiento);
    document.getElementById('receipt-amount').textContent = formatCurrency(session.monto_total);
    document.getElementById('receipt-payment').textContent =
      `${activePaymentLabel} · ${Number(session.duracion_minutos) / 60} h`;
    updateCountdown(session.fecha_hora_vencimiento);
  }

  async function extendParkingSession(sessionId, button, statusElement, container) {
    if (!currentDriver()) {
      statusElement.textContent = 'Inicia sesión como conductor para extender esta sesión.';
      return;
    }
    button.disabled = true;
    statusElement.textContent = 'Calculando el nuevo vencimiento y el costo…';
    const previousConfirmation = container.querySelector('.extension-confirmation');
    if (previousConfirmation) {
      previousConfirmation.remove();
    }
    try {
      const quote = await api.quoteSessionExtension(sessionId, 60);
      const confirmation = document.createElement('section');
      confirmation.className = 'extension-confirmation';
      confirmation.setAttribute('aria-label', 'Confirmación de extensión');
      const title = document.createElement('strong');
      title.textContent = '¿Confirmas extender una hora?';
      const expiry = document.createElement('p');
      expiry.textContent = `Nuevo vencimiento: ${formatDate(quote.nuevo_vencimiento)}`;
      const cost = document.createElement('p');
      cost.className = 'extension-confirmation-cost';
      cost.textContent = `Costo adicional: ${formatCurrency(quote.costo)}`;
      const actions = document.createElement('div');
      actions.className = 'extension-confirmation-actions';
      const confirmButton = document.createElement('button');
      confirmButton.type = 'button';
      confirmButton.textContent = 'Confirmar y pagar';
      const cancelButton = document.createElement('button');
      cancelButton.type = 'button';
      cancelButton.className = 'secondary';
      cancelButton.textContent = 'Cancelar';
      const confirmationMessage = document.createElement('p');
      confirmationMessage.className = 'extension-confirmation-message';
      confirmationMessage.setAttribute('role', 'status');
      confirmationMessage.setAttribute('aria-live', 'polite');
      actions.append(confirmButton, cancelButton);
      confirmation.append(title, expiry, cost, actions, confirmationMessage);
      container.appendChild(confirmation);
      statusElement.textContent = 'Revisa el nuevo vencimiento y el costo antes de confirmar.';
      confirmButton.focus();

      cancelButton.addEventListener('click', function () {
        confirmation.remove();
        statusElement.textContent = 'Extensión cancelada.';
      });
      confirmButton.addEventListener('click', async function () {
        confirmButton.disabled = true;
        cancelButton.disabled = true;
        confirmationMessage.textContent = 'Registrando el pago y actualizando la sesión…';
        try {
          const session = await api.extendSession(sessionId, 60);
          updateReceiptAfterExtension(session);
          statusElement.textContent = `Extensión confirmada. Nuevo vencimiento: ${formatDate(session.fecha_hora_vencimiento)} · Cargo: ${formatCurrency(session.monto)}.`;
          showMessage(`Tiempo ampliado por 1 hora. Cargo simulado: ${formatCurrency(session.monto)}.`);
          confirmation.remove();
          await loadDriverAccountData();
        } catch (error) {
          confirmationMessage.textContent = error.message;
          confirmButton.disabled = false;
          cancelButton.disabled = false;
        }
      });
    } catch (error) {
      statusElement.textContent = error.message;
    } finally {
      button.disabled = false;
    }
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
    activeSessionId = session.id_sesion;
    activePaymentLabel = paymentLabel.split(' · ')[0];
    activeSessionCanExtend = Boolean(currentDriver());
    document.getElementById('extend-button').hidden = !activeSessionCanExtend;
    document.getElementById('extend-message').textContent = activeSessionCanExtend
      ? 'La extensión agrega una hora y un pago simulado.'
      : 'Inicia sesión antes de estacionarte para guardar y extender esta sesión.';
    document.getElementById('receipt-stall').textContent =
      `#${session.id_sesion} · ${session.identificador}`;
    document.getElementById('receipt-plates').textContent = session.placas;
    document.getElementById('receipt-payment').textContent =
      `${paymentLabel} · ${durationHours} h`;
    document.getElementById('receipt-start').textContent = formatDate(session.fecha_hora_inicio);
    document.getElementById('receipt-end').textContent = formatDate(session.fecha_hora_vencimiento);
    document.getElementById('receipt-amount').textContent = formatCurrency(session.monto);
    receipt.hidden = false;
    updateCountdown(session.fecha_hora_vencimiento);
  }

  savedVehicleSelect.addEventListener('change', function () {
    const vehicle = savedVehicles.find(function (item) {
      return String(item.id_vehiculo) === savedVehicleSelect.value;
    });
    if (!vehicle) {
      return;
    }
    document.getElementById('plates').value = vehicle.placas || '';
    document.getElementById('make-model').value = [vehicle.marca, vehicle.modelo].filter(Boolean).join(' ');
    document.getElementById('vehicle-type').value = vehicle.tipo_vehiculo || '';
  });
  window.addEventListener('sanpedropark:auth-change', loadDriverAccountData);
  stallSelect.addEventListener('change', updateTotal);
  hoursSelect.addEventListener('input', updateTotal);
  hoursSelect.addEventListener('change', updateTotal);
  extraHours.addEventListener('change', updateTotal);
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

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    const stall = selectedStall();
    if (!stall) {
      showMessage('Selecciona un cajón disponible.');
      return;
    }

    const makeModel = document.getElementById('make-model').value.trim().split(/\s+/);
    const paymentSelect = document.getElementById('payment-method');
    const durationHours = Number(hoursSelect.value);
    submitButton.disabled = true;
    showMessage('Registrando la sesión y el pago…');

    try {
      const sessionData = {
        identificador: stall.identificador,
        placas: document.getElementById('plates').value.trim(),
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
      showReceipt(session, paymentSelect.options[paymentSelect.selectedIndex].text, durationHours);
      showMessage('Sesión activada y pago registrado.');
      await Promise.all([loadStalls(), loadDriverAccountData()]);
    } catch (error) {
      showMessage(error.message);
    } finally {
      submitButton.disabled = false;
    }
  });

  const extendButton = document.getElementById('extend-button');
  const extendMessage = document.getElementById('extend-message');
  extendButton.addEventListener('click', function () {
    if (!activeSessionId || !activeSessionCanExtend) {
      extendMessage.textContent = 'Las extensiones requieren que inicies sesión antes de crear el estacionamiento.';
      return;
    }
    extendParkingSession(activeSessionId, extendButton, extendMessage, document.querySelector('#receipt .ticket-body'));
  });
  loadDriverAccountData();

  loadStalls().catch(function (error) {
    showMessage(`No se pudieron cargar los cajones: ${error.message}`);
    stallSelect.disabled = true;
  });
})();
