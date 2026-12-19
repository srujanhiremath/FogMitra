import { encodeGeohash, GEOHASH_PRECISION, HAZARD_TTL_MS, type Hazard, type HazardType } from "@fogmitra/geo";
import type { PhoneEvent } from "./events.js";

/** What the backend should do with one phone event. Pure, so it is unit-tested. */
export type Decision =
  | { kind: "publish"; hazard: Hazard; cell: string; startEmergency: boolean }
  | { kind: "retract"; hazardId: string; cell: string; reason: string }
  | { kind: "sos"; incidentId: string; contacts: string[] }
  | { kind: "ignore"; reason: string };

const HAZARD_FOR: Partial<Record<PhoneEvent["type"], HazardType>> = {
  // CRASH_SUSPECTED (an impact spike alone) is never relayed: a dropped phone or a
  // pothole must not warn anyone. Cars behind hear only a confirmed crash.
  CRASH_CONFIRMED: "CRASH",
  HARD_BRAKE: "HARD_BRAKE",
  STOPPED: "STOPPED",
};

/**
 * One hazard per device at a time: the id is derived from the device, so a
 * confirmed crash after a hard brake replaces the same marker instead of
 * stacking two.
 */
export function hazardIdFor(deviceId: string): string {
  return `hz-${deviceId.replace(/[^A-Za-z0-9-]/g, "").slice(-24)}`;
}

export function decide(e: PhoneEvent): Decision {
  const cell = encodeGeohash(e.lat, e.lon, GEOHASH_PRECISION);
  const id = hazardIdFor(e.deviceId);
  if (e.type === "SOS") {
    if (!e.contacts?.length) return { kind: "ignore", reason: "SOS without contacts" };
    return { kind: "sos", incidentId: incidentIdFor(e.deviceId, e.detectedAt), contacts: e.contacts };
  }
  if (e.type === "CANCELLED" || e.type === "MOVING") {
    return { kind: "retract", hazardId: id, cell, reason: e.type };
  }
  const type = HAZARD_FOR[e.type];
  if (!type) return { kind: "ignore", reason: `no hazard for ${e.type}` };
  const ttl = type === "HARD_BRAKE" ? 2 * 60 * 1000 : HAZARD_TTL_MS;
  const now = e.receivedAt;
  return {
    kind: "publish",
    cell,
    startEmergency: e.type === "CRASH_CONFIRMED",
    hazard: {
      id, type,
      lat: e.lat, lon: e.lon,
      heading: e.heading,
      detectedAt: e.detectedAt,
      ...(e.sentAt != null ? { sentAt: e.sentAt } : {}),
      expiresAt: now + ttl,
      sourceId: e.deviceId,
      simulated: e.simulated,
    },
  };
}

/**
 * One crash = one incident. The id is the Step Functions execution name, which
 * must be unique: repeated SOS messages for the same crash (same device, same
 * minute) collide and are rejected by Step Functions instead of alerting twice.
 */
export function incidentIdFor(deviceId: string, detectedAt: number): string {
  const minute = Math.floor(detectedAt / 60000);
  return `inc-${deviceId.replace(/[^A-Za-z0-9-]/g, "").slice(-20)}-${minute}`;
}
