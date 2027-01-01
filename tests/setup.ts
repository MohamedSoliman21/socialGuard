import { afterAll, beforeAll } from 'vitest';
import { connectToDatabase, disconnectFromDatabase } from '@socialguard/db';

beforeAll(async () => {
  process.env.SESSION_SECRET = 'test_session_secret_0123456789abcdef0123456789abcdef0123456789';
  process.env.ENCRYPTION_KEY = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
  process.env.OAUTH_SIGNING_SECRET = 'test_oauth_secret_0123456789abcdef0123456789abcdef0123456789';
  process.env.NEXT_PUBLIC_APP_URL = 'http://localhost:3000';
  process.env.WEB_ORIGIN = 'http://localhost:3000';
  process.env.RATE_LIMIT_ENABLED = 'true';
  process.env.DATABASE_URL = process.env.TEST_DATABASE_URL || 'pglite://memory';

  await connectToDatabase(process.env.DATABASE_URL);
});

afterAll(async () => {
  await disconnectFromDatabase();
});
