import { describe, expect, it } from "vitest";
import { assessHazard, distanceM, HAZARD_TTL_MS, YAMUNA } from "../src/index.js";

const r = YAMUNA.route;

describe("real Yamuna Expressway route", () => {
  it("is about 17 km and heads broadly south", () => {
    expect(r.length).toBeGreaterThan(16000);
    expect(r.length).toBeLessThan(18000);
    expect(r.at(0).lat).toBeGreaterThan(r.at(r.length).lat);
  });
  it("chainage matches distance on straight bits", () => {
    expect(distanceM(r.at(5000), r.at(5800))).toBeGreaterThan(780);
  });
  // The point of the whole project, on the real road geometry:
  it("every car behind a crash is warned; cars ahead and on the other side are not", () => {
    const crashS = 9000, now = Date.now();
    const p = r.at(crashS);
    const hazard = { id: "h", type: "CRASH" as const, lat: p.lat, lon: p.lon, heading: p.heading, detectedAt: now, expiresAt: now + HAZARD_TTL_MS, sourceId: "a" };
    for (let gap = 100; gap <= 2000; gap += 100) {
      const b = r.at(crashS - gap);
      expect(assessHazard({ ...b, speedKmh: 80 }, hazard, now).relevant, `behind by ${gap} m`).toBe(true);
    }
    for (let gap = 100; gap <= 2000; gap += 100) {
      const ahead = r.at(crashS + gap);
      expect(assessHazard({ ...ahead, speedKmh: 80 }, hazard, now).relevant, `ahead by ${gap} m`).toBe(false);
      const opp = r.oppositeAt(crashS + gap);
      expect(assessHazard({ ...opp, speedKmh: 80 }, hazard, now).relevant, `opposite, ${gap} m before crash`).toBe(false);
    }
  });
});
