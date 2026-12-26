// LOTE-POST-CADENA: arqueo a ciegas en las tres pantallas de cierre (POS, Cajas y Ventas > Arqueos). Hasta escribir el conteo no se
// muestran apertura, ventas en efectivo, propinas en efectivo ni los totales que permiten deducirlas (total de ventas y de propinas).
import { useQuery } from '@tanstack/react-query';
import { localChannelsService } from '@/services/localChannelsService';

/** El backend que trae el ajuste "Arqueo a ciegas" tambien acepta el cierre sin conteo; el anterior exige el conteo para cerrar. */
export function useCierreSinConteo(): boolean {
  const { data } = useQuery({ queryKey: ['settings', 'local'], queryFn: () => localChannelsService.getLocal(), staleTime: 5 * 60 * 1000 });
  return typeof data?.arqueoACiegas === 'boolean';
}

export const OCULTO_HASTA_CONTAR = 'Se muestra al ingresar tu conteo';

export function isCash(methodName: string): boolean {
  return /efectivo|cash|contado/i.test(methodName);
}

// HOTFIX-ARQUEO (25-12): el arqueo a ciegas viene apagado por local. Sin cashHidden se muestra todo de inmediato y el conteo es opcional.
// LOTE-CAJERO-PERM: con el ajuste encendido, quien no tiene el permiso cash.view_expected recibe el turno abierto sin apertura, ventas ni propinas en efectivo
// (el servidor no envia esos campos y marca cashHidden). El panel solo mira lo que llego: nunca el rol ni los permisos guardados.
export const OCULTO = 'Oculto';

export function sinEfectivo(dato: unknown): boolean {
  return (dato as { cashHidden?: boolean } | null | undefined)?.cashHidden === true;
}

/** Conteo escrito y valido; con el, el servidor entrega el efectivo esperado del turno abierto. */
export function conteoEscrito(valor: string): number | null {
  const n = valor.trim() === '' ? NaN : Number(valor);
  return Number.isFinite(n) && n >= 0 ? n : null;
}
