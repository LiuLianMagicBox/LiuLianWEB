import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { htmlHeadPlugin } from './tools/vite/html-head.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const frontend = resolve(here, 'frontend');
const pageNames = [
  'index',
  'login',
  'account',
  'mail',
  'roller',
  'events',
  'guild-manager',
  'admin',
  'cloudflare',
  'remote',
  'chromium',
  'vless-tunnel',
  'files',
  'share',
  'terms',
  '404',
];

// The website is a multi page React app: every HTML entry keeps the URL the
// Express routes already guard (`/login.html`, `/admin.html`, ...), while all
// of them mount the same React bundle through `src/main.jsx`.
export default defineConfig({
  root: frontend,
  publicDir: resolve(frontend, 'static'),
  plugins: [react(), htmlHeadPlugin()],
  esbuild: { legalComments: 'inline' },
  build: {
    outDir: resolve(here, 'public'),
    emptyOutDir: true,
    rollupOptions: {
      input: Object.fromEntries(
        pageNames.map(name => [name, resolve(frontend, `${name}.html`)]),
      ),
      output: {
        banner(chunk) {
          if (!chunk.moduleIds.some(id => id.includes('/@novnc/novnc/core/rfb.js'))) return '';
          const dir = resolve(here, 'node_modules/@novnc/novnc');
          const { version } = JSON.parse(readFileSync(resolve(dir, 'package.json'), 'utf8'));
          const pako = readFileSync(resolve(dir, 'vendor/pako/LICENSE'), 'utf8');
          return `/*! noVNC © The noVNC authors · https://mozilla.org/MPL/2.0/
Source: https://registry.npmjs.org/@novnc/novnc/-/novnc-${version}.tgz
${pako}*/`;
        },
      },
    },
  },
  server: {
    host: '127.0.0.1',
    port: 5173,
    fs: { allow: [frontend, resolve(here, 'node_modules'), resolve(here, '../shared/website')] },
    proxy: {
      '/api': {
        target: process.env.WEBSITE_DEV_PROXY || 'http://127.0.0.1:3000',
        changeOrigin: false,
        ws: true,
      },
      '/connect': {
        target: process.env.WEBSITE_DEV_PROXY || 'http://127.0.0.1:3000',
        changeOrigin: false,
        ws: true,
      },
    },
  },
});
