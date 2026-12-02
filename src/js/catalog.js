/**
 * Renderizado y cableado de la UI del catálogo y del carrito (SPEC-002/003/004).
 * Los filtros y las tarjetas viven aquí; el estado del carrito vive en `cart.js`.
 */

import * as cart from './cart.js';
import { createProductCard, disposeProductCard } from './product-card.js';
import { formatRD } from './utils.js';

const GRID_CLASSES =
  'grid grid-cols-1 sm:grid-cols-2 min-[1025px]:grid-cols-3 mx-auto max-w-[1200px] gap-4 px-4 pt-6 md:gap-6';
const FILTER_ACTIVE_CLASSES =
  'rounded-full bg-[var(--accent-cta)] px-4 py-2 text-sm font-semibold text-white';
const FILTER_INACTIVE_CLASSES =
  'rounded-full bg-[var(--bg-secondary)] px-4 py-2 text-sm font-semibold text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-primary)]';
const BUTTON_CLASSES = 'rounded-full px-4 py-2 text-sm font-semibold transition-colors';

const state = {
  categories: [],
  products: [],
  cart: null,
  catalog: null,
  activeCategory: null,
  onSelect: null,
  checkoutHandler: null,
  cartUiReady: false,
  warnedCategories: new Set(),
  bar: null,
  drawer: null,
};

function findById(items, id) {
  if (!Array.isArray(items)) return null;
  return items.find((item) => item?.id === id) ?? null;
}

function createButton(label, className, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  button.addEventListener('click', onClick);
  return button;
}

/* ------------------------------------------------------------------ filtros */

function warnIfUnknownCategory(product) {
  const category = product?.category;
  if (typeof category === 'string' && state.categories.includes(category)) return;
  if (state.warnedCategories.has(category)) return;
  state.warnedCategories.add(category);
  console.warn(
    `[catálogo] Categoría desconocida "${String(category)}" en ${String(product?.id)}; se muestra solo en Todos.`,
  );
}

function matchesActiveFilter(product) {
  const allCategory = state.categories[0] ?? null;
  if (state.activeCategory === null || state.activeCategory === allCategory) {
    warnIfUnknownCategory(product);
    return true;
  }
  return product?.category === state.activeCategory;
}

/**
 * Crea el `<nav>` de filtros a partir de `categories` (R5). No hardcodea la lista.
 * @returns {HTMLElement}
 */
export function renderFilterBar(categories, activeCategory, onSelect) {
  state.categories = Array.isArray(categories)
    ? categories.filter((category) => typeof category === 'string' && category !== '')
    : [];
  state.activeCategory = activeCategory ?? state.categories[0] ?? null;
  state.onSelect = typeof onSelect === 'function' ? onSelect : null;

  const nav = document.createElement('nav');
  nav.setAttribute('aria-label', 'Filtrar por categoría');
  nav.className = 'flex flex-wrap gap-2 bg-[var(--bg-primary)] px-4 py-3';

  for (const category of state.categories) {
    const isActive = category === state.activeCategory;
    const button = document.createElement('button');
    button.type = 'button';
    button.className = isActive ? FILTER_ACTIVE_CLASSES : FILTER_INACTIVE_CLASSES;
    button.textContent = category;
    button.setAttribute('aria-pressed', String(isActive));
    button.addEventListener('click', () => state.onSelect?.(category));
    nav.appendChild(button);
  }

  return nav;
}

/**
 * Escribe el contador de la cabecera del catálogo (SPEC-012 R-C1…R-C4).
 * Sin `#catalog-count` no lanza y no hace nada (R-C2). Nunca interpola datos
 * del catálogo: solo el número de productos visibles.
 * @param {number} count Productos visibles con el filtro activo.
 */
function writeCatalogCount(count) {
  const counter = document.getElementById('catalog-count');
  if (!counter) return;
  const safeCount = Number.isFinite(count) ? count : 0;
  counter.textContent = `${safeCount} ${safeCount === 1 ? 'producto' : 'productos'}`;
}

/**
 * Vuelca el grid respetando el orden del JSON (R11) y libera las suscripciones
 * de las tarjetas anteriores antes de reemplazarlas.
 */
export function renderCatalog(products, activeFilter, cartApi) {
  state.products = Array.isArray(products) ? products.slice() : [];
  state.cart = cartApi;
  state.activeCategory = activeFilter ?? state.categories[0] ?? null;

  const visible = state.products.filter(matchesActiveFilter);
  writeCatalogCount(visible.length);

  const grid = document.getElementById('catalog-grid');
  if (!grid) return;
  grid.className = GRID_CLASSES;

  for (const child of Array.from(grid.children)) {
    disposeProductCard(child);
  }

  if (visible.length === 0) {
    const empty = document.createElement('p');
    empty.className = 'catalog-error mx-auto';
    empty.textContent = 'No hay productos en esta categoría.';
    grid.replaceChildren(empty);
    return;
  }

  const cards = visible.map((product) =>
    createProductCard(product, cartApi, {
      onAdd: (selectedProduct, variant) => cart.add(selectedProduct, variant),
      onRemove: (selectedProduct, variant) => cart.remove(selectedProduct, variant),
    }),
  );
  grid.replaceChildren(...cards);
}

/** Cambia de filtro, vuelve a renderizar la barra y el grid (R9, R10). */
export function setFilter(category) {
  if (!state.categories.includes(category)) return;
  if (category === state.activeCategory) return;

  state.activeCategory = category;

  const host = document.getElementById('filter-bar');
  if (host) {
    host.replaceChildren(renderFilterBar(state.categories, category, state.onSelect));
  }
  renderCatalog(state.products, category, state.cart);
}

/* -------------------------------------------------------- barra y drawer */

function buildCartBar() {
  const bar = document.getElementById('cart-bar');
  if (!bar) return;
  bar.className = 'fixed bottom-0 left-0 z-50 w-full shadow-[0_-4px_20px_rgba(59,35,20,0.10)]';

  const inner = document.createElement('div');
  inner.className =
    'mx-auto flex max-w-[1200px] flex-wrap items-center justify-between gap-3 bg-[var(--bg-card)] px-4 py-3';

  const summary = document.createElement('div');
  summary.className = 'flex items-baseline gap-3';
  const count = document.createElement('span');
  count.className =
    'rounded-full bg-[var(--accent-gold)] px-3 py-1 text-sm font-semibold text-white tabular-nums';
  count.setAttribute('data-cart-count', '');
  const total = document.createElement('span');
  total.className = 'total text-lg font-bold text-[var(--text-primary)]';
  total.setAttribute('data-cart-total', '');
  summary.append(count, total);

  const actions = document.createElement('div');
  actions.className = 'flex flex-wrap items-center gap-2';
  const openDrawerButton = createButton(
    'Ver pedido',
    `${BUTTON_CLASSES} border border-[var(--text-secondary)] text-[var(--text-primary)]`,
    openDrawer,
  );
  const checkout = createButton(
    'Enviar pedido por WhatsApp',
    `${BUTTON_CLASSES} bg-[var(--whatsapp-green)] font-bold text-white`,
    runCheckout,
  );
  checkout.setAttribute('data-checkout', '');
  actions.append(openDrawerButton, checkout);

  inner.append(summary, actions);
  bar.replaceChildren(inner);
  state.bar = { root: bar, count, total, checkout };
}

function openDrawer() {
  if (!state.drawer) return;
  state.drawer.root.classList.remove('hidden');
  renderCartState();
  state.drawer.noteInput.focus();
}

function closeDrawer() {
  if (!state.drawer) return;
  state.drawer.root.classList.add('hidden');
}

function buildDrawerLine(product, variant, quantity) {
  const item = document.createElement('li');
  item.className = 'border-b border-[var(--bg-secondary)] py-3 last:border-b-0';
  item.setAttribute('data-cart-line', `${product.id}::${variant.id}`);

  const top = document.createElement('div');
  top.className = 'flex items-start justify-between gap-3';
  const name = document.createElement('p');
  name.className = 'font-semibold text-[var(--text-primary)]';
  name.textContent = product.name;
  const remove = createButton(
    'Eliminar',
    'text-xs font-semibold text-[var(--accent-cta)]',
    () => cart.removeLine(product, variant),
  );
  remove.setAttribute('aria-label', `Eliminar ${product.name} (${variant.label})`);
  top.append(name, remove);

  const detail = document.createElement('p');
  detail.className = 'text-xs text-[var(--text-secondary)]';
  detail.textContent = `${variant.label} · ${formatRD(variant.price)} c/u`;

  const controls = document.createElement('div');
  controls.className = 'mt-2 flex items-center justify-between';
  const stepper = document.createElement('div');
  stepper.className = 'flex items-center gap-2';
  const minus = createButton('-', 'h-8 w-8 rounded-full border border-[var(--bg-secondary)] font-bold', () =>
    cart.remove(product, variant),
  );
  minus.setAttribute('aria-label', `Quitar una unidad de ${product.name}`);
  const count = document.createElement('span');
  count.className = 'min-w-[2ch] text-center font-semibold tabular-nums';
  count.textContent = String(quantity);
  const plus = createButton('+', 'h-8 w-8 rounded-full border border-[var(--bg-secondary)] font-bold', () =>
    cart.add(product, variant),
  );
  plus.setAttribute('aria-label', `Agregar una unidad de ${product.name}`);
  stepper.append(minus, count, plus);

  const subtotal = document.createElement('span');
  subtotal.className = 'total font-bold text-[var(--text-primary)]';
  subtotal.textContent = formatRD(variant.price * quantity);
  controls.append(stepper, subtotal);

  item.append(top, detail, controls);
  return item;
}

function renderDrawerLines() {
  const { list, empty } = state.drawer;
  const lines = cart.getLines();
  const products = Array.isArray(state.catalog?.products) ? state.catalog.products : [];

  list.replaceChildren();
  empty.classList.toggle('hidden', lines.length > 0);
  if (lines.length === 0) return;

  for (const line of lines) {
    const product = findById(products, line.productId);
    const variant = product ? findById(product.variants, line.variantId) : null;
    if (!product || !variant || !Number.isFinite(variant.price)) continue;
    list.appendChild(buildDrawerLine(product, variant, line.quantity));
  }
}

function buildCartDrawer() {
  const host = document.getElementById('cart-drawer');
  if (!host) return;
  host.className = 'hidden fixed inset-0 z-[60]';

  const backdrop = document.createElement('div');
  backdrop.className = 'absolute inset-0 bg-black/40';
  backdrop.addEventListener('click', closeDrawer);

  const panel = document.createElement('aside');
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-modal', 'true');
  panel.setAttribute('aria-labelledby', 'cart-drawer-title');
  panel.className =
    'drawer-panel absolute right-0 top-0 flex h-full w-full max-w-md flex-col bg-[var(--bg-card)] shadow-xl';

  const header = document.createElement('div');
  header.className =
    'flex items-center justify-between border-b border-[var(--bg-secondary)] px-5 py-4';
  const title = document.createElement('h2');
  title.id = 'cart-drawer-title';
  title.className = 'font-display text-xl font-bold text-[var(--text-primary)]';
  title.textContent = 'Tu pedido';
  const close = createButton('Cerrar', 'rounded-full px-3 py-1 text-sm font-semibold', closeDrawer);
  close.setAttribute('aria-label', 'Cerrar resumen del pedido');
  header.append(title, close);

  const list = document.createElement('ul');
  list.className = 'flex-1 overflow-y-auto px-5 py-4';
  list.setAttribute('data-cart-lines', '');

  const empty = document.createElement('p');
  empty.className = 'px-5 py-6 text-center text-sm text-[var(--text-secondary)]';
  empty.setAttribute('data-cart-empty', '');
  empty.textContent = 'Tu pedido está vacío.';

  const footer = document.createElement('div');
  footer.className = 'border-t border-[var(--bg-secondary)] px-5 py-4';
  const label = document.createElement('label');
  label.className = 'block text-sm font-semibold text-[var(--text-primary)]';
  label.setAttribute('for', 'cart-note');
  label.textContent = 'Nota del pedido';
  const noteInput = document.createElement('input');
  noteInput.id = 'cart-note';
  noteInput.type = 'text';
  noteInput.maxLength = 200;
  noteInput.placeholder = 'Ej. sin azúcar, dedicatoria…';
  noteInput.className =
    'mt-2 w-full rounded-xl border border-[var(--bg-secondary)] bg-[var(--bg-primary)] px-3 py-2 text-sm text-[var(--text-primary)]';
  noteInput.addEventListener('input', () => cart.setNote(noteInput.value));

  const checkout = createButton(
    'Enviar pedido por WhatsApp',
    'mt-4 w-full rounded-xl bg-[var(--whatsapp-green)] px-4 py-3 text-sm font-bold text-white',
    runCheckout,
  );
  checkout.setAttribute('data-checkout', '');
  footer.append(label, noteInput, checkout);

  panel.append(header, list, empty, footer);
  host.replaceChildren(backdrop, panel);

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && !host.classList.contains('hidden')) closeDrawer();
  });

  state.drawer = { root: host, list, empty, noteInput, checkout };
}

/** Punto de salida del CTA: SPEC-005 registrará aquí el generador de `wa.me`. */
function runCheckout() {
  if (typeof state.checkoutHandler !== 'function') return;
  const totals = cart.getTotals(state.catalog);
  if (totals.totalItems === 0) return;
  state.checkoutHandler({
    catalog: state.catalog,
    lines: cart.getLines(),
    note: cart.getNote(),
    totals,
  });
}

/** Registra el handler del CTA; sin handler el botón permanece deshabilitado. */
export function setCheckoutHandler(handler) {
  state.checkoutHandler = typeof handler === 'function' ? handler : null;
  renderCartState();
}

/** Sincroniza barra y drawer con el carrito tras cada mutación (R14). */
function renderCartState() {
  if (!state.catalog) return;
  const totals = cart.getTotals(state.catalog);
  const checkoutDisabled = totals.totalItems === 0 || state.checkoutHandler === null;

  if (state.bar) {
    state.bar.count.textContent = `${totals.totalItems} ${
      totals.totalItems === 1 ? 'unidad' : 'unidades'
    }`;
    state.bar.total.textContent = formatRD(totals.totalAmount);
    state.bar.checkout.disabled = checkoutDisabled;
    state.bar.root.classList.toggle('is-visible', totals.totalItems > 0);
    state.bar.root.setAttribute('aria-hidden', String(totals.totalItems === 0));
  }

  if (state.drawer) {
    state.drawer.checkout.disabled = checkoutDisabled;
    // No sobrescribir el valor mientras el usuario escribe (evita saltos del cursor).
    if (document.activeElement !== state.drawer.noteInput) {
      state.drawer.noteInput.value = cart.getNote();
    }
    renderDrawerLines();
  }
}

/** Construye la barra y el drawer una sola vez y los suscribe al carrito. */
export function renderCartUI(catalogData, cartApi) {
  state.catalog = catalogData;
  state.cart = cartApi;

  if (state.cartUiReady) {
    renderCartState();
    return;
  }
  state.cartUiReady = true;

  buildCartBar();
  buildCartDrawer();
  cartApi.subscribe(renderCartState);
  renderCartState();
}
