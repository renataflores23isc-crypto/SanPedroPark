(function () {
  const auth = window.SanPedroAuth;
  if (!auth || !auth.hasRole('administrador')) {
    return;
  }

  const api = window.SanPedroApi;
  const message = document.getElementById('admin-message');
  const stallSelect = document.getElementById('qr-stall');
  const stallEditForm = document.getElementById('stall-edit-form');
  const stallEditMessage = document.getElementById('stall-edit-message');
  const stallsBody = document.getElementById('qr-stalls-body');
  let stalls = [];

  function formatCurrency(amount) {
    return new Intl.NumberFormat('es-MX', {
      style: 'currency',
      currency: 'MXN'
    }).format(Number(amount) || 0);
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('es-MX');
  }

  function showMessage(text) {
    message.textContent = text;
    message.hidden = !text;
  }

  function emptyRow(tbody, text, columnCount) {
    const row = document.createElement('tr');
    const cell = document.createElement('td');
    cell.colSpan = columnCount;
    cell.textContent = text;
    row.appendChild(cell);
    tbody.replaceChildren(row);
  }

  function appendCell(row, value) {
    const cell = document.createElement('td');
    cell.textContent = value == null || value === '' ? '—' : String(value);
    row.appendChild(cell);
    return cell;
  }

  function sessionStatus(status) {
    const labels = {
      activa: ['Activa', 'active'],
      proximo_a_vencer: ['Próxima a vencer', 'warning'],
      vencida: ['Vencida', 'expired'],
      cancelada: ['Cancelada', ''],
      pendiente_pago: ['Pendiente de pago', '']
    };
    return labels[status] || [status || 'Desconocido', ''];
  }

  function renderRecords(data) {
    const summary = data.resumen || {};
    document.getElementById('active-count').textContent = summary.sesiones_activas || 0;
    document.getElementById('income-total').textContent = formatCurrency(summary.ingresos_aprobados);
    document.getElementById('incident-count').textContent = summary.total_incidencias || 0;

    const operationsBody = document.getElementById('operations-body');
    operationsBody.replaceChildren();
    if (!data.sesiones || data.sesiones.length === 0) {
      emptyRow(operationsBody, 'No hay sesiones registradas.', 6);
    } else {
      data.sesiones.forEach(function (session) {
        const row = document.createElement('tr');
        appendCell(row, session.cajon);
        appendCell(row, session.placas);
        appendCell(row, formatDate(session.fecha_hora_inicio));
        appendCell(row, formatDate(session.fecha_hora_vencimiento));
        const statusCell = document.createElement('td');
        const status = sessionStatus(session.estado);
        const badge = document.createElement('span');
        badge.className = `pill ${status[1]}`.trim();
        badge.textContent = status[0];
        statusCell.appendChild(badge);
        row.appendChild(statusCell);
        appendCell(row, formatCurrency(session.monto));
        operationsBody.appendChild(row);
      });
    }

    const incidentsBody = document.getElementById('incidents-body');
    incidentsBody.replaceChildren();
    if (!data.incidencias || data.incidencias.length === 0) {
      emptyRow(incidentsBody, 'No hay incidencias registradas.', 4);
    } else {
      data.incidencias.forEach(function (incident) {
        const row = document.createElement('tr');
        appendCell(row, incident.cajon);
        appendCell(row, incident.type || incident.tipo);
        appendCell(row, incident.descripcion);
        appendCell(row, formatDate(incident.fecha_hora));
        incidentsBody.appendChild(row);
      });
    }
  }

  async function loadRecords() {
    const data = await api.getAdminRecords();
    renderRecords(data);
  }

  function selectedStall() {
    return stalls.find(function (stall) {
      return String(stall.id_cajon) === stallSelect.value;
    }) || null;
  }

  function renderQr(stall) {
    const output = document.getElementById('qr-output');
    const caption = document.getElementById('qr-caption');
    const code = stall.codigo_qr || stall.identificador;
    output.replaceChildren();
    if (window.QRCode) {
      new window.QRCode(output, {
        text: code,
        width: 240,
        height: 240
      });
    } else {
      output.textContent = code;
    }
    caption.textContent = `${stall.identificador} · código ${code} · ${stall.estado_registro}`;
  }

  function fillEditForm(stall) {
    stallEditForm.hidden = !stall;
    if (!stall) {
      document.getElementById('qr-output').replaceChildren();
      document.getElementById('qr-caption').textContent = '';
      return;
    }
    document.getElementById('edit-zone').value = stall.id_zona;
    document.getElementById('edit-identifier').value = stall.identificador;
    document.getElementById('edit-qr-code').value = stall.codigo_qr || '';
    document.getElementById('edit-state-current').value = stall.estado_actual;
    document.getElementById('edit-record-status').value = stall.estado_registro;
    renderQr(stall);
  }

  function renderStallQrTable() {
    stallsBody.replaceChildren();
    if (stalls.length === 0) {
      emptyRow(stallsBody, 'No hay cajones registrados.', 5);
      return;
    }

    stalls.forEach(function (stall) {
      const row = document.createElement('tr');
      appendCell(row, stall.identificador);
      appendCell(row, stall.zona);
      appendCell(row, stall.estado_registro === 'activo' ? stall.estado_actual : 'inactivo');
      appendCell(row, stall.codigo_qr || stall.identificador);
      const actionCell = document.createElement('td');
      const viewButton = document.createElement('button');
      viewButton.type = 'button';
      viewButton.className = 'secondary qr-table-action';
      viewButton.textContent = 'Ver / Imprimir QR';
      viewButton.addEventListener('click', function () {
        stallSelect.value = String(stall.id_cajon);
        fillEditForm(stall);
        stallEditMessage.textContent = `QR listo con el código exacto: ${stall.codigo_qr || stall.identificador}`;
        document.getElementById('qr-credential').scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
      actionCell.appendChild(viewButton);
      row.appendChild(actionCell);
      stallsBody.appendChild(row);
    });
  }

  async function loadStalls(selectedId) {
    const result = await api.getStalls(true);
    stalls = result;
    renderStallQrTable();
    const previousId = selectedId || stallSelect.value;
    stallSelect.replaceChildren();
    stalls.forEach(function (stall) {
      const option = document.createElement('option');
      option.value = String(stall.id_cajon);
      option.textContent = `${stall.identificador} · ${stall.estado_registro}`;
      stallSelect.appendChild(option);
    });

    if (stalls.length === 0) {
      stallSelect.disabled = true;
      fillEditForm(null);
      return;
    }

    stallSelect.disabled = false;
    if (stalls.some(function (stall) {
      return String(stall.id_cajon) === String(previousId);
    })) {
      stallSelect.value = String(previousId);
    } else {
      stallSelect.value = String(stalls[0].id_cajon);
    }
    fillEditForm(selectedStall());

    const rateInput = document.getElementById('zone-rate');
    if (stalls[0].tarifa_por_hora != null) {
      rateInput.value = Number(stalls[0].tarifa_por_hora).toFixed(2);
    }
  }

  stallSelect.addEventListener('change', function () {
    fillEditForm(selectedStall());
    stallEditMessage.textContent = '';
  });
  document.getElementById('print-qr-button').addEventListener('click', function () {
    if (selectedStall()) {
      window.print();
    }
  });

  document.getElementById('stall-form').addEventListener('submit', async function (event) {
    event.preventDefault();
    const stallForm = event.currentTarget;
    const identifier = document.getElementById('new-stall').value.trim().toUpperCase();
    const zoneId = stalls.length ? Number(stalls[0].id_zona) : 1;
    const submitButton = stallForm.querySelector('[type="submit"]');
    submitButton.disabled = true;
    showMessage('Agregando cajón…');

    try {
      const created = await api.createStall({
        id_zona: zoneId,
        identificador: identifier,
        codigo_qr: identifier
      });
      stallForm.reset();
      await loadStalls(created.id_cajon);
      showMessage(`Cajón ${created.identificador} agregado.`);
    } catch (error) {
      showMessage(`No se pudo agregar el cajón: ${error.message}`);
    } finally {
      submitButton.disabled = false;
    }
  });

  stallEditForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    const stall = selectedStall();
    if (!stall) {
      stallEditMessage.textContent = 'Selecciona un cajón para editar.';
      return;
    }

    const submitButton = stallEditForm.querySelector('[type="submit"]');
    submitButton.disabled = true;
    stallEditMessage.textContent = 'Guardando cambios…';
    try {
      await api.updateStall(stall.id_cajon, {
        id_zona: Number(document.getElementById('edit-zone').value),
        identificador: document.getElementById('edit-identifier').value.trim().toUpperCase(),
        codigo_qr: document.getElementById('edit-qr-code').value.trim() || null,
        estado_actual: document.getElementById('edit-state-current').value,
        estado_registro: document.getElementById('edit-record-status').value
      });
      await loadStalls(stall.id_cajon);
      stallEditMessage.textContent = 'Cajón actualizado.';
      await loadRecords();
    } catch (error) {
      stallEditMessage.textContent = `No se pudieron guardar los cambios: ${error.message}`;
    } finally {
      submitButton.disabled = false;
    }
  });

  document.getElementById('rate-form').addEventListener('submit', function (event) {
    event.preventDefault();
    showMessage('La API disponible aún no incluye una ruta para modificar tarifas; no se guardaron cambios.');
  });

  Promise.all([
    loadRecords().catch(function (error) {
      showMessage(`No se pudieron cargar los registros: ${error.message}`);
    }),
    loadStalls().catch(function (error) {
      showMessage(`No se pudieron cargar los cajones: ${error.message}`);
      stallSelect.disabled = true;
      fillEditForm(null);
    })
  ]);
})();
