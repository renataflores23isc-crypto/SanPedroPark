(function () {
  const auth = window.SanPedroAuth;
  if (!auth || !auth.hasRole('administrador')) {
    return;
  }

  const api = window.SanPedroApi;
  const message = document.getElementById('admin-message');
  const stallSelect = document.getElementById('qr-stall');
  const newStallInput = document.getElementById('new-stall');
  const newStallError = document.getElementById('new-stall-error');
  const stallEditForm = document.getElementById('stall-edit-form');
  const stallEditMessage = document.getElementById('stall-edit-message');
  const stallsBody = document.getElementById('qr-stalls-body');
  const operationsBody = document.getElementById('operations-body');
  const incidentsBody = document.getElementById('incidents-body');
  const inspectorForm = document.getElementById('inspector-form');
  const inspectorFormMessage = document.getElementById('inspector-form-message');
  const inspectorsList = document.getElementById('inspectors-list');
  const records = { sesiones: [], incidencias: [] };
  const pageSize = 15;
  const operationsPage = { current: 1 };
  const incidentsPage = { current: 1 };
  const adminTabs = Array.from(document.querySelectorAll('.admin-tab'));
  const duplicateEmailMessage = 'Este correo electrónico ya está registrado. Usa uno diferente.';
  const duplicateStallMessage = 'El identificador del cajón o el código QR ya está registrado.';
  const personNamePattern = /^[A-Za-zÁÉÍÓÚáéíóúÑñÜü\s]+$/;
  let stalls = [];
  let inspectors = [];
  let inspectorEmailIsDuplicate = false;
  let incidentRefreshTimer = null;

  function activateAdminTab(selectedTab, focusTab) {
    adminTabs.forEach(function (tab) {
      const selected = tab === selectedTab;
      tab.setAttribute('aria-selected', String(selected));
      tab.tabIndex = selected ? 0 : -1;
      document.getElementById(tab.getAttribute('aria-controls')).hidden = !selected;
    });
    if (focusTab) {
      selectedTab.focus();
    }
  }

  adminTabs.forEach(function (tab, index) {
    tab.addEventListener('click', function () {
      activateAdminTab(tab, false);
    });
    tab.addEventListener('keydown', function (event) {
      let nextIndex = index;
      if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
        nextIndex = (index + 1) % adminTabs.length;
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
        nextIndex = (index - 1 + adminTabs.length) % adminTabs.length;
      } else if (event.key === 'Home') {
        nextIndex = 0;
      } else if (event.key === 'End') {
        nextIndex = adminTabs.length - 1;
      } else {
        return;
      }
      event.preventDefault();
      activateAdminTab(adminTabs[nextIndex], true);
    });
  });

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

  function showMessage(text, kind) {
    message.textContent = text;
    message.hidden = !text;
    message.classList.toggle('is-error', kind === 'error');
    message.classList.toggle('is-info', kind === 'info');
    message.classList.toggle('is-success', kind === 'success');
    message.setAttribute('role', kind === 'error' ? 'alert' : 'status');
  }

  function setFeedback(element, text, kind) {
    element.textContent = text;
    element.classList.toggle('is-error', kind === 'error');
    element.classList.toggle('is-info', kind === 'info');
    element.classList.toggle('is-success', kind === 'success');
  }

  function setStallFieldError(errorText) {
    const shouldShow = Boolean(errorText);
    newStallInput.classList.toggle('input-error', shouldShow);
    newStallInput.setAttribute('aria-invalid', String(shouldShow));
    newStallError.textContent = shouldShow ? errorText : '';
    newStallError.hidden = !shouldShow;
  }

  function focusStallFieldError(errorText) {
    setStallFieldError(errorText);
    showMessage('', '');
    newStallInput.focus();
    newStallInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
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
      finalizada: ['Finalizada', ''],
      pendiente_pago: ['Pendiente de pago', '']
    };
    return labels[status] || [status || 'Desconocido', ''];
  }

  function localDateKey(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) {
      return '';
    }
    return [
      date.getFullYear(),
      String(date.getMonth() + 1).padStart(2, '0'),
      String(date.getDate()).padStart(2, '0')
    ].join('-');
  }

  function includesSearchText(values, searchText) {
    if (!searchText) {
      return true;
    }
    return values.some(function (value) {
      return String(value || '').toLocaleLowerCase('es-MX').includes(searchText);
    });
  }

  function renderPagination(items, pageState, tbody, emptyText, columnCount, renderRow, prefix) {
    const pageCount = Math.max(1, Math.ceil(items.length / pageSize));
    pageState.current = Math.min(pageState.current, pageCount);
    const start = (pageState.current - 1) * pageSize;
    const pageItems = items.slice(start, start + pageSize);
    tbody.replaceChildren();
    if (pageItems.length === 0) {
      emptyRow(tbody, emptyText, columnCount);
    } else {
      pageItems.forEach(renderRow);
    }
    document.getElementById(`${prefix}-previous`).disabled = pageState.current <= 1;
    document.getElementById(`${prefix}-next`).disabled = pageState.current >= pageCount;
    document.getElementById(`${prefix}-page-info`).textContent =
      `Página ${pageState.current} de ${pageCount} (Total: ${items.length} registros)`;
  }

  function filteredOperations() {
    const searchText = document.getElementById('operations-search').value.trim().toLocaleLowerCase('es-MX');
    const dateFilter = document.getElementById('operations-date').value;
    return records.sesiones.filter(function (session) {
      return includesSearchText([session.placas, session.cajon, session.id_sesion], searchText) &&
        (!dateFilter || localDateKey(session.fecha_hora_inicio) === dateFilter);
    });
  }

  function filteredIncidents() {
    const searchText = document.getElementById('incidents-search').value.trim().toLocaleLowerCase('es-MX');
    const dateFilter = document.getElementById('incidents-date').value;
    return records.incidencias.filter(function (incident) {
      return includesSearchText([
        incident.placas,
        incident.cajon,
        incident.id_incidencia,
        incident.tipo,
        incident.type,
        incident.descripcion,
        incident.reportado_por,
        incident.inspector_asignado,
        incident.estado,
        incident.inspector
      ], searchText) && (!dateFilter || localDateKey(incident.fecha_hora) === dateFilter);
    });
  }

  function renderOperations() {
    const sessions = filteredOperations();
    renderPagination(sessions, operationsPage, operationsBody, 'No hay sesiones para estos filtros.', 7, function (session) {
      const row = document.createElement('tr');
      appendCell(row, `#${session.id_sesion}`);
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
    }, 'operations');
  }

  function renderIncidents() {
    const incidents = filteredIncidents();
    renderPagination(incidents, incidentsPage, incidentsBody, 'No hay incidencias para estos filtros.', 9, function (incident) {
      const row = document.createElement('tr');
      appendCell(row, `#${incident.id_incidencia}`);
      appendCell(row, incident.cajon);
      appendCell(row, incident.placas);
      appendCell(row, incident.type || incident.tipo);
      appendCell(row, incident.descripcion);
      appendCell(row, formatDate(incident.fecha_hora));
      appendCell(row, incident.reportado_por || incident.inspector);

      const assignedCell = document.createElement('td');
      if (incident.estado === 'resuelta') {
        assignedCell.textContent = incident.inspector_asignado || 'Inspector no disponible';
      } else {
        const select = document.createElement('select');
        select.className = 'incident-assignee-select';
        select.dataset.incidentAssignee = String(incident.id_incidencia);
        select.setAttribute('aria-label', `Asignar incidencia #${incident.id_incidencia} a un inspector`);
        const placeholder = document.createElement('option');
        placeholder.value = '';
        placeholder.textContent = 'Selecciona inspector';
        select.appendChild(placeholder);
        inspectors.filter(function (inspector) {
          return inspector.estado === 'activo';
        }).forEach(function (inspector) {
          const option = document.createElement('option');
          option.value = String(inspector.id_usuario);
          option.textContent = inspector.nombre;
          select.appendChild(option);
        });
        if (incident.id_inspector_asignado && inspectors.some(function (inspector) {
          return String(inspector.id_usuario) === String(incident.id_inspector_asignado) &&
            inspector.estado === 'activo';
        })) {
          select.value = String(incident.id_inspector_asignado);
        }
        select.disabled = inspectors.every(function (inspector) {
          return inspector.estado !== 'activo';
        });
        const assignButton = document.createElement('button');
        assignButton.type = 'button';
        assignButton.className = 'secondary incident-assign-button';
        assignButton.dataset.assignIncident = String(incident.id_incidencia);
        assignButton.textContent = 'Asignar';
        assignButton.disabled = select.disabled;
        assignedCell.append(select, assignButton);
      }
      row.appendChild(assignedCell);

      const stateCell = document.createElement('td');
      const badge = document.createElement('span');
      badge.className = `pill ${incident.estado === 'resuelta' ? 'active' : incident.estado === 'en_proceso' ? 'warning' : ''}`.trim();
      badge.textContent = incident.estado === 'resuelta'
        ? 'Resuelta / Atendida'
        : incident.estado === 'en_proceso'
          ? `En atención (${incident.inspector_asignado || 'Inspector'})`
          : 'Pendiente de asignar';
      stateCell.appendChild(badge);
      if (incident.estado === 'resuelta') {
        const resolution = document.createElement('small');
        resolution.className = 'incident-resolution-detail';
        resolution.textContent = [
          incident.resolucion_notas ? `Nota: ${incident.resolucion_notas}` : '',
          incident.fecha_resolucion ? `Atendida: ${formatDate(incident.fecha_resolucion)}` : ''
        ].filter(Boolean).join(' · ');
        stateCell.appendChild(resolution);
      }
      row.appendChild(stateCell);
      incidentsBody.appendChild(row);
    }, 'incidents');
  }

  function renderRecords(data) {
    const summary = data.resumen || {};
    document.getElementById('active-count').textContent = summary.sesiones_activas || 0;
    document.getElementById('income-total').textContent = formatCurrency(summary.ingresos_aprobados);
    document.getElementById('incident-count').textContent = summary.total_incidencias || 0;
    records.sesiones = data.sesiones || [];
    records.incidencias = data.incidencias || [];
    operationsPage.current = 1;
    incidentsPage.current = 1;
    renderOperations();
    renderIncidents();
  }

  async function loadRecords() {
    const data = await api.getAdminRecords();
    renderRecords(data);
  }

  async function loadIncidents() {
    records.incidencias = await api.getIncidents();
    document.getElementById('incident-count').textContent = records.incidencias.length;
    renderIncidents();
  }

  function setInspectorFieldError(input, errorText, showEmptyError) {
    const error = document.getElementById(`${input.id}-error`);
    const hasValue = Boolean(input.value.trim());
    const shouldShow = Boolean(errorText && (showEmptyError || hasValue || error.textContent));
    input.classList.toggle('input-error', shouldShow);
    input.setAttribute('aria-invalid', String(shouldShow));
    error.textContent = shouldShow ? errorText : '';
    error.hidden = !shouldShow;
    return !shouldShow;
  }

  function sanitizeNameInput(input) {
    input.value = input.value.replace(/[^A-Za-zÁÉÍÓÚáéíóúÑñÜü\s]/g, '');
  }

  function validateInspectorForm(showEmptyErrors) {
    const name = document.getElementById('inspector-name');
    const email = document.getElementById('inspector-email');
    const password = document.getElementById('inspector-password');
    const passwordConfirm = document.getElementById('inspector-password-confirm');
    const normalizedName = name.value.trim();
    const nameValid = personNamePattern.test(normalizedName) && normalizedName.length <= 100;
    const emailValid = email.value.trim().length <= 120 &&
      /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim());
    const emailError = !emailValid
      ? 'Ingresa un correo electrónico válido.'
      : (inspectorEmailIsDuplicate ? duplicateEmailMessage : '');
    const passwordValid = password.value.length >= 8 && password.value.length <= 128;
    const passwordsMatch = password.value === passwordConfirm.value;
    const confirmationProvided = passwordConfirm.value.length > 0;
    setInspectorFieldError(name, nameValid ? '' : 'El nombre solo debe contener letras y espacios.', showEmptyErrors);
    setInspectorFieldError(email, emailError, showEmptyErrors);
    setInspectorFieldError(password, passwordValid ? '' : 'La contraseña debe tener mínimo 8 caracteres.', showEmptyErrors);
    setInspectorFieldError(
      passwordConfirm,
      !confirmationProvided
        ? (showEmptyErrors ? 'Confirma tu contraseña.' : '')
        : (passwordsMatch ? '' : 'Las contraseñas no coinciden.'),
      showEmptyErrors
    );
    return nameValid && emailValid && passwordValid && confirmationProvided && passwordsMatch;
  }

  function clearInspectorFieldErrors() {
    inspectorEmailIsDuplicate = false;
    ['inspector-name', 'inspector-email', 'inspector-password', 'inspector-password-confirm'].forEach(function (id) {
      const input = document.getElementById(id);
      input.classList.remove('input-error');
      input.setAttribute('aria-invalid', 'false');
      const error = document.getElementById(`${id}-error`);
      error.textContent = '';
      error.hidden = true;
    });
  }

  function renderInspectors(inspectors) {
    inspectorsList.replaceChildren();
    if (inspectors.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'empty-state';
      empty.textContent = 'No hay inspectores registrados.';
      inspectorsList.appendChild(empty);
      return;
    }

    inspectors.forEach(function (inspector) {
      const item = document.createElement('li');
      item.className = 'inspector-list-item';
      const details = document.createElement('div');
      const name = document.createElement('strong');
      name.textContent = inspector.nombre;
      const email = document.createElement('span');
      email.textContent = inspector.correo;
      details.append(name, email);
      const status = document.createElement('small');
      status.textContent = inspector.estado === 'activo' ? 'Activo' : 'Inactivo';
      item.append(details, status);
      inspectorsList.appendChild(item);
    });
  }

  async function loadInspectors() {
    inspectors = await api.getAdminInspectors();
    renderInspectors(inspectors);
    renderIncidents();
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
        setFeedback(stallEditMessage, `QR listo con el código exacto: ${stall.codigo_qr || stall.identificador}`, 'info');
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
    setFeedback(stallEditMessage, '', '');
  });
  document.getElementById('print-qr-button').addEventListener('click', function () {
    if (selectedStall()) {
      window.print();
    }
  });

  newStallInput.addEventListener('input', function () {
    setStallFieldError('');
    if (message.textContent.includes(duplicateStallMessage)) {
      showMessage('', '');
    }
  });
  document.getElementById('stall-form').addEventListener('submit', async function (event) {
    event.preventDefault();
    const stallForm = event.currentTarget;
    const identifier = newStallInput.value.trim().toUpperCase();
    if (!identifier || identifier.length > newStallInput.maxLength) {
      focusStallFieldError('Ingresa un identificador válido de hasta 12 caracteres.');
      return;
    }
    const zoneId = stalls.length ? Number(stalls[0].id_zona) : 1;
    const submitButton = stallForm.querySelector('[type="submit"]');
    submitButton.disabled = true;
    showMessage('Agregando cajón…', 'info');

    try {
      const created = await api.createStall({
        id_zona: zoneId,
        identificador: identifier,
        codigo_qr: identifier
      });
      stallForm.reset();
      setStallFieldError('');
      await loadStalls(created.id_cajon);
      showMessage(`Cajón ${created.identificador} agregado.`, 'success');
    } catch (error) {
      if (error.message === duplicateStallMessage || /identificador|código qr/i.test(error.message)) {
        focusStallFieldError(error.message);
      } else {
        showMessage(`No se pudo agregar el cajón: ${error.message}`, 'error');
      }
    } finally {
      submitButton.disabled = false;
    }
  });

  stallEditForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    const stall = selectedStall();
    if (!stall) {
      setFeedback(stallEditMessage, 'Selecciona un cajón para editar.', 'error');
      return;
    }

    const submitButton = stallEditForm.querySelector('[type="submit"]');
    submitButton.disabled = true;
    setFeedback(stallEditMessage, 'Guardando cambios…', 'info');
    try {
      await api.updateStall(stall.id_cajon, {
        id_zona: Number(document.getElementById('edit-zone').value),
        identificador: document.getElementById('edit-identifier').value.trim().toUpperCase(),
        codigo_qr: document.getElementById('edit-qr-code').value.trim() || null,
        estado_actual: document.getElementById('edit-state-current').value,
        estado_registro: document.getElementById('edit-record-status').value
      });
      await loadStalls(stall.id_cajon);
      setFeedback(stallEditMessage, 'Cajón actualizado.', 'success');
      await loadRecords();
    } catch (error) {
      setFeedback(stallEditMessage, `No se pudieron guardar los cambios: ${error.message}`, 'error');
    } finally {
      submitButton.disabled = false;
    }
  });

  document.getElementById('rate-form').addEventListener('submit', function (event) {
    event.preventDefault();
    showMessage('La API disponible aún no incluye una ruta para modificar tarifas; no se guardaron cambios.', 'error');
  });

  ['inspector-name', 'inspector-email', 'inspector-password', 'inspector-password-confirm'].forEach(function (id) {
    document.getElementById(id).addEventListener('input', function () {
      if (id === 'inspector-email') {
        inspectorEmailIsDuplicate = false;
      }
      if (id === 'inspector-name') {
        sanitizeNameInput(document.getElementById(id));
      }
      validateInspectorForm(false);
      setFeedback(inspectorFormMessage, '', '');
    });
  });
  document.getElementById('inspector-password-confirm').addEventListener('blur', function () {
    validateInspectorForm(false);
  });
  inspectorForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (!validateInspectorForm(true)) {
      return;
    }

    const nameInput = document.getElementById('inspector-name');
    const emailInput = document.getElementById('inspector-email');
    const passwordInput = document.getElementById('inspector-password');
    const submitButton = inspectorForm.querySelector('[type="submit"]');
    submitButton.disabled = true;
    setFeedback(inspectorFormMessage, 'Creando cuenta de inspector…', 'info');
    try {
      const inspector = await api.createAdminInspector({
        nombre: nameInput.value.trim(),
        correo: emailInput.value.trim(),
        contrasena: passwordInput.value
      });
      inspectorForm.reset();
      clearInspectorFieldErrors();
      setFeedback(inspectorFormMessage, `Inspector ${inspector.nombre} registrado.`, 'success');
      try {
        await loadInspectors();
      } catch (error) {
        setFeedback(inspectorFormMessage, `Inspector registrado; no se pudo actualizar la lista: ${error.message}`, 'error');
      }
    } catch (error) {
      if (error.message === duplicateEmailMessage) {
        inspectorEmailIsDuplicate = true;
        setInspectorFieldError(emailInput, error.message, true);
      }
      setFeedback(inspectorFormMessage, error.message, 'error');
    } finally {
      submitButton.disabled = false;
    }
  });

  Promise.all([
    loadRecords().catch(function (error) {
      showMessage(`No se pudieron cargar los registros: ${error.message}`, 'error');
    }),
    loadIncidents().catch(function (error) {
      showMessage(`No se pudieron cargar las incidencias: ${error.message}`, 'error');
    }),
    loadStalls().catch(function (error) {
      showMessage(`No se pudieron cargar los cajones: ${error.message}`, 'error');
      stallSelect.disabled = true;
      fillEditForm(null);
    }),
    loadInspectors().catch(function (error) {
      setFeedback(inspectorFormMessage, `No se pudieron cargar los inspectores: ${error.message}`, 'error');
    })
  ]);

  document.getElementById('operations-search').addEventListener('input', function () {
    operationsPage.current = 1;
    renderOperations();
  });
  document.getElementById('operations-date').addEventListener('change', function () {
    operationsPage.current = 1;
    renderOperations();
  });
  document.getElementById('operations-clear-filters').addEventListener('click', function () {
    document.getElementById('operations-search').value = '';
    document.getElementById('operations-date').value = '';
    operationsPage.current = 1;
    renderOperations();
  });
  document.getElementById('incidents-search').addEventListener('input', function () {
    incidentsPage.current = 1;
    renderIncidents();
  });
  document.getElementById('incidents-date').addEventListener('change', function () {
    incidentsPage.current = 1;
    renderIncidents();
  });
  document.getElementById('incidents-clear-filters').addEventListener('click', function () {
    document.getElementById('incidents-search').value = '';
    document.getElementById('incidents-date').value = '';
    incidentsPage.current = 1;
    renderIncidents();
  });
  document.getElementById('operations-previous').addEventListener('click', function () {
    operationsPage.current -= 1;
    renderOperations();
  });
  document.getElementById('operations-next').addEventListener('click', function () {
    operationsPage.current += 1;
    renderOperations();
  });
  document.getElementById('incidents-previous').addEventListener('click', function () {
    incidentsPage.current -= 1;
    renderIncidents();
  });
  document.getElementById('incidents-next').addEventListener('click', function () {
    incidentsPage.current += 1;
    renderIncidents();
  });

  incidentsBody.addEventListener('click', async function (event) {
    const button = event.target.closest('[data-assign-incident]');
    if (!button) {
      return;
    }
    const row = button.closest('tr');
    const inspectorSelect = row.querySelector('[data-incident-assignee]');
    if (!inspectorSelect.value) {
      showMessage('Selecciona un inspector activo antes de asignar la incidencia.', 'error');
      inspectorSelect.focus();
      return;
    }

    button.disabled = true;
    try {
      await api.assignIncident(button.dataset.assignIncident, Number(inspectorSelect.value));
    } catch (error) {
      showMessage(`No se pudo asignar la incidencia: ${error.message}`, 'error');
      button.disabled = false;
      return;
    }

    showMessage(`Incidencia #${button.dataset.assignIncident} asignada a ${inspectorSelect.selectedOptions[0].textContent}.`, 'success');
    try {
      await loadIncidents();
    } catch (error) {
      showMessage(`Incidencia asignada, pero no se pudo actualizar la lista: ${error.message}`, 'error');
      button.disabled = false;
    }
  });

  incidentRefreshTimer = window.setInterval(function () {
    loadIncidents().catch(function (error) {
      showMessage(`No se pudieron actualizar las incidencias: ${error.message}`, 'error');
    });
  }, 15000);
  window.addEventListener('beforeunload', function () {
    window.clearInterval(incidentRefreshTimer);
  });
})();
