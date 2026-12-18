// Phone sensors: GPS (speed, heading) and motion (impact spikes).
import { bearingDeg, distanceM, type Me } from "@fogmitra/geo";

export interface Fix extends Me { accuracyM: number; t: number }

/** iOS needs an explicit permission prompt from a tap; Android just works. */
export async function requestMotionPermission(): Promise<boolean> {
  const DME = (window as unknown as { DeviceMotionEvent?: { requestPermission?: () => Promise<string> } }).DeviceMotionEvent;
  if (DME?.requestPermission) return (await DME.requestPermission()) === "granted";
  return typeof DeviceMotionEvent !== "undefined";
}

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

/** Linear acceleration magnitude, m/s² (gravity removed when the phone can). */
export function watchMotion(onSample: (t: number, magMs2: number) => void): () => void {
  const h = (e: DeviceMotionEvent) => {
    const a = e.acceleration;
    let mag: number;
    if (a && a.x != null && a.y != null && a.z != null) mag = Math.hypot(a.x, a.y, a.z);
    else {
      const g = e.accelerationIncludingGravity;
      if (!g || g.x == null || g.y == null || g.z == null) return;
      mag = Math.abs(Math.hypot(g.x, g.y, g.z) - 9.80665);
    }
    onSample(Date.now(), mag);
  };
  window.addEventListener("devicemotion", h);
  return () => window.removeEventListener("devicemotion", h);
}

export async function keepAwake(): Promise<() => void> {
  try {
    let lock = await navigator.wakeLock.request("screen");
    const again = async () => { if (document.visibilityState === "visible") lock = await navigator.wakeLock.request("screen"); };
    document.addEventListener("visibilitychange", again);
    return () => { document.removeEventListener("visibilitychange", again); void lock.release(); };
  } catch { return () => {}; }
}
