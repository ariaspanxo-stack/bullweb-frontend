// CARTA-NOTA — nota de un producto en las pantallas del local: siempre completa (nunca truncada) y destacada, porque puede ser una alergia.
// React escribe el texto tal cual: nunca se interpreta como código.
export function NotaProducto({ nota, className = '' }: { nota?: string | null; className?: string }) {
  const t = String(nota ?? '').trim();
  if (!t) return null;
  return (
    <span data-testid="nota-producto" className={`block mt-1 px-2 py-1 rounded-md border-l-4 border-amber-500 bg-amber-100 text-sm font-bold leading-snug text-amber-950 whitespace-pre-line [overflow-wrap:anywhere] ${className}`}>
      Nota: {t}
    </span>
  );
}
