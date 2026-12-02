/**
 * Generador del mensaje y deep link de WhatsApp (SPEC-005).
 *
 * `buildWhatsAppMessage` produce el texto plano exacto a partir del carrito y del
 * catálogo; `openWhatsApp` lo codifica una sola vez y abre el enlace oficial
 * `https://wa.me/{phone}?text={encoded}` en una pestaña nueva.
 *
 * No se guarda ningún dato del cliente; la nota se trata como texto plano y se
 * codifica al construir la URL (R9, R10).
 */

import { formatRD } from './utils.js';

function findProduct(catalog, productId) {
  const products = Array.isArray(catalog?.products) ? catalog.products : [];
  return products.find((product) => product?.id === productId) ?? null;
}

function findVariant(product, variantId) {
  const variants = Array.isArray(product?.variants) ? product.variants : [];
  return variants.find((variant) => variant?.id === variantId) ?? null;
}

/**
 * Normaliza el teléfono del negocio: elimina `+`, espacios y guiones. Devuelve
 * solo dígitos, o `''` si el resultado no es un teléfono válido.
 */
export function normalizePhone(raw) {
  if (typeof raw !== 'string') return '';
  const stripped = raw.replace(/[+\s-]/g, '');
  return /^\d{10,15}$/.test(stripped) ? stripped : '';
}

/**
 * Construye el mensaje de texto exacto del pedido.
 * @param {object} catalog Catálogo ya validado.
 * @param {object} cart Módulo/objeto con `getLines`, `getTotals`, `getNote`.
 * @returns {string} Mensaje sin codificar (LF como separador).
 */
export function buildWhatsAppMessage(catalog, cart) {
  const business =
    catalog?.business !== null && typeof catalog?.business === 'object'
      ? catalog.business
      : {};
  const businessName = typeof business.name === 'string' ? business.name : '';

  const lines = typeof cart?.getLines === 'function' ? cart.getLines() : [];
  const totals =
    typeof cart?.getTotals === 'function'
      ? cart.getTotals(catalog)
      : { totalItems: 0, totalAmount: 0 };
  const rawNote = typeof cart?.getNote === 'function' ? cart.getNote() : '';
  // R-W3: solo se normaliza una cadena real; cualquier otro tipo se trata como vacío.
  const note =
    typeof rawNote === 'string' ? rawNote.replace(/\r\n?/g, '\n').trim() : '';

  const itemLines = [];
  for (const line of Array.isArray(lines) ? lines : []) {
    if (
      !line ||
      typeof line.productId !== 'string' ||
      typeof line.variantId !== 'string'
    ) {
      continue;
    }
    const quantity =
      Number.isInteger(line.quantity) && line.quantity > 0 ? line.quantity : 0;
    if (quantity <= 0) continue;

    const product = findProduct(catalog, line.productId);
    const variant = product ? findVariant(product, line.variantId) : null;
    if (!product || !variant) {
      console.warn(
        `[whatsapp] Línea omitida: producto o variante inexistente (${line.productId}/${line.variantId}).`,
      );
      continue;
    }
    if (typeof variant.price !== 'number' || !Number.isFinite(variant.price)) {
      console.warn(
        `[whatsapp] Línea omitida: precio inválido para ${line.productId}/${line.variantId}.`,
      );
      continue;
    }

    itemLines.push(
      `- ${quantity}x ${product.name} (${variant.label}) — ${formatRD(variant.price * quantity)}`,
    );
  }

  const parts = [];
  parts.push(`Hola ${businessName}! Quiero hacer este pedido:`);
  parts.push('');
  parts.push(...itemLines);
  parts.push('');
  parts.push(`*Total estimado: ${formatRD(totals.totalAmount)}*`);
  // R-W4/R-W5: la nota es la última línea, solo si aporta texto.
  if (note !== '') {
    parts.push(`Nota: ${note}`);
  }

  return parts.join('\n');
}

/**
 * Codifica el mensaje una sola vez y abre el deep link en una pestaña nueva.
 * @param {string} message Mensaje sin codificar.
 * @param {object} catalog Catálogo ya validado (aporta el teléfono).
 * @param {object} [cart] Carrito opcional para revalidar `totalItems === 0`.
 */
export function openWhatsApp(message, catalog, cart = null) {
  // R12: no construir URL ni abrir con 0 ítems.
  if (cart && typeof cart.getTotals === 'function') {
    const totals = cart.getTotals(catalog);
    if (!totals || totals.totalItems === 0) return;
  }
  if (typeof message !== 'string' || !/(^|\n)- /.test(message)) {
    return;
  }

  const business =
    catalog?.business !== null && typeof catalog?.business === 'object'
      ? catalog.business
      : {};
  const phone = normalizePhone(business.whatsappPhone);
  if (!phone) {
    console.warn('[whatsapp] Número de WhatsApp inválido o ausente; no se abre el enlace.');
    return;
  }

  // R9: una sola codificación al final.
  let encoded;
  try {
    if (typeof message.isWellFormed === 'function' && !message.isWellFormed()) {
      throw new Error('mensaje no well-formed');
    }
    encoded = encodeURIComponent(message);
  } catch (error) {
    console.warn('[whatsapp] No se pudo codificar el mensaje:', error);
    return;
  }

  // SU-08-4: aviso si el texto codificado supera el límite práctico (4096).
  // No bloquea el envío; solo informa al desarrollador/consola.
  if (encoded.length > 4096) {
    console.warn(
      `[whatsapp] Texto codificado demasiado largo (${encoded.length} caracteres; límite 4096).`,
    );
  }

  const url = `https://wa.me/${phone}?text=${encoded}`;

  const cta = document.getElementById('whatsapp-cta');
  if (!cta) {
    console.warn('[whatsapp] No se encontró #whatsapp-cta en el DOM.');
    return;
  }

  cta.href = url;
  cta.setAttribute('target', '_blank');
  cta.setAttribute('rel', 'noopener noreferrer');
  cta.click();
}
