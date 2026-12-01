/**
 * Estado del carrito (SPEC-004, SPEC-009).
 *
 * Una línea por (producto, variante). El precio NUNCA se guarda aquí: se consulta
 * siempre en el catálogo, de modo que un cambio de precio en `catalog.json` se
 * refleja al recargar (R7, R-C1d). Junto a las líneas se persiste la versión del
 * catálogo; si cambia al restaurar, el carrito se descarta (R-C1b). El módulo no
 * conoce el DOM: solo expone operaciones.
 */

const STORAGE_KEY = 'miga-suspiro-cart-v1';

/** @type {Array<{productId: string, variantId: string, quantity: number}>} */
let lines = [];
/** @type {string} */
let note = '';
/** @type {string | null} Versión del catálogo con la que se guarda el estado. */
let currentVersion = null;
/** @type {Set<Function>} */
const listeners = new Set();

/** Identidad de una línea: dos variantes del mismo producto no se mezclan (R1). */
export function getLineKey(productId, variantId) {
  return `${productId}::${variantId}`;
}

function getStorage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    // Algunos navegadores lanzan al acceder a localStorage (modo privado, cookies bloqueadas).
    return null;
  }
}

function saveState() {
  const storage = getStorage();
  if (!storage) return;
  try {
    storage.setItem(STORAGE_KEY, JSON.stringify({ lines, note, version: currentVersion }));
  } catch (error) {
    // QuotaExceededError u otros: la app sigue funcionando en memoria (R9, caso borde).
    console.warn('[carrito] No se pudo guardar en localStorage; se continúa en memoria.', error);
  }
}

function notify() {
  for (const listener of listeners) {
    try {
      listener();
    } catch (error) {
      console.warn('[carrito] Falló un suscriptor al notificar el cambio.', error);
    }
  }
}

function isValidLine(line) {
  return (
    line !== null &&
    typeof line === 'object' &&
    typeof line.productId === 'string' &&
    line.productId !== '' &&
    typeof line.variantId === 'string' &&
    line.variantId !== '' &&
    Number.isInteger(line.quantity) &&
    line.quantity > 0
  );
}

function isValidReference(product, variant) {
  return (
    product !== null &&
    typeof product === 'object' &&
    typeof product.id === 'string' &&
    variant !== null &&
    typeof variant === 'object' &&
    typeof variant.id === 'string'
  );
}

function findLine(productId, variantId) {
  const key = getLineKey(productId, variantId);
  return lines.find((line) => getLineKey(line.productId, line.variantId) === key) ?? null;
}

function buildValidLineKeys(catalog) {
  const keys = new Set();
  const products = Array.isArray(catalog?.products) ? catalog.products : [];
  for (const product of products) {
    if (!product || typeof product.id !== 'string') continue;
    const variants = Array.isArray(product.variants) ? product.variants : [];
    for (const variant of variants) {
      if (!variant || typeof variant.id !== 'string') continue;
      keys.add(getLineKey(product.id, variant.id));
    }
  }
  return keys;
}

/**
 * Lee y valida la forma del estado guardado. Un valor corrupto se descarta en
 * silencio: la app arranca vacía sin excepciones ni errores en consola (R10, CA-9).
 * `version` puede faltar: se devuelve tal cual y `restoreCart` lo trata como
 * versión desconocida (R-C1e), sin lanzar.
 * @returns {{lines: Array, note: string, version?: string} | null}
 */
function readStoredState() {
  const storage = getStorage();
  if (!storage) return null;

  let raw;
  try {
    raw = storage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;

  try {
    const parsed = JSON.parse(raw);
    if (
      parsed === null ||
      typeof parsed !== 'object' ||
      !Array.isArray(parsed.lines) ||
      typeof parsed.note !== 'string'
    ) {
      return null;
    }
    // Sin validación de `version`: un payload antiguo sin ese campo se acepta
    // aquí y se descarta en restoreCart por versión desconocida (R-C1e).
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Restaura el carrito validando cada id contra el catálogo (§7: un id inexistente
 * se descarta) y comprobando la versión persistida (R-C1b, R-C1e). Si la versión
 * cambió o es desconocida, se empieza vacío y se avisa en consola. Se llama una
 * vez, justo después de cargar `catalog.json`.
 * @param {object} catalog Catálogo ya validado por `app.js`.
 * @param {string} version Versión derivada del catálogo por `app.js`.
 */
export function restoreCart(catalog, version) {
  currentVersion = typeof version === 'string' ? version : null;
  const validKeys = buildValidLineKeys(catalog);
  const stored = readStoredState();

  lines = [];
  note = '';

  if (stored && currentVersion !== null && stored.version === currentVersion) {
    note = stored.note;
    for (const candidate of stored.lines) {
      if (!isValidLine(candidate)) continue;
      const key = getLineKey(candidate.productId, candidate.variantId);
      if (!validKeys.has(key)) continue;

      const existing = findLine(candidate.productId, candidate.variantId);
      if (existing) {
        existing.quantity += candidate.quantity;
      } else {
        lines.push({
          productId: candidate.productId,
          variantId: candidate.variantId,
          quantity: candidate.quantity,
        });
      }
    }
  } else if (stored) {
    console.warn(
      '[carrito] Versión del catálogo cambiada o desconocida; se descarta el carrito guardado.',
    );
  }

  notify();
}

/** Incrementa en 1 la cantidad de la variante indicada (R2). */
export function add(product, variant) {
  if (!isValidReference(product, variant)) return;

  const existing = findLine(product.id, variant.id);
  if (existing) {
    existing.quantity += 1;
  } else {
    lines.push({ productId: product.id, variantId: variant.id, quantity: 1 });
  }
  saveState();
  notify();
}

/** Resta 1; si llega a 0, elimina la línea (R3). */
export function remove(product, variant) {
  if (!isValidReference(product, variant)) return;

  const existing = findLine(product.id, variant.id);
  if (!existing) return;

  existing.quantity -= 1;
  if (existing.quantity <= 0) {
    lines = lines.filter((line) => line !== existing);
  }
  saveState();
  notify();
}

/** Elimina la línea completa, usado por el botón "Eliminar" del drawer. */
export function removeLine(product, variant) {
  if (!isValidReference(product, variant)) return;

  const nextLines = lines.filter(
    (line) => getLineKey(line.productId, line.variantId) !== getLineKey(product.id, variant.id),
  );
  if (nextLines.length === lines.length) return;

  lines = nextLines;
  saveState();
  notify();
}

/** Devuelve 0 cuando la variante no está en el carrito (R4). */
export function getQuantity(productId, variantId) {
  return findLine(productId, variantId)?.quantity ?? 0;
}

/** Copia de las líneas en orden de inserción; al eliminar y reagregar, van al final (R5). */
export function getLines() {
  return lines.map((line) => ({ ...line }));
}

/**
 * Totales puros derivados del catálogo (R6, R7).
 * @returns {{totalItems: number, totalAmount: number}}
 */
export function getTotals(catalog) {
  const products = Array.isArray(catalog?.products) ? catalog.products : [];
  let totalItems = 0;
  let totalAmount = 0;

  for (const line of lines) {
    totalItems += line.quantity;
    const product = products.find((candidate) => candidate?.id === line.productId);
    const variant = Array.isArray(product?.variants)
      ? product.variants.find((candidate) => candidate?.id === line.variantId)
      : null;
    if (
      variant &&
      typeof variant.price === 'number' &&
      Number.isInteger(variant.price) &&
      variant.price > 0
    ) {
      const contribution = variant.price * line.quantity;
      if (Number.isFinite(contribution)) {
        totalAmount += contribution;
      }
    }
  }

  return { totalItems, totalAmount };
}

/** Guarda la nota como texto plano (R8): sin HTML ni interpretación. */
export function setNote(text) {
  note = typeof text === 'string' ? text : '';
  saveState();
  notify();
}

export function getNote() {
  return note;
}

/** Vacía líneas y nota (R9). */
export function clear() {
  lines = [];
  note = '';
  saveState();
  notify();
}

/**
 * Registra un suscriptor y devuelve una función para darse de baja.
 * El contrato mínimo es `subscribe(listener) -> void`; el valor devuelto es un
 * extra que permite a cada tarjeta liberar su listener al cambiar de filtro.
 */
export function subscribe(listener) {
  if (typeof listener !== 'function') return () => {};
  listeners.add(listener);
  return () => listeners.delete(listener);
}
