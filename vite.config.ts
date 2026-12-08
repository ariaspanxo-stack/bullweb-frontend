import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';
import path from 'path';
import { execSync } from 'child_process';

// LOTE 346: __APP_VERSION__ = hash corto del commit (antes la fecha del build: dos builds del mismo commit daban bundles
// distintos). Orden: variable APP_VERSION (builds desde git archive, sin .git) -> git rev-parse --short HEAD -> 'sin-git'.
function appVersion(): string {
  const v = (process.env.APP_VERSION || '').trim();
  if (/^[0-9a-f]{7,40}$/i.test(v)) return v.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', { cwd: __dirname, stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'sin-git';
  }
}

// https://vite.dev/config/  // cache-bust: 2026-07-26-delivery-gigante
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const APP_VERSION = appVersion();

  return {
    define: {
      __APP_VERSION__: JSON.stringify(APP_VERSION),
    },
    plugins: [
      react(),
      // LOTE 346-B: /version.json con el mismo hash que __APP_VERSION__ (src/lib/versionCheck.ts lo compara). No entra al precache del SW.
      { name: 'bullweb-version-json', apply: 'build', generateBundle() { this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ version: APP_VERSION }) }); } },
      VitePWA({
        registerType: 'prompt',
        injectRegister: 'auto',
        strategies: 'injectManifest',
        srcDir: 'src',
        filename: 'sw.ts',
        includeAssets: ['logo.png', 'pwa-192.png', 'pwa-512.png', 'favicon.ico'],
        manifest: {
          name:             'BullWeb Chile',
          short_name:       'BullWeb',
          description:      'Sistema POS profesional',
          theme_color:      '#1B2B5E',
          background_color: '#0f172a',
          display:          'standalone',
          orientation:      'portrait',
          scope:            '/',
          start_url:        '/',
          lang:             'es',
          icons: [
            { src: '/pwa-192.png', sizes: '192x192', type: 'image/png' },
            { src: '/pwa-512.png', sizes: '512x512', type: 'image/png' },
            { src: '/pwa-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' },
          ],
        },
        injectManifest: {
          globPatterns: ['**/*.{js,css,html,ico,png,svg,woff2}'],
          maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        },
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, './src')
      }
    },
    server: {
      port: 5173,
      host: true,
      // PREVIEW LOCAL #180 (SIN COMMIT): proxy same-origin → API de producción.
      // El navegador habla con localhost (sin CORS); el proxy Node habla
      // servidor-a-servidor. PROHIBIDO deploy/build con este bloque presente.
      // H187: bloque COMENTADO para build/deploy conforme a esta misma regla
      // (descomentar solo para preview local, jamás commiteado activo).
      // proxy: {
      //   '/api': {
      //     target: 'https://app.bullwebchile.com',
      //     changeOrigin: true,
      //   },
      // },
    },
    build: {
      outDir: 'dist',
      sourcemap: false,
      charset: 'utf8',
      // chunkSizeWarningLimit: 600, // opcional, si quieres subir el umbral
      rollupOptions: {
        output: {
          // Separar librerías pesadas en chunks independientes.
          // Cada una se cachea por separado y (combinado con imports dinámicos)
          // solo se descarga cuando realmente se necesita.
          manualChunks: {
            // React core + router (base de la app, cache estable)
            'react-vendor': ['react', 'react-dom', 'react-router-dom'],

            // Gráficos: son enormes y se usan solo en dashboards/reports.
            // Separados para que no contaminen el bundle principal.
            'recharts': ['recharts'],
            'chart-vendor': ['chart.js', 'react-chartjs-2'],

            // Ofimática: pesados y de uso puntual (botones "Exportar").
            // Combinados con imports dinámicos, se cargan bajo demanda.
            'xlsx': ['xlsx'],
            'exceljs': ['exceljs'],

            // PDF
            'pdf-vendor': ['jspdf', 'jspdf-autotable'],

            // QR
            'qrcode-vendor': ['qrcode', 'qrcode.react'],
          }
        }
      }
    }
  };
});
