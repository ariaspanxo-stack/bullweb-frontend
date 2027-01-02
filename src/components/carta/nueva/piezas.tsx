// REDISENO-CARTA — piezas de la carta nueva. Solo presentación: precios, disponibilidad y carrito llegan calculados desde CartaDigital.
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Minus, Plus, ShoppingBag, Trash2 } from 'lucide-react';
import { FotoCarta, type ImageVariants } from '../FotoCarta';
import { titleCaseName } from '../../../lib/cartaUi';
import { NotaDeLinea, firmaLinea, guardarNotasAbiertas } from './notas';

export interface ProductoCarta {
  id: string; name: string; description: string | null; price: number; image: string | null; imageVariants?: ImageVariants;
  available?: boolean; soldOut?: boolean; tags?: string[]; promoPrice?: number; promoLabel?: string;
}
export interface CategoriaCarta { id: string; name: string; image?: string | null; products: ProductoCarta[] }
export interface ItemCarta { product: ProductoCarta; quantity: number; modifiers?: Array<{ optionId: string; name: string; priceAdjustment: number }>; notes?: string }

export const TOP_ID = '__top__';
export const idSeccion = (id: string) => (id === TOP_ID ? 'cat-top' : `cat-${id}`);
export const clp = (n: number) => `$${Math.round(n).toLocaleString('es-CL', { maximumFractionDigits: 0 })}`;

const MENORES = new Set(['de', 'del', 'la', 'las', 'el', 'lo', 'los', 'y', 'e', 'o', 'u', 'a', 'al', 'con', 'sin', 'en', 'por', 'para']);
/** Iniciales del local, solo si no tiene logo. Misma regla en carta-html-nueva.ts. */
export function marcaDe(nombre: string): string {
  const p = nombre.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter((w) => w && !MENORES.has(w.toLocaleLowerCase('es')));
  return `${p[0]?.[0] ?? ''}${p[1]?.[0] ?? ''}`.toLocaleUpperCase('es') || '·';
}

/** Una foto que no cargó: fondo suave del color del local, sin texto. */
export const SinFoto = ({ tema }: { tema: string }) => <div className="w-full h-full" style={{ backgroundColor: `${tema}14` }} aria-hidden="true" />;

type FotoMini = { image: string; variants?: ImageVariants };
/** Foto de cada pestaña. "Los más pedidos" toma la de uno de sus productos que ninguna categoría necesite; si no hay, queda solo el nombre. Misma regla en carta-html-nueva.ts. */
export function fotosDePestanas(cats: CategoriaCarta[], top: ProductoCarta[]): { top?: FotoMini; cats: Map<string, FotoMini> } {
  const ids = top.map((x) => x.id);
  for (const x of top.filter((t) => !!t.image).length >= 3 ? top : []) {
    if (!x.image) continue;
    const r = fotosDeCategorias(cats, ids, x.image);
    if (![...r.values()].some((f) => f.image === x.image)) return { top: { image: x.image, variants: x.imageVariants }, cats: r };
  }
  return { cats: fotosDeCategorias(cats, ids) };
}

/** "Los más pedidos" en tarjetas grandes: filas completas en computador. De a 3 por fila; si sobran, las últimas van de a 2, más anchas. En lg (2 por fila) la última impar ocupa toda la fila. */
export const lugarTop = (k: number, n: number) => { const r = n % 3, ancha = k >= n - (r === 0 ? 0 : r === 1 ? 4 : 2), sola = n % 2 === 1 && k === n - 1; return { ancha, sola, clase: `${ancha ? 'xl:col-span-3' : 'xl:col-span-2'}${sola ? ' lg:col-span-2' : ''}`, foto: `aspect-[4/3]${sola ? ' lg:aspect-[2/1]' : ''}${ancha ? ' xl:aspect-[2/1]' : sola ? ' xl:aspect-[4/3]' : ''}` }; };

/** Foto de cada categoría: la de un producto suyo (primero los más pedidos), sin repetir la de otra categoría ni la reservada si tiene alternativa. */
function fotosDeCategorias(cats: CategoriaCarta[], topIds: string[], reservada?: string): Map<string, FotoMini> {
  const usadas = new Set<string>(reservada ? [reservada] : []); const r = new Map<string, { image: string; variants?: ImageVariants }>();
  const rank = (p: ProductoCarta) => { const i = topIds.indexOf(p.id); return i < 0 ? 999 : i; };
  for (const c of cats) {
    const con = c.products.filter((p) => !!p.image && p.available !== false).sort((a, b) => rank(a) - rank(b));
    const p = con.find((x) => !usadas.has(x.image!)) ?? con[0];
    const image = p?.image ?? c.image;
    if (image) { usadas.add(image); r.set(c.id, { image, variants: p?.imageVariants }); }
  }
  return r;
}

/** Foto chica de la categoría: se pide recién cuando su pestaña está a la vista. Sin foto no dibuja nada: queda solo el nombre. */
export function Miniatura({ foto, clase, directa }: { foto?: { image: string; variants?: ImageVariants }; clase: string; directa: boolean }) {
  const [falla, setFalla] = useState(false); const [vista, setVista] = useState(directa); const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (vista || !ref.current) return;
    const io = new IntersectionObserver((e) => { if (e.some((x) => x.isIntersecting)) setVista(true); }, { rootMargin: '0px 60px' });
    io.observe(ref.current);
    return () => io.disconnect();
  }, [vista, foto]);
  if (!foto || falla) return null;
  return (
    <span ref={ref} className={`${clase} overflow-hidden flex items-center justify-center shrink-0 bg-stone-100`} aria-hidden="true">
      {vista && <FotoCarta src={foto.image} variants={foto.variants} sizes="44px" alt="" width={44} height={44} className="w-full h-full object-cover" onFail={() => setFalla(true)} />}
    </span>
  );
}

export function Precio({ p, clase = 'text-base' }: { p: ProductoCarta; clase?: string }) {
  if (p.available === false) return <span className="font-bold text-stone-400 text-sm line-through">{clp(p.price)}</span>;
  return (
    <span className="inline-flex items-baseline gap-x-1.5 flex-wrap">
      <span className={`font-bold ${clase} ${p.promoPrice != null ? 'text-orange-700' : 'text-stone-900'}`}>{clp(p.promoPrice ?? p.price)}</span>
      {p.promoPrice != null && <span className="text-stone-500 text-xs line-through">{clp(p.price)}</span>}
      {p.promoLabel && <span className="text-[11px] font-bold text-orange-800 bg-orange-100 px-1.5 py-0.5 rounded">{p.promoLabel}</span>}
    </span>
  );
}

/** Botón de 44 px; con el plato en el pedido pasa a − n + sin mover la tarjeta. */
export function Cantidad({ p, n, tema, puede, onAdd, onRemove }: { p: ProductoCarta; n: number; tema: string; puede: boolean; onAdd: () => void; onRemove: () => void }) {
  const nombre = titleCaseName(p.name);
  if (p.available === false) return null;
  if (!puede) return <span className="w-11 h-11 rounded-full flex items-center justify-center bg-stone-200 text-stone-500 shrink-0" title="No se reciben pedidos ahora" aria-disabled="true"><Plus className="w-5 h-5" /></span>;
  return (
    <div className="shrink-0" onClick={(e) => e.stopPropagation()}>
      {n > 0 ? (
        <div className="h-11 w-32 rounded-full bg-white flex items-center justify-between shadow-md" style={{ boxShadow: `0 0 0 2px ${tema}, 0 4px 12px rgba(0,0,0,0.15)` }}>
          <button type="button" onClick={onRemove} className="w-11 h-11 rounded-full flex items-center justify-center text-stone-700 active:scale-95" aria-label={`Quitar ${nombre}`}><Minus className="w-4 h-4" /></button>
          <span className="font-extrabold text-stone-900" aria-live="polite">{n}</span>
          <button type="button" onClick={onAdd} className="w-11 h-11 rounded-full flex items-center justify-center text-white active:scale-95" style={{ backgroundColor: tema }} aria-label={`Agregar otro ${nombre}, llevas ${n}`}><Plus className="w-4 h-4" /></button>
        </div>
      ) : (
        <button type="button" onClick={onAdd} className="w-11 h-11 rounded-full flex items-center justify-center text-white shadow-md hover:brightness-110 active:scale-95 transition" style={{ backgroundColor: tema }} aria-label={`Agregar ${nombre}`}><Plus className="w-5 h-5" /></button>
      )}
    </div>
  );
}

/** "Mi pedido" en computador: 340 px, pegado bajo la barra. Crece hasta el borde de la pantalla y recién ahí la lista se desplaza: el total y el botón quedan siempre a la vista. */
export function MiPedido({ cart, qty, total, unitario, tema, onLinea, onNota, fono, onVer, clase = '' }: {
  cart: ItemCarta[]; qty: number; total: number; unitario: (i: ItemCarta) => number; tema: string; onLinea: (k: number, d: number) => void; onNota: (k: number, texto: string) => void; fono: string | null; onVer: () => void; clase?: string;
}) {
  return (
    <aside aria-label="Mi pedido" data-testid="carta-mi-pedido" className={`hidden lg:flex w-[340px] shrink-0 flex-col self-start sticky bg-white border border-stone-200 rounded-2xl overflow-hidden ${clase}`} style={{ top: 'calc(var(--barra, 64px) + 16px)', maxHeight: 'max(300px, calc(100vh - max(var(--pedido-top, 0px), var(--barra, 64px) + 16px) - 16px))' }}>
      <div className="px-5 h-14 shrink-0 flex items-center justify-between border-b border-stone-200">
        <p className="font-extrabold text-lg text-stone-900">Mi pedido</p>
        {qty > 0 && <span className="min-w-[28px] h-7 px-2 rounded-full text-sm font-bold text-white flex items-center justify-center" style={{ backgroundColor: tema }}>{qty}</span>}
      </div>
      {cart.length === 0 ? (
        <div className="px-6 py-10 flex flex-col items-center text-center">
          <span className="w-14 h-14 rounded-full flex items-center justify-center" style={{ backgroundColor: `${tema}14`, color: tema }}><ShoppingBag className="w-6 h-6" /></span>
          <p className="mt-4 font-bold text-stone-900">Tu pedido está vacío</p>
          <p className="mt-1 text-sm text-stone-600">Agrega platos de la carta y los verás aquí.</p>
        </div>
      ) : (
        <>
          <ul className="flex-1 min-h-0 overflow-y-auto px-5 divide-y divide-stone-100">
            {cart.map((i, k) => (
              <li key={firmaLinea(i)} data-testid="carta-linea" className="pt-2.5 pb-1.5">
                <div className="flex items-start justify-between gap-3">
                  <p className="text-sm font-semibold text-stone-900 leading-snug line-clamp-2">{titleCaseName(i.product.name)}</p>
                  <span className="text-sm font-bold text-stone-900 shrink-0">{clp(unitario(i) * i.quantity)}</span>
                </div>
                {(i.modifiers ?? []).map((m) => <p key={m.optionId} className="text-xs text-stone-600">· {m.name}{m.priceAdjustment !== 0 ? ` (+${clp(m.priceAdjustment)})` : ''}</p>)}
                <div className="flex items-center justify-between">
                  <span className="text-xs text-stone-600">{clp(unitario(i))} c/u</span>
                  <div className="flex items-center rounded-full border border-stone-200">
                    <button type="button" onClick={() => onLinea(k, -1)} className="w-11 h-11 rounded-full flex items-center justify-center text-stone-600 hover:bg-stone-100" aria-label={`Quitar ${titleCaseName(i.product.name)} del pedido`}>{i.quantity === 1 ? <Trash2 className="w-4 h-4" /> : <Minus className="w-4 h-4" />}</button>
                    <span className="w-6 text-center text-sm font-bold text-stone-900">{i.quantity}</span>
                    <button type="button" onClick={() => onLinea(k, 1)} className="w-11 h-11 rounded-full flex items-center justify-center hover:bg-stone-100" style={{ color: tema }} aria-label={`Sumar ${titleCaseName(i.product.name)} al pedido`}><Plus className="w-4 h-4" /></button>
                  </div>
                </div>
                <NotaDeLinea nota={i.notes} producto={titleCaseName(i.product.name)} unidades={i.quantity} tema={tema} fono={fono} onGuardar={(t) => onNota(k, t)} />
              </li>
            ))}
          </ul>
          <div className="px-5 pt-3 pb-4 border-t border-stone-200 shrink-0">
            <div className="flex items-baseline justify-between mb-2"><span className="font-semibold text-stone-700">Total</span><span className="text-xl font-extrabold text-stone-900">{clp(total)}</span></div>
            <button type="button" onClick={() => { guardarNotasAbiertas(); onVer(); }} className="w-full min-h-[48px] rounded-xl text-white font-bold text-base hover:brightness-110 transition" style={{ backgroundColor: tema }}>Continuar pedido</button>
          </div>
        </>
      )}
    </aside>
  );
}

/** Pantalla de computador (lg). El buscador existe una sola vez en la página: arriba en celular, en la columna en computador. */
export function useEsPc(): boolean {
  const [pc, setPc] = useState(() => window.matchMedia('(min-width: 1024px)').matches);
  useEffect(() => {
    const m = window.matchMedia('(min-width: 1024px)'); const f = () => setPc(m.matches);
    f(); m.addEventListener('change', f);
    return () => m.removeEventListener('change', f);
  }, []);
  return pc;
}

/**
 * Categoría donde está la persona: la última cuya cabecera pasó bajo la barra. Al tocar una, la marca queda fija hasta que termina el desplazamiento.
 * `barra` es la zona pegada arriba: su alto va a la variable --barra de `raiz` (la usan "Mi pedido" y la lista lateral); --pedido-top es donde parte "Mi pedido".
 */
export function useCategoriaVisible(ids: string[], barra: RefObject<HTMLElement | null>, raiz: RefObject<HTMLElement | null>) {
  const clave = ids.join('|');
  const [activa, setActiva] = useState(ids[0] ?? '');
  const fijaHasta = useRef(0);
  useEffect(() => {
    const lista = clave ? clave.split('|') : []; let raf = 0;
    const medir = () => {
      raf = 0;
      const alto = barra.current?.offsetHeight ?? 0;
      raiz.current?.style.setProperty('--barra', `${alto}px`);
      const cuerpo = raiz.current?.querySelector('[data-cuerpo]'); // donde parte "Mi pedido" antes de pegarse a la barra (mt-6 = 24 px)
      if (cuerpo) raiz.current!.style.setProperty('--pedido-top', `${Math.max(0, Math.round(cuerpo.getBoundingClientRect().top) + 24)}px`);
      if (performance.now() < fijaHasta.current || !lista.length) return;
      let id = lista[0];
      for (const x of lista) { const e = document.getElementById(idSeccion(x)); if (e && e.getBoundingClientRect().top <= alto + 40) id = x; }
      if (window.scrollY > 0 && window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 4) id = lista[lista.length - 1];
      setActiva(id);
    };
    const pedir = () => { if (!raf) raf = requestAnimationFrame(medir); };
    const fin = () => { fijaHasta.current = 0; };
    pedir();
    window.addEventListener('scroll', pedir, { passive: true }); window.addEventListener('resize', pedir); window.addEventListener('scrollend', fin);
    const ro = barra.current ? new ResizeObserver(pedir) : null; if (barra.current) ro!.observe(barra.current);
    return () => { if (raf) cancelAnimationFrame(raf); window.removeEventListener('scroll', pedir); window.removeEventListener('resize', pedir); window.removeEventListener('scrollend', fin); ro?.disconnect(); };
  }, [clave, barra, raiz]);
  const ir = (id: string) => {
    const e = document.getElementById(idSeccion(id)); if (!e) return;
    setActiva(id); fijaHasta.current = performance.now() + 1200;
    const suave = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    window.scrollTo({ top: e.getBoundingClientRect().top + window.scrollY - (barra.current?.offsetHeight ?? 0) - 8, behavior: suave ? 'smooth' : 'auto' });
  };
  return { activa, ir };
}

/** Lista de categorías que se desplaza sola para dejar la activa a la vista (horizontal o vertical). No mueve la página. */
export function ListaCategorias({ activa, clase, children }: { activa: string; clase: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), primera = useRef(activa);
  useEffect(() => {
    if (primera.current === activa) return; // al abrir, la primera ya está a la vista
    primera.current = '';
    const c = ref.current; const b = c?.querySelector<HTMLElement>('[aria-current="true"]'); if (!c || !b) return;
    const rc = c.getBoundingClientRect(), rb = b.getBoundingClientRect();
    c.scrollTo({ left: c.scrollLeft + rb.left - rc.left - (rc.width - rb.width) / 2, top: c.scrollTop + rb.top - rc.top - (rc.height - rb.height) / 2, behavior: 'smooth' });
  }, [activa]);
  return <div ref={ref} className={clase} style={{ scrollbarWidth: 'none' }}>{children}</div>;
}
