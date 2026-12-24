export type SaleStatus = 'open' | 'paying' | 'closed' | 'cancelled';
export type SaleType = 'dine_in' | 'counter' | 'delivery' | 'takeout';
export type PaymentMethod = 'cash' | 'debit' | 'credit' | 'transfer' | 'unpaid';

// Shift type para enterprise
export type ShiftType = 'morning' | 'afternoon' | 'night' | 'full_day';

export interface CancelledItem {
  name: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
}

export interface Sale {
  origin?: import('@/lib/orderOrigin').OrderOrigin; // LOTE-ORIGEN
  qrCode?: string | null;
  cobro?: import('@/lib/orderOrigin').Cobro | null;
  id: string;
  saleNumber: string;
  orderNumber?: string;       // nombre real del backend
  startTime: Date;
  closeTime?: Date;
  closedAt?: Date;
  cancelledAt?: Date;
  cancel_reason?: string;
  cancelled_by?: string;
  tip?: number;               // propina total de la orden (campo backend)
  status: SaleStatus | string;  // backend usa uppercase: PENDING, PREPARING etc.
  type: SaleType | string;      // backend usa uppercase: TAKEAWAY, DINE_IN etc.
  shift?: ShiftType;
  tableNumber?: string;
  tableId?: string;
  waiterName: string;
  waiterId?: string;
  customerName?: string;
  customerId?: string;
  customerSegment?: string;    // Hotfix #200 (B1) — segmento CRM (VIP/FREQUENT/...) para el badge
  customerAddress?: string;    // delivery
  customerPhone?: string;      // delivery
  deliveryFee?: number;        // delivery — costo de despacho
  delivery?: { status: string; driverName: string | null } | null; // HOTFIX 300: reparto de /delivery
  paymentMethodId?: string;     // delivery — UUID del método de pago elegido
  paymentMethod?: { id: string; name: string }; // delivery — objeto join del método
  cashRegisterId?: string;
  items: SaleItem[];
  payments: Payment[];
  tips: Tip[];
  subtotal: number;
  discount: number;
  discountType?: string | null;
  /** Hotfix #257: valor ingresado (% o monto) y auditoría del descuento */
  discountValue?: number | null;
  discountAppliedByName?: string | null;
  discountReason?: string | null;
  discountAt?: Date | null;
  tax: number;
  total: number;
  originalTotal?: number;       // total antes de anular (snapshot)
  cancelledItems?: CancelledItem[]; // items guardados al anular
  numberOfPeople: number;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

export interface SaleItem {
  id: string;
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  total: number;
  modifiers?: ProductModifier[];  // CHANGE: De string[] a objeto completo
  modifiersPrice?: number;  // ADD: Precio total de modificadores
  notes?: string;
  subtotal?: number;
  isCancelled?: boolean;   // Soft-delete visual: el backend ya canceló el item
  cancelReason?: string;   // Motivo de la cancelación (para mostrar en UI)
  cancelledAt?: string | null;  // Fecha de cancelación (ISO string)
  status?: string;              // TAREA 280: PENDING | PREPARING | READY | DELIVERED
  stationId?: string | null;    // TAREA 280: estación de cocina del ítem
  createdAt?: string | null;    // TAREA 280: orden estable de los ítems en la tarjeta
}

// ADD: Tipo para modificadores estructurados
export interface ProductModifier {
  id: string;
  name: string;
  price: number;
  category?: string;  // ej: "Adicionales", "Sin ingredientes"
}

export interface Payment {
  id?: string;
  orderId?: string;
  method: string;  // 'CASH' | 'CARD' | 'TRANSFER' | 'MIXED' | any backend value
  amount: number;
  reference?: string;
  createdAt?: Date;
  paymentMethodId?: string;  // Hotfix #274
  isTip?: boolean;           // Hotfix #274: propina (Hotfix #256)
}

export interface PaymentSplit {
  method: 'CASH' | 'CARD' | 'TRANSFER';
  amount: number;
}

export interface Tip {
  id: string;
  amount: number;
  method: PaymentMethod;
  waiterName: string;
  createdAt: Date;
}

export interface SalesFilters {
  startDate: Date;
  endDate: Date;
  shift?: string;
  status?: SaleStatus;
  type?: SaleType;
  waiter?: string;
  paymentMethod?: string;
  tableNumber?: string;
  invoiceStatus?: string;
  minAmount?: number;
  maxAmount?: number;
  search?: string;
}

export interface SalesStats {
  totalSales: number;
  averagePerSale: number;
  totalPeople: number;
  averagePerPerson: number;
  grandTotal: number;
  paymentBreakdown: {
    method: PaymentMethod;
    amount: number;
    percentage: number;
  }[];
  cancellations: number;
  totalTips: number;
  // Mejora #1 — campos nuevos para modales
  cancelledCount: number;
  cancelledTotal: number;
  cancelReasons: { reason: string; count: number }[];
  tipsCount: number;
  topTipWaiters: { name: string; total: number; count: number }[];
  // Semántica del dinero — ventas en curso (NO suman al dinero, contador discreto)
  pendingCount: number;
}
