// LOTE-GRUPOS: un grupo activo que exige elegir (obligatorio o con minimo) y no tiene opciones activas.
// Al vender se ignora (el servidor no lo entrega ni lo exige), pero el cliente se queda sin poder elegir: el panel lo avisa.
import type { ModifierGroup } from '../types/modifier.types';

export const AVISO_GRUPO_SIN_OPCIONES = 'Este grupo no tiene opciones: tus clientes no podrán elegir nada';

type GrupoRevisable = Pick<ModifierGroup, 'isRequired' | 'minSelections' | 'status'> & { options?: Pick<ModifierGroup['options'][number], 'status'>[] };

export const grupoSinOpciones = (g: GrupoRevisable): boolean =>
  g.status === 'active' &&
  (g.isRequired || (g.minSelections ?? 0) > 0) &&
  !(g.options ?? []).some((o) => o.status === 'active');

/** Productos de la lista con al menos un grupo sin opciones, con esos grupos. */
export function productosConProblemas<P extends { id: string }>(products: P[], groups: ModifierGroup[]): { product: P; groups: ModifierGroup[] }[] {
  const malos = groups.filter(grupoSinOpciones);
  return products
    .map((product) => ({ product, groups: malos.filter((g) => (g.productIds ?? []).includes(product.id)) }))
    .filter((x) => x.groups.length > 0);
}
