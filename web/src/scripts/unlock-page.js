/**
 * Owner mode page: passcode form, lock button, and the states around them.
 */
import { describeFailure, paths, requestApi } from '../lib/api.js';
import { byId } from '../lib/dom.js';

const ui = {
  loading: byId('unlock-loading'),
  loadError: byId('unlock-load-error'),
  loadErrorText: byId('unlock-load-error-text'),
  retry: byId('unlock-retry'),
  ownerOn: byId('owner-on'),
  lockBtn: /** @type {HTMLButtonElement} */ (byId('lock-btn')),
  lockError: byId('lock-error'),
  unavailable: byId('owner-unavailable'),
  form: /** @type {HTMLFormElement} */ (byId('unlock-form')),
  input: /** @type {HTMLInputElement} */ (byId('passcode')),
  error: byId('passcode-error'),
  button: /** @type {HTMLButtonElement} */ (byId('unlock-btn')),
  success: byId('unlock-success'),
};

/** @param {string} message */
function showFieldError(message) {
  ui.error.textContent = message;
  ui.error.hidden = !message;
  ui.input.setAttribute('aria-invalid', String(Boolean(message)));
}

async function load() {
  ui.loading.hidden = false;
  ui.loadError.hidden = true;
  const result = await requestApi('GET', paths.session);
  ui.loading.hidden = true;
  if (result.status !== 200 || !result.data) {
    ui.loadErrorText.textContent = describeFailure(result);
    ui.loadError.hidden = false;
    return;
  }
  const { owner, ownerModeAvailable } = result.data;
  ui.ownerOn.hidden = !owner;
  ui.form.hidden = Boolean(owner);
  ui.unavailable.hidden = owner || ownerModeAvailable !== false;
  ui.input.disabled = ownerModeAvailable === false;
  ui.button.disabled = ownerModeAvailable === false;
}

/** @param {SubmitEvent} event */
async function unlock(event) {
  event.preventDefault();
  if (ui.button.disabled) return;
  const passcode = ui.input.value;
  if (!passcode) {
    showFieldError('Enter the passcode.');
    ui.input.focus();
    return;
  }
  showFieldError('');
  ui.button.disabled = true;
  ui.button.textContent = 'Checking';
  const result = await requestApi('POST', paths.session, { passcode });
  if (result.status === 204 || result.status === 200) {
    ui.form.hidden = true;
    ui.success.hidden = false;
    window.location.assign('/');
    return;
  }
  ui.button.disabled = false;
  ui.button.textContent = 'Unlock';
  if (result.status === 401) showFieldError('That passcode is not right. Try again.');
  else if (result.status === 429) {
    const seconds = Number(result.data?.retryAfterSeconds);
    const wait = Number.isFinite(seconds) && seconds > 0 ? `Wait ${Math.ceil(seconds / 60)} minute${Math.ceil(seconds / 60) === 1 ? '' : 's'}` : 'Wait a few minutes';
    showFieldError(`Too many tries. ${wait}, then try again.`);
  } else if (result.status === 403 && result.data?.error === 'owner_mode_unavailable') {
    showFieldError('Owner mode is not set up on this server.');
  }
  else showFieldError(describeFailure(result));
  ui.input.select();
  ui.input.focus();
}

async function lock() {
  ui.lockBtn.disabled = true;
  const result = await requestApi('DELETE', paths.session);
  ui.lockBtn.disabled = false;
  if (result.status === 204 || result.status === 200) {
    ui.ownerOn.hidden = true;
    ui.form.hidden = false;
    ui.input.focus();
    return;
  }
  ui.lockError.textContent = describeFailure(result);
  ui.lockError.hidden = false;
}

ui.retry.addEventListener('click', () => void load());
ui.form.addEventListener('submit', (event) => void unlock(/** @type {SubmitEvent} */ (event)));
ui.lockBtn.addEventListener('click', () => void lock());
void load();
