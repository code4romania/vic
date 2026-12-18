import * as Sentry from '@sentry/react-native';

// Error monitoring (Sentry project vic-mobile). The DSN comes from the build profile in eas.json
// (EXPO_PUBLIC_SENTRY_DSN, a public client key); local and development builds have none, so they send nothing.
const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN;

if (dsn && !__DEV__) {
  Sentry.init({
    dsn,
    environment: process.env.EXPO_PUBLIC_ENVIRONMENT,
    tracesSampleRate: 0.1,
  });
}

export { Sentry };
