// Offline relay: a hazard packed into one classic Bluetooth LE broadcast (31 bytes on air,
// 19 of them ours), so phones with no signal warn each other directly and pass it back
// along the queue, up to MAX_HOPS times.
import { HAZARD_TTL_MS, type Hazard, type HazardType } from "./hazard.js";

export const RADIO_VERSION = 0xf1;
export const RADIO_BYTES = 19;
export const MAX_HOPS = 3;
/** Packets claiming to be from further in the future than this are clock trouble or forgeries. */
const MAX_FUTURE_MS = 5 * 60 * 1000;

const TYPES: HazardType[] = ["CRASH", "HARD_BRAKE", "STOPPED", "BRAKE_WAVE"];
const NO_HEADING = 255;

export interface RadioPacket {
  /** Who raised it: a 32-bit hash of the source device, shared by every relay of it. */
  key: number;
  type: HazardType;
  hops: number;
  simulated: boolean;
  lat: number;
  lon: number;
  heading: number | null;
  /** Epoch ms, to the second. */
  detectedAt: number;
}

/** FNV-1a: a stable 32-bit key for a device id (the same on every phone). */
export function radioKey(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

export function keyHex(key: number): string {
  return (key >>> 0).toString(16).padStart(8, "0");
}

export function encodeRadio(p: RadioPacket): Uint8Array {
  const b = new Uint8Array(RADIO_BYTES);
  const v = new DataView(b.buffer);
  const t = TYPES.indexOf(p.type);
  if (t < 0) throw new Error(`no radio code for ${p.type}`);
  const hops = Math.max(0, Math.min(MAX_HOPS, Math.round(p.hops)));
  v.setUint8(0, RADIO_VERSION);
  v.setUint32(1, p.key >>> 0);
  v.setUint8(5, t | (hops << 2) | (p.simulated ? 0x10 : 0));
  v.setInt32(6, Math.round(p.lat * 1e7));
  v.setInt32(10, Math.round(p.lon * 1e7));
  v.setUint8(14, p.heading == null ? NO_HEADING : Math.round((((p.heading % 360) + 360) % 360) / 1.5) % 240);
  v.setUint32(15, Math.floor(p.detectedAt / 1000) >>> 0);
  return b;
}

/** null for anything that isn't a well-formed FogMitra packet. */
export function decodeRadio(b: Uint8Array): RadioPacket | null {
  if (b.length < RADIO_BYTES) return null;
  const v = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (v.getUint8(0) !== RADIO_VERSION) return null;
  const f = v.getUint8(5);
  if (f & 0xe0) return null;
  const lat = v.getInt32(6) / 1e7, lon = v.getInt32(10) / 1e7;
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  const h = v.getUint8(14);
  if (h !== NO_HEADING && h >= 240) return null;
  return {
    key: v.getUint32(1),
    type: TYPES[f & 0x03]!,
    hops: (f >> 2) & 0x03,
    simulated: (f & 0x10) !== 0,
    lat, lon,
    heading: h === NO_HEADING ? null : h * 1.5,
    detectedAt: v.getUint32(15) * 1000,
  };
}

export function toHex(b: Uint8Array): string {
  return Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export function fromHex(s: string): Uint8Array {
  const clean = s.replace(/[^0-9a-f]/gi, "");
  const out = new Uint8Array(Math.floor(clean.length / 2));
  for (let i = 0; i < out.length; i++) out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  return out;
}

/** The hazard a heard packet stands for. Its id is shared by every relay of the same crash. */
export function radioHazard(p: RadioPacket): Hazard {
  const id = `bt-${keyHex(p.key)}`;
  return {
    id, type: p.type, lat: p.lat, lon: p.lon, heading: p.heading,
    detectedAt: p.detectedAt, expiresAt: p.detectedAt + HAZARD_TTL_MS,
    sourceId: id, simulated: p.simulated, via: "radio", hops: p.hops,
  };
}

/** Too old to matter, or from the future (bad clock or forgery): ignore it. */
export function isFresh(p: RadioPacket, now: number): boolean {
  return p.detectedAt + HAZARD_TTL_MS > now && p.detectedAt - now < MAX_FUTURE_MS;
}

/** The copy to pass on, one hop further; null once it has travelled MAX_HOPS. */
export function relayOf(p: RadioPacket): RadioPacket | null {
  return p.hops < MAX_HOPS ? { ...p, hops: p.hops + 1 } : null;
}

/** The same incident's key, whether it came over AWS (by device) or over the radio (by key). */
export function incidentKey(h: Pick<Hazard, "id" | "sourceId">): number {
  return h.id.startsWith("bt-") ? parseInt(h.id.slice(3), 16) >>> 0 : radioKey(h.sourceId);
}
