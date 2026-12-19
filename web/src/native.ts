// The Android app (Capacitor) runs this same web code. Everything native-only lives here,
// and every native import is lazy, so the website never loads it.
import { Capacitor, registerPlugin } from "@capacitor/core";
import { SITE_URL } from "./site";

/** True inside the Android app, false on the website. */
export const IS_APP = Capacitor.isNativePlatform();

/** This build's version, from web/app-version.json (also the APK's versionName / versionCode). */
export const APP_VERSION = __APP_VERSION__;
export const APP_BUILD = __APP_BUILD__;

/** What the download page and the update banner read: written next to the APK by scripts/publish-apk.mjs. */
export interface LatestApk { version: string; build: number; file: string; bytes: number; sha256: string; publishedAt: string }

/** The newest APK on the website, or null if none is published or there is no signal. */
export async function fetchLatest(base = IS_APP ? SITE_URL : ""): Promise<LatestApk | null> {
  try {
    const r = await fetch(`${base}/download/latest.json`, { cache: "no-store", signal: AbortSignal.timeout(6000) });
    return r.ok ? ((await r.json()) as LatestApk) : null;
  } catch { return null; }
}

/** Keep the screen on while driving. The browser wake lock is unreliable in the app's WebView. */
export async function keepScreenOn(): Promise<() => void> {
  const { KeepAwake } = await import("@capacitor-community/keep-awake");
  await KeepAwake.keepAwake();
  return () => { void KeepAwake.allowSleep(); };
}

/** Android back button: go back inside the app; at the start screen, move the app to the background. */
export async function initApp(): Promise<void> {
  if (!IS_APP) return;
  // The app is a fixed, phone-sized layout: never let the WebView change the zoom
  // (it can zoom on its own, e.g. into a focused field) or pan sideways.
  resetZoom();
  const { App } = await import("@capacitor/app");
  await App.addListener("resume", resetZoom);
  await App.addListener("backButton", ({ canGoBack }) => {
    if (canGoBack && location.hash !== "#/drive") history.back();
    else void App.minimizeApp();
  });
}

const FIXED_VIEWPORT = "width=device-width, initial-scale=1, minimum-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover";
/** Re-applying the viewport tag makes the WebView snap back to scale 1 if anything zoomed it. */
export function resetZoom(): void {
  if (!IS_APP) return;
  const m = document.querySelector<HTMLMetaElement>('meta[name="viewport"]');
  if (!m) return;
  m.content = FIXED_VIEWPORT.replace("initial-scale=1", "initial-scale=1.0");
  requestAnimationFrame(() => { m.content = FIXED_VIEWPORT; });
}

// ---- Crash SMS from the driver's own SIM (native add-on: android/.../SmsPlugin.java) ----
export type SmsPerm = "granted" | "denied" | "prompt";
export interface SmsStatus { telephony: boolean; simReady: boolean; permission: SmsPerm; location: "granted" | "prompt" }
export interface SmsResult { sent: number; total: number; results: Array<{ index: number; status: string }> }
interface FogSmsPlugin {
  status(): Promise<SmsStatus>;
  requestPermissions(o: { permissions: ["sms"] }): Promise<{ sms: string }>;
  send(o: { numbers: string[]; text: string }): Promise<SmsResult>;
}
let smsPlugin: FogSmsPlugin | null = null;
function fogSms(): FogSmsPlugin {
  smsPlugin ??= registerPlugin<FogSmsPlugin>("FogSms");
  return smsPlugin;
}

/** Can this phone text the contacts? null on the website (no SMS there: email only). */
export async function smsStatus(): Promise<SmsStatus | null> {
  if (!IS_APP) return null;
  try { return await fogSms().status(); } catch { return null; }
}

/** Shows Android's "Allow FogMitra to send SMS?" prompt; true if allowed. */
export async function requestSms(): Promise<boolean> {
  if (!IS_APP) return false;
  try { return (await fogSms().requestPermissions({ permissions: ["sms"] })).sms === "granted"; } catch { return false; }
}

/** Texts each number silently from this phone's SIM. Only the crash countdown calls this. */
export async function sendSms(numbers: string[], text: string): Promise<SmsResult> {
  return fogSms().send({ numbers, text });
}
