// Messages phones publish on fogmitra/event/{identityId}.
export type PhoneEventType =
  | "CRASH_SUSPECTED" | "CRASH_CONFIRMED" | "CANCELLED"
  | "HARD_BRAKE" | "STOPPED" | "MOVING";

export interface PhoneEvent {
  type: PhoneEventType;
  lat: number;
  lon: number;
  heading: number | null;
  speedKmh: number | null;
  /** Epoch ms on the phone when it detected the event. */
  detectedAt: number;
  simulated?: boolean;
  /** Added by the IoT rule. */
  deviceId: string;
  receivedAt: number;
}

export function parsePhoneEvent(raw: unknown): PhoneEvent | null {
  if (typeof raw !== "object" || raw == null) return null;
  const e = raw as Record<string, unknown>;
  const types = ["CRASH_SUSPECTED", "CRASH_CONFIRMED", "CANCELLED", "HARD_BRAKE", "STOPPED", "MOVING"];
  if (typeof e.type !== "string" || !types.includes(e.type)) return null;
  if (typeof e.deviceId !== "string" || !e.deviceId) return null;
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);
  const lat = num(e.lat), lon = num(e.lon);
  if (lat == null || lon == null || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return {
    type: e.type as PhoneEventType,
    lat, lon,
    heading: num(e.heading),
    speedKmh: num(e.speedKmh),
    detectedAt: num(e.detectedAt) ?? Date.now(),
    simulated: e.simulated === true,
    deviceId: e.deviceId,
    receivedAt: num(e.receivedAt) ?? Date.now(),
  };
}
