import { useLayoutEffect } from 'react';

const ID = 'carta-html';
/** LOTE 349-B: el servidor escribe la carta en el HTML (locales con el interruptor encendido) y la app queda oculta debajo hasta estar lista. */
export const retirarCartaHtml = () => document.getElementById(ID)?.remove();

/**
 * Retira la carta escrita por el servidor cuando la app ya tiene la suya. Espera a lo más `espera` ms por el horario y por las primeras
 * fotos, para que el cambio no parpadee. Sin ese bloque (interruptor apagado) no hace nada.
 */
export function RetirarCartaHtml({ listo = true, espera = 1500 }: { listo?: boolean; espera?: number }) {
  useLayoutEffect(() => {
    if (!document.getElementById(ID)) return;
    let vigente = true;
    const quitar = () => { if (vigente) retirarCartaHtml(); };
    const tope = window.setTimeout(quitar, espera);
    if (listo) {
      const fotos = Array.from(document.querySelectorAll<HTMLImageElement>('#root img[loading="eager"]'));
      Promise.all(fotos.map((f) => f.decode().catch(() => undefined))).then(quitar);
    }
    return () => { vigente = false; window.clearTimeout(tope); };
  }, [listo, espera]);
  return null;
}
