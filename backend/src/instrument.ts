import * as Sentry from '@sentry/nestjs';

// Error monitoring (Sentry project vic-backend). Imported first in main.ts, before anything else loads,
// so Sentry can instrument the HTTP server and the database driver. Only when SENTRY_DSN is set:
// staging and production get it from terraform; locally and in tests it stays off.
if (process.env.SENTRY_DSN) {
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.NODE_ENV,
    tracesSampleRate: 0.1,
  });
}
