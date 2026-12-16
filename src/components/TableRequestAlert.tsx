import { createPortal } from 'react-dom';
import { Bell, Receipt, HandHelping } from 'lucide-react';
import type { TableRequest } from '@/hooks/useTableRequestAlerts';

interface TableRequestAlertProps {
  requests: TableRequest[];
  onDismiss: (id: string) => void;
  // LOTE UX3 MESAS (solo app mesero): "Terraza · 3" si el numero se repite entre secciones; null deja el aviso como antes
  etiqueta?: (r: TableRequest) => string | null;
}

export default function TableRequestAlert({ requests, onDismiss, etiqueta }: TableRequestAlertProps) {
  if (requests.length === 0) return null;

  const current = requests[0];
  const isCallWaiter = current.type === 'call_waiter';
  const conSeccion = etiqueta?.(current) ?? null;
  const mesa = conSeccion ?? current.tableNumber;

  const title = isCallWaiter ? '🔔 Mesero solicitado' : '📄 Cuenta solicitada';
  const body = (!conSeccion && current.message) || (
    isCallWaiter
      ? `Mesa ${mesa || '?'} solicita mesero`
      : `Mesa ${mesa || '?'} solicita la cuenta`
  );

  return (
    createPortal(<div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm text-slate-900">
      <div className="bg-white rounded-3xl shadow-2xl p-8 max-w-md w-full mx-4 text-center space-y-4 animate-bounce-once">
        <div className={`w-20 h-20 rounded-full flex items-center justify-center mx-auto ${
          isCallWaiter ? 'bg-orange-100' : 'bg-slate-100'
        }`}>
          {isCallWaiter ? (
            <HandHelping className="w-10 h-10 text-orange-500 animate-ring" />
          ) : (
            <Receipt className="w-10 h-10 text-slate-500 animate-ring" />
          )}
        </div>
        <h2 className="text-2xl font-extrabold text-gray-900">{title}</h2>
        <p className="text-lg text-gray-600">{body}</p>
        {current.tableNumber && (
          <div data-testid="aviso-mesa" className="inline-block max-w-full break-words bg-orange-500 text-white font-bold text-xl px-6 py-2 rounded-full">
            Mesa {mesa}
          </div>
        )}
        <p className="text-sm text-gray-400">
          {new Date(current.createdAt).toLocaleTimeString('es-CL', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
        </p>
        <button
          onClick={() => onDismiss(current.id)}
          className={`min-h-[44px] w-full py-4 font-bold text-lg rounded-xl transition-colors active:scale-95 ${
            isCallWaiter
              ? 'bg-orange-500 text-white hover:bg-orange-600'
              : 'bg-orange-50 text-orange-700 hover:bg-orange-100 border border-orange-300'
          }`}
        >
          ¡Voy! (Atendido)
        </button>
        {requests.length > 1 && (
          <p className="text-xs text-orange-500 font-semibold">
            +{requests.length - 1} solicitud{requests.length > 2 ? 'es' : ''} más en espera
          </p>
        )}
      </div>
    </div>, document.body)
  );
}