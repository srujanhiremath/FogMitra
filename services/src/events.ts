// Messages phones publish on fogmitra/event/{identityId}.
export type PhoneEventType =
  | "CRASH_SUSPECTED" | "CRASH_CONFIRMED" | "CANCELLED"
  | "HARD_BRAKE" | "STOPPED" | "MOVING" | "SOS";

export interface PhoneEvent {
  type: PhoneEventType;
  lat: number;
  lon: number;
  heading: number | null;
  speedKmh: number | null;
  /** Epoch ms on the phone when it detected the event. */
  detectedAt: number;
  /** Epoch ms on the phone when it sent this message. */
  sentAt?: number;
  simulated?: boolean;
  /** SOS only: registered contact ids (in escalation order) and the driver's first name. */
  contacts?: string[];
  name?: string;
  /** Added by the IoT rule. */
  deviceId: string;
  receivedAt: number;
}

export function parsePhoneEvent(raw: unknown): PhoneEvent | null {
  if (typeof raw !== "object" || raw == null) return null;
  const e = raw as Record<string, unknown>;
  const types = ["CRASH_SUSPECTED", "CRASH_CONFIRMED", "CANCELLED", "HARD_BRAKE", "STOPPED", "MOVING", "SOS"];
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
    sentAt: num(e.sentAt) ?? undefined,
    simulated: e.simulated === true,
    contacts: Array.isArray(e.contacts) ? e.contacts.filter((c): c is string => typeof c === "string" && CONTACT_ID.test(c)).slice(0, 5) : undefined,
    name: typeof e.name === "string" ? e.name.replace(/[^\p{L}\p{M} .'-]/gu, "").trim().slice(0, 40) || undefined : undefined,
    deviceId: e.deviceId,
    receivedAt: num(e.receivedAt) ?? Date.now(),
  };
}

export const CONTACT_ID = /^c-[a-z0-9]{12}$/;
