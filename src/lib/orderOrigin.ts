// LOTE-ORIGEN: de donde vino un pedido. El backend lo guarda en orders.source (QR_CARTA, ubereats, rappi, pedidosya; null = manual).
export type OrderOrigin = 'MANUAL' | 'QR' | 'UBER' | 'RAPPI' | 'PEDIDOSYA' | 'JUSTEAT';
export type OriginFilter = 'ALL' | 'QR' | 'MANUAL' | 'APPS';

/** Cobro del reparto calculado por el servidor. null = no se afirma nada (apps, anulados). */
export interface Cobro { paid: boolean; due: number; method: string | null; transfer?: boolean } // transfer (LOTE-ORIGEN-B): por verificar, no por cobrar

const APPS: Record<string, OrderOrigin> = { ubereats: 'UBER', rappi: 'RAPPI', pedidosya: 'PEDIDOSYA', justeat: 'JUSTEAT' };

export const ORIGIN_LABELS: Record<OrderOrigin, string> = {
  MANUAL: '', QR: 'Carta QR', UBER: 'Uber Eats', RAPPI: 'Rappi', PEDIDOSYA: 'PedidosYa', JUSTEAT: 'Just Eat',
};

export function originOf(o: { source?: string | null; platform?: string | null } | null | undefined): OrderOrigin {
  if (o?.source === 'QR_CARTA') return 'QR';
  return APPS[String(o?.platform ?? o?.source ?? '').toLowerCase()] ?? 'MANUAL';
}

export function matchesOrigin(origin: OrderOrigin | undefined, filter: OriginFilter): boolean {
  const o = origin ?? 'MANUAL';
  if (filter === 'ALL') return true;
  if (filter === 'APPS') return o !== 'QR' && o !== 'MANUAL';
  return o === filter;
}
