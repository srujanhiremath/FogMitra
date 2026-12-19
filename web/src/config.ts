import { Capacitor } from "@capacitor/core";
import { SITE_URL } from "./site";

export interface RuntimeConfig { region: string; identityPoolId: string; iotEndpoint: string; apiUrl: string; mapKey?: string }
let cached: Promise<RuntimeConfig> | null = null;
const KEY = "fm.config";

/**
 * config.json is written by the CDK deployment next to the app, so nothing is hard-coded.
 * The Android app starts at once from its last good copy (or the copy bundled in the APK),
 * and refreshes that copy from the live site in the background for the next launch.
 */
export function loadConfig(): Promise<RuntimeConfig> {
  cached ??= Capacitor.isNativePlatform() ? loadInApp() : getJson("/config.json");
  return cached;
}

async function getJson(url: string, timeoutMs?: number): Promise<RuntimeConfig> {
  const r = await fetch(url, { cache: "no-store", signal: timeoutMs ? AbortSignal.timeout(timeoutMs) : undefined });
  if (!r.ok) throw new Error("config.json missing: deploy the stack first");
  return r.json();
}

async function loadInApp(): Promise<RuntimeConfig> {
  void getJson(`${SITE_URL}/config.json`, 8000).then((live) => localStorage.setItem(KEY, JSON.stringify(live)), () => {});
  const saved = localStorage.getItem(KEY);
  if (saved) { try { return JSON.parse(saved) as RuntimeConfig; } catch { /* fall through */ } }
  return getJson("/config.json"); // the copy bundled in the APK
}
