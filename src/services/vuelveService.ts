// LOTE-VUELVE: /fidelizacion/vuelve (campaña "Te extrañamos")
import api from './api';

export interface VuelveConfig {
  enabled:       boolean;
  days:          number;
  couponEnabled: boolean;
  couponPct:     number;
  couponDays:    number;
  couponMin:     number | null;
  dailyPct:      number;        // tope diario, en % del cupo mensual
  couponId:      string | null;
}

export interface VuelveSegmento { total: number; sinPermiso: number; yaEscritos: number; listos: number }

export interface VuelveEstado {
  config:            VuelveConfig;
  segmentos:         Record<number, VuelveSegmento>;
  uso:               { sent: number; limit: number; remaining: number };
  tope?:             { diario: number; hoy: number }; // falta si el servidor es anterior al LOTE-VUELVE-TOPE
  enviados:          number;
  recibePedidos:     boolean;
  inactivosAnterior: boolean;
  cuponVencido:      boolean;
  cupones:           { id: string; code: string; type: string; value: number; minOrder: number | null; expiresAt: string | null; description: string | null }[];
}

const vuelveService = {
  async get(): Promise<VuelveEstado> { return (await api.get('/fidelizacion/vuelve')).data; },
  async save(patch: Partial<VuelveConfig>): Promise<VuelveEstado> { return (await api.patch('/fidelizacion/vuelve', patch)).data; },
  async preview(patch: Partial<VuelveConfig>): Promise<{ asunto: string; html: string }> { return (await api.post('/fidelizacion/vuelve/preview', patch)).data; },
  async test(patch: Partial<VuelveConfig>): Promise<{ email: string }> { return (await api.post('/fidelizacion/vuelve/test', patch)).data; },
};

export default vuelveService;
