(function () {
  const api = window.SanPedroApi;
  const stallSelect = document.getElementById('stall-select');
  const form = document.getElementById('parking-form');
  const message = document.getElementById('message');
  const receipt = document.getElementById('receipt');
  const hoursSelect = document.getElementById('hours');
  const extraHours = document.getElementById('extra-hours');
  const qrPanel = document.getElementById('qr-scanner-panel');
  const qrInput = document.getElementById('qr-code-input');
  const qrStatus = document.getElementById('qr-camera-status');
  const cameraFrame = document.getElementById('qr-camera-frame');
  const qrReaderContainer = document.getElementById('qr-reader');
  const submitButton = form.querySelector('[type="submit"]');
  let stalls = [];
  let qrReader = null;
  let cameraStartPromise = null;
  let scannerOpen = false;
  let scanHandled = false;
  let countdownTimer = null;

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
      return candidates.indexOf(availableStall.identificador.toUpperCase()) !== -1 ||
        candidates.indexOf(String(availableStall.codigo_qr || '').toUpperCase()) !== -1;
    }) || null;
  }

  async function stopCamera() {
    const pendingStart = cameraStartPromise;
    if (pendingStart) {
      try {
        await pendingStart;
      } catch (error) {
        // startCamera reports camera startup errors to the user.
      }
    }

    const reader = qrReader;
    const videos = Array.from(qrReaderContainer.querySelectorAll('video'));
    const videoStreams = videos.map(function (video) {
      return video.srcObject;
    });
    let shutdownError = null;

    try {
      if (reader && reader.isScanning) {
        await reader.stop();
      }
    } catch (error) {
      shutdownError = error;
    }

    try {
      if (reader) {
        await reader.clear();
      }
    } catch (error) {
      shutdownError = shutdownError || error;
    }

    videos.forEach(function (video, index) {
      const stream = video.srcObject || videoStreams[index];
      if (stream && typeof stream.getTracks === 'function') {
        stream.getTracks().forEach(function (track) {
          track.stop();
        });
      }
      video.srcObject = null;
    });

    Array.from(qrReaderContainer.querySelectorAll('video')).forEach(function (video) {
      const stream = video.srcObject;
      if (stream && typeof stream.getTracks === 'function') {
        stream.getTracks().forEach(function (track) {
          track.stop();
        });
      }
      video.srcObject = null;
    });

    if (reader) {
      if (qrReader === reader) {
        qrReader = null;
      }
      qrReaderContainer.replaceChildren();
    }

    cameraFrame.classList.remove('camera-ready');
    if (shutdownError) {
      throw shutdownError;
    }
  }

  async function useQrValue(rawValue, fromCamera) {
    if (fromCamera) {
      await stopCamera();
    }
    const stall = findStallByQrValue(rawValue);
    if (!stall) {
      qrStatus.textContent = 'No se encontró un cajón disponible con ese código.';
      qrStatus.classList.add('is-error');
      return false;
    }

    qrStatus.classList.remove('is-error');
    selectStall(stall);
    return true;
  }

  async function startCamera() {
    if (!window.Html5Qrcode || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      qrStatus.textContent = 'El escaneo de cámara no está disponible; ingresa el código del cajón manualmente.';
      return;
    }

    let startPromise = null;
    try {
      qrStatus.classList.remove('is-error');
      qrStatus.textContent = 'Buscando una cámara disponible…';
      const cameras = await window.Html5Qrcode.getCameras();
      if (!scannerOpen) {
        return;
      }
      if (!cameras.length) {
        qrStatus.textContent = 'No se encontró una cámara. Ingresa el código del cajón manualmente.';
        qrStatus.classList.add('is-error');
        return;
      }

      const camera = cameras.find(function (availableCamera) {
        return /back|rear|environment|trasera/i.test(availableCamera.label);
      }) || cameras[0];
      const reader = new window.Html5Qrcode('qr-reader');
      qrReader = reader;
      scanHandled = false;
      startPromise = reader.start(
        camera.id,
        { fps: 10, qrbox: { width: 250, height: 250 } },
        function (decodedText) {
          if (scanHandled) {
            return;
          }
          scanHandled = true;
          useQrValue(decodedText, true).catch(function (error) {
            console.error('No se pudo procesar el código QR.', error);
            qrStatus.textContent = 'No se pudo procesar el código QR. Puedes ingresarlo manualmente.';
            qrStatus.classList.add('is-error');
          });
        },
        function () {}
      );
      cameraStartPromise = startPromise;
      await startPromise;
      if (scannerOpen && qrReader === reader) {
        cameraFrame.classList.add('camera-ready');
        qrStatus.textContent = 'Cámara activa. Apunta al código QR del cajón.';
      }
    } catch (error) {
      await stopCamera();
      if (scannerOpen) {
        qrStatus.textContent = 'No se pudo acceder a la cámara. Puedes ingresar el código manualmente.';
        qrStatus.classList.add('is-error');
      }
    } finally {
      if (cameraStartPromise === startPromise) {
        cameraStartPromise = null;
      }
    }
  }

  function openScanner() {
    scannerOpen = true;
    qrPanel.hidden = false;
    document.getElementById('open-qr-scanner').setAttribute('aria-expanded', 'true');
    qrStatus.classList.remove('is-error');
    qrStatus.textContent = 'Apunta la cámara al QR o escribe el código del cajón.';
    qrInput.focus();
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
      await loadStalls();
    } catch (error) {
      showMessage(error.message);
    } finally {
      submitButton.disabled = false;
    }
  });

  document.getElementById('extend-button').addEventListener('click', function () {
    showMessage('La API todavía no ofrece una operación para ampliar sesiones.');
  });

  loadStalls().catch(function (error) {
    showMessage(`No se pudieron cargar los cajones: ${error.message}`);
    stallSelect.disabled = true;
  });
})();
