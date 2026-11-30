import type { CapacitorConfig } from "@capacitor/cli";

/**
 * The phone app (#342): the same web build, bundled into an iOS and an Android shell.
 * `pnpm build:app` builds the site into dist-app/ with VITE_API_BASE pointing at the live server,
 * then copies it into ios/ and android/. docs/APP_RELEASE.md has the whole release path.
 *
 * appId and appName are placeholders: pick the final ones before the first TestFlight or Play upload,
 * because the stores never let an app change its id afterwards (docs/APP_RELEASE.md, "Before the first upload").
 */
const config: CapacitorConfig = {
  appId: "com.example.nycmapagent",
  appName: "NYC Map",
  webDir: "dist-app",
  backgroundColor: "#0b1220",
  ios: {
    // The page lays itself out under the notch with env(safe-area-inset-*), as in Safari.
    contentInset: "never",
  },
  android: {
    // Without it Android stops location updates after five minutes in the background
    // (@capacitor-community/background-geolocation's README).
    useLegacyBridge: true,
  },
};

export default config;
