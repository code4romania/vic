import { ExpoConfig } from '@expo/config-types';
import { config } from 'dotenv';

config(); // Load environment variables from .env file

// Google sign-in on iOS needs the reversed iOS client id as a URL scheme.
const googleIosClientId = process.env.EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID;
const googleIosUrlScheme = googleIosClientId
  ? `com.googleusercontent.apps.${googleIosClientId.replace('.apps.googleusercontent.com', '')}`
  : undefined;

// The Google plugin refuses to run without its id, so a local build without it simply has no
// Google native setup. Store builds get the ids from eas.json (or the EAS environment).
// A production build without them would ship a Google button that always fails: stop it here.
if (
  process.env.EXPO_PUBLIC_ENVIRONMENT === 'production' &&
  (!process.env.EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID || !googleIosClientId)
) {
  throw new Error(
    'Production build without EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID / EXPO_PUBLIC_GOOGLE_IOS_CLIENT_ID: ' +
      'set them in the EAS "production" environment (eas env:create) or in eas.json.',
  );
}

// On EAS the API URL can come from eas.json or from the expo.dev environment, and the dashboard
// value has silently won before (a preview build shipped against production). Pin each
// environment to its API so a mismatch stops the build instead of reaching testers.
const EXPECTED_API_URL: Record<string, string> = {
  development: 'https://api-vic-staging.ngohub.ro',
  'development-simulator': 'https://api-vic-staging.ngohub.ro',
  staging: 'https://api-vic-staging.ngohub.ro',
  production: 'https://api-vic.ngohub.ro',
};
if (process.env.EAS_BUILD) {
  const environment = process.env.EXPO_PUBLIC_ENVIRONMENT ?? '';
  const expected = EXPECTED_API_URL[environment];
  const actual = process.env.EXPO_PUBLIC_API_URL?.replace(/\/+$/, '');
  if (!expected || actual !== expected) {
    throw new Error(
      `EAS build "${process.env.EAS_BUILD_PROFILE}" (EXPO_PUBLIC_ENVIRONMENT=${environment || 'unset'}) ` +
        `has EXPO_PUBLIC_API_URL=${actual ?? 'unset'}, expected ${expected ?? 'a known environment'}. ` +
        'Fix eas.json or the expo.dev environment variables.',
    );
  }
}

// Why the app asks for the photo library, in the two languages of the app (see `locales` below).
const PHOTOS_PERMISSION = {
  ro: 'VIC folosește galeria foto doar pentru a-ți alege fotografia de profil.',
  en: 'VIC uses your photo library only to let you choose your profile picture.',
};

const socialPlugins: NonNullable<ExpoConfig['plugins']> = [
  ...(googleIosUrlScheme
    ? [['@react-native-google-signin/google-signin', { iosUrlScheme: googleIosUrlScheme }] as const]
    : []),
] as NonNullable<ExpoConfig['plugins']>;

const expoConfig: ExpoConfig = {
  name: 'vic',
  slug: 'vic',
  scheme: 'vic',
  // Store builds take buildNumber / versionCode from EAS (appVersionSource: remote, autoIncrement
  // in eas.json); the numbers below are only the starting point and the local/dev value.
  version: '2.0.0',
  orientation: 'portrait',
  icon: './src/assets/images/icon.png',
  userInterfaceStyle: 'light',
  // root view color (expo-system-ui): paper behind the screens, also under the Android keyboard
  backgroundColor: '#F4F1E9',
  assetBundlePatterns: ['**/*'],
  ios: {
    buildNumber: '23',
    supportsTablet: false,
    bundleIdentifier: 'org.commitglobal.vic',
    entitlements: {
      'com.apple.developer.applesignin': ['Default'],
    },
    infoPlist: {
      UIBackgroundModes: ['fetch', 'remote-notification'],
    },
    config: {
      usesNonExemptEncryption: false,
    },
  },
  android: {
    versionCode: 23,
    adaptiveIcon: {
      foregroundImage: './src/assets/images/adaptive-icon.png',
      backgroundColor: '#ffffff',
    },
    googleServicesFile: process.env.GOOGLE_SERVICES_JSON,
    package: 'org.commitglobal.vic',
  },
  web: {
    favicon: './src/assets/images/favicon.png',
  },
  // The two languages of the app, for the system: iOS shows „Limbă preferată” for VIC in Settings
  // and writes its own dialogs (the photo permission) in the phone's language. In effect from the
  // next store build; the switcher inside the app works without it.
  locales: {
    ro: { ios: { NSPhotoLibraryUsageDescription: PHOTOS_PERMISSION.ro } },
    en: { ios: { NSPhotoLibraryUsageDescription: PHOTOS_PERMISSION.en } },
  },
  plugins: [
    ['expo-localization', { supportedLocales: ['ro', 'en'] }],
    'expo-secure-store',
    'expo-apple-authentication',
    ...socialPlugins,
    'expo-font',
    // #727: the in-app PDF viewer (react-native-pdf needs react-native-blob-util)
    '@config-plugins/react-native-blob-util',
    '@config-plugins/react-native-pdf',
    // Error monitoring (src/common/config/sentry.ts). Source maps are not uploaded yet: the store
    // builds set SENTRY_DISABLE_AUTO_UPLOAD until there is an org auth token (SENTRY_AUTH_TOKEN).
    [
      '@sentry/react-native/expo',
      { organization: 'code4romania', project: 'vic-mobile', url: 'https://sentry.io/' },
    ],
    [
      'expo-notifications',
      {
        // Android draws the small notification icon as a white silhouette
        icon: './src/assets/images/notification-icon.png',
        color: '#01344F',
      },
    ],
    // the app is always light at the bottom (tab bar, action bars), so keep the navigation buttons dark
    // no gray scrim behind the 3-button navigation: the screens already pad the bottom inset
    ['expo-navigation-bar', { style: 'dark', enforceContrast: false }],
    [
      'expo-splash-screen',
      {
        image: './src/assets/images/splash.png',
        resizeMode: 'contain',
        backgroundColor: '#ffffff',
        enableFullScreenImage_legacy: true,
        android: {
          image: './src/assets/images/logo.png',
          imageWidth: 200,
        },
      },
    ],
    [
      'expo-image-picker',
      {
        // the profile photo is picked from the gallery only: no camera, no microphone
        photosPermission: PHOTOS_PERMISSION.ro,
        cameraPermission: false,
        microphonePermission: false,
      },
    ],
  ],
  extra: {
    eas: {
      projectId: '6aaad982-5a5c-4af8-b66c-7689afe74e1f',
    },
  },
  updates: {
    url: 'https://u.expo.dev/6aaad982-5a5c-4af8-b66c-7689afe74e1f',
  },
  // appVersion, not sdkVersion: own-auth builds must never share over-the-air updates with the
  // 1.0.x builds (an update from this code would crash an install without expo-secure-store, and the
  // "Update now" update for 1.0.x must not land on 2.0.0). Bump `version` for every native change.
  runtimeVersion: {
    policy: 'appVersion',
  },
  owner: 'commit-global',
};
export default expoConfig;
