import * as Sentry from '@sentry/react';

// Error monitoring (Sentry project vic-web). The DSN is a public client key, so it can ship in the
// bundle; VITE_SENTRY_DSN overrides it. Only on the deployed sites, told apart by their host: local
// builds and previews send nothing.
const DEFAULT_DSN =
  'https://e2a0c32e70c8325b7d963d1207f9ba83@o375441.ingest.us.sentry.io/4512617037561856';

const ENVIRONMENTS: Record<string, string> = {
  'vic.ngohub.ro': 'production',
  'vic-staging.ngohub.ro': 'staging',
};

export function initSentry(): void {
  const environment = ENVIRONMENTS[window.location.hostname];
  if (!environment) return;

  Sentry.init({
    dsn: import.meta.env.VITE_SENTRY_DSN || DEFAULT_DSN,
    environment,
    tracesSampleRate: 0.1,
  });
}
