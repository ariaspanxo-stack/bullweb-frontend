// ═══════════════════════════════════════════════════════════════
// MESERO SERVICE — App Mesero Fase 1
// Todas las llamadas usan el waiterToken (JWT de mesero).
// ═══════════════════════════════════════════════════════════════

import { notifyWaiterPaymentRequired } from './components/WaiterPaymentBlocked';
import { toApiModifiers } from '../../components/restaurant/shared/ModifierGroupsModal'; // HOTFIX 291
// HOTFIX 291: optionId (modelo nuevo) al backend; nombre y precio los pone la BD
const withApiModifiers = <T extends { modifiers?: any[] }>(items: T[]) =>
  items.map((i) => (i.modifiers?.length ? { ...i, modifiers: toApiModifiers(i.modifiers) } : i));

const API_BASE = (import.meta.env.VITE_API_URL as string | undefined) ?? '/api';

function getWaiterHeaders(): Record<string, string> {
  const token  = localStorage.getItem('waiterToken') ?? '';
  const tenant = localStorage.getItem('waiterTenant') ?? '';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    Authorization:  `Bearer ${token}`,
  };

  if (tenant) headers['x-tenant-slug'] = tenant;

  return headers;
}

async function waiterFetch(path: string, init?: RequestInit): Promise<any> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    headers: { ...getWaiterHeaders(), ...(init?.headers ?? {}) },
  });
  const json = await res.json();
  // Hotfix #277: suscripcion vencida -> aviso bloqueante "Contacta al administrador"
  if (res.status === 402) notifyWaiterPaymentRequired(json);
  // HOTFIX 307 (E2E-H3): token rechazado: sale a la pantalla de ingreso con el motivo a la vista, en vez de quedar en una lista vacia
  if (res.status === 401) {
    const tenant = localStorage.getItem('waiterTenant');
    localStorage.setItem('waiterSessionMsg', json.error ?? 'Sesión cerrada. Vuelve a ingresar.');
    localStorage.removeItem('waiterToken');
    localStorage.removeItem('waiterInfo');
    window.location.href = tenant ? `/mesero/login?tenant=${encodeURIComponent(tenant)}` : '/mesero/login';
  }
  // HOTFIX 307 (B4-13): con status, withRetry no reintenta errores de negocio (4xx); solo los de red
  if (!res.ok) throw Object.assign(new Error(json.error ?? json.message ?? 'Error de red'), { status: res.status });
  return json;
}

export interface MeseroHistorialOrder {
  id:        string;
  createdAt: string;
  total:     number;
  status:    string;
  tables: {
    name:   string;
    number: number;
  } | null;
  order_items: {
    id:       string;
    quantity: number;
    products: { name: string } | null;
  }[];
}

export const meseroService = {

  // Cargar mesas con secciones
  getTables: async (): Promise<{ tables: any[]; sections: any[] }> => {
    const d = await waiterFetch('/waiter/tables');
    // El endpoint puede devolver el array directo o un objeto { tables, sections }
    if (Array.isArray(d)) {
      return { tables: d, sections: [] };
    }
    if (d?.tables || d?.data?.tables) {
      const inner = d.tables ? d : d.data;
      return {
        tables:   Array.isArray(inner.tables)   ? inner.tables   : [],
        sections: Array.isArray(inner.sections) ? inner.sections : [],
      };
    }
    return { tables: [], sections: [] };
  },

  // Orden activa de una mesa
  getActiveOrder: async (tableId: string): Promise<any | null> => {
    try {
      const d = await waiterFetch(`/waiter/orders/table/${tableId}/active`);
      // El backend devuelve { success, data: order|null } — desenvolver
      const order = d?.data !== undefined ? d.data : d;
      return order ?? null;
    } catch {
      return null; // mesa sin orden activa
    }
  },

  // Crear orden nueva DINE_IN
  createOrder: async (payload: {
    tableId: string;
    items: { productId: string; quantity: number; modifiers?: any[]; notes?: string }[];
    persons?: number;
    customerId?: string;
    idempotencyKey?: string; // HOTFIX #284: el llamador la crea una vez y la repite en cada reintento
  }): Promise<any> => {
    const d = await waiterFetch('/waiter/orders', {
      method: 'POST',
      body:   JSON.stringify({ type: 'DINE_IN', ...payload, items: withApiModifiers(payload.items), idempotencyKey: payload.idempotencyKey ?? crypto.randomUUID() }),
    });
    return d?.data !== undefined ? d.data : d;
  },

  // Agregar ítems a orden existente
  addItems: async (
    orderId: string,
    items: { productId: string; quantity: number; modifiers?: any[]; notes?: string; idempotencyKey?: string }[]
  ): Promise<any> => {
    return waiterFetch(`/waiter/orders/${orderId}/items`, {
      method: 'POST',
      body:   JSON.stringify({ items: withApiModifiers(items) }),
    });
  },

  // Quitar un ítem de la orden
  removeItem: async (orderId: string, itemId: string): Promise<any> => {
    return waiterFetch(`/waiter/orders/${orderId}/items/${itemId}`, { method: 'DELETE' });
  },

  // Solicitar la cuenta (nota en la orden → backend emite bill.requested por WebSocket)
  // LOTE 323 (B4-14): ruta propia: agrega la marca sin pisar la nota del pedido y avisa al POS
  requestBill: async (orderId: string): Promise<any> => {
    return waiterFetch(`/waiter/orders/${orderId}/request-bill`, { method: 'POST' });
  },

  // LOTE 323 (Agregar cliente): alta acotada (telefono + nombre) y se liga al pedido abierto
  addCustomer: async (payload: { phone: string; name: string; orderId?: string | null }): Promise<{ customerId: string; name: string; existed: boolean }> => {
    const r = await waiterFetch('/waiter/customers', { method: 'POST', body: JSON.stringify(payload) });
    return r?.data;
  },

  // Cargar categorías
  getCategories: async (): Promise<any[]> => {
    const d = await waiterFetch('/waiter/menu/categories');
    if (Array.isArray(d)) return d;
    if (Array.isArray(d?.data)) return d.data;
    return [];
  },

  // Cargar productos
  getProducts: async (categoryId?: string, search?: string): Promise<any[]> => {
    const p = new URLSearchParams();
    if (categoryId) p.set('categoryId', categoryId);
    if (search)     p.set('search', search);
    const qs = p.toString() ? `?${p}` : '';
    const d = await waiterFetch(`/waiter/menu/products${qs}`);
    if (Array.isArray(d))              return d;
    if (Array.isArray(d?.data))        return d.data;
    if (Array.isArray(d?.products))    return d.products;
    if (Array.isArray(d?.data?.products)) return d.data.products;
    return [];
  },

  // Mesas ocupadas con su orden activa (para Mis Órdenes)
  getOccupiedTablesWithOrders: async (): Promise<any[]> => {
    const d = await waiterFetch('/waiter/tables?status=OCCUPIED');
    const tables: any[] =
      Array.isArray(d)            ? d
      : Array.isArray(d?.tables)  ? d.tables
      : Array.isArray(d?.data?.tables) ? d.data.tables
      : [];

    const results = await Promise.allSettled(
      tables.map(async (table: any) => {
        try {
          const orderData = await waiterFetch(`/waiter/orders/table/${table.id}/active`);
          // El backend devuelve { success, data: order } — desenvolver igual que getActiveOrder
          const order = orderData?.data !== undefined ? orderData.data : orderData;
          return { ...table, activeOrder: order ?? null };
        } catch {
          return { ...table, activeOrder: null };
        }
      })
    );

    return results
      .filter(r => r.status === 'fulfilled')
      .map((r: any) => r.value)
      .filter((t: any) => t.activeOrder !== null);
  },

  // Split de cuenta por items
  splitBill: async (
    orderId: string,
    items:   { itemId: string; quantity: number }[]
  ): Promise<{ originalOrder: any; newOrder: any }> => {
    return waiterFetch(`/waiter/orders/${orderId}/split`, {
      method: 'POST',
      body:   JSON.stringify({ items }),
    });
  },

  // Transferencia completa de mesa
  transferOrder: async (
    fromTableId: string,
    toTableId:   string,
  ): Promise<any> => {
    return waiterFetch('/waiter/orders/transfer', {
      method: 'POST',
      body:   JSON.stringify({ fromTableId, toTableId, transferType: 'full' }),
    });
  },

  // Historial del mesero logueado (solo PAID)
  getMyOrders: async (params: {
    waiterId: string;
    dateFrom?: string;
    dateTo?:   string;
    page?:     number;
    perPage?:  number;
  }): Promise<{ orders: MeseroHistorialOrder[]; meta: { total: number; page: number; perPage: number } }> => {
    const p = new URLSearchParams();
    p.set('waiterId', params.waiterId);
    p.set('status',   'PAID');
    p.set('page',     String(params.page    ?? 1));
    p.set('perPage',  String(params.perPage ?? 30));
    if (params.dateFrom) p.set('dateFrom', params.dateFrom);
    if (params.dateTo)   p.set('dateTo',   params.dateTo);
    return waiterFetch(`/waiter/orders?${p}`);
  },

  // ── Medios de pago activos del tenant (waiter JWT) — HOTFIX 293 ──
  getPaymentMethods: async (): Promise<{ id: string; name: string }[]> => {
    const d = await waiterFetch('/waiter/payment-methods');
    return Array.isArray(d?.data) ? d.data : [];
  },

  // ── Cobrar orden (waiter JWT) ─────────────────────────────
  chargeOrder: async (
    orderId:  string,
    opts:     { paymentMethodId?: string; paymentMethod?: string; discountPct?: number } // HOTFIX 293
  ): Promise<any> => {
    return waiterFetch(`/waiter/orders/${orderId}/charge`, {
      method: 'POST',
      body:   JSON.stringify(opts),
    });
  },

  // ── Cerrar mesa sin cobrar (waiter JWT) ───────────────────
  closeTable: async (tableId: string): Promise<void> => {
    await waiterFetch(`/waiter/tables/${tableId}/close`, { method: 'DELETE' });
  },

  // LOTE UX3 (#3): tras la hoja de cobro, confirma si el pedido quedo pagado (cobro) o no (cerrar sin cobrar,
  // pedir la cuenta); el mas reciente de la mesa va primero. Devuelve null si no esta pagado (lanza si falla la consulta).
  getPaidOrder: async (orderId: string, tableId: string): Promise<{ id: string; total: number } | null> => {
    const p = new URLSearchParams({ status: 'PAID', tableId, page: '1', perPage: '10' });
    const r = await waiterFetch(`/waiter/orders?${p}`);
    const list: any[] = Array.isArray(r?.orders) ? r.orders : [];
    const o = list.find(x => x?.id === orderId);
    return o ? { id: String(o.id), total: Number(o.total) || 0 } : null;
  },

  // ── Solicitar impresión de boleta (waiter JWT) ────────────
  // LOTE 323 (B3-04): kind 'precuenta' (pre-cuenta) o 'receipt' (boleta); responde cuantos trabajos se encolaron
  printReceipt: async (orderId: string, kind: 'precuenta' | 'receipt' = 'receipt'): Promise<{ queued: number; trigger: string }> => {
    const r = await waiterFetch(`/waiter/orders/${orderId}/print`, { method: 'POST', body: JSON.stringify({ kind }) });
    return r?.data ?? { queued: 0, trigger: kind };
  },
};
