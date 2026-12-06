import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { IMAGES_DIR } from './server/db.js';
import { attachAuth, verifyCsrfForCookie } from './server/helpers.js';
import { authRouter } from './server/routes-auth.js';
import { socialRouter } from './server/routes-social.js';
import { musicRouter } from './server/routes-music.js';
import { adminRouter } from './server/routes-admin.js';
import { safeResolveInside } from './server/security.js';

async function startServer() {
  const app = express();
  const httpServer = http.createServer(app);
  const port = Number(process.env.PORT || 3000);
  const isProd = process.env.NODE_ENV === 'production';

  app.set('trust proxy', 1);
  app.use(express.json({ limit: '2mb' }));
  app.use(express.urlencoded({ extended: true }));

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  app.use(attachAuth);
  app.use('/api', verifyCsrfForCookie);

  // Serve uploaded cover/avatar images securely
  app.get('/uploads/images/:file', (req, res) => {
    const resolved = safeResolveInside(IMAGES_DIR, String(req.params.file || ''));
    if (!resolved || !fs.existsSync(resolved)) {
      return res.status(404).end();
    }
    res.sendFile(resolved);
  });

  // Mount real API modules
  app.use('/api', authRouter);
  app.use('/api', socialRouter);
  app.use('/api', musicRouter);
  app.use('/api/admin', adminRouter);

  // Global API error handler (e.g. Multer file size / format errors)
  app.use('/api', (err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    console.error('API Error:', err.message);
    res.status(400).json({ error: err.message || 'Error en la solicitud.' });
  });

  if (!isProd) {
    process.env.DISABLE_HMR = 'true';
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, ws: { server: httpServer } },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  httpServer.listen(port, '0.0.0.0', () => {
    console.log(`POMELIX server running on http://0.0.0.0:${port} (${isProd ? 'production' : 'development'})`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start POMELIX server:', err);
  process.exit(1);
});
