// ═══════════════════════════════════════════════════════════════
// MostradorTab — Tab mostrador del POS Restaurant
// ═══════════════════════════════════════════════════════════════

import { useState } from 'react';
import { Plus, ShoppingBag } from 'lucide-react';
import { useRestaurant } from '../../../contexts/RestaurantContext';
import { OrderCardCompact } from '../shared/OrderCardCompact';
import { DeliveryOrderModal } from '../shared/DeliveryOrderModal';
import type { Sale } from '../../../types/restaurant.types';
import { STATUS_STYLES } from '../shared/orderStatusStyles';
import { OriginFilterBar } from '../../orders/OriginBadge'; // LOTE-ORIGEN
import { matchesOrigin, type OriginFilter } from '../../../lib/orderOrigin';

type StatusFilter = 'ALL' | 'PENDING' | 'PREPARING' | 'READY';

const STATUS_TABS: { key: StatusFilter; label: string; dot: string }[] = [
  { key: 'ALL',       label: 'Todas',                         dot: 'bg-gray-400'                 },
  { key: 'PENDING',   label: STATUS_STYLES.PENDING.label,     dot: STATUS_STYLES.PENDING.dot     },
  { key: 'PREPARING', label: STATUS_STYLES.PREPARING.label,   dot: STATUS_STYLES.PREPARING.dot   },
  { key: 'READY',     label: STATUS_STYLES.READY.label,       dot: STATUS_STYLES.READY.dot       },
];

export function MostradorTab() {
  const {
    mostradorOrders,
    setShowMostradorModal,
    setOrderForEdit,
    handlePayOrderFromCard,
    handleUpdateMostradorStatus,
    handleCancelOrder,
    loadOrders,
  } = useRestaurant();

  const [statusFilter, setStatusFilter] = useState<StatusFilter>('ALL');
  const [selectedOrder, setSelectedOrder] = useState<Sale | null>(null);
  const [originFilter, setOriginFilter] = useState<OriginFilter>('ALL'); // LOTE-ORIGEN
  const byOrigin = mostradorOrders.filter((o) => matchesOrigin(o.origin, originFilter));

  const activeCount = mostradorOrders.length;

  // Contadores por estado para los tabs
  const countByStatus = (s: string) => byOrigin.filter((o) => o.status === s).length;

  // Filtrado
  const filtered: Sale[] =
    statusFilter === 'ALL'
      ? byOrigin
      : byOrigin.filter((o) => o.status === statusFilter);

  return (
    <div>
      {/* Modal detalle de orden */}
      {selectedOrder && (
        <DeliveryOrderModal
          order={selectedOrder}
          variant="mostrador"
          onClose={() => setSelectedOrder(null)}
          onUpdate={() => {}}
        />
      )}
      {/* ── Header ── */}
      <div className="flex items-center justify-between mb-4 pb-4 border-b border-gray-100 flex-wrap gap-2">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 bg-slate-100 rounded-xl flex items-center justify-center flex-shrink-0">
            <ShoppingBag size={20} className="text-slate-700" />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-800">Órdenes para llevar</h2>
            {activeCount > 0 && (
              <p className="text-xs text-slate-500 font-medium mt-0.5">
                {activeCount} {activeCount !== 1 ? 'órdenes' : 'orden'} activa{activeCount !== 1 ? 's' : ''}
              </p>
            )}
          </div>
        </div>
        <button
          onClick={() => setShowMostradorModal(true)}
          className="min-h-[44px] flex items-center gap-2 h-11 px-4 bg-[#F97316] hover:bg-[#EA580C] text-white rounded-xl font-semibold text-sm transition-colors"
        >
          <Plus size={16} />
          Nueva Orden
        </button>
      </div>

      {/* LOTE-ORIGEN: filtro por origen */}
      {activeCount > 0 && <OriginFilterBar value={originFilter} onChange={setOriginFilter} origins={mostradorOrders.map((o) => o.origin)} className="mb-2" />}

      {/* ── Tabs de estado ── */}
      {activeCount > 0 && (
        <div className="flex gap-2 mb-4 flex-wrap">
          {STATUS_TABS.map((tab) => {
            const count = tab.key === 'ALL' ? byOrigin.length : countByStatus(tab.key);
            const isActive = statusFilter === tab.key;
            return (
              <button
                key={tab.key}
                onClick={() => setStatusFilter(tab.key)}
                className={`min-h-[44px] flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all border ${
                  isActive
                    ? 'bg-slate-50 border-[1.5px] border-slate-800 text-slate-800'
                    : 'bg-white text-gray-600 border-gray-200 hover:border-slate-300 hover:text-slate-700'
                }`}
              >
                <span className={`w-2 h-2 rounded-full flex-shrink-0 ${tab.dot}`} />
                {tab.label}
                <span className={`ml-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold ${
                  isActive ? 'bg-white text-slate-800' : 'bg-gray-100 text-gray-500'
                }`}>
                  {count}
                </span>
              </button>
            );
          })}
        </div>
      )}

      {/* ── Empty State ── */}
      {mostradorOrders.length === 0 ? (
        <div className="flex flex-col items-center py-20 to-white rounded-2xl border border-dashed border-slate-200">
          <svg width="120" height="120" viewBox="0 0 120 120" fill="none" xmlns="http://www.w3.org/2000/svg" className="mb-5">
            <circle cx="60" cy="60" r="56" fill="#EFF6FF" />
            <rect x="30" y="42" width="60" height="46" rx="8" fill="#DBEAFE" />
            <rect x="38" y="52" width="44" height="7" rx="3.5" fill="#93C5FD" />
            <rect x="38" y="65" width="30" height="5" rx="2.5" fill="#BFDBFE" />
            <rect x="38" y="76" width="20" height="5" rx="2.5" fill="#BFDBFE" />
            <path d="M46 42c0-7.732 6.268-14 14-14s14 6.268 14 14" stroke="#3B82F6" strokeWidth="3" strokeLinecap="round" />
          </svg>
          <p className="text-lg font-semibold text-gray-700">Sin órdenes para llevar</p>
          <p className="text-sm text-gray-400 mt-1 mb-6">Las nuevas órdenes aparecerán aquí</p>
          <button
            onClick={() => setShowMostradorModal(true)}
            className="min-h-[44px] flex items-center gap-2 px-6 py-3 bg-[#F97316] hover:bg-[#ea6a0a] text-white rounded-xl font-semibold text-sm transition-all shadow-md "
          >
            <Plus size={16} />
            Crear primera orden
          </button>
        </div>
      ) : filtered.length === 0 ? (
        /* Empty de filtro */
        <div className="flex flex-col items-center py-12 text-gray-400">
          <p className="text-sm font-medium">{byOrigin.length === 0 ? 'Sin órdenes de este origen' : `Sin órdenes con estado "${STATUS_TABS.find(t => t.key === statusFilter)?.label}"`}</p>
          <button
            onClick={() => { setStatusFilter('ALL'); setOriginFilter('ALL'); }}
            className="min-h-[44px] mt-2 text-xs text-slate-500 hover:underline"
          >
            Ver todas
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4 items-stretch">
          {filtered.map((order: Sale) => (
            <OrderCardCompact
              key={order.id}
              order={order}
              variant="mostrador"
              onEdit={setOrderForEdit}
              onPay={handlePayOrderFromCard}
              onCancel={handleCancelOrder}
              onUpdateStatus={(o, s) => handleUpdateMostradorStatus(o, s as any)}
              onCardClick={setSelectedOrder}
              onRefresh={loadOrders}
            />
          ))}
        </div>
      )}
    </div>
  );
}
