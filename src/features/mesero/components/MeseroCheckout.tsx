// ═══════════════════════════════════════════════════════════════
// MESERO CHECKOUT — cobro de mesa desde la app mesero
// Respeta permisos: charge, discount_table, select_payment,
//                   close_table, print_receipt
// ═══════════════════════════════════════════════════════════════

import { useState, useEffect, useRef } from 'react';
import { esErrorDeRed, MSG_RED_PERDIDA, nuevoIntento, type CobroIntento } from '../../../utils/cobroIntento'; // LOTE UX2-COBRO
import { X, Receipt, Loader2, AlertTriangle } from 'lucide-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import toast                     from 'react-hot-toast';
import { useWaiterPermission }   from '../hooks/useWaiterPermission';
import { meseroService }         from '../meseroService';
import { PaymentMethodGrid }     from './PaymentMethodGrid';
import { notifyWaiterPaymentRequired } from './WaiterPaymentBlocked';

const API_BASE = (import.meta as any).env?.VITE_API_URL ?? '/api';

function getWaiterToken(): string {
  return localStorage.getItem('waiterToken') ?? '';
}

function formatCLP(n: number): string {
  return `$${Math.round(n).toLocaleString('es-CL', { maximumFractionDigits: 0 })}`;
}

// HOTFIX 299 (B2-01): el mesero no abre turno de caja
const WAITER_NO_SHIFT_MSG = 'No hay turno de caja abierto: pide al cajero que abra el turno';

// IVA Chile (19%)
const TAX_RATE  = 0.19;
const TAX_LABEL = 'IVA (19%)';

// ── Tipos ─────────────────────────────────────────────────────
interface OrderItem {
  id:       string;
  quantity: number;
  name:     string;
  price:    number;
}

interface CheckoutProps {
  isOpen:    boolean;
  orderId:   string;
  tableNum:  number | string;
  items:     OrderItem[];
  total:     number;
  tableId?:  string;
  onClose:   () => void;
  onSuccess: () => void;
}

// ── Componente principal ──────────────────────────────────────
export function MeseroCheckout({
  isOpen, orderId, tableNum, items, total, tableId,
  onClose, onSuccess,
}: CheckoutProps) {

  const canCharge      = useWaiterPermission('charge');
  const canDiscount    = useWaiterPermission('discount_table');
  const canSelectPay   = useWaiterPermission('select_payment');
  const canClose       = useWaiterPermission('close_table');
  const canPrint       = useWaiterPermission('print_receipt');

  // HOTFIX 293: medios de pago activos reales del tenant; se envía el UUID (paymentMethodId)
  const [paymentMethodId, setPaymentMethodId] = useState<string | null>(null);
  const paymentMethodsQuery = useQuery({
    queryKey:  ['waiter-payment-methods'],
    queryFn:   () => meseroService.getPaymentMethods(),
    enabled:   isOpen && canCharge && canSelectPay,
    staleTime: 60_000,
  });
  const paymentMethods = paymentMethodsQuery.data ?? [];
  useEffect(() => {
    // HOTFIX 293: preselecciona el primero (mismo orden del POS) si no hay selección válida
    if (paymentMethods.length && !paymentMethods.some(m => m.id === paymentMethodId)) {
      setPaymentMethodId(paymentMethods[0].id);
    }
  }, [paymentMethods, paymentMethodId]);
  // HOTFIX 293: con select_payment se exige un medio elegido; sin ese permiso va 'cash' -> "Efectivo" (mapeo explícito del backend)
  const paymentReady = !canSelectPay || !!paymentMethodId;
  const [discountPct,   setDiscountPct]   = useState(0);
  const [noShift,       setNoShift]       = useState(false); // HOTFIX 299

  const discountedTotal = discountPct > 0
    ? Math.round(total * (1 - discountPct / 100))
    : total;

  // Cálculo de IVA (19%)
  const neto   = Math.round(discountedTotal / (1 + TAX_RATE));
  const ivaAmt = discountedTotal - neto;

  const finalTotal = discountedTotal;

  // ── Solicitar cuenta (sin permiso de cobro) ───────────────
  const requestBillMutation = useMutation({
    mutationFn: async () => {
      await meseroService.requestBill(orderId);
    },
    onSuccess: () => {
      toast.success('Cuenta solicitada al cajero 🧾');
      onSuccess();
    },
    onError: (err: any) => toast.error(err.message),
  });

  // ── Cobrar ────────────────────────────────────────────────
  // LOTE UX2-COBRO: clave del intento de cobro, estable hasta que el cobro sale bien
  const intentoRef  = useRef<CobroIntento | null>(null);
  const enCursoRef  = useRef(false);
  const [revision, setRevision] = useState<
    null | { estado: 'revisando' } | { estado: 'sin_red' } | { estado: 'cobrada' } | { estado: 'pendiente'; monto: number }
  >(null);
  const revisionBloquea = revision?.estado === 'revisando' || revision?.estado === 'sin_red' || revision?.estado === 'cobrada';

  /** Tras un corte: relee la orden activa de la mesa para saber si el cobro quedó registrado */
  const revisarCobro = async () => {
    setRevision({ estado: 'revisando' });
    if (!tableId) { setRevision({ estado: 'sin_red' }); return; }
    try {
      const res = await fetch(`${API_BASE}/waiter/orders/table/${tableId}/active`, {
        headers: { Authorization: `Bearer ${getWaiterToken()}` },
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json?.error ?? 'Error');
      const activa = json?.data ?? null;
      if (!activa || activa.id !== orderId || activa.status === 'PAID') {
        setRevision({ estado: 'cobrada' });
        return;
      }
      const pagado = (activa.payments ?? [])
        .filter((p: any) => !p.isTip && p.status !== 'REFUNDED')
        .reduce((s: number, p: any) => s + Number(p.amount || 0), 0);
      setRevision({ estado: 'pendiente', monto: Math.max(0, Math.round(Number(activa.total ?? 0) - pagado)) });
    } catch {
      setRevision({ estado: 'sin_red' });
    }
  };

  const chargeMutation = useMutation({
    mutationFn: async () => {
      if (!intentoRef.current) intentoRef.current = nuevoIntento();
      const res = await fetch(`${API_BASE}/waiter/orders/${orderId}/charge`, {
        method:  'POST',
        headers: {
          'Content-Type':  'application/json',
          Authorization:   `Bearer ${getWaiterToken()}`,
        },
        body: JSON.stringify({
          ...(canSelectPay
            ? { paymentMethodId, discountPct }         // HOTFIX 293
            : { paymentMethod: 'cash', discountPct }), // HOTFIX 293: el backend lo mapea a "Efectivo"
          idempotencyKey: intentoRef.current.key,      // LOTE UX2-COBRO
        }),
      });
      const json = await res.json();
      if (res.status === 402) notifyWaiterPaymentRequired(json); // Hotfix #277
      // HOTFIX 299 (B2-01): 409 CASH_SESSION_REQUIRED -> el mesero no abre turno, avisa al cajero
      if (json?.code === 'CASH_SESSION_REQUIRED') {
        const e: any = new Error(WAITER_NO_SHIFT_MSG);
        e.code = 'CASH_SESSION_REQUIRED';
        throw e;
      }
      if (!res.ok || !json.success) throw new Error(json.error ?? 'Error al cobrar');
      return json.data;
    },
    onSuccess: (data) => {
      intentoRef.current = null; // LOTE UX2-COBRO
      setRevision(null);
      setNoShift(false);
      toast.success(`¡Cobrado ${formatCLP(data.total)}! 💰`);
      onSuccess();
    },
    onError: (err: any) => {
      if (err?.code === 'CASH_SESSION_REQUIRED') setNoShift(true);
      // LOTE UX2-COBRO: corte de red -> no se sabe si quedó cobrado: se bloquea Cobrar y se relee la mesa
      if (esErrorDeRed(err)) {
        revisarCobro();
        return;
      }
      toast.error(err.message);
    },
    onSettled: () => { enCursoRef.current = false; },
  });

  /** Doble toque: el segundo se corta antes de que React pinte "Procesando" */
  const cobrar = () => {
    if (enCursoRef.current || revisionBloquea) return;
    enCursoRef.current = true;
    chargeMutation.mutate();
  };

  //── Cerrar mesa sin cobrar ────────────────────────────────
  const closeMutation = useMutation({
    mutationFn: async () => {
      if (!tableId) return;
      const res = await fetch(`${API_BASE}/waiter/tables/${tableId}/close`, {
        method:  'DELETE',
        headers: { Authorization: `Bearer ${getWaiterToken()}` },
      });
      const json = await res.json();
      if (res.status === 402) notifyWaiterPaymentRequired(json); // Hotfix #277
      if (!res.ok || !json.success) throw new Error(json.error ?? 'Error al cerrar mesa');
    },
    onSuccess: () => {
      toast.success('Mesa cerrada');
      onSuccess();
    },
    onError: (err: any) => toast.error(err.message),
  });

  // ── Imprimir ──────────────────────────────────────────────
  const printMutation = useMutation({
    mutationFn: async () => {
      // LOTE 323 (B3-04): el backend encola el ticket real (venta pagada) o la pre-cuenta (sin pagar) y dice si salio
      const res = await fetch(`${API_BASE}/waiter/orders/${orderId}/print`, {
        method:  'POST',
        headers: { Authorization: `Bearer ${getWaiterToken()}`, 'Content-Type': 'application/json' },
        body:    JSON.stringify({ kind: 'receipt' }),
      });
      const json = await res.json().catch(() => null);
      if (res.status === 402) notifyWaiterPaymentRequired(json); // Hotfix #277
      if (!res.ok) throw new Error(json?.error || 'Error al solicitar impresión');
      return json?.data;
    },
    onSuccess: (d: any) => toast.success(d?.trigger === 'precuenta' ? 'Pre-cuenta enviada a la impresora' : 'Boleta enviada a la impresora'),
    onError:   (err: any) => toast.error(err.message),
  });

  const isProcessing = chargeMutation.isPending || requestBillMutation.isPending;

  if (!isOpen) return null;

  return (
    <>
      {/* Overlay */}
      <div className="fixed inset-0 z-[55] bg-black/50" onClick={onClose} />

      {/* Sheet */}
      <div className="fixed bottom-0 left-0 right-0 z-[60] bg-gray-900
                      rounded-t-3xl max-h-[92vh] flex flex-col">

        {/* Handle + Header */}
        <div className="flex-shrink-0 px-5 pt-3 pb-4 border-b border-gray-800">
          <div className="w-10 h-1 bg-gray-700 rounded-full mx-auto mb-4" />
          <div className="flex items-center justify-between">
            <h3 className="text-lg font-bold text-white">
              Cobrar — Mesa {tableNum}
            </h3>
            <button onClick={onClose} className="p-2 rounded-full hover:bg-gray-800">
              <X className="w-5 h-5 text-gray-400" />
            </button>
          </div>
        </div>

        {/* Sin permiso de cobro → solo "Pedir la cuenta" */}
        {!canCharge ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <Receipt className="w-14 h-14 text-gray-500 mb-4" />
            <div className="text-white font-semibold mb-2 text-lg">
              No tienes permiso para cobrar
            </div>
            <div className="text-gray-400 text-sm mb-8 max-w-xs">
              Puedes solicitar la cuenta para que un cajero la procese
            </div>
            <button
              onClick={() => requestBillMutation.mutate()}
              disabled={requestBillMutation.isPending}
              className="w-full max-w-xs bg-orange-600 hover:bg-orange-500
                         text-white py-4 rounded-2xl font-semibold
                         active:scale-[0.98] transition-all disabled:opacity-50"
            >
              {requestBillMutation.isPending ? '⏳ Enviando...' : '📋 Pedir la cuenta'}
            </button>
          </div>
        ) : (

          /* Con permiso — flujo completo */
          <div className="flex-1 overflow-y-auto">

            {/* Resumen de ítems */}
            <div className="px-5 py-4 border-b border-gray-800">
              <div className="text-gray-400 text-xs uppercase mb-2">Resumen</div>
              <div className="space-y-1">
                {items.slice(0, 5).map(item => (
                  <div key={item.id} className="flex justify-between text-sm">
                    <span className="text-gray-300">
                      {item.quantity}× {item.name}
                    </span>
                    <span className="text-gray-400">
                      {formatCLP(item.price * item.quantity)}
                    </span>
                  </div>
                ))}
                {items.length > 5 && (
                  <div className="text-gray-600 text-xs">
                    +{items.length - 5} más…
                  </div>
                )}
              </div>
            </div>

            {/* Descuento */}
            {canDiscount && (
              <div className="px-5 py-4 border-b border-gray-800">
                <div className="text-gray-400 text-xs uppercase mb-3">Descuento</div>
                <div className="flex gap-2">
                  {[0, 5, 10, 15, 20].map(pct => (
                    <button
                      key={pct}
                      onClick={() => setDiscountPct(pct)}
                      className={`flex-1 py-2 rounded-xl text-sm font-medium
                                  border transition-all active:scale-95
                        ${discountPct === pct
                          ? 'bg-orange-500 border-orange-500 text-white'
                          : 'bg-gray-800 border-gray-700 text-gray-400'
                        }`}
                    >
                      {pct === 0 ? 'Sin' : `${pct}%`}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Método de pago */}
            <div className="px-5 py-4 border-b border-gray-800">
              <div className="text-gray-400 text-xs uppercase mb-3">
                Método de pago
              </div>
              {canSelectPay ? (
                paymentMethodsQuery.isLoading ? (
                  <div className="flex items-center gap-2 text-gray-400 text-sm py-4">
                    <Loader2 className="w-4 h-4 animate-spin" /> Cargando medios de pago…
                  </div>
                ) : paymentMethodsQuery.isError || !paymentMethods.length ? (
                  // HOTFIX 293: sin lista no se cobra (no se adivina el medio)
                  <div className="bg-gray-800 rounded-xl p-4 text-sm text-gray-300">
                    {paymentMethodsQuery.isError
                      ? 'No se pudieron cargar los medios de pago'
                      : 'No hay medios de pago activos'}
                    <button
                      onClick={() => paymentMethodsQuery.refetch()}
                      className="mt-3 w-full min-h-[44px] rounded-xl border border-orange-500 text-orange-400 font-medium"
                    >
                      Reintentar
                    </button>
                  </div>
                ) : (
                  <PaymentMethodGrid
                    methods={paymentMethods}
                    selected={paymentMethodId}
                    onSelect={setPaymentMethodId}
                  />
                )
              ) : (
                <div className="bg-gray-800 rounded-xl p-4 flex items-center gap-3">
                  <span className="text-2xl">💵</span>
                  <div>
                    <div className="text-white font-medium">Efectivo</div>
                    <div className="text-gray-500 text-xs">Método por defecto</div>
                  </div>
                </div>
              )}
            </div>

            {/* Desglose con IVA */}
            <div className="px-5 py-4 border-b border-gray-800 space-y-1">
              <div className="flex justify-between text-sm">
                <span className="text-gray-400">Neto</span>
                <span className="text-gray-300">{formatCLP(neto)}</span>
              </div>
              <div className="flex justify-between text-sm">
                <span className="text-gray-400">{TAX_LABEL}</span>
                <span className="text-gray-300">{formatCLP(ivaAmt)}</span>
              </div>
              {discountPct > 0 && (
                <div className="text-gray-500 text-xs pt-1 text-right">
                  {formatCLP(total)} − {discountPct}% = {formatCLP(discountedTotal)}
                </div>
              )}
            </div>

            {/* Total */}
            <div className="px-5 py-4 border-b border-gray-800">
              <div className="flex justify-between items-center">
                <span className="text-gray-300 text-lg">Total a cobrar</span>
                <span className="text-3xl font-extrabold text-orange-600">
                  {formatCLP(finalTotal)}
                </span>
              </div>
            </div>

            {/* Acciones */}
            <div className="px-5 py-5 space-y-3">
              {noShift && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-3 text-sm font-semibold text-amber-200">
                  <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <span>{WAITER_NO_SHIFT_MSG}</span>
                </div>
              )}
              {/* LOTE UX2-COBRO: corte de red durante el cobro */}
              {revision?.estado === 'revisando' && (
                <div role="status" data-testid="cobro-revision" className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-3 text-sm font-semibold text-amber-200">
                  <Loader2 className="w-4 h-4 flex-shrink-0 mt-0.5 animate-spin" />
                  <span>{MSG_RED_PERDIDA}</span>
                </div>
              )}
              {revision?.estado === 'sin_red' && (
                <div role="status" data-testid="cobro-revision" className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-3 text-sm font-semibold text-amber-200 space-y-2">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                    <span>Sin conexión. Aún no se sabe si el cobro quedó registrado. No cobres de nuevo hasta revisar.</span>
                  </div>
                  <button onClick={revisarCobro} className="w-full min-h-[44px] rounded-xl border border-gray-600 bg-gray-800 text-gray-100 text-sm font-bold">
                    Revisar de nuevo
                  </button>
                </div>
              )}
              {revision?.estado === 'cobrada' && (
                <div role="status" data-testid="cobro-revision" className="rounded-xl border border-gray-600 bg-gray-800 px-3 py-3 text-sm font-semibold text-gray-100 space-y-2">
                  <span>El cobro sí quedó registrado. La mesa ya está pagada.</span>
                  <button onClick={() => { setRevision(null); intentoRef.current = null; onSuccess(); }} className="w-full min-h-[44px] rounded-xl bg-[#F97316] text-white text-sm font-bold">
                    Listo
                  </button>
                </div>
              )}
              {revision?.estado === 'pendiente' && (
                <div role="status" data-testid="cobro-revision" className="rounded-xl border border-gray-600 bg-gray-800 px-3 py-3 text-sm text-gray-100">
                  El cobro no alcanzó a registrarse. Pendiente real: <span className="font-bold" data-testid="cobro-pendiente-real">{formatCLP(revision.monto)}</span>
                </div>
              )}
              <button
                onClick={cobrar}
                disabled={isProcessing || !paymentReady /* HOTFIX 293 */ || revisionBloquea}
                className="w-full bg-[#F97316] hover:bg-[#EA580C] text-white
                           py-5 rounded-2xl font-bold text-xl
                           active:scale-[0.98] transition-all
                           shadow-lg shadow-orange-500/25
                           disabled:opacity-50 disabled:cursor-not-allowed"
              >
                {chargeMutation.isPending
                  ? <span className="flex items-center justify-center gap-2">
                      <Loader2 className="w-5 h-5 animate-spin" /> Procesando…
                    </span>
                  : `💰 Cobrar ${formatCLP(finalTotal)}`
                }
              </button>

              {canPrint && (
                <button
                  onClick={() => printMutation.mutate()}
                  disabled={printMutation.isPending}
                  className="w-full bg-gray-800 text-gray-300 py-3 rounded-xl
                             text-sm active:scale-[0.98] transition-all
                             disabled:opacity-50"
                >
                  {printMutation.isPending ? '…' : '🖨️ Imprimir boleta'}
                </button>
              )}

              {canClose && tableId && (
                <button
                  onClick={() => closeMutation.mutate()}
                  disabled={closeMutation.isPending || isProcessing}
                  className="w-full text-gray-600 py-2 text-sm
                             hover:text-gray-400 transition-colors"
                >
                  Cerrar mesa sin cobrar
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </>
  );
}
