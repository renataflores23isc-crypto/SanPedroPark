(function () {
  const baseUrl = '/api';

  async function request(path, options) {
    const response = await fetch(`${baseUrl}${path}`, options || {});
    let payload = null;

    try {
      payload = await response.json();
    } catch (error) {
      if (response.ok) {
        throw new Error('La API devolvió una respuesta JSON no válida.');
      }
    }

    if (!response.ok) {
      const error = new Error(payload && payload.error ? payload.error : `Error HTTP ${response.status}`);
      error.status = response.status;
      throw error;
    }

    return payload;
  }

  function post(path, data) {
    return request(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
  }

  function put(path, data) {
    return request(path, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
  }

  function patch(path, data) {
    return request(path, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(data)
    });
  }

  window.SanPedroApi = {
    login: function (data) {
      return post('/auth/login', data);
    },
    registerDriver: function (data) {
      return post('/auth/registro', data);
    },
    logout: function () {
      return post('/auth/logout', {});
    },
    getStalls: function (includeInactive) {
      return request(`/cajones${includeInactive ? '?incluir_inactivos=true' : ''}`);
    },
    getInspectorSessions: function () {
      return request('/inspector/sesiones');
    },
    getAdminRecords: function () {
      return request('/admin/registros');
    },
    getIncidents: function () {
      return request('/incidencias');
    },
    getInspectorIncidents: function () {
      return request('/inspector/incidencias');
    },
    assignIncident: function (id, inspectorId) {
      return patch(`/incidencias/${encodeURIComponent(id)}/asignar`, {
        id_inspector_asignado: inspectorId
      });
    },
    resolveIncident: function (id, resolutionNotes) {
      return patch(`/incidencias/${encodeURIComponent(id)}/resolver`, {
        resolucion_notas: resolutionNotes
      });
    },
    getAdminInspectors: function () {
      return request('/admin/inspectores');
    },
    createAdminInspector: function (data) {
      return post('/admin/inspectores', data);
    },
    createSession: function (data) {
      return post('/sesiones', data);
    },
    confirmSessionPayment: function (id, guestFinalizationToken) {
      return post(`/sesiones/${encodeURIComponent(id)}/confirmar-pago`, {
        guest_finalization_token: guestFinalizationToken
      });
    },
    finalizeSession: function (id, guestFinalizationToken) {
      return put(`/sesiones/${encodeURIComponent(id)}/finalizar`, {
        guest_finalization_token: guestFinalizationToken
      });
    },
    getUserVehicles: function (id) {
      return request(`/vehiculos/usuario/${encodeURIComponent(id)}`);
    },
    getUserSessions: function (id) {
      return request(`/sesiones/usuario/${encodeURIComponent(id)}`);
    },
    getSession: function (id, guestFinalizationToken) {
      return request(`/sesiones/${encodeURIComponent(id)}`, guestFinalizationToken
        ? { headers: { 'X-Guest-Finalization-Token': guestFinalizationToken } }
        : undefined);
    },
    cancelPendingSession: function (id, guestFinalizationToken) {
      return post(`/sesiones/${encodeURIComponent(id)}/cancelar-pendiente`, {
        guest_finalization_token: guestFinalizationToken
      });
    },
    quoteSessionExtension: function (id, durationMinutes) {
      return post(`/sesiones/${encodeURIComponent(id)}/extender/cotizar`, {
        duracion_minutos: durationMinutes
      });
    },
    createExtensionPayment: function (id, durationMinutes, paymentMethod) {
      return post(`/sesiones/${encodeURIComponent(id)}/extender`, {
        duracion_minutos: durationMinutes,
        metodo_pago: paymentMethod
      });
    },
    confirmExtensionPayment: function (id, paymentId) {
      return post(`/sesiones/${encodeURIComponent(id)}/extender/confirmar-pago`, {
        id_pago: paymentId
      });
    },
    createIncident: function (data) {
      return post('/incidencias', data);
    },
    createStall: function (data) {
      return post('/cajones', data);
    },
    updateStall: function (id, data) {
      return put(`/cajones/${encodeURIComponent(id)}`, data);
    }
  };
})();
