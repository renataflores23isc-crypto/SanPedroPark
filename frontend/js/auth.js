(function () {
  const storageKey = 'sanPedroParkUser';
  const promptRoleKey = 'sanPedroParkRequiredRole';
  const validRoles = ['conductor', 'inspector', 'administrador'];

  function normalizeRole(role) {
    const value = String(role || '').toLowerCase();
    return value === 'admin' ? 'administrador' : value;
  }

  function readStoredUser() {
    try {
      const user = JSON.parse(localStorage.getItem(storageKey) || 'null');
      const role = normalizeRole(user && user.rol);
      const id = Number(user && user.id);
      if (
        !user ||
        !Number.isInteger(id) ||
        id < 1 ||
        !user.nombre ||
        !validRoles.includes(role)
      ) {
        localStorage.removeItem(storageKey);
        return null;
      }

      return {
        id: id,
        nombre: String(user.nombre),
        correo: String(user.correo || ''),
        rol: role,
        placa: user.placa ? String(user.placa) : null
      };
    } catch (error) {
      localStorage.removeItem(storageKey);
      return null;
    }
  }

  let currentUser = readStoredUser();
  const pathname = window.location.pathname.toLowerCase();
  let requiredPageRole = null;
  if (pathname.endsWith('/inspector.html')) {
    requiredPageRole = 'inspector';
  } else if (
    pathname.endsWith('/administrador.html') ||
    pathname.endsWith('/administradorcorreccion.html')
  ) {
    requiredPageRole = 'administrador';
  }

  if (requiredPageRole && (!currentUser || currentUser.rol !== requiredPageRole)) {
    sessionStorage.setItem(promptRoleKey, requiredPageRole);
    window.location.replace('/conductorCorreccion.html');
    return;
  }

  window.SanPedroAuth = {
    getSession: function () {
      return currentUser;
    },
    normalizeRole: normalizeRole,
    hasRole: function (role) {
      return Boolean(currentUser && currentUser.rol === normalizeRole(role));
    }
  };

  function initializeAuth() {
    const api = window.SanPedroApi;
    const controls = document.getElementById('auth-controls');
    if (!api || !controls) {
      console.error('No se pudo inicializar la autenticación: faltan la API o el contenedor de acceso.');
      return;
    }

    document.body.insertAdjacentHTML('beforeend', `
      <div class="auth-modal" id="auth-modal" role="presentation" hidden>
        <section class="auth-dialog" role="dialog" aria-modal="true" aria-labelledby="auth-title" aria-describedby="auth-description">
          <header class="auth-dialog-heading">
            <div>
              <p class="eyebrow">San Pedro Park</p>
              <h2 id="auth-title">Acceso a tu cuenta</h2>
            </div>
            <button type="button" class="auth-close secondary" id="auth-close" aria-label="Cerrar acceso">×</button>
          </header>
          <p id="auth-description" class="muted">Inicia sesión o crea una cuenta de conductor.</p>
          <div class="auth-tabs" role="tablist" aria-label="Opciones de acceso">
            <button type="button" role="tab" id="auth-login-tab" aria-controls="auth-login-form" aria-selected="true" data-auth-tab="login">Iniciar sesión</button>
            <button type="button" role="tab" id="auth-register-tab" aria-controls="auth-register-form" aria-selected="false" data-auth-tab="register">Registrarme como Conductor</button>
          </div>
          <form id="auth-login-form" class="auth-form">
            <div class="field">
              <label for="auth-login-role">Tipo de cuenta</label>
              <select id="auth-login-role" name="rol" required>
                <option value="conductor">Conductor</option>
                <option value="inspector">Inspector</option>
                <option value="administrador">Administrador</option>
              </select>
            </div>
            <div class="field">
              <label for="auth-login-email">Correo</label>
              <input id="auth-login-email" name="correo" type="email" autocomplete="username" maxlength="120" required>
            </div>
            <div class="field">
              <label for="auth-login-password">Contraseña</label>
              <input id="auth-login-password" name="contrasena" type="password" autocomplete="current-password" required>
            </div>
            <p class="auth-message" id="auth-login-message" role="status" aria-live="polite"></p>
            <button type="submit">Iniciar sesión</button>
          </form>
          <form id="auth-register-form" class="auth-form" hidden>
            <div class="field">
              <label for="auth-register-name">Nombre</label>
              <input id="auth-register-name" name="nombre" autocomplete="name" maxlength="100" required>
            </div>
            <div class="field">
              <label for="auth-register-email">Correo</label>
              <input id="auth-register-email" name="correo" type="email" autocomplete="email" maxlength="120" required>
            </div>
            <div class="field">
              <label for="auth-register-password">Contraseña (mínimo 8 caracteres)</label>
              <input id="auth-register-password" name="contrasena" type="password" autocomplete="new-password" minlength="8" maxlength="128" required>
            </div>
            <div class="field">
              <label for="auth-register-plate">Placa (opcional)</label>
              <input id="auth-register-plate" name="placa" maxlength="15" autocomplete="off">
            </div>
            <p class="auth-message" id="auth-register-message" role="status" aria-live="polite"></p>
            <button type="submit">Crear cuenta de conductor</button>
          </form>
        </section>
      </div>
    `);

    const modal = document.getElementById('auth-modal');
    const loginForm = document.getElementById('auth-login-form');
    const registerForm = document.getElementById('auth-register-form');
    const loginRole = document.getElementById('auth-login-role');
    const loginMessage = document.getElementById('auth-login-message');
    const registerMessage = document.getElementById('auth-register-message');
    const loginTab = document.getElementById('auth-login-tab');
    const registerTab = document.getElementById('auth-register-tab');
    let lastFocusedElement = null;

    function renderNavigation() {
      document.querySelectorAll('[data-auth-role]').forEach(function (link) {
        link.hidden = !currentUser || currentUser.rol !== normalizeRole(link.dataset.authRole);
      });

      controls.replaceChildren();
      if (currentUser) {
        const name = document.createElement('span');
        name.className = 'auth-user-name';
        name.textContent = currentUser.nombre;
        const logoutButton = document.createElement('button');
        logoutButton.type = 'button';
        logoutButton.className = 'auth-logout-button secondary';
        logoutButton.textContent = 'Cerrar sesión';
        logoutButton.addEventListener('click', async function () {
          logoutButton.disabled = true;
          try {
            await api.logout();
          } catch (error) {
            console.error('No se pudo invalidar la cookie de autenticación.', error);
          } finally {
            localStorage.removeItem(storageKey);
            currentUser = null;
            renderNavigation();
            if (requiredPageRole) {
              window.location.replace('/conductorCorreccion.html');
            }
          }
        });
        controls.append(name, logoutButton);
      } else {
        const openButton = document.createElement('button');
        openButton.type = 'button';
        openButton.className = 'auth-open-button';
        openButton.textContent = 'Iniciar sesión / Registrarse';
        openButton.addEventListener('click', function () {
          openModal();
        });
        controls.appendChild(openButton);
      }
    }

    function fillDriverPlate() {
      const plateInput = document.getElementById('plates');
      if (
        currentUser &&
        currentUser.rol === 'conductor' &&
        currentUser.placa &&
        plateInput &&
        !plateInput.value.trim()
      ) {
        plateInput.value = currentUser.placa;
      }
    }

    function switchTab(tab) {
      const showLogin = tab === 'login';
      loginForm.hidden = !showLogin;
      registerForm.hidden = showLogin;
      loginTab.setAttribute('aria-selected', String(showLogin));
      registerTab.setAttribute('aria-selected', String(!showLogin));
      (showLogin ? loginMessage : registerMessage).textContent = '';
    }

    function openModal(role) {
      lastFocusedElement = document.activeElement;
      switchTab('login');
      loginRole.value = role ? normalizeRole(role) : 'conductor';
      modal.hidden = false;
      document.body.classList.add('auth-modal-open');
      document.getElementById('auth-login-email').focus();
    }

    function closeModal() {
      modal.hidden = true;
      document.body.classList.remove('auth-modal-open');
      if (lastFocusedElement && typeof lastFocusedElement.focus === 'function') {
        lastFocusedElement.focus();
      }
    }

    function saveUser(user) {
      currentUser = {
        id: Number(user.id),
        nombre: String(user.nombre),
        correo: String(user.correo || ''),
        rol: normalizeRole(user.rol),
        placa: user.placa ? String(user.placa) : null
      };
      localStorage.setItem(storageKey, JSON.stringify(currentUser));
      renderNavigation();
      fillDriverPlate();
    }

    loginTab.addEventListener('click', function () {
      switchTab('login');
    });
    registerTab.addEventListener('click', function () {
      switchTab('register');
    });
    document.getElementById('auth-close').addEventListener('click', closeModal);
    modal.addEventListener('click', function (event) {
      if (event.target === modal) {
        closeModal();
      }
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && !modal.hidden) {
        closeModal();
      }
    });

    loginForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      const submitButton = loginForm.querySelector('[type="submit"]');
      submitButton.disabled = true;
      loginMessage.textContent = 'Validando credenciales…';
      try {
        const user = await api.login({
          correo: document.getElementById('auth-login-email').value.trim(),
          contrasena: document.getElementById('auth-login-password').value
        });
        const selectedRole = normalizeRole(loginRole.value);
        if (normalizeRole(user.rol) !== selectedRole) {
          loginMessage.textContent = 'Las credenciales no corresponden al tipo de cuenta seleccionado.';
          return;
        }

        saveUser(user);
        closeModal();
        if (currentUser.rol === 'inspector') {
          window.location.assign('/inspector.html');
        } else if (currentUser.rol === 'administrador') {
          window.location.assign('/administrador.html');
        }
      } catch (error) {
        loginMessage.textContent = error.message;
      } finally {
        submitButton.disabled = false;
      }
    });

    registerForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      const submitButton = registerForm.querySelector('[type="submit"]');
      submitButton.disabled = true;
      registerMessage.textContent = 'Creando cuenta…';
      const plate = document.getElementById('auth-register-plate').value.trim();
      try {
        const user = await api.registerDriver({
          nombre: document.getElementById('auth-register-name').value.trim(),
          correo: document.getElementById('auth-register-email').value.trim(),
          contrasena: document.getElementById('auth-register-password').value,
          placa: plate || undefined
        });
        saveUser(user);
        closeModal();
      } catch (error) {
        registerMessage.textContent = error.message;
      } finally {
        submitButton.disabled = false;
      }
    });

    renderNavigation();
    fillDriverPlate();

    const requiredRole = sessionStorage.getItem(promptRoleKey);
    if (requiredRole) {
      sessionStorage.removeItem(promptRoleKey);
      openModal(requiredRole);
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeAuth, { once: true });
  } else {
    initializeAuth();
  }
})();
