// LOTE UX3 MESAS: si el numero de la mesa se repite entre secciones, se antepone la seccion ("Terraza · 3").
// El backend entrega la seccion de cada mesa en `sections` (relacion); `section` y sectionId quedan de respaldo.

export function nombreSeccion(t: any, secciones: any[] = []): string | null {
  const n = t?.sections?.name ?? t?.section?.name ?? secciones.find((s) => s?.id === t?.sectionId)?.name;
  return n ? String(n) : null;
}

/** Seccion a mostrar junto al numero, solo cuando ese numero existe en mas de una mesa del local. */
export function seccionSiRepite(t: any, todas: any[], secciones: any[] = []): string | null {
  if (!t || t.number == null) return null;
  const base = todas.find((x) => x?.id === t.id) ?? t;
  const repetido = todas.filter((x) => String(x?.number) === String(base.number)).length > 1;
  return repetido ? nombreSeccion(base, secciones) : null;
}

/** "Terraza · 3" si el numero se repite; "3" si no. */
export function etiquetaMesa(t: any, todas: any[], secciones: any[] = []): string {
  const s = seccionSiRepite(t, todas, secciones);
  return s ? `${s} · ${t.number}` : String(t?.number ?? '');
}
