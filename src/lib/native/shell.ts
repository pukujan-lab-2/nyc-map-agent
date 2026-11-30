/**
 * Is this page running inside the phone app (#342)? Capacitor's native bridge puts `window.Capacitor`
 * on the page before any of our code runs, so this needs no import and costs the website nothing.
 */
interface Bridge {
  isNativePlatform?: () => boolean;
  getPlatform?: () => string;
}

function bridge(): Bridge | undefined {
  return (globalThis as { Capacitor?: Bridge }).Capacitor;
}

export function isNativeApp(): boolean {
  return bridge()?.isNativePlatform?.() === true;
}

/** "ios", "android", or "web" on the website. */
export function appPlatform(): string {
  return isNativeApp() ? bridge()?.getPlatform?.() ?? "web" : "web";
}
