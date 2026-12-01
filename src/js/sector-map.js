/**
 * Selector de sector de entrega en mapa (SPEC-010 y SPEC-011).
 *
 * Una sola responsabilidad: la UI del modal. Carga Leaflet de forma diferida,
 * crea el mapa con tiles de OpenStreetMap, muestra resultados y avisos y aplica
 * la elección exclusivamente mediante `cart.setNote`. No persiste nada por su
 * cuenta ni escribe en el campo de nota del drawer.
 *
 * SPEC-011 añade el botón opt-in «Usar mi ubicación»: el permiso se pide solo
 * tras el clic, el mapa se centra sin marcador ni geocodificación inversa y
 * ninguna coordenada se guarda, se envía ni rellena el sector.
 */

import { searchSectors } from './nominatim.js';

const MSG_EMPTY = 'Escribe un nombre para buscar.';
const MSG_COOLDOWN = 'Espera 1 segundo entre búsquedas.';
const MSG_SEARCH_ERROR =
  'No se pudo buscar el sector. Intenta de nuevo en un momento o escribe el sector a mano.';
const MSG_NO_RESULTS = 'Sin resultados. Prueba con otro nombre o escribe el sector a mano.';
const MSG_NO_LEAFLET = 'El mapa no está disponible ahora. Puedes escribir el sector a mano.';
const MSG_NO_TILES =
  'No se pudieron cargar las imágenes del mapa. Puedes escribir el sector a mano.';
const MSG_TRUNCATED = 'El nombre del sector se recortó a 200 caracteres.';
const MSG_PRIVACY =
  'La búsqueda se envía a OpenStreetMap (Nominatim). No escribas datos personales.';

// SPEC-011: textos exactos de los avisos; nunca se muestra `error.message`.
const GEO_UNSUPPORTED =
  'Tu navegador no ofrece acceso a la ubicación. El mapa mantiene el centro inicial.';
const GEO_DENIED =
  'No se concedió permiso de ubicación. Puedes escribir el sector a mano; el mapa mantiene el centro inicial.';
const GEO_TIMEOUT =
  'La ubicación tardó demasiado. Intenta de nuevo o escribe el sector a mano; el mapa mantiene el centro inicial.';
const GEO_UNAVAILABLE =
  'No se pudo obtener la ubicación. Puedes escribir el sector a mano; el mapa mantiene el centro inicial.';
const MSG_GEO_PRIVACY =
  'Tu ubicación se usa solo en este mapa: se guarda en la nota del pedido y se envía en el mensaje de WhatsApp. No rellena el sector automáticamente.';

const DIALOG_TITLE = 'Elegir sector de entrega en el mapa';
const LEAFLET_CSS_URL = './assets/vendor/leaflet/leaflet.css';
const LEAFLET_JS_URL = './assets/vendor/leaflet/leaflet.js';
const LEAFLET_TIMEOUT_MS = 8000;
const TILE_URL = 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION =
  '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';
const MAP_CENTER = [18.4861, -69.9312];
const MAP_ZOOM = 11;
const GEO_ZOOM = 13;
const GEO_OPTIONS = { enableHighAccuracy: false, timeout: 8000, maximumAge: 60000 };
const MAX_LABEL_LENGTH = 200;
const REENABLE_MS = 1000;

let cartApi = null;
let triggerButton = null;
let ui = null;
let leafletPromise = null;
let leaflet = null;
let map = null;
let markers = [];
let activeResults = [];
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
  for (const marker of markers) marker.remove();
  markers = [];
  activeResults = [];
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

  // El envoltorio recibe el clic cuando el botón está deshabilitado, para poder
  // mostrar MSG_COOLDOWN en lugar de ignorar la interacción.
  const searchWrap = document.createElement('div');
  searchWrap.className = 'sector-map-search-wrap';
  const search = makeButton('Buscar', 'sector-map-search');
  const geolocate = makeButton('Usar mi ubicación', 'sector-map-geolocate');
  searchWrap.appendChild(search);
  searchRow.append(query, searchWrap, geolocate);

  const notice = document.createElement('p');
  notice.id = 'sector-map-notice';
  notice.className = 'sector-map-notice';
  notice.setAttribute('role', 'status');
  notice.setAttribute('aria-live', 'polite');

  const results = document.createElement('ul');
  results.id = 'sector-map-results';
  results.className = 'sector-map-results';

  const mapHost = document.createElement('div');
  mapHost.id = 'sector-map';
  mapHost.setAttribute('aria-label', 'Mapa de sectores de entrega');

  const privacy = document.createElement('p');
  privacy.className = 'sector-map-privacy';
  privacy.textContent = MSG_PRIVACY;

  const geoPrivacy = document.createElement('p');
  geoPrivacy.className = 'sector-map-privacy';
  geoPrivacy.textContent = MSG_GEO_PRIVACY;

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

  panel.append(title, searchRow, notice, results, mapHost, privacy, geoPrivacy, footer);
  root.append(backdrop, panel);
  document.body.appendChild(root);

  query.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      startSearch();
    }
  });
  searchWrap.addEventListener('click', startSearch);
  geolocate.addEventListener('click', startGeolocation);
  cancel.addEventListener('click', closeModal);

  return { root, query, searchWrap, search, geolocate, notice, results, map: mapHost };
}

/** Carga el script clásico una sola vez por sesión; define el global `L`. */
function getLeaflet() {
  if (typeof globalThis.L?.map === 'function') return Promise.resolve(globalThis.L);
  if (leafletPromise) return leafletPromise;

  leafletPromise = new Promise((resolve, reject) => {
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = LEAFLET_CSS_URL;
    document.head.appendChild(link);

    const script = document.createElement('script');
    script.src = LEAFLET_JS_URL;
    let settled = false;

    function finish(loaded) {
      if (settled) return;
      settled = true;
      clearTimeout(timerId);
      if (loaded && typeof globalThis.L?.map === 'function') {
        resolve(globalThis.L);
      } else {
        link.remove();
        script.remove();
        reject(new Error('Leaflet no disponible'));
      }
    }

    const timerId = setTimeout(() => finish(false), LEAFLET_TIMEOUT_MS);
    script.onload = () => finish(true);
    script.onerror = () => finish(false);
    document.head.appendChild(script);
  });

  return leafletPromise;
}

async function initMap(currentSession) {
  try {
    const api = await getLeaflet();
    if (currentSession !== session || !isOpen) return;

    leaflet = api;
    map = leaflet.map(ui.map);
    map.setView(MAP_CENTER, MAP_ZOOM);

    const tiles = leaflet.tileLayer(TILE_URL, {
      maxZoom: 19,
      attribution: TILE_ATTRIBUTION,
    }).addTo(map);
    tiles.on('tileerror', () => {
      if (currentSession !== session || !isOpen) return;
      setNotice(MSG_NO_TILES);
      clearResults();
    });

    const mapLink = map.attributionControl?.getContainer()?.querySelector('a');
    if (mapLink) {
      mapLink.target = '_blank';
      mapLink.rel = 'noopener noreferrer';
    }

    addMarkers(activeResults, currentSession);
  } catch {
    if (currentSession !== session || !isOpen) return;
    setNotice(MSG_NO_LEAFLET);
    clearResults();
  }
}

function addMarkers(items, currentSession) {
  if (!map || !leaflet || currentSession !== session) return;
  for (const item of items) {
    const marker = leaflet
      .marker([item.lat, item.lon], { title: item.label, alt: item.label })
      .addTo(map);
    marker.on('click', () => applySelection(item, currentSession));
    markers.push(marker);
  }
}

function renderResults(items, currentSession) {
  activeResults = items;
  for (const item of items) {
    const row = document.createElement('li');
    const option = makeButton(item.label);
    option.className = 'sector-map-result';
    option.addEventListener('click', () => applySelection(item, currentSession));
    row.appendChild(option);
    ui.results.appendChild(row);
  }
  addMarkers(items, currentSession);
}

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

/**
 * SPEC-011: los callbacks solo actúan si la sesión que los pidió sigue abierta.
 * Un cierre previo invalida el resultado: no se centra, no se avisa y no se
 * mueve el foco. Nunca se usa `error.message` (es información de depuración).
 */
function onGeoSuccess(position, currentSession) {
  if (currentSession !== session || !isOpen) return;
  ui.geolocate.disabled = false;

  const latitude = position?.coords?.latitude;
  const longitude = position?.coords?.longitude;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
    setNotice(GEO_UNAVAILABLE);
    return;
  }

  setNotice('');
  if (map) map.setView([latitude, longitude], GEO_ZOOM);
// SU-11-1: Guardar ubicacion en el carrito para el WhatsApp message
if (typeof cartApi?.setNote === "function") {
  cartApi.setNote("Ubicaci�n: " + latitude.toFixed(4) + ", " + longitude.toFixed(4));
}
}

function onGeoError(error, currentSession) {
  if (currentSession !== session || !isOpen) return;
  ui.geolocate.disabled = false;

  if (error?.code === 1) setNotice(GEO_DENIED);
  else if (error?.code === 3) setNotice(GEO_TIMEOUT);
  else setNotice(GEO_UNAVAILABLE);
}

/** Permiso únicamente tras el clic: nunca en arranque, apertura ni escritura. */
function startGeolocation() {
  if (!ui || !isOpen || ui.geolocate.disabled) return;

  if (!window.isSecureContext || typeof navigator?.geolocation?.getCurrentPosition !== 'function') {
    setNotice(GEO_UNSUPPORTED);
    return;
  }

  const currentSession = session;
  ui.geolocate.disabled = true;
  setNotice('');

  try {
    navigator.geolocation.getCurrentPosition(
      (position) => onGeoSuccess(position, currentSession),
      (error) => onGeoError(error, currentSession),
      GEO_OPTIONS,
    );
  } catch {
    if (currentSession !== session || !isOpen) return;
    ui.geolocate.disabled = false;
    setNotice(GEO_UNAVAILABLE);
  }
}

function getFocusable() {
  return Array.from(ui.root.querySelectorAll('button, input, a[href]')).filter(
    (node) => !node.disabled && node.getClientRects().length > 0,
  );
}

/**
 * Escape se atiende en fase de captura para que el listener del drawer no cierre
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

function closeModal() {
  if (!isOpen || !ui) return;
  isOpen = false;
  session += 1;
  applied = false;

  clearTimeout(reenableTimer);
  reenableTimer = null;

  if (map) {
    map.remove();
    map = null;
  }
  markers = [];
  activeResults = [];

  ui.root.hidden = true;
  ui.map.replaceChildren();
  ui.search.disabled = false;
  ui.geolocate.disabled = false;
  leaflet = null;

  if (typeof triggerButton?.focus === 'function') triggerButton.focus();
}

/**
 * Abre el selector. La petición a Leaflet ocurre aquí, nunca durante el arranque.
 * @param {{cart?: object, trigger?: HTMLElement}} options
 */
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
  ui.geolocate.disabled = false;
  setNotice('');
  clearResults();
  installKeyHandler();
  ui.query.focus();

  initMap(session);
}
