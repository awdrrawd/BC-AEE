import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import pageCssPlugin from './vite-plugin-page-css.ts'
import packageJson from './package.json' with { type: 'json' }
import {fileURLToPath, URL} from "node:url";
import {readFileSync} from 'node:fs';

// Served from the Pages root so the loaders' @updateURL／@downloadURL resolve.
function emitLoadersPlugin() {
  return {
    name: 'emit-loaders',
    generateBundle(this: { emitFile: (file: { type: 'asset'; fileName: string; source: string }) => void }) {
      for (const fileName of ['loader.user.js', 'loader.local.user.js']) {
        const source = readFileSync(new URL(`./${fileName}`, import.meta.url), 'utf8');
        this.emitFile({ type: 'asset', fileName, source });
      }
    },
  };
}

function privateNetworkAccessPlugin() {
  const addHeader = (_req: unknown, res: { setHeader: (name: string, value: string) => void }, next: () => void) => {
    res.setHeader('Access-Control-Allow-Private-Network', 'true');
    res.setHeader('Access-Control-Expose-Headers', 'ETag, Last-Modified');
    next();
  };
  return {
    name: 'private-network-access-header',
    configureServer(server: { middlewares: { use: (fn: typeof addHeader) => void } }) {
      server.middlewares.use(addHeader);
    },
    configurePreviewServer(server: { middlewares: { use: (fn: typeof addHeader) => void } }) {
      server.middlewares.use(addHeader);
    },
  };
}

// https://vite.dev/config/
export default defineConfig({
  plugins: [privateNetworkAccessPlugin(), emitLoadersPlugin(), pageCssPlugin(), tailwindcss(), react()],
  base: './',
  define: {
    __AEE_VERSION__: JSON.stringify(packageJson.version),
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    cors: true,
  },
  preview: {
    cors: true,
  },
  build: {
    sourcemap: false,
    chunkSizeWarningLimit: 1000,
    rollupOptions: {
      input: 'src/main.tsx',
      output: {
        entryFileNames: 'assets/[name].js',
        chunkFileNames: 'assets/[name].js',
        assetFileNames: 'assets/[name].[ext]'
      },
    },
  },
})
