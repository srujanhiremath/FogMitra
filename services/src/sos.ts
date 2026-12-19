// Pure pieces of the emergency flow, unit-tested.

export interface IncidentFacts {
  name?: string;          // driver's first name, if they gave one
  lat: number;
  lon: number;
  detectedAt: number;     // epoch ms
  place?: string;         // reverse-geocoded, optional
  attempt: number;        // 1-based: which contact this is
  total: number;
  ackUrl: string;
  simulated?: boolean;
}

export function istTime(ms: number): string {
  return new Date(ms).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true });
}

/** The alert a contact receives. Facts only: who, when, where, what to do. */
export function composeAlert(f: IncidentFacts): { subject: string; body: string } {
  const who = f.name ?? "Someone who listed you as an emergency contact";
  const where = f.place ? `near ${f.place}` : `at ${f.lat.toFixed(5)}, ${f.lon.toFixed(5)}`;
  const test = f.simulated ? "[TEST — simulated crash] " : "";
  const subject = `${test}FogMitra: ${f.name ?? "your contact"} may have crashed ${where}`.slice(0, 99);
  const body = [
    `${test}${who}'s phone detected a crash at ${istTime(f.detectedAt)} IST ${where}.`,
    `They did not tap "I'm OK" within 10 seconds.`,
    ``,
    `Map: https://www.google.com/maps?q=${f.lat.toFixed(6)},${f.lon.toFixed(6)}`,
    ``,
    `1. Call them now.`,
    `2. If you cannot reach them, call 112 and give the location above.`,
    `3. Tap this link so FogMitra stops alerting the next contact:`,
    `   ${f.ackUrl}`,
    ``,
    f.total > 1 ? `You are contact ${f.attempt} of ${f.total}. If nobody taps the link within 90 seconds, the next contact is alerted.` : `If nobody taps the link, FogMitra stops after 90 seconds.`,
    ``,
    `FogMitra is a student project (AWS Winter Hacks 2026). It is an extra warning, not an emergency service.`,
  ].join("\n");
  return { subject, body };
}

export function newContactId(rand: () => number = Math.random): string {
  const abc = "abcdefghijklmnopqrstuvwxyz0123456789";
  let s = "c-";
  for (let i = 0; i < 12; i++) s += abc[Math.floor(rand() * abc.length)];
  return s;
}

export function newAckCode(rand: () => number = Math.random): string {
  const abc = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let s = "";
  for (let i = 0; i < 10; i++) s += abc[Math.floor(rand() * abc.length)];
  return s;
}

export const EMAIL = /^[^\s@<>()",;]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}$/;

// One email address = one SNS subscription (SNS refuses a second subscription for the
// same address on the same topic). When the same address is added again (another phone,
// a reinstalled app), its subscription's filter policy lists every contact id that
// points at it, so an alert for any of them reaches that inbox.
const MAX_IDS_PER_ADDRESS = 50; // well under the SNS filter-policy size limits

export function contactIdsIn(policy: string | undefined): string[] {
  try {
    const ids = (JSON.parse(policy ?? "{}") as { contactId?: unknown }).contactId;
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === "string") : [];
  } catch { return []; }
}

export function policyWith(policy: string | undefined, id: string): string {
  const ids = [...contactIdsIn(policy).filter((x) => x !== id), id].slice(-MAX_IDS_PER_ADDRESS);
  return JSON.stringify({ contactId: ids });
}

/** The policy without this id, or null when no contact is left (then unsubscribe). */
export function policyWithout(policy: string | undefined, id: string): string | null {
  const ids = contactIdsIn(policy).filter((x) => x !== id);
  return ids.length ? JSON.stringify({ contactId: ids }) : null;
}
