// LOTE-UX1-CARTA: la misma configuracion de e2e/vite.e2e.config.ts con otro nombre de archivo, para el montaje propio con E2E_OFFSET.
// El detener() de las copias viejas de montaje.sh mata por patron todo 'vite preview ... vite.e2e.config' aunque escuche en otro puerto.
export { default } from './vite.e2e.config';
