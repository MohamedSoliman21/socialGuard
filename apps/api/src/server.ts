import fs from 'fs';
import path from 'path';
import { connectToDatabase, disconnectFromDatabase } from '@socialguard/db';
import { createApp } from './app';
import { startScheduledPostWorker } from './lib/scheduler';

function loadRootEnv() {
  const candidates = [
    path.resolve(process.cwd(), '.env.local'),
    path.resolve(process.cwd(), '../../.env.local'),
  ];
  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue;
    const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed.slice(eq + 1).trim();
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
    break;
  }
}

async function main() {
  loadRootEnv();
  await connectToDatabase();

  const port = Number(process.env.API_PORT || 4000);
  const host = process.env.API_HOST || '0.0.0.0';
  const app = createApp();

  const server = app.listen(port, host, () => {
    console.log(`[SocialGuard API] Express listening on http://${host}:${port}`);
  });
  const stopScheduler = startScheduledPostWorker(60_000);

  const shutdown = async () => {
    stopScheduler();
    server.close(async () => {
      await disconnectFromDatabase();
      process.exit(0);
    });
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

main().catch((err) => {
  console.error('[SocialGuard API] Fatal startup error:', err);
  process.exit(1);
});
