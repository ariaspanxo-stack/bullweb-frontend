import { createPortal } from 'react-dom';
import { useState } from 'react';
import { OriginBadge, CobroBadge, OriginFilterBar } from '@/components/orders/OriginBadge'; // LOTE-ORIGEN
import { matchesOrigin, originOf, type OriginFilter } from '@/lib/orderOrigin';
import { formatSaleNumber } from '@/utils/formatSaleNumber';
import { formatCurrency } from '@/lib/utils';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { usePermission } from '@/hooks/usePermission';
import {
  deliveryService,
  type DeliveryOrder,
  type DeliveryDriver,
  type DeliveryStatus,
} from '@/services/deliveryService';
import toast from 'react-hot-toast';
import { ConfirmDialog } from '@/components/ui/ConfirmDialog';
import { useConfirm } from '@/hooks/useConfirm';
import {
  Bike,
  MapPin,
  Phone,
  Clock,
  CheckCircle2,
  XCircle,
  PackageCheck,
  PackageOpen,
  RefreshCw,
  User,
  X,
} from 'lucide-react';

// HOTFIX 300 (B1-07): estado de la venta (orders.status) junto al estado del reparto
const SALE_STATUS_LABELS: Record<string, string> = {
  PENDING: 'Pendiente',
  PREPARING: 'En preparación',
  READY: 'Enviado',
  DELIVERED: 'Entregado',
  PAID: 'Pagada',
  CANCELLED: 'Anulada',
};

// ─── Configuración de estados ────────────────────────────────────────────────
const STATUS_CONFIG: Record<
  DeliveryStatus,
  { label: string; color: string; bg: string; icon: React.ElementType }
> = {
  PENDING: { label: 'Pendiente', color: 'text-yellow-700', bg: 'bg-yellow-100', icon: Clock },
  ASSIGNED: { label: 'Asignado', color: 'text-slate-700', bg: 'bg-slate-100', icon: Bike },
  PICKED_UP: { label: 'En camino', color: 'text-slate-700', bg: 'bg-slate-100', icon: PackageOpen },
  DELIVERED: { label: 'Entregado', color: 'text-slate-700', bg: 'bg-slate-100', icon: CheckCircle2 },
  CANCELLED: { label: 'Cancelado', color: 'text-red-700', bg: 'bg-red-100', icon: XCircle },
};

// HOTFIX 300 (B1-07): la columna Hora llamaba a funciones inexistentes (ReferenceError al pintar cualquier fila)
const CONTEXTUAL_LABEL: Record<DeliveryStatus, string> = {
  PENDING: 'Creado', ASSIGNED: 'Asignado', PICKED_UP: 'Recogido', DELIVERED: 'Entregado', CANCELLED: 'Actualizado',
};
const getContextualLabel = (s: DeliveryStatus) => CONTEXTUAL_LABEL[s] ?? 'Creado';
const getContextualTime = (d: DeliveryOrder): string | null =>
  d.status === 'ASSIGNED' ? d.assignedAt ?? d.createdAt
  : d.status === 'PICKED_UP' ? d.pickedUpAt ?? d.createdAt
  : d.status === 'DELIVERED' ? d.deliveredAt ?? d.updatedAt
  : d.status === 'CANCELLED' ? d.updatedAt
  : d.createdAt;

// ─── Modal de Asignación de Repartidor ───────────────────────────────────────
interface AssignModalProps {
  delivery: DeliveryOrder;
  onClose: () => void;
  onAssign: (driverId: string, estimatedTime?: number) => void;
  loading: boolean;
}

function AssignDriverModal({ delivery, onClose, onAssign, loading }: AssignModalProps) {
  const [driverId, setDriverId] = useState(delivery.driverId ?? '');
  const [estimatedTime, setEstimatedTime] = useState<string>(
    delivery.estimatedTime ? String(delivery.estimatedTime) : ''
  );

  const { data: drivers = [] } = useQuery({
    queryKey: ['delivery-drivers'],
    queryFn: () => deliveryService.getDrivers(),
    staleTime: 60_000,
  });

  return (
    createPortal(<div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 text-slate-900">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md mx-4">
        <div className="flex items-center justify-between p-6 border-b flex-wrap gap-2">
          <h2 className="text-xl font-bold text-gray-900">Asignar Repartidor</h2>
          <button onClick={onClose} className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center text-gray-400 hover:text-gray-600">
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-6 space-y-4">
          <div className="bg-gray-50 rounded-lg p-3 text-sm">
            <p className="font-medium text-gray-700">Pedido {formatSaleNumber(delivery.orders?.orderNumber)}</p>
            <p className="text-gray-500 flex items-center gap-1 mt-1">
              <MapPin className="w-3.5 h-3.5" />
              {delivery.deliveryAddress}
            </p>
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Repartidor <span className="text-red-500">*</span>
            </label>
            <select
              value={driverId}
              onChange={(e) => setDriverId(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-orange-300"
            >
              <option value="">Seleccionar repartidor...</option>
              {drivers.map((d: DeliveryDriver) => (
                <option key={d.id} value={d.id}>
                  {d.name}{d.phone ? ` — ${d.phone}` : ''}
                </option>
              ))}
            </select>
            {drivers.length === 0 && (
              <p className="text-xs text-orange-500 mt-1">
                No hay repartidores disponibles. Crea un usuario con rol &ldquo;Driver&rdquo;.
              </p>
            )}
          </div>

          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">
              Tiempo estimado (minutos)
            </label>
            <input
              type="number"
              min={1}
              value={estimatedTime}
              onChange={(e) => setEstimatedTime(e.target.value)}
              className="w-full border border-gray-300 rounded-lg px-3 py-2 focus:ring-2 focus:ring-orange-500"
              placeholder="ej. 30"
            />
          </div>
        </div>

        <div className="flex-wrap flex gap-3 p-6 border-t">
          <button
            onClick={onClose}
            className="min-h-[44px] flex-1 px-4 py-2 border border-gray-300 rounded-lg text-gray-700 hover:bg-gray-50"
          >
            Cancelar
          </button>
          <button
            onClick={() =>
              onAssign(driverId, estimatedTime ? parseInt(estimatedTime) : undefined)
            }
            disabled={loading || !driverId.trim()}
            className="min-h-[44px] flex-1 px-4 py-2 bg-white text-slate-700 rounded-lg hover:bg-slate-50 disabled:opacity-50 border border-slate-300"
          >
            {loading ? 'Asignando...' : 'Asignar'}
          </button>
        </div>
      </div>
    </div>, document.body)
  );
}

// ─── Página principal ─────────────────────────────────────────────────────────
export default function Delivery() {
  const queryClient = useQueryClient();
  const { confirm: confirmDialog, dialogProps } = useConfirm();
  const canManage = usePermission('delivery.manage');
  // HOTFIX 300: Repartidor (delivery.own sin delivery.view): solo sus repartos asignados, recogido y entregado
  const canView = usePermission('delivery.view');
  const hasOwn = usePermission('delivery.own');
  const ownOnly = hasOwn && !canView;
  const [statusFilter, setStatusFilter] = useState<DeliveryStatus | ''>('');
  const [assigningDelivery, setAssigningDelivery] = useState<DeliveryOrder | null>(null);

  // ── Queries ──────────────────────────────────────────────────────────────
  const { data: stats } = useQuery({
    queryKey: ['delivery-stats'],
    queryFn: () => deliveryService.getStats(),
    enabled: !ownOnly, // HOTFIX 300: el Repartidor no ve las cifras del local
    refetchInterval: 30000,
  });

  const { data: deliveryData, isLoading } = useQuery({
    queryKey: ['delivery-orders', statusFilter],
    queryFn: () =>
      deliveryService.listDeliveryOrders({
        status: statusFilter || undefined,
        limit: 50,
      }),
    refetchInterval: 30000,
  });

  const [originFilter, setOriginFilter] = useState<OriginFilter>('ALL'); // LOTE-ORIGEN
  const allDeliveries: DeliveryOrder[] = (deliveryData?.data as DeliveryOrder[]) ?? [];
  const deliveries = allDeliveries.filter((d) => matchesOrigin(originOf(d.orders), originFilter));

  // ── Mutations ────────────────────────────────────────────────────────────
  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['delivery-orders'] });
    queryClient.invalidateQueries({ queryKey: ['delivery-stats'] });
  };

  const assignMutation = useMutation({
    mutationFn: ({ id, driverId, estimatedTime }: { id: string; driverId: string; estimatedTime?: number }) =>
      deliveryService.assignDriver(id, driverId, estimatedTime),
    onSuccess: () => { invalidate(); toast.success('Repartidor asignado'); setAssigningDelivery(null); },
    onError: (e: any) => toast.error(e?.message || 'Error al asignar repartidor'),
  });

  const pickupMutation = useMutation({
    mutationFn: (id: string) => deliveryService.markPickedUp(id),
    onSuccess: () => { invalidate(); toast.success('Pedido marcado como recogido'); },
    onError: (e: any) => toast.error(e?.message || 'Error al actualizar estado'),
  });

  const deliveredMutation = useMutation({
    mutationFn: (id: string) => deliveryService.markDelivered(id),
    onSuccess: () => { invalidate(); toast.success('¡Pedido entregado!'); },
    onError: (e: any) => toast.error(e?.message || 'Error al marcar como entregado'),
  });

  const cancelMutation = useMutation({
    mutationFn: (id: string) => deliveryService.cancelDelivery(id),
    onSuccess: () => { invalidate(); toast.success('Delivery cancelado'); },
    onError: (e: any) => toast.error(e?.message || 'Error al cancelar'),
  });

  // ── Helpers ──────────────────────────────────────────────────────────────
  const handleCancel = async (d: DeliveryOrder) => {
    const ok = await confirmDialog({
      message: `¿Cancelar el delivery del pedido ${formatSaleNumber(d.orders?.orderNumber)}?`,
      confirmLabel: 'Cancelar delivery',
      variant: 'warning',
    });
    if (ok) cancelMutation.mutate(d.id);
  };

  const formatTime = (iso: string | null) => {
    if (!iso) return '—';
    return new Date(iso).toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });
  };

  const formatDate = (iso: string) => {
    return new Date(iso).toLocaleDateString('es', { day: '2-digit', month: '2-digit' });
  };

  // ── Render ────────────────────────────────────────────────────────────────
  return (
    <div className="space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-3xl font-bold text-gray-900">{ownOnly ? 'Mis repartos' : 'Delivery'}</h1>
        <p className="text-gray-500 mt-1">{ownOnly ? 'Repartos asignados a ti' : 'Gestión de pedidos a domicilio'}</p>
      </div>

      {/* Stats */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {[
            { key: 'total', label: 'Total', value: stats.total, color: 'bg-gray-100 text-gray-800' },
            { key: 'pending', label: 'Pendientes', value: stats.pending, color: 'bg-yellow-100 text-yellow-800' },
            { key: 'assigned', label: 'Asignados', value: stats.assigned, color: 'bg-slate-100 text-slate-700' },
            { key: 'pickedUp', label: 'En camino', value: stats.pickedUp, color: 'bg-slate-100 text-slate-700' },
            { key: 'delivered', label: 'Entregados', value: stats.delivered, color: 'bg-slate-100 text-slate-700' },
            { key: 'cancelled', label: 'Cancelados', value: stats.cancelled, color: 'bg-red-100 text-red-800' },
          ].map((s) => (
            <div key={s.key} className="bg-white rounded-xl border p-4 text-center">
              <div className={`inline-block px-2 py-0.5 rounded-full text-xs font-medium ${s.color} mb-2`}>
                {s.label}
              </div>
              <div className="text-3xl font-bold text-gray-900">{s.value}</div>
            </div>
          ))}
        </div>
      )}

      {/* Filtros por estado */}
      <div className="bg-white rounded-xl border p-4 flex flex-wrap gap-2 items-center">
        <button
          onClick={() => setStatusFilter('')}
          className={`min-h-[44px] px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
            statusFilter === '' ? 'bg-orange-50 text-orange-700 border border-orange-300' : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
          }`}
        >
          Todos
        </button>
        {(Object.keys(STATUS_CONFIG) as DeliveryStatus[]).map((s) => {
          const cfg = STATUS_CONFIG[s];
          return (
            <button
              key={s}
              onClick={() => setStatusFilter(statusFilter === s ? '' : s)}
              className={`min-h-[44px] px-3 py-1.5 rounded-lg text-sm font-medium transition-colors ${
                statusFilter === s
                  ? `${cfg.bg} ${cfg.color} ring-2 ring-current ring-offset-1`
                  : 'bg-gray-100 text-gray-600 hover:bg-gray-200'
              }`}
            >
              {cfg.label}
            </button>
          );
        })}

        <button
          onClick={() => {
            queryClient.invalidateQueries({ queryKey: ['delivery-orders'] });
            queryClient.invalidateQueries({ queryKey: ['delivery-stats'] });
          }}
          className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center ml-auto p-2 text-gray-500 hover:bg-gray-100 rounded-lg"
          title="Actualizar"
        >
          <RefreshCw className="w-4 h-4" />
        </button>
      </div>

      {/* LOTE-ORIGEN: filtro por origen */}
      <OriginFilterBar value={originFilter} onChange={setOriginFilter} origins={allDeliveries.map((d) => originOf(d.orders))} />

      {/* Tabla */}
      <div className="bg-white rounded-xl border overflow-hidden">
        {isLoading ? (
          <div className="p-8 text-center text-gray-500">Cargando pedidos...</div>
        ) : deliveries.length === 0 ? (
          <div className="p-12 text-center">
            <Bike className="w-12 h-12 text-gray-300 mx-auto mb-3" />
            <p className="text-gray-500">No hay pedidos de delivery</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[800px]">
              <thead className="bg-gray-50 border-b">
                <tr>
                  <th className="text-left px-4 py-3 text-sm font-medium text-gray-600">Pedido</th>
                  <th className="text-left px-4 py-3 text-sm font-medium text-gray-600">Cliente</th>
                  <th className="text-left px-4 py-3 text-sm font-medium text-gray-600">Dirección</th>
                  <th className="text-left px-4 py-3 text-sm font-medium text-gray-600">Repartidor</th>
                  <th className="text-left px-4 py-3 text-sm font-medium text-gray-600">Estado</th>
                  <th className="text-left px-4 py-3 text-sm font-medium text-gray-600">ETA</th>
                  <th className="text-left px-4 py-3 text-sm font-medium text-gray-600">Hora</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {deliveries.map((d) => {
                  const cfg = STATUS_CONFIG[d.status as DeliveryStatus] ?? STATUS_CONFIG.PENDING;
                  const Icon = cfg.icon;
                  return (
                    <tr key={d.id} className="hover:bg-gray-50 transition-colors">
                      <td className="px-4 py-3">
                        <div className="font-medium text-gray-900">{formatSaleNumber(d.orders?.orderNumber)}</div>
                        <div className="text-xs text-gray-400">
                          {/*
                            FIX BUG VISUAL: order.total del backend YA incluye el deliveryFee
                            (pos.service.ts: total = subtotal + deliveryFeeAmt).
                            Antes se mostraba "$total +$envío" lo que sugería sumar el envío
                            nuevamente encima del total (doblando el cobro en la lectura).
                            Ahora se muestra solo el total final con una aclaración pequeña.
                          */}
                          {d.orders?.total ? formatCurrency(Number(d.orders.total)) : ''}
                          {d.orders?.deliveryFee
                            ? ` · (incluye ${formatCurrency(Number(d.orders.deliveryFee))} envío)`
                            : ''}
                        </div>
                        {/* HOTFIX 300 (B1-07): estado de la venta en el POS y origen del pedido */}
                        <div className="text-xs text-gray-500" data-testid="delivery-venta">
                          Venta: {SALE_STATUS_LABELS[d.orders?.status ?? ''] ?? d.orders?.status ?? '—'}
                          {originOf(d.orders) === 'MANUAL' ? ' · POS / mesero' : ''}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 empty:hidden">
                          <OriginBadge origin={originOf(d.orders)} code={d.orders?.qrCode} />
                          <CobroBadge cobro={d.orders?.cobro} />
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1.5">
                          <User className="w-3.5 h-3.5 text-gray-400 flex-shrink-0" />
                          <span className="text-sm text-gray-800">{d.customers?.name ?? '—'}</span>
                        </div>
                        {d.deliveryPhone && (
                          <div className="flex items-center gap-1.5 mt-0.5">
                            <Phone className="w-3 h-3 text-gray-400 flex-shrink-0" />
                            <span className="text-xs text-gray-500">{d.deliveryPhone}</span>
                          </div>
                        )}
                      </td>

                      <td className="px-4 py-3 max-w-[200px]">
                        <div className="flex items-start gap-1.5">
                          <MapPin className="w-3.5 h-3.5 text-gray-400 flex-shrink-0 mt-0.5" />
                          <span className="text-sm text-gray-600 line-clamp-2">{d.deliveryAddress}</span>
                        </div>
                      </td>

                      <td className="px-4 py-3">
                        {d.users ? (
                          <div className="flex items-center gap-1.5">
                            <Bike className="w-3.5 h-3.5 text-slate-500" />
                            <span className="text-sm text-gray-700">{d.users.name}</span>
                          </div>
                        ) : (
                          <span className="text-sm text-gray-400 italic">Sin asignar</span>
                        )}
                      </td>

                      <td className="px-4 py-3">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-medium ${cfg.bg} ${cfg.color}`}>
                          <Icon className="w-3.5 h-3.5" />
                          {cfg.label}
                        </span>
                      </td>

                      <td className="px-4 py-3 text-sm text-gray-600">
                        {d.estimatedTime ? `${d.estimatedTime} min` : '—'}
                      </td>

                      <td className="px-4 py-3 text-xs text-gray-500">
                        <div className="text-gray-400">{getContextualLabel(d.status as DeliveryStatus)}</div>
                        <div className="font-medium text-gray-700">{formatTime(getContextualTime(d))}</div>
                        <div>{formatDate(getContextualTime(d) ?? d.createdAt)}</div>
                      </td>

                      <td className="px-4 py-3">
                        <div className="flex items-center gap-1 justify-end">
                          {/* Acciones de gestión — solo para usuarios con delivery.manage */}
                          {canManage && ['PENDING', 'ASSIGNED'].includes(d.status) && (
                            <button
                              onClick={() => setAssigningDelivery(d)}
                              className="min-h-[44px] px-2 py-1 text-xs bg-slate-50 text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                              title="Asignar repartidor"
                            >
                              <Bike className="w-3.5 h-3.5 inline mr-1" />
                              Asignar
                            </button>
                          )}

                          {/* Marcar recogido */}
                          {(canManage || ownOnly) && d.status === 'ASSIGNED' && (
                            <button
                              onClick={() => pickupMutation.mutate(d.id)}
                              disabled={pickupMutation.isPending}
                              className="min-h-[44px] px-2 py-1 text-xs bg-slate-50 text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                              title="Marcar como recogido"
                            >
                              <PackageOpen className="w-3.5 h-3.5 inline mr-1" />
                              Recogido
                            </button>
                          )}

                          {/* Marcar entregado */}
                          {(canManage || ownOnly) && d.status === 'PICKED_UP' && (
                            <button
                              onClick={() => deliveredMutation.mutate(d.id)}
                              disabled={deliveredMutation.isPending}
                              className="min-h-[44px] px-2 py-1 text-xs bg-slate-50 text-slate-700 hover:bg-slate-100 rounded-lg transition-colors"
                              title="Marcar como entregado"
                            >
                              <PackageCheck className="w-3.5 h-3.5 inline mr-1" />
                              Entregado
                            </button>
                          )}

                          {/* Cancelar */}
                          {canManage && !['DELIVERED', 'CANCELLED'].includes(d.status) && (
                            <button
                              onClick={() => handleCancel(d)}
                              disabled={cancelMutation.isPending}
                              className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center p-1.5 text-red-500 hover:bg-red-50 rounded-lg transition-colors"
                              title="Cancelar"
                            >
                              <XCircle className="w-4 h-4" />
                            </button>
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Modal asignar repartidor */}
      {assigningDelivery && (
        <AssignDriverModal
          delivery={assigningDelivery}
          onClose={() => setAssigningDelivery(null)}
          onAssign={(driverId, estimatedTime) =>
            assignMutation.mutate({ id: assigningDelivery.id, driverId, estimatedTime })
          }
          loading={assignMutation.isPending}
        />
      )}
      <ConfirmDialog {...dialogProps} />
    </div>
  );
}
