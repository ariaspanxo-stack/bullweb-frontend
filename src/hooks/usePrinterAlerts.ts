// LOTE-ALERTA-IMPRESORA: impresoras caidas del local. El servidor decide el estado; aqui solo se consulta (al abrir, cada minuto y cuando
// el socket avisa, evento de ventana bw:printer-status que emite useTableRequestAlerts).
import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';
import api from '@/services/api';
import { useAuthStore } from '@/store/authStore';

export interface PrinterDownJob { id: string; status: string; createdAt: string; tipo: 'Comanda' | 'Pre-cuenta' | 'Otra'; pedido: string | null }
export interface PrinterDown {
  printerId: string; name: string; downSince: string; reason: string; error: string | null; total: number; comandas: number; jobs: PrinterDownJob[];
}

const KEY = ['printer-alerts'];
const PERMISOS = ['ALL_PERMISSIONS', 'pos.access', 'printers.view', 'settings.manage'];

export function usePrinterAlerts() {
  const qc = useQueryClient();
  const { user, isSuperAdmin } = useAuthStore();
  const perms: string[] = user?.role?.permissions ?? [];
  const enabled = !!user && !isSuperAdmin && PERMISOS.some((p) => perms.includes(p));
  const q = useQuery<PrinterDown[]>({
    queryKey: [...KEY, user?.tenantId],
    queryFn: async () => { const r: any = await api.get('/pos/printer-alerts'); return Array.isArray(r?.data) ? r.data : []; },
    enabled, refetchInterval: 60_000, retry: false,
  });
  useEffect(() => {
    const refrescar = () => { qc.invalidateQueries({ queryKey: KEY }); };
    window.addEventListener('bw:printer-status', refrescar);
    return () => window.removeEventListener('bw:printer-status', refrescar);
  }, [qc]);

  const alTerminar = { onSettled: () => { qc.invalidateQueries({ queryKey: KEY }); } };
  const todo = useMutation({
    mutationFn: async (printerId: string) => (await api.post(`/pos/printer-alerts/${printerId}/retry`) as any).data as { reenviadas: number; anteriores: number },
    onSuccess: (r) => {
      const quedan = r.anteriores > 0 ? ` ${r.anteriores === 1 ? 'Queda' : 'Quedan'} ${r.anteriores} en la lista para reimprimir a mano.` : '';
      if (r.reenviadas > 0) toast.success(`${r.reenviadas} ${r.reenviadas === 1 ? 'impresión reenviada' : 'impresiones reenviadas'}.${quedan}`);
      else toast(`No hay comandas ni pre-cuentas de los últimos 30 min.${quedan}`);
    },
    onError: () => { toast.error('No se pudo reintentar. Prueba de nuevo.'); },
    ...alTerminar,
  });
  const una = useMutation({
    mutationFn: async (jobId: string) => { await api.post(`/pos/printer-alerts/jobs/${jobId}/retry`); },
    onSuccess: () => { toast.success('Impresión reenviada'); },
    onError: () => { toast.error('Esa impresión ya salió o se reenvió.'); },
    ...alTerminar,
  });
  return { caidas: enabled ? q.data ?? [] : [], todo, una };
}
