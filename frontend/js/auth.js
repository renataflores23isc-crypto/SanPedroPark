(function () {
  const storageKey = 'sanPedroParkUser';
  const validRoles = ['conductor', 'inspector', 'administrador'];

  function setAuthMessage(element, text, kind) {
    element.textContent = text;
    element.classList.toggle('is-error', kind === 'error');
    element.classList.toggle('is-info', kind === 'info');
    element.classList.toggle('is-success', kind === 'success');
  }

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
    pathname.endsWith('/administrador.html')
  ) {
    requiredPageRole = 'administrador';
  }

  if (requiredPageRole && (!currentUser || currentUser.rol !== requiredPageRole)) {
    sessionStorage.setItem('sanPedroParkLoginRequired', 'true');
    window.location.replace('/conductor.html');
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
              <label for="auth-login-email">Correo</label>
              <input id="auth-login-email" name="correo" type="email" autocomplete="username" maxlength="120" required>
            </div>
            <div class="field">
              <label for="auth-login-password">Contraseña</label>
              <div class="auth-password-control">
                <input id="auth-login-password" name="contrasena" type="password" autocomplete="current-password" required>
                <button type="button" class="auth-password-toggle" data-password-toggle="auth-login-password" aria-label="Mostrar contraseña" aria-pressed="false">Mostrar</button>
              </div>
            </div>
            <p class="auth-message" id="auth-login-message" role="status" aria-live="polite"></p>
            <button type="submit">Iniciar sesión</button>
          </form>
          <form id="auth-register-form" class="auth-form" novalidate hidden>
            <div class="field">
              <label for="auth-register-name">Nombre</label>
              <input id="auth-register-name" name="nombre" autocomplete="name" maxlength="100" required aria-describedby="auth-register-name-error">
              <span class="error-message" id="auth-register-name-error" role="alert" hidden></span>
            </div>
            <div class="field">
              <label for="auth-register-email">Correo</label>
              <input id="auth-register-email" name="correo" type="email" autocomplete="email" maxlength="120" required aria-describedby="auth-register-email-error">
              <span class="error-message" id="auth-register-email-error" role="alert" hidden></span>
            </div>
            <div class="field">
              <label for="auth-register-password">Contraseña (mínimo 8 caracteres)</label>
              <div class="auth-password-control">
                <input id="auth-register-password" name="contrasena" type="password" autocomplete="new-password" minlength="8" maxlength="128" required aria-describedby="auth-register-password-error">
                <button type="button" class="auth-password-toggle" data-password-toggle="auth-register-password" aria-label="Mostrar contraseña" aria-pressed="false">Mostrar</button>
              </div>
              <span class="error-message" id="auth-register-password-error" role="alert" hidden></span>
            </div>
            <div class="field">
              <label for="auth-register-password-confirm">Confirmar contraseña</label>
              <div class="auth-password-control">
                <input id="auth-register-password-confirm" name="contrasena_confirmacion" type="password" autocomplete="new-password" maxlength="128" required aria-describedby="auth-register-password-confirm-error">
                <button type="button" class="auth-password-toggle" data-password-toggle="auth-register-password-confirm" aria-label="Mostrar contraseña" aria-pressed="false">Mostrar</button>
              </div>
              <span class="error-message" id="auth-register-password-confirm-error" role="alert" hidden></span>
            </div>
            <div class="field">
              <label for="auth-register-plate">Placa (opcional)</label>
              <input id="auth-register-plate" name="placa" maxlength="10" autocomplete="off" placeholder="Ej. ABC-123-A" aria-describedby="auth-register-plate-error">
              <span class="error-message" id="auth-register-plate-error" role="alert" hidden></span>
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
    const loginMessage = document.getElementById('auth-login-message');
    const registerMessage = document.getElementById('auth-register-message');
    const registerNameInput = document.getElementById('auth-register-name');
    const registerNameError = document.getElementById('auth-register-name-error');
    const registerEmailInput = document.getElementById('auth-register-email');
    const registerEmailError = document.getElementById('auth-register-email-error');
    const registerPasswordInput = document.getElementById('auth-register-password');
    const registerPasswordError = document.getElementById('auth-register-password-error');
    const registerPasswordConfirmInput = document.getElementById('auth-register-password-confirm');
    const registerPasswordConfirmError = document.getElementById('auth-register-password-confirm-error');
    const registerPlateInput = document.getElementById('auth-register-plate');
    const registerPlateError = document.getElementById('auth-register-plate-error');
    const duplicateEmailMessage = 'Este correo electrónico ya está registrado. Usa uno diferente.';
    const platePattern = /^(?:[A-Z]{3}-?\d{3}-?[A-Z]|[A-Z]{2}-?\d{4}-?[A-Z]|[A-Z]-?\d{3}-?[A-Z]{2})$/;
    const personNamePattern = /^[A-Za-zÁÉÍÓÚáéíóúÑñÜü\s]+$/;
    const loginTab = document.getElementById('auth-login-tab');
    const registerTab = document.getElementById('auth-register-tab');
    let lastFocusedElement = null;
    let registerEmailIsDuplicate = false;

    function setAuthFieldError(input, errorElement, errorText, showEmptyError) {
      const shouldShow = Boolean(errorText && (
        showEmptyError || input.value.length > 0 || errorElement.textContent
      ));
      input.classList.toggle('input-error', shouldShow);
      input.setAttribute('aria-invalid', String(shouldShow));
      errorElement.textContent = shouldShow ? errorText : '';
      errorElement.hidden = !shouldShow;
      return !shouldShow;
    }

    function sanitizeNameInput(input) {
      input.value = input.value.replace(/[^A-Za-zÁÉÍÓÚáéíóúÑñÜü\s]/g, '');
    }

    function validateRegistrationForm(showEmptyErrors) {
      const name = registerNameInput.value.trim();
      const nameValid = personNamePattern.test(name) && name.length <= 100;
      const emailValid = registerEmailInput.value.trim().length <= 120 &&
        /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(registerEmailInput.value.trim());
      const passwordValid = registerPasswordInput.value.length >= 8 &&
        registerPasswordInput.value.length <= 128;
      const passwordsMatch = registerPasswordInput.value === registerPasswordConfirmInput.value;
      const confirmationProvided = registerPasswordConfirmInput.value.length > 0;
      const emailError = !emailValid
        ? 'Ingresa un correo electrónico válido.'
        : (registerEmailIsDuplicate ? duplicateEmailMessage : '');
      setAuthFieldError(
        registerNameInput,
        registerNameError,
        nameValid ? '' : 'El nombre solo debe contener letras y espacios.',
        showEmptyErrors
      );
      setAuthFieldError(
        registerEmailInput,
        registerEmailError,
        emailError,
        showEmptyErrors
      );
      setAuthFieldError(
        registerPasswordInput,
        registerPasswordError,
        passwordValid ? '' : 'La contraseña debe tener mínimo 8 caracteres.',
        showEmptyErrors
      );
      setAuthFieldError(
        registerPasswordConfirmInput,
        registerPasswordConfirmError,
        !confirmationProvided
          ? (showEmptyErrors ? 'Confirma tu contraseña.' : '')
          : (passwordsMatch ? '' : 'Las contraseñas no coinciden.'),
        showEmptyErrors
      );
      return nameValid && emailValid && passwordValid && confirmationProvided && passwordsMatch;
    }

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
              window.location.replace('/conductor.html');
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
      window.dispatchEvent(new CustomEvent('sanpedropark:auth-change', { detail: currentUser }));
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
      setAuthMessage(showLogin ? loginMessage : registerMessage, '', '');
    }

    function openModal() {
      lastFocusedElement = document.activeElement;
      switchTab('login');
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
    document.querySelectorAll('[data-password-toggle]').forEach(function (button) {
      button.addEventListener('click', function () {
        const input = document.getElementById(button.dataset.passwordToggle);
        const showPassword = input.type === 'password';
        input.type = showPassword ? 'text' : 'password';
        button.textContent = showPassword ? 'Ocultar' : 'Mostrar';
        button.setAttribute('aria-label', showPassword ? 'Ocultar contraseña' : 'Mostrar contraseña');
        button.setAttribute('aria-pressed', String(showPassword));
      });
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
      setAuthMessage(loginMessage, 'Validando credenciales…', 'info');
      try {
        const user = await api.login({
          correo: document.getElementById('auth-login-email').value.trim(),
          contrasena: document.getElementById('auth-login-password').value
        });
        const role = normalizeRole(user && user.rol);
        if (!validRoles.includes(role)) {
          throw new Error('La cuenta devolvió un tipo de usuario no válido.');
        }

        saveUser({ ...user, rol: role });
        closeModal();
        if (role === 'inspector') {
          window.location.assign('/inspector.html');
        } else if (role === 'administrador') {
          window.location.assign('/administrador.html');
        } else {
          window.location.assign('/conductor.html');
        }
      } catch (error) {
        setAuthMessage(loginMessage, error.message, 'error');
      } finally {
        submitButton.disabled = false;
      }
    });

    registerForm.addEventListener('submit', async function (event) {
      event.preventDefault();
      const plate = registerPlateInput.value;
      const registrationFieldsValid = validateRegistrationForm(true);
      const plateIsValid = !plate || platePattern.test(plate);
      registerPlateInput.classList.toggle('input-error', !plateIsValid);
      registerPlateInput.setAttribute('aria-invalid', String(!plateIsValid));
      registerPlateError.textContent = plateIsValid ? '' : 'Formato de placa inválido. Usa un formato mexicano válido como ABC-123-A o AB-1234-A.';
      registerPlateError.hidden = plateIsValid;
      if (!plateIsValid) {
        registerPlateInput.focus();
        return;
      }
      if (!registrationFieldsValid) {
        registerForm.querySelector('.input-error').focus();
        return;
      }

      const submitButton = registerForm.querySelector('[type="submit"]');
      submitButton.disabled = true;
      setAuthMessage(registerMessage, 'Creando cuenta…', 'info');
      try {
        const user = await api.registerDriver({
          nombre: document.getElementById('auth-register-name').value.trim(),
          correo: registerEmailInput.value.trim(),
          contrasena: registerPasswordInput.value,
          placa: plate || undefined
        });
        saveUser(user);
        closeModal();
      } catch (error) {
        if (error.message === duplicateEmailMessage) {
          registerEmailIsDuplicate = true;
          setAuthFieldError(registerEmailInput, registerEmailError, error.message);
        }
        setAuthMessage(registerMessage, error.message, 'error');
      } finally {
        submitButton.disabled = false;
      }
    });

    registerPasswordInput.addEventListener('input', function () {
      validateRegistrationForm(false);
    });
    registerPasswordConfirmInput.addEventListener('input', function () {
      validateRegistrationForm(false);
    });
    registerPasswordConfirmInput.addEventListener('blur', function () {
      validateRegistrationForm(false);
    });
    registerNameInput.addEventListener('input', function () {
      sanitizeNameInput(registerNameInput);
      validateRegistrationForm(false);
    });
    registerEmailInput.addEventListener('input', function () {
      registerEmailIsDuplicate = false;
      validateRegistrationForm(false);
      if (registerMessage.textContent === duplicateEmailMessage) {
        setAuthMessage(registerMessage, '', '');
      }
    });

    registerPlateInput.addEventListener('input', function () {
      const normalized = registerPlateInput.value.toUpperCase().replace(/\s+/g, '');
      if (registerPlateInput.value !== normalized) {
        registerPlateInput.value = normalized;
      }
      const plateIsValid = !normalized || platePattern.test(normalized);
      if (plateIsValid || registerPlateError.textContent) {
        registerPlateInput.classList.toggle('input-error', !plateIsValid);
        registerPlateInput.setAttribute('aria-invalid', String(!plateIsValid));
        registerPlateError.textContent = plateIsValid ? '' : 'Formato de placa inválido. Usa un formato mexicano válido como ABC-123-A o AB-1234-A.';
        registerPlateError.hidden = plateIsValid;
      }
    });

    renderNavigation();
    fillDriverPlate();

    const loginRequired = sessionStorage.getItem('sanPedroParkLoginRequired');
    if (loginRequired) {
      sessionStorage.removeItem('sanPedroParkLoginRequired');
      openModal();
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initializeAuth, { once: true });
  } else {
    initializeAuth();
  }
})();
