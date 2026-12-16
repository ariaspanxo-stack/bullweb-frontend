// LOTE UX2-COBRO: un intento de cobro conserva su clave (y la orden creada) hasta que el cobro sale bien.
// Cada fila deriva su clave: `${key}:tip:${i}` y `${key}:pay:${i}`; el backend responde 200 con el pago ya
// registrado si la clave se repite, asi un reintento tras un corte de red no duplica pagos ni propinas.

export interface CobroIntento {
  key: string;
  /** Orden creada dentro del intento (mesa sin orden previa): el reintento la reutiliza */
  orderId?: string;
}

export const MSG_RED_PERDIDA = 'Se perdió la conexión. Revisando qué pagos quedaron registrados…';

export function nuevoIntento(): CobroIntento {
  const key = typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
  return { key };
}

export const claveFila = (intento: CobroIntento | undefined, tipo: 'tip' | 'pay', i: number) =>
  intento ? `${intento.key}:${tipo}:${i}` : undefined;

/** Error sin respuesta del servidor (fetch rechazado o timeout): no se sabe qué quedó registrado */
export function esErrorDeRed(e: any): boolean {
  if (!e) return false;
  if (typeof e.status === 'number' && e.status > 0) return false;
  if (e.isTimeout || e.name === 'NetworkTimeout') return true;
  if (e instanceof TypeError) return true;
  return /failed to fetch|networkerror|load failed|network request failed|err_internet|err_network/i.test(String(e.message ?? ''));
}
