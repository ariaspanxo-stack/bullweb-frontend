// LOTE UX2-COBRO: mismo preview que vite.e2e.config.ts con otro nombre de archivo, para que el detener() del montaje
// compartido (busca 'vite.e2e.config' en la linea de comando) no baje el preview de un cluster propio.
export { default } from '../vite.e2e.config';
