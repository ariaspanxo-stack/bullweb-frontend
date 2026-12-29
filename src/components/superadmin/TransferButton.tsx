// LOTE-SA-TRANSFERENCIA: "Registrar transferencia · +30 días". Va junto a cada "Cortesía +7".
// El vencimiento nuevo lo calcula el servidor (GET /transfer) y aqui solo se muestra. No cambia plan ni precio de la ficha.
import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Banknote } from 'lucide-react';
import toast from 'react-hot-toast';
import superadminService, { type TransferSA } from '@/services/superadmin/superadminService';
import { isoToClDate } from '@/lib/planLabel';

const fmtCLP = (n: number) => `$${Math.round(n).toLocaleString('es-CL')}`;
/** '25.500' o '25500' -> 25500; null si no es un entero entre 1 y 1.000.000 (el mismo tope del servidor). */
const parseAmount = (t: string): number | null => {
  const s = t.trim().replace(/^\$/, '');
  const n = /^(\d+|\d{1,3}(\.\d{3})+)$/.test(s) ? Number(s.replace(/\./g, '')) : NaN;
  return n >= 1 && n <= 1_000_000 ? n : null;
};
const FIELD = 'mt-1 w-full min-h-[44px] bg-gray-950 border border-white/10 rounded-lg px-3 text-sm text-gray-100 focus:border-[#F97316] focus:ring-1 focus:ring-[#F97316] outline-none';

export function TransferButton({ tenantId, blocked = false, onDone }: { tenantId: string; blocked?: boolean; onDone?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" data-testid="sa-transferencia" disabled={blocked} onClick={() => setOpen(true)}
        title={blocked ? 'Local cancelado o archivado' : undefined}
        className="inline-flex items-center justify-center gap-2 min-h-[44px] px-3 rounded-lg bg-[#F97316] hover:bg-orange-600 text-white text-sm font-semibold whitespace-nowrap disabled:opacity-50 disabled:cursor-not-allowed">
        <Banknote className="w-4 h-4 flex-shrink-0" />Registrar transferencia · +30 días
      </button>
      {open && <TransferModal tenantId={tenantId} onClose={() => setOpen(false)} onDone={onDone} />}
    </>
  );
}

function Aviso({ children, testid }: { children: React.ReactNode; testid: string }) {
  return (
    <p className="flex gap-2 text-sm text-amber-300 mb-3" data-testid={testid}>
      <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" /><span>{children}</span>
    </p>
  );
}

function TransferModal({ tenantId, onClose, onDone }: { tenantId: string; onClose: () => void; onDone?: () => void }) {
  const qc = useQueryClient();
  const [key] = useState(() => crypto.randomUUID()); // una clave por ventana: el reintento no crea otro pago
  const [amount, setAmount] = useState<string | null>(null); // null = precio de la ficha
  const [paidOn, setPaidOn] = useState(''); // '' = hoy (fecha Chile del servidor)
  const [note, setNote] = useState('');
  const [duplicate, setDuplicate] = useState(false);
  const [busy, setBusy] = useState(false);
  const sending = useRef(false);
  const last = useRef<TransferSA | null>(null);

  const { data, error, isFetching } = useQuery({
    queryKey: ['superadmin', 'transfer', tenantId, paidOn],
    queryFn: () => superadminService.getTransfer(tenantId, paidOn || undefined),
    staleTime: 0, gcTime: 0, retry: false, refetchOnWindowFocus: false,
  });
  useEffect(() => { if (data) last.current = data; }, [data]);
  const info = data ?? last.current; // al cambiar la fecha se mantienen los datos del local

  const text = amount ?? (info?.priceCLP != null ? String(info.priceCLP) : '');
  const value = parseAmount(text);
  const day = paidOn || info?.today || '';
  const ready = !!data && !error && !isFetching && value !== null && !busy;

  const send = async () => {
    if (!ready || sending.current || value === null) return;
    sending.current = true;
    setBusy(true);
    try {
      const r = await superadminService.registerTransfer(tenantId, { amount: value, paidOn: day, note: note.trim() || undefined, idempotencyKey: key, confirmDuplicate: duplicate || undefined });
      toast.success(`Transferencia registrada: activo hasta el ${isoToClDate(r.dueAt)}`);
      onClose();
      qc.invalidateQueries({ queryKey: ['superadmin'] });
      onDone?.();
    } catch (e: any) {
      if (e?.code === 'DUPLICATE_TRANSFER') setDuplicate(true);
      else toast.error(e?.message ?? 'No se pudo registrar la transferencia');
    } finally {
      sending.current = false;
      setBusy(false);
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/60 px-4" data-superadmin role="dialog" aria-modal="true" aria-label="Registrar transferencia" data-testid="sa-transf-modal" onClick={(e) => e.stopPropagation()}>
      <div className="w-full max-w-md max-h-[90vh] overflow-y-auto bg-gray-900 border border-white/10 rounded-2xl p-6 shadow-2xl">
        <h4 className="text-lg font-bold text-gray-100 mb-3">Registrar transferencia</h4>
        {!info ? (
          <p className="text-sm text-gray-400 mb-5" data-testid="sa-transf-estado">{error ? (error as Error).message : 'Cargando…'}</p>
        ) : (
          <>
            <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm mb-4" data-testid="sa-transf-local">
              <dt className="text-gray-500">Local</dt><dd className="font-bold text-gray-100 break-words">{info.name}</dd>
              <dt className="text-gray-500">Plan</dt><dd className="text-gray-200">{info.planLabel} · {info.priceCLP != null ? <b>{fmtCLP(info.priceCLP)}/mes</b> : 'sin precio'}</dd>
              <dt className="text-gray-500">Vence</dt><dd className="text-gray-200">{info.dueAt ? isoToClDate(info.dueAt) : '—'}</dd>
            </dl>

            <label className="block mb-3">
              <span className="text-xs text-gray-500">Monto recibido en pesos</span>
              <input type="text" inputMode="numeric" value={text} disabled={busy} data-testid="sa-transf-monto"
                onChange={(e) => { setAmount(e.target.value); setDuplicate(false); }} className={`${FIELD} font-bold`} />
              {text !== '' && value === null && <span className="block mt-1 text-xs text-rose-400">Monto: ingresa un entero entre 1 y 1.000.000</span>}
            </label>
            <label className="block mb-3">
              <span className="text-xs text-gray-500">Fecha de pago</span>
              <input type="date" value={day} min={info.minPaidOn} max={info.today} disabled={busy} data-testid="sa-transf-fecha"
                onChange={(e) => { setPaidOn(e.target.value); setDuplicate(false); }} className={`${FIELD} [color-scheme:dark]`} />
            </label>
            <label className="block mb-4">
              <span className="text-xs text-gray-500">Nota (opcional)</span>
              <input type="text" value={note} maxLength={500} disabled={busy} data-testid="sa-transf-nota" onChange={(e) => setNote(e.target.value)} className={FIELD} />
            </label>

            {value !== null && info.priceCLP != null && value !== info.priceCLP && (
              <Aviso testid="sa-transf-aviso-monto">El monto es distinto al precio de la ficha (<b>{fmtCLP(info.priceCLP)}</b>). Se registra igual y el precio no cambia.</Aviso>
            )}
            {info.scheduledChange && (
              <Aviso testid="sa-transf-aviso-plan">Este local tiene un cambio de plan programado. Esta transferencia no lo aplica.</Aviso>
            )}
            {data?.courtesyUnknown && (
              <Aviso testid="sa-transf-aviso-cortesia">No se pudo saber cuándo vencía antes de los días de cortesía. Se cuenta desde la fecha de pago.</Aviso>
            )}
            {duplicate && (
              <Aviso testid="sa-transf-aviso-duplicado">Ya hay una transferencia de este local con el mismo monto y fecha. ¿Es otro pago?</Aviso>
            )}
            <p className={`text-sm mb-5 p-3 bg-gray-800 rounded-xl ${error ? 'text-rose-400' : 'text-gray-300'}`} data-testid="sa-transf-hasta">
              {error ? (error as Error).message : !data || isFetching ? 'Calculando…' : <>Quedará activo hasta <b className="text-white">{isoToClDate(data.newDueAt)}</b></>}
            </p>
          </>
        )}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} disabled={busy}
            className="min-h-[44px] px-4 rounded-lg border border-white/15 text-sm text-gray-300 hover:bg-white/5">Cancelar</button>
          <button type="button" onClick={send} disabled={!ready} data-testid="sa-transf-confirmar"
            className="min-h-[44px] px-5 rounded-lg bg-[#F97316] text-sm font-bold text-white hover:bg-orange-600 disabled:opacity-50">
            {busy ? 'Registrando…' : duplicate ? 'Registrar igual' : 'Registrar'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
