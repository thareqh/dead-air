import { createReadStream, existsSync, statSync } from 'node:fs';
import { basename, join } from 'node:path';
import { defineConfig, type Plugin } from 'vitest/config';

/**
 * `npm run preview` also hands out the built APKs in apk/ (http://<this PC>:4173/<name>.apk), marked as
 * an Android app. Without the type, a phone's browser looks inside, sees a zip, and saves it as one.
 */
const apkDownloads = (): Plugin => ({
  name: 'apk-downloads',
  configurePreviewServer(server) {
    server.middlewares.use((req, res, next) => {
      const name = basename(decodeURIComponent((req.url ?? '').split('?')[0] ?? ''));
      if (!name.endsWith('.apk')) return next();
      const file = join(process.cwd(), 'apk', name);
      if (!existsSync(file)) return next();
      res.statusCode = 200;
      res.setHeader('Content-Type', 'application/vnd.android.package-archive');
      res.setHeader('Content-Disposition', `attachment; filename="${name}"`);
      res.setHeader('Content-Length', String(statSync(file).size));
      createReadStream(file).pipe(res);
    });
  },
});

// base './' so the build also loads from Capacitor's file-style origin.
export default defineConfig({
  base: './',
  plugins: [apkDownloads()],
  build: { target: 'es2022', chunkSizeWarningLimit: 4000 },
  test: { include: ['src/**/*.test.ts'], environment: 'node' },
});
