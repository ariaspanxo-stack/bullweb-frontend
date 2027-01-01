// REDISENO-CARTA: ficha del local -> "Diseño nuevo de la carta". Apagado por defecto; cada cambio queda en auditoría (CARTA_DISENO_ENABLED/DISABLED).
import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Palette } from 'lucide-react';
import toast from 'react-hot-toast';
import superadminService from '@/services/superadmin/superadminService';

export function CartaDisenoBlock({ tenantId }: { tenantId: string }) {
  const qc = useQueryClient();
  const key = ['superadmin', 'carta-diseno', tenantId];
  const { data, isLoading, isError } = useQuery({ queryKey: key, queryFn: () => superadminService.getCartaDiseno(tenantId) });
  const [busy, setBusy] = useState(false);
  const enabled = data?.enabled === true;

  const cambiar = async () => {
    setBusy(true);
    try {
      qc.setQueryData(key, await superadminService.updateCartaDiseno(tenantId, !enabled));
      toast.success(enabled ? 'Diseño nuevo apagado' : 'Diseño nuevo encendido');
    } catch (e: any) {
      toast.error(e?.message ?? 'No se pudo guardar');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="bg-gray-900/60 border border-white/5 rounded-2xl p-5" data-testid="sa-carta-diseno">
      <h3 className="text-sm font-bold text-gray-300 uppercase tracking-wider mb-4 flex items-center gap-2">
        <Palette className="w-4 h-4 text-[#F97316]" />
        Diseño de la carta
        <span className="text-xs text-gray-600 font-normal normal-case tracking-normal ml-1">Cada cambio queda en auditoría</span>
      </h3>
      {isLoading && <p className="text-sm text-gray-500">Cargando...</p>}
      {isError && <p className="text-sm text-rose-400">No se pudo leer esta configuración.</p>}
      {data && (
        <div className="space-y-3">
          <div className="flex items-center justify-between p-3 bg-gray-800 rounded-xl border border-gray-700">
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-sm text-gray-200">Diseño nuevo de la carta</p>
              <p className="text-xs text-gray-500 mt-0.5">Cambia cómo se ve la carta online de este local. Precios, pedidos y pagos no cambian</p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={enabled}
              aria-label="Diseño nuevo de la carta"
              disabled={busy}
              onClick={cambiar}
              className={`ml-3 relative inline-flex h-11 w-16 items-center rounded-full transition-colors flex-shrink-0 disabled:opacity-50 ${enabled ? 'bg-[#F97316]' : 'bg-gray-600'}`}
            >
              <span className={`inline-block h-7 w-7 transform rounded-full bg-white shadow transition-transform ${enabled ? 'translate-x-8' : 'translate-x-1'}`} />
            </button>
          </div>
          {data.url && <a href={data.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center min-h-[44px] text-sm font-semibold text-[#F97316] hover:underline">Abrir la carta del local</a>}
        </div>
      )}
    </div>
  );
}
