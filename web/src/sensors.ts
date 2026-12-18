// Phone sensors: GPS (speed, heading) and motion (impact spikes).
import { bearingDeg, distanceM, type Me } from "@fogmitra/geo";

export interface Fix extends Me { accuracyM: number; t: number }

/** GPS heading is unreliable below ~10 km/h: hold the last good heading. */
export function watchGps(onFix: (f: Fix) => void, onError: (e: string) => void): () => void {
  let last: Fix | null = null;
  let heldHeading: number | null = null;
  const id = navigator.geolocation.watchPosition((p) => {
    const c = p.coords;
    const kmh = c.speed != null && c.speed >= 0 ? c.speed * 3.6 : null;
    let heading: number | null = null;
    if (kmh != null && kmh >= 10 && c.heading != null && !Number.isNaN(c.heading)) heading = c.heading;
    else if (last && distanceM(last, { lat: c.latitude, lon: c.longitude }) > 15 && (kmh ?? 99) >= 10) heading = bearingDeg(last, { lat: c.latitude, lon: c.longitude });
    if (heading != null) heldHeading = heading;
    let speed = kmh;
    if (speed == null && last) speed = (distanceM(last, { lat: c.latitude, lon: c.longitude }) / Math.max(0.5, (p.timestamp - last.t) / 1000)) * 3.6;
    const fix: Fix = { lat: c.latitude, lon: c.longitude, heading: heldHeading, speedKmh: speed ?? 0, accuracyM: c.accuracy, t: p.timestamp };
    last = fix;
    onFix(fix);
  }, (e) => onError(e.message), { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 });
  return () => navigator.geolocation.clearWatch(id);
}

// ---- Motion sensors -------------------------------------------------------
// Do not trust permission APIs alone: browsers differ (iOS asks, Android Chrome
// grants silently, some browsers and in-app webviews send nothing or nulls).
// We listen and check that real readings arrive.

export type MotionStatus =
  | "live"        // readings arriving
  | "denied"      // the user (or iOS) refused permission
  | "blocked"     // no events at all: site setting blocked, in-app browser, or no sensor
  | "no-data"     // events arrive but carry no values (no accelerometer exposed)
  | "unsupported";

export interface MotionStats { status: MotionStatus; hz: number; peakG: number; source: "linear" | "gravity" | "none" }

export interface MotionHandle { stop(): void; stats(): MotionStats; ready: Promise<MotionStatus> }

/**
 * Start listening. Call from a tap (iOS needs the user gesture for its prompt).
 * `ready` settles within ~2.5 s with what actually happened.
 */
export function startMotion(onSample: (t: number, linearMagMs2: number) => void): MotionHandle {
  let events = 0, withData = 0, peakMs2 = 0, windowStart = performance.now(), hz = 0, peakG = 0;
  let source: MotionStats["source"] = "none";
  let status: MotionStatus = "blocked";
  let permDenied = false;
  let settle: (s: MotionStatus) => void = () => {};
  const ready = new Promise<MotionStatus>((r) => (settle = r));

  const h = (e: DeviceMotionEvent) => {
    events++;
    const a = e.acceleration, g = e.accelerationIncludingGravity;
    let mag: number | null = null;
    if (a && a.x != null && a.y != null && a.z != null) { mag = Math.hypot(a.x, a.y, a.z); source = "linear"; }
    else if (g && g.x != null && g.y != null && g.z != null) { mag = Math.abs(Math.hypot(g.x, g.y, g.z) - 9.80665); source = "gravity"; }
    if (mag == null) return;
    withData++;
    peakMs2 = Math.max(peakMs2, mag);
    if (status !== "live") { status = "live"; settle("live"); }
    onSample(Date.now(), mag);
  };

  const tick = setInterval(() => {
    const now = performance.now();
    const secs = (now - windowStart) / 1000;
    hz = Math.round(withData / secs);
    peakG = peakMs2 / 9.80665;
    withData = 0; peakMs2 = 0; windowStart = now;
  }, 1000);

  const listen = () => window.addEventListener("devicemotion", h);
  const DME = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent;
  if (!DME) { status = "unsupported"; settle(status); }
  else if (typeof DME.requestPermission === "function") {
    // Chrome also has this function and answers "denied" silently when its Motion
    // sensors setting is blocked. Listen anyway; judge by whether real data arrives.
    listen();
    DME.requestPermission().then((r) => { if (r !== "granted") permDenied = true; }, () => {});
  } else listen();

  setTimeout(() => {
    if (status === "live" || status === "unsupported") return;
    status = permDenied ? "denied" : events > 0 ? "no-data" : "blocked";
    settle(status);
  }, 2500);

  return {
    ready,
    stats: () => ({ status, hz, peakG, source }),
    stop: () => { clearInterval(tick); window.removeEventListener("devicemotion", h); },
  };
}

/** What to tell the driver when motion readings are not arriving. */
export function motionHelp(status: MotionStatus): string {
  const ua = navigator.userAgent;
  const inApp = /FBAN|FBAV|Instagram|WhatsApp|Line\/|wv\)/i.test(ua);
  if (inApp) return "You opened FogMitra inside another app. Open it in Chrome (⋮ → Open in Chrome) so it can use the motion sensor.";
  if (status === "denied") return /iPhone|iPad/.test(ua)
    ? "Motion access was refused. Close this tab, reopen FogMitra and tap Allow. If no prompt appears: Settings → Safari → Motion & Orientation Access."
    : "Chrome is blocking motion sensors for this site. Tap the icon left of the web address → Permissions → turn on Motion sensors. If it isn't listed: ⋮ → Settings → Site settings → Motion sensors → Allowed. Then tap Retry.";
  if (status === "blocked") return /Android/.test(ua)
    ? "No motion readings. In Chrome: tap the icon left of the address → Permissions → Motion sensors → Allow (or ⋮ → Settings → Site settings → Motion sensors → Allowed). Then tap Retry."
    : "No motion readings from this browser. Try Chrome on Android or Safari on iPhone.";
  if (status === "no-data") return "This browser reports motion events without values. Try Chrome, or the FogMitra Android app.";
  if (status === "unsupported") return "This browser has no motion sensor support. Try Chrome on Android or Safari on iPhone.";
  return "";
}

export async function keepAwake(): Promise<() => void> {
  try {
    let lock = await navigator.wakeLock.request("screen");
    const again = async () => { if (document.visibilityState === "visible") lock = await navigator.wakeLock.request("screen"); };
    document.addEventListener("visibilitychange", again);
    return () => { document.removeEventListener("visibilitychange", again); void lock.release(); };
  } catch { return () => {}; }
}
