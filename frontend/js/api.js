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
      throw new Error(payload && payload.error ? payload.error : `Error HTTP ${response.status}`);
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
    createSession: function (data) {
      return post('/sesiones', data);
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
