import { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp, Loader2, Printer } from 'lucide-react';
import { playOrderAlert } from '@/lib/alert-sound';
import { usePrinterAlerts, type PrinterDown } from '@/hooks/usePrinterAlerts';

const TZ = 'America/Santiago';
const dia = (d: Date) => d.toLocaleDateString('es-CL', { timeZone: TZ, day: '2-digit', month: '2-digit' });
const hora = (d: Date) => d.toLocaleTimeString('es-CL', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const desde = (iso: string) => { const d = new Date(iso); return dia(d) === dia(new Date()) ? hora(d) : `el ${dia(d)} a las ${hora(d)}`; };
const sinSalir = (p: PrinterDown) => (p.comandas === p.total
  ? `${p.total} ${p.total === 1 ? 'comanda' : 'comandas'} sin salir`
  : `${p.total} ${p.total === 1 ? 'impresión' : 'impresiones'} sin salir`);
const ESTADO: Record<string, string> = { pending: 'En cola', sent: 'En cola', failed: 'Falló', expired: 'Vencida', cancelled: 'Cancelada' };

// Suena una vez por caida en este equipo: recargar la pagina no lo repite
const SONIDO = 'bw_impresoras_avisadas';
function sonarUnaVez(caidas: PrinterDown[]) {
  const claves = caidas.map((c) => `${c.printerId}:${c.downSince}`);
  let previas: string[] = [];
  try { previas = JSON.parse(localStorage.getItem(SONIDO) ?? '[]'); } catch { /* dato viejo: se reemplaza */ }
  if (!Array.isArray(previas)) previas = [];
  if (claves.some((k) => !previas.includes(k))) playOrderAlert(parseFloat(localStorage.getItem('qr_alert_volume') ?? '0.8'));
  localStorage.setItem(SONIDO, JSON.stringify(claves));
}

/** LOTE-ALERTA-IMPRESORA: aviso rojo fijo mientras una impresora del local no imprime. Se va solo cuando vuelve a imprimir. */
export default function PrinterDownBanner() {
  const { caidas, todo, una } = usePrinterAlerts();
  const [abierta, setAbierta] = useState<string | null>(null);
  const [todas, setTodas] = useState(false);
  const claves = caidas.map((c) => `${c.printerId}:${c.downSince}`).join();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (caidas.length) sonarUnaVez(caidas); }, [claves]);
  if (!caidas.length) return null;
  const visibles = todas ? caidas : caidas.slice(0, 2);
  const boton = 'min-h-[44px] px-4 rounded-lg text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60';

  return (
    <div role="alert" data-testid="impresora-caida" className="bg-red-700 text-white shrink-0 max-h-[45vh] overflow-y-auto divide-y divide-red-500">
      {visibles.map((p) => (
        <div key={p.printerId} data-testid="impresora-caida-fila" className="px-4 py-2">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Printer size={18} className="shrink-0" aria-hidden="true" />
            <p className="text-sm flex-1 min-w-[200px]">
              La impresora <b>{p.name}</b> no está imprimiendo desde <b>{desde(p.downSince)}</b> · <b>{sinSalir(p)}</b>
            </p>
            {p.jobs.length > 0 && (
              <button type="button" onClick={() => setAbierta(abierta === p.printerId ? null : p.printerId)} aria-expanded={abierta === p.printerId}
                className={`${boton} border border-red-300 hover:bg-red-800`}>
                Ver lista {abierta === p.printerId ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
              </button>
            )}
            <button type="button" onClick={() => todo.mutate(p.printerId)} disabled={todo.isPending} className={`${boton} bg-[#F97316] hover:bg-orange-600 border border-white`}>
              {todo.isPending && todo.variables === p.printerId && <Loader2 size={16} className="animate-spin" />}
              Reintentar todo
            </button>
          </div>
          {abierta === p.printerId && (
            <div className="mt-2 text-sm">
              {p.error && <p className="mb-2 text-red-100 break-words">Error de la impresora: {p.error}</p>}
              <p className="mb-1 text-red-100">
                Reintentar todo envía las comandas y pre-cuentas de los últimos 30 min. Las anteriores se reimprimen una a una.
                {p.total > p.jobs.length && ` Se muestran las últimas ${p.jobs.length}.`}
              </p>
              <ul className="divide-y divide-red-500">
                {p.jobs.map((j) => (
                  <li key={j.id} className="flex items-center gap-3 py-1">
                    <span className="flex-1 min-w-0">
                      <b>{j.tipo === 'Otra' ? 'Boleta u otra' : j.tipo}</b>{j.pedido ? ` ${j.pedido}` : ''} · {dia(new Date(j.createdAt))} {hora(new Date(j.createdAt))} · {ESTADO[j.status] ?? j.status}
                    </span>
                    {j.status !== 'pending' && j.status !== 'sent' && (
                      <button type="button" onClick={() => una.mutate(j.id)} disabled={una.isPending} className={`${boton} border border-red-300 hover:bg-red-800`}>Reimprimir</button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ))}
      {caidas.length > 2 && (
        <button type="button" onClick={() => setTodas(!todas)} className="w-full min-h-[44px] px-4 text-sm font-bold hover:bg-red-800">
          {todas ? 'Ver menos' : `Ver ${caidas.length - 2} ${caidas.length === 3 ? 'impresora más' : 'impresoras más'} sin imprimir`}
        </button>
      )}
    </div>
  );
}
