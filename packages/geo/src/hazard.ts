import { angleDiff, bearingDeg, distanceM, type LatLon } from "./geometry.js";

export type HazardType = "CRASH" | "HARD_BRAKE" | "STOPPED" | "BRAKE_WAVE";

export interface Hazard extends LatLon {
  id: string;
  type: HazardType;
  /** Heading of the vehicle that caused it, degrees; null if unknown. */
  heading: number | null;
  /** Epoch ms when the source detected it. */
  detectedAt: number;
  /** Epoch ms on the sending phone when it sent the event (measures the relay, not the detection). */
  sentAt?: number;
  /** Epoch ms when it was published by the backend. */
  publishedAt?: number;
  expiresAt: number;
  sourceId: string;
  simulated?: boolean;
  /** Heard from a nearby phone over Bluetooth, not through AWS. */
  via?: "radio";
  /** Radio relays it took to arrive (0 = straight from the crashed phone). */
  hops?: number;
}

export interface Me extends LatLon {
  heading: number | null;
  speedKmh: number;
}

export interface RelevanceOptions {
  maxDistanceM: number;   // 2000 normally, longer in fog
  coneDeg: number;        // hazard must be within ±cone of my heading
  sameDirDeg: number;     // my heading within ±sameDir of the hazard vehicle's heading
  stoppedRadiusM?: number; // with no heading yet (parked, or not moved since start): warn only this close
}

export const DEFAULT_RELEVANCE: RelevanceOptions = { maxDistanceM: 2000, coneDeg: 35, sameDirDeg: 35, stoppedRadiusM: 500 };

export type Relevance =
  | { relevant: true; distanceM: number }
  | { relevant: false; distanceM: number; reason: "self" | "expired" | "too_far" | "behind_or_beside" | "opposite_carriageway" | "no_heading" };

/**
 * Decide on the phone whether a hazard is ahead of me on my carriageway.
 * Pure: the same function runs on the phone, in the simulator and in tests.
 */
export function assessHazard(me: Me, h: Hazard, now: number, myId?: string, opt: RelevanceOptions = DEFAULT_RELEVANCE): Relevance {
  const d = distanceM(me, h);
  if (myId && h.sourceId === myId) return { relevant: false, distanceM: d, reason: "self" };
  if (h.expiresAt <= now) return { relevant: false, distanceM: d, reason: "expired" };
  if (d > opt.maxDistanceM) return { relevant: false, distanceM: d, reason: "too_far" };
  // Not moving yet, so no direction: a crash this close is in the same queue whatever
  // the direction. Further away it may be on another road, so stay quiet.
  if (me.heading == null) {
    return d <= (opt.stoppedRadiusM ?? 0) ? { relevant: true, distanceM: d } : { relevant: false, distanceM: d, reason: "no_heading" };
  }
  // Very close hazards (< 60 m) count regardless of bearing: GPS noise dominates.
  if (d >= 60 && angleDiff(bearingDeg(me, h), me.heading) > opt.coneDeg) {
    return { relevant: false, distanceM: d, reason: "behind_or_beside" };
  }
  if (h.heading != null && angleDiff(h.heading, me.heading) > opt.sameDirDeg) {
    return { relevant: false, distanceM: d, reason: "opposite_carriageway" };
  }
  return { relevant: true, distanceM: d };
}

/** Spoken-warning distance buckets (metres). Clips are pre-generated per bucket. */
export const DISTANCE_BUCKETS = [100, 200, 300, 500, 800, 1000, 1500, 2000, 3000] as const;

/** Round down to a bucket so we never claim the hazard is further than it is. */
export function distanceBucket(m: number): number {
  let best: number = DISTANCE_BUCKETS[0];
  for (const b of DISTANCE_BUCKETS) if (b <= m) best = b;
  return best;
}

/** Warning range grows when visibility is poor: you need more time to stop. */
export function warningRangeM(visibilityM: number | null): number {
  if (visibilityM == null) return 2000;
  if (visibilityM < 50) return 3000;
  if (visibilityM < 200) return 2500;
  return 2000;
}

export const HAZARD_TTL_MS = 10 * 60 * 1000;
export const GEOHASH_PRECISION = 5; // ~4.9 km cells; cell + 8 neighbours covers >= 4.9 km around you

/** Longest relay time we show; anything beyond it is a clock difference, not a real delay. */
export const MAX_SHOWN_RELAY_MS = 10_000;

/**
 * Phone-to-phone relay time, from the sender's clock to this device's clock. The two
 * clocks can differ by seconds, so a negative or implausibly long value is a clock
 * difference, not a measurement: return null and show nothing.
 */
export function relayLatencyMs(h: Pick<Hazard, "sentAt" | "detectedAt">, now: number): number | null {
  const ms = Math.round(now - (h.sentAt ?? h.detectedAt));
  return ms >= 0 && ms <= MAX_SHOWN_RELAY_MS ? ms : null;
}
