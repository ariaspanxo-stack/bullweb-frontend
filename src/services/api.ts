const API_BASE_URL = import.meta.env.VITE_API_URL || 'http://localhost:4200/api';

// ── Refresh-token guard ──────────────────────────────────────────────────────
// Evita bucles infinitos: solo un intento de refresh por vez.
let _isRefreshing = false;

async function _tryRefreshToken(): Promise<string | null> {
  const currentToken = localStorage.getItem('bullweb_token');
  if (!currentToken) return null;
  try {
    const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
      method:  'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${currentToken}` },
    });
    if (!res.ok) return null;
    const body = await res.json();
    const newToken: string | undefined = body?.data?.token ?? body?.token;
    if (newToken) {
      localStorage.setItem('bullweb_token', newToken);
      return newToken;
    }
    return null;
  } catch {
    return null;
  }
}

function _forceLogout(): void {
  // Hotfix #129 (HUECO B): si el logout forzado ocurre durante el polling de
  // /pago-resultado, redirigir a /login en vez de '/' — la remontura de la SPA
  // mataba el interval sin estado final y la página revivía en 'confirmando'.
  if (
    typeof window !== 'undefined' &&
    window.location.pathname.startsWith('/pago-resultado') &&
    sessionStorage.getItem('pago_resultado_poll') === '1'
  ) {
    sessionStorage.removeItem('pago_resultado_poll');
    window.location.href = '/login';
    return;
  }
  localStorage.removeItem('bullweb_token');
  localStorage.removeItem('bullweb_user');
  localStorage.removeItem('auth-storage');
  // Redirigir al login sin crear dependencia circular con authStore
  if (typeof window !== 'undefined') window.location.href = '/';
}

// ── Response handler ─────────────────────────────────────────────────────────
async function handleResponse<T>(response: Response): Promise<T> {
  if (!response.ok) {
    const error = await response.json().catch(() => ({ error: 'Request failed' }));
    // LOTE 309: nunca un mensaje pelado: el primer motivo de la validacion, y sin codigos HTTP en pantalla
    const detalle = Array.isArray(error.details) ? error.details[0]?.message : undefined;
    const fallback = response.status === 429
      ? 'Demasiadas solicitudes seguidas. Espera un minuto e inténtalo de nuevo.'
      : response.status >= 500
      ? 'El sistema no pudo completar la acción. Inténtalo de nuevo; si sigue, avísanos.'
      : `No se pudo completar la acción (código ${response.status}).`;
    const err = new Error(detalle || error.message || error.error || fallback) as any;
    err.status = response.status;
    err.data   = error;
    throw err;
  }
  if (response.status === 204) return null as T;
  const data = await response.json();
  // Paginated responses include a `meta` field — preserve the full envelope
  if (data !== null && typeof data === 'object' && 'meta' in data) return data as T;
  return (data.data ?? data) as T;
}

// ============================================
// PRODUCTS API
// ============================================
// HOTFIX 288: stock simple por producto — el backend usa trackStock/stock/stockMin; la UI de productos
// (lista, filtro "Stock bajo", modal) usa hasStock/currentStock/minStock
const withProductStock = (p: any) => (p && typeof p === 'object'
  ? { ...p, hasStock: p.trackStock === true, currentStock: Number(p.stock ?? 0), minStock: Number(p.stockMin ?? 0) }
  : p);
const productStockPayload = (data: any, payload: Record<string, any>) => {
  if (data.hasStock !== undefined) payload.trackStock = data.hasStock;
  if (data.currentStock !== undefined && data.currentStock !== null) payload.stock = data.currentStock;
  if (data.minStock !== undefined && data.minStock !== null) payload.stockMin = data.minStock;
  if (data.stockReason) payload.stockReason = data.stockReason;
  delete payload.hasStock; delete payload.currentStock; delete payload.minStock;
  return payload;
};

export const productsApi = {
  getAll: async () => {
    const response = await fetch(`${API_BASE_URL}/menu/products?perPage=500`, {
      headers: getAuthHeaders()
    });
    const result = await handleResponse<any>(response);
    return (Array.isArray(result) ? result : (result?.data ?? [])).map(withProductStock);
  },

  getById: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/menu/products/${id}`, {
      headers: getAuthHeaders()
    });
    return withProductStock(await handleResponse(response));
  },

  create: async (data: any) => {
    // Construir payload limpio que coincide exactamente con el schema Zod del backend
    const payload: Record<string, any> = {
      name: data.name,
      price: typeof data.price === 'string' ? parseFloat(data.price) : data.price,
      categoryId: data.categoryId,
    };
    // stationId es opcional — solo incluir si tiene valor
    if (data.stationId) payload.stationId = data.stationId;
    if (data.description) payload.description = data.description;
    if (data.cost !== undefined && data.cost !== null && data.cost !== '') {
      payload.cost = typeof data.cost === 'string' ? parseFloat(data.cost) : data.cost;
    }
    // Renombrar imageUrl → image (campo que espera el backend)
    const imageVal = data.image || data.imageUrl;
    if (imageVal) payload.image = imageVal;
    if (data.sku) payload.sku = data.sku;
    if (data.barcode) payload.barcode = data.barcode;
    if (data.trackInventory !== undefined) payload.trackInventory = data.trackInventory;
    if (data.showInQr !== undefined) payload.showInQr = data.showInQr; // HOTFIX 267
    if (data.modifiers) payload.modifiers = data.modifiers;
    productStockPayload(data, payload); // HOTFIX 288
    console.log('[api.products.create] payload enviado al backend:', payload);
    const response = await fetch(`${API_BASE_URL}/menu/products`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload)
    });
    return withProductStock(await handleResponse(response));
  },

  update: async (id: string, data: any) => {
    // Limpiar stationId vacío para que el backend no falle con min(1)
    const payload = { ...data };
    if (payload.stationId === '' || payload.stationId === null) {
      delete payload.stationId;
    }
    // Renombrar imageUrl → image (campo que espera el backend)
    const imageVal = data.image || data.imageUrl;
    if (imageVal) payload.image = imageVal;
    productStockPayload(data, payload); // HOTFIX 288
    const response = await fetch(`${API_BASE_URL}/menu/products/${id}`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(payload)
    });
    return withProductStock(await handleResponse(response));
  },

  delete: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/menu/products/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  }
};

// ============================================
// STATIONS API
// ============================================
export const stationsApi = {
  getAll: async () => {
    const response = await fetch(`${API_BASE_URL}/kitchen/stations`, {
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  },

  create: async (data: { name: string; description?: string; color?: string }) => {
    const response = await fetch(`${API_BASE_URL}/kitchen/stations`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse(response);
  },

  update: async (id: string, data: { name?: string; description?: string; color?: string; active?: boolean; printerId?: string | null }) => {
    const response = await fetch(`${API_BASE_URL}/kitchen/stations/${id}`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(data),
    });
    return handleResponse(response);
  },

  delete: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/kitchen/stations/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders(),
    });
    return handleResponse(response);
  },

  getPrinters: async () => {
    // Obtiene las impresoras de tipo kitchen/bar activas para vincular a estaciones
    const response = await fetch(`${API_BASE_URL}/admin/printers?is_active=true`, {
      headers: getAuthHeaders()
    });
    return handleResponse<any[]>(response);
  },
};

// ============================================
// CATEGORIES API
// ============================================
export const categoriesApi = {
  getAll: async () => {
    const response = await fetch(`${API_BASE_URL}/menu/categories`, {
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  },

  getById: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/menu/categories/${id}`, {
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  },

  create: async (data: any) => {
    const response = await fetch(`${API_BASE_URL}/menu/categories`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    return handleResponse(response);
  },

  update: async (id: string, data: any) => {
    const response = await fetch(`${API_BASE_URL}/menu/categories/${id}`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    return handleResponse(response);
  },

  // HOTFIX 267: mostrar u ocultar en la carta QR todos los productos de la categoria (un solo endpoint)
  setShowInQr: async (id: string, showInQr: boolean) => {
    const response = await fetch(`${API_BASE_URL}/menu/categories/${id}/show-in-qr`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify({ showInQr })
    });
    return handleResponse<{ categoryId: string; showInQr: boolean; updated: number }>(response);
  },

  delete: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/menu/categories/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  }
};

// ============================================
// INGREDIENTS API
// ============================================
export const ingredientsApi = {
  getAll: async () => {
    const response = await fetch(`${API_BASE_URL}/inventory/ingredients?perPage=500`, { // LOTE 309: sin esto solo llegaban los primeros 20
      headers: getAuthHeaders()
    });
    const result = await handleResponse<any>(response);
    return Array.isArray(result) ? result : (result?.data ?? result?.ingredients ?? []);
  },

  getById: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/inventory/ingredients/${id}`, {
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  },

  // Ingredient categories not yet supported in backend — return empty array
  getCategories: async () => [] as any[],

  createCategory: async (_data: any) => null,

  create: async (data: any) => {
    const response = await fetch(`${API_BASE_URL}/inventory/ingredients`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    return handleResponse(response);
  },

  update: async (id: string, data: any) => {
    const response = await fetch(`${API_BASE_URL}/inventory/ingredients/${id}`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    return handleResponse(response);
  },

  delete: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/inventory/ingredients/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  }
};

// ============================================
// RECIPES API
// ============================================
export const recipesApi = {
  getAll: async () => {
    const response = await fetch(`${API_BASE_URL}/inventory/recipes?perPage=500`, { // LOTE 309: sin esto solo llegaban las primeras 50
      headers: getAuthHeaders()
    });
    const result = await handleResponse<any>(response);
    return Array.isArray(result) ? result : (result?.data ?? result?.recipes ?? []);
  },

  getById: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/inventory/recipes/${id}`, {
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  },

  getByProduct: async (productId: string) => {
    const response = await fetch(`${API_BASE_URL}/inventory/recipes?productId=${productId}`, {
      headers: getAuthHeaders()
    });
    const result = await handleResponse<any>(response);
    return Array.isArray(result) ? result : (result?.data ?? result?.recipes ?? []);
  },

  create: async (data: any) => {
    const response = await fetch(`${API_BASE_URL}/inventory/recipes`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    return handleResponse(response);
  },

  update: async (id: string, data: any) => {
    const response = await fetch(`${API_BASE_URL}/inventory/recipes/${id}`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    return handleResponse(response);
  },

  delete: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/inventory/recipes/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  }
};

// ============================================
// MODIFIERS API  (flat model: each modifier is one selectable option)
// Endpoints: GET/POST /api/menu/modifiers, GET/PATCH/DELETE /api/menu/modifiers/:id
// ============================================
export const modifiersApi = {
  getAll: async () => {
    const response = await fetch(`${API_BASE_URL}/menu/modifiers`, {
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  },

  getById: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/menu/modifiers/${id}`, {
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  },

  create: async (data: { name: string; type: 'SINGLE' | 'MULTIPLE'; price?: number; active?: boolean }) => {
    const response = await fetch(`${API_BASE_URL}/menu/modifiers`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    return handleResponse(response);
  },

  update: async (id: string, data: { name?: string; type?: 'SINGLE' | 'MULTIPLE'; price?: number; active?: boolean }) => {
    const response = await fetch(`${API_BASE_URL}/menu/modifiers/${id}`, {
      method: 'PATCH',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    return handleResponse(response);
  },

  delete: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/menu/modifiers/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  },

  // ── F1a PROYECTO MODIFICADORES: grupos tipo Rappi (2 niveles) ──────────────
  // GET/POST /menu/modifier-groups, GET/PUT/DELETE /menu/modifier-groups/:id,
  // PUT /menu/products/:id/modifier-groups — opciones via PUT del grupo (TX).
  getAllGroups: async () => {
    const response = await fetch(`${API_BASE_URL}/menu/modifier-groups`, {
      headers: getAuthHeaders()
    });
    const data = await handleResponse<any[]>(response);
    return (Array.isArray(data) ? data : (data as any)?.data ?? []).map((g: any) => ({
      id: g.id,
      name: g.name,
      description: g.description ?? '',
      selectionType: g.selectionType,
      isRequired: g.isRequired ?? false,
      minSelections: g.minSelections ?? 0,
      maxSelections: g.maxSelections ?? 1,
      sortOrder: g.sortOrder ?? 0,
      status: g.status ?? 'active',
      createdAt: g.createdAt,
      updatedAt: g.updatedAt,
      options: (g.options ?? []).map((o: any) => ({
        id: o.id,
        name: o.name,
        priceAdjustment: o.priceAdjustment ?? 0,
        isDefault: o.isDefault ?? false,
        status: o.status ?? 'active',
      })),
      productIds: g.productIds ?? [],
    }));
  },

  createGroup: async (data: any) => {
    const response = await fetch(`${API_BASE_URL}/menu/modifier-groups`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    return handleResponse(response);
  },

  updateGroup: async (id: string, data: any) => {
    const response = await fetch(`${API_BASE_URL}/menu/modifier-groups/${id}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    return handleResponse(response);
  },

  deleteGroup: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/menu/modifier-groups/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  },

  // Opciones: gestionadas vía PUT del grupo (reemplazo de options en TX) — diseño F1a
  createOption: async (groupId: string, data: any) => {
    const group: any = await modifiersApi.getGroupForSync(groupId);
    const updated: any = await modifiersApi.updateGroup(groupId, {
      options: [...(group.options ?? []), { ...data, sortOrder: (group.options ?? []).length }]
    });
    const newOption = (updated.options ?? []).find(
      (o: any) => !(group.options ?? []).some((p: any) => p.id === o.id)
    );
    return newOption ?? updated.options[updated.options.length - 1];
  },

  updateOption: async (groupId: string, optionId: string, data: any) => {
    const group: any = await modifiersApi.getGroupForSync(groupId);
    const updated: any = await modifiersApi.updateGroup(groupId, {
      options: (group.options ?? []).map((o: any) =>
        o.id === optionId ? { ...o, ...data } : o
      )
    });
    return (updated.options ?? []).find((o: any) => o.id === optionId);
  },

  deleteOption: async (groupId: string, optionId: string) => {
    const group: any = await modifiersApi.getGroupForSync(groupId);
    return modifiersApi.updateGroup(groupId, {
      options: (group.options ?? []).filter((o: any) => o.id !== optionId)
    });
  },

  getGroupForSync: async (groupId: string): Promise<any> => {
    const response = await fetch(`${API_BASE_URL}/menu/modifier-groups/${groupId}`, {
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  },

  syncProductGroups: async (productId: string, groupIds: string[]) => {
    const response = await fetch(`${API_BASE_URL}/menu/products/${productId}/modifier-groups`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify({ groupIds })
    });
    return handleResponse(response);
  },
};

// ============================================
// ORDERS API  (POS orders live at /api/pos/orders)
// ============================================
export const ordersApi = {
  getAll: async () => {
    const response = await fetch(`${API_BASE_URL}/pos/orders`, {
      headers: getAuthHeaders()
    });
    const result = await handleResponse<any>(response);
    return Array.isArray(result) ? result : (result?.data ?? result?.orders ?? []);
  },

  getById: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/pos/orders/${id}`, {
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  },

  create: async (data: any) => {
    const response = await fetch(`${API_BASE_URL}/pos/orders`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    return handleResponse(response);
  },

  getStats: async () => {
    const response = await fetch(`${API_BASE_URL}/pos/orders/stats`, {
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  }
};

// ============================================
// CUSTOMERS API
// ============================================
export const customersApi = {
  getAll: async () => {
    const response = await fetch(`${API_BASE_URL}/customers`, {
      headers: getAuthHeaders()
    });
    const result = await handleResponse<any>(response);
    return Array.isArray(result) ? result : (result?.data ?? result?.customers ?? []);
  },

  getById: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/customers/${id}`, {
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  },

  create: async (data: any) => {
    const response = await fetch(`${API_BASE_URL}/customers`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    return handleResponse(response);
  },

  update: async (id: string, data: any) => {
    const response = await fetch(`${API_BASE_URL}/customers/${id}`, {
      method: 'PUT',
      headers: getAuthHeaders(),
      body: JSON.stringify(data)
    });
    return handleResponse(response);
  },

  delete: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/customers/${id}`, {
      method: 'DELETE',
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  },

  getStats: async () => {
    const response = await fetch(`${API_BASE_URL}/customers/stats`, {
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  },

  getOrderHistory: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/customers/${id}/orders`, {
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  },

  getDetailedStats: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/customers/${id}/detailed-stats`, {
      headers: getAuthHeaders()
    });
    return handleResponse(response);
  },

  getPointsBalance: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/customers/${id}/points`, {
      headers: getAuthHeaders(),
    });
    return handleResponse(response);
  },

  redeemPoints: async (id: string, points: number, orderId?: string) => {
    const response = await fetch(`${API_BASE_URL}/customers/${id}/points/redeem`, {
      method: 'POST',
      headers: getAuthHeaders(),
      body: JSON.stringify({ points, orderId }),
    });
    return handleResponse(response);
  },

  getPointsHistory: async (id: string) => {
    const response = await fetch(`${API_BASE_URL}/customers/${id}/points/history`, {
      headers: getAuthHeaders(),
    });
    return handleResponse(response);
  },
};

// ============================================
// HTTP CLIENT METHODS (for generic services)
// ============================================

// Helper para obtener headers con autenticación
function getAuthHeaders(): HeadersInit {
  const token = localStorage.getItem('bullweb_token');
  const headers: HeadersInit = {
    'Content-Type': 'application/json'
  };
  
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  // Enviar tenant slug del usuario autenticado para resolucion multitenant
  try {
    const authData = JSON.parse(localStorage.getItem('auth-storage') || '{}');
    const tenantSlug = authData?.state?.user?.tenantSlug;
    if (tenantSlug) {
      headers['x-tenant-slug'] = tenantSlug;
    }
  } catch { /* silencioso */ }
  
  return headers;
}

// ── Fetch con timeout de 10s y reintento si 401 ──────────────────────────────
// fetch() nativo no tiene timeout por defecto. Sin esto, una petición colgada
// (servidor caído a mitad de respuesta, proxy en buffer, etc.) deja la app
// pegada en "Cargando..." para siempre. AbortController garantiza que toda
// petición falla en a lo más 10s.
const DEFAULT_TIMEOUT_MS = 10_000;

// HOTFIX #218 (P0-3) — TIMEOUT HONESTO PARA EL PAGO: el POST /payments/flow/create
// crea el PENDING en ~450ms pero la respuesta de Flow (flowUrl) puede tardar
// >10s → el AbortController abortaba la petición DESPUÉS de crearla (499,
// incidente hamachi-nikkei 01-oct: PENDING creado + usuario sin link + 6
// reintentos que murieron en 429). El camino de pago usa 60s; TODO LO DEMÁS
// MANTIENE los 10s (protegen el resto de la app — prohibido subir el global).
const PAYMENT_TIMEOUT_MS = 60_000;

function isPaymentCreateUrl(url: string): boolean {
  return url.includes('/payments/flow/create');
}

async function fetchWithRefresh(
  fetchFn: (init?: RequestInit) => Promise<Response>,
  timeoutMs: number = DEFAULT_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
  const runWithSignal = () => fetchFn({ signal: controller.signal });
  // LOTE UX3 (F1): token con el que sale la peticion (getAuthHeaders lo lee en el mismo instante)
  const tokenAlEnviar = typeof window !== 'undefined' ? localStorage.getItem('bullweb_token') : null;

  try {
    const res = await runWithSignal();

    // ── Tenant suspendido / cancelado ──────────────────────────────────────────
    if (res.status === 403) {
      // Necesitamos leer el body para ver el code, pero no consumirlo para que
      // handleResponse pueda leerlo también. Usamos clone().
      const bodyClone = res.clone();
      try {
        const body = await bodyClone.json();
        const code = body?.code ?? body?.error;
        if (code === 'TENANT_SUSPENDED' || code === 'TENANT_CANCELLED') {
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new CustomEvent('tenant:suspended', {
              detail: { code, message: body?.message ?? '' }
            }));
          }
          return res;
        }
      } catch { /* body no es JSON, dejar pasar */ }
    }

    // ── 402: suscripción vencida ───────────────────────────────────────────────
    // En lugar de redirigir bruscamente, disparamos un evento global que escucha
    // el componente PaymentRequiredOverlay para mostrar un modal elegante.
    if (res.status === 402 && typeof window !== 'undefined' && !window.location.pathname.startsWith('/subscription')) {
      window.dispatchEvent(new CustomEvent('billing:payment_required'));
      return res;
    }

    // Si no es 401, o ya estamos en el proceso de refresh, devolver tal cual
    if (res.status !== 401 || _isRefreshing) {
      return res;
    }

    // HOTFIX 307 (E2E-H1): el 401 de login o 2FA es una clave o codigo incorrecto, no una sesion vencida: lo informa la pantalla
    if (/\/auth\/(login|2fa\/verify)$/.test(new URL(res.url, window.location.origin).pathname)) {
      return res;
    }

    // LOTE UX3 (F1): 401 de una peticion hecha con un token que ya no es el actual (sesion cerrada o cambiada mientras volaba):
    // se ignora. No fuerza logout ni recarga: si no, podia recargar la pantalla de ingreso mientras se llenaba.
    if (tokenAlEnviar !== localStorage.getItem('bullweb_token')) {
      return res;
    }

    // HOTFIX 307 (E2E-H2): sesion revocada en el servidor: el login la avisa tras el cierre forzado
    const sesionCerrada = await res.clone().json()
      .then((b: any) => /Sesión cerrada/.test(String(b?.message ?? b?.error ?? '')))
      .catch(() => false);

    _isRefreshing = true;
    try {
      const newToken = await _tryRefreshToken();
      if (!newToken) {
        if (sesionCerrada) localStorage.setItem('bw_session_closed', '1'); // HOTFIX 307 (E2E-H2)
        _forceLogout();
        return res; // Devuelve el 401 para que el caller lo procese
      }
      // Reintentar la petición original con el token renovado
      return await runWithSignal();
    } finally {
      _isRefreshing = false;
    }
  } catch (error: any) {
    // Aborto por timeout → propagar como error de red claro y reconocible.
    // Esto evita que loadUser() (y otros callers) se queden esperando indefinidamente.
    if (error?.name === 'AbortError') {
      const timeoutErr = new Error(
        `Request timeout: el servidor tardó más de ${timeoutMs / 1000}s en responder`,
      ) as any;
      timeoutErr.name = 'NetworkTimeout';
      timeoutErr.isTimeout = true;
      throw timeoutErr;
    }
    throw error;
  } finally {
    clearTimeout(timeoutId);
  }
}

const httpClient = {
  get: async <T = any>(
    url: string,
    options?: { params?: Record<string, any>; responseType?: 'blob' }
  ): Promise<{ data: T }> => {
    let fullUrl = url.startsWith('http') ? url : `${API_BASE_URL}${url}`;
    if (options?.params) {
      const entries = Object.entries(options.params)
        .filter(([, v]) => v !== undefined && v !== null && v !== '');
      if (entries.length)
        fullUrl += '?' + new URLSearchParams(entries.map(([k, v]) => [k, String(v)])).toString();
    }
    const response = await fetchWithRefresh(() => fetch(fullUrl, { headers: getAuthHeaders() }));
    if (options?.responseType === 'blob') {
      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
      const blob = await response.blob();
      return { data: blob as T };
    }
    const data = await handleResponse<T>(response);
    return { data };
  },

  post: async <T = any>(
    url: string,
    body?: any,
    options?: { responseType?: 'blob'; timeoutMs?: number } // HOTFIX 268: timeoutMs opcional
  ): Promise<{ data: T }> => {
    const fullUrl = url.startsWith('http') ? url : `${API_BASE_URL}${url}`;
    // P0-3: el POST de pago viaja con 60s (flujo Flow); el resto, 10s.
    const timeoutMs = options?.timeoutMs ?? (isPaymentCreateUrl(fullUrl) ? PAYMENT_TIMEOUT_MS : DEFAULT_TIMEOUT_MS);
    const response = await fetchWithRefresh(() =>
      fetch(fullUrl, {
        method:  'POST',
        headers: getAuthHeaders(),
        body:    JSON.stringify(body),
      }),
      timeoutMs
    );
    if (options?.responseType === 'blob') {
      if (!response.ok) throw new Error(`HTTP error! status: ${response.status}`);
      const blob = await response.blob();
      return { data: blob as T };
    }
    const data = await handleResponse<T>(response);
    return { data };
  },

  // Subida de archivos (multipart/form-data).
  // NO setea Content-Type: el navegador debe generar el boundary automáticamente.
  postForm: async <T = any>(url: string, formData: FormData, timeoutMs?: number): Promise<{ data: T }> => { // HOTFIX 268: timeoutMs opcional
    const fullUrl = url.startsWith('http') ? url : `${API_BASE_URL}${url}`;
    // Headers de auth SIN Content-Type application/json
    const headers: HeadersInit = {};
    const token = localStorage.getItem('bullweb_token');
    if (token) headers['Authorization'] = `Bearer ${token}`;
    try {
      const authData = JSON.parse(localStorage.getItem('auth-storage') || '{}');
      const tenantSlug = authData?.state?.user?.tenantSlug;
      if (tenantSlug) headers['x-tenant-slug'] = tenantSlug;
    } catch { /* silencioso */ }
    const response = await fetchWithRefresh(() =>
      fetch(fullUrl, {
        method:  'POST',
        headers,
        body:    formData,
      }),
      timeoutMs
    );
    const data = await handleResponse<T>(response);
    return { data };
  },

  put: async <T = any>(url: string, body?: any): Promise<{ data: T }> => {
    const fullUrl = url.startsWith('http') ? url : `${API_BASE_URL}${url}`;
    const response = await fetchWithRefresh(() =>
      fetch(fullUrl, { method: 'PUT', headers: getAuthHeaders(), body: JSON.stringify(body) })
    );
    const data = await handleResponse<T>(response);
    return { data };
  },

  patch: async <T = any>(url: string, body?: any): Promise<{ data: T }> => {
    const fullUrl = url.startsWith('http') ? url : `${API_BASE_URL}${url}`;
    const response = await fetchWithRefresh(() =>
      fetch(fullUrl, { method: 'PATCH', headers: getAuthHeaders(), body: JSON.stringify(body) })
    );
    const data = await handleResponse<T>(response);
    return { data };
  },

  // DELETE con body opcional (algunos endpoints requieren un motivo en el body)
  delete: async <T = any>(url: string, body?: any): Promise<{ data: T }> => {
    const fullUrl = url.startsWith('http') ? url : `${API_BASE_URL}${url}`;
    const response = await fetchWithRefresh(() =>
      fetch(fullUrl, {
        method:  'DELETE',
        headers: getAuthHeaders(),
        body:    body !== undefined ? JSON.stringify(body) : undefined,
      })
    );
    const data = await handleResponse<T>(response);
    return { data };
  }
};

export default {
  ...httpClient,
  products: productsApi,
  stations: stationsApi,
  categories: categoriesApi,
  ingredients: ingredientsApi,
  recipes: recipesApi,
  modifiers: modifiersApi,
  orders: ordersApi,
  customers: customersApi
};
