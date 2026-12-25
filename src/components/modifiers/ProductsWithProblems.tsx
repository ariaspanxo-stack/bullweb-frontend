import { useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronUp } from 'lucide-react';
import type { ModifierGroup } from '../../types/modifier.types';
import { productosConProblemas } from '../../lib/modifierProblems';
import { BTN_OUTLINE, CARD } from '../products/productsUi';

const VISIBLES = 5;

/** LOTE-GRUPOS: productos cuyo grupo de modificadores exige elegir y no tiene opciones. Sin problemas no se muestra. */
export function ProductsWithProblems({ products, modifierGroups, onAddOption }: {
  products: { id: string; name: string }[];
  modifierGroups: ModifierGroup[];
  onAddOption?: (groupId: string) => void;
}) {
  const [verTodos, setVerTodos] = useState(false);
  const filas = productosConProblemas(products, modifierGroups);
  if (filas.length === 0) return null;
  const grupos = [...new Map(filas.flatMap((f) => f.groups).map((g) => [g.id, g])).values()];

  return (
    <section data-testid="productos-con-problemas" aria-labelledby="productos-con-problemas-titulo" className={`${CARD} mx-6 mt-6 p-4`}>
      <h2 id="productos-con-problemas-titulo" className="flex items-center gap-2 text-base font-bold text-[#0F172A]">
        <AlertTriangle className="w-5 h-5 text-[#B45309] flex-shrink-0" aria-hidden="true" />
        Productos con problemas ({filas.length})
      </h2>
      <p className="mt-1 text-sm text-[#475569]">
        Se venden igual, pero su grupo de modificadores no tiene opciones y el cliente no puede elegir nada.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {grupos.map((g) => onAddOption && (
          <button key={g.id} type="button" onClick={() => onAddOption(g.id)} className={`${BTN_OUTLINE} min-h-[44px]`}>
            Agregar opciones a "{g.name}"
          </button>
        ))}
      </div>
      <ul className="mt-3 divide-y divide-[#E2E8F0]">
        {(verTodos ? filas : filas.slice(0, VISIBLES)).map(({ product, groups }) => (
          <li key={product.id} className="py-2 text-sm">
            <span className="font-semibold text-[#0F172A]">{product.name}</span>
            <span className="text-[#475569]"> · grupo sin opciones: {groups.map((g) => g.name).join(', ')}</span>
          </li>
        ))}
      </ul>
      {filas.length > VISIBLES && (
        <button type="button" onClick={() => setVerTodos((v) => !v)} className="min-h-[44px] inline-flex items-center gap-1 text-sm font-semibold text-[#1E2A4A]">
          {verTodos ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          {verTodos ? 'Ver menos' : `Ver los ${filas.length}`}
        </button>
      )}
    </section>
  );
}
