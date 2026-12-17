// ═══════════════════════════════════════════════════════════════
// RestaurantHeader — Barra compacta: tabs + controles
// ═══════════════════════════════════════════════════════════════

import { useState } from 'react';
import {
  LayoutGrid,
  ShoppingBag,
  Truck,
  RefreshCw,
  DollarSign,
  Bell,
  BellRing,
  ArrowLeftRight,
} from 'lucide-react';
import { useRestaurant } from '../../../contexts/RestaurantContext';
import { useAuthStore } from '../../../store/authStore';
import { usePermission } from '../../../hooks/usePermission'; // HOTFIX 299
import { CashMovementModal } from '../../cash/CashMovementModal'; // HOTFIX 299

export function RestaurantHeader({ showShiftBanner, onOpenShift }: { showShiftBanner?: boolean; onOpenShift?: () => void }) {
  const [dismissed, setDismissed] = useState(false);
  const user = useAuthStore(s => s.user);
  const userPerms = (user?.role?.permissions ?? []) as string[];
  const isAdmin   = userPerms.includes('ALL_PERMISSIONS') || user?.role?.name === 'Administrador';
  const canTab    = (tab: string) => isAdmin || userPerms.includes(`pos.${tab}`);
  // HOTFIX 299 (B2-06)
  const canMovIncome  = usePermission('cash_movements.income');
  const canMovExpense = usePermission('cash_movements.expense');
  const [showMovement, setShowMovement] = useState(false);

  const {
    cashSession,
    billRequests,
    newBillAlert,
    setShowBillPanel,
    setShowCloseModal,
    activeTab,
    handleTabChange,
    handleRefresh,
    mostradorOrders,
    deliveryOrders,
    stats,
  } = useRestaurant();

  return (
    <div className="bg-white border-b border-slate-200 shadow-sm">
      {showShiftBanner && !dismissed && (
        <div className="bg-amber-50 border border-amber-200 text-amber-900 text-sm px-4 py-1.5 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-1.5">
            <span className="text-sm">⚠️</span>
            <p className="text-sm text-amber-900">Sin turno activo</p>
          </div>
          <div className="flex-wrap flex items-center gap-2">
            <button onClick={onOpenShift} className="min-h-[44px] h-9 px-3 rounded-lg bg-[#F97316] hover:bg-orange-600 text-white text-sm font-semibold transition-colors">Abrir</button>
            <button onClick={() => setDismissed(true)} aria-label="Cerrar aviso de turno" className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-amber-400 hover:text-amber-600 hover:bg-amber-100 text-sm leading-none">✕</button>{/* LOTE UX4-B (#11): 44x44 */}
          </div>
        </div>
      )}
      <div className="px-4 py-2 flex flex-wrap items-center justify-between gap-3">
        {/* Tab bar */}
        <div className="flex basis-full w-full sm:basis-auto sm:inline-flex sm:w-fit items-center gap-1 bg-gray-100 p-1 rounded-xl">
          {/* ── Mesas ── solo si tiene pos.mesas */}
          {canTab('mesas') && (
            <button
              onClick={() => handleTabChange('mesas')}
              className={`min-h-[44px] flex flex-1 sm:flex-none min-w-0 items-center justify-center gap-1 sm:gap-2 px-1.5 sm:px-5 py-2.5 rounded-lg font-semibold text-[13px] sm:text-sm transition-all duration-200 cursor-pointer ${
                activeTab === 'mesas'
                  ? 'bg-white shadow-sm text-gray-900'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              <LayoutGrid size={18} className="hidden sm:block" />
              Mesas
              {stats && stats.occupiedTables > 0 && (
                <span className={`min-w-[20px] h-5 px-1 flex items-center justify-center rounded-full text-xs font-black ${
                  activeTab === 'mesas' ? 'bg-orange-100 text-orange-700' : 'bg-slate-200 text-slate-600'
                }`}>
                  {stats.occupiedTables}
                </span>
              )}
            </button>
          )}

          {/* ── Mostrador ── solo si tiene pos.mostrador */}
          {canTab('mostrador') && (
            <button
              onClick={() => handleTabChange('mostrador')}
              className={`min-h-[44px] flex flex-1 sm:flex-none min-w-0 items-center justify-center gap-1 sm:gap-2 px-1.5 sm:px-5 py-2.5 rounded-lg font-semibold text-[13px] sm:text-sm transition-all duration-200 cursor-pointer ${
                activeTab === 'mostrador'
                  ? 'bg-white shadow-sm text-gray-900'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              <ShoppingBag size={18} className="hidden sm:block" />
              Mostrador
              {mostradorOrders.length > 0 && (
                <span className={`min-w-[20px] h-5 px-1 flex items-center justify-center rounded-full text-xs font-black ${
                  activeTab === 'mostrador'
                    ? 'bg-slate-100 text-slate-700'
                    : 'bg-slate-200 text-slate-600'
                } ${activeTab !== 'mostrador' ? 'animate-pulse' : ''}`}>
                  {mostradorOrders.length}
                </span>
              )}
              {mostradorOrders.filter(o => (o as any).source === 'QR_CARTA' && o.status === 'PENDING').length > 0 && (
                <span className={`min-w-[22px] h-5 px-1 flex items-center justify-center rounded-full text-[10px] font-black ${
                  activeTab === 'mostrador' ? 'bg-white/30 text-white' : 'bg-slate-500 text-white'
                }`} title="Pedidos QR">QR</span>
              )}
            </button>
          )}

          {/* ── Delivery ── solo si tiene pos.delivery */}
          {canTab('delivery') && (
            <button
              onClick={() => handleTabChange('delivery')}
              className={`min-h-[44px] flex flex-1 sm:flex-none min-w-0 items-center justify-center gap-1 sm:gap-2 px-1.5 sm:px-5 py-2.5 rounded-lg font-semibold text-[13px] sm:text-sm transition-all duration-200 cursor-pointer ${
                activeTab === 'delivery'
                  ? 'bg-white shadow-sm text-gray-900'
                  : 'text-gray-500 hover:text-gray-900'
              }`}
            >
              <Truck size={18} className="hidden sm:block" />
              Delivery
              {deliveryOrders.length > 0 && (
                <span className={`min-w-[20px] h-5 px-1 flex items-center justify-center rounded-full text-xs font-black ${
                  activeTab === 'delivery'
                    ? 'bg-slate-100 text-slate-700'
                    : 'bg-slate-200 text-slate-600'
                } ${activeTab !== 'delivery' ? 'animate-pulse' : ''}`}>
                  {deliveryOrders.length}
                </span>
              )}
              {deliveryOrders.filter(o => (o as any).source === 'QR_CARTA' && o.status === 'PENDING').length > 0 && (
                <span className={`min-w-[22px] h-5 px-1 flex items-center justify-center rounded-full text-[10px] font-black ${
                  activeTab === 'delivery' ? 'bg-white/30 text-white' : 'bg-slate-500 text-white'
                }`} title="Pedidos QR">QR</span>
              )}
            </button>
          )}
        </div>

        {/* Controles funcionales */}
        <div className="flex-wrap flex items-center gap-2">
          <button
            onClick={handleRefresh}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center p-2 hover:bg-gray-100 rounded-lg transition-colors border border-gray-200"
            title="Actualizar datos"
          >
            <RefreshCw size={15} className="text-gray-400" />
          </button>

          {cashSession?.isOpen && cashSession.session && (
            <>
              <div className="flex items-center gap-1.5 bg-[#1E2A4A] text-white text-xs font-semibold h-7 px-3 rounded-full">
                <div className="w-1.5 h-1.5 bg-white rounded-full animate-pulse" />
                Turno abierto
              </div>
              {/* HOTFIX 299 (B2-06): ingresos y retiros con motivo desde el turno del cajero */}
              {(canMovIncome || canMovExpense) && (
                <button
                  onClick={() => setShowMovement(true)}
                  className="flex items-center gap-1.5 bg-gray-100 hover:bg-gray-200 text-gray-600 text-xs font-medium px-3 min-h-[44px] rounded-full transition-colors"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5" />
                  Movimiento de caja
                </button>
              )}
              <button
                onClick={() => setShowCloseModal(true)}
                className="min-h-[44px] flex items-center gap-1.5 bg-gray-100 hover:bg-gray-200 text-gray-600 text-xs font-medium px-3 py-1.5 rounded-full transition-colors"
              >
                <DollarSign className="w-3.5 h-3.5" />
                Cerrar turno
              </button>
            </>
          )}
          {showMovement && cashSession?.isOpen && cashSession.session && (
            <CashMovementModal
              sessionId={cashSession.session.id}
              canIncome={canMovIncome}
              canExpense={canMovExpense}
              onClose={() => setShowMovement(false)}
            />
          )}

          <button
            onClick={() => setShowBillPanel(p => !p)}
            className={`min-h-[44px] relative flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all duration-200 ${
              billRequests.length > 0
                ? newBillAlert
                  ? 'bg-orange-500 text-white scale-110 shadow-lg '
                  : 'bg-orange-500/90 text-white'
                : 'bg-gray-100 text-gray-500'
            }`}
          >
            {billRequests.length > 0 && newBillAlert
              ? <BellRing className="w-3.5 h-3.5 animate-bounce" />
              : <Bell    className="w-3.5 h-3.5" />
            }
            {billRequests.length > 0 ? (
              <>
                {billRequests.length === 1
                  ? `${billRequests[0].tableName} · Cuenta`
                  : `${billRequests.length} cuentas`
                }
                <span className="absolute -top-0.5 -right-0.5 w-2 h-2 bg-red-500 rounded-full animate-pulse" />
              </>
            ) : 'Cuentas'}
          </button>
        </div>
      </div>
    </div>
  );
}
