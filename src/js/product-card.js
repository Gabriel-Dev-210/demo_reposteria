/**
 * Tarjeta de producto con selector de variantes (SPEC-003).
 * Todo el texto se inserta con `textContent` / `setAttribute`: nunca `innerHTML`.
 */

import { formatRD } from './utils.js';

const ALLOWED_IMAGE_PREFIXES = ['https://', './', '../'];

/** @type {WeakMap<HTMLElement, Function>} Suscripción al carrito por tarjeta. */
const disposers = new WeakMap();

function isSafeImage(value) {
  if (typeof value !== 'string' || value === '') return false;
  const lower = value.toLowerCase();
  if (lower.startsWith('javascript:') || lower.startsWith('data:') || lower.startsWith('vbscript:')) return false;
  if (value.startsWith('//')) return false; // protocol-relative
  return (
    ALLOWED_IMAGE_PREFIXES.some((prefix) => value.startsWith(prefix)) ||
    (!value.includes(':') && !value.startsWith('/')) // bare relative (assets/...)
  );
}

/** Un precio inválido se descarta antes de llamar a `formatRD` (O-1). */
function isValidVariant(variant) {
  return (
    variant !== null &&
    typeof variant === 'object' &&
    typeof variant.id === 'string' &&
    variant.id !== '' &&
    typeof variant.label === 'string' &&
    typeof variant.price === 'number' &&
    Number.isFinite(variant.price) &&
    variant.price > 0
  );
}

function createActionButton(label, className, onClick) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  button.addEventListener('click', onClick);
  return button;
}

/**
 * Libera la suscripción al carrito de una tarjeta antes de retirarla del grid.
 * Evita acumular listeners al cambiar de filtro.
 */
export function disposeProductCard(element) {
  const dispose = disposers.get(element);
  if (typeof dispose === 'function') dispose();
  disposers.delete(element);
}

/**
 * Construye la tarjeta de un producto.
 *
 * @param {object} product Producto del catálogo.
 * @param {object} cart    API de `cart.js` (expone `getQuantity` y `subscribe`).
 * @param {{onAdd: Function, onRemove: Function}} actions Callback de las acciones.
 * @returns {HTMLElement}
 */
export function createProductCard(product, cart, actions = {}) {
  if (!product || typeof product !== 'object') {
    throw new TypeError('createProductCard espera un producto del catálogo.');
  }

  const productName = typeof product.name === 'string' ? product.name : '';
  const article = document.createElement('article');
  article.setAttribute('data-product-id', typeof product.id === 'string' ? product.id : '');
  article.className =
    'product-card flex flex-col overflow-hidden rounded-2xl bg-[var(--bg-card)] shadow-[0_4px_20px_rgba(59,35,20,0.08)]';

  // Imagen 4:3, carga diferida y badge opcional (R1, R2, R3).
  const media = document.createElement('div');
  media.className =
    'product-card__media relative aspect-[4/3] overflow-hidden bg-[var(--bg-secondary)]';
  const image = document.createElement('img');
  image.className = 'product-card__image h-full w-full object-cover';
  image.setAttribute('loading', 'lazy');
  image.setAttribute('alt', productName);
  if (isSafeImage(product.image)) {
    image.src = product.image;
  } else {
    console.warn(`[tarjeta ${String(product.id)}] Imagen no permitida; no se asignó src.`);
  }
  media.appendChild(image);

  if (typeof product.badge === 'string' && product.badge !== '') {
    const badge = document.createElement('span');
    badge.className =
      'product-card__badge absolute left-3 top-3 rounded-full bg-[var(--accent-gold)] px-3 py-1 text-xs font-semibold text-white shadow';
    badge.textContent = product.badge;
    media.appendChild(badge);
  }
  article.appendChild(media);

  const body = document.createElement('div');
  body.className = 'product-card__body flex flex-1 flex-col gap-3 p-4';

  const title = document.createElement('h3');
  title.className = 'font-display text-lg font-bold leading-tight text-[var(--text-primary)]';
  title.textContent = productName;

  const description = document.createElement('p');
  description.className = 'line-clamp-2 text-sm text-[var(--text-secondary)]';
  description.textContent = typeof product.description === 'string' ? product.description : '';

  body.append(title, description);

  // Pills: una por variante válida; la primera queda activa (SU-10, R5, R6).
  const variants = Array.isArray(product.variants) ? product.variants.filter(isValidVariant) : [];
  if (variants.length === 0) {
    console.warn(`[tarjeta ${String(product.id)}] Sin variantes válidas; acción deshabilitada.`);
  }
  let activeVariant = variants[0] ?? null;

  const group = document.createElement('div');
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', `Porciones de ${productName}`);
  group.className = 'flex flex-wrap gap-2';

  const pills = variants.map((variant) => {
    const pill = document.createElement('button');
    pill.type = 'button';
    pill.className = 'variant-pill';
    pill.textContent = variant.label;
    pill.setAttribute('data-variant-id', variant.id);
    pill.setAttribute('aria-pressed', String(variant.id === activeVariant.id));
    pill.addEventListener('click', () => selectVariant(variant));
    group.appendChild(pill);
    return { pill, variant };
  });
  body.appendChild(group);

  const price = document.createElement('div');
  price.className = 'price text-xl font-bold text-[var(--text-primary)]';
  price.setAttribute('data-price', '');
  body.appendChild(price);

  const action = document.createElement('div');
  action.className = 'mt-auto flex items-center gap-2';
  body.appendChild(action);
  article.appendChild(body);

  function selectVariant(variant) {
    activeVariant = variant;
    for (const { pill, variant: pillVariant } of pills) {
      pill.setAttribute('aria-pressed', String(pillVariant.id === activeVariant.id));
    }
    renderPrice();
    renderAction();
  }

  function renderPrice() {
    price.textContent = activeVariant ? formatRD(activeVariant.price) : '';
  }

  function renderAction() {
    action.replaceChildren();

    if (!activeVariant) {
      const disabled = createActionButton('+ Agregar', actionClass(), () => {});
      disabled.disabled = true;
      action.appendChild(disabled);
      return;
    }

    const quantity = cart.getQuantity(product.id, activeVariant.id);
    if (quantity === 0) {
      action.appendChild(
        createActionButton('+ Agregar', actionClass(), () => actions.onAdd?.(product, activeVariant)),
      );
      return;
    }

    const minus = createActionButton('-', actionClass(), () =>
      actions.onRemove?.(product, activeVariant),
    );
    minus.setAttribute('aria-label', `Quitar una unidad de ${activeVariant.label}`);

    const count = document.createElement('span');
    count.className = 'min-w-[2ch] text-center text-sm font-semibold tabular-nums';
    count.textContent = String(quantity);

    const plus = createActionButton('+', actionClass(), () => actions.onAdd?.(product, activeVariant));
    plus.setAttribute('aria-label', `Agregar una unidad de ${activeVariant.label}`);

    action.append(minus, count, plus);
  }

  function actionClass() {
    return 'product-card__action rounded-full bg-[var(--accent-cta)] px-4 py-2 text-sm font-semibold text-white transition-colors hover:bg-[var(--accent-cta-hover)]';
  }

  renderPrice();
  renderAction();

  // SPEC-004 R14: el control de la tarjeta se actualiza también cuando el
  // carrito cambia desde el drawer, no solo cuando se pulsa dentro de la tarjeta.
  disposers.set(article, cart.subscribe(renderAction));

  return article;
}
