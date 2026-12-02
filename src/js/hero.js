/**
 * Hidratación del hero de marca (SPEC-012 §5.3, SPEC-013 §5.3).
 *
 * Vuelca `business.name`, `business.tagline` y `business.location` con
 * `textContent` y controla `data-state` del `<header id="brand-hero">`.
 * La ubicación, además, se convierte en un enlace a Google Maps solo cuando es
 * válida (R-M1…R-M8). Sin listeners, sin HTML construido por cadenas, sin
 * peticiones de red y sin persistencia.
 */

/** Campos textuales simples: clave del negocio → id del nodo en el marcado. */
const FIELDS = [
  ['name', 'brand-hero-title'],
  ['tagline', 'brand-hero-tagline'],
];

/** Base oficial de Maps URLs (acción *Search*, `api=1` obligatorio). */
const MAPS_SEARCH_URL = 'https://www.google.com/maps/search/?api=1&query=';

/**
 * Construye la URL de búsqueda de Google Maps para una ubicación (R-M1, R-M2).
 * Función pura: nunca lanza.
 *
 * @param {unknown} location Valor de `business.location` (no confiable).
 * @returns {string} URL absoluta, o `''` si no hay ubicación válida.
 */
export function buildMapsUrl(location) {
  if (typeof location !== 'string') return '';
  const query = location.trim();
  if (query === '') return '';

  try {
    return `${MAPS_SEARCH_URL}${encodeURIComponent(query)}`;
  } catch {
    // `URIError` por surrogate suelto: se degrada a "sin enlace" (R-M2).
    return '';
  }
}

/**
 * Normaliza un campo del negocio: solo cadenas con contenido cuentan (R-H2).
 * @param {object} business Objeto del catálogo (puede ser inválido).
 * @param {string} key Nombre del campo.
 * @returns {string} Texto listo para el DOM, o `''` si se trata como ausente.
 */
function readField(business, key) {
  const value = business[key];
  return typeof value === 'string' && value.trim() !== '' ? value : '';
}

/** Muestra u oculta un nodo con el atributo global `hidden` (R-H2, R-M3). */
function toggleHidden(node, hidden) {
  if (hidden) {
    node.setAttribute('hidden', '');
  } else {
    node.removeAttribute('hidden');
  }
}

/**
 * Escribe la ubicación y, si es válida, la convierte en enlace a Google Maps.
 *
 * Degradación tolerante a marcado incompleto (R-M6): si falta el enlace o el
 * `span` de texto, la ubicación se escribe como texto plano en el `<p>`.
 *
 * @param {Document} doc Documento donde viven los nodos.
 * @param {unknown} location Valor de `business.location`.
 */
function hydrateLocation(doc, location) {
  const paragraph = doc.getElementById('brand-hero-location');
  if (!paragraph) return;

  const link = doc.getElementById('brand-hero-location-link');
  const text = doc.getElementById('brand-hero-location-text');
  const value = typeof location === 'string' ? location.trim() : '';

  if (!link || !text) {
    paragraph.textContent = value;
    toggleHidden(paragraph, value === '');
    return;
  }

  text.textContent = value;

  const url = buildMapsUrl(location);
  if (url === '') {
    // Sin ubicación válida: el enlace queda sin `href`, `hidden`, y el `<p>` oculto.
    link.removeAttribute('href');
    toggleHidden(link, true);
    toggleHidden(paragraph, true);
    return;
  }

  link.setAttribute('href', url);
  toggleHidden(link, false);
  toggleHidden(paragraph, false);
}

/**
 * Escribe el copy del hero y ajusta su estado visual (R-H1…R-H5).
 * Idempotente: repetir la llamada deja el mismo DOM y el mismo texto.
 *
 * @param {object} business `catalog.business` ya validado.
 * @param {Document} [doc] Documento donde buscar los nodos (por defecto `document`).
 * @returns {'ready' | 'empty'} Estado aplicado al hero.
 */
export function hydrateHero(business, doc = document) {
  const source = business !== null && typeof business === 'object' ? business : {};
  const values = {};
  for (const [key] of FIELDS) {
    values[key] = readField(source, key);
  }

  const header = doc.getElementById('brand-hero');

  if (header) {
    for (const [key, id] of FIELDS) {
      const node = doc.getElementById(id);
      if (!node) continue;
      const value = values[key];
      node.textContent = value;
      toggleHidden(node, value === '');
    }
  }

  hydrateLocation(doc, source.location);

  // El estado se aplica después de escribir el texto para no parpadear (R-H4).
  const state = values.name === '' ? 'empty' : 'ready';
  if (header) {
    header.setAttribute('data-state', state);
  }

  return state;
}
