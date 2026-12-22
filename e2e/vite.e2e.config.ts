// E2E-1: build y preview locales (127.0.0.1:5175 -> backend 4299). Solo para npm run e2e:local; dist del deploy no se toca.
import { defineConfig, mergeConfig, type ConfigEnv, type UserConfig } from 'vite';
import base from '../vite.config';

const OFF = Number(process.env.E2E_OFFSET || 0); // LOTE-UX1-CARTA: montaje propio en otros puertos
// INTEGRACION-1218: los puertos por variable de UX2-COBRO ganan sobre el desplazamiento
const target = `http://127.0.0.1:${process.env.E2E_BACKEND_PORT ?? 4299 + OFF}`;
export default defineConfig((env: ConfigEnv) => mergeConfig((base as (e: ConfigEnv) => UserConfig)(env), {
  build: { outDir: 'e2e/.dist', emptyOutDir: true },
  preview: {
    host: '127.0.0.1', port: Number(process.env.E2E_FRONT_PORT ?? 5175 + OFF), strictPort: true,
    // LOTE-CARTA-SHARE: con E2E_CARTA_SHARE=1 la carta pasa por el backend, igual que la ruta nueva de Nginx
    proxy: { '/api': target, '/uploads': target, '/socket.io': { target, ws: true }, ...(process.env.E2E_CARTA_SHARE === '1' ? { '^/carta/[^/?]+/?([?].*)?$': target } : {}) },
  },
}));
