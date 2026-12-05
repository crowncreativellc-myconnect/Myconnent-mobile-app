// Adds settings to app.json that depend on the build environment.
import fs from 'fs';
import type { ConfigContext, ExpoConfig } from 'expo/config';

// Firebase config for Android push (FCM). EAS builds get it from the
// GOOGLE_SERVICES_JSON file variable; local builds use ./google-services.json
// if it exists. Without it the app still builds, but Android gets no push.
const googleServicesFile =
  process.env.GOOGLE_SERVICES_JSON ??
  (fs.existsSync('./google-services.json') ? './google-services.json' : undefined);

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...(config as ExpoConfig),
  android: {
    ...config.android,
    ...(googleServicesFile ? { googleServicesFile } : {}),
  },
});
