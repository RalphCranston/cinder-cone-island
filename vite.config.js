import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const certDir = path.resolve(__dirname, 'certs');
const keyPath = path.join(certDir, 'dev-key.pem');
const certPath = path.join(certDir, 'dev-cert.pem');

const useHttps = process.env.DISABLE_HTTPS !== '1' && fs.existsSync(keyPath) && fs.existsSync(certPath);

export default defineConfig({
  base: './',
  server: {
    host: true,
    port: 5173,
    https: useHttps
      ? {
          key: fs.readFileSync(keyPath),
          cert: fs.readFileSync(certPath),
        }
      : undefined,
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1200,
  },
});
