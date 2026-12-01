/**
 * Selector de sector de entrega (SPEC-010 solo búsqueda por nombre).
 * 
 * Una sola responsabilidad: permite buscar sectores por nombre de texto.
 * SIN mapa, SIN geolocalización, SIN Leaflet. Solo búsqueda textual.
 * La elección se hace escribiendo el nombre del sector y confirmando.
 * MODIFICACIÓN: Mapa removido completamente. Solo búsqueda por nombre.
 */

import { searchSectors } from './nominatim.js';

const MSG_EMPTY = 'Escribe un nombre para buscar.';
const MSG_COOLDOWN = 'Espera 1 segundo entre búsquedas.';
const MSG_SEARCH_ERROR =
  'No se pudo buscar el sector. Intenta de nuevo en un momento o escribe el sector a mano.';
const MSG_NO_RESULTS = 'Sin resultados. Prueba con otro nombre o escribe el sector a mano.';
const MSG_NO_LEAFLET = '';
const MSG_TRUNCATED = 'El nombre del sector se recortó a 200 caracteres.';
const MSG_PRIVACY =
  'La búsqueda se envía a OpenStreetMap (Nominatim). No escribas datos personales.';

const DIALOG_TITLE = 'Elegir sector de entrega';

const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION =
  '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const MAX_LABEL_LENGTH = 200;
const REENABLE_MS = 1000;

let cartApi = null;
let triggerButton = null;
let ui = null;
let session = 0;
let applied = false;
let isOpen = false;
let reenableTimer = null;
let keyHandlerReady = false;

function makeButton(label, id) {
  const button = document.createElement('button');
  button.type = 'button';
  if (id) button.id = id;
  button.textContent = label;
  return button;
}

function setNotice(text) {
  if (ui) ui.notice.textContent = text;
}

function clearResults() {
  if (!ui) return;
  ui.results.replaceChildren();
}

function removeTruncationNotice() {
  document.getElementById('sector-map-truncation-notice')?.remove();
}

/** Aviso persistente en el drawer: el modal ya se ha cerrado al aplicar. */
function showTruncationNotice() {
  if (!triggerButton?.parentElement) return;
  let notice = document.getElementById('sector-map-truncation-notice');
  if (!notice) {
    notice = document.createElement('p');
    notice.id = 'sector-map-truncation-notice';
    notice.className = 'sector-map-drawer-notice';
    notice.setAttribute('role', 'status');
  }
  notice.textContent = MSG_TRUNCATED;
  triggerButton.parentElement.appendChild(notice);
}

function createDialog() {
  const root = document.createElement('div');
  root.id = 'sector-map-modal';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.setAttribute('aria-labelledby', 'sector-map-title');
  root.hidden = true;

  const backdrop = document.createElement('div');
  backdrop.className = 'sector-map-backdrop';
  backdrop.addEventListener('click', closeModal);

  const panel = document.createElement('div');
  panel.className = 'sector-map-panel';

  const title = document.createElement('h2');
  title.id = 'sector-map-title';
  title.className = 'sector-map-title font-display';
  title.textContent = DIALOG_TITLE;

  const searchRow = document.createElement('div');
  searchRow.className = 'sector-map-search-row';
  const query = document.createElement('input');
  query.id = 'sector-map-query';
  query.type = 'search';
  query.maxLength = 100;
  query.placeholder = 'Ej. Naco';
  query.setAttribute('aria-label', 'Nombre del sector a buscar');

  const searchWrap = document.createElement('div');
  searchWrap.className = 'sector-map-search-wrap';
  const search = makeButton('Buscar', 'sector-map-search');
  searchWrap.appendChild(search);
  searchRow.append(query, searchWrap);

  const notice = document.createElement('p');
  notice.id = 'sector-map-notice';
  notice.className = 'sector-map-notice';
  notice.setAttribute('role', 'status');
  notice.setAttribute('aria-live', 'polite');

  const results = document.createElement('ul');
  results.id = 'sector-map-results';
  results.className = 'sector-map-results';

  const privacy = document.createElement('p');
  privacy.className = 'sector-map-privacy';
  privacy.textContent = MSG_PRIVACY;

  const footer = document.createElement('div');
  footer.className = 'sector-map-footer';
  const attribution = document.createElement('p');
  attribution.className = 'sector-map-attribution';
  const attributionLink = document.createElement('a');
  attributionLink.href = 'https://www.openstreetmap.org/copyright';
  attributionLink.target = '_blank';
  attributionLink.rel = 'noopener noreferrer';
  attributionLink.textContent = 'OpenStreetMap contributors';
  attribution.append(
    document.createTextNode('© '),
    attributionLink,
    document.createTextNode(' · Leaflet'),
  );
  const cancel = makeButton('Cancelar', 'sector-map-cancel');
  footer.append(attribution, cancel);

  panel.append(title, searchRow, notice, results);
  root.append(backdrop, panel);
  document.body.appendChild(root);

  query.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      startSearch();
    }
  });
  searchWrap.addEventListener('click', startSearch);
  cancel.addEventListener('click', closeModal);

  return { root, query, searchWrap, search, notice, results };
}

/** Búsqueda por nombre de sector (sín mapa, sin geolocalización) */
async function startSearch() {
  if (!ui || !isOpen) return;

  const currentSession = session;
  if (ui.query.value.trim() === '') {
    clearResults();
    setNotice(MSG_EMPTY);
    return;
  }

  if (ui.search.disabled) {
    setNotice(MSG_COOLDOWN);
    return;
  }

  ui.search.disabled = true;
  setNotice('');
  clearResults();

  try {
    const items = await searchSectors(ui.query.value);
    if (currentSession !== session || !isOpen) return;
    if (items.length === 0) {
      setNotice(MSG_NO_RESULTS);
      return;
    }
    renderResults(items, currentSession);
  } catch (error) {
    if (currentSession !== session || !isOpen) return;
    clearResults();
    if (error?.code === 'EMPTY') setNotice(MSG_EMPTY);
    else if (error?.code === 'COOLDOWN') setNotice(MSG_COOLDOWN);
    else setNotice(MSG_SEARCH_ERROR);
  } finally {
    clearTimeout(reenableTimer);
    reenableTimer = setTimeout(() => {
      if (currentSession === session && ui) ui.search.disabled = false;
    }, REENABLE_MS);
  }
}

/** Aplicar selección de sector */
function applySelection(item, currentSession) {
  // El primer clic gana: el cierre invalida cualquier clic posterior.
  if (applied || currentSession !== session || !isOpen) return;
  applied = true;

  let label = typeof item.label === 'string' ? item.label.trim() : '';
  if (label.length > MAX_LABEL_LENGTH) {
    label = label.slice(0, MAX_LABEL_LENGTH);
    showTruncationNotice();
  }
  if (typeof cartApi?.setNote === 'function') cartApi.setNote(label);
  closeModal();
}

function getFocusable() {
  return Array.from(ui.root.querySelectorAll('button, input, a[href]')).filter(
    (node) => !node.disabled && node.getClientRects().length > 0,
  );
}

/** Escape se atiende en fase de captura para que el listener del drawer no cierre
 * primero el carrito y deje sin destino el foco devuelto al botón del mapa.
 */
function onDocumentKeyDown(event) {
  if (!isOpen || !ui) return;

  if (event.key === 'Escape') {
    event.preventDefault();
    event.stopImmediatePropagation();
    closeModal();
    return;
  }

  if (event.key !== 'Tab') return;
  const focusable = getFocusable();
  if (focusable.length === 0) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function installKeyHandler() {
  if (keyHandlerReady) return;
  keyHandlerReady = true;
  document.addEventListener('keydown', onDocumentKeyDown, true);
}

/** Cierra el modal y resetea estado */
function closeModal() {
  if (!isOpen || !ui) return;
  isOpen = false;
  session += 1;
  applied = false;

  clearTimeout(reenableTimer);
  reenableTimer = null;

  ui.root.hidden = true;
  ui.query.value = '';
  ui.search.disabled = false;
  setNotice('');
  clearResults();
  leaflet = null;

  if (typeof triggerButton?.focus === 'function') triggerButton.focus();
}

/** Abre el selector. Solo búsqueda por nombre, nunca geolocalización. */
export function openSectorPicker({ cart, trigger } = {}) {
  if (cart && typeof cart.setNote === 'function') cartApi = cart;

  const button = trigger ?? document.getElementById('map-picker-open');
  if (isOpen) {
    ui?.query.focus();
    return;
  }
  triggerButton = button ?? triggerButton;

  if (!ui) ui = createDialog();

  removeTruncationNotice();

  session += 1;
  applied = false;
  isOpen = true;

  ui.root.hidden = false;
  ui.query.value = '';
  ui.search.disabled = false;
  setNotice('');
  clearResults();
  installKeyHandler();
  ui.query.focus();

  // No se llama initMap - solo búsqueda por nombre
}