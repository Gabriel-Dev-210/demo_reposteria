/**
 * Cliente de búsqueda de sectores con Nominatim (SPEC-010 R-N1…R-N7).
 *
 * No conoce el DOM: construye la URL con `URLSearchParams`, aplica el espaciado
 * mínimo entre peticiones, las cancela por timeout y devuelve resultados
 * normalizados. Las decisiones de visualización (mensajes, lista) viven en
 * `sector-map.js`.
 */

const ENDPOINT = 'https://nominatim.openstreetmap.org/search';
const COOLDOWN_MS = 1000;
const TIMEOUT_MS = 8000;
const RESULT_LIMIT = 5;

/** Último inicio de petición, para respetar el límite de 1 petición/segundo. */
let lastRequestStart = 0;

/** Error con código estable para que la UI elija el aviso sin acoplarse a textos. */
function searchError(code) {
  const error = new Error(code);
  error.code = code;
  return error;
}

/** Construye la URL de forma segura: los valores se append, nunca se interpolan. */
function buildSearchUrl(query) {
  const params = new URLSearchParams();
  params.append('q', query);
  params.append('format', 'jsonv2');
  params.append('limit', String(RESULT_LIMIT));
  params.append('addressdetails', '1');
  params.append('accept-language', 'es');
  params.append('countrycodes', 'do');
  return `${ENDPOINT}?${params.toString()}`;
}

/** Convierte lat/lon a número finito; rechaza nulos y cadenas vacías. */
function toFiniteCoordinate(value) {
  if (typeof value !== 'string' && typeof value !== 'number') return null;
  if (String(value).trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Etiqueta corta (SU-10-4): `name` o primer segmento de `display_name`. */
function toLabel(item) {
  if (typeof item.name === 'string' && item.name.trim() !== '') {
    return item.name.trim();
  }
  const displayName = String(item.display_name ?? '');
  return displayName.split(',')[0].trim();
}

/**
 * Descarta entradas mal formadas antes de que lleguen al mapa.
 * @param {unknown} data
 * @returns {Array<{label: string, lat: number, lon: number, displayName: string}>}
 */
export function normalizeResults(data) {
  if (!Array.isArray(data)) return [];

  const results = [];
  for (const item of data) {
    if (item === null || typeof item !== 'object') continue;
    if (typeof item.display_name !== 'string' || item.display_name.trim() === '') continue;

    const lat = toFiniteCoordinate(item.lat);
    const lon = toFiniteCoordinate(item.lon);
    if (lat === null || lon === null) continue;

    const label = toLabel(item);
    if (label === '') continue;

    results.push({ label, lat, lon, displayName: item.display_name });
  }
  return results;
}

/**
 * Busca sectores. Solo debe llamarse tras una acción explícita del usuario.
 * @param {string} query Texto del campo de búsqueda.
 * @returns {Promise<Array<{label: string, lat: number, lon: number, displayName: string}>>}
 * @throws {{code: 'EMPTY'|'COOLDOWN'|'SEARCH_ERROR'}} Error de búsqueda.
 */
export async function searchSectors(query) {
  if (typeof query !== 'string' || query.trim() === '') {
    throw searchError('EMPTY');
  }

  const startedAt = Date.now();
  if (startedAt - lastRequestStart < COOLDOWN_MS) {
    throw searchError('COOLDOWN');
  }
  lastRequestStart = startedAt;

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);

  try {
    // Sin cabeceras no-cache ni referrer restrictivo: se respeta la Usage Policy.
    const response = await fetch(buildSearchUrl(query.trim()), {
      signal: controller.signal,
      headers: { Accept: 'application/json' },
    });
    if (!response.ok) throw searchError('SEARCH_ERROR');

    let data;
    try {
      data = await response.json();
    } catch {
      throw searchError('SEARCH_ERROR');
    }

    // Sin reintentos: un 429 se informa y se deja pasar el cooldown.
    return normalizeResults(data);
  } catch (error) {
    if (error && typeof error.code === 'string') throw error;
    throw searchError('SEARCH_ERROR');
  } finally {
    clearTimeout(timeoutId);
  }
}
