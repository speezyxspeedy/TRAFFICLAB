import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import express from 'express';
import { createServer as createViteServer } from 'vite';
import { getDb } from './server/database/db.js';
import { TrafficLabRepository } from './server/database/repository.js';
import { ReplayEngine } from './server/engines/replay_engine.js';
import { LoadTestEngine } from './server/engines/load_test_engine.js';
import { wsManager } from './server/websocket/ws_manager.js';
import { createApiRouter } from './server/api/router.js';

async function startServer() {
  const app = express();
  const server = http.createServer(app);

  // Initialize SQLite database, engines, and WebSocket server
  const db = getDb();
  const repo = new TrafficLabRepository(db);
  const replayEngine = new ReplayEngine(repo, wsManager);
  const loadTestEngine = new LoadTestEngine(repo, wsManager);

  wsManager.attach(server);

  app.use(express.json({ limit: '6mb' }));
  app.use('/api', createApiRouter(repo, replayEngine, loadTestEngine));

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexHtml = path.join(distDir, 'index.html');
      if (fs.existsSync(indexHtml)) {
        res.sendFile(indexHtml);
      } else {
        res.status(404).send('Build output not found. Run npm run build.');
      }
    });
  }

  const port = Number(process.env.PORT || 3000);
  server.listen(port, '0.0.0.0', () => {
    console.log(`TRAFFICLAB server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start TRAFFICLAB server:', err);
  process.exit(1);
});
