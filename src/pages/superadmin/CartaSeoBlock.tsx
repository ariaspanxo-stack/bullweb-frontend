// LOTE 349-B: ficha del local -> "Carta visible para Google". Apagado por defecto; cada cambio queda en auditoría (CARTA_SEO_ENABLED/DISABLED).
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import toast from 'react-hot-toast';
import superadminService from '@/services/superadmin/superadminService';

export function CartaSeoBlock({ tenantId }: { tenantId: string }) {
  const qc = useQueryClient();
  const key = ['superadmin', 'carta-seo', tenantId];
  const { data, isLoading, isError } = useQuery({ queryKey: key, queryFn: () => superadminService.getCartaSeo(tenantId) });
  const [busy, setBusy] = useState(false);
  const enabled = data?.enabled === true;

  const cambiar = async () => {
    setBusy(true);
    try {
      qc.setQueryData(key, await superadminService.updateCartaSeo(tenantId, !enabled));
      toast.success(enabled ? 'Carta para Google apagada' : 'Carta para Google encendida');
    } catch (e: any) {
      toast.error(e?.message ?? 'No se pudo guardar');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-gray-900/60 border border-white/5 rounded-2xl p-5" data-testid="sa-carta-seo">
      <h3 className="text-sm font-bold text-gray-300 uppercase tracking-wider mb-4 flex items-center gap-2">
        <Search className="w-4 h-4 text-[#F97316]" />
        Carta en Google
        <span className="text-xs text-gray-600 font-normal normal-case tracking-normal ml-1">Cada cambio queda en auditoría</span>
      </h3>
      {isLoading && <p className="text-sm text-gray-500">Cargando...</p>}
      {isError && <p className="text-sm text-rose-400">No se pudo leer esta configuración.</p>}
      {data && (
        <div className="space-y-3">
          <div className="flex items-center justify-between p-3 bg-gray-800 rounded-xl border border-gray-700">
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-sm text-gray-200">Carta visible para Google</p>
              <p className="text-xs text-gray-500 mt-0.5">Google puede leer los platos, precios, dirección y horario de la carta</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label="Carta visible para Google"
              disabled={busy}
              onClick={cambiar}
              className={`ml-3 relative inline-flex h-11 w-16 items-center rounded-full transition-colors flex-shrink-0 disabled:opacity-50 ${enabled ? 'bg-[#F97316]' : 'bg-gray-600'}`}
            >
              <span className={`inline-block h-7 w-7 transform rounded-full bg-white shadow transition-transform ${enabled ? 'translate-x-8' : 'translate-x-1'}`} />
            </button>
          </div>
          {!data.indexable && <p className="text-xs text-amber-400">Este local está fuera de Google por su estado (prueba, suspendido, cancelado o archivado). Encenderlo no lo cambia.</p>}
          {!data.city && <p className="text-xs text-amber-400">Falta la ciudad en la ficha: el título en Google saldrá sin ciudad.</p>}
        </div>
      )}
    </div>
  );
}
