(function () {
  const auth = window.SanPedroAuth;
  const inspector = auth && auth.getSession();
  if (!inspector || !auth.hasRole('inspector')) {
    return;
  }

  const api = window.SanPedroApi;
  const stallGrid = document.getElementById('stall-grid');
  const incidentStall = document.getElementById('incident-stall');
  const incidentForm = document.getElementById('incident-form');
  const incidentMessage = document.getElementById('incident-message');
  const statusLabels = {
    disponible: { label: 'Disponible', className: 'available', counter: 'available' },
    activo: { label: 'Activo', className: 'active', counter: 'active' },
    pendiente_pago: { label: 'Pago pendiente', className: 'pending', counter: 'pending' },
    por_vencer: { label: 'Por vencer', className: 'warning', counter: 'warning' },
    vencido: { label: 'Vencido', className: 'expired', counter: 'expired' }
  };
  const incidentTypes = {
    'Tiempo vencido': 'tiempo_vencido',
    'Estacionamiento sin pago': 'ocupacion_sin_pago',
    'Obstrucción': 'otro'
  };
  let sessions = [];
  let refreshTimer = null;

  function setIncidentMessage(text, kind) {
    incidentMessage.textContent = text;
    incidentMessage.classList.toggle('is-error', kind === 'error');
    incidentMessage.classList.toggle('is-info', kind === 'info');
    incidentMessage.classList.toggle('is-success', kind === 'success');
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? '—' : date.toLocaleString('es-MX');
  }

  function remainingText(minutes) {
    const value = Number(minutes);
    if (!Number.isFinite(value)) {
      return '—';
    }
    if (value <= 0) {
      return 'Tiempo vencido';
    }
    if (value < 60) {
      return `${value} min restantes`;
    }
    return `${Math.floor(value / 60)} h ${value % 60} min restantes`;
  }

  function appendEmptyState(parent, text, isError) {
    const empty = document.createElement('p');
    empty.className = 'empty-state';
    if (isError) {
      empty.classList.add('is-error');
    }
    empty.textContent = text;
    parent.appendChild(empty);
  }

  function populateIncidentStalls() {
    const previousValue = incidentStall.value;
    incidentStall.replaceChildren();
    sessions.forEach(function (session) {
      const option = document.createElement('option');
      option.value = String(session.id_cajon);
      option.textContent = session.identificador;
      incidentStall.appendChild(option);
    });
    if (sessions.some(function (session) {
      return String(session.id_cajon) === previousValue;
    })) {
      incidentStall.value = previousValue;
    }
  }

  function showDetails(session) {
    const details = document.getElementById('stall-detail');
    const state = statusLabels[session.estado_operativo] || statusLabels.disponible;
    document.getElementById('detail-stall').textContent = session.identificador;
    document.getElementById('detail-status').textContent = state.label;
    document.getElementById('detail-plates').textContent = session.placas || 'Sin vehículo';
    document.getElementById('detail-model').textContent =
      [session.marca, session.modelo, session.tipo_vehiculo].filter(Boolean).join(' ') || '—';
    document.getElementById('detail-hours').textContent = session.id_sesion
      ? `${formatDate(session.fecha_hora_inicio)} – ${formatDate(session.fecha_hora_vencimiento)} · ${remainingText(session.minutos_restantes)}`
      : 'Sin sesión vigente';
    details.hidden = false;
  }

  function renderSessions() {
    const counts = { available: 0, active: 0, pending: 0, warning: 0, expired: 0 };
    stallGrid.replaceChildren();

    sessions.forEach(function (session) {
      const state = statusLabels[session.estado_operativo] || statusLabels.disponible;
      counts[state.counter] += 1;

      const stall = document.createElement('button');
      stall.type = 'button';
      stall.className = `stall ${state.className}`;
      stall.dataset.stallId = String(session.id_cajon);

      const identifier = document.createElement('span');
      identifier.className = 'stall-id';
      identifier.textContent = session.identificador;
      const badge = document.createElement('span');
      badge.className = 'stall-state';
      badge.textContent = state.label;
      const plates = document.createElement('span');
      plates.className = 'stall-plate';
      plates.textContent = session.placas || 'LIBRE';
      const time = document.createElement('span');
      time.textContent = session.id_sesion ? remainingText(session.minutos_restantes) : 'Sin sesión';
      stall.append(identifier, badge, plates, time);
      stall.addEventListener('click', function () {
        showDetails(session);
      });
      stallGrid.appendChild(stall);
    });

    if (sessions.length === 0) {
      appendEmptyState(stallGrid, 'No hay cajones activos para mostrar.');
    }

    document.getElementById('count-available').textContent = counts.available;
    document.getElementById('count-active').textContent = counts.active;
    document.getElementById('count-pending').textContent = counts.pending;
    document.getElementById('count-warning').textContent = counts.warning;
    document.getElementById('count-expired').textContent = counts.expired;
    populateIncidentStalls();
  }

  async function loadSessions(showError) {
    try {
      sessions = await api.getInspectorSessions();
      renderSessions();
      if (showError) {
        setIncidentMessage('', '');
      }
    } catch (error) {
      setIncidentMessage(`No se pudo actualizar el monitoreo: ${error.message}`, 'error');
      if (sessions.length === 0) {
        stallGrid.replaceChildren();
        appendEmptyState(stallGrid, 'No fue posible cargar los cajones.', true);
      }
    }
  }

  incidentForm.addEventListener('submit', async function (event) {
    event.preventDefault();
    const stallId = Number(incidentStall.value);
    const selectedType = document.getElementById('incident-type').value;
    const submitButton = incidentForm.querySelector('[type="submit"]');

    if (!stallId) {
      setIncidentMessage('Selecciona un cajón para registrar la incidencia.', 'error');
      return;
    }

    submitButton.disabled = true;
    setIncidentMessage('Guardando incidencia…', 'info');
    try {
      const incident = await api.createIncident({
        id_cajon: stallId,
        id_inspector: inspector.id,
        tipo: incidentTypes[selectedType],
        descripcion: document.getElementById('incident-notes').value.trim() || null
      });
      setIncidentMessage(`Incidencia #${incident.id_incidencia} registrada.`, 'success');
      document.getElementById('incident-notes').value = '';
      await loadSessions(false);
    } catch (error) {
      setIncidentMessage(`No se pudo registrar: ${error.message}`, 'error');
    } finally {
      submitButton.disabled = false;
    }
  });

  loadSessions(true);
  refreshTimer = window.setInterval(function () {
    loadSessions(true);
  }, 30000);

  window.addEventListener('beforeunload', function () {
    window.clearInterval(refreshTimer);
  });
})();
