// SA-TRANSF-B: aviso de "Registrar pago" cuando el monto no es el de la ficha. El precio solo cambia en "Cambiar plan".
import { AlertTriangle } from 'lucide-react';

export function PriceNotice({ amount, fichaPrice }: { amount: string; fichaPrice?: number | null }) {
  const ficha = Number(fichaPrice ?? 0);
  if (!(ficha > 0) || !(Number(amount) > 0) || Number(amount) === ficha) return null;
  return (
    <p className="flex gap-2 text-sm text-amber-300" data-testid="sa-pago-aviso-monto">
      <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
      <span>El monto es distinto al precio de la ficha (<b>${ficha.toLocaleString('es-CL')}</b>). Se registra igual y no cambia el precio: eso se hace en "Cambiar plan".</span>
    </p>
  );
}
