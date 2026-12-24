// LOTE-GEMINI-USO: gasto estimado de Gemini de los ultimos 30 dias por credencial, funcion y local
import { useQuery } from '@tanstack/react-query';
import { AlertTriangle, DollarSign, Image, MessageSquare, Sparkles } from 'lucide-react';
import superadminService from '@/services/superadmin/superadminService';
import type { GeminiUsageRowSA } from '@/services/superadmin/superadminService';
import { PageHeader } from '@/components/ui/superadmin/pageHeader';
import { KpiCard } from '@/components/ui/superadmin/kpiCard';
import { EmptyState } from '@/components/ui/superadmin/emptyState';
import { Table, Thead, Tr, Th, Td } from '@/components/ui/superadmin/table';

const FUNCIONES: Record<string, string> = { copiloto: 'Copiloto', importar_carta: 'Importar carta', fotos: 'Fotos' };
const num = (n: number) => n.toLocaleString('es-CL');
const usd = (n: number) => `US$ ${n.toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: n > 0 && n < 0.1 ? 4 : 2 })}`;

interface Grupo { nombre: string; calls: number; failed: number; tokens: number; images: number; costUsd: number }

function agrupar(rows: GeminiUsageRowSA[], clave: (r: GeminiUsageRowSA) => string, nombre: (r: GeminiUsageRowSA) => string): Grupo[] {
  const m = new Map<string, Grupo>();
  for (const r of rows) {
    const g = m.get(clave(r)) ?? { nombre: nombre(r), calls: 0, failed: 0, tokens: 0, images: 0, costUsd: 0 };
    g.calls += r.calls; g.failed += r.failed; g.tokens += r.promptTokens + r.outputTokens; g.images += r.images; g.costUsd += r.costUsd;
    m.set(clave(r), g);
  }
  return [...m.values()].sort((a, b) => b.costUsd - a.costUsd || b.calls - a.calls);
}

function Tabla({ titulo, columna, grupos, total, testId }: { titulo: string; columna: string; grupos: Grupo[]; total: number; testId: string }) {
  return (
    <section className="space-y-3" data-testid={testId}>
      <h2 className="text-sm font-semibold text-white">{titulo}</h2>
      <Table>
        <Thead><tr><Th>{columna}</Th>{['Gasto', '% del total', 'Llamadas', 'Fallidas', 'Tokens', 'Fotos'].map((h) => <Th key={h} className="text-right">{h}</Th>)}</tr></Thead>
        <tbody>
          {grupos.map((g) => (
            <Tr key={g.nombre}>
              <Td className="font-medium text-white break-words">{g.nombre}</Td>
              <Td className="text-right tabular-nums font-bold text-white whitespace-nowrap">{usd(g.costUsd)}</Td>
              <Td className="text-right tabular-nums">{total > 0 ? Math.round((g.costUsd / total) * 100) : 0} %</Td>
              <Td className="text-right tabular-nums">{num(g.calls)}</Td>
              <Td className="text-right tabular-nums"><span className={g.failed > 0 ? 'text-rose-400 font-semibold' : 'text-gray-600'}>{num(g.failed)}</span></Td>
              <Td className="text-right tabular-nums">{num(g.tokens)}</Td>
              <Td className="text-right tabular-nums">{num(g.images)}</Td>
            </Tr>
          ))}
        </tbody>
      </Table>
    </section>
  );
}

export default function SuperAdminGemini() {
  const { data, isLoading, isError } = useQuery({ queryKey: ['superadmin', 'gemini-usage'], queryFn: superadminService.getGeminiUsage });
  const rows = data?.rows ?? [];
  const suma = (k: 'calls' | 'failed' | 'images' | 'costUsd') => rows.reduce((n, r) => n + r[k], 0);
  const total = suma('costUsd');
  const v = (x: string) => (isLoading ? '…' : x);

  return (
    <div className="p-6 max-w-7xl mx-auto space-y-6">
      <PageHeader icon={Sparkles} title="Gasto Gemini" sub="Últimos 30 días, estimado con los tokens de cada llamada y la tarifa de Google" />
      {isError && <p className="text-sm text-rose-400">No se pudo cargar el gasto de Gemini.</p>}
      {data?.since && <p className="text-xs text-gray-500">Registro desde el {new Date(data.since).toLocaleDateString('es-CL')}. Las llamadas anteriores no aparecen.</p>}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <KpiCard icon={DollarSign} label="Gasto estimado" value={v(usd(total))} sub={data ? `Aprox. $${num(Math.round(total * data.usdClp))} CLP` : undefined} accent="brand" />
        <KpiCard icon={MessageSquare} label="Llamadas" value={v(num(suma('calls')))} accent="gray" />
        <KpiCard icon={Image} label="Fotos generadas" value={v(num(suma('images')))} accent="gray" />
        <KpiCard icon={AlertTriangle} label="Fallidas" value={v(num(suma('failed')))} accent={suma('failed') > 0 ? 'rose' : 'gray'} />
      </div>

      {data && rows.length === 0 && (
        <div className="bg-gray-900/60 border border-white/5 rounded-xl"><EmptyState icon={Sparkles} title="Aún no hay llamadas registradas" /></div>
      )}
      {rows.length > 0 && (
        <>
          <Tabla testId="gemini-credencial" titulo="Por credencial" columna="Credencial" total={total} grupos={agrupar(rows, (r) => r.credential, (r) => r.credential)} />
          <Tabla testId="gemini-funcion" titulo="Por función" columna="Función" total={total} grupos={agrupar(rows, (r) => r.feature, (r) => FUNCIONES[r.feature] ?? r.feature)} />
          <Tabla testId="gemini-local" titulo="Por local" columna="Local" total={total} grupos={agrupar(rows, (r) => r.tenantId ?? '-', (r) => r.tenantName ?? 'Sin local (Superadmin)')} />
        </>
      )}
    </div>
  );
}
