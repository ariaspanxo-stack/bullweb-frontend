// CARTA-NOTA — nota del cliente por producto en la carta nueva: reglas del carrito y campo para escribirla.
// Va en el mismo campo que usa la caja (notes). El servidor vuelve a limpiar y a medir: lib/item-note.ts (backend).
import { flushSync } from 'react-dom';
import { useEffect, useId, useRef, useState } from 'react';
import { MessageCircle, Pencil, Trash2 } from 'lucide-react';
import { normalizeWhatsAppPhone } from '../QrOrderTracking';

export const NOTA_MAX = 140;
const GUIA = 'Ej: sin cebolla, soy alérgico al maní';
/** Cuenta como el servidor: un emoji simple vale 1. */
export const largoNota = (s: string) => Array.from(s).length;
const acortar = (s: string) => (largoNota(s) > NOTA_MAX ? Array.from(s).slice(0, NOTA_MAX).join('') : s);
/** Misma limpieza del servidor: lo que el cliente ve en su pedido es lo que recibe la cocina. */
export function limpiarNota(v: string | undefined | null): string {
  return acortar(String(v ?? '')
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<\/?[a-z!][^>]*>/gi, ' ')
    .replace(/[<>]/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f\u007f-\u009f]/g, ' ')
    .replace(/[\u00ad\u200b\u200e\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, '')
    .replace(/\s+/g, ' ')
    .trim()).trim();
}

// ── Carrito: una línea por producto + opciones + nota ──
export interface Linea { product: { id: string }; quantity: number; modifiers?: Array<{ optionId: string }>; notes?: string }
export const firmaLinea = (i: Linea) => `${i.product.id}#${(i.modifiers ?? []).map((m) => m.optionId).sort().join('|')}#${limpiarNota(i.notes)}`;

/** Sin nota, la línea queda sin el campo (igual que hoy). */
const conNota = <T extends Linea>(i: T, nota: string): T => { const r: T = { ...i }; if (nota) r.notes = nota; else delete (r as Linea).notes; return r; };

/** Suma a la línea igual (mismo producto, opciones y nota) o agrega una nueva. */
export function agregarLinea<T extends Linea>(cart: T[], nueva: T): T[] {
  const nota = limpiarNota(nueva.notes);
  const linea = conNota(nueva, nota);
  const f = firmaLinea(linea), k = cart.findIndex((i) => firmaLinea(i) === f);
  return k < 0 ? [...cart, linea] : cart.map((i, n) => (n === k ? { ...i, quantity: i.quantity + nueva.quantity } : i));
}
export function cambiarCantidad<T extends Linea>(cart: T[], k: number, delta: number): T[] {
  const i = cart[k]; if (!i) return cart;
  return i.quantity + delta <= 0 ? cart.filter((_, n) => n !== k) : cart.map((x, n) => (n === k ? { ...x, quantity: x.quantity + delta } : x));
}
/** Escribe, cambia o borra la nota de una línea. Si queda igual a otra línea, se juntan. */
export function ponerNota<T extends Linea>(cart: T[], k: number, texto: string): T[] {
  const i = cart[k]; if (!i) return cart;
  const nota = limpiarNota(texto), linea = conNota(i, nota);
  const f = firmaLinea(linea), otra = cart.findIndex((x, n) => n !== k && firmaLinea(x) === f);
  if (otra < 0) return cart.map((x, n) => (n === k ? linea : x));
  return cart.map((x, n) => (n === otra ? { ...x, quantity: x.quantity + i.quantity } : x)).filter((_, n) => n !== k);
}
/** El "−" de la carta no sabe de notas: saca primero de la última línea sin nota, para no borrar lo que el cliente escribió. */
export function lineaParaQuitar(cart: Linea[], productId: string): number {
  const ks = cart.map((_, k) => k).filter((k) => cart[k].product.id === productId);
  return ks.filter((k) => !cart[k].notes).pop() ?? ks.pop() ?? -1;
}

// ── Campo ──
export function CampoNota({ valor, onCambio, fono, unidades = 1, enfocar = false }: { valor: string; onCambio: (v: string) => void; fono?: string | null; unidades?: number; enfocar?: boolean }) {
  const id = useId(), ref = useRef<HTMLTextAreaElement>(null), wa = normalizeWhatsAppPhone(fono ?? ''), n = largoNota(valor);
  useEffect(() => { if (enfocar) { const t = ref.current; t?.focus(); t?.setSelectionRange(t.value.length, t.value.length); } }, [enfocar]);
  return (
    <div className="text-left">
      <div className="flex items-baseline justify-between gap-2 mb-1.5">
        <label htmlFor={id} className="text-sm font-bold text-stone-900">Nota para este producto <span className="font-normal text-stone-600">(opcional)</span></label>
        <span data-testid="nota-contador" className={`text-xs tabular-nums shrink-0 ${n >= NOTA_MAX ? 'font-bold text-red-700' : 'text-stone-600'}`}>{n}/{NOTA_MAX}</span>
      </div>
      <textarea ref={ref} id={id} data-testid="nota-campo" rows={2} value={valor} placeholder={GUIA} autoComplete="off" aria-describedby={`${id}-a`}
        onChange={(e) => onCambio(acortar(e.target.value.replace(/\n/g, ' ')))}
        className="block w-full px-3 py-2.5 rounded-xl border border-stone-400 bg-white text-base leading-snug text-stone-900 placeholder:text-stone-500 resize-none focus:outline-none focus:border-stone-700" />
      {unidades > 1 && <p className="mt-1.5 text-xs text-stone-700">La nota va para las {unidades} unidades.</p>}
      <div id={`${id}-a`} className="mt-1.5 text-xs leading-snug text-stone-700">
        Si tu alergia es grave, confirma con el local antes de pedir
        {wa && <a href={`https://wa.me/${wa}`} target="_blank" rel="noopener noreferrer" data-testid="nota-whatsapp" className="mt-1.5 w-fit min-h-[44px] px-4 rounded-full bg-white border border-[#128C7E] text-[#0b6b60] font-bold text-sm flex items-center gap-1.5"><MessageCircle className="w-4 h-4" aria-hidden="true" />WhatsApp del local</a>}
      </div>
    </div>
  );
}

/** Guarda las notas que quedaron a medio escribir: seguir con el pedido o cerrar la hoja no pierde lo que el cliente escribió. */
export function guardarNotasAbiertas() {
  for (let n = 0; n < 50; n++) {
    const b = document.querySelector<HTMLButtonElement>('[data-testid="nota-guardar"]');
    if (!b) return;
    flushSync(() => b.click());
  }
}

/** Nota de una línea de "Mi pedido": se lee completa y se escribe, cambia o borra ahí mismo. */
export function NotaDeLinea({ nota, producto, unidades, tema, fono, onGuardar }: { nota?: string; producto: string; unidades: number; tema: string; fono?: string | null; onGuardar: (v: string) => void }) {
  const [texto, setTexto] = useState<string | null>(null);
  if (texto !== null) return (
    <div data-testid="nota-editor" className="mt-2 mb-1.5 p-3 rounded-xl bg-stone-50 border border-stone-200">
      <CampoNota valor={texto} onCambio={setTexto} fono={fono} unidades={unidades} enfocar />
      <div className="mt-2 flex gap-2">
        <button type="button" onClick={() => setTexto(null)} className="flex-1 min-h-[44px] rounded-xl border border-stone-300 bg-white text-sm font-semibold text-stone-800">Cancelar</button>
        <button type="button" data-testid="nota-guardar" onClick={() => { onGuardar(texto); setTexto(null); }} className="flex-1 min-h-[44px] rounded-xl text-sm font-bold text-white" style={{ backgroundColor: tema }}>Guardar nota</button>
      </div>
    </div>
  );
  if (!nota) return <button type="button" data-testid="nota-agregar" onClick={() => setTexto('')} aria-label={`Agregar nota a ${producto}`} className="min-h-[44px] pr-3 text-sm font-semibold text-left underline underline-offset-4" style={{ color: tema }}>+ nota</button>;
  return (
    <div className="mt-1 flex items-start gap-1 rounded-lg bg-amber-50 border border-amber-300 pl-2.5">
      <p data-testid="nota-texto" className="flex-1 min-w-0 py-2.5 text-sm leading-snug font-semibold text-amber-950 [overflow-wrap:anywhere]">Nota: {nota}</p>
      <button type="button" data-testid="nota-editar" onClick={() => setTexto(nota)} aria-label={`Editar nota de ${producto}`} className="w-11 h-11 shrink-0 flex items-center justify-center text-stone-700"><Pencil className="w-4 h-4" /></button>
      <button type="button" data-testid="nota-borrar" onClick={() => onGuardar('')} aria-label={`Borrar nota de ${producto}`} className="w-11 h-11 -ml-2 shrink-0 flex items-center justify-center text-stone-700"><Trash2 className="w-4 h-4" /></button>
    </div>
  );
}
