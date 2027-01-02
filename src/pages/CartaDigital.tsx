import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { useParams, useSearchParams } from 'react-router-dom';
import { createPortal } from 'react-dom';
import * as Sentry from '@sentry/react';
import { QrOrderTracking, EncabezadoSeguimiento, normalizeWhatsAppPhone, saveActiveQrOrder, readActiveQrOrder, clearActiveQrOrder, qrTrackingPath } from '../components/carta/QrOrderTracking'; // HOTFIX 272b
import { useQrOrderStatus, type QrOrderPhase } from '../hooks/useQrOrderStatus'; // HOTFIX 272b — barra fija
import { isCashMethodName, aaSafeColor, titleCaseName, isExtrasCategoryName, direccionConCiudad } from '../lib/cartaUi'; // HOTFIX 304 / 308 / LOTE 349-B
import { RetirarCartaHtml } from '../components/carta/RetirarCartaHtml'; // LOTE 349-B
import { AddressAutocomplete, type AddressPlacesConfig } from '../components/delivery/AddressAutocomplete'; // LOTE 333
import { textoCotizacion } from '../services/deliveryZonesService'; // LOTE 333 (solo el texto; la carta no usa el cliente api del panel)
import { FotoCarta, type ImageVariants } from '../components/carta/FotoCarta'; // LOTE-UX1-IMG
import { CartaNueva, useTituloLocal, type Diseno } from '../components/carta/nueva/CartaNueva'; // REDISENO-CARTA
import { CampoNota, NotaDeLinea, agregarLinea, cambiarCantidad, firmaLinea, lineaParaQuitar, guardarNotasAbiertas, ponerNota } from '../components/carta/nueva/notas'; // CARTA-NOTA
import { ShoppingBag, Search, ChevronLeft, ChevronRight, ChevronDown, Clock, ShoppingCart, Plus, Minus, Trash2, X, CheckCircle, MapPin, Phone, Mail, Instagram, Facebook, Globe, MessageCircle } from 'lucide-react';

const fmtCLP = (n: number) => `$${Math.round(n).toLocaleString('es-CL', { maximumFractionDigits: 0 })}`;

// Hotfix #104 — oscurecimiento hex inline (sin dependencias) para gradientes themeColor
const darkenColor = (hex: string, amt = 40) => {
  const h = hex.replace('#', '');
  const full = h.length === 3 ? h.split('').map(c => c + c).join('') : h;
  const n = parseInt(full, 16);
  const r = Math.max(0, (n >> 16) - amt);
  const g = Math.max(0, ((n >> 8) & 0xff) - amt);
  const b = Math.max(0, (n & 0xff) - amt);
  return `#${((r << 16) | (g << 8) | b).toString(16).padStart(6, '0')}`;
};

// ── HOTFIX #233 (F3) — Grupos de modificadores en la carta pública ──
interface ModifierOption {
  id: string;
  name: string;
  priceAdjustment: number;
}
interface ModifierGroup {
  id: string;
  name: string;
  required: boolean;
  minSelect: number;
  maxSelect: number;
  options: ModifierOption[];
}
interface Product {
  id: string;
  name: string;
  description: string | null;
  price: number;
  image: string | null;
  imageVariants?: ImageVariants; // LOTE-UX1-IMG: opcional (LOTE-IMG-1); sin él se usa image
  emoji?: string | null;
  available?: boolean;
  soldOut?: boolean; // HOTFIX 305 (B6-04): agotado por stock controlado
  tags?: string[];
  // HOTFIX #233 (F3) — OPCIONAL: solo presente si el producto tiene grupos
  // activos vinculados. La UI debe tolerar campo ausente o vacío.
  modifierGroups?: ModifierGroup[];
}
// LOTE-GRUPOS: un grupo sin opciones no se muestra ni se exige, aunque sea obligatorio (misma regla que el servidor)
const gruposElegibles = (p: Product): ModifierGroup[] => (p.modifierGroups ?? []).filter(g => (g.options ?? []).length > 0);
interface Category {
  id: string;
  name: string;
  image?: string | null;
  products: Product[];
}
interface CartaSettings {
  couponsEnabled?:  boolean; // LOTE 308b (CUP-9)
  diseno?:          Diseno;  // REDISENO-CARTA: solo viene si el local lo tiene encendido
  restaurantName:   string;
  logo:             string | null;
  bannerUrl:        string | null;
  logoVariants?:    ImageVariants; // LOTE-UX1-IMG: opcionales (LOTE-IMG-1)
  bannerVariants?:  ImageVariants;
  themeColor:       string;
  tagline:          string | null;
  hideUnavailable?: boolean;
  slug?:            string | null;
  paymentMethods?:  Array<{ id: string; name: string }>;
  paymentMethodsRetiro?:    Array<{ id: string; name: string }>;
  paymentMethodsDelivery?:  Array<{ id: string; name: string }>;
  mercadoPago?:             { connected: boolean }; // LOTE MP-A
  ordering?:        { accepting: boolean; code?: string; message?: string | null }; // HOTFIX 304 (B5-05/06)
  address?:         string | null;
  city?:            string | null;
  phone?:           string | null;
  whatsapp?:        string | null;
  email?:           string | null;
  hours?:           string | null;
  instagram?:       string | null;
  facebook?:        string | null;
  website?:         string | null;
}
interface CartItem {
  product:  Product;
  quantity: number;
  // HOTFIX #233 (F3) — selección del cliente para ESTE ítem (con el precio
  // del payload solo para display; el servidor recalcula y manda).
  modifiers?: Array<{ groupId: string; optionId: string; name: string; priceAdjustment: number }>;
  notes?:    string;
}

// ── TAG config ─────────────────────────────────────────────────
const TAG_CONFIG: Record<string, { label: string; emoji: string; bg: string; text: string }> = {
  vegano:      { label: 'Vegano',      emoji: '🌱', bg: 'bg-green-100',  text: 'text-green-700'  },
  vegetariano: { label: 'Vegetariano', emoji: '🥦', bg: 'bg-lime-100',   text: 'text-lime-700'   },
  sin_gluten:  { label: 'Sin gluten',  emoji: '🌾', bg: 'bg-yellow-100', text: 'text-yellow-700' },
  picante:     { label: 'Picante',     emoji: '🌶️', bg: 'bg-red-100',    text: 'text-red-700'    },
  popular:     { label: 'Más pedido',  emoji: '⭐', bg: 'bg-orange-100', text: 'text-orange-700' }, // HOTFIX 308: misma clave, nuevo nombre
  nuevo:       { label: 'Nuevo',       emoji: '🆕', bg: 'bg-blue-100',   text: 'text-blue-700'   },
  oferta:      { label: 'Oferta',      emoji: '🏷️', bg: 'bg-pink-100',   text: 'text-pink-700'   },
};

// ── Hotfix #140 — Emojis de categoría por nombre (matching normalizado por substring) ──
const CATEGORY_EMOJIS: Record<string, string> = {
  hamburguesa: '🍔',
  sandwich:    '🥪',
  completo:    '🌭',
  pizza:       '🍕',
  sushi:       '🍣',
  pescado:     '🐟',
  marisco:     '🦐',
  carne:       '🥩',
  parrilla:    '🥩',
  asado:       '🥩',
  pollo:       '🍗',
  ensalada:    '🥗',
  pasta:       '🍝',
  postre:      '🍰',
  helado:      '🍦',
  fruta:       '🍓',
  desayuno:    '🥞',
  onces:       '☕',
  cafe:        '☕',
  bebida:      '🥤',
  jugo:        '🧃',
  trago:       '🍹',
  cocktail:    '🍹',
  cerveza:     '🍺',
  vino:        '🍷',
  licor:       '🥃',
  bar:         '🍸',
  snack:       '🍿',
  veggie:      '🥦',
  promocion:   '🔥',
  oferta:      '🔥',
  infantil:    '🧒',
  comida:      '🍔',
};

function getEmojiForCategory(name: string): string | null {
  const n = name.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const hit = Object.keys(CATEGORY_EMOJIS).find(k => n.includes(k));
  return hit ? CATEGORY_EMOJIS[hit] : null;
}

// ── Hotfix #197 — Nombre limpio del sufijo técnico del slug ──────────────
// El contrato público sirve restaurantName = slug ("Tu-mejor-sabor-216e63").
// Fix de RAÍZ (contrato sirviendo nombre limpio) → #199. Mientras tanto,
// este strip FRONTEND aplica a TODA visualización del nombre en la carta.
// Patrón: guion + 5-6 hex al final (216e63 de 5, 86336e de 6 — los reales).
// Además humaniza: guiones → espacios + capitalización de palabras.
function stripTechSuffix(raw: string): string {
  const base = raw.replace(/-([0-9a-f]{5,6})$/i, '');
  return base
    .replace(/-/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, c => c.toUpperCase());
}

function ProductTag({ tag }: { tag: string }) {
  const cfg = TAG_CONFIG[tag];
  if (!cfg) return null;
  return (
    <span className={`inline-flex items-center gap-1 text-[10px] font-medium
      px-1.5 py-0.5 rounded-full ${cfg.bg} ${cfg.text}`}>
      {cfg.emoji} {cfg.label}
    </span>
  );
}

// ── Business hours ──────────────────────────────────────────────
// Hotfix #141 — cálculo extraído a función PURA (hours, timezone) → estado.
// Permite re-evaluar el badge cada 60s y al recuperar foco/visibilidad
// sin re-fetchear (patrón institucional del #129).
function computeBusinessHoursState(
  hours: Record<string, any>,
  timezone?: string | null,
): { isOpen: boolean; nextChange: string; todayIdx: number } {
  const days = ['sunday','monday','tuesday','wednesday','thursday','friday','saturday'];
  const dayNames = ['domingo','lunes','martes','miércoles','jueves','viernes','sábado'];

  // Respetar el timezone del restaurant (ej: "America/Lima")
  const tz = (timezone && timezone !== '') ? timezone : Intl.DateTimeFormat().resolvedOptions().timeZone;
  // Convertir la hora actual al timezone del restaurant
  const tzDate = new Date(new Date().toLocaleString('en-US', { timeZone: tz }));
  const dayIndex = tzDate.getDay();
  const dayName  = days[dayIndex];
  const nowMin   = tzDate.getHours() * 60 + tzDate.getMinutes();
  const todayH   = hours[dayName];

  if (!todayH?.enabled) {
    // Buscar próximo día abierto
    for (let i = 1; i <= 7; i++) {
      const nextIdx = (dayIndex + i) % 7;
      const nextDay = days[nextIdx];
      if (hours[nextDay]?.enabled) {
        const label = i === 1 ? 'mañana' : `el ${dayNames[nextIdx]}`;
        return { isOpen: false, nextChange: `Abre ${label} a las ${hours[nextDay].open}`, todayIdx: dayIndex };
      }
    }
    return { isOpen: false, nextChange: 'Cerrado hoy', todayIdx: dayIndex };
  }
  const [oh, om] = todayH.open.split(':').map(Number);
  const [ch, cm] = todayH.close.split(':').map(Number);
  const openMin  = oh * 60 + om;
  const closeMin = ch * 60 + cm;

  if (nowMin >= openMin && nowMin < closeMin) {
    return { isOpen: true, nextChange: `Cierra a las ${todayH.close}`, todayIdx: dayIndex };
  } else if (nowMin < openMin) {
    return { isOpen: false, nextChange: `Abre hoy a las ${todayH.open}`, todayIdx: dayIndex };
  } else {
    // Ya pasó el horario de hoy — buscar próximo día abierto
    for (let i = 1; i <= 7; i++) {
      const nextIdx = (dayIndex + i) % 7;
      const nextDay = days[nextIdx];
      if (hours[nextDay]?.enabled) {
        const label = i === 1 ? 'mañana' : `el ${dayNames[nextIdx]}`;
        return { isOpen: false, nextChange: `Abre ${label} a las ${hours[nextDay].open}`, todayIdx: dayIndex };
      }
    }
    return { isOpen: false, nextChange: '', todayIdx: dayIndex };
  }
}

function useBusinessHours(slug: string | null) {
  const [isOpen,     setIsOpen]     = useState<boolean | null>(null);
  const [nextChange, setNextChange] = useState('');
  const [hours,      setHours]      = useState<Record<string, any> | null>(null);
  const [todayIdx,   setTodayIdx]   = useState(-1);
  const [timezone,   setTimezone]   = useState<string | null>(null);
  const [respondido, setRespondido] = useState(false); // LOTE 349-B: el horario ya llegó (o falló)

  // Fetch — depende SOLO del slug (Hotfix #141)
  useEffect(() => {
    if (!slug) return;
    setHours(null);
    setTimezone(null);
    setIsOpen(null);
    setNextChange('');
    setTodayIdx(-1);
    const params = new URLSearchParams({ slug });
    fetch(`/api/public/hours?${params.toString()}`)
      .then(r => r.json())
      .then(res => {
        const { hours, timezone } = res.data ?? res ?? {};
        if (!hours) return;
        // Hotfix #139 — exponer horario semanal completo para la vista expandible
        setHours(hours);
        setTimezone(timezone ?? null);
      })
      .catch(() => { /* silencioso */ })
      .finally(() => setRespondido(true));
  }, [slug]);

  // Re-evaluación viva: al cargar hours, cada 60s y al volver a la pestaña (Hotfix #141, patrón #129)
  useEffect(() => {
    if (!hours) return;
    const reevaluate = () => {
      const st = computeBusinessHoursState(hours, timezone);
      setIsOpen(st.isOpen);
      setNextChange(st.nextChange);
      setTodayIdx(st.todayIdx);
    };
    reevaluate();
    const interval = setInterval(reevaluate, 60_000);
    const onVisibility = () => { if (document.visibilityState === 'visible') reevaluate(); };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('focus', reevaluate);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('focus', reevaluate);
    };
  }, [hours, timezone]);

  return { isOpen, nextChange, hours, todayIdx, respondido };
}

// ── Skeleton components ─────────────────────────────────────────
function SkeletonCard() {
  return (
    <div className="w-full rounded-2xl p-4 flex items-center gap-4 animate-pulse" style={{ backgroundColor: '#18181b', border: '1px solid rgba(255,255,255,0.05)' }}>
      <div className="w-16 h-16 rounded-xl shrink-0" style={{ backgroundColor: '#27272a' }} />
      <div className="flex-1 space-y-2">
        <div className="h-4 rounded-lg w-2/3" style={{ backgroundColor: '#27272a' }} />
        <div className="h-3 rounded-lg w-4/5" style={{ backgroundColor: '#27272a' }} />
        <div className="h-3 rounded-lg w-1/2" style={{ backgroundColor: '#27272a' }} />
      </div>
      <div className="h-5 w-16 rounded-lg shrink-0" style={{ backgroundColor: '#27272a' }} />
    </div>
  );
}

function SkeletonTabs() {
  return (
    <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide">
      {[72, 88, 64, 96, 80].map((w, i) => (
        <div
          key={i}
          className="shrink-0 h-7 rounded-full animate-pulse"
          style={{ width: w, backgroundColor: '#27272a' }}
        />
      ))}
    </div>
  );
}

// HOTFIX 308 — pestaña y ancla de la fila "Los más pedidos"
const TOP_TAB_ID = '__top__';

// REDISENO-CARTA: el servidor lo escribe en el HTML para que el esqueleto de carga ya salga con el diseño del local
const disenoDelHtml = (): Diseno | null => {
  const v = document.querySelector<HTMLMetaElement>('meta[name="carta-diseno"]')?.content;
  return v === 'B' ? v : null;
};

// LOTE-UX1-IMG — ancho en pantalla de la foto de la tarjeta (para sizes), según la grilla real:
// columna izquierda 100 % hasta lg, 65 % en lg y 70 % en xl; 1 columna, 2 desde sm y 3 desde xl; p-4 / md:p-6.
const SIZES_GRILLA = '(min-width: 1280px) 23vw, (min-width: 1024px) 32vw, (min-width: 640px) 50vw, calc(100vw - 32px)';
// fila "Los más pedidos": 78 % en móvil, 300 px desde sm y la grilla desde md
const SIZES_FILA_TOP = '(min-width: 1280px) 23vw, (min-width: 1024px) 32vw, (min-width: 768px) 50vw, (min-width: 640px) 300px, 78vw';
// cuántas fotos se cargan sin diferir al abrir (las primeras visibles a 390 px)
const FOTOS_PRIORITARIAS = 2;

// ── ProductCard component ───────────────────────────────────────
function ProductCard({
  product,
  quantity,
  themeColor,
  onAdd,
  onRemove,
  onClick,
  isBusinessOpen = true,
  index = 0,
  sizes = SIZES_GRILLA,
  prioritaria = false,
}: {
  product:         Product;
  quantity:        number;
  themeColor:      string;
  onAdd:           () => void;
  onRemove:        () => void;
  onClick?:        () => void;
  isBusinessOpen?: boolean | null;
  index?:          number;
  sizes?:          string;  // LOTE-UX1-IMG: ancho en pantalla de la foto según dónde va la tarjeta
  prioritaria?:    boolean; // LOTE-UX1-IMG: primeras fotos visibles, sin carga diferida
}) {
  // HOTFIX 308 — tarjeta según la foto: con foto, tarjeta grande (foto arriba); sin foto, una sola fila
  // (nombre, descripción, etiquetas y precio a la izquierda; botón a la derecha), sin placeholder.
  // Precio en negrita sin píldora; el color del local solo en el botón. Botón de 44 px: "+" en móvil y
  // "Agregar" desde md; con el producto en el pedido lleva el contador y aparece el "−".
  const isAvailable = product.available !== false;
  const canAdd      = isAvailable && isBusinessOpen !== false;
  const inCart      = quantity > 0;
  const [imgFailed, setImgFailed] = useState(false);
  const hasPhoto    = !!product.image && !imgFailed;
  const name        = titleCaseName(product.name);

  const actions = isAvailable ? (
    <div className="flex items-center gap-2 shrink-0" onClick={e => e.stopPropagation()}>
      {canAdd && inCart && (
        <button
          onClick={onRemove}
          className="w-11 h-11 rounded-full border border-gray-200 bg-white flex items-center justify-center text-gray-600 hover:bg-gray-50 active:scale-95 transition-all"
          aria-label={`Quitar ${name}`}
        >
          <Minus className="w-4 h-4" />
        </button>
      )}
      {canAdd ? (
        <button
          onClick={onAdd}
          className="bw-press relative min-w-[44px] h-11 px-3 md:px-4 rounded-full flex items-center justify-center gap-1.5 text-white text-sm font-bold shadow-sm hover:brightness-110 active:scale-95 transition-all"
          style={{ backgroundColor: themeColor }}
          aria-label={inCart ? `Agregar otro ${name}, llevas ${quantity}` : `Agregar ${name}`}
        >
          <Plus className="w-4 h-4" />
          <span className="hidden md:inline">Agregar</span>
          {inCart && (
            <span
              key={quantity}
              className="bw-pop absolute -top-1.5 -right-1.5 min-w-[22px] h-[22px] px-1 rounded-full bg-white text-[11px] font-black flex items-center justify-center shadow"
              style={{ color: themeColor, border: `2px solid ${themeColor}` }}
            >
              {quantity}
            </span>
          )}
        </button>
      ) : (
        <span
          className="min-w-[44px] h-11 px-3 md:px-4 rounded-full flex items-center justify-center gap-1.5 bg-gray-100 text-gray-400 text-sm font-semibold"
          title="No se reciben pedidos ahora"
          aria-disabled="true"
        >
          <Plus className="w-4 h-4" />
          <span className="hidden md:inline">Agregar</span>
        </span>
      )}
    </div>
  ) : null;

  // LOTE 323 (B5-19): precio con promocion vigente (calculado en el servidor); el de lista queda tachado
  const promoPrice = (product as any).promoPrice as number | undefined;
  const promoLabel = (product as any).promoLabel as string | undefined;
  const price = isAvailable
    ? (promoPrice != null
        ? <span className="inline-flex items-baseline gap-1.5 flex-wrap">
            <span className="font-bold text-orange-600 text-base">{fmtCLP(promoPrice)}</span>
            <span className="text-gray-400 text-xs line-through">{fmtCLP(product.price)}</span>
            {promoLabel && <span className="text-[11px] font-bold text-orange-700 bg-orange-100 px-1.5 py-0.5 rounded">{promoLabel}</span>}
          </span>
        : <span className="inline-flex items-baseline gap-1.5 flex-wrap">
            <span className="font-bold text-gray-900 text-base">{fmtCLP(product.price)}</span>
            {promoLabel && <span className="text-[11px] font-bold text-orange-700 bg-orange-100 px-1.5 py-0.5 rounded">{promoLabel}</span>}
          </span>)
    : <span className="font-bold text-gray-400 text-sm line-through">{fmtCLP(product.price)}</span>;

  const info = (
    <>
      <p className="font-bold text-gray-900 text-[15px] leading-snug">{name}</p>
      {product.description && (
        <p className="text-[13px] text-gray-500 leading-snug mt-0.5 line-clamp-2">{product.description}</p>
      )}
      {product.tags && product.tags.length > 0 && (
        <div className="flex flex-wrap gap-1 mt-1.5">
          {product.tags.map((tag: string) => <ProductTag key={tag} tag={tag} />)}
        </div>
      )}
      {!isAvailable && (
        <span className="inline-block mt-1.5 text-[11px] font-semibold text-gray-600 px-2 py-0.5 rounded-full bg-gray-100">
          {product.soldOut ? 'Agotado' : 'No disponible hoy'}
        </span>
      )}
    </>
  );

  const shellClass = `bw-fade-in-up bg-white border border-gray-100 rounded-2xl overflow-hidden transition-shadow duration-200
    ${isAvailable && onClick ? 'cursor-pointer hover:shadow-[0_6px_18px_rgba(0,0,0,0.10)]' : ''}`;
  const shellStyle = { animationDelay: `${Math.min(index * 40, 400)}ms` };
  const handleClick = isAvailable && onClick ? onClick : undefined;

  if (!hasPhoto) {
    return (
      <div onClick={handleClick} className={`${shellClass} p-3.5 flex items-center gap-3`} style={shellStyle}>
        <div className={`flex-1 min-w-0 ${!isAvailable ? 'opacity-70' : ''}`}>
          {info}
          <div className="mt-1.5">{price}</div>
        </div>
        {actions}
      </div>
    );
  }

  return (
    <div onClick={handleClick} className={shellClass} style={shellStyle}>
      <div className="relative w-full aspect-[16/10] xl:aspect-[2/1] bg-gray-100">
        <FotoCarta
          src={product.image!}
          variants={product.imageVariants}
          sizes={sizes}
          alt={name}
          width={640}
          height={400}
          prioritaria={prioritaria}
          className={`w-full h-full object-cover ${!isAvailable ? 'grayscale opacity-60' : ''}`}
          onFail={() => setImgFailed(true)}
        />
        {!isAvailable && (
          <div className="absolute inset-0 flex items-center justify-center bg-black/30">
            <span className="text-[11px] font-bold text-white px-2 py-0.5 rounded-full bg-black/55">{product.soldOut ? 'Agotado' : 'No disponible'}</span>
          </div>
        )}
      </div>
      <div className="p-3.5">
        <div className={!isAvailable ? 'opacity-70' : ''}>{info}</div>
        <div className="flex items-center justify-between gap-3 mt-2.5">
          {price}
          {actions}
        </div>
      </div>
    </div>
  );
}

// ── Componentes auxiliares del CartSheet ────────────────────────────────────
// CRÍTICO: definidos FUERA de CartSheet para que React no los destruya
// en cada render. Si estuvieran adentro, cada keystroke en un input
// causaría una redefinición → React ve nuevo tipo de componente →
// desmonta el árbol → el input pierde el foco.
function FieldErr({ errors, k }: { errors: Record<string, string>; k: string }) {
  if (!errors[k]) return null;
  return <p className="text-red-400 text-xs mt-1">{errors[k]}</p>;
}

function TypeBtn({
  emoji,
  title,
  sub,
  hoverColor,
  onSelect,
}: {
  emoji:      string;
  title:      string;
  sub:        string;
  hoverColor: string;
  onSelect:   () => void;
}) {
  return (
    <button
      onClick={onSelect}
      className="flex items-center gap-5 p-5 rounded-2xl border-2 border-gray-700 hover:border-gray-500 bg-white/[0.04] transition-all active:scale-[0.98] text-left w-full group"
    >
      <div className="text-4xl shrink-0">{emoji}</div>
      <div className="flex-1">
        <div className="text-white font-bold text-base group-hover:text-orange-400 transition-colors">{title}</div>
        <div className="text-gray-400 text-sm mt-0.5">{sub}</div>
      </div>
      <ChevronRight className="w-5 h-5 text-gray-500 group-hover:text-orange-400 transition-colors shrink-0" />
    </button>
  );
}

// ── Cart Sheet — flujo multi-paso ─────────────────────────────
type OrderStep = 'cart' | 'type' | 'form' | 'payment' | 'success';
type OrderType = 'mostrador' | 'delivery';

// LOTE 314: respuesta de /api/public/delivery-quote (la carta no importa el cliente api del panel)
interface CotizacionEnvioCarta {
  modo: 'TRAMOS' | 'FIJO';
  km?: number | null;
  costo?: number | null;
  pedido_minimo?: number | null;
  fuera_de_zona?: boolean;
  estimado?: boolean;
  sin_cotizacion?: boolean;
  envio_gratis?: boolean;
  bajo_minimo?: boolean;
  falta_minimo?: number | null;
  tramo?: number | null;          // LOTE 333
  km_desde?: number | null;       // LOTE 333
  km_hasta?: number | null;       // LOTE 333
  comuna_agregada?: string | null; // LOTE 333
}
const fmtKmCarta = (km: number | null | undefined) =>
  km == null ? '' : `${(Math.round(km * 10) / 10).toLocaleString('es-CL', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} km`;

type PaymentMethod = string;   // dinámico desde Backend

const FALLBACK_PAYMENT_METHODS: Array<{ id: string; name: string }> = [
  { id: 'efectivo',      name: 'Efectivo'      },
  { id: 'debito',        name: 'Débito'        },
  { id: 'credito',       name: 'Crédito'       },
  { id: 'transferencia', name: 'Transferencia' },
];

const MP_PAY_ID = 'mercado-pago'; // LOTE MP-A
const PAYMENT_ICON: Record<string, string> = {
  efectivo:      '💵',
  'débito':      '💳',
  debito:        '💳',
  'crédito':     '💳',
  credito:       '💳',
  transferencia: '📱',
};
const PAYMENT_DESC: Record<string, string> = {
  efectivo:      'Pagas al recibir',
  'débito':      'Redcompra / Maestro',
  debito:        'Redcompra / Maestro',
  'crédito':     'Visa / Mastercard',
  credito:       'Visa / Mastercard',
  transferencia: 'Depósito / Transbank',
};

// HOTFIX 272b: normalizeWhatsAppPhone vive en components/carta/QrOrderTracking (compartido)

// ── Definidos FUERA de CartSheet para evitar que React los destruya
// en cada re-render, causando pérdida de foco en inputs ─────────────
// HOTFIX #240 — Sheet delimitado al VIEWPORT real (segundo reo del
// containing block de #239): el div raíz de la carta lleva .bw-reveal y
// computa transform ≠ none → TODO position:fixed dentro de él (incluido
// este sheet "Tu pedido") quedaba anclado al FINAL del documento con la
// lista congelada detrás. Cura idéntica a #239: montar vía createPortal
// a document.body (fuera de todo ancestro con transform) → fixed vuelve
// a referirse al viewport real. El panel queda bottom-sheet en móvil y
// modal centrado en desktop; overlay oscuro fijo al viewport con cierre
// por click intacto (mismo handler onClose). CERO cambios de lógica de
// pedido: solo la jaula y la posición. Los pasos internos (carrito,
// entrega, datos, pago, éxito) heredan del padre — sin fixed propio, se
// corrigen solos al liberar esta jaula.
// LOTE-UX1-CARTA (#1): alto y borde superior del viewport VISUAL (con el teclado abierto el layout viewport de iOS no se achica).
// CARTA-NOTA: la nota de un producto se muestra con su boton Guardar; los demas campos, al centro como siempre.
function mostrarCampo(campo: HTMLElement, behavior?: ScrollBehavior) {
  const nota = campo.closest('[data-testid="nota-editor"]');
  (nota ?? campo).scrollIntoView({ block: nota ? 'end' : 'center', behavior });
}
function useViewportVisual() {
  const leer = () => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    return { h: vv?.height ?? (typeof window !== 'undefined' ? window.innerHeight : 0), top: vv?.offsetTop ?? 0 };
  };
  const [v, setV] = useState(leer);
  useEffect(() => {
    const vv = window.visualViewport;
    const alMover = () => setV(leer());
    const alCambiar = () => {
      setV(leer());
      // el campo enfocado vuelve a quedar a la vista cuando el teclado cambia el alto visible (solo en resize: en scroll seria un bucle)
      const a = document.activeElement as HTMLElement | null;
      if (a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && a.closest('[data-bw-sheet]')) window.setTimeout(() => mostrarCampo(a), 50);
    };
    vv?.addEventListener('resize', alCambiar);
    vv?.addEventListener('scroll', alMover);
    window.addEventListener('resize', alCambiar);
    return () => { vv?.removeEventListener('resize', alCambiar); vv?.removeEventListener('scroll', alMover); window.removeEventListener('resize', alCambiar); };
  }, []);
  return v;
}

function SheetWrap({
  children,
  onClose,
  noOverlayClose = false,
}: {
  children:       React.ReactNode;
  onClose:        () => void;
  noOverlayClose?: boolean;
}) {
  const vis = useViewportVisual();
  // LOTE-UX1-CARTA (#1): al enfocar un campo se centra en la zona con scroll (el pie fijo "Ir a pagar" ya no lo tapa)
  const alEnfocar = (e: React.FocusEvent<HTMLDivElement>) => {
    const t = e.target as HTMLElement;
    if (t.tagName !== 'INPUT' && t.tagName !== 'TEXTAREA') return;
    window.setTimeout(() => mostrarCampo(t, 'smooth'), 300);
  };
  return createPortal(
    <>
      <style>{`
        @keyframes bwSheetIn { from { opacity: 0; transform: translateY(24px); } to { opacity: 1; transform: translateY(0); } }
        .bw-sheet-in { animation: bwSheetIn 0.3s ease-out; }
        .bw-sheet-safe { padding-bottom: env(safe-area-inset-bottom); }
        @media (min-width: 768px) { .bw-sheet-safe { padding-bottom: 0; } }
      `}</style>
      <div
        className="fixed inset-x-0 z-50 flex items-end md:items-center justify-center"
        style={{ backgroundColor: 'rgba(0,0,0,0.85)', top: vis.top, height: vis.h }}
        onClick={noOverlayClose ? undefined : onClose}
      >
        <div
          data-bw-sheet
          className="bw-sheet-in bw-sheet-safe rounded-t-3xl md:rounded-3xl w-full max-w-xl flex flex-col overflow-hidden"
          style={{ backgroundColor: '#0d0d14', border: '1px solid rgba(255,255,255,0.07)', borderBottom: 'none', maxHeight: Math.round(vis.h * 0.92) }}
          onClick={e => e.stopPropagation()}
          onFocus={alEnfocar}
        >
          {children}
        </div>
      </div>
    </>,
    document.body
  );
}

// HOTFIX-CARTA-VENTANA: ventana del detalle de producto. Va por portal a document.body (misma cura de #239/#240: dentro del div raíz
// con transform el fixed se anclaba al documento y se abría lejos de la pantalla), con alto máximo y scroll propio, y el fondo quieto.
function VentanaProducto({ titulo, onClose, pie, children }: { titulo: string; onClose: () => void; pie: React.ReactNode; children: React.ReactNode }) {
  const vis = useViewportVisual();
  const cerrar = useRef(onClose);
  cerrar.current = onClose;
  useEffect(() => {
    const raiz = document.documentElement;
    const antes = { overflow: raiz.style.overflow, paddingRight: raiz.style.paddingRight };
    const barra = window.innerWidth - raiz.clientWidth; // en computador la barra de scroll desaparece: se compensa para que la carta no salte
    raiz.style.overflow = 'hidden';
    if (barra > 0) raiz.style.paddingRight = `${barra}px`;
    const alTeclear = (e: KeyboardEvent) => { if (e.key === 'Escape') cerrar.current(); };
    window.addEventListener('keydown', alTeclear);
    return () => {
      raiz.style.overflow = antes.overflow;
      raiz.style.paddingRight = antes.paddingRight;
      window.removeEventListener('keydown', alTeclear);
    };
  }, []);
  return createPortal(
    <div
      data-testid="carta-ventana-fondo"
      className="fixed inset-x-0 z-[100] bg-black/60 backdrop-blur-sm flex items-end md:items-center justify-center overscroll-contain"
      style={{ top: vis.top, height: vis.h }}
      onClick={onClose}
    >
      <div
        data-bw-sheet
        data-testid="carta-ventana"
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        className="relative bg-white rounded-t-3xl md:rounded-3xl shadow-2xl w-full max-w-lg mx-auto overflow-hidden safe-area-bottom flex flex-col"
        style={{ maxHeight: Math.round(vis.h * 0.92) }}
        onClick={e => e.stopPropagation()}
      >
        <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain">{children}</div>
        {pie}
        {/* Botón cerrar flotante: fuera de la zona con scroll, siempre a la vista */}
        <button
          type="button"
          aria-label="Cerrar"
          onClick={onClose}
          className="absolute top-4 right-4 bg-black/50 backdrop-blur-sm text-white rounded-full w-11 h-11 flex items-center justify-center hover:bg-black/70 transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>
    </div>,
    document.body
  );
}

function SheetTopBar({
  title,
  onClose,
  onBack,
}: {
  title:    React.ReactNode;
  onClose:  () => void;
  onBack?:  () => void;
}) {
  return (
    <div className="flex items-center justify-between px-5 pt-5 pb-3 shrink-0" style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
      <div className="flex items-center gap-2">
        {onBack && (
          <button onClick={onBack} className="text-zinc-400 hover:text-white transition-colors">
            <ChevronLeft className="w-5 h-5" />
          </button>
        )}
        <h2 className="font-bold text-white text-lg">{title}</h2>
      </div>
      <button
        onClick={onClose}
        className="text-zinc-500 hover:text-white transition-colors p-1.5 rounded-lg"
        style={{ backgroundColor: 'rgba(255,255,255,0.06)' }}
      >
        <X className="w-4 h-4" />
      </button>
    </div>
  );
}

// ── CartaHero ────────────────────────────────────────────────────────────
function CartaHero({
  name,
  tagline,
  logo,
  themeColor,
  isOpen,
  nextChange,
  tableNumber,
  bannerUrl,
  logoVariants,
  bannerVariants,
}: {
  name:        string;
  tagline:     string | null;
  logo:        string | null;
  themeColor:  string;
  isOpen:      boolean | null;
  nextChange:  string;
  tableNumber: string | null;
  bannerUrl?:  string | null;
  logoVariants?:   ImageVariants; // LOTE-UX1-IMG
  bannerVariants?: ImageVariants;
}) {
  const [logoError, setLogoError] = useState(false);
  // LOTE-UX1-IMG: el banner pasa de background-image a <img> object-cover (mismo encuadre: cover + centro) para usar srcset.
  // Si el original del banner también falla, el bloque queda como quedaba antes con una URL rota (sin foto).
  const [bannerError, setBannerError] = useState(false);
  const banner = bannerUrl?.trim() || null;
  // Hotfix #197 — nombre limpio del sufijo técnico (strip frontal; raíz → #199)
  const cleanName   = stripTechSuffix(name);
  const displayName = cleanName || name;
  const initials    = (cleanName || name).slice(0, 2).toUpperCase();

  return (
    <div className="w-full bw-fade-in-up" style={{ position: 'relative' }}>
      {/* Hotfix #104 — keyframes CSS puros (fadeInUp + pop), único <style> del componente */}
      <style>{`
        @keyframes bwFadeInUp { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
        @keyframes bwPop { 0% { transform: scale(1.25); } 100% { transform: scale(1); } }
        .bw-fade-in-up { animation: bwFadeInUp 0.3s ease both; }
        .bw-pop { animation: bwPop 0.25s ease-out; }
        /* Hotfix #195 — micro-feedback CSS (sin librerías): press del botón + y pulso del badge del carrito */
        @keyframes bwPress { 0% { transform: scale(1); } 40% { transform: scale(0.86); } 100% { transform: scale(1); } }
        .bw-press:active { animation: bwPress 0.18s ease-out; }
        @keyframes bwBadgePulse {
          0%   { transform: scale(1);    box-shadow: 0 0 0 0 rgba(0,0,0,0.35); }
          60%  { transform: scale(1.22); box-shadow: 0 0 0 6px rgba(0,0,0,0); }
          100% { transform: scale(1);    box-shadow: 0 0 0 0 rgba(0,0,0,0); }
        }
        .bw-badge-pulse { animation: bwBadgePulse 0.45s ease-out; }
        /* Hotfix #195 — tarjeta de ítem mobile-first: foto superior full-width (390px primero),
           thumbnail redondeado a la izquierda desde sm (desktop) */
        .bw-item-thumb { width: 100%; height: 132px; }
        @media (min-width: 640px) {
          .bw-item-thumb { width: 100px; height: auto; align-self: stretch; min-height: 110px; border-radius: 0; }
        }
        /* Hotfix #197/#206 — reveal AUTOMÁTICO por animación CSS (bwRevealSafe): el contenido
           se revela solo, sin depender del IntersectionObserver (pantalla negra móvil #205/#206) */
        @media (prefers-reduced-motion: no-preference) {
          /* HOTFIX-CARTA-VENTANA: sin forwards y con transform none al terminar; si queda un transform, todo position:fixed de adentro se ancla al documento */
          .bw-reveal { animation: bwRevealSafe 0.45s ease; }
          .bw-reveal.bw-revealed { opacity: 1; transform: none; }
          @keyframes bwRevealSafe {
            from { opacity: 0; transform: translateY(10px); }
            to { opacity: 1; transform: none; }
          }
        }
        /* Hotfix #206 — respaldo seguro: reduced-motion = contenido visible estático */
        @media (prefers-reduced-motion: reduce) {
          .bw-reveal { opacity: 1; transform: none; }
        }
      `}</style>
      {/* Gradiente hero / Banner — cinematográfico (Amend #197: banner inmersivo — la foto protagonista) */}
      <div
        style={{
          width: '100%',
          position: 'relative',
          overflow: 'hidden',
          backgroundImage: bannerUrl
            ? undefined
            : `linear-gradient(135deg, ${themeColor}dd 0%, ${darkenColor(themeColor, 30)} 100%)`,
        }}
        className="h-[40vh] min-h-[220px] md:h-[360px]" /* HOTFIX 308: portada 40 % del alto en móvil */
      >
        {banner && !bannerError && (
          <FotoCarta
            src={banner}
            variants={bannerVariants}
            sizes="100vw"
            alt=""
            width={1080}
            height={608}
            prioritaria
            className="absolute inset-0 w-full h-full object-cover object-center"
            onFail={() => setBannerError(true)}
          />
        )}
        {/* Overlay degradado 2 stops cuando hay banner — legibilidad garantizada (Amend #197: recalibrado a la nueva altura, zona oscura baja antes) */}
        {bannerUrl && <div className="absolute inset-0" style={{ background: `linear-gradient(180deg, transparent 0%, ${themeColor}22 42%, #09090b 96%)` }} />}
        <div style={{
          position: 'absolute',
          top: '-20px',
          right: '-20px',
          width: '160px',
          height: '160px',
          borderRadius: '50%',
          backgroundColor: themeColor,
          filter: 'blur(60px)',
          opacity: 0.25,
        }} />
      </div>
      <div className="py-6 px-6 relative z-10" style={{ marginTop: bannerUrl ? '-60px' : '-48px', position: 'relative' }}>
        {tableNumber && (
          <div
            className="flex items-center justify-center gap-2 mb-3 py-1.5 px-3 rounded-xl text-xs font-semibold bg-white/10 backdrop-blur border border-white/20 text-white/90"
          >
            🧉 Mesa {tableNumber}
          </div>
        )}
        <div className="flex items-center gap-4">
        {logo && !logoError
          ? <FotoCarta src={logo} variants={logoVariants} sizes="80px" alt={name} width={80} height={80} prioritaria className="w-20 h-20 rounded-full object-contain shrink-0 shadow-xl" style={{ backgroundColor: '#18181b', border: '3px solid #ffffff', boxShadow: `0 0 0 2px ${themeColor}, 0 8px 24px rgba(0,0,0,0.35)` }} onFail={() => setLogoError(true)} />
          : <div
              className="w-20 h-20 rounded-full flex items-center justify-center shrink-0 font-black text-white text-2xl shadow-xl"
              style={{ background: `linear-gradient(135deg, ${themeColor}, ${darkenColor(themeColor, 40)})`, border: '3px solid #ffffff', boxShadow: `0 0 0 2px ${themeColor}, 0 8px 24px rgba(0,0,0,0.35)` }}
            >{initials}</div>
        }
        <div className="flex-1 min-w-0">
          <h1 className="text-2xl md:text-3xl font-extrabold tracking-tight text-white leading-tight truncate" style={{ textShadow: '0 2px 8px rgba(0,0,0,0.6)' }}>{displayName}</h1>
          {tagline && <span className="inline-block text-sm text-white/90 font-medium mt-1.5 px-3 py-1 rounded-full bg-white/10 backdrop-blur border border-white/20" style={{ textShadow: '0 1px 3px rgba(0,0,0,0.5)' }}>{tagline}</span>}
          {/* HOTFIX 308: el cerrado se avisa una sola vez (barra fija arriba); aquí solo "Abierto ahora" */}
          {isOpen === true && (
            <div
              className="inline-flex items-center gap-1.5 mt-2 py-1 px-2.5 rounded-full text-[11px] font-semibold"
              style={{ backgroundColor: 'rgba(0,0,0,0.45)', border: '1px solid rgba(255,255,255,0.2)', backdropFilter: 'blur(4px)' }}
              title={nextChange || undefined}
            >
              <span className="w-1.5 h-1.5 rounded-full animate-pulse" style={{ backgroundColor: '#22c55e' }} />
              <span className="text-white">Abierto ahora</span>
            </div>
          )}
        </div>
      </div>
      </div>
    </div>
  );
}

// ── CartaNavbar ─────────────────────────────────────────────────────────
function CartaNavbar({
  searchQuery,
  onSearchChange,
  themeColor: _themeColor,
}: {
  searchQuery:    string;
  onSearchChange: (v: string) => void;
  categories:     Category[];
  activeTab:      string;
  onTabChange:    (id: string) => void;
  themeColor:     string;
}) {
  return (
    <div className="px-6 pb-3 w-full">
      {/* Buscador */}
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500 pointer-events-none" />
        <input
          type="text"
          value={searchQuery}
          onChange={e => onSearchChange(e.target.value)}
          placeholder="Buscar en el menú..."
          className="w-full rounded-xl pl-9 pr-10 py-2 text-sm bg-white/90 border border-gray-200 text-gray-900 placeholder:text-gray-400 focus:outline-none transition-all"
          onFocus={e => { e.target.style.borderColor = _themeColor; e.target.style.boxShadow = `0 0 0 3px ${_themeColor}22`; }}
          onBlur={e => { e.target.style.borderColor = '#e5e7eb'; e.target.style.boxShadow = 'none'; }}
        />
        {searchQuery && (
          <button
            onClick={() => onSearchChange('')}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-zinc-500 hover:text-gray-700"
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}

// ── HOTFIX #239 — Barra flotante "Ver pedido" full-width, SIEMPRE visible ──
// Causa raíz de la barra previa (#194): el div raíz de la carta lleva .bw-reveal
// y, tras el reveal (#197 + red de seguridad #206), computa
// transform: translateY(0) ≠ none → se vuelve containing block de los
// position:fixed → la barra quedaba anclada al FINAL del documento (invisible
// con cartas de 100+ productos). Fix 100% aditivo: esta barra se monta vía
// portal en document.body (fuera de todo ancestro con transform) → fixed
// vuelve a referirse al viewport → siempre visible. Reutiliza SIN recalcular:
// el handler setShowCart del botón previo, totalCartQty/totalCartAmt, fmtCLP,
// themeColor/darkenColor (tokens previos) y .safe-area-bottom (index.css).
function CartaFloatingBar({
  count,
  total,
  themeColor,
  onClick,
}: {
  count:      number;
  total:      number;
  themeColor: string;
  onClick:    () => void;
}) {
  // Pulso breve (1.5 s) cuando el contador INCREMENTA — state efímero con
  // timeout; compara el count previo con el actual y limpia al desmontar.
  const [pulse, setPulse] = useState(false);
  const prevCount = useRef(count);
  useEffect(() => {
    let t = 0;
    if (count > prevCount.current) {
      setPulse(true);
      t = window.setTimeout(() => setPulse(false), 1500);
    }
    prevCount.current = count;
    return () => window.clearTimeout(t);
  }, [count]);

  if (count === 0) return null;

  return createPortal(
    <>
      <style>{`
        @keyframes bwFloatIn { from { opacity: 0; transform: translateY(100%); } to { opacity: 1; transform: translateY(0); } }
        .bw-float-in { animation: bwFloatIn 0.3s ease-out; }
        @keyframes bwBarPulse { 0%, 100% { transform: scale(1); } 50% { transform: scale(1.06); } }
        .bw-bar-pulse { animation: bwBarPulse 0.75s ease-in-out 2; }
      `}</style>
      <div
        className="lg:hidden fixed bottom-0 inset-x-0 z-[60] bw-float-in safe-area-bottom"
        style={{
          background: `linear-gradient(135deg, ${themeColor}, ${darkenColor(themeColor, 40)})`,
          boxShadow: '0 -4px 20px rgba(0,0,0,0.18)',
        }}
      >
        <button
          onClick={onClick}
          className="w-full flex items-center justify-between gap-3 px-5 py-4 active:scale-[0.99] transition-transform"
          aria-label="Ver pedido"
        >
          <span className="flex items-center gap-2.5 min-w-0">
            <span
              key={count}
              className={`bw-pop bw-badge-pulse bw-cart-badge w-7 h-7 rounded-full flex items-center justify-center text-sm font-black shrink-0 ${pulse ? 'bw-bar-pulse' : ''}`}
              style={{ backgroundColor: 'rgba(0,0,0,0.25)' }}
            >
              <ShoppingCart className="w-4 h-4" />
            </span>
            {/* HOTFIX 308: "Ver pedido · N ítems · $X" (el número va en el texto; el ícono conserva el pulso) */}
            <span className="font-bold truncate">Ver pedido · {count} {count === 1 ? 'ítem' : 'ítems'}</span>
          </span>
          <span className="font-black shrink-0">· {fmtCLP(total)}</span>
        </button>
      </div>
    </>,
    document.body
  );
}

/** Precio de una unidad con sus opciones pagadas. Solo para mostrar: el total lo calcula el servidor. */
const precioConOpciones = (i: CartItem) => i.product.price + (i.modifiers ?? []).reduce((s, m) => s + m.priceAdjustment, 0);

function CartSheet({
  cart,
  tableNumber,
  tenantSlug,
  themeColor,
  paymentMethods,
  paymentMethodsRetiro,
  paymentMethodsDelivery,
  mercadoPago,
  whatsapp,
  couponsEnabled,
  onClose,
  onUpdate,
  onOrderSuccess,
  notas = null,
  tableId = null,
  orderingBlocked = null,
}: {
  cart:             CartItem[];
  tableNumber:      string | null;
  tableId?:         string | null;   // HOTFIX 304 (B5-10): mesa del QR por id
  orderingBlocked?: string | null;   // HOTFIX 304 (B5-05/06): mensaje si el local no recibe pedidos (cerrado o cuenta inactiva)
  tenantSlug:       string | null;
  themeColor:       string;
  paymentMethods:   Array<{ id: string; name: string }>;
  paymentMethodsRetiro?:    Array<{ id: string; name: string }>;
  paymentMethodsDelivery?:  Array<{ id: string; name: string }>;
  mercadoPago?:             { connected: boolean }; // LOTE MP-A
  whatsapp?:        string | null;
  couponsEnabled?:  boolean; // LOTE 308b (CUP-9)
  onClose:          () => void;
  onUpdate:         (productId: string, delta: number) => void;
  onOrderSuccess:   () => void;
  notas?:           { onDelta: (k: number, delta: number) => void; onNota: (k: number, texto: string) => void; fono: string | null } | null; // CARTA-NOTA: solo carta nueva
}) {
  // LOTE 308b (CUP-9): cupon validado por el servidor; descuento y total vienen de su respuesta
  const [couponInput,   setCouponInput]   = useState('');
  const [couponApplied, setCouponApplied] = useState<{ code: string; discount: number; total: number } | null>(null);
  const [couponError,   setCouponError]   = useState<string | null>(null);
  const [couponLoading, setCouponLoading] = useState(false);
  const [step,          setStep]          = useState<OrderStep>('cart');
  const [fase,          setFase]          = useState<QrOrderPhase>('PENDING'); // LOTE-UX1-CARTA (#5): estado vivo para el encabezado
  const alCambiarFase = useCallback((st: QrOrderPhase) => setFase(st), []);
  const [orderType,     setOrderType]     = useState<OrderType | null>(null);
  // ── HOTFIX #241/#242 — "Servir en mi mesa" ──
  // Intención separada de "Retiro en mostrador". HOTFIX #242 (modelo
  // McDonald's): la opción SOLO existe con QR por mesa (?mesa=N) — el número
  // lo pone el QR físico pegado en la mesa, no el cliente (error-proof). El
  // input manual de #241 fue ELIMINADO (riesgo de mesa equivocada/ocupada).
  // orderType se mantiene 'mostrador' en el POST (decisión semántica del
  // Comandante): 'mostrador' + tableNumber presente = servir en mesa. PROHIBIDO
  // inventar un tercer valor del enum OrderType (solo 'mostrador'|'delivery').
  const [serveAtTable,  setServeAtTable]  = useState(false);
  const [submitting,    setSubmitting]    = useState(false);
  const [orderNumber,   setOrderNumber]   = useState<string | null>(null);
  const [orderId,       setOrderId]       = useState<string | null>(null);
  const [submitError,   setSubmitError]   = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', phone: '', address: '', city: '', comment: '', email: '' });
  // Hotfix #88: opt-in de marketing — DESMARCADO por defecto
  const [marketingOptIn, setMarketingOptIn] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod | null>(null);
  const [cashAmount,    setCashAmount]    = useState('');

  // HOTFIX 248 T2 — lista activa de medios de pago según el canal (retiro/delivery).
  // Semántica del backend: array vacío/ausente = TODOS los medios activos.
  const baseChannelMethods: Array<{ id: string; name: string }> =
    orderType === 'delivery'
      ? (paymentMethodsDelivery && paymentMethodsDelivery.length > 0 ? paymentMethodsDelivery : paymentMethods ?? FALLBACK_PAYMENT_METHODS)
      : (paymentMethodsRetiro && paymentMethodsRetiro.length > 0 ? paymentMethodsRetiro : paymentMethods ?? FALLBACK_PAYMENT_METHODS);
  // LOTE MP-A: boton propio solo si el local esta conectado; el id MP_PAY_ID viaja como el nombre del medio
  const channelPaymentMethods = mercadoPago?.connected ? [{ id: MP_PAY_ID, name: 'Mercado Pago' }, ...baseChannelMethods] : baseChannelMethods;
  // HOTFIX 304 (B5-04): Efectivo se reconoce por el nombre del medio (los medios reales tienen id UUID, no 'efectivo')
  const isCashSelected = paymentMethod !== null
    && isCashMethodName(channelPaymentMethods.find(m => m.id === paymentMethod)?.name ?? paymentMethod);

  // Reset del método seleccionado al cambiar de canal si ya no está disponible
  useEffect(() => {
    if (paymentMethod !== null && !channelPaymentMethods.some(m => m.id === paymentMethod)) {
      setPaymentMethod(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [orderType]);

  const stepNumber: Record<OrderStep, number> = { cart: 1, type: 2, form: 3, payment: 4, success: 5 };
  const sn = stepNumber[step];

  // HOTFIX #233 (F3) — total de display con el delta de modifiers (solo
  // display; el precio de verdad lo recalcula el servidor BD-manda)
  const itemUnitPrice = (i: CartItem) =>
    i.product.price + (i.modifiers ?? []).reduce((s, m) => s + m.priceAdjustment, 0);
  const total    = cart.reduce((s, i) => s + itemUnitPrice(i) * i.quantity, 0);
  const totalQty = cart.reduce((s, i) => s + i.quantity, 0);

  // LOTE 308b (CUP-9): si el carrito cambia, el descuento se vuelve a pedir
  const cartKey = cart.map(i => `${i.product.id}:${i.quantity}:${(i.modifiers ?? []).map(m => m.optionId).join(',')}`).join('|');
  useEffect(() => { setCouponApplied(null); }, [cartKey]);

  // LOTE 314: cotizacion de envio por tramos (solo informativa: el servidor recalcula al crear el pedido).
  // Local en modo FIJO -> { modo: 'FIJO' } y la carta sigue como hoy.
  const [envio, setEnvio] = useState<CotizacionEnvioCarta | null>(null);
  const [envioLoading, setEnvioLoading] = useState(false);
  const [envioEsTramos, setEnvioEsTramos] = useState(false);
  const subtotalEnvio = couponApplied ? couponApplied.total : total;
  // LOTE 333: autocompletado (Places New, solo con clave de navegador) y cotizacion inmediata al elegir o salir del campo
  const [placesCfg, setPlacesCfg] = useState<AddressPlacesConfig | null>(null);
  useEffect(() => {
    if (orderType !== 'delivery' || placesCfg) return;
    fetch(`/api/public/places-config?tenantSlug=${encodeURIComponent(tenantSlug ?? '')}`)
      .then(r => (r.ok ? r.json() : null)).then(j => setPlacesCfg(j?.success ? j.data : { key: null, lat: null, lng: null, comuna: null }))
      .catch(() => setPlacesCfg({ key: null, lat: null, lng: null, comuna: null }));
  }, [orderType, placesCfg, tenantSlug]);
  const [envioYa, setEnvioYa] = useState(0);
  const envioYaVisto = useRef(0);
  useEffect(() => {
    if (orderType !== 'delivery' || form.address.trim().length < 6) { setEnvio(null); setEnvioLoading(false); return; }
    let vivo = true;
    setEnvioLoading(true);
    const inmediata = envioYa !== envioYaVisto.current;
    envioYaVisto.current = envioYa;
    const t = setTimeout(async () => {
      try {
        const res = await fetch('/api/public/delivery-quote', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ tenantSlug, address: form.address.trim(), city: form.city.trim() || null, subtotal: Math.round(subtotalEnvio) }),
        });
        const json = await res.json();
        if (vivo) setEnvio(res.ok && json.success ? (json.data as CotizacionEnvioCarta) : null);
        if (vivo && res.ok && json?.data?.modo === 'TRAMOS') setEnvioEsTramos(true);
      } catch {
        if (vivo) setEnvio(null);
      } finally {
        if (vivo) setEnvioLoading(false);
      }
    }, inmediata ? 0 : 700);
    return () => { vivo = false; clearTimeout(t); };
  }, [orderType, form.address, form.city, subtotalEnvio, tenantSlug, envioYa]);
  const cotizarYa = () => setEnvioYa(n => n + 1);
  const envioTramos = orderType === 'delivery' && envio?.modo === 'TRAMOS' && !envio.sin_cotizacion ? envio : null;
  // LOTE 333: modo FIJO: el costo fijo del local se muestra (lo confirma el local al aceptar; no se suma al pago en linea)
  const envioFijoCarta = orderType === 'delivery' && envio?.modo === 'FIJO' && envio.costo != null ? Number(envio.costo) : null;
  const envioTextoCarta = envioTramos ? textoCotizacion(envioTramos as any) : null;
  const envioBloquea = !!envioTramos && (envioTramos.fuera_de_zona === true || envioTramos.bajo_minimo === true);
  const envioCosto = envioTramos && !envioBloquea ? Number(envioTramos.costo ?? 0) : 0;

  const applyCoupon = async () => {
    const code = couponInput.trim();
    if (!code) return;
    setCouponLoading(true);
    setCouponError(null);
    try {
      const res = await fetch('/api/public/coupon', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          tenantSlug,
          code,
          items: cart.map(i => ({
            productId: i.product.id,
            quantity:  i.quantity,
            modifiers: (i.modifiers ?? []).map(m => ({ optionId: m.optionId })),
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) { setCouponApplied(null); setCouponError(json.error ?? 'No se pudo validar el cupón'); return; }
      if (!json.data?.valid) { setCouponApplied(null); setCouponError(json.data?.reason ?? 'Este cupón no se puede usar'); return; }
      setCouponApplied({ code: json.data.code, discount: Number(json.data.discount), total: Number(json.data.total) });
    } catch {
      setCouponError('No se pudo validar el cupón. Revisa tu conexión.');
    } finally {
      setCouponLoading(false);
    }
  };

  // HOTFIX 250 T2 (F4) - mensaje prearmado para el botón "Pedir por WhatsApp".
  // Usa EXCLUSIVAMENTE estados capturados (cart/tableNumber/form/paymentMethod).
  // Omisión declarada: restaurantName no está en la firma del spec ni accesible
  // aquí (vive en cartaSettings del componente padre) → saludo genérico "Hola!".
  // Truncamiento: >20 ítems → primeros 20 + línea "... y {N} ítems más".
  function buildWhatsAppOrderMessage(): string {
    const lines: string[] = ['Hola! Quiero hacer un pedido:'];
    const visibles = notas ? cart.filter((i, k) => k < 20 || i.notes) : cart.slice(0, 20); // CARTA-NOTA: una nota nunca queda fuera del mensaje
    for (const i of visibles) {
      lines.push(`${i.quantity}x ${i.product.name} — ${fmtCLP(itemUnitPrice(i) * i.quantity)}`);
      for (const m of i.modifiers ?? []) lines.push(`  ${m.name}`);
      if (i.notes) lines.push(`  Nota: ${i.notes}`);
    }
    if (cart.length > visibles.length) {
      lines.push(`... y ${cart.length - visibles.length} ítems más (total referencial ${fmtCLP(total)})`);
    }
    if (serveAtTable && tableNumber) lines.push(`Servir en mi mesa ${tableNumber}`);
    else if (orderType === 'delivery') lines.push('Delivery');
    else lines.push('Retiro en tienda');
    if (orderType === 'delivery' && form.address.trim()) lines.push(`Dirección: ${form.address.trim()}`);
    if (form.name.trim())  lines.push(`Nombre: ${form.name.trim()}`);
    if (form.phone.trim()) lines.push(`Tel: ${form.phone.trim()}`);
    const paymentMethodName = channelPaymentMethods.find(m => m.id === paymentMethod)?.name;
    if (paymentMethodName) lines.push(`Pago: ${paymentMethodName}`);
    lines.push(`Total referencial: ${fmtCLP(total)}`);
    return lines.join('\n');
  }

  const setField = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    setForm(f => ({ ...f, [k]: e.target.value }));
    setErrors(err => ({ ...err, [k]: '' }));
  };

  const validate = () => {
    const e: Record<string, string> = {};
    if (!form.name.trim())  e.name  = 'El nombre es obligatorio';
    const digits = form.phone.replace(/\D/g, '');
    if (!digits)             e.phone = 'El teléfono es obligatorio';
    else if (digits.length < 8) e.phone = 'Mínimo 8 dígitos';
    if (orderType === 'delivery' && !form.address.trim()) e.address = 'La dirección es obligatoria';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch('/api/public/orders', {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          // HOTFIX #241/#242 — la mesa que viaja al POST: SOLO la fija del QR
          // por mesa (?mesa=N). El input manual de #241 fue eliminado; el QR
          // general (mostrador/delivery) NO envía mesa. 'mostrador' +
          // tableNumber presente = servir en mesa.
          tableNumber:     tableNumber ?? null,
          ...(tableId ? { tableId } : {}), // HOTFIX 304 (B5-10): el backend toma número y salón de la mesa
          tenantSlug:      tenantSlug  ?? null,
          orderType:       orderType,
          customerName:    form.name.trim(),
          customerPhone:   form.phone.trim(),
          customerAddress: orderType === 'delivery' ? form.address.trim() : null,
          customerCity:    orderType === 'delivery' ? form.city.trim() || null : null,
          customerEmail:   form.email.trim() || null,
          marketingOptIn:  marketingOptIn,
          deliveryFee:     0,
          notes:           form.comment.trim() || null,
          paymentMethod:   channelPaymentMethods.find(m => m.id === paymentMethod)?.name
                             ?? channelPaymentMethods[0]?.name
                             ?? 'efectivo',
          cashAmount:      isCashSelected && cashAmount
                             ? parseInt(cashAmount)
                             : null,
          ...(couponApplied ? { couponCode: couponApplied.code } : {}), // LOTE 308b (CUP-9)
          items: cart.map(i => ({
            productId: i.product.id,
            name:      i.product.name,
            price:     itemUnitPrice(i), // con delta; el servidor recalcula y manda
            quantity:  i.quantity,
            // HOTFIX #233 (F3) — SOLO si el ítem tiene modifiers (payload
            // retrocompatible: producto sin grupos = ítem IGUAL al de hoy)
            ...(i.modifiers && i.modifiers.length > 0
              ? { modifiers: i.modifiers.map(m => ({ groupId: m.groupId, optionId: m.optionId })) }
              : {}),
            ...(i.notes ? { notes: i.notes } : {}),
          })),
        }),
      });
      const json = await res.json();
      if (json.success) {
        setOrderNumber(json.orderNumber);
        setOrderId(json.orderId ?? null);
        if (json.orderId) saveActiveQrOrder(tenantSlug, json.orderId, json.orderNumber ?? null); // HOTFIX 272b — barra fija del menú
        setStep('success');
        onOrderSuccess();
      } else {
        setSubmitError(json.error ?? 'No se pudo enviar el pedido. Intenta nuevamente.');
        if (json.envio && (json.code === 'DELIVERY_OUT_OF_ZONE' || json.code === 'DELIVERY_MIN_ORDER')) setEnvio(json.envio); // LOTE 314
      }
    } catch {
      setSubmitError('No se pudo enviar el pedido. Verifica tu conexión e intenta nuevamente.');
    } finally { setSubmitting(false); }
  };

  // ── PASO 4: ÉXITO ─────────────────────────────────────────────
  if (step === 'success') {
    return (
      <SheetWrap onClose={onClose} noOverlayClose>
        <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
          {/* LOTE-UX1-CARTA (#5): el encabezado sigue el estado vivo del pedido (enviado, falta pagar, aceptado, listo, entregado, rechazado) */}
          <EncabezadoSeguimiento st={fase} isDel={orderType === 'delivery'} mesa={serveAtTable ? tableNumber : null} />

          {/* HOTFIX 272/272b — Seguimiento del pedido (componente compartido con la ruta /carta/:slug/pedido/:id) */}
          {orderId && (
            <QrOrderTracking
              orderId={orderId}
              tenantSlug={tenantSlug}
              themeColor={themeColor}
              fallbackWhatsapp={whatsapp}
              fallbackOrderType={orderType === 'delivery' ? 'delivery' : 'pickup'}
              fallbackTotal={total}
              fallbackCode={orderNumber}
              tableNumber={tableNumber}
              className="mb-4 fade-up fade-up-2"
              onPhase={alCambiarFase}
            />
          )}
          {/* (Hotfix #194: número de pedido y mesa ahora viven en el bloque de seguimiento vivo) */}
          <button
            onClick={onClose}
            className="w-full py-4 text-white rounded-2xl font-bold transition-all active:scale-[0.98] fade-up fade-up-3"
            style={{ background: themeColor, boxShadow: `0 8px 24px ${themeColor}40` }}
          >
            Hacer otro pedido
          </button>
        </div>
      </SheetWrap>
    );
  }

  // ── PASO 4: MÉTODO DE PAGO ───────────────────────────────────
  if (step === 'payment') {
    const cashNum    = parseInt(cashAmount) || 0;
    // HOTFIX-UX1-2: en delivery el total visible es productos (con cupon) + envio, igual que la orden y Mercado Pago.
    // FIJO usa el costo fijo del local (lo confirma al aceptar); TRAMOS el cotizado por el servidor. Sin costo conocido queda null.
    const productosNeto  = couponApplied ? couponApplied.total : total;
    const envioDelivery: number | null = orderType !== 'delivery' ? null
      : envioTramos && !envioBloquea ? (envioTramos.envio_gratis ? 0 : envioCosto)
      : envioFijoCarta;
    const totalDelivery  = envioDelivery != null ? productosNeto + envioDelivery : null;
    const payTotal   = totalDelivery ?? total + envioCosto; // LOTE 314: con tramos el envio cotizado ya se suma (FIJO: envioCosto = 0). Retiro y mesa sin cambio
    const change     = cashNum - payTotal;
    const canConfirm = paymentMethod !== null && !orderingBlocked && !envioBloquea &&
                       (!isCashSelected || cashAmount.trim() !== '');

    const colorActiveMap: Record<PaymentMethod, string> = {
      efectivo:      'border-green-500 bg-green-500/10',
      debito:        'border-blue-500 bg-blue-500/10',
      credito:       'border-purple-500 bg-purple-500/10',
      transferencia: 'border-orange-500 bg-orange-500/10',
    };

    // Montos sugeridos para efectivo (únicos, hasta 4)
    const suggestedAmounts = [
      payTotal,
      Math.ceil(payTotal / 1000)  * 1000,
      Math.ceil(payTotal / 5000)  * 5000,
      Math.ceil(payTotal / 10000) * 10000,
    ].filter((v, i, a) => a.indexOf(v) === i).slice(0, 4);

    const isEfectivo = isCashSelected; // HOTFIX 304 (B5-04)

    return (
      <SheetWrap onClose={onClose}>
        <SheetTopBar title="💳 Método de pago" onClose={onClose} onBack={() => setStep('form')} />

        {/* Indicador de Progreso */}
        <div className="flex items-center justify-center gap-1 py-3 px-4 text-xs font-bold" style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
          <span className={sn >= 1 ? 'text-orange-500' : 'text-gray-500'}>① Carrito</span>
          <ChevronRight className="w-3 h-3 text-gray-600" />
          <span className={sn >= 2 ? 'text-orange-500' : 'text-gray-500'}>② Entrega</span>
          <ChevronRight className="w-3 h-3 text-gray-600" />
          <span className={sn >= 3 ? 'text-orange-500' : 'text-gray-500'}>③ Datos</span>
          <ChevronRight className="w-3 h-3 text-gray-600" />
          <span className={sn >= 4 ? 'text-orange-500' : 'text-gray-500'}>④ Pago</span>
        </div>

        {/* Mini Resumen del Pedido */}
        <div
          className="px-4 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.03] transition-colors"
          style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}
          onClick={() => setStep('cart')}
        >
          <div className="flex items-center gap-2 text-sm text-gray-400">
            <ShoppingCart className="w-4 h-4" />
            <span>{cart.length} producto{cart.length !== 1 ? 's' : ''} en el carrito</span>
          </div>
          <span className="text-sm font-bold" style={{ color: themeColor }}>{fmtCLP(total)}</span>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Total */}
          {totalDelivery != null ? (
            // HOTFIX-UX1-2: desglose Productos / Envío / Total en delivery (FIJO y TRAMOS)
            <div className="bg-gray-800/60 rounded-xl p-3 space-y-1.5 text-sm" data-testid="carta-pago-desglose">
              <div className="flex justify-between">
                <span className="text-gray-400">Productos</span>
                <span className="text-white font-bold">{fmtCLP(total)}</span>
              </div>
              {couponApplied && (
                <div className="flex justify-between">
                  <span className="text-gray-400">Cupón {couponApplied.code}</span>
                  <span className="text-white font-bold">-{fmtCLP(couponApplied.discount)}</span>
                </div>
              )}
              <div className="flex justify-between" data-testid={envioTramos && !envioBloquea ? 'carta-pago-envio' : 'carta-pago-envio-fijo'}>
                <span className="text-gray-400">
                  {envioTramos && !envioBloquea
                    ? `Envío${envioTramos.km != null ? ` · ${envioTramos.estimado ? 'aprox. ' : ''}${fmtKmCarta(envioTramos.km)}` : ''}`
                    : 'Envío fijo'}
                </span>
                <span className="text-white font-bold">{envioDelivery === 0 ? 'Envío gratis' : fmtCLP(envioDelivery ?? 0)}</span>
              </div>
              <div className="flex justify-between items-baseline pt-1.5" style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }} data-testid="carta-pago-total">
                <span className="text-gray-300 font-semibold">Total a pagar</span>
                <span className="text-orange-400 font-bold text-lg">{fmtCLP(totalDelivery)}</span>
              </div>
              {!(envioTramos && !envioBloquea) && (
                <p className="text-gray-400 text-xs">El local confirma el envío al aceptar tu pedido.</p>
              )}
            </div>
          ) : (
            <>
              <div className="bg-gray-800/60 rounded-xl p-3 flex justify-between">
                <span className="text-gray-400 text-sm">Total a pagar</span>
                <span className="text-orange-400 font-bold text-lg">{fmtCLP(payTotal)}</span>
              </div>
              {/* HOTFIX 307 (B5-14): delivery sin costo conocido: el cliente sabe que el envio se suma antes de confirmar */}
              {orderType === 'delivery' && (
                <p className="text-gray-400 text-xs -mt-2">No incluye el costo de envío: el local lo confirma al aceptar tu pedido.</p>
              )}
            </>
          )}

          {/* Lista vertical de métodos */}
          <div className="flex flex-col gap-3">
            {channelPaymentMethods.map(method => {
              const isActive = paymentMethod === method.id;
              return (
                <button
                  key={method.id}
                  onClick={() => {
                    setPaymentMethod(method.id);
                    if (!isCashMethodName(method.name)) setCashAmount('');
                  }}
                  className="w-full flex items-center gap-3 p-4 border-2 rounded-xl transition-all duration-200 active:scale-[0.98]"
                  style={{
                    borderColor: isActive ? themeColor : 'rgba(255,255,255,0.1)',
                    backgroundColor: isActive ? `${themeColor}15` : 'rgba(255,255,255,0.04)',
                  }}
                >
                  <span className="text-2xl">{PAYMENT_ICON[method.name.toLowerCase()] ?? PAYMENT_ICON[method.id] ?? '💰'}</span>
                  <div className="flex-1 text-left">
                    <span className={`font-semibold text-sm ${isActive ? 'text-white' : 'text-gray-300'}`}>
                      {method.id === MP_PAY_ID ? 'Pagar con Mercado Pago' : method.name}
                    </span>
                    <p className="text-xs text-gray-500">{method.id === MP_PAY_ID ? (envioDelivery != null /* LOTE-POST-CADENA: envio ya calculado */
                      ? <span data-testid="carta-mp-total">Pagas <span className="font-bold">{fmtCLP(payTotal)}</span> {envioDelivery === 0 ? '(envío gratis)' : <>(incluye envío <span className="font-bold">{fmtCLP(envioDelivery)}</span>)</>}</span>
                      : orderType === 'delivery' ? 'El local confirma el costo de envío y luego pagas' : 'Pagas en línea antes de que preparen tu pedido') : (PAYMENT_DESC[method.name.toLowerCase()] ?? PAYMENT_DESC[method.id] ?? '')}</p>
                  </div>
                  {isActive && <CheckCircle className="w-5 h-5 shrink-0" style={{ color: themeColor }} />}
                </button>
              );
            })}
          </div>

          {/* Campo monto efectivo */}
          {isEfectivo && (
            <div className="bg-green-900/20 border border-green-700/50 rounded-2xl p-4 space-y-3">
              <label className="block text-sm font-medium text-green-300">
                💵 ¿Con cuánto pagas?
              </label>
              <div className="relative">
                <span className="absolute left-4 top-1/2 -translate-y-1/2 text-white font-bold text-lg">$</span>
                <input
                  type="number"
                  value={cashAmount}
                  onChange={e => setCashAmount(e.target.value.replace(/[^0-9]/g, ''))}
                  placeholder="20000"
                  inputMode="numeric"
                  className="w-full bg-gray-800 text-white text-lg font-bold pl-8 pr-4 py-3 rounded-xl border border-green-700 placeholder-gray-500 focus:outline-none focus:border-green-400"
                  style={{ color: '#ffffff', WebkitTextFillColor: '#ffffff', backgroundColor: '#1f2937' }}
                />
              </div>

              {/* Vuelto */}
              {cashAmount && cashNum >= payTotal && (
                <div className="flex justify-between text-sm">
                  <span className="text-gray-400">Vuelto estimado:</span>
                  <span className="text-green-400 font-semibold">{fmtCLP(change)}</span>
                </div>
              )}
              {cashAmount && cashNum < payTotal && (
                <p className="text-red-400 text-xs">⚠️ El monto es menor al total</p>
              )}

              {/* Atajos */}
              <div className="flex gap-2 flex-wrap">
                {suggestedAmounts.map(amount => (
                  <button
                    key={amount}
                    onClick={() => setCashAmount(String(amount))}
                    className={`text-xs px-3 py-1.5 rounded-full border transition-all ${
                      cashAmount === String(amount)
                        ? 'bg-green-500/20 border-green-500 text-green-300'
                        : 'border-gray-600 text-gray-400 hover:border-gray-500'
                    }`}
                  >
                    {fmtCLP(amount)}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-gray-700/50 shrink-0 space-y-2">
          {/* LOTE 308b (CUP-9): cupon del local; lo valida el servidor */}
          {couponsEnabled && (
            <div className="rounded-xl p-3 space-y-2" style={{ border: '1px solid rgba(255,255,255,0.12)' }} data-testid="carta-cupon">
              {couponApplied ? (
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm text-white">
                    Cupón <span className="font-bold">{couponApplied.code}</span>: <span className="font-bold">-{fmtCLP(couponApplied.discount)}</span>
                  </p>
                  <button
                    type="button"
                    onClick={() => { setCouponApplied(null); setCouponInput(''); setCouponError(null); }}
                    className="min-h-[44px] px-3 rounded-xl text-sm font-bold text-gray-300 border border-gray-600"
                  >
                    Quitar
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <input
                    value={couponInput}
                    onChange={e => { setCouponInput(e.target.value.toUpperCase()); setCouponError(null); }}
                    placeholder="¿Tienes un cupón?"
                    maxLength={50}
                    aria-label="Código de cupón"
                    className="flex-1 min-w-0 min-h-[44px] bg-gray-800 text-white placeholder-gray-400 rounded-xl px-3 border border-gray-700 focus:outline-none focus:border-orange-500"
                  />
                  <button
                    type="button"
                    onClick={applyCoupon}
                    disabled={!couponInput.trim() || couponLoading}
                    className="min-h-[44px] px-4 rounded-xl text-sm font-bold text-white border border-gray-500 disabled:opacity-50"
                  >
                    {couponLoading ? '...' : 'Aplicar'}
                  </button>
                </div>
              )}
              {couponError && <p role="alert" className="text-xs text-red-300">{couponError}</p>}
            </div>
          )}
          {orderingBlocked && (
            <div role="alert" className="rounded-xl px-4 py-3 text-sm font-semibold text-red-200" style={{ backgroundColor: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.35)' }}>
              {orderingBlocked}
            </div>
          )}
          {submitError && (
            <div
              className="rounded-xl px-4 py-3 text-sm text-red-300 flex items-start gap-2"
              style={{ backgroundColor: 'rgba(239,68,68,0.12)', border: '1px solid rgba(239,68,68,0.25)' }}
            >
              <span className="shrink-0">⚠️</span>
              <span>{submitError}</span>
            </div>
          )}
          {/* LOTE-UX1-CARTA (#3): el motivo va ARRIBA del boton, legible y sin taparlo; el boton deshabilitado tiene contraste */}
          {!submitting && !orderingBlocked && (() => {
            const motivo = !paymentMethod ? 'Elige un método de pago para confirmar'
              : isCashSelected && cashAmount.trim() === '' ? 'Indica con cuánto pagas para confirmar'
              : envioBloquea ? 'Revisa la dirección de envío para confirmar'
              : null;
            return motivo ? <p role="status" data-testid="carta-confirmar-motivo" className="text-center text-orange-200 text-sm font-semibold">{motivo}</p> : null;
          })()}
          <button
            onClick={handleSubmit}
            disabled={!canConfirm || submitting}
            data-testid="carta-confirmar"
            className={`w-full min-h-[44px] py-4 rounded-2xl font-extrabold text-lg tracking-wide transition-all duration-200 ${canConfirm && !submitting ? 'text-white bg-gradient-to-r from-orange-500 to-red-500 shadow-lg shadow-orange-500/30 hover:shadow-xl hover:shadow-orange-500/40 hover:scale-[1.02] active:scale-[0.98]' : 'bg-gray-700 text-gray-200 border border-gray-500 cursor-not-allowed shadow-none'}`}
          >
            {submitting ? '⏳ Enviando...' : `✅ Confirmar pedido · ${fmtCLP(totalDelivery ?? (couponApplied ? couponApplied.total : total))}`}
          </button>
          {/* HOTFIX 250 T2 (F6) - botón secundario "Pedir por WhatsApp" (outline verde) */}
          {(() => {
            const waNumber = normalizeWhatsAppPhone(whatsapp ?? '');
            if (!waNumber) return null;
            if (cart.length === 0) {
              return (
                <button
                  type="button"
                  disabled
                  className="mt-2 w-full py-3 rounded-2xl font-bold text-base flex items-center justify-center gap-2 bg-transparent border border-[#128C7E]/40 text-[#128C7E]/50 cursor-not-allowed"
                >
                  <MessageCircle className="w-5 h-5" />
                  Pedir por WhatsApp
                </button>
              );
            }
            return (
              <a
                href={`https://wa.me/${waNumber}?text=${encodeURIComponent(buildWhatsAppOrderMessage())}`}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 w-full py-3 rounded-2xl font-bold text-base flex items-center justify-center gap-2 transition-colors bg-transparent border border-[#128C7E] text-[#128C7E] hover:bg-[#128C7E]/10"
              >
                <MessageCircle className="w-5 h-5" />
                Pedir por WhatsApp
              </a>
            );
          })()}
        </div>
      </SheetWrap>
    );
  }

  // ── PASO 3: FORMULARIO ────────────────────────────────────────
  if (step === 'form') {
    const isDelivery = orderType === 'delivery';
    const inputCls = (k: string) =>
      `w-full bg-gray-800 text-white placeholder-gray-400 rounded-xl px-4 py-3 border focus:outline-none transition-colors [&:-webkit-autofill]:![box-shadow:inset_0_0_0_1000px_#1f2937] [&:-webkit-autofill]:![-webkit-text-fill-color:white] ${
        errors[k] ? 'border-red-500' : 'border-gray-700 focus:border-orange-500'
      }`;

    return (
      <SheetWrap onClose={onClose}>
        <SheetTopBar
          title={isDelivery ? '🛵 Datos de delivery' : '🏪 Datos del pedido'}
          onClose={onClose}
        />

        {/* Indicador de Progreso */}
        <div className="flex items-center justify-center gap-1 py-3 px-4 text-xs font-bold" style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
          <span className={sn >= 1 ? 'text-orange-500' : 'text-gray-500'}>① Carrito</span>
          <ChevronRight className="w-3 h-3 text-gray-600" />
          <span className={sn >= 2 ? 'text-orange-500' : 'text-gray-500'}>② Entrega</span>
          <ChevronRight className="w-3 h-3 text-gray-600" />
          <span className={sn >= 3 ? 'text-orange-500' : 'text-gray-500'}>③ Datos</span>
          <ChevronRight className="w-3 h-3 text-gray-600" />
          <span className={sn >= 4 ? 'text-orange-500' : 'text-gray-500'}>④ Pago</span>
        </div>

        {/* Mini Resumen del Pedido */}
        <div
          className="px-4 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.03] transition-colors"
          style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}
          onClick={() => setStep('cart')}
        >
          <div className="flex items-center gap-2 text-sm text-gray-400">
            <ShoppingCart className="w-4 h-4" />
            <span>{cart.length} producto{cart.length !== 1 ? 's' : ''} en el carrito</span>
          </div>
          <span className="text-sm font-bold" style={{ color: themeColor }}>{fmtCLP(total)}</span>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* Resumen compacto */}
          <div className="bg-gray-800/60 rounded-xl p-3 flex justify-between text-sm">
            <span className="text-gray-400">{totalQty} producto{totalQty !== 1 ? 's' : ''}</span>
            <span className="text-orange-400 font-semibold">{fmtCLP(total)}</span>
          </div>

          {/* NOMBRE */}
          <div>
            <label className="block text-sm font-medium text-gray-200 mb-1.5">
              Nombre <span className="text-red-400">*</span>
            </label>
            <input
              type="text" value={form.name} onChange={setField('name')}
              placeholder="¿Cómo te llamamos?" autoComplete="name"
              className={inputCls('name')}
              style={{ color: '#ffffff', WebkitTextFillColor: '#ffffff', backgroundColor: '#1f2937' }}
            />
            <FieldErr errors={errors} k="name" />
          </div>

          {/* TELÉFONO */}
          <div>
            <label className="block text-sm font-medium text-gray-200 mb-1.5">
              Teléfono de contacto <span className="text-red-400">*</span>
            </label>
            <input
              type="tel" value={form.phone} inputMode="tel" autoComplete="tel"
              onChange={e => {
                const v = e.target.value.replace(/[^\d+\s\-]/g, '');
                setForm(f => ({ ...f, phone: v }));
                setErrors(err => ({ ...err, phone: '' }));
              }}
              placeholder="+56 9 1234 5678"
              className={inputCls('phone')}
              style={{ color: '#ffffff', WebkitTextFillColor: '#ffffff', backgroundColor: '#1f2937' }}
            />
            <FieldErr errors={errors} k="phone" />
            <p className="text-gray-500 text-xs mt-1">Mínimo 8 dígitos</p>
          </div>

          {/* DIRECCIÓN — solo delivery */}
          {isDelivery && (
            <div>
              <label className="block text-sm font-medium text-gray-200 mb-1.5">
                Dirección de entrega <span className="text-red-400">*</span>
              </label>
              <AddressAutocomplete
                multiline rows={3} dark
                value={form.address}
                onChange={(v) => { setForm(f => ({ ...f, address: v })); setErrors(err => ({ ...err, address: '' })); }}
                onCommit={cotizarYa}
                config={placesCfg}
                testId="carta-direccion"
                placeholder="Calle, número, piso, referencias..."
                className={`${inputCls('address')} resize-none`}
                style={{ color: '#ffffff', WebkitTextFillColor: '#ffffff', backgroundColor: '#1f2937' }}
              />
              <FieldErr errors={errors} k="address" />
            </div>
          )}

          {/* CIUDAD — solo delivery */}
          {isDelivery && (
            <div>
              <label className="block text-sm font-medium text-gray-200 mb-1.5">
                Ciudad <span className="text-gray-500 font-normal">(opcional)</span>
              </label>
              <input
                type="text" value={form.city} onChange={setField('city')} onBlur={cotizarYa}
                placeholder="Chillán, Santiago, Concepción..."
                className={inputCls('city')}
                style={{ color: '#ffffff', WebkitTextFillColor: '#ffffff', backgroundColor: '#1f2937' }}
              />
            </div>
          )}

          {/* LOTE 314: envio por tramos, antes del pago */}
          {isDelivery && ((envioLoading && envioEsTramos) || envio?.modo === 'TRAMOS') && (
            <div className="rounded-xl p-3 text-sm" style={{ backgroundColor: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }} data-testid="carta-envio">
              {envioLoading ? (
                <p className="text-gray-400">Calculando envío...</p>
              ) : envio?.sin_cotizacion ? (
                <p className="text-gray-300">No pudimos ubicar tu dirección. El local confirmará el costo de envío al aceptar tu pedido.</p>
              ) : envio?.fuera_de_zona ? (
                <div className="space-y-2">
                  <p className="text-white font-semibold" data-testid="carta-envio-fuera">No llegamos a tu dirección{envio.km != null ? ` (${fmtKmCarta(envio.km)})` : ''}.</p>
                  <button
                    type="button"
                    onClick={() => { setOrderType('mostrador'); setServeAtTable(false); }}
                    className="w-full min-h-[44px] rounded-xl font-semibold text-white"
                    style={{ background: themeColor }}
                    data-testid="carta-envio-retiro"
                  >
                    Cambiar a retiro en el local
                  </button>
                </div>
              ) : envio?.bajo_minimo ? (
                <p className="text-white" data-testid="carta-envio-minimo">
                  Pedido mínimo <span className="font-bold">{fmtCLP(Number(envio.pedido_minimo ?? 0))}</span>, te faltan <span className="font-bold">{fmtCLP(Number(envio.falta_minimo ?? 0))}</span>
                </p>
              ) : envio ? (
                <div className="space-y-1">
                  <p className="text-white" data-testid="carta-envio-costo">
                    {envio.envio_gratis ? <span className="font-bold">Envío gratis</span> : <>Envío <span className="font-bold">{fmtCLP(Number(envio.costo ?? 0))}</span></>}
                    {envio.km != null && <span className="text-gray-400"> · {envio.estimado ? 'aprox. ' : ''}{fmtKmCarta(envio.km)}</span>}
                    {envio.km_hasta != null && <span className="text-gray-400"> (tramo {(envio.km_desde ?? 0).toLocaleString('es-CL', { maximumFractionDigits: 1 })}–{Number(envio.km_hasta).toLocaleString('es-CL', { maximumFractionDigits: 1 })} km)</span>}
                  </p>
                  {/* LOTE 333: total con envio antes de enviar el pedido */}
                  <p className="text-gray-300" data-testid="carta-envio-total">
                    Total con envío <span className="font-bold text-white">{fmtCLP(total + envioCosto)}</span>
                  </p>
                </div>
              ) : null}
            </div>
          )}
          {/* LOTE 333: modo FIJO: el costo fijo del local y el total con envio, antes de enviar el pedido */}
          {isDelivery && envioFijoCarta != null && (
            <div className="rounded-xl p-3 text-sm space-y-1" style={{ backgroundColor: 'rgba(255,255,255,0.05)', border: '1px solid rgba(255,255,255,0.1)' }} data-testid="carta-envio-fijo">
              <p className="text-white">Envío <span className="font-bold">{fmtCLP(envioFijoCarta)}</span> <span className="text-gray-400">(costo fijo del local)</span></p>
              <p className="text-gray-300">Total con envío <span className="font-bold text-white">{fmtCLP(total + envioFijoCarta)}</span></p>
            </div>
          )}

          {/* EMAIL — Hotfix #88: opcional */}
          <div>
            <label className="block text-sm font-medium text-gray-200 mb-1.5">
              Email <span className="text-gray-500 font-normal">(opcional)</span>
            </label>
            <input
              type="email" value={form.email} onChange={setField('email')}
              placeholder="tu@email.com" autoComplete="email"
              className={inputCls('email')}
              style={{ color: '#ffffff', WebkitTextFillColor: '#ffffff', backgroundColor: '#1f2937' }}
            />
          </div>

          {/* OPT-IN MARKETING — Hotfix #88: desmarcado por defecto */}
          <button
            type="button"
            onClick={() => setMarketingOptIn(v => !v)}
            className="w-full flex items-center gap-3 p-4 border-2 rounded-xl transition-all duration-200 active:scale-[0.98] text-left"
            style={{
              borderColor: marketingOptIn ? themeColor : 'rgba(255,255,255,0.1)',
              backgroundColor: marketingOptIn ? `${themeColor}15` : 'rgba(255,255,255,0.04)',
            }}
          >
            <div
              className="w-5 h-5 rounded border-2 flex items-center justify-center flex-shrink-0 transition-all"
              style={{
                backgroundColor: marketingOptIn ? themeColor : 'transparent',
                borderColor: marketingOptIn ? themeColor : 'rgba(255,255,255,0.25)',
              }}
            >
              {marketingOptIn && (
                <svg width="12" height="12" viewBox="0 0 10 10" fill="none">
                  <path d="M2 5l2.5 2.5L8 3" stroke="white" strokeWidth="1.5" strokeLinecap="round"/>
                </svg>
              )}
            </div>
            <span className={`text-sm font-medium ${marketingOptIn ? 'text-white' : 'text-gray-300'}`}>
              Quiero recibir ofertas y promociones por email
            </span>
          </button>

          {/* COMENTARIO */}
          <div>
            <label className="block text-sm font-medium text-gray-200 mb-1.5">
              Comentario <span className="text-gray-500 font-normal">(opcional)</span>
            </label>
            <textarea
              value={form.comment} onChange={setField('comment')} rows={2}
              placeholder="Sin cebolla, alergia al gluten, punto de cocción..."
              className="w-full bg-gray-800 text-white placeholder-gray-400 rounded-xl px-4 py-3 border border-gray-700 focus:border-orange-500 focus:outline-none resize-none"
              style={{ color: '#ffffff', WebkitTextFillColor: '#ffffff', backgroundColor: '#1f2937' }}
            />
          </div>
        </div>

        <div className="p-4 border-t border-gray-700/50 shrink-0">
          <button
            onClick={() => { if (validate()) setStep('payment'); }}
            disabled={submitting || (isDelivery && envioBloquea)}
            className="w-full py-4 disabled:opacity-60 text-white font-extrabold text-lg tracking-wide rounded-2xl bg-gradient-to-r from-orange-500 to-red-500 shadow-lg shadow-orange-500/30 hover:shadow-xl hover:shadow-orange-500/40 hover:scale-[1.02] transition-all duration-200"
          >
            Ir a pagar →
          </button>
          {/* LOTE 314: el resumen del envio por tramos queda junto al boton (el detalle esta en el formulario) */}
          {isDelivery && envioTramos ? (
            <p className={`text-center text-xs mt-2 ${envioBloquea ? 'text-white font-semibold' : 'text-gray-400'}`} data-testid="carta-envio-pie">
              {envioTramos.fuera_de_zona
                ? 'No llegamos a tu dirección: puedes elegir retiro en el local'
                : envioTramos.bajo_minimo
                  ? `Pedido mínimo ${fmtCLP(Number(envioTramos.pedido_minimo ?? 0))}, te faltan ${fmtCLP(Number(envioTramos.falta_minimo ?? 0))}`
                  : `🛵 ${envioTextoCarta ?? (envioTramos.envio_gratis ? 'Envío gratis' : `Envío ${fmtCLP(envioCosto)}`)}`}
            </p>
          ) : (
            <p className="text-center text-gray-500 text-xs mt-2">
              {isDelivery ? '🛵 Delivery a tu dirección' : '🏪 Retiro en mostrador'}
            </p>
          )}
        </div>
      </SheetWrap>
    );
  }

  // ── PASO 2: TIPO DE PEDIDO ───────────────────────────────────
  if (step === 'type') {
    return (
      <SheetWrap onClose={onClose}>
        <SheetTopBar title="¿Cómo lo quieres?" onClose={onClose} onBack={() => setStep('cart')} />

        {/* Indicador de Progreso */}
        <div className="flex items-center justify-center gap-1 py-3 px-4 text-xs font-bold" style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
          <span className={sn >= 1 ? 'text-orange-500' : 'text-gray-500'}>① Carrito</span>
          <ChevronRight className="w-3 h-3 text-gray-600" />
          <span className={sn >= 2 ? 'text-orange-500' : 'text-gray-500'}>② Entrega</span>
          <ChevronRight className="w-3 h-3 text-gray-600" />
          <span className={sn >= 3 ? 'text-orange-500' : 'text-gray-500'}>③ Datos</span>
          <ChevronRight className="w-3 h-3 text-gray-600" />
          <span className={sn >= 4 ? 'text-orange-500' : 'text-gray-500'}>④ Pago</span>
        </div>

        {/* Mini Resumen del Pedido */}
        <div
          className="px-4 py-2.5 flex items-center justify-between cursor-pointer hover:bg-white/[0.03] transition-colors"
          style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}
          onClick={() => setStep('cart')}
        >
          <div className="flex items-center gap-2 text-sm text-gray-400">
            <ShoppingCart className="w-4 h-4" />
            <span>{cart.length} producto{cart.length !== 1 ? 's' : ''} en el carrito</span>
          </div>
          <span className="text-sm font-bold" style={{ color: themeColor }}>{fmtCLP(total)}</span>
        </div>

        <div className="flex-1 p-6 flex flex-col justify-center gap-4">
          {/* HOTFIX #241/#242 — "Mostrador / Mesa" son dos intenciones, pero
              "Servir en mi mesa" SOLO existe con QR por mesa (tableNumber de
              la URL): el QR general es mostrador/delivery SIN preguntas
              (modelo McDonald's). Delivery queda INTACTO. */}
          <div className="flex gap-3">
            <button
              className="flex-1 flex flex-col items-center gap-2 p-4 border-2 rounded-xl transition-all duration-200 active:scale-[0.97]"
              style={{
                borderColor: orderType === 'mostrador' && !serveAtTable ? themeColor : 'rgba(255,255,255,0.1)',
                backgroundColor: orderType === 'mostrador' && !serveAtTable ? `${themeColor}15` : 'rgba(255,255,255,0.04)'
              }}
              onClick={() => { setOrderType('mostrador'); setServeAtTable(false); setStep('form'); }}
            >
              <span className="text-3xl">🏪</span>
              <span className="font-semibold text-white text-sm">Retiro en mostrador</span>
              <span className="text-xs text-gray-400 text-center">Lo retiras tú en el local</span>
            </button>
            {tableNumber && (
              <button
                className="flex-1 flex flex-col items-center gap-2 p-4 border-2 rounded-xl transition-all duration-200 active:scale-[0.97]"
                style={{
                  borderColor: orderType === 'mostrador' && serveAtTable ? themeColor : 'rgba(255,255,255,0.1)',
                  backgroundColor: orderType === 'mostrador' && serveAtTable ? `${themeColor}15` : 'rgba(255,255,255,0.04)'
                }}
                onClick={() => { setOrderType('mostrador'); setServeAtTable(true); setStep('form'); }}
              >
                <span className="text-3xl">🍽️</span>
                <span className="font-semibold text-white text-sm">Servir en mi mesa</span>
                <span className="text-xs text-gray-400 text-center">Te lo llevamos a tu mesa</span>
              </button>
            )}
          </div>
          <button
            className="w-full flex flex-col items-center gap-1 p-4 border-2 rounded-xl transition-all duration-200 active:scale-[0.97]"
            style={{
              borderColor: orderType === 'delivery' ? themeColor : 'rgba(255,255,255,0.1)',
              backgroundColor: orderType === 'delivery' ? `${themeColor}15` : 'rgba(255,255,255,0.04)'
            }}
            onClick={() => { setOrderType('delivery'); setServeAtTable(false); setStep('form'); }}
          >
            <span className="text-3xl">🛵</span>
            <span className="font-semibold text-white text-sm">Delivery</span>
            <span className="text-xs text-gray-400 text-center">Te lo llevamos a tu domicilio</span>
          </button>

          {/* HOTFIX #241/#242 — mesa fija del QR por mesa (chip, NO input:
              error-proof — el número lo pone el QR físico pegado en la mesa).
              El input manual de #241 fue ELIMINADO en #242. */}
          {orderType === 'mostrador' && serveAtTable && tableNumber && (
            <div
              className="flex items-center justify-center gap-2 px-4 py-3 rounded-xl border-2"
              style={{ borderColor: themeColor, backgroundColor: `${themeColor}15` }}
            >
              <span className="text-2xl">🧉</span>
              <span className="font-bold text-white text-lg">Mesa {tableNumber}</span>
              <span className="text-xs text-gray-400">(del QR — fija)</span>
            </div>
          )}
          <p className="text-center text-gray-500 text-sm">
            Total: <span className="text-orange-400 font-semibold">{fmtCLP(total)}</span>
          </p>
        </div>
      </SheetWrap>
    );
  }

  // ── PASO 1: CARRITO ──────────────────────────────────────────
  const cerrarCarrito = () => { guardarNotasAbiertas(); onClose(); }; // CARTA-NOTA: lo escrito no se pierde
  return (
    <SheetWrap onClose={cerrarCarrito}>
      <SheetTopBar
        title={
          <span className="flex items-center gap-2">
            <ShoppingCart className="w-5 h-5" style={{ color: themeColor }} />
            Tu pedido
            {tableNumber && <span className="text-sm font-normal" style={{ color: themeColor }}>· Mesa {tableNumber}</span>}
          </span>
        }
        onClose={cerrarCarrito}
      />

      {/* Indicador de Progreso */}
      <div className="flex items-center justify-center gap-1 py-3 px-4 text-xs font-bold" style={{ borderBottom: '1px solid rgba(255,255,255,0.07)' }}>
        <span className={sn >= 1 ? 'text-orange-500' : 'text-gray-500'}>① Carrito</span>
        <ChevronRight className="w-3 h-3 text-gray-600" />
        <span className={sn >= 2 ? 'text-orange-500' : 'text-gray-500'}>② Entrega</span>
        <ChevronRight className="w-3 h-3 text-gray-600" />
        <span className={sn >= 3 ? 'text-orange-500' : 'text-gray-500'}>③ Datos</span>
        <ChevronRight className="w-3 h-3 text-gray-600" />
        <span className={sn >= 4 ? 'text-orange-500' : 'text-gray-500'}>④ Pago</span>
      </div>

      <div className="flex-1 overflow-y-auto px-5 py-3 space-y-3">
        {cart.map((item, k) => (
          <div key={notas ? firmaLinea(item) : item.product.id}>
          <div className="flex items-center gap-3 py-2">
            <div className="w-10 h-10 rounded-lg bg-gray-800 shrink-0 flex items-center justify-center overflow-hidden">
              {item.product.image
                ? <FotoCarta src={item.product.image} variants={item.product.imageVariants} sizes="40px" alt="" width={40} height={40} className="w-full h-full object-cover" />
                : document.documentElement.dataset.cartaDiseno ? <ShoppingBag className="w-4 h-4" style={{ color: themeColor }} aria-hidden="true" /> : <span className="text-xl">{item.product.emoji ?? '🍽️'}</span>
              }
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-sm font-medium text-white truncate">{titleCaseName(item.product.name)}</p>
              <p className="text-xs font-semibold" style={{ color: themeColor }}>{fmtCLP(precioConOpciones(item))}</p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                onClick={() => (notas ? notas.onDelta(k, -1) : onUpdate(item.product.id, -1))}
                className="w-7 h-7 bg-gray-700 hover:bg-gray-600 rounded-full flex items-center justify-center transition-colors"
              >
                {item.quantity === 1
                  ? <Trash2 className="w-3.5 h-3.5 text-red-400" />
                  : <Minus className="w-3.5 h-3.5 text-gray-300" />
                }
              </button>
              <span className="w-5 text-center text-white font-bold text-sm">{item.quantity}</span>
              <button
                onClick={() => (notas ? notas.onDelta(k, 1) : onUpdate(item.product.id, +1))}
                className="w-7 h-7 rounded-full flex items-center justify-center transition-colors"
                style={{ background: themeColor }}
              >
                <Plus className="w-3.5 h-3.5 text-white" />
              </button>
            </div>
            <span className="text-sm font-semibold text-white shrink-0 w-16 text-right">
              {fmtCLP(precioConOpciones(item) * item.quantity)}
            </span>
          </div>
          {notas && <NotaDeLinea nota={item.notes} producto={titleCaseName(item.product.name)} unidades={item.quantity} tema={themeColor} fono={notas.fono} onGuardar={t => notas.onNota(k, t)} />}
          </div>
        ))}
      </div>

      {/* CARTA-NOTA: en celular, mientras se escribe una nota el pie deja el lugar al campo y a su botón */}
      <div className="px-5 pb-6 pt-3 border-t border-gray-800 shrink-0 space-y-3 max-md:[[data-bw-sheet]:has([data-testid=nota-editor])_&]:hidden">
        <div className="flex items-center justify-between">
          <span className="text-gray-400 text-sm">{totalQty} {totalQty === 1 ? 'ítem' : 'ítems'}</span>
          <span className="text-white font-black text-xl">{fmtCLP(total)}</span>
        </div>
        {orderingBlocked && (
          <div role="alert" className="rounded-xl px-4 py-3 text-sm font-semibold text-red-200" style={{ backgroundColor: 'rgba(239,68,68,0.15)', border: '1px solid rgba(239,68,68,0.35)' }}>
            {orderingBlocked}
          </div>
        )}
        <button
          onClick={() => { guardarNotasAbiertas(); setStep('type'); }}
          disabled={cart.length === 0 || !!orderingBlocked}
          className="w-full py-4 disabled:opacity-40 text-white font-extrabold text-base tracking-wide rounded-2xl bg-gradient-to-r from-orange-500 to-red-500 shadow-lg shadow-orange-500/30 hover:shadow-xl hover:shadow-orange-500/40 hover:scale-[1.02] transition-all duration-200"
        >
          Elegir forma de entrega →
        </button>
        <p className="text-center text-xs text-gray-600">
          El personal de sala recibirá tu pedido
        </p>
      </div>
    </SheetWrap>
  );
}

// HOTFIX 272b — barra fija con el pedido QR activo de esta carta (localStorage {code, createdAt} por tenant).
// "Tu pedido CODE · estado · Ver" en naranja suave (44 px); tocar lleva a /carta/:slug/pedido/:id. Sigue consultando en
// "listo" y se limpia sola al quedar entregado o rechazado; la ✕ pide confirmación. Portal fijo arriba + espaciador en el
// flujo (el div raíz lleva .bw-reveal con transform: un fixed sin portal quedaría anclado al documento, ver #239/#240).
const BAR_ORANGE = '#F97316';
const BAR_TERMINAL: QrOrderPhase[] = ['DELIVERED', 'REJECTED'];
function ActiveQrOrderBar({ tenantSlug }: { tenantSlug: string | null }) {
  const [active, setActive]   = useState(() => readActiveQrOrder(tenantSlug));
  const [confirm, setConfirm] = useState(false);
  const live = useQrOrderStatus(active?.id ?? null, BAR_TERMINAL);
  const ended = live.status === 'DELIVERED' || live.status === 'REJECTED';
  useEffect(() => {
    if (active && ended) { clearActiveQrOrder(tenantSlug); setActive(null); }
  }, [active, ended, tenantSlug]);
  if (!active || !tenantSlug || ended) return null;
  const isDel = live.orderType === 'delivery';
  const label =
    live.status === 'PENDING'   ? 'Esperando confirmación'
  : live.status === 'ACCEPTED'  ? `Aceptado${live.estimatedMinutes != null ? ` · ${live.estimatedMinutes} min` : ''}`
  : live.status === 'PREPARING' ? 'En cocina'
  : live.status === 'READY'     ? (isDel ? '¡Va en camino!' : '¡Listo para retirar!')
  : '';
  const code = live.code ?? active.code ?? 'Tu pedido';
  const href = qrTrackingPath(tenantSlug, active.id);
  return (
    <>
      <div style={{ height: 60 }} aria-hidden="true" />
      {createPortal(
        <div className="fixed top-0 inset-x-0 z-[55] px-3 pt-2" role="status" aria-live="polite">
          <div
            className="max-w-xl mx-auto flex items-center gap-1 rounded-2xl pl-1 pr-1 shadow-lg"
            style={{ backgroundColor: 'rgba(249,115,22,0.16)', border: '1px solid rgba(249,115,22,0.45)', backdropFilter: 'blur(8px)' }}
          >
            {confirm ? (
              <>
                <p className="flex-1 min-w-0 pl-3 text-sm font-semibold text-orange-100 truncate">¿Ocultar el seguimiento de {code}?</p>
                <button
                  type="button"
                  onClick={() => { clearActiveQrOrder(tenantSlug); setActive(null); setConfirm(false); }}
                  className="min-h-[44px] px-4 rounded-xl font-bold text-sm text-white"
                  style={{ background: BAR_ORANGE }}
                >
                  Sí, ocultar
                </button>
                <button
                  type="button"
                  onClick={() => setConfirm(false)}
                  className="min-h-[44px] px-3 rounded-xl font-semibold text-sm text-orange-100"
                >
                  No
                </button>
              </>
            ) : (
              <>
                <a href={href} className="flex-1 min-w-0 min-h-[44px] flex items-center gap-2 pl-3 text-sm text-orange-50">
                  <span className="font-bold truncate">Tu pedido {code}</span>
                  <span className="text-orange-300">·</span>
                  <span className={`truncate ${live.status === 'READY' ? 'font-bold text-green-300' : ''}`}>{label}</span>
                  <span className="ml-auto pr-1 font-bold" style={{ color: BAR_ORANGE }}>Ver</span>
                </a>
                <button
                  type="button"
                  onClick={() => setConfirm(true)}
                  aria-label="Ocultar seguimiento del pedido"
                  className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-orange-200 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </>
            )}
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

/** Página pública de carta digital — /carta */
export default function CartaDigital() {
  const { slug: slugFromPath } = useParams<{ slug?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();
  const tenantSlug      = slugFromPath ?? searchParams.get('t') ?? null;
  const { isOpen, nextChange, hours, todayIdx, respondido: horarioRespondido } = useBusinessHours(tenantSlug);

  // HOTFIX 304 (B5-10): QR de mesa por id (?mesaId=). La URL vieja ?mesa=N sirve si el número es único en el local;
  // si Salón y Terraza repiten el número, el cliente elige el salón antes de pedir.
  const mesaIdParam = searchParams.get('mesaId');
  const mesaParam   = searchParams.get('mesa');
  const [qrTable,      setQrTable]      = useState<{ id: string; number: string; section: string | null } | null>(null);
  const [tableChoices, setTableChoices] = useState<Array<{ id: string; number: string; section: string | null }>>([]);
  useEffect(() => {
    setQrTable(null); setTableChoices([]);
    if (!tenantSlug || (!mesaIdParam && !mesaParam)) return;
    const p = new URLSearchParams({ slug: tenantSlug });
    if (mesaIdParam) p.set('mesaId', mesaIdParam); else if (mesaParam) p.set('mesa', mesaParam);
    let cancelled = false;
    fetch(`/api/public/table?${p.toString()}`)
      .then(r => r.json())
      .then(j => { if (cancelled) return; setQrTable(j?.data?.table ?? null); setTableChoices(j?.data?.choices ?? []); })
      .catch(() => { /* sin mesa: se pide como QR general */ });
    return () => { cancelled = true; };
  }, [tenantSlug, mesaIdParam, mesaParam]);
  const pickTable = (id: string) => setSearchParams(prev => { const n = new URLSearchParams(prev); n.delete('mesa'); n.set('mesaId', id); return n; }, { replace: true });
  // Etiqueta de la mesa (se muestra y viaja como tableNumber; con tableId el backend usa el número real)
  const mesaNumber: string | null = qrTable
    ? (qrTable.section ? `${qrTable.number} · ${qrTable.section}` : qrTable.number)
    : (mesaIdParam || tableChoices.length > 0 ? null : mesaParam);

  const [categories,    setCategories]    = useState<Category[]>([]);
  const [cartaSettings, setCartaSettings] = useState<CartaSettings | null>(null);
  const [loading,       setLoading]       = useState(true);
  const [error,         setError]         = useState('');
  const [activeTab,     setActiveTab]     = useState('');
  const [search,        setSearch]        = useState('');
  const [selected,      setSelected]      = useState<Product | null>(null);
  const [retryCount,    setRetryCount]    = useState(0);
  const [activeTag,     setActiveTag]     = useState<string | null>(null);
  const [modalQty,     setModalQty]     = useState(1);
  const [showHours,    setShowHours]    = useState(false); // Hotfix #139 — horario semanal expandible
  const [topProductIds, setTopProductIds] = useState<string[]>([]); // HOTFIX 308 — "Los más pedidos" (backend, 30 días)
  const [showInfo,      setShowInfo]      = useState(false);        // HOTFIX 308 — acordeón "Info y horarios" (móvil)
  // ── HOTFIX #233 (F3) — estado del selector de modificadores del modal ──
  // groupId → optionIds seleccionadas; se resetea al abrir/cerrar el modal.
  const [selectedModOptions, setSelectedModOptions] = useState<Record<string, string[]>>({});
  const [itemNote, setItemNote] = useState('');
  const [modsError, setModsError] = useState<string | null>(null);

  // Toggle de una opción dentro de un grupo respetando maxSelect:
  // maxSelect=1 → radio (seleccionar otra deselecciona la previa);
  // maxSelect>1 → checkboxes con tope. minSelect/required se validan al Agregar.
  const toggleModOption = useCallback((group: ModifierGroup, option: ModifierOption) => {
    setSelectedModOptions(prev => {
      const cur = prev[group.id] ?? [];
      if (cur.includes(option.id)) return { ...prev, [group.id]: cur.filter(id => id !== option.id) };
      if (group.maxSelect <= 1) return { ...prev, [group.id]: [option.id] };
      if (cur.length >= group.maxSelect) return prev; // tope alcanzado
      return { ...prev, [group.id]: [...cur, option.id] };
    });
  }, []);

  const diseno: Diseno | null = cartaSettings ? cartaSettings.diseno ?? null : disenoDelHtml(); // CARTA-NOTA: arriba porque el carrito tambien depende del diseno

  // ── Cart state (persistido en localStorage por restaurante + mesa) ──
  const cartKey = `bullweb:cart:${tenantSlug ?? 'default'}:${mesaIdParam ?? mesaParam ?? 'generico'}`;
  const [cart,     setCart]     = useState<CartItem[]>(() => {
    try {
      const saved = localStorage.getItem(cartKey);
      return saved ? (JSON.parse(saved) as CartItem[]) : [];
    } catch { return []; }
  });
  const [showCart, setShowCart] = useState(false);

  // Persistir carrito en localStorage ante cada cambio (supervivencia a refresh/cierre)
  useEffect(() => {
    try {
      localStorage.setItem(cartKey, JSON.stringify(cart));
    } catch { /* ignore quota errors */ }
  }, [cart, cartKey]);

  // HOTFIX #233 (F3) — el carrito agrupa SOLO ítems con la MISMA selección de
  // modifiers (misma firma productId + optionIds ordenadas). Sin modifiers,
  // agrupa por productId igual que hoy (comportamiento exacto previo).
  const modsSignature = (mods?: CartItem['modifiers']) =>
    (mods ?? []).map(m => m.optionId).sort().join('|');
  const addToCart = useCallback((product: Product, selectedMods?: CartItem['modifiers'], itemNotes?: string, qty = 1) => {
    setCart(prev => {
      if (diseno) return agregarLinea(prev, { product, quantity: qty, ...(selectedMods?.length ? { modifiers: selectedMods } : {}), notes: itemNotes }); // CARTA-NOTA
      const sig = modsSignature(selectedMods);
      const existing = prev.find(i => i.product.id === product.id && modsSignature(i.modifiers) === sig);
      if (existing) return prev.map(i =>
        (i.product.id === product.id && modsSignature(i.modifiers) === sig)
          ? { ...i, quantity: i.quantity + qty }
          : i
      );
      const entry: CartItem = { product, quantity: qty };
      if (selectedMods && selectedMods.length > 0) entry.modifiers = selectedMods;
      if (itemNotes && itemNotes.trim()) entry.notes = itemNotes.trim();
      return [...prev, entry];
    });
  }, [diseno]);

  // HOTFIX #233 (F3) — con modifiers puede haber VARIAS entradas del mismo
  // productId (selecciones distintas): el delta aplica SOLO a la primera
  // coincidencia (comportamiento idéntico al de hoy cuando hay una sola).
  const updateCartItem = useCallback((productId: string, delta: number) => {
    setCart(prev => {
      const idx = prev.findIndex(i => i.product.id === productId);
      if (idx < 0) return prev;
      const updated = [...prev];
      const q = updated[idx].quantity + delta;
      if (q <= 0) updated.splice(idx, 1);
      else updated[idx] = { ...updated[idx], quantity: q };
      return updated;
    });
  }, []);

  // CARTA-NOTA: en la carta nueva cada línea se maneja por su posición (puede haber varias del mismo producto con notas distintas)
  const deltaLinea = useCallback((k: number, delta: number) => setCart(prev => cambiarCantidad(prev, k, delta)), []);
  const notaLinea = useCallback((k: number, texto: string) => setCart(prev => ponerNota(prev, k, texto)), []);
  const quitarDeCarta = useCallback((productId: string) => setCart(prev => cambiarCantidad(prev, lineaParaQuitar(prev, productId), -1)), []);
  const fonoWa = cartaSettings?.whatsapp ?? cartaSettings?.phone ?? null;

  const totalCartQty = cart.reduce((s, i) => s + i.quantity, 0);
  // HOTFIX #233 (F3) — total del carrito con delta de modifiers (display)
  const cartUnitPrice = (i: CartItem) =>
    i.product.price + (i.modifiers ?? []).reduce((s, m) => s + m.priceAdjustment, 0);
  const totalCartAmt = cart.reduce((s, i) => s + cartUnitPrice(i) * i.quantity, 0);
  const cartQtyMap   = useMemo<Record<string, number>>(() => {
    const m: Record<string, number> = {};
    for (const i of cart) m[i.product.id] = diseno ? (m[i.product.id] ?? 0) + i.quantity : i.quantity;
    return m;
  }, [cart, diseno]);

  // HOTFIX 304: tema del local con contraste mínimo AA (se oscurece si no llega a 4.5:1 contra blanco)
  const themeColor = useMemo(() => aaSafeColor(cartaSettings?.themeColor ?? '#FF6B35'), [cartaSettings?.themeColor]);
  // HOTFIX 304 (B5-05/06): la carta se ve, pero no deja pedir con el local cerrado o la cuenta inactiva
  const orderingBlocked: string | null = isOpen === false
    ? `El local está cerrado.${nextChange ? ' ' + nextChange + '.' : ''} Puedes ver la carta, pero no hacer pedidos ahora.`
    : cartaSettings?.ordering?.accepting === false
      ? (cartaSettings.ordering.message ?? 'Este local no recibe pedidos en línea por ahora')
      : null;
  const canOrder = orderingBlocked === null;
  // HOTFIX 304 (B5-03): producto con grupo obligatorio -> el "+" abre el selector en vez de agregar directo
  const needsSelector = (p: Product) => gruposElegibles(p).some(g => g.required || g.minSelect > 0);

  // Carga con retry automático (máx 2 veces, delay 2s)
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');

    const load = async () => {
      try {
        const params = new URLSearchParams();
        if (mesaIdParam) params.set('mesaId', mesaIdParam);
        else if (mesaParam) params.set('mesa', mesaParam);
        if (tenantSlug)  params.set('slug', tenantSlug);
        const url = `/api/public/menu${params.size ? '?' + params.toString() : ''}`;
        const res  = await fetch(url);
        const json = await res.json();
        if (cancelled) return;
        const cats: Category[]    = json.data?.categories    ?? json.data ?? [];
        const cfg:  CartaSettings = json.data?.cartaSettings ?? null;
        const top:  string[]      = Array.isArray(json.data?.topProductIds) ? json.data.topProductIds : [];
        setCategories(cats);
        setTopProductIds(top);
        if (cfg) setCartaSettings(cfg);
        // HOTFIX 308: categoría inicial = "Los más pedidos" si hay ventas; si no, la primera que no sea de extras
        const firstMain = cats.find(c => !isExtrasCategoryName(c.name)) ?? cats[0];
        if (top.length > 0) setActiveTab(TOP_TAB_ID);
        else if (firstMain) setActiveTab(firstMain.id);
      } catch {
        if (cancelled) return;
        if (retryCount < 2) {
          setTimeout(() => setRetryCount(r => r + 1), 2000);
        } else {
          setError('No se pudo cargar el menú. Verifica tu conexión.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    load();
    return () => { cancelled = true; };
  }, [retryCount, mesaIdParam, mesaParam, tenantSlug]);

  const hideUnavailable = cartaSettings?.hideUnavailable ?? false;

  // Hotfix #197 — reveal sutil de secciones al scroll (CSS-only via clase .bw-reveal;
  // respeta prefers-reduced-motion en la definición CSS del CartaHero)
  useEffect(() => {
    const els = document.querySelectorAll('.bw-reveal:not(.bw-revealed)');
    if (els.length === 0) return;
    if (!('IntersectionObserver' in window)) {
      els.forEach(el => el.classList.add('bw-revealed'));
      return;
    }
    const io = new IntersectionObserver(entries => {
      entries.forEach(e => {
        if (e.isIntersecting) {
          e.target.classList.add('bw-revealed');
          io.unobserve(e.target);
        }
      });
    }, { threshold: 0.12 });
    els.forEach(el => io.observe(el));
    return () => io.disconnect();
  }, [loading, categories]);

  // Hotfix #206 — RED DE SEGURIDAD: barrido a los 1500ms + listener 'load'. Si el revelado
  // quedó atascado (observer no dispara o un re-render resetea la visibilidad), se revela
  // todo y el detector lo reporta a Sentry UNA sola vez (flag local anti-duplicado).
  useEffect(() => {
    let fallbackSent = false;
    const sweep = () => {
      try {
        const pending = document.querySelectorAll('.bw-reveal:not(.bw-revealed)');
        if (pending.length > 0) {
          pending.forEach(el => el.classList.add('bw-revealed'));
          if (!fallbackSent) {
            fallbackSent = true;
            try {
              Sentry.captureMessage(
                'BW-REVEAL-FALLBACK: ' + pending.length + ' elementos sin revelar tras 1500ms en carta ' + (slugFromPath ?? '(sin slug)'),
                { level: 'warning' }
              );
            } catch { /* Sentry no disponible — el reveal de respaldo ya aplicó */ }
          }
        }
      } catch { /* no-op */ }
    };
    const timer = window.setTimeout(sweep, 1500);
    window.addEventListener('load', sweep);
    return () => {
      clearTimeout(timer);
      window.removeEventListener('load', sweep);
    };
  }, [loading, categories, slugFromPath]);

  // HOTFIX 308: el orden lo define el local; solo las categorías de extras/agregados (por nombre) van al final
  const orderedCategories = useMemo<Category[]>(
    () => [...categories.filter(c => !isExtrasCategoryName(c.name)), ...categories.filter(c => isExtrasCategoryName(c.name))],
    [categories],
  );

  // HOTFIX 308: productos de "Los más pedidos" en el orden del ranking (solo los publicados y disponibles)
  const topProducts = useMemo<Product[]>(() => {
    const byId = new Map<string, Product>();
    for (const c of categories) for (const p of c.products) if (p.available !== false) byId.set(p.id, p);
    return topProductIds.map(id => byId.get(id)).filter((p): p is Product => !!p);
  }, [categories, topProductIds]);

  // Filtro — con useMemo para evitar recalcular en cada render
  const filtered = useMemo<Category[]>(() => {
    const q = search.trim().toLowerCase();
    let base: Category[];
    if (q) {
      base = orderedCategories
        .map(c => ({
          ...c,
          products: c.products.filter(p =>
            p.name.toLowerCase().includes(q) ||
            (p.description ?? '').toLowerCase().includes(q)
          ),
        }))
        .filter(c => c.products.length > 0);
    } else {
      // Mostrar todas las categorías en scroll continuo (sin filtro por tab)
      base = orderedCategories;
    }
    if (hideUnavailable) {
      base = base
        .map(c => ({ ...c, products: c.products.filter(p => p.available !== false) }))
        .filter(c => c.products.length > 0);
    }
    if (activeTag) {
      base = base
        .map(c => ({ ...c, products: c.products.filter(p => p.tags?.includes(activeTag)) }))
        .filter(c => c.products.length > 0);
    }
    return base;
  }, [orderedCategories, search, activeTag, hideUnavailable]);
  const showTopRow = topProducts.length > 0 && !search.trim() && !activeTag;
  // LOTE-UX1-IMG: las primeras fotos visibles al abrir (fila "Los más pedidos" o la primera categoría) no se difieren
  const fotosPrioritarias = useMemo(() => {
    const orden = showTopRow ? topProducts : filtered.flatMap(c => c.products);
    return new Set(orden.filter(p => !!p.image).slice(0, FOTOS_PRIORITARIAS).map(p => p.id));
  }, [showTopRow, topProducts, filtered]);

  const filteredCount = filtered.reduce((s, c) => s + c.products.length, 0);

  // Tags disponibles en todo el menú
  const availableTags = useMemo(() => {
    const all = categories.flatMap(c => c.products.flatMap(p => p.tags ?? []));
    return [...new Set(all)] as string[];
  }, [categories]);

  // REDISENO-CARTA: interruptor por local. Sin valor, la carta de siempre
  const nombreLocal = cartaSettings ? stripTechSuffix(cartaSettings.restaurantName) || cartaSettings.restaurantName : null;
  useTituloLocal(!!diseno, nombreLocal, diseno, themeColor);

  if (loading && diseno) {
    return (
      <div className="min-h-screen bg-white animate-pulse" aria-busy="true">
        <div className="h-[172px] md:h-[158px] bg-stone-200" />
        <div className="mx-auto max-w-[1320px] px-4 lg:px-6 py-5 space-y-5">
          <div className="h-8 w-56 rounded-lg bg-stone-200" />
          <div className="h-11 rounded-full bg-stone-100" />
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-52 rounded-2xl bg-stone-100" />)}</div>
        </div>
      </div>
    );
  }

  if (loading) {
    return (
      <div className="min-h-screen text-white" style={{ backgroundColor: '#09090b' }}>
        <div className="sticky top-0 z-20" style={{ backgroundColor: 'rgba(9,9,11,0.97)', backdropFilter: 'blur(24px)', WebkitBackdropFilter: 'blur(24px)', borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
          <div className="px-4 pt-5 pb-3 max-w-xl mx-auto animate-pulse">
            <div className="flex items-center gap-3 mb-3">
              <div className="w-14 h-14 rounded-2xl shrink-0" style={{ backgroundColor: '#27272a' }} />
              <div className="space-y-1.5 flex-1">
                <div className="h-4 rounded-lg w-1/3" style={{ backgroundColor: '#27272a' }} />
                <div className="h-3 rounded-lg w-1/4" style={{ backgroundColor: '#27272a' }} />
              </div>
            </div>
            <div className="h-9 rounded-xl mb-2" style={{ backgroundColor: '#27272a' }} />
            <SkeletonTabs />
          </div>
        </div>
        <div className="max-w-xl mx-auto px-4 py-4 space-y-3">
          {Array.from({ length: 6 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-4 p-6 text-center" style={{ backgroundColor: '#09090b' }}>
        <RetirarCartaHtml />
        <ShoppingBag className="w-12 h-12 text-gray-600" />
        <p className="text-gray-400">{error}</p>
        <button
          onClick={() => { setRetryCount(0); }}
          className="px-4 py-2 bg-orange-500 text-white rounded-xl text-sm"
        >
          Reintentar
        </button>
      </div>
    );
  }

  // Estado menú vacío
  if (!loading && !error && categories.length === 0) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center gap-3 p-6 text-center" style={{ backgroundColor: '#09090b' }}>
        <RetirarCartaHtml listo={false} espera={3000} /> {/* entre reintentos sigue la carta del servidor */}
        <span className="text-6xl">🍽️</span>
        <h3 className="font-semibold text-gray-300 text-lg">Menú no disponible</h3>
        <p className="text-sm text-gray-500">
          El menú aún no ha sido configurado.<br />Consulta con el personal del local.
        </p>
      </div>
    );
  }

  // HOTFIX 308 — horario de hoy (dato, no aviso) y aviso único de "no se reciben pedidos"
  const DAY_KEYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
  const todayH = hours && todayIdx >= 0 ? hours[DAY_KEYS[todayIdx]] : null;
  const todayHoursLabel = !hours
    ? 'Horario no disponible'
    : todayH?.enabled ? `Hoy ${todayH.open} – ${todayH.close}` : 'Hoy cerrado';
  const closedNotice: string | null = isOpen === false
    ? `Cerrado${nextChange ? ` · ${nextChange}` : ''} · Puedes ver la carta, pero no pedir ahora`
    : orderingBlocked;
  const weeklyHours = hours ? (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[13px]">
      {['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map(d => {
        const label: Record<string, string> = { monday: 'Lunes', tuesday: 'Martes', wednesday: 'Miércoles', thursday: 'Jueves', friday: 'Viernes', saturday: 'Sábado', sunday: 'Domingo' };
        const h       = hours[d];
        const isToday = todayIdx === DAY_KEYS.indexOf(d);
        return (
          <div
            key={d}
            className={`flex items-center justify-between px-3 py-2 rounded-lg border ${isToday ? 'font-semibold' : 'border-gray-100 bg-gray-50'}`}
            style={isToday ? { borderColor: themeColor, backgroundColor: `${themeColor}14` } : undefined}
          >
            <span className="text-gray-800">{label[d]}{isToday ? ' · hoy' : ''}</span>
            <span className="text-gray-600">{h?.enabled ? `${h.open} – ${h.close}` : 'Cerrado'}</span>
          </div>
        );
      })}
    </div>
  ) : null;

  return (
    <div className={diseno ? 'min-h-screen isolate' : 'min-h-screen text-white bw-reveal isolate'} style={{ backgroundColor: diseno ? '#ffffff' : '#09090b' }}>
      <RetirarCartaHtml listo={!tenantSlug || horarioRespondido} />
      {/* HOTFIX 272b — pedido QR activo (oculta mientras el sheet del carrito está abierto) */}
      {!showCart && <ActiveQrOrderBar tenantSlug={tenantSlug} />}

      {/* REDISENO-CARTA: misma lógica y mismos datos; cambia solo lo que se dibuja */}
      {diseno ? (
        <CartaNueva
          diseno={diseno}
          nombre={nombreLocal ?? 'Carta Digital'}
          ajustes={cartaSettings}
          tema={themeColor}
          isOpen={isOpen}
          horarioHoy={todayHoursLabel}
          semana={weeklyHours}
          aviso={closedNotice}
          mesa={mesaNumber}
          categorias={filtered}
          todas={orderedCategories}
          top={topProducts}
          verTop={showTopRow}
          prioritarias={fotosPrioritarias}
          busqueda={search}
          onBuscar={setSearch}
          etiquetas={TAG_CONFIG}
          tags={availableTags}
          tag={activeTag}
          onTag={setActiveTag}
          cart={cart}
          cantidades={cartQtyMap}
          qty={totalCartQty}
          total={totalCartAmt}
          unitario={cartUnitPrice as (i: { product: { price: number } }) => number}
          puede={canOrder && isOpen !== false}
          onAdd={p => (needsSelector(p as Product) ? setSelected(p as Product) : addToCart(p as Product))}
          onQuitar={quitarDeCarta}
          onLinea={deltaLinea}
          onNota={notaLinea}
          fono={fonoWa}
          onAbrir={p => setSelected(p as Product)}
          onVerPedido={() => setShowCart(true)}
          pedidoAbierto={showCart}
        />
      ) : (<>

      {/* ── Header con Banner integrado (Hotfix #197: nombre con sufijo técnico limpio — fix de raíz → #199) ──────────── */}
      <CartaHero
        name={cartaSettings?.restaurantName ?? 'Carta Digital'}
        tagline={cartaSettings?.tagline ?? null}
        logo={cartaSettings?.logo ?? null}
        themeColor={themeColor}
        isOpen={isOpen}
        nextChange={nextChange}
        tableNumber={mesaNumber}
        bannerUrl={cartaSettings?.bannerUrl ?? null}
        logoVariants={cartaSettings?.logoVariants}
        bannerVariants={cartaSettings?.bannerVariants}
      />

      {/* ── Barra de información de contacto (chips) — HOTFIX 308: desde md; en móvil va en el acordeón "Info y horarios" ── */}
      {(cartaSettings?.address || cartaSettings?.phone || cartaSettings?.email || isOpen !== null) && (
        <div className="hidden md:flex relative z-10 -mt-6 mx-8 lg:mx-auto lg:max-w-5xl bg-white rounded-2xl shadow-xl border border-gray-200 px-4 py-3 flex-wrap items-center justify-center gap-2 text-[13px] text-gray-700">
            {cartaSettings?.address && (
              <div className="flex items-center gap-1.5 max-w-[280px] px-3 py-1.5 rounded-full bg-gray-50 border border-gray-100 hover:border-gray-200 transition-colors">
                <MapPin className="w-3.5 h-3.5 flex-shrink-0" style={{ color: themeColor }} />
                <span className="truncate">{direccionConCiudad(cartaSettings.address, cartaSettings.city)}</span>
              </div>
            )}
            <button
              type="button"
              onClick={() => setShowHours(v => !v)}
              className="flex items-center gap-1.5 px-3 min-h-[44px] rounded-full bg-gray-50 border border-gray-100 hover:border-gray-200 transition-colors cursor-pointer"
              aria-expanded={showHours}
            >
              <Clock className="w-3.5 h-3.5 flex-shrink-0" style={{ color: themeColor }} />
              <span className="whitespace-nowrap">{todayHoursLabel}</span>
              <ChevronDown className={`w-3.5 h-3.5 text-gray-400 transition-transform ${showHours ? 'rotate-180' : ''}`} />
            </button>
            {cartaSettings?.phone && (
              <div className="flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-gray-50 border border-gray-100 hover:border-gray-200 transition-colors">
                <Phone className="w-3.5 h-3.5 flex-shrink-0" style={{ color: themeColor }} />
                <span className="whitespace-nowrap">{cartaSettings.phone}</span>
              </div>
            )}
            {cartaSettings?.phone && (
              <a
                href={`https://wa.me/${cartaSettings.phone.replace(/\D/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                title="Escríbenos por WhatsApp"
                className="flex items-center gap-1.5 px-3 min-h-[44px] rounded-full bg-[#25D366]/10 border border-[#128C7E] hover:border-[#25D366]/60 transition-colors"
              >
                <MessageCircle className="w-3.5 h-3.5 flex-shrink-0 text-[#25D366]" />
                <span className="whitespace-nowrap font-medium text-[#128C7E]">WhatsApp</span>
              </a>
            )}
            {cartaSettings?.email && (
              <div className="flex items-center gap-1.5 max-w-[240px] px-3 py-1.5 rounded-full bg-gray-50 border border-gray-100 hover:border-gray-200 transition-colors">
                <Mail className="w-3.5 h-3.5 flex-shrink-0" style={{ color: themeColor }} />
                <span className="truncate">{cartaSettings.email}</span>
              </div>
            )}
          </div>
      )}

      {/* ── Hotfix #139 — Horario semanal expandible (desde md) ── */}
      {showHours && hours && (
        <div className="hidden md:block relative z-10 mx-8 lg:mx-auto lg:max-w-5xl mt-2 bg-white rounded-2xl shadow-xl border border-gray-200 p-4">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-bold text-gray-900 flex items-center gap-2">
              <Clock className="w-4 h-4" style={{ color: themeColor }} /> Horario semanal
            </h3>
            <button
              type="button"
              onClick={() => setShowHours(false)}
              className="min-w-[44px] min-h-[44px] flex items-center justify-center text-gray-400 hover:text-gray-600 transition-colors"
              aria-label="Cerrar horario"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          {weeklyHours}
        </div>
      )}

      {/* ── HOTFIX 308 — móvil: datos del local en el acordeón "Info y horarios" ── */}
      <div className="md:hidden relative z-10 -mt-4 mx-4 bg-white rounded-2xl shadow-xl border border-gray-200 overflow-hidden text-gray-700">
        <button
          type="button"
          onClick={() => setShowInfo(v => !v)}
          aria-expanded={showInfo}
          className="w-full min-h-[48px] px-4 flex items-center justify-between gap-3 text-left"
        >
          <span className="flex items-center gap-2 min-w-0">
            <Clock className="w-4 h-4 shrink-0" style={{ color: themeColor }} />
            <span className="text-sm font-bold text-gray-900 shrink-0">Info y horarios</span>
            <span className="text-xs text-gray-500 truncate">{todayHoursLabel}</span>
          </span>
          <ChevronDown className={`w-5 h-5 shrink-0 text-gray-500 transition-transform ${showInfo ? 'rotate-180' : ''}`} />
        </button>
        {showInfo && (
          <div className="px-4 pb-4 pt-3 space-y-2 text-[13px] border-t border-gray-100">
            {cartaSettings?.address && (
              <p className="flex items-start gap-2">
                <MapPin className="w-4 h-4 mt-0.5 shrink-0" style={{ color: themeColor }} />
                <span>{direccionConCiudad(cartaSettings.address, cartaSettings.city)}</span>
              </p>
            )}
            {cartaSettings?.phone && (
              <a href={`tel:${cartaSettings.phone.replace(/[^\d+]/g, '')}`} className="flex items-center gap-2 min-h-[44px]">
                <Phone className="w-4 h-4 shrink-0" style={{ color: themeColor }} />
                <span>{cartaSettings.phone}</span>
              </a>
            )}
            {cartaSettings?.email && (
              <p className="flex items-center gap-2 min-w-0">
                <Mail className="w-4 h-4 shrink-0" style={{ color: themeColor }} />
                <span className="truncate">{cartaSettings.email}</span>
              </p>
            )}
            {cartaSettings?.phone && (
              <a
                href={`https://wa.me/${cartaSettings.phone.replace(/\D/g, '')}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-4 min-h-[44px] rounded-full bg-[#25D366]/10 border border-[#128C7E]"
              >
                <MessageCircle className="w-4 h-4 text-[#25D366]" />
                <span className="font-medium text-[#128C7E]">WhatsApp</span>
              </a>
            )}
            {hours ? <div className="pt-1">{weeklyHours}</div> : <p className="text-gray-500">Horario no disponible</p>}
          </div>
        )}
      </div>

      {/* ── 3. Barra de búsqueda + Categorías (full-width sticky) — HOTFIX 308: el aviso de cerrado vive aquí, una sola vez */}
      <div className="sticky top-0 z-40 mt-3 shadow-sm border-b border-gray-200/80" style={{ backgroundColor: 'rgba(255,255,255,0.92)', backdropFilter: 'blur(24px) saturate(1.5)', WebkitBackdropFilter: 'blur(24px) saturate(1.5)' }}>
        {closedNotice && (
          <div role="status" className="px-4 py-2 text-[13px] font-medium text-center border-b" style={{ backgroundColor: '#FEF2F2', color: '#991B1B', borderColor: '#FECACA' }}>
            {closedNotice}
          </div>
        )}
        <div className="pt-3">
          <CartaNavbar
            searchQuery={search}
            onSearchChange={setSearch}
            categories={orderedCategories}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            themeColor={themeColor}
          />
        </div>
        {(orderedCategories.length > 1 || topProducts.length > 0) && (
          <div className="w-full px-4 md:px-6 pb-3 overflow-x-auto scrollbar-hide scroll-smooth flex gap-2" style={{ scrollSnapType: 'x proximity', scrollbarWidth: 'none' }}>
            {[
              ...(topProducts.length > 0 ? [{ id: TOP_TAB_ID, name: 'Los más pedidos', thumb: null as string | null, emoji: '🔥' }] : []),
              ...orderedCategories.map(cat => ({
                id: cat.id,
                name: titleCaseName(cat.name),
                thumb: cat.image ?? null,
                // Hotfix #140 — jerarquía: imagen → emoji por nombre → emoji derivado de producto → default
                emoji: getEmojiForCategory(cat.name) ?? cat.products.find(p => p.emoji)?.emoji ?? '🍽️',
              })),
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => {
                  setActiveTab(tab.id);
                  document.getElementById(tab.id === TOP_TAB_ID ? 'cat-top' : `cat-${tab.id}`)?.scrollIntoView({ behavior: 'smooth' });
                }}
                className={`shrink-0 whitespace-nowrap flex items-center gap-2 pl-2 pr-4 py-1.5 min-h-[44px] rounded-full text-sm font-semibold transition-colors duration-200 ${
                  activeTab === tab.id
                    ? 'text-white font-bold'
                    : 'bg-white border border-gray-200 text-gray-700 hover:border-gray-300 hover:bg-gray-50'
                }`}
                style={activeTab === tab.id ? { backgroundColor: themeColor } : undefined}
              >
                <span className={`w-7 h-7 rounded-full overflow-hidden flex items-center justify-center shrink-0 ${activeTab === tab.id ? 'ring-2 ring-white/60' : 'bg-gray-100'}`}>
                  {tab.thumb
                    ? <img src={tab.thumb} alt="" className="w-full h-full object-cover" loading="lazy" />
                    : <span className="text-sm leading-none">{tab.emoji}</span>
                  }
                </span>
                {tab.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* ── 4. Split-view: Productos + Carrito ─────────── */}
      <div className="w-full flex flex-col lg:flex-row min-h-screen">

        {/* ── Columna izquierda: Productos ── */}
        {/* HOTFIX #239 — pb-24 condicional cuando la barra flotante está
            visible (carrito ≥ 1) para que no tape el último producto ni su
            botón +; en desktop (sin barra) se restaura el padding base. */}
        <div className={`w-full lg:w-[65%] xl:w-[70%] p-4 md:p-6 space-y-4 bg-gray-50 ${totalCartQty > 0 ? 'pb-24 lg:pb-6' : ''}`}>

        {/* Chips de filtro por etiqueta */}
        {availableTags.length > 0 && (
          <div className="space-y-2">
            <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-hide -mx-1 px-1">
              {/* HOTFIX 308: filtro activo con el color del local; 44 px de alto */}
              <button
                onClick={() => setActiveTag(null)}
                className={`shrink-0 px-4 min-h-[44px] rounded-full text-sm font-medium border transition-colors ${
                  !activeTag ? 'text-white border-transparent' : 'bg-white border-gray-200 text-gray-700 hover:border-gray-300 hover:bg-gray-50'
                }`}
                style={!activeTag ? { backgroundColor: themeColor } : undefined}
              >
                Todos
              </button>
              {availableTags.map(tag => {
                const cfg = TAG_CONFIG[tag];
                if (!cfg) return null;
                return (
                  <button
                    key={tag}
                    onClick={() => setActiveTag(activeTag === tag ? null : tag)}
                    className={`shrink-0 px-4 min-h-[44px] rounded-full text-sm font-medium
                      transition-colors flex items-center gap-1 border active:scale-95
                      ${ activeTag === tag
                        ? 'text-white border-transparent'
                        : 'bg-white border-gray-200 text-gray-700 hover:border-gray-300 hover:bg-gray-50'
                      }`}
                    style={activeTag === tag ? { backgroundColor: themeColor } : undefined}
                  >
                    {cfg.emoji} {cfg.label}
                  </button>
                );
              })}
            </div>
            {/* Contador de resultados cuando hay filtro activo */}
            {activeTag && (
              <p className="text-xs text-gray-500 px-1">
                {filteredCount === 0
                  ? 'Sin productos con este filtro'
                  : `${filteredCount} producto${filteredCount !== 1 ? 's' : ''} encontrado${filteredCount !== 1 ? 's' : ''}`
                }
              </p>
            )}
          </div>
        )}

        {/* HOTFIX 308 — fila "Los más pedidos" (top 6 por ventas de 30 días, calculado en el backend) */}
        {showTopRow && (
          <div id="cat-top" className="scroll-mt-40">
            <div className="mt-4 mb-3 flex items-center gap-2">
              <span className="w-1 h-6 rounded-full" style={{ backgroundColor: themeColor }} />
              <h2 className="text-lg font-bold text-gray-900">🔥 Los más pedidos</h2>
            </div>
            {/* móvil: fila deslizable; desde md: grilla como las categorías (2 y 3 columnas) */}
            <div className="flex gap-3 overflow-x-auto scrollbar-hide snap-x snap-mandatory scroll-px-4 -mx-4 px-4 pb-1 md:mx-0 md:px-0 md:scroll-px-0 md:grid md:grid-cols-2 xl:grid-cols-3 md:gap-4 md:items-start md:overflow-visible" style={{ scrollbarWidth: 'none' }}>
              {topProducts.map((product, idx) => (
                <div key={product.id} className="snap-start shrink-0 w-[78%] sm:w-[300px] md:w-auto">
                  <ProductCard
                    product={product}
                    quantity={cartQtyMap[product.id] ?? 0}
                    themeColor={themeColor}
                    isBusinessOpen={canOrder ? isOpen : false}
                    index={idx}
                    sizes={SIZES_FILA_TOP}
                    prioritaria={fotosPrioritarias.has(product.id)}
                    onAdd={() => (needsSelector(product) ? setSelected(product) : addToCart(product))}
                    onRemove={() => updateCartItem(product.id, -1)}
                    onClick={() => setSelected(product)}
                  />
                </div>
              ))}
            </div>
          </div>
        )}

        {filtered.map(cat => (
          <div key={cat.id} id={`cat-${cat.id}`} className="scroll-mt-40">
            <div className="mt-8 mb-4 flex items-center gap-2">
              <span className="w-1 h-6 rounded-full" style={{ backgroundColor: themeColor }} />
              <h2 className="text-lg font-bold text-gray-900">{titleCaseName(cat.name)}</h2>
              <span className="text-xs text-gray-500 ml-auto">{cat.products.length} producto{cat.products.length !== 1 ? 's' : ''}</span>
            </div>
            {/* HOTFIX 308: 3 columnas desde 1280 px; items-start para que la tarjeta compacta no se estire */}
            <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-3 gap-3 md:gap-4 items-start">
              {cat.products.map((product, idx) => (
                <ProductCard
                  key={product.id}
                  product={product}
                  quantity={cartQtyMap[product.id] ?? 0}
                  themeColor={themeColor}
                  isBusinessOpen={canOrder ? isOpen : false}
                  index={idx}
                  prioritaria={!showTopRow && fotosPrioritarias.has(product.id)}
                  onAdd={() => (needsSelector(product) ? setSelected(product) : addToCart(product))}
                  onRemove={() => updateCartItem(product.id, -1)}
                  onClick={() => setSelected(product)}
                />
              ))}
            </div>
          </div>
        ))}

        {filtered.length === 0 && (search || activeTag) && (
          <p className="text-center text-gray-600 py-12">
            {search
              ? `Sin resultados para "${search}"`
              : `Sin productos con el filtro "${TAG_CONFIG[activeTag!]?.label ?? activeTag}"`
            }
          </p>
        )}
        </div>{/* ── fin columna izquierda ── */}

        {/* ── Columna derecha: Carrito desktop ── */}
        <div className="hidden lg:flex lg:w-[35%] xl:w-[30%] flex-col bg-gray-50 border-l border-gray-200 sticky top-0 h-screen">
          {/* Header */}
          <div className="px-5 py-4 border-b border-gray-100" style={{ background: `linear-gradient(135deg, ${themeColor}, ${darkenColor(themeColor, 40)})` }}>
            <h3 className="font-bold text-xl text-white flex items-center gap-2">
              <ShoppingCart className="w-5 h-5" />
              Mi Pedido
              {totalCartQty > 0 && (
                <span key={totalCartQty} className="bw-badge-pulse bw-cart-badge text-xs px-2 py-0.5 rounded-full font-semibold bg-white/25 text-white backdrop-blur">
                  {totalCartQty}
                </span>
              )}
            </h3>
          </div>
          {/* Items (scrollable) */}
          <div className="flex-1 overflow-y-auto p-6">
          {cart.length === 0 ? (
            /* Hotfix #197 — carrito vacío como invitación cálida (CTA suave hacia las categorías) */
            <div className="flex flex-col items-center justify-center h-full text-center px-4 py-10">
              <div
                className="w-16 h-16 rounded-full flex items-center justify-center mb-4 text-3xl select-none"
                style={{ backgroundColor: `${themeColor}12`, border: `1px solid ${themeColor}2e` }}
                aria-hidden="true"
              >
                🍽️
              </div>
              <p className="text-gray-800 text-lg font-extrabold">Aún no agregas nada…</p>
              <p className="text-gray-500 text-sm mt-2 leading-relaxed max-w-[240px]">
                Elige tus favoritos y nosotros nos encargamos del resto.
              </p>
              <button
                type="button"
                onClick={() => {
                  const first = document.querySelector<HTMLElement>('[id^="cat-"]');
                  if (first) first.scrollIntoView({ behavior: 'smooth', block: 'start' });
                }}
                className="mt-5 px-6 py-3 rounded-full text-white text-sm font-bold transition-all hover:-translate-y-[1px] active:scale-[0.97]"
                style={{ background: `linear-gradient(135deg, ${themeColor}, ${darkenColor(themeColor, 40)})`, boxShadow: `0 6px 18px ${themeColor}40` }}
              >
                Explora el menú 👇
              </button>
            </div>
          ) : (
            <div className="space-y-0">
              {cart.map((item, idx) => (
                <div key={`${item.product.id}-${idx}`} className={`flex items-center gap-3 py-3 rounded-xl px-2 -mx-2 transition-colors hover:bg-gray-50 ${idx < cart.length - 1 ? 'border-b border-gray-100' : ''}`}>
                  <div className="w-10 h-10 rounded-lg bg-gray-100 shrink-0 flex items-center justify-center overflow-hidden">
                    {item.product.image
                      ? <FotoCarta src={item.product.image} variants={item.product.imageVariants} sizes="40px" alt="" width={40} height={40} className="w-full h-full object-cover" />
                      : <span className="text-lg">{item.product.emoji ?? '🍽️'}</span>
                    }
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-gray-900 truncate">{titleCaseName(item.product.name)}</p>
                    {/* HOTFIX #233 (F3) — modifiers seleccionados con su delta */}
                    {(item.modifiers?.length ?? 0) > 0 && (
                      <div className="mt-0.5">
                        {item.modifiers!.map(m => (
                          <p key={`${item.product.id}-${m.optionId}`} className="text-[11px] leading-tight text-gray-500">
                            · {m.name}{m.priceAdjustment !== 0 ? ` (+${fmtCLP(m.priceAdjustment)})` : ''}
                          </p>
                        ))}
                      </div>
                    )}
                    {item.notes && (
                      <p className="text-[11px] italic text-gray-400 truncate">✎ {item.notes}</p>
                    )}
                    <p className="text-xs text-gray-500" style={{ color: themeColor }}>{fmtCLP(cartUnitPrice(item))} c/u</p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      onClick={() => updateCartItem(item.product.id, -1)}
                      className="w-8 h-8 rounded-full border border-gray-200 flex items-center justify-center hover:border-gray-300 transition-colors bg-white"
                    >
                      {item.quantity === 1
                        ? <Trash2 className="w-3.5 h-3.5 text-red-400" />
                        : <Minus className="w-3.5 h-3.5 text-gray-400" />
                      }
                    </button>
                    <span className="w-5 text-center font-bold text-sm text-gray-900">{item.quantity}</span>
                    <button
                      onClick={() => updateCartItem(item.product.id, +1)}
                      className="w-8 h-8 rounded-full flex items-center justify-center text-white transition-all active:scale-95 shadow-sm"
                      style={{ backgroundColor: themeColor }}
                    >
                      <Plus className="w-3.5 h-3.5 text-white" />
                    </button>
                  </div>
                  <span className="text-sm font-bold text-gray-900 shrink-0 w-16 text-right">
                    {fmtCLP(cartUnitPrice(item) * item.quantity)}
                  </span>
                </div>
              ))}
            </div>
          )}
          </div>
          {/* Footer fijo */}
          {cart.length > 0 && (
            <div className="p-6 bg-white border-t border-gray-200 mt-auto">
              <div className="flex justify-between items-center mb-4">
                <span className="text-lg font-bold text-gray-900">Total</span>
                <span className="text-xl font-extrabold" style={{ color: themeColor }}>{fmtCLP(totalCartAmt)}</span>
              </div>
              <button
                onClick={() => setShowCart(true)}
                className="w-full py-4 rounded-xl text-white font-extrabold text-lg tracking-wide hover:scale-[1.02] hover:-translate-y-[1px] transition-all duration-200"
                style={{ background: `linear-gradient(135deg, ${themeColor}, ${darkenColor(themeColor, 40)})`, boxShadow: `0 8px 24px ${themeColor}55` }}
              >
                Ver mi pedido →
              </button>
            </div>
          )}
          {cart.length === 0 && (
            <div className="p-6 bg-white border-t border-gray-200 mt-auto">
              <button
                disabled
                className="w-full py-4 rounded-xl bg-gray-300 text-white font-extrabold text-lg tracking-wide cursor-not-allowed shadow-none transition-all duration-200"
              >
                Completar pedido →
              </button>
            </div>
          )}
        </div>
      </div>{/* ── fin split-view ── */}

    {/* ── Footer: redes sociales + powered by ── */}
    <footer className="relative z-10 mx-4 md:mx-8 lg:mx-auto lg:max-w-5xl mt-10 mb-28 lg:mb-12 py-6 border-t border-white/10 flex flex-col items-center gap-4">
      {(cartaSettings?.instagram || cartaSettings?.facebook || cartaSettings?.website) && (
        <div className="flex items-center gap-3">
          {cartaSettings?.instagram && (
            <a
              href={cartaSettings.instagram.startsWith('http') ? cartaSettings.instagram : `https://instagram.com/${cartaSettings.instagram}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Instagram"
              className="w-10 h-10 rounded-full flex items-center justify-center border border-white/15 bg-white/5 hover:bg-white/15 hover:border-white/30 transition-all"
            >
              <Instagram className="w-4 h-4 text-white/80" />
            </a>
          )}
          {cartaSettings?.facebook && (
            <a
              href={cartaSettings.facebook.startsWith('http') ? cartaSettings.facebook : `https://facebook.com/${cartaSettings.facebook}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Facebook"
              className="w-10 h-10 rounded-full flex items-center justify-center border border-white/15 bg-white/5 hover:bg-white/15 hover:border-white/30 transition-all"
            >
              <Facebook className="w-4 h-4 text-white/80" />
            </a>
          )}
          {cartaSettings?.website && (
            <a
              href={cartaSettings.website.startsWith('http') ? cartaSettings.website : `https://${cartaSettings.website}`}
              target="_blank"
              rel="noopener noreferrer"
              aria-label="Sitio web"
              className="w-10 h-10 rounded-full flex items-center justify-center border border-white/15 bg-white/5 hover:bg-white/15 hover:border-white/30 transition-all"
            >
              <Globe className="w-4 h-4 text-white/80" />
            </a>
          )}
        </div>
      )}
      {/* Hotfix #194 — branding visible con micro-CTA (el loop viral) */}
      <div className="w-full flex flex-col items-center gap-1.5 pt-2">
        <a
          href="https://www.bullwebchile.com"
          target="_blank"
          rel="noopener noreferrer"
          className="text-sm text-white/60 hover:text-white/90 transition-colors tracking-wide"
        >
          Carta digital por <span className="font-bold text-white/80">BullWeb</span>
        </a>
        <a
          href="https://www.bullwebchile.com"
          target="_blank"
          rel="noopener noreferrer"
          className="text-xs text-white/45 hover:text-white/75 transition-colors"
        >
          ¿Quieres esto en tu restaurante? <span className="underline underline-offset-2">→</span>
        </a>
      </div>
    </footer>
      </>)}

    {/* HOTFIX 308: se quitó el botón flotante viejo (CartaFloatingCart): quedaba anclado al final del
        documento por el transform de .bw-reveal y duplicaba la barra de abajo */}

      {/* HOTFIX #239 — barra flotante full-width SIEMPRE visible al agregar
          ítems (portal a document.body: inmune al containing-block que el
          reveal #197/#206 impone sobre los fixed dentro del árbol de la
          carta). Reutiliza el handler setShowCart y los cálculos previos
          (totalCartQty / totalCartAmt) — cero lógica nueva de pedido. */}
      {!showCart && !selected && ( /* LOTE-UX1-CARTA (#3/#4): con el detalle del producto abierto la barra no tapa el boton Agregar */
        <CartaFloatingBar
          count={totalCartQty}
          total={totalCartAmt}
          themeColor={themeColor}
          onClick={() => setShowCart(true)}
        />
      )}

      {/* Cart Sheet */}
      {showCart && (
        <CartSheet
          cart={cart}
          tableNumber={mesaNumber}
          tenantSlug={tenantSlug}
          themeColor={themeColor}
          paymentMethods={cartaSettings?.paymentMethods ?? FALLBACK_PAYMENT_METHODS}
          paymentMethodsRetiro={cartaSettings?.paymentMethodsRetiro}
          paymentMethodsDelivery={cartaSettings?.paymentMethodsDelivery}
          mercadoPago={cartaSettings?.mercadoPago}
          whatsapp={cartaSettings?.whatsapp}
          couponsEnabled={cartaSettings?.couponsEnabled === true}
          onClose={() => setShowCart(false)}
          onUpdate={updateCartItem}
          notas={diseno ? { onDelta: deltaLinea, onNota: notaLinea, fono: fonoWa } : null}
          onOrderSuccess={() => {
            setCart([]);
            try { localStorage.removeItem(cartKey); } catch { /* ignore */ }
          }}
          tableId={qrTable?.id ?? null}
          orderingBlocked={orderingBlocked}
        />
      )}

      {/* HOTFIX 304 (B5-10): QR viejo con un número repetido en el local -> el cliente elige su salón (portal z-100) */}
      {!qrTable && tableChoices.length > 1 && createPortal(
        <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-labelledby="bw-mesa-elegir">
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <h2 id="bw-mesa-elegir" className="text-lg font-bold text-gray-900">¿Dónde estás sentado?</h2>
            <p className="mt-1 text-sm text-gray-600">Hay más de una mesa {tableChoices[0].number}. Elige tu salón para que el pedido llegue a tu mesa.</p>
            <div className="mt-4 flex flex-col gap-2">
              {tableChoices.map(t => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => pickTable(t.id)}
                  className="min-h-[48px] w-full rounded-xl px-4 text-base font-bold text-white"
                  style={{ backgroundColor: themeColor }}
                >
                  Mesa {t.number}{t.section ? ` · ${t.section}` : ''}
                </button>
              ))}
            </div>
          </div>
        </div>,
        document.body,
      )}

      {/* Modal detalle producto — estilo premium Rappi/UberEats */}
      {selected && (() => {
        // HOTFIX #233 (F3) — resetea también el selector de modifiers al cerrar
        const resetAndClose = () => { setSelected(null); setModalQty(1); setSelectedModOptions({}); setItemNote(''); setModsError(null); };
        // Grupos del producto presente (tolera campo ausente)
        const modGroups = gruposElegibles(selected);
        // Valida required/minSelect por grupo; devuelve el primer mensaje de error
        // LOTE-UX1-CARTA (#4): devuelve tambien el grupo que falta, para llevar al cliente hasta el
        const validateGroups = (): { msg: string; groupId: string } | null => {
          for (const g of modGroups) {
            const selCount = (selectedModOptions[g.id] ?? []).length;
            const min = g.required ? Math.max(1, g.minSelect) : g.minSelect;
            if (selCount < min) {
              return { groupId: g.id, msg: min <= 1
                ? `Elige una opción en "${g.name}"`
                : `Elige al menos ${min} opciones en "${g.name}"` };
            }
          }
          return null;
        };
        // el aviso se muestra mientras siga faltando algo (al elegir la opcion desaparece solo)
        const modsErrorVivo = modsError ? (validateGroups()?.msg ?? null) : null;
        // Selección aplanada → formato CartItem.modifiers (delta solo display)
        const currentMods = modGroups.flatMap(g =>
          (selectedModOptions[g.id] ?? []).map(oid => {
            const opt = g.options.find(o => o.id === oid)!;
            return { groupId: g.id, optionId: opt.id, name: opt.name, priceAdjustment: opt.priceAdjustment };
          })
        );
        const modsDelta = currentMods.reduce((s, m) => s + m.priceAdjustment, 0);
        return (
          <VentanaProducto titulo={titleCaseName(selected.name)} onClose={resetAndClose} pie={(
              /* ── Barra de acción inferior: fija al pie, fuera del scroll ── */
              <div className="p-4 md:p-6 border-t border-gray-100">
                {/* LOTE-UX1-CARTA (#4): el aviso va arriba de la fila, a todo el ancho; ya no aplasta el boton Agregar */}
                {modsErrorVivo && selected.available !== false && canOrder && (
                  <p role="alert" data-testid="modal-aviso-obligatorio" className="mb-3 text-red-600 text-sm font-semibold text-center">{modsErrorVivo}</p>
                )}
                {selected.available !== false && canOrder ? (
                  <div className="flex items-center gap-4">
                    {/* Stepper */}
                    <div className="flex items-center gap-3 bg-gray-100 rounded-full px-2 py-1">
                      <button
                        onClick={() => setModalQty(q => Math.max(1, q - 1))}
                        className={`${diseno ? 'w-11 h-11' : 'w-10 h-10'} rounded-full bg-white shadow-sm flex items-center justify-center font-bold text-lg hover:bg-gray-50 transition-colors`}
                        style={{ color: themeColor }}
                      >
                        <Minus className="w-5 h-5" />
                      </button>
                      <span className="font-bold text-gray-900 w-8 text-center text-lg">{modalQty}</span>
                      <button
                        onClick={() => setModalQty(q => q + 1)}
                        className={`${diseno ? 'w-11 h-11' : 'w-10 h-10'} rounded-full shadow-sm flex items-center justify-center text-white font-bold text-lg transition-colors`}
                        style={{ backgroundColor: themeColor }}
                      >
                        <Plus className="w-5 h-5" />
                      </button>
                    </div>
                    {/* Botón Agregar — HOTFIX #233 (F3): valida obligatorios y
                        muestra el precio con el delta de las opciones elegidas
                        (solo display; el precio de verdad lo fija el servidor) */}
                    <button
                      onClick={() => {
                        const err = validateGroups();
                        if (err) {
                          setModsError(err.msg);
                          document.getElementById(`bw-grupo-${err.groupId}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                          return;
                        }
                        addToCart(selected, currentMods.length > 0 ? currentMods : undefined, itemNote, modalQty);
                        resetAndClose();
                      }}
                      className="flex-1 min-h-[44px] py-3 rounded-xl text-white font-extrabold text-lg whitespace-nowrap hover:scale-[1.02] transition-all duration-200"
                      style={{ background: `linear-gradient(135deg, ${themeColor}, ${darkenColor(themeColor, 40)})`, boxShadow: `0 8px 24px ${themeColor}55` }}
                    >
                      Agregar {fmtCLP((selected.price + modsDelta) * modalQty)}
                    </button>
                  </div>
                ) : !canOrder ? (
                  <div
                    className="w-full flex items-center justify-center gap-2 py-3 rounded-xl font-semibold"
                    style={{ backgroundColor: 'rgba(239,68,68,0.1)', color: '#f87171', border: '1px solid rgba(239,68,68,0.2)' }}
                  >
                    <Clock className="w-4 h-4" />
                    {isOpen === false ? (nextChange ? `Cerrado · ${nextChange}` : 'Negocio cerrado') : 'No recibe pedidos ahora'}
                  </div>
                ) : null}
              </div>
          )}>
              {/* ── Cabecera: Imagen o Emoji ── */}
              <div className="relative">
                {selected.image ? (
                  <FotoCarta
                    key={selected.id}
                    src={selected.image}
                    variants={selected.imageVariants}
                    sizes="(min-width: 768px) 512px, 100vw"
                    alt={selected.name}
                    width={640}
                    height={256}
                    className="w-full h-64 object-cover rounded-b-2xl"
                    onFail={el => { el.style.display = 'none'; }}
                  />
                ) : diseno ? (
                  <div className="h-14" aria-hidden="true" />
                ) : (
                  <div className="w-full h-64 bg-gray-50 flex items-center justify-center text-8xl rounded-b-2xl">
                    {selected.emoji ?? '🍽️'}
                  </div>
                )}
              </div>

              {/* ── Info del producto ── */}
              <div className="p-6">
                <h2 className="text-2xl font-extrabold text-gray-900">
                  {titleCaseName(selected.name)}
                </h2>
                {selected.description && (
                  <p className="text-gray-500 mt-2 leading-relaxed">{selected.description}</p>
                )}
                {selected.tags && selected.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-3">
                    {selected.tags.map((tag: string) => (
                      <ProductTag key={tag} tag={tag} />
                    ))}
                  </div>
                )}
                {selected.available === false && (
                  <span className="inline-block mt-3 text-xs font-medium text-gray-400 px-2 py-1 rounded-full bg-gray-100">
                    {selected.soldOut ? 'Agotado' : 'No disponible hoy'}
                  </span>
                )}
                <p
                  className={`text-3xl font-bold mt-4 ${selected.available === false ? 'text-gray-400 line-through' : 'text-gray-900'}`} /* HOTFIX 308: precio en negrita sin píldora */
                >
                  {/* LOTE 323 (B5-19): precio con promocion vigente y el de lista tachado */}
                  {selected.available !== false && (selected as any).promoPrice != null
                    ? <><span className="text-orange-600">{fmtCLP((selected as any).promoPrice)}</span>{' '}<span className="text-base text-gray-400 line-through font-normal">{fmtCLP(selected.price)}</span></>
                    : fmtCLP(selected.price)}
                </p>
                {(selected as any).promoLabel && selected.available !== false && (
                  <span className="inline-block mt-2 text-xs font-bold text-orange-700 bg-orange-100 px-2 py-1 rounded">{(selected as any).promoLabel}</span>
                )}

                {/* ── HOTFIX #233 (F3) — Selector de modificadores ── */}
                {modGroups.length > 0 && (
                  <div className="mt-5 space-y-5 text-left">
                    {modGroups.map(g => {
                      const selCount = selectedModOptions[g.id]?.length ?? 0;
                      const atMax = selCount >= Math.max(1, g.maxSelect);
                      return (
                        <div key={g.id} id={`bw-grupo-${g.id}`} className="scroll-mt-6">
                          <div className="flex items-baseline justify-between gap-2">
                            <h3 className="font-bold text-gray-900">{g.name}</h3>
                            <span className="text-xs text-gray-500">
                              {g.required ? 'Obligatorio' : 'Opcional'}
                              {g.maxSelect > 1 ? ` · máx ${g.maxSelect}` : ''}
                            </span>
                          </div>
                          <div className="mt-2 grid gap-2">
                            {g.options.map(o => {
                              const isSel = (selectedModOptions[g.id] ?? []).includes(o.id);
                              return (
                                <button
                                  key={o.id}
                                  type="button"
                                  disabled={!isSel && atMax}
                                  onClick={() => toggleModOption(g, o)}
                                  className={`flex items-center justify-between w-full px-3 py-2.5 ${diseno ? 'min-h-[44px] ' : ''}rounded-xl border text-sm font-medium transition-colors ${
                                    isSel
                                      ? 'border-transparent text-white'
                                      : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300 disabled:opacity-40 disabled:cursor-not-allowed'
                                  }`}
                                  style={isSel ? { backgroundColor: themeColor } : undefined}
                                >
                                  <span className="flex items-center gap-2">
                                    <span className={`w-4 h-4 rounded-${g.maxSelect > 1 ? 'md' : 'full'} border flex items-center justify-center text-[10px] ${isSel ? 'border-white bg-white/20' : 'border-gray-300'}`}>
                                      {isSel ? '✓' : ''}
                                    </span>
                                    {o.name}
                                  </span>
                                  {o.priceAdjustment !== 0 && (
                                    <span className={isSel ? 'font-bold' : 'text-gray-500 font-semibold'}>
                                      {o.priceAdjustment > 0 ? '+' : ''}{fmtCLP(o.priceAdjustment)}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                    {/* Nota por ítem (opcional) */}
                    {!diseno && <div>
                      <h3 className="font-bold text-gray-900 mb-2">Nota para la cocina</h3>
                      <input
                        type="text"
                        value={itemNote}
                        onChange={e => setItemNote(e.target.value)}
                        maxLength={300}
                        placeholder="Ej: sin cebolla, término medio…"
                        className="w-full px-3 py-2.5 rounded-xl border border-gray-200 text-sm text-gray-700 focus:outline-none focus:border-gray-400"
                      />
                    </div>}
                  </div>
                )}
                {/* CARTA-NOTA: en la carta nueva la nota está en todos los productos, tengan o no opciones */}
                {diseno && selected.available !== false && canOrder && <div className="mt-5"><CampoNota valor={itemNote} onCambio={setItemNote} fono={fonoWa} unidades={modalQty} /></div>}
              </div>
          </VentanaProducto>
        );
      })()}
    </div>
  );
}

