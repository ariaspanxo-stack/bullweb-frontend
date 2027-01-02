// REDISENO-CARTA — la carta pública nueva, tras settings.cartaDiseno = 'B' (sin valor = la carta de siempre).
// Portada con la foto del local, "Los más pedidos" en tarjetas con foto grande, el resto en lista con la foto al lado y categorías en columna (computador) o pestañas (celular).
// Solo presentación. Si cambia el marcado de aquí, cambiar igual carta-html-nueva.ts (backend): es lo que se ve mientras carga la app.
import { useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { ChevronDown, Clock, Facebook, Globe, Instagram, Mail, MapPin, MessageCircle, Phone, Search, X } from 'lucide-react';
import { FotoCarta, type ImageVariants } from '../FotoCarta';
import { direccionConCiudad, titleCaseName } from '../../../lib/cartaUi';
import { Cantidad, ListaCategorias, MiPedido, Miniatura, Precio, SinFoto, TOP_ID, fotosDePestanas, idSeccion, lugarTop, marcaDe, useCategoriaVisible, useEsPc, type CategoriaCarta, type ItemCarta, type ProductoCarta } from './piezas';
import { ESTILO_AVISO, ESTILO_CLARO } from './estilo';

export type Diseno = 'B';
interface Ajustes {
  logo: string | null; bannerUrl: string | null; logoVariants?: ImageVariants; bannerVariants?: ImageVariants; tagline: string | null;
  address?: string | null; city?: string | null; phone?: string | null; email?: string | null; instagram?: string | null; facebook?: string | null; website?: string | null;
}
export interface PropsCartaNueva {
  diseno: Diseno; nombre: string; ajustes: Ajustes | null; tema: string; isOpen: boolean | null; horarioHoy: string; semana: ReactNode; aviso: string | null; mesa: string | null;
  categorias: CategoriaCarta[]; todas: CategoriaCarta[]; top: ProductoCarta[]; verTop: boolean; prioritarias: Set<string>;
  busqueda: string; onBuscar: (v: string) => void; etiquetas: Record<string, { label: string; emoji: string; bg: string; text: string }>; tags: string[]; tag: string | null; onTag: (t: string | null) => void;
  cart: ItemCarta[]; cantidades: Record<string, number>; qty: number; total: number; unitario: (i: ItemCarta) => number; puede: boolean;
  onAdd: (p: ProductoCarta) => void; onQuitar: (id: string) => void; onLinea: (k: number, d: number) => void; onNota: (k: number, texto: string) => void; fono: string | null; onAbrir: (p: ProductoCarta) => void; onVerPedido: () => void; pedidoAbierto: boolean;
}

const ANCHO = 'mx-auto w-full max-w-[1320px]';
const SIZES_TOP = '(min-width: 1024px) 220px, (min-width: 640px) 30vw, 44vw', SIZES_TOP_ANCHA = '(min-width: 1024px) 350px, (min-width: 640px) 30vw, 44vw', SIZES_LISTA = '(min-width: 768px) 128px, 104px';
// oscurece la foto de la portada solo donde va el texto (blanco sobre foto blanca: contraste 4,5 o más)
const VELO_CEL = 'linear-gradient(100deg, rgba(0,0,0,0.64) 0%, rgba(0,0,0,0.56) 75%, rgba(0,0,0,0.3) 100%)';
const VELO_PC = 'linear-gradient(90deg, rgba(0,0,0,0.66) 0, rgba(0,0,0,0.56) calc(max(0px, 50vw - 660px) + 780px), rgba(0,0,0,0.04) calc(max(0px, 50vw - 660px) + 1120px))';

/** El título de la pestaña es el del local. El servidor ya lo trae escrito (con la ciudad si está en Google); solo se pone si falta. */
export function useTituloLocal(activo: boolean, nombre: string | null, diseno: string | null, tema: string) {
  useLayoutEffect(() => {
    if (!activo || !nombre) return;
    document.documentElement.dataset.cartaDiseno = diseno ?? '';
    document.documentElement.style.setProperty('--tema-carta', tema);
    if (!document.title.startsWith(`${nombre} · `)) document.title = `${nombre} · Carta online`;
    return () => { delete document.documentElement.dataset.cartaDiseno; document.documentElement.style.removeProperty('--tema-carta'); };
  }, [activo, nombre, diseno, tema]);
}

export function CartaNueva(p: PropsCartaNueva) {
  const raiz = useRef<HTMLDivElement>(null), barra = useRef<HTMLDivElement>(null);
  const secciones = useMemo(() => [...(p.verTop ? [TOP_ID] : []), ...p.categorias.map((c) => c.id)], [p.verTop, p.categorias]);
  const { activa, ir } = useCategoriaVisible(secciones, barra, raiz);
  const pc = useEsPc();
  const fotos = useMemo(() => fotosDePestanas(p.todas, p.top), [p.todas, p.top]);
  const topFotos = p.top.filter((x) => !!x.image), topConFotos = topFotos.length >= 3; // con menos de 3 fotos, los más pedidos van en la lista y su pestaña queda solo con el nombre
  const pestanas = [
    ...(p.top.length ? [{ id: TOP_ID, nombre: 'Los más pedidos', n: p.top.length, foto: fotos.top }] : []),
    ...p.todas.map((c) => ({ id: c.id, nombre: titleCaseName(c.name), n: c.products.length, foto: fotos.cats.get(c.id) })),
  ];

  const buscador = (clase: string) => (
    <div className={`relative ${clase}`}>
      <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 w-4 h-4 text-stone-500 pointer-events-none" />
      <input type="text" value={p.busqueda} onChange={(e) => p.onBuscar(e.target.value)} placeholder="Buscar en el menú..." aria-label="Buscar en el menú"
        className="w-full h-11 rounded-full pl-10 pr-4 text-base md:text-sm bg-stone-100 border border-transparent text-stone-900 placeholder:text-stone-500 focus:outline-none focus:bg-white focus:border-stone-400" />
      {p.busqueda && <button type="button" onClick={() => p.onBuscar('')} aria-label="Borrar búsqueda" className="absolute right-0 top-0 w-11 h-11 flex items-center justify-center text-stone-500"><X className="w-4 h-4" /></button>}
    </div>
  );
  const aviso = p.aviso && <div role="status" className="px-4 py-2 text-[13px] font-medium text-center bg-red-50 text-red-800 border-b border-red-100">{p.aviso}</div>;

  const filtros = p.tags.some((t) => p.etiquetas[t]) && (
    <div className="pt-4 flex gap-2 overflow-x-auto scrollbar-hide -mx-4 px-4 lg:mx-0 lg:px-0" style={{ scrollbarWidth: 'none' }}>
      {[null, ...p.tags.filter((t) => p.etiquetas[t])].map((t) => {
        const on = p.tag === t;
        return <button key={t ?? 'todos'} type="button" aria-pressed={on} onClick={() => p.onTag(on ? null : t)} className={`shrink-0 px-4 min-h-[44px] rounded-full text-sm font-semibold border ${on ? 'text-white border-transparent' : 'bg-white border-stone-200 text-stone-700'}`} style={on ? { backgroundColor: p.tema } : undefined}>{t ? `${p.etiquetas[t].emoji} ${p.etiquetas[t].label}` : 'Todos'}</button>;
      })}
    </div>
  );

  const tarjeta = (x: ProductoCarta, deTop: boolean, grande?: ReturnType<typeof lugarTop>) => {
    const props = { p: x, n: p.cantidades[x.id] ?? 0, tema: p.tema, puede: p.puede, etiquetas: p.etiquetas, prioritaria: p.prioritarias.has(x.id) && (deTop || !p.verTop), onAdd: () => p.onAdd(x), onRemove: () => p.onQuitar(x.id), onAbrir: () => p.onAbrir(x) };
    return grande ? <TarjetaFoto {...props} lugar={grande} /> : <Fila {...props} />;
  };
  const seccion = (id: string, titulo: string, prods: ProductoCarta[]) => {
    const deTop = id === TOP_ID, vitrina = deTop && topConFotos;
    const enLista = vitrina ? prods.filter((x) => !x.image) : prods; // los sin foto, al final y compactos
    const grilla = 'grid grid-cols-1 md:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2 md:gap-3 -mx-4 md:mx-0';
    return (
      <section key={id} id={idSeccion(id)} data-seccion={id} className="pt-6">
        <div className="mb-3 flex items-baseline justify-between gap-3">
          <h2 className="text-xl font-extrabold tracking-tight text-stone-900">{titulo}</h2>
          {!deTop && <span className="text-xs text-stone-600 shrink-0">{prods.length} {prods.length === 1 ? 'producto' : 'productos'}</span>}
        </div>
        {vitrina && <div className="flex lg:grid lg:grid-cols-2 xl:grid-cols-6 gap-3 overflow-x-auto lg:overflow-visible scrollbar-hide -mx-4 px-4 lg:mx-0 lg:px-0 pb-1" style={{ scrollbarWidth: 'none' }}>
          {topFotos.map((x, k) => { const l = lugarTop(k, topFotos.length); return <div key={x.id} className={`w-[44vw] sm:w-[30vw] lg:w-auto shrink-0 ${l.clase}`}>{tarjeta(x, true, l)}</div>; })}
        </div>}
        {enLista.length > 0 && <div className={`${grilla}${vitrina ? ' mt-3' : ''}`}>
          {enLista.map((x, k) => <div key={x.id} className={`min-w-0${deTop && enLista.length % 2 === 1 && k === enLista.length - 1 ? ' md:col-span-2 lg:col-span-1 xl:col-span-2' : ''}`}>{tarjeta(x, deTop)}</div>)}
        </div>}
      </section>
    );
  };
  const lista = (
    <main className="flex-1 min-w-0">
      {filtros}
      {p.verTop && seccion(TOP_ID, 'Los más pedidos', p.top)}
      {p.categorias.map((c) => seccion(c.id, titleCaseName(c.name), c.products))}
      {p.categorias.length === 0 && (p.busqueda || p.tag) && <p className="text-center text-stone-600 py-16">{p.busqueda ? `Sin resultados para "${p.busqueda}"` : 'Sin productos con este filtro'}</p>}
    </main>
  );
  const pedido = <MiPedido cart={p.cart} qty={p.qty} total={p.total} unitario={p.unitario} tema={p.tema} onLinea={p.onLinea} onNota={p.onNota} fono={p.fono} onVer={p.onVerPedido} clase="mt-6" />;

  return (
    <div ref={raiz} data-testid={`carta-diseno-${p.diseno}`} className={`min-h-screen text-stone-900 bg-white md:bg-[#f6f5f2] ${p.qty > 0 ? 'pb-24 lg:pb-0' : ''}`}>
      <style>{ESTILO_AVISO}</style>{p.pedidoAbierto && <style>{ESTILO_CLARO}</style>}
      <Portada {...p} />

      {!pc && <div className="lg:hidden px-4 pt-3 pb-2 bg-white">{buscador('')}</div>}
      <div ref={barra} className="sticky top-0 z-40 bg-white lg:bg-transparent">
        {aviso}
        {!pc && <ListaCategorias activa={activa} clase="lg:hidden flex gap-1 overflow-x-auto scrollbar-hide px-2 border-b border-stone-200">
          {pestanas.map((t, i) => {
            const on = activa === t.id;
            return <button key={t.id} type="button" aria-current={on} onClick={() => ir(t.id)} className={`shrink-0 h-12 px-3 flex items-center gap-2 whitespace-nowrap text-sm border-b-[3px] ${on ? 'font-bold' : 'font-medium text-stone-600 border-transparent'}`} style={on ? { color: p.tema, borderColor: p.tema } : undefined}><Miniatura foto={t.foto} clase="w-7 h-7 rounded-md" directa={i < 3} />{t.nombre}</button>;
          })}
        </ListaCategorias>}
      </div>
      <div data-cuerpo className={`${ANCHO} px-4 lg:px-6 flex gap-6 pb-10`}>
        {pc && <nav aria-label="Categorías" className="hidden lg:flex flex-col w-[216px] shrink-0 self-start sticky mt-6" style={{ top: 'calc(var(--barra, 0px) + 16px)', maxHeight: 'calc(100vh - var(--barra, 0px) - 32px)' }}>
          {buscador('mb-3 [&_input]:bg-white [&_input]:border-stone-200')}
          <ListaCategorias activa={activa} clase="flex-1 min-h-0 overflow-y-auto scrollbar-hide flex flex-col gap-1">
            {pestanas.map((t, i) => {
              const on = activa === t.id;
              return <button key={t.id} type="button" aria-current={on} onClick={() => ir(t.id)} className={`shrink-0 w-full min-h-[52px] px-2 py-1.5 rounded-xl flex items-center gap-3 text-left text-sm leading-tight ${on ? 'font-bold bg-white shadow-sm' : 'font-medium text-stone-700 hover:bg-white/70'}`} style={on ? { color: p.tema, boxShadow: `inset 3px 0 0 ${p.tema}, 0 1px 3px rgba(0,0,0,0.08)` } : undefined}><Miniatura foto={t.foto} clase="w-10 h-10 rounded-lg" directa={i < 8} /><span className="line-clamp-2">{t.nombre}</span></button>;
            })}
          </ListaCategorias>
        </nav>}
        {lista}
        {pc && pedido}
      </div>
      <Pie ajustes={p.ajustes} />
    </div>
  );
}

// ── Portadas ──
function Logo({ p, clase, borde }: { p: PropsCartaNueva; clase: string; borde: string }) {
  const [falla, setFalla] = useState(false); const a = p.ajustes;
  return a?.logo && !falla
    ? <FotoCarta src={a.logo} variants={a.logoVariants} sizes="88px" alt={p.nombre} width={88} height={88} prioritaria className={`${clase} ${borde} object-contain bg-white shrink-0`} onFail={() => setFalla(true)} />
    : <div className={`${clase} ${borde} shrink-0 flex items-center justify-center font-extrabold text-2xl`} style={{ backgroundColor: '#fff', color: p.tema }} aria-hidden="true">{marcaDe(p.nombre)}</div>;
}
/** Foto de la portada. En computador va a la derecha, a 560 px como máximo: se ve casi entera y sin estirarla. Detrás, la misma foto desenfocada llena el ancho. */
function Banner({ p }: { p: PropsCartaNueva }) {
  const [falla, setFalla] = useState(false); const b = p.ajustes?.bannerUrl?.trim();
  return b && !falla ? <>
    <FotoCarta src={b} variants={p.ajustes?.bannerVariants} sizes="160px" alt="" width={320} height={180} className="hidden md:block absolute -inset-6 w-[calc(100%+48px)] max-w-none h-[calc(100%+48px)] object-cover blur-xl" onFail={() => setFalla(true)} />
    <FotoCarta src={b} variants={p.ajustes?.bannerVariants} sizes="(min-width: 768px) 560px, 100vw" alt="" width={1080} height={608} prioritaria className="absolute inset-y-0 right-0 w-full h-full object-cover md:w-[46%] md:max-w-[560px] md:[mask-image:linear-gradient(90deg,transparent,#000_34%)]" onFail={() => setFalla(true)} />
  </> : null;
}
const Fondo = ({ tema }: { tema: string }) => <div className="absolute inset-0" aria-hidden="true" style={{ background: `repeating-radial-gradient(circle at 88% 130%, ${tema} 0 34px, ${tema}e6 34px 68px)` }} />;
const Estado = ({ abierto, claro }: { abierto: boolean | null; claro?: boolean }) => abierto === null ? null : (
  <span className={`inline-flex items-center gap-1.5 h-7 px-2.5 max-[379px]:px-2 rounded-full text-[13px] max-[379px]:text-xs font-bold ${claro ? 'bg-white' : abierto ? 'bg-stone-100' : 'bg-red-50'} ${abierto ? 'text-stone-900' : 'text-red-800'}`}>
    <span className={`w-2 h-2 rounded-full ${abierto ? 'bg-green-600' : 'bg-red-600'}`} />{abierto ? 'Abierto' : 'Cerrado'}
  </span>
);
const wa = (f: string) => `https://wa.me/${f.replace(/\D/g, '')}`;
const WhatsApp = ({ fono }: { fono: string }) => (
  <a href={wa(fono)} target="_blank" rel="noopener noreferrer" aria-label="WhatsApp" className="shrink-0 min-w-[44px] h-11 px-2.5 max-[379px]:px-2 sm:px-4 rounded-full bg-white border border-[#128C7E] text-[#0b6b60] font-bold text-[13px] max-[379px]:text-xs sm:text-sm inline-flex items-center justify-center gap-1.5"><MessageCircle className="w-5 h-5" /><span>WhatsApp</span></a>
);
/** Horario de la semana y contacto, bajo la portada. */
const Detalle = ({ p }: { p: PropsCartaNueva }) => (
  <div className="mt-3 p-4 rounded-2xl border border-stone-200 bg-white text-stone-800 text-sm" data-testid="carta-horario">
    {p.semana ?? <p className="text-stone-600">Horario no disponible</p>}
    {(p.ajustes?.phone || p.ajustes?.email) && (
      <div className="mt-2 flex flex-wrap gap-x-6">
        {p.ajustes?.phone && <a href={`tel:${p.ajustes.phone.replace(/[^\d+]/g, '')}`} className="min-h-[44px] inline-flex items-center gap-2"><Phone className="w-4 h-4" />{p.ajustes.phone}</a>}
        {p.ajustes?.email && <span className="min-h-[44px] inline-flex items-center gap-2 min-w-0"><Mail className="w-4 h-4 shrink-0" /><span className="truncate">{p.ajustes.email}</span></span>}
      </div>
    )}
  </div>
);

const BotonHorario = ({ p, ver, onVer, claro }: { p: PropsCartaNueva; ver: boolean; onVer: () => void; claro?: boolean }) => (
  <button type="button" onClick={onVer} aria-expanded={ver} className={`h-11 inline-flex items-center gap-1.5 max-[379px]:gap-1 sm:gap-2 text-[13px] max-[379px]:text-xs sm:text-sm font-semibold whitespace-nowrap ${claro ? 'text-white' : 'text-stone-800'}`}>
    <Estado abierto={p.isOpen} claro={claro} /><Clock className="w-4 h-4 hidden sm:block" /><span>{p.horarioHoy}</span><ChevronDown className={`w-4 h-4 transition-transform ${ver ? 'rotate-180' : ''}`} />
  </button>
);

function Portada(p: PropsCartaNueva) {
  const [ver, setVer] = useState(false); const a = p.ajustes; const dir = a?.address ? direccionConCiudad(a.address, a.city) : (a?.city ?? '');
  const hayFoto = !!a?.bannerUrl?.trim();
  return (
    <header>
      <div data-testid="carta-portada" className="relative overflow-hidden text-white" style={{ backgroundColor: p.tema }}>
        <Fondo tema={p.tema} /><Banner p={p} />
        {hayFoto && <><div className="absolute inset-0 md:hidden" aria-hidden="true" style={{ background: VELO_CEL }} /><div className="absolute inset-0 hidden md:block" aria-hidden="true" style={{ background: VELO_PC }} /></>}
        <div className={`${ANCHO} relative px-4 lg:px-6 py-4 md:py-6`}>
          <div className="flex items-center gap-3 md:gap-5">
            <Logo p={p} clase="w-16 h-16 md:w-24 md:h-24 rounded-full" borde="border-[3px] border-white" />
            <div className="min-w-0 flex-1 md:max-w-[880px]">
              <h1 className="text-2xl md:text-4xl font-extrabold tracking-tight leading-tight line-clamp-2">{p.nombre}{p.mesa && <span className="ml-2 align-middle text-sm font-bold px-2.5 py-1 rounded-full bg-white text-stone-900">Mesa {p.mesa}</span>}</h1>
              {a?.tagline && <p data-testid="carta-frase" className="text-sm leading-snug md:text-base line-clamp-2 md:line-clamp-1">{a.tagline}</p>}
              <div className="hidden md:flex flex-wrap items-center gap-x-5 mt-1"><BotonHorario p={p} ver={ver} onVer={() => setVer((v) => !v)} claro />{dir && <span className="inline-flex items-center gap-1.5 text-sm font-medium [text-shadow:0_1px_2px_rgba(0,0,0,0.7)]"><MapPin className="w-4 h-4 shrink-0" />{dir}</span>}{a?.phone && <WhatsApp fono={a.phone} />}</div>
            </div>
          </div>
          <div className="md:hidden mt-2 flex items-center justify-between gap-2"><BotonHorario p={p} ver={ver} onVer={() => setVer((v) => !v)} claro />{a?.phone && <WhatsApp fono={a.phone} />}</div>
          {dir && <p className="md:hidden mt-1 text-[13px] font-medium flex items-start gap-1.5"><MapPin className="w-4 h-4 mt-0.5 shrink-0" />{dir}</p>}
        </div>
      </div>
      {ver && <div className={`${ANCHO} px-4 lg:px-6`}><Detalle p={p} /></div>}
    </header>
  );
}

// ── Tarjetas ──
interface PropsTarjeta { p: ProductoCarta; n: number; tema: string; puede: boolean; etiquetas: PropsCartaNueva['etiquetas']; prioritaria: boolean; onAdd: () => void; onRemove: () => void; onAbrir: () => void }
const Tags = ({ p, etiquetas }: Pick<PropsTarjeta, 'p' | 'etiquetas'>) => {
  const t = (p.tags ?? []).filter((x) => etiquetas[x]);
  return t.length ? <div className="flex flex-wrap gap-1 mt-1.5">{t.map((x) => <span key={x} className={`text-[11px] font-semibold px-1.5 py-0.5 rounded-full ${etiquetas[x].bg} ${etiquetas[x].text}`}>{etiquetas[x].emoji} {etiquetas[x].label}</span>)}</div> : null;
};
const Agotado = ({ p }: { p: ProductoCarta }) => p.available === false ? <span className="inline-block mt-1.5 text-xs font-bold text-stone-700 px-2 py-0.5 rounded-full bg-stone-200">{p.soldOut ? 'Agotado' : 'No disponible hoy'}</span> : null;
function Foto({ x, sizes, w, h }: { x: PropsTarjeta; sizes: string; w: number; h: number }) {
  const [falla, setFalla] = useState(false); const n = titleCaseName(x.p.name);
  return x.p.image && !falla
    ? <FotoCarta src={x.p.image} variants={x.p.imageVariants} sizes={sizes} alt={n} width={w} height={h} prioritaria={x.prioritaria} className={`w-full h-full object-cover ${x.p.available === false ? 'grayscale opacity-60' : ''}`} onFail={() => setFalla(true)} />
    : <SinFoto tema={x.tema} />;
}
const Nombre = ({ x }: { x: PropsTarjeta }) => x.p.available === false ? <span className="line-clamp-2">{titleCaseName(x.p.name)}</span> : <button type="button" onClick={(e) => { e.stopPropagation(); x.onAbrir(); }} className="block w-full text-left"><span className="line-clamp-2">{titleCaseName(x.p.name)}</span></button>;

/** Foto grande arriba: solo en "Los más pedidos". */
function TarjetaFoto(x: PropsTarjeta & { lugar: ReturnType<typeof lugarTop> }) {
  const { p } = x; const hay = p.available !== false;
  const abrir = hay ? x.onAbrir : undefined; const boton = <Cantidad p={p} n={x.n} tema={x.tema} puede={x.puede} onAdd={x.onAdd} onRemove={x.onRemove} />;
  const base = `h-full bg-white border border-stone-200 rounded-2xl overflow-hidden ${hay ? 'cursor-pointer hover:shadow-[0_6px_20px_rgba(0,0,0,0.10)] transition-shadow' : ''}`;
  return (
    <article onClick={abrir} className={`${base} flex flex-col`}>
      <div className={`relative ${x.lugar.foto} bg-stone-100 shrink-0`}><div className="absolute inset-0"><Foto x={x} sizes={x.lugar.ancha || x.lugar.sola ? SIZES_TOP_ANCHA : SIZES_TOP} w={640} h={480} /></div><div className="absolute right-2 bottom-2">{boton}</div></div>
      <div className="p-3 flex-1 flex flex-col">
        <h3 className="font-bold text-[15px] leading-snug"><Nombre x={x} /></h3>
        {p.description && <p className="text-[13px] text-stone-600 leading-snug mt-0.5 line-clamp-2 lg:line-clamp-3">{p.description}</p>}
        <Tags p={p} etiquetas={x.etiquetas} /><div><Agotado p={p} /></div>
        <div className="mt-auto pt-2"><Precio p={p} clase="text-[17px]" /></div>
      </div>
    </article>
  );
}

/** Lista: texto y, si el producto tiene foto, la foto al lado (128 px en computador, 104 px en celular). Sin foto, tarjeta compacta. */
function Fila(x: PropsTarjeta) {
  const { p } = x; const hay = p.available !== false;
  const boton = <Cantidad p={p} n={x.n} tema={x.tema} puede={x.puede} onAdd={x.onAdd} onRemove={x.onRemove} />;
  return (
    <article onClick={hay ? x.onAbrir : undefined} className={`h-full flex gap-3 px-4 ${p.image ? 'py-3.5 md:p-3' : 'py-2 md:px-3'} bg-white border-b border-stone-200 md:border md:rounded-2xl ${hay ? 'cursor-pointer md:hover:border-stone-400 transition-colors' : ''}`}>
      <div className={`flex-1 min-w-0 flex flex-col md:pl-1 ${p.image ? '' : 'justify-center'}`}>
        <h3 className="font-bold text-base md:text-[15px] leading-snug"><Nombre x={x} /></h3>
        {p.description && <p className="text-[13px] text-stone-600 leading-snug mt-0.5 line-clamp-2 lg:line-clamp-3">{p.description}</p>}
        <Tags p={p} etiquetas={x.etiquetas} /><div><Agotado p={p} /></div>
        <div className={p.image ? 'mt-auto pt-1.5' : 'pt-0.5'}><Precio p={p} clase="text-[17px]" /></div>
      </div>
      {p.image
        ? <div className="relative w-[104px] h-[104px] md:w-32 md:h-32 shrink-0 self-center"><div className="w-full h-full rounded-xl overflow-hidden bg-stone-100"><Foto x={x} sizes={SIZES_LISTA} w={256} h={256} /></div><div className="absolute right-0 -bottom-1.5">{boton}</div></div>
        : <div className="self-center">{boton}</div>}
    </article>
  );
}

function Pie({ ajustes: a }: { ajustes: Ajustes | null }) {
  const red = (v: string | null | undefined, base: string, l: string, I: typeof Globe) => v ? <a key={l} href={v.startsWith('http') ? v : `${base}${v}`} target="_blank" rel="noopener noreferrer" aria-label={l} className="w-11 h-11 rounded-full border border-stone-300 text-stone-700 flex items-center justify-center"><I className="w-5 h-5" /></a> : null;
  return (
    <footer className={`${ANCHO} px-4 lg:px-6 py-8 border-t border-stone-200 flex flex-col items-center gap-3`}>
      <div className="flex gap-3">{red(a?.instagram, 'https://instagram.com/', 'Instagram', Instagram)}{red(a?.facebook, 'https://facebook.com/', 'Facebook', Facebook)}{red(a?.website, 'https://', 'Sitio web', Globe)}</div>
      <a href="https://www.bullwebchile.com" target="_blank" rel="noopener noreferrer" className="text-sm text-stone-600">Carta digital por <span className="font-bold text-stone-800">BullWeb</span></a>
      <a href="https://www.bullwebchile.com" target="_blank" rel="noopener noreferrer" className="text-xs text-stone-600">¿Quieres esto en tu restaurante? <span className="underline underline-offset-2">→</span></a>
    </footer>
  );
}
