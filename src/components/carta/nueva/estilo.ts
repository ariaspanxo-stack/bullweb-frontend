// REDISENO-CARTA — el pedido (CartSheet) y el seguimiento son oscuros y están en CartaDigital. Con el diseño nuevo se ven claros solo por CSS:
// ninguna línea de su lógica cambia. Aplica mientras <html> tenga data-carta-diseno (lo pone useTituloLocal).
const S = 'html[data-carta-diseno] [data-bw-sheet]:not([data-testid="carta-ventana"])';
export const ESTILO_CLARO = `
${S}{background-color:#fff!important;border-color:#e7e5e4!important;color:#1c1917}
${S} .text-white:not([style*="background"]):not([class*="bg-"]),${S} .text-white.bg-gray-800{color:#1c1917}
${S} button[style*="background"] svg.text-white{color:#fff!important}
${S} [class*="from-orange"]{background-image:none;background-color:var(--tema-carta)!important;box-shadow:none}
${S} .text-zinc-100{color:#1c1917}
${S} .text-gray-200,${S} .text-gray-300,${S} .text-zinc-200,${S} .text-zinc-300{color:#44403c}
${S} .text-gray-400,${S} .text-gray-500,${S} .text-gray-600,${S} .text-zinc-400,${S} .text-zinc-500{color:#57534e}
${S} .text-red-200,${S} .text-red-300,${S} .text-red-400{color:#b91c1c}
${S} .text-orange-200,${S} .text-orange-300,${S} .text-orange-400,${S} .text-orange-500{color:var(--tema-carta)}
${S} .text-green-300,${S} .text-green-400{color:#166534}
${S} [class*="bg-gray-800"],${S} .bg-gray-700{background-color:#f5f5f4}
${S} [class*="border-gray-"],${S} [class*="border-zinc-"]{border-color:#e7e5e4}
${S} [class*="bg-green-900"]{background-color:#f0fdf4}
${S} [style*="background-color: rgba(255, 255, 255"]{background-color:#fafaf9!important}
${S} [style*="rgba(255, 255, 255, 0.1)"]{border-color:#d6d3d1!important}
${S} [style*="solid rgba(255, 255, 255"]{border-color:#e7e5e4!important}
${S} input:not([type=checkbox]),${S} textarea{color:#1c1917!important;-webkit-text-fill-color:#1c1917!important;background-color:#fff!important;border-color:#a8a29e!important}
${S} [style*="background-color: rgb(24, 24, 27)"]{background-color:#fafaf9!important}
${S} [style*="rgba(255, 255, 255, 0.25)"]{border-color:#78716c!important}
${S} input::placeholder,${S} textarea::placeholder{color:#78716c!important;-webkit-text-fill-color:#78716c!important}
${S} input[type=checkbox]{border-color:#78716c!important;accent-color:var(--tema-carta)}
${S} button{min-height:44px;min-width:44px}
${S} button:has(>svg:only-child){display:flex;align-items:center;justify-content:center}
${S} .overflow-y-auto .font-semibold,${S} .overflow-y-auto p.font-medium{font-weight:700}
${S} p.truncate{white-space:normal;overflow:visible}
`;
/** Aviso "tienes un pedido en curso": siempre puesto (pocas reglas). ESTILO_CLARO solo se pone con el pedido abierto: sus selectores pesan al dibujar la carta. */
export const ESTILO_AVISO = `
html[data-carta-diseno] .text-orange-50,html[data-carta-diseno] .text-orange-100,html[data-carta-diseno] .text-orange-200{color:#7c2d12}
html[data-carta-diseno] .z-\\[55\\]>div{background-color:#fff7ed!important}
`;
