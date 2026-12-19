// Demo road, for filming the offline relay indoors: two phones on one desk share one GPS
// position, so each takes a simulated place on the real Yamuna Expressway instead.
// Only the positions are simulated; the Bluetooth radio between the phones is real.
import { YAMUNA } from "@fogmitra/geo";
import type { Fix } from "./sensors";

export type DemoRole = "off" | "ahead" | "behind";
const KEY = "fogmitra.demoRoad";

export function loadDemoRole(): DemoRole {
  try { const r = localStorage.getItem(KEY); return r === "ahead" || r === "behind" ? r : "off"; } catch { return "off"; }
}
export function saveDemoRole(r: DemoRole) {
  try { if (r === "off") localStorage.removeItem(KEY); else localStorage.setItem(KEY, r); } catch { /* private mode */ }
}

/** Where the car ahead stops and crashes, metres along the road. */
const CRASH_AT = 8000;
/** The car behind starts this far back and drives towards it, stopping short of it. */
const START_BEHIND = 1200;
const STOP_BEHIND = 100;
const SPEED_KMH = 40;

/** A simulated GPS feed, once a second: the car ahead stands at the crash site; the car behind drives up to it. */
export function watchDemoRoad(role: Exclude<DemoRole, "off">, onFix: (f: Fix) => void): () => void {
  const road = YAMUNA.route;
  const t0 = Date.now();
  const tick = () => {
    const now = Date.now();
    let s = CRASH_AT, kmh = 0;
    if (role === "behind") {
      const end = CRASH_AT - STOP_BEHIND;
      s = Math.min(CRASH_AT - START_BEHIND + ((now - t0) / 1000) * (SPEED_KMH / 3.6), end);
      kmh = s < end ? SPEED_KMH : 0;
    }
    const p = road.at(s);
    onFix({ lat: p.lat, lon: p.lon, heading: p.heading, speedKmh: kmh, accuracyM: 5, t: now });
  };
  tick();
  const id = setInterval(tick, 1000);
  return () => clearInterval(id);
}
