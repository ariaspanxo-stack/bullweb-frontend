// LOTE-POST-CADENA: arqueo a ciegas en las tres pantallas de cierre (POS, Cajas y Ventas > Arqueos). Hasta escribir el conteo no se
// muestran apertura, ventas en efectivo, propinas en efectivo ni los totales que permiten deducirlas (total de ventas y de propinas).
export const OCULTO_HASTA_CONTAR = 'Se muestra al ingresar tu conteo';

export function isCash(methodName: string): boolean {
  return /efectivo|cash|contado/i.test(methodName);
}
