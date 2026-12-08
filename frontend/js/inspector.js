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
  const assignedIncidentsList = document.getElementById('assigned-incidents-list');
  const resolvedIncidentsList = document.getElementById('resolved-incidents-list');
  const assignedIncidentsMessage = document.getElementById('assigned-incidents-message');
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
  let incidentRefreshTimer = null;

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

  function setAssignedIncidentsMessage(text, kind) {
    assignedIncidentsMessage.textContent = text;
    assignedIncidentsMessage.classList.toggle('is-error', kind === 'error');
    assignedIncidentsMessage.classList.toggle('is-info', kind === 'info');
    assignedIncidentsMessage.classList.toggle('is-success', kind === 'success');
  }

  function incidentTypeLabel(type) {
    const labels = {
      tiempo_vencido: 'Tiempo vencido',
      ocupacion_sin_pago: 'Estacionamiento sin pago',
      otro: 'Obstrucción'
    };
    return labels[type] || type || 'Incidencia';
  }

  function renderAssignedIncidents(incidents) {
    const assigned = incidents.filter(function (incident) {
      return incident.estado === 'en_proceso';
    });
    const resolved = incidents.filter(function (incident) {
      return incident.estado === 'resuelta';
    });
    document.getElementById('assigned-incidents-count').textContent = assigned.length;
    assignedIncidentsList.replaceChildren();
    resolvedIncidentsList.replaceChildren();

    if (assigned.length === 0) {
      appendEmptyState(assignedIncidentsList, 'No tienes incidencias pendientes de atención.');
    } else {
      assigned.forEach(function (incident) {
        const card = document.createElement('article');
        card.className = 'assigned-incident-card';
        card.dataset.incidentCard = String(incident.id_incidencia);
        const heading = document.createElement('div');
        heading.className = 'assigned-incident-heading';
        const title = document.createElement('h4');
        title.textContent = `Cajón ${incident.cajon || incident.id_cajon} · ${incidentTypeLabel(incident.tipo)}`;
        const folio = document.createElement('span');
        folio.className = 'pill warning';
        folio.textContent = `#${incident.id_incidencia}`;
        heading.append(title, folio);
        const description = document.createElement('p');
        description.className = 'assigned-incident-description';
        description.textContent = incident.descripcion || 'Sin descripción adicional.';
        const reporter = document.createElement('p');
        reporter.className = 'assigned-incident-meta';
        reporter.textContent = `Reportada por: ${incident.reportado_por || 'Inspector no disponible'} · ${formatDate(incident.fecha_hora)}`;
        const label = document.createElement('label');
        label.htmlFor = `resolution-notes-${incident.id_incidencia}`;
        label.textContent = 'Observación de resolución (opcional)';
        const notes = document.createElement('textarea');
        notes.id = label.htmlFor;
        notes.rows = 2;
        notes.maxLength = 500;
        notes.dataset.resolutionNotes = '';
        notes.placeholder = 'Describe brevemente la atención realizada';
        const resolveButton = document.createElement('button');
        resolveButton.type = 'button';
        resolveButton.dataset.resolveIncident = String(incident.id_incidencia);
        resolveButton.textContent = 'Marcar como atendida / Liberar';
        card.append(heading, description, reporter, label, notes, resolveButton);
        assignedIncidentsList.appendChild(card);
      });
    }

    if (resolved.length === 0) {
      appendEmptyState(resolvedIncidentsList, 'Todavía no tienes incidencias resueltas.');
    } else {
      resolved.slice(0, 10).forEach(function (incident) {
        const item = document.createElement('article');
        item.className = 'resolved-incident-item';
        const title = document.createElement('strong');
        title.textContent = `Cajón ${incident.cajon || incident.id_cajon} · ${incidentTypeLabel(incident.tipo)}`;
        const details = document.createElement('span');
        details.textContent = [
          `#${incident.id_incidencia}`,
          incident.resolucion_notas ? `Nota: ${incident.resolucion_notas}` : 'Sin observación',
          `Resuelta: ${formatDate(incident.fecha_resolucion)}`
        ].join(' · ');
        item.append(title, details);
        resolvedIncidentsList.appendChild(item);
      });
    }
  }

  async function loadAssignedIncidents() {
    try {
      const incidents = await api.getInspectorIncidents();
      renderAssignedIncidents(incidents);
      setAssignedIncidentsMessage('', '');
      return true;
    } catch (error) {
      setAssignedIncidentsMessage(`No se pudieron cargar las incidencias asignadas: ${error.message}`, 'error');
      return false;
    }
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

  assignedIncidentsList.addEventListener('click', async function (event) {
    const button = event.target.closest('[data-resolve-incident]');
    if (!button) {
      return;
    }
    const card = button.closest('[data-incident-card]');
    const notes = card.querySelector('[data-resolution-notes]').value.trim();
    if (notes.length > 500) {
      setAssignedIncidentsMessage('La observación no debe exceder 500 caracteres.', 'error');
      return;
    }

    button.disabled = true;
    setAssignedIncidentsMessage('Guardando resolución…', 'info');
    try {
      await api.resolveIncident(button.dataset.resolveIncident, notes);
      if (await loadAssignedIncidents()) {
        setAssignedIncidentsMessage(`Incidencia #${button.dataset.resolveIncident} marcada como atendida.`, 'success');
      }
    } catch (error) {
      setAssignedIncidentsMessage(`No se pudo resolver la incidencia: ${error.message}`, 'error');
      button.disabled = false;
    }
  });

  loadSessions(true);
  loadAssignedIncidents();
  refreshTimer = window.setInterval(function () {
    loadSessions(true);
  }, 30000);
  incidentRefreshTimer = window.setInterval(function () {
    loadAssignedIncidents();
  }, 30000);

  window.addEventListener('beforeunload', function () {
    window.clearInterval(refreshTimer);
    window.clearInterval(incidentRefreshTimer);
  });
})();
