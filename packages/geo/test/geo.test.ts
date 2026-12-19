import { describe, expect, it } from "vitest";
import {
  angleDiff, assessHazard, bearingDeg, cellAndNeighbours, decodeGeohashBounds, destination,
  distanceBucket, distanceM, encodeGeohash, HAZARD_TTL_MS, type Hazard, type Me, warningRangeM,
} from "../src/index.js";

// Yamuna Expressway near Jewar, heading roughly south-east (~135°).
const crashSite = { lat: 28.1500, lon: 77.6500 };
const ROAD = 135;
const now = 1_766_000_000_000;

function hazard(over: Partial<Hazard> = {}): Hazard {
  return { id: "h1", type: "CRASH", ...crashSite, heading: ROAD, detectedAt: now, expiresAt: now + HAZARD_TTL_MS, sourceId: "car-A", ...over };
}
function carAt(metresFromCrash: number, heading: number, bearingFromCrash = ROAD + 180): Me {
  return { ...destination(crashSite, bearingFromCrash, metresFromCrash), heading, speedKmh: 80 };
}

describe("geohash", () => {
  it("encodes a known point", () => {
    expect(encodeGeohash(57.64911, 10.40744, 11)).toBe("u4pruydqqvj");
  });
  it("decoded bounds contain the point", () => {
    const b = decodeGeohashBounds(encodeGeohash(28.6139, 77.209, 6));
    expect(28.6139).toBeGreaterThanOrEqual(b.latMin);
    expect(28.6139).toBeLessThanOrEqual(b.latMax);
  });
  it("cell + neighbours covers every point within 2 km", () => {
    const mine = encodeGeohash(crashSite.lat, crashSite.lon, 5);
    const cells = new Set(cellAndNeighbours(mine));
    expect(cells.size).toBe(9);
    for (let b = 0; b < 360; b += 15) {
      const p = destination(crashSite, b, 2000);
      expect(cells.has(encodeGeohash(p.lat, p.lon, 5))).toBe(true);
    }
  });
});

describe("geometry", () => {
  it("distance and bearing are sane", () => {
    const p = destination(crashSite, 90, 1000);
    expect(distanceM(crashSite, p)).toBeCloseTo(1000, 0);
    expect(bearingDeg(crashSite, p)).toBeCloseTo(90, 0);
  });
  it("angleDiff wraps around north", () => {
    expect(angleDiff(350, 10)).toBe(20);
    expect(angleDiff(10, 350)).toBe(20);
    expect(angleDiff(0, 180)).toBe(180);
  });
});

describe("assessHazard: who is behind?", () => {
  it("warns a car 800 m behind on the same carriageway", () => {
    const r = assessHazard(carAt(800, ROAD), hazard(), now, "car-B");
    expect(r.relevant).toBe(true);
    expect(r.distanceM).toBeCloseTo(800, -1);
  });
  it("stays silent for the opposite carriageway (approaching, but heading the other way)", () => {
    // A car on the other side, 800 m *beyond* the crash, driving towards it.
    const opp = carAt(800, ROAD + 180, ROAD);
    const r = assessHazard(opp, hazard(), now, "car-C");
    expect(r).toMatchObject({ relevant: false, reason: "opposite_carriageway" });
  });
  it("stays silent for a car already past the crash", () => {
    const ahead = carAt(500, ROAD, ROAD);
    expect(assessHazard(ahead, hazard(), now)).toMatchObject({ relevant: false, reason: "behind_or_beside" });
  });
  it("ignores hazards beyond range and expired ones and its own", () => {
    expect(assessHazard(carAt(2500, ROAD), hazard(), now)).toMatchObject({ reason: "too_far" });
    expect(assessHazard(carAt(800, ROAD), hazard({ expiresAt: now - 1 }), now)).toMatchObject({ reason: "expired" });
    expect(assessHazard(carAt(800, ROAD), hazard(), now, "car-A")).toMatchObject({ reason: "self" });
  });
  it("tolerates a gentle curve (hazard 25° off my heading)", () => {
    expect(assessHazard(carAt(800, ROAD + 25), hazard(), now).relevant).toBe(true);
  });
  it("with no heading (stopped), warns only for a hazard within 500 m", () => {
    expect(assessHazard({ ...carAt(800, ROAD), heading: null }, hazard(), now)).toMatchObject({ reason: "no_heading" });
    expect(assessHazard({ ...carAt(300, ROAD), heading: null }, hazard(), now).relevant).toBe(true);
    expect(assessHazard({ ...carAt(300, ROAD + 180), heading: null }, hazard(), now).relevant).toBe(true);
  });
  it("a hazard with unknown heading still warns cars behind", () => {
    expect(assessHazard(carAt(800, ROAD), hazard({ heading: null }), now).relevant).toBe(true);
  });
  it("extends range in fog", () => {
    const me = carAt(2400, ROAD);
    expect(assessHazard(me, hazard(), now).relevant).toBe(false);
    expect(assessHazard(me, hazard(), now, undefined, { maxDistanceM: warningRangeM(80), coneDeg: 35, sameDirDeg: 35 }).relevant).toBe(true);
  });
});

describe("distanceBucket", () => {
  it("rounds down, never overstating distance", () => {
    expect(distanceBucket(830)).toBe(800);
    expect(distanceBucket(799)).toBe(500);
    expect(distanceBucket(40)).toBe(100);
    expect(distanceBucket(5000)).toBe(3000);
  });
});

import { relayLatencyMs } from "../src/hazard.js";
describe("relayLatencyMs: never a misleading relay time", () => {
  it("measures from the send time, not the detection time", () => {
    expect(relayLatencyMs({ detectedAt: 1000, sentAt: 7000 }, 7400)).toBe(400);
  });
  it("falls back to the detection time for older phones", () => {
    expect(relayLatencyMs({ detectedAt: 1000 }, 1350)).toBe(350);
  });
  it("hides a negative value (receiver's clock behind the sender's)", () => {
    expect(relayLatencyMs({ detectedAt: 0, sentAt: 10_585 }, 10_000)).toBeNull();
  });
  it("hides an implausibly long value (receiver's clock ahead)", () => {
    expect(relayLatencyMs({ detectedAt: 0, sentAt: 0 }, 60_000)).toBeNull();
  });
});
