// Pure pieces of the crash SMS, unit-tested (src/sms.test.ts). Sending lives in native.ts.

/**
 * A contact's mobile number as typed ("98765 43210", "+91-98765-43210", "098765 43210")
 * to "+919876543210", or null if it is not a usable Indian mobile number.
 * Short codes and emergency numbers (112, 100, 108…) are never valid: FogMitra never texts them.
 */
export function normalizePhone(input: string): string | null {
  const raw = input.trim();
  const plus = raw.startsWith("+");
  let d = raw.replace(/\D/g, "");
  if (plus) {
    // International form: India only for now.
    if (!d.startsWith("91")) return null;
    d = d.slice(2);
  } else if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  else if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? `+91${d}` : null;
}

/** "+919876543210" → "+91 98765 43210", for showing on screen. */
export function formatPhone(p: string): string {
  const m = /^\+91(\d{5})(\d{5})$/.exec(p);
  return m ? `+91 ${m[1]} ${m[2]}` : p;
}

export interface SmsFacts { name?: string; lat?: number; lon?: number; detectedAt: number; simulated?: boolean }

function istTime(ms: number): string {
  return new Date(ms).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit", hour12: true });
}

/**
 * The text a contact receives from the driver's own number. Plain ASCII, so a carrier
 * never switches it to the shorter Unicode SMS: who, when, where, what to do.
 */
export function composeSms(f: SmsFacts): string {
  const who = f.name?.trim() ? `${f.name.trim()}'s` : "My";
  const test = f.simulated ? "TEST: FogMitra demo, no action needed. " : "";
  return `${test}FogMitra: ${who} phone detected a crash at ${istTime(f.detectedAt)} IST and got no "I'm OK". `
    + (f.lat != null && f.lon != null ? `Call now. Map: https://maps.google.com/?q=${f.lat.toFixed(5)},${f.lon.toFixed(5)} ` : `Call now. Location not known yet. `)
    + `If no answer, call 112.`;
}
