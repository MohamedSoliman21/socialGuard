import express, { type Express } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import cookieParser from 'cookie-parser';
import { errorMiddleware, getRequestId } from './lib/http';
import { authRouter } from './routes/auth';
import { oauthRouter, wellKnownRouter } from './routes/oauth';
import { organizationsRouter } from './routes/organizations';
import { invitationsRouter, membersRouter } from './routes/team';
import { socialAccountsRouter } from './routes/social-accounts';
import { postsRouter } from './routes/posts';
import { analyticsRouter } from './routes/analytics';
import { apiKeysRouter, oauthClientsRouter } from './routes/developers';
import { securityRouter, sessionsRouter } from './routes/security';
import { overviewRouter } from './routes/overview';
import { aiApprovalsRouter, aiProviderRouter, mcpRouter } from './routes/mcp';
import { graphqlRouter } from './routes/graphql';

export function createApp(): Express {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // 1. Hardened HTTP Security Headers via Helmet
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'none'"],
          frameAncestors: ["'none'"],
        },
      },
      frameguard: { action: 'deny' },
      hsts:
        process.env.NODE_ENV === 'production'
          ? { maxAge: 63072000, includeSubDomains: true, preload: true }
          : false,
      referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
      crossOriginResourcePolicy: { policy: 'same-origin' },
      crossOriginOpenerPolicy: { policy: 'same-origin' },
    })
  );

  // 2. Strict CORS allowlist for browser origins
  const allowedOrigins = new Set(
    [
      process.env.WEB_ORIGIN || 'http://localhost:3000',
      process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000',
      'http://localhost:3000',
      'http://127.0.0.1:3000',
    ].filter(Boolean)
  );

  app.use(
    cors({
      origin(origin, callback) {
        if (!origin || allowedOrigins.has(origin)) {
          callback(null, true);
        } else {
          callback(null, false);
        }
      },
      credentials: true,
      methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'Authorization', 'X-CSRF-Token', 'X-Organization-Id', 'X-Request-Id'],
    })
  );

  // 3. Request ID & no-store headers on all API responses
  app.use((req, res, next) => {
    const requestId = getRequestId(req);
    res.setHeader('X-Request-Id', requestId);
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    next();
  });

  // 4. Bounded JSON body parser & Cookie parser
  app.use(express.json({ limit: '512kb' }));
  app.use(cookieParser());

  // 5. Mounted API Routes
  app.use('/.well-known', wellKnownRouter);
  app.use('/api/auth', authRouter);
  app.use('/api/oauth', oauthRouter);
  app.use('/api/graphql', graphqlRouter);

  app.use('/api/v1', overviewRouter);
  app.use('/api/v1/organizations', organizationsRouter);
  app.use('/api/v1/members', membersRouter);
  app.use('/api/v1/invitations', invitationsRouter);
  app.use('/api/v1/social-accounts', socialAccountsRouter);
  app.use('/api/v1/posts', postsRouter);
  app.use('/api/v1/analytics', analyticsRouter);
  app.use('/api/v1/api-keys', apiKeysRouter);
  app.use('/api/v1/oauth-clients', oauthClientsRouter);
  app.use('/api/v1/security', securityRouter);
  app.use('/api/v1/sessions', sessionsRouter);
  app.use('/api/v1/mcp', mcpRouter);
  app.use('/api/v1/ai/approvals', aiApprovalsRouter);
  app.use('/api/v1/ai/provider', aiProviderRouter);

  // 6. Uniform 404 for unknown API paths
  app.use((req, res) => {
    res.status(404).json({
      error: {
        code: 'NOT_FOUND',
        message: 'API endpoint not found',
        requestId: getRequestId(req),
      },
    });
  });

  // 7. Centralized sanitized error handler
  app.use(errorMiddleware);

  return app;
}
