/**
 * Formato compartido de la SPA.
 * La moneda se deriva de `business.currency` del catálogo (R5); ningún módulo de UI
 * escribe el prefijo "RD$" por su cuenta.
 */

const numberFormat = new Intl.NumberFormat('es-DO', {
  style: 'currency',
  currency: 'DOP',
  maximumFractionDigits: 0,
});

// Valor inicial mientras `app.js` todavía no ha leído el catálogo. Se obtiene del
// propio formateador para no duplicar el símbolo como literal.
const defaultPrefix = numberFormat.format(0).replace(/[\d.,\s\u00A0\u202F]/g, '');
let currencyPrefix = defaultPrefix;

/** Establece el prefijo de moneda usado por `formatRD`. */
export function setCurrencyPrefix(prefix) {
  currencyPrefix =
    typeof prefix === 'string' && prefix.trim() !== '' ? prefix.trim() : defaultPrefix;
}

/**
 * Devuelve `true` solo si `value` es un entero positivo (R-B3, SPEC-008).
 * @param {unknown} value
 * @returns {boolean}
 */
export function isPositiveInteger(value) {
  return Number.isInteger(value) && value > 0;
}

/**
 * Devuelve `true` solo si `value` es una cadena de 10 a 15 dígitos (teléfono
 * WhatsApp normalizado, R-B2, SPEC-008).
 * @param {unknown} value
 * @returns {boolean}
 */
export function isValidPhone(value) {
  return typeof value === 'string' && /^\d{10,15}$/.test(value);
}

/**
 * Devuelve un importe con el prefijo del catálogo y separador de miles sin decimales.
 * @param {number} amount Importe entero en pesos.
 * @returns {string} p. ej. `RD$2,450`.
 */
export function formatRD(amount) {
  if (!Number.isFinite(amount)) {
    return formatRD(0);
  }

  // `Intl` decide dónde va el símbolo y si hay espacio; conservamos solo la parte
  // numérica y le anteponemos el prefijo configurado desde el JSON.
  const amountWithGrouping = numberFormat.format(amount).replace(/[^\d.,-]/g, '');
  return `${currencyPrefix}${amountWithGrouping}`;
}
