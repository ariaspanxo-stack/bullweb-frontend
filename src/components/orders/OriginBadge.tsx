// LOTE-ORIGEN: etiqueta de origen, cobro del reparto y filtro por origen. La etiqueta es informativa (no es boton): morado solo aqui.
import { CheckCircle } from 'lucide-react';
import { ORIGIN_LABELS, matchesOrigin, type Cobro, type OrderOrigin, type OriginFilter } from '@/lib/orderOrigin';
import { formatCurrency } from '@/lib/utils';

/** Pedido manual: no muestra nada. */
export function OriginBadge({ origin, code, className = '' }: { origin?: OrderOrigin; code?: string | null; className?: string }) {
  if (!origin || origin === 'MANUAL') return null;
  const qr = origin === 'QR';
  return (
    <span
      data-testid="origen-badge"
      data-origen={origin}
      className={`inline-flex max-w-full items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold text-white whitespace-nowrap ${qr ? 'bg-[#7C3AED]' : 'bg-slate-700'} ${className}`}
    >
      {qr ? '📱 ' : ''}{ORIGIN_LABELS[origin]}
      {qr && code && <span className="font-semibold tabular-nums">· {code}</span>}
    </span>
  );
}

/** PAGADO o COBRAR $X con el medio que eligio el cliente. LOTE-ORIGEN-B: transferencia sin pago registrado = VERIFICAR TRANSFERENCIA $X. */
export function CobroBadge({ cobro, className = '' }: { cobro?: Cobro | null; className?: string }) {
  if (!cobro) return null;
  const verificar = !cobro.paid && cobro.transfer === true;
  const medio = cobro.method && !verificar ? cobro.method.charAt(0).toUpperCase() + cobro.method.slice(1) : null;
  return (
    <span
      data-testid="cobro-badge"
      data-pagado={cobro.paid ? '1' : '0'}
      className={`inline-flex max-w-full flex-wrap items-center gap-x-1.5 rounded-md border px-2 py-1 text-sm text-slate-900 ${cobro.paid ? 'border-slate-300 bg-slate-100' : 'border-orange-300 bg-orange-50'} ${className}`}
    >
      {cobro.paid && <CheckCircle size={14} className="flex-shrink-0" aria-hidden />}
      <strong className="font-bold tabular-nums">{cobro.paid ? 'PAGADO' : `${verificar ? 'VERIFICAR TRANSFERENCIA' : 'COBRAR'} ${formatCurrency(cobro.due)}`}</strong>
      {medio && <span className="min-w-0 break-words font-medium text-slate-700">{medio}</span>}
    </span>
  );
}

const FILTERS: { key: OriginFilter; label: string }[] = [
  { key: 'ALL', label: 'Todos' }, { key: 'QR', label: 'Carta QR' }, { key: 'MANUAL', label: 'Manuales' }, { key: 'APPS', label: 'Apps' },
];

export function OriginFilterBar({ value, onChange, origins, className = '' }: {
  value: OriginFilter; onChange: (f: OriginFilter) => void; origins: (OrderOrigin | undefined)[]; className?: string;
}) {
  return (
    <div className={`flex flex-wrap gap-2 ${className}`} role="group" aria-label="Filtrar por origen" data-testid="filtro-origen">
      {FILTERS.map((f) => (
        <button
          key={f.key}
          type="button"
          aria-pressed={value === f.key}
          onClick={() => onChange(f.key)}
          className={`min-h-[44px] flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all border ${
            value === f.key ? 'bg-slate-50 border-slate-800 text-slate-800' : 'bg-white text-gray-600 border-gray-200 hover:border-slate-300 hover:text-slate-700'
          }`}
        >
          {f.label}
          <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-gray-100 text-gray-600 tabular-nums">
            {origins.filter((o) => matchesOrigin(o, f.key)).length}
          </span>
        </button>
      ))}
    </div>
  );
}
