// ═══════════════════════════════════════════════════════════════
// ORDER TICKET (Hotfix 245 C5) — columna ticket compartida por los
// dos gemelos de creación (NewMostradorModal · NewDeliveryModal).
//
// CONTRATO TOTAL BD-MANDA: el total se deriva de la MISMA funcion existente sobre precios llegados del servidor; jamas aritmetica nueva; si lo mostrado difiere de lo persistido, el bug esta en lo mostrado; el numero soberano es el del servidor.
//
// RECIBE TODO por props: estado del carrito y handlers EXISTENTES.
// PROHIBIDO mover estado, PROHIBIDO nueva aritmética, PROHIBIDO
// lógica duplicada — las diferencias entre gemelos se resuelven con
// props opcionales.
//
// Hotfix 246 (Tanda A) — props nuevas de Mesas:
//   · existingSection  → bloque "En cocina" (ítems ya enviados) sobre la lista
//   · alwaysShowFooter → Mesas necesita totales+acciones incluso con carrito vacío
//   · confirmDisabled  → la MISMA condición que hoy deshabilita el envío (CD)
//   · accent 'orange'  → acento de Mesas (#F97316)
// Pulido aprobado (Comandante, mejora los 3 modales):
//   · botones −/+ fondo blanco, borde gris, signo visible (sin amarillo)
//   · fondo de ítems blanco/gris suave (sin bg-yellow)
//   · precio SIN espacio tras el signo peso en TODAS las líneas
// ═══════════════════════════════════════════════════════════════

import { useState, type ReactNode } from 'react';
import { X, Plus, Minus, CreditCard, ShoppingBag, Truck } from 'lucide-react';
import { ConfirmDialog } from '../../ui/ConfirmDialog'; // LOTE UX2-COBRO (H05)
import type { CartItem } from '../../../types/restaurant.types';
import type { PromoLineResult } from '../../../utils/promoPricing'; // HOTFIX 299

export interface OrderTicketProps {
  // ── Carrito y handlers EXISTENTES (nada de aritmética nueva aquí) ──
  items: CartItem[];
  onIncreaseQuantity: (itemId: string) => void;
  onDecreaseQuantity: (itemId: string) => void;
  onRemoveItem: (itemId: string) => void;
  /** Render de modificadores/notas por item — patrón actual de cada gemelo */
  renderItemExtras?: (item: CartItem) => ReactNode;
  /** Totales: la MISMA función existente del gemelo (fmt sobre total ya computado) */
  formatPrice: (n: number) => string;
  subtotal: number;
  total: number;
  /** Fila extra de totales opcional (p.ej. "Delivery $X" en el gemelo delivery) */
  extraTotals?: ReactNode;
  // ── Acciones EXISTENTES ──
  onConfirm: () => void;
  saving: boolean;
  onGuardarSinProductos?: () => void;
  canSaveEmpty?: boolean;
  confirmLabel: string;
  savingLabel?: string;
  // ── Edición de cliente ──
  customerChip?: ReactNode;
  // ── Errores del gemelo ──
  errorNode?: ReactNode;
  // ── Acento visual del gemelo (azul mostrador · púrpura delivery · naranja mesas) ──
  accent?: 'blue' | 'purple' | 'orange';
  emptyIcon?: 'bag' | 'truck';
  /** Contenido extra al pie del ticket (p.ej. medio de pago del delivery) */
  footerExtra?: ReactNode;
  // ── Hotfix 246 Mesas ──
  /** Bloque de ítems ya enviados a cocina ("En cocina") — Mesas */
  existingSection?: ReactNode;
  /** Mostrar totales+acciones aunque el carrito esté vacío — Mesas */
  alwaysShowFooter?: boolean;
  /** Deshabilitar confirm (misma condición existente del modal llamador) — Mesas */
  confirmDisabled?: boolean;
  // ── HOTFIX 299: precio con promociones antes de cobrar (solo mostrar; cobra el backend) ──
  /** Resultado por item.id de priceCartWithPromotions */
  promoLines?: Record<string, PromoLineResult>;
  /** Ahorro total por promociones del carrito (fila "Promociones") */
  promoDiscount?: number;
}

const accentText = (accent: 'blue' | 'purple' | 'orange') =>
  accent === 'blue' ? 'text-slate-500' : accent === 'purple' ? 'text-slate-700' : 'text-[#F97316]';

export const OrderTicket = ({
  items,
  onIncreaseQuantity,
  onDecreaseQuantity,
  onRemoveItem,
  renderItemExtras,
  formatPrice,
  subtotal,
  total,
  extraTotals,
  onConfirm,
  saving,
  onGuardarSinProductos,
  canSaveEmpty = true,
  confirmLabel,
  savingLabel = 'Creando...',
  customerChip,
  errorNode,
  accent = 'blue',
  emptyIcon = 'bag',
  footerExtra,
  existingSection,
  alwaysShowFooter = false,
  confirmDisabled = false,
  promoLines,
  promoDiscount = 0,
}: OrderTicketProps) => {
  // LOTE UX2-COBRO (H05): con productos en el carrito, "Guardar sin productos" crea un pedido de $0 y
  // descarta el carrito; nunca sin avisar
  const [confirmSaveEmpty, setConfirmSaveEmpty] = useState(false);
  const handleSaveEmpty = () => {
    if (!onGuardarSinProductos) return;
    if (items.length > 0) { setConfirmSaveEmpty(true); return; }
    onGuardarSinProductos();
  };
  const nItems = items.reduce((s, i) => s + (Number(i.quantity) || 0), 0);
  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-hidden bg-gray-50">
      {/* Chip de cliente editable en 1 tap */}
      {customerChip}

      {/* Hotfix 246 Mesas: ítems ya en cocina, sobre la lista de nuevos */}
      {existingSection}

      {items.length === 0 && !alwaysShowFooter ? (
        /* Estado vacío: ícono + una línea */
        <div className="flex-1 flex items-center justify-center">
          <div className="text-center">
            {emptyIcon === 'truck' ? (
              <Truck size={32} className="mx-auto text-gray-400 mb-2" />
            ) : (
              <ShoppingBag size={32} className="mx-auto text-gray-400 mb-2" />
            )}
            <p className="text-gray-600 text-sm font-medium">Carrito vacío</p>
          </div>
        </div>
      ) : (
        <>
          {/* Estado vacío (Mesas con footer permanente: solo la zona de items) */}
          {items.length === 0 && alwaysShowFooter && (
            <div className="flex-1 flex items-center justify-center min-h-[80px]">
              <div className="text-center">
                <ShoppingBag size={32} className="mx-auto text-gray-400 mb-2" />
                <p className="text-gray-600 text-sm font-medium">Sin items nuevos</p>
                <p className="text-gray-400 text-xs mt-0.5">Agrega productos desde la carta</p>
              </div>
            </div>
          )}

          {/* Items con −/+ h-11 (44px) — pulido 246: blanco + borde gris + signo visible */}
          {items.length > 0 && (
            <div className="flex-1 overflow-y-auto p-3 space-y-2">
              {items.map((item) => {
                // HOTFIX 299: linea con promo (pack agrupado, 2x1, %, precio fijo)
                const promo = promoLines?.[item.id];
                const hasPromo = !!promo?.promoLabel && promo.discount >= 0.5;
                return (
                <div
                  key={item.id}
                  className="bg-white rounded-lg border border-gray-200 overflow-hidden"
                >
                  <div className="flex items-center gap-2 px-2 py-1.5">
                    <div className="flex-wrap flex items-center gap-1.5">
                      <button
                        onClick={() => onDecreaseQuantity(item.id)}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center w-11 h-11 bg-white border border-gray-300 hover:bg-gray-100 rounded-lg flex items-center justify-center transition-colors"
                        aria-label="Restar"
                      >
                        <Minus size={14} className="text-gray-700" />
                      </button>
                      <span className="w-7 text-center text-sm font-bold text-gray-800">
                        {item.quantity}
                      </span>
                      <button
                        onClick={() => onIncreaseQuantity(item.id)}
                        className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center w-11 h-11 bg-white border border-gray-300 hover:bg-gray-100 rounded-lg flex items-center justify-center transition-colors"
                        aria-label="Sumar"
                      >
                        <Plus size={14} className="text-gray-700" />
                      </button>
                    </div>
                    <span className="flex-1 font-semibold text-sm text-gray-900 truncate">
                      {item.productName}
                    </span>
                    {hasPromo ? (
                      <span className="flex flex-col items-end leading-tight whitespace-nowrap">
                        <span className="text-xs text-gray-400 line-through">${formatPrice(promo!.listSubtotal)}</span>
                        <span className="text-sm font-bold text-gray-800">${formatPrice(promo!.subtotal)}</span>
                      </span>
                    ) : (
                      <span className="text-sm font-bold text-gray-800 whitespace-nowrap">
                        ${formatPrice(item.subtotal)}
                      </span>
                    )}
                    <button
                      onClick={() => onRemoveItem(item.id)}
                      className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center p-1 text-gray-400 hover:text-red-500 transition-colors"
                      aria-label="Eliminar"
                    >
                      <X size={14} />
                    </button>
                  </div>
                  {hasPromo && (
                    <p className="px-2 pb-1 pl-[7.5rem] text-xs text-orange-700 truncate">
                      {promo!.promoLabel} <span className="font-bold">-${formatPrice(promo!.discount)}</span>
                    </p>
                  )}
                  {/* Modificadores/notas en líneas sangradas "+ X" (patrón actual, vía props) */}
                  {renderItemExtras && renderItemExtras(item)}
                </div>
                );
              })}
            </div>
          )}

          {/* Totales + acciones — Hotfix 246: en Mesas siempre visibles */}
          <div className="border-t-2 border-gray-300 bg-white p-3 flex-shrink-0">
            <div className="space-y-1 mb-3">
              <div className="flex justify-between text-sm text-gray-600">
                <span>Subtotal</span>
                <span className="font-medium">${formatPrice(subtotal)}</span>
              </div>
              {/* HOTFIX 299: ahorro por promociones del carrito (el backend cobra el mismo calculo) */}
              {promoDiscount >= 0.5 && (
                <div className="flex justify-between text-sm text-orange-700">
                  <span>Promociones</span>
                  <span className="font-bold">-${formatPrice(promoDiscount)}</span>
                </div>
              )}
              {extraTotals}
              {/* TOTAL: el número más grande de la pantalla */}
              <div className="flex justify-between items-baseline text-3xl font-bold text-gray-900 pt-2 border-t border-gray-200">
                <span className="text-base font-bold">Total</span>
                <span className={accentText(accent)}>${formatPrice(total)}</span>
              </div>
            </div>

            {errorNode}

            <button
              onClick={onConfirm}
              disabled={saving || confirmDisabled}
              className="min-h-[44px] w-full h-12 bg-[#F97316] hover:bg-[#ea6a0a] text-white rounded-lg font-bold text-base transition-all shadow-md disabled:opacity-50 disabled:cursor-not-allowed flex items-center justify-center gap-2"
            >
              {saving ? (
                <>
                  <div className="animate-spin rounded-full h-5 w-5 border-b-2 border-white" />
                  {savingLabel}
                </>
              ) : (
                <>
                  <CreditCard size={18} />
                  {confirmLabel}
                </>
              )}
            </button>

            {footerExtra}

            {/* "Guardar sin productos" discreto: botón de texto pequeño al pie */}
            {onGuardarSinProductos && (
              <button
                onClick={handleSaveEmpty}
                disabled={saving || !canSaveEmpty}
                className="min-h-[44px] w-full mt-2 text-xs text-gray-400 hover:text-gray-600 transition-colors disabled:opacity-50 disabled:cursor-not-allowed py-1"
              >
                Guardar sin productos
              </button>
            )}
            <ConfirmDialog
              isOpen={confirmSaveEmpty}
              variant="default" /* sin relleno amarillo: naranja es el unico primario */
              title="¿Guardar sin productos?"
              message={`El carrito tiene ${nItems} ${nItems === 1 ? 'producto' : 'productos'}. Si guardas sin productos se crea un pedido de $0 y el carrito se descarta.`}
              confirmLabel="Guardar sin productos"
              cancelLabel="Volver al carrito"
              onCancel={() => setConfirmSaveEmpty(false)}
              onConfirm={() => { setConfirmSaveEmpty(false); onGuardarSinProductos?.(); }}
            />
          </div>
        </>
      )}
    </div>
  );
};

export default OrderTicket;
