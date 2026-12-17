import { useEffect, useState, type CSSProperties } from 'react';

// LOTE-UX1-IMG — fotos livianas de la carta pública (contrato de LOTE-IMG-1, campos opcionales del menú público).
// - Con variantes: srcset por ancho (w320/w640/w1080) + sizes; el navegador elige la más chica que cubre ancho × DPR
//   y, si ninguna alcanza, la mayor disponible.
// - Sin variantes (backend viejo o foto sin relleno): el original, igual que antes.
// - Si una variante falla (404, red): se cambia al original. Solo si el original también falla se avisa con onFail,
//   y el que llama decide (tarjeta sin foto, logo con iniciales, etc.). La carta nunca queda sin foto por una variante.
export type ImageVariants = { w320?: string; w640?: string; w1080?: string };

const ANCHOS = [320, 640, 1080] as const;

export function srcSetDe(v?: ImageVariants | null): string | undefined {
  if (!v) return undefined;
  const partes = ANCHOS.flatMap((w) => {
    const u = v[`w${w}` as keyof ImageVariants];
    return typeof u === 'string' && u ? [`${u} ${w}w`] : [];
  });
  return partes.length ? partes.join(', ') : undefined;
}

// src de respaldo dentro del modo variantes (navegadores sin srcset): la de 640 o la mayor que haya
function srcVariante(v: ImageVariants): string | undefined {
  return v.w640 ?? v.w1080 ?? v.w320;
}

export function FotoCarta({
  src,
  variants,
  sizes,
  alt,
  className,
  style,
  width,
  height,
  prioritaria = false,
  onFail,
}: {
  src: string;
  variants?: ImageVariants | null;
  sizes: string;
  alt: string;
  className?: string;
  style?: CSSProperties;
  width: number;
  height: number;
  prioritaria?: boolean; // logo, banner y primeras fotos visibles: sin carga diferida
  onFail?: (img: HTMLImageElement) => void;
}) {
  const srcSet = srcSetDe(variants);
  const [usarOriginal, setUsarOriginal] = useState(!srcSet);
  // otra foto u otras variantes: se vuelve a intentar con las variantes
  useEffect(() => { setUsarOriginal(!srcSet); }, [src, srcSet]);

  const conVariantes = !usarOriginal && !!srcSet;
  return (
    <img
      src={conVariantes ? srcVariante(variants!) : src}
      srcSet={conVariantes ? srcSet : undefined}
      sizes={conVariantes ? sizes : undefined}
      alt={alt}
      width={width}
      height={height}
      className={className}
      style={style}
      loading={prioritaria ? 'eager' : 'lazy'}
      decoding="async"
      fetchPriority={prioritaria ? 'high' : undefined}
      data-foto={conVariantes ? 'variante' : 'original'}
      onError={(e) => {
        if (conVariantes) setUsarOriginal(true);
        else onFail?.(e.currentTarget);
      }}
    />
  );
}
