// LOTE-RESEND-DOC: estado real de los correos de los ultimos 30 dias
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, Ban, CheckCircle, Clock, Mail, MailX } from 'lucide-react';
import superadminService from '@/services/superadmin/superadminService';
import { PageHeader } from '@/components/ui/superadmin/pageHeader';
import { KpiCard } from '@/components/ui/superadmin/kpiCard';
import { EmptyState } from '@/components/ui/superadmin/emptyState';
import { Table, Thead, Tr, Th, Td } from '@/components/ui/superadmin/table';

const TIPOS: Record<string, string> = {
  clave: 'Recuperar contraseña', bienvenida: 'Bienvenida', boleta: 'Boleta', cobranza: 'Cobranza', copiloto: 'Copiloto',
  cartera: 'Alertas de cartera', impresora: 'Impresoras caídas', campana: 'Campañas', fidelizacion: 'Fidelización automática', te_extranamos: 'Te extrañamos',
  aviso_local: 'Avisos al local', pago: 'Pago recibido', alta: 'Cliente nuevo', reactivacion: 'Reactivación', prueba: 'Pruebas', otro: 'Otros',
};
const ESTADOS: Record<string, string> = { bounced: 'Rebotado', complained: 'Marcado como spam', suppressed: 'Bloqueado', failed: 'Falló' };

const fechaHora = (d?: string | null) =>
  d ? new Date(d).toLocaleString('es-CL', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false }) : '—';

export default function SuperAdminEmails() {
  const { data, isLoading, isError } = useQuery({ queryKey: ['superadmin', 'email-status'], queryFn: superadminService.getEmailStatus });
  const kinds = data?.kinds ?? [];
  const problems = data?.problems ?? [];
  const suma = (k: 'total' | 'delivered' | 'pending' | 'bounced' | 'complained' | 'suppressed' | 'failed') => kinds.reduce((n, r) => n + r[k], 0);
  const v = (n: number) => (isLoading ? '…' : n);

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <PageHeader icon={Mail} title="Correos" sub="Últimos 30 días: qué pasó con cada correo después de enviarlo" />

      {isError && <p className="text-sm text-rose-400">No se pudo cargar el estado de los correos.</p>}
      {data && !data.webhook && (
        <div className="flex items-start gap-2 bg-amber-500/10 border border-amber-500/20 rounded-xl p-4 text-sm text-amber-300">
          <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
          Los avisos de Resend no están configurados. Los correos salen igual, pero aquí quedan como “Sin confirmar”.
        </div>
      )}
      {data?.webhook && <p className="text-xs text-gray-500">Último aviso de Resend: {fechaHora(data.lastEventAt)}</p>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard icon={CheckCircle} label="Entregados" value={v(suma('delivered'))} accent="emerald" />
        <KpiCard icon={Clock} label="Sin confirmar" value={v(suma('pending'))} accent="gray" />
        <KpiCard icon={MailX} label="Rebotados" value={v(suma('bounced'))} accent={suma('bounced') > 0 ? 'rose' : 'gray'} />
        <KpiCard icon={Ban} label="Bloqueados, spam o fallidos" value={v(suma('suppressed') + suma('complained') + suma('failed'))} accent={suma('suppressed') + suma('complained') + suma('failed') > 0 ? 'rose' : 'gray'} />
      </div>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-white">Por tipo de correo</h2>
        {!isLoading && kinds.length === 0 ? (
          <div className="bg-gray-900/60 border border-white/5 rounded-xl"><EmptyState icon={Mail} title="Aún no hay correos registrados" /></div>
        ) : (
          <Table>
            <Thead>
              <tr>
                <Th>Tipo</Th>
                {['Enviados', 'Entregados', 'Sin confirmar', 'Rebotados', 'Bloqueados', 'Spam', 'Fallidos'].map((h) => <Th key={h} className="text-right">{h}</Th>)}
              </tr>
            </Thead>
            <tbody>
              {kinds.map((r) => (
                <Tr key={r.kind}>
                  <Td className="font-medium text-white">{TIPOS[r.kind] ?? r.kind}</Td>
                  {[r.total, r.delivered, r.pending].map((n, i) => <Td key={i} className="text-right tabular-nums">{n}</Td>)}
                  {[r.bounced, r.suppressed, r.complained, r.failed].map((n, i) => (
                    <Td key={i} className="text-right tabular-nums"><span className={n > 0 ? 'text-rose-400 font-semibold' : 'text-gray-600'}>{n}</span></Td>
                  ))}
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-white">Correos que no llegaron</h2>
        {!isLoading && problems.length === 0 ? (
          <div className="bg-gray-900/60 border border-white/5 rounded-xl"><EmptyState icon={CheckCircle} title="Sin rebotes en 30 días" /></div>
        ) : (
          <Table>
            <Thead><tr><Th>Fecha</Th><Th>Destinatario</Th><Th>Tipo</Th><Th>Local</Th><Th>Estado</Th><Th>Motivo</Th></tr></Thead>
            <tbody>
              {problems.map((p) => (
                <Tr key={p.id}>
                  <Td className="whitespace-nowrap tabular-nums">{fechaHora(p.statusAt ?? p.createdAt)}</Td>
                  <Td><span className="block text-white break-all">{p.toEmail ?? '—'}</span><span className="block text-xs text-gray-500">{p.subject ?? ''}</span></Td>
                  <Td>{TIPOS[p.kind] ?? p.kind}</Td>
                  <Td>{p.tenantName ?? '—'}</Td>
                  <Td><span className="text-rose-400 font-medium">{ESTADOS[p.status] ?? p.status}</span></Td>
                  <Td className="text-xs text-gray-400">{p.detail ?? '—'}</Td>
                </Tr>
              ))}
            </tbody>
          </Table>
        )}
      </section>
    </div>
  );
}
