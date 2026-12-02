/**
 * Arranque de la SPA: carga y valida el catálogo, configura la moneda y, tras
 * `catalog:ready`, conecta filtros, tarjetas, carrito, barra y drawer.
 */

import * as cart from './cart.js';
import {
  renderCartUI,
  renderCatalog,
  renderFilterBar,
  setCheckoutHandler,
  setFilter,
} from './catalog.js';
import { buildWhatsAppMessage, openWhatsApp } from './whatsapp.js';
import { hydrateHero } from './hero.js';
import { setCurrencyPrefix, isPositiveInteger, isValidPhone } from './utils.js';

const CATALOG_URL = 'data/catalog.json';
const ERROR_MESSAGE = 'No pudimos cargar el catálogo. Intenta recargar la página.';

let catalog = null;

/** Acceso al catálogo ya validado; `null` hasta que termine la carga. */
export function getCatalog() {
  return catalog;
}

/**
 * Versión derivada del catálogo (SPEC-009, SU-09-1). Detecta cambios de nombre,
 * cantidad de productos o precios sin backend ni estado adicional. Función pura.
 * @param {object} catalog Catálogo ya validado.
 * @returns {string} Firma `nombre|número de productos|suma de precios`.
 */
function catalogVersion(catalog) {
  const products = Array.isArray(catalog?.products) ? catalog.products : [];
  const priceSum = products.reduce(
    (total, product) =>
      total +
      (Array.isArray(product?.variants)
        ? product.variants.reduce(
            (sum, variant) => sum + (Number.isFinite(variant?.price) ? variant.price : 0),
            0,
          )
        : 0),
    0,
  );
  return `${catalog?.business?.name ?? ''}|${products.length}|${priceSum}`;
}

function hasRequiredShape(value) {
  if (value === null || typeof value !== 'object') return false;

  const business = value.business;
  if (business === null || typeof business !== 'object') return false;
  if (typeof business.name !== 'string' || business.name.trim() === '') return false;
  if (!isValidPhone(business.whatsappPhone)) return false;

  if (!Array.isArray(value.categories) || value.categories.length === 0) return false;
  if (!value.categories.every((category) => typeof category === 'string' && category.trim() !== '')) {
    return false;
  }

  if (!Array.isArray(value.products)) return false;

  const productIds = new Set();
  for (const product of value.products) {
    if (product === null || typeof product !== 'object') return false;
    if (typeof product.id !== 'string' || !/^prod-\d{2}$/.test(product.id)) return false;
    if (productIds.has(product.id)) return false;
    productIds.add(product.id);

    if (typeof product.category !== 'string' || product.category === 'Todos') return false;

    if (typeof product.name !== 'string' || product.name.trim() === '') return false;

    if (!Array.isArray(product.variants) || product.variants.length === 0) return false;

    const variantIds = new Set();
    for (const variant of product.variants) {
      if (variant === null || typeof variant !== 'object') return false;
      if (typeof variant.id !== 'string' || !/^v-\d{2}-[a-z0-9-]+$/.test(variant.id)) return false;
      if (variantIds.has(variant.id)) return false;
      variantIds.add(variant.id);
      if (typeof variant.label !== 'string') return false;
      if (!isPositiveInteger(variant.price)) return false;
    }
  }

  return true;
}

/** Inserta el mensaje de error con APIs del DOM, nunca con `innerHTML`. */
function showLoadError() {
  // SPEC-012 CA-04: sin catálogo válido el hero queda en `empty` (sin banda ni
  // `h1` vacío reservando espacio). `hydrateHero({})` es el caso ya definido
  // por R-H3 para catálogos inválidos.
  hydrateHero({});

  const container = document.getElementById('catalog-grid');
  if (!container) return;

  const message = document.createElement('p');
  message.className = 'catalog-error';
  message.textContent = ERROR_MESSAGE;
  container.replaceChildren(message);
}

/**
 * Registra el botón de simulación rápida de pedido (SPEC-006, RF-05).
 *
 * Un clic reemplaza el carrito por 3 productos distintos elegidos al azar
 * (primera variante, cantidad 1) y muestra un aviso temporal de confirmación.
 * @param {object} catalog Catálogo ya validado.
 * @param {object} cartApi Módulo de estado del carrito.
 */
export function setupDemoButton(catalog, cartApi) {
  const button = document.getElementById('simulate-order');
  if (!button) return;
  if (button.dataset.demoBound === 'true') return;
  button.dataset.demoBound = 'true';

  const products = Array.isArray(catalog?.products) ? catalog.products : [];
  let pendingTimer = null;
  let pendingNotice = null;

  function clearNotice() {
    if (pendingTimer !== null) {
      clearTimeout(pendingTimer);
      pendingTimer = null;
    }
    if (pendingNotice && pendingNotice.parentNode) {
      pendingNotice.remove();
    }
    pendingNotice = null;
  }

  button.addEventListener('click', () => {
    if (!cartApi || typeof cartApi.clear !== 'function') return;

    cartApi.clear();

    // Elegir hasta 3 productos distintos mediante Math.random() sin repetición.
    const pool = products.slice();
    const chosen = [];
    const target = Math.min(3, pool.length);
    for (let i = 0; i < target; i++) {
      const index = Math.floor(Math.random() * pool.length);
      chosen.push(pool.splice(index, 1)[0]);
    }

    let added = 0;
    for (const product of chosen) {
      const firstVariant = Array.isArray(product?.variants) ? product.variants[0] : null;
      if (!firstVariant || typeof firstVariant.id !== 'string') {
        console.warn('[demo] Producto sin variante válida, se omite:', product?.id);
        continue;
      }
      cartApi.add(product, firstVariant);
      added += 1;
    }

    // Aviso textual temporal (2 s), creado sin innerHTML.
    clearNotice();
    const notice = document.createElement('div');
    notice.setAttribute('role', 'status');
    notice.setAttribute('aria-live', 'polite');
    notice.className =
      'mt-2 rounded-full bg-[var(--bg-secondary)] px-3 py-1.5 text-xs font-semibold text-[var(--text-primary)]';
    notice.textContent = `Pedido simulado: ${added} productos`;

    const host = button.parentElement;
    if (host) {
      host.appendChild(notice);
    } else {
      document.body.appendChild(notice);
    }
    pendingNotice = notice;

    pendingTimer = setTimeout(() => {
      clearNotice();
    }, 2000);
  });
}

/** Cablea los módulos de UI una vez que el catálogo está validado. */
function handleCatalogReady(event) {
  const data = event.detail;

  // SPEC-012: el hero se hidrata antes de filtros y grid.
  hydrateHero(data.business);

  cart.restoreCart(data, catalogVersion(data));

  const categories = Array.isArray(data.categories) ? data.categories : [];
  const initialFilter = categories[0] ?? null;

  const filterHost = document.getElementById('filter-bar');
  if (filterHost) {
    filterHost.replaceChildren(renderFilterBar(categories, initialFilter, setFilter));
  }
  renderCatalog(data.products, initialFilter, cart);
  renderCartUI(data, cart);

  // SPEC-005: el CTA genera el deep link de WhatsApp a partir del carrito actual.
  setCheckoutHandler(() => {
    if (!catalog) return;
    const totals = cart.getTotals(catalog);
    if (totals.totalItems === 0) return;
    const message = buildWhatsAppMessage(catalog, cart);
    openWhatsApp(message, catalog, cart);
  });

  // SPEC-006: botón de simulación rápida de pedido.
  setupDemoButton(catalog, cart);
}

/** Carga `catalog.json`; devuelve el catálogo o `null` tras mostrar un error legible. */
export async function loadCatalog() {
  try {
    const response = await fetch(CATALOG_URL);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status} al solicitar ${CATALOG_URL}`);
    }

    const data = await response.json();
    if (!hasRequiredShape(data)) {
      throw new Error('Faltan business, categories o products en el catálogo');
    }

    catalog = data;
    setCurrencyPrefix(data.business.currency);
    document.dispatchEvent(new CustomEvent('catalog:ready', { detail: catalog }));
    return catalog;
  } catch (error) {
    catalog = null;
    console.warn('[catálogo] No se pudo cargar:', error);
    showLoadError();
    document.dispatchEvent(new CustomEvent('catalog:error', { detail: ERROR_MESSAGE }));
    return null;
  }
}

document.addEventListener('catalog:ready', handleCatalogReady);
loadCatalog();
