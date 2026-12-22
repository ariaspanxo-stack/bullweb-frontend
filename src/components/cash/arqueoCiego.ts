// LOTE-POST-CADENA: arqueo a ciegas en las tres pantallas de cierre (POS, Cajas y Ventas > Arqueos). Hasta escribir el conteo no se
// muestran apertura, ventas en efectivo, propinas en efectivo ni los totales que permiten deducirlas (total de ventas y de propinas).
import { useAuthStore } from '@/store/authStore';

export const OCULTO_HASTA_CONTAR = 'Se muestra al ingresar tu conteo';

export function isCash(methodName: string): boolean {
  return /efectivo|cash|contado/i.test(methodName);
}

// Rol Cajero: ademas, con el turno abierto no ve el efectivo en Imprimir arqueo parcial, Exportar, /caja, Movimientos ni la lista de Cajas.
// Administrador, Gerente y los demas roles siguen viendo todo ahi. Misma regla de nombre que el backend (print-arqueo).
export const OCULTO = 'Oculto';

export function useEsCajero(): boolean {
  const rol = useAuthStore((s) => s.user?.role?.name ?? '');
  return /^cajer[oa]\b/i.test(String(rol).trim());
}
