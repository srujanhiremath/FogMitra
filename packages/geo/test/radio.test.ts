import { describe, expect, it } from "vitest";
import {
  angleDiff, assessHazard, decodeRadio, encodeRadio, fromHex, HAZARD_TTL_MS, incidentKey, isFresh, MAX_HOPS,
  RADIO_BYTES, radioHazard, radioKey, relayOf, toHex, YAMUNA, type RadioPacket,
} from "../src/index.js";

const now = 1_766_000_000_000;
const packet: RadioPacket = {
  key: radioKey("ap-south-1:1234-abcd"), type: "CRASH", hops: 0, simulated: false,
  lat: 28.1534567, lon: 77.6543219, heading: 135, detectedAt: now,
};

describe("radio packet", () => {
  it("fits one classic Bluetooth broadcast and round-trips", () => {
    const b = encodeRadio(packet);
    expect(b.length).toBe(RADIO_BYTES);
    expect(RADIO_BYTES).toBeLessThanOrEqual(24); // 31 bytes minus flags (3) and the data header (4)
    const p = decodeRadio(b)!;
    expect(p.key).toBe(packet.key);
    expect(p.type).toBe("CRASH");
    expect(p.hops).toBe(0);
    expect(p.simulated).toBe(false);
    expect(p.lat).toBeCloseTo(packet.lat, 6);
    expect(p.lon).toBeCloseTo(packet.lon, 6);
    expect(p.heading).toBe(135);
    expect(p.detectedAt).toBe(now);
  });

  it("keeps heading to 1.5°, an unknown heading, the demo flag and every type", () => {
    for (const type of ["CRASH", "HARD_BRAKE", "STOPPED", "BRAKE_WAVE"] as const) {
      const p = decodeRadio(encodeRadio({ ...packet, type, heading: 359.4, simulated: true, hops: 2 }))!;
      expect(p.type).toBe(type);
      expect(angleDiff(p.heading!, 359.4)).toBeLessThanOrEqual(0.75);
      expect(p.simulated).toBe(true);
      expect(p.hops).toBe(2);
    }
    expect(decodeRadio(encodeRadio({ ...packet, heading: null }))!.heading).toBeNull();
    expect(decodeRadio(encodeRadio({ ...packet, lat: -33.9, lon: -151.2 }))!.lon).toBeCloseTo(-151.2, 6);
  });

  it("travels as hex between the app and the Bluetooth add-on", () => {
    const hex = toHex(encodeRadio(packet));
    expect(hex).toHaveLength(RADIO_BYTES * 2);
    expect(decodeRadio(fromHex(hex))).toEqual(decodeRadio(encodeRadio(packet)));
  });

  it("ignores anything that isn't a FogMitra packet", () => {
    expect(decodeRadio(new Uint8Array(5))).toBeNull();
    const b = encodeRadio(packet);
    b[0] = 0x4c; // someone else's broadcast
    expect(decodeRadio(b)).toBeNull();
    const c = encodeRadio(packet);
    c[5] = 0xff; // unknown flag bits
    expect(decodeRadio(c)).toBeNull();
  });
});

describe("relay rules", () => {
  it("passes a packet on one hop at a time, at most 3 hops", () => {
    let p: RadioPacket | null = packet;
    const hops: number[] = [];
    while (p) { hops.push(p.hops); p = relayOf(p); }
    expect(hops).toEqual([0, 1, 2, 3]);
    expect(MAX_HOPS).toBe(3);
  });

  it("drops stale packets and ones from the future", () => {
    expect(isFresh(packet, now + 1000)).toBe(true);
    expect(isFresh(packet, now + HAZARD_TTL_MS + 1)).toBe(false);
    expect(isFresh({ ...packet, detectedAt: now + 10 * 60_000 }, now)).toBe(false);
  });

  it("gives every relay of one crash the same id, matching the AWS copy of it", () => {
    const h0 = radioHazard(packet);
    const h2 = radioHazard(relayOf(relayOf(packet)!)!);
    expect(h0.id).toBe(h2.id);
    expect(h2.via).toBe("radio");
    expect(h2.hops).toBe(2);
    const fromAws = { id: "hz-1234-abcd", sourceId: "ap-south-1:1234-abcd" };
    expect(incidentKey(fromAws)).toBe(incidentKey(h0));
    expect(incidentKey({ id: "hz-x", sourceId: "someone-else" })).not.toBe(incidentKey(h0));
  });

  it("warns the car behind and not the oncoming car, exactly like the AWS path", () => {
    const road = YAMUNA.route;
    const crash = road.at(8000);
    const h = radioHazard({ ...packet, lat: crash.lat, lon: crash.lon, heading: crash.heading });
    const behind = road.at(7200);
    const oncoming = road.oppositeAt(8800);
    const meBehind = { ...behind, speedKmh: 60 };
    const meOncoming = { ...oncoming, speedKmh: 60 };
    expect(assessHazard(meBehind, h, now + 1000)).toMatchObject({ relevant: true });
    expect(assessHazard(meOncoming, h, now + 1000)).toMatchObject({ relevant: false, reason: "opposite_carriageway" });
  });
});
