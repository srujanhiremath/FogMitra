import { describe, expect, it } from "vitest";
import { decide, hazardIdFor } from "../src/decide.js";
import { parsePhoneEvent } from "../src/events.js";

const base = { lat: 28.15, lon: 77.65, heading: 135, speedKmh: 70, detectedAt: 1000, deviceId: "ap-south-1:abc-123", receivedAt: 1200 };

describe("parsePhoneEvent", () => {
  it("rejects junk", () => {
    expect(parsePhoneEvent(null)).toBeNull();
    expect(parsePhoneEvent({ ...base, type: "NOPE" })).toBeNull();
    expect(parsePhoneEvent({ ...base, type: "HARD_BRAKE", lat: 200 })).toBeNull();
    expect(parsePhoneEvent({ ...base, type: "HARD_BRAKE", deviceId: "" })).toBeNull();
  });
});

describe("decide", () => {
  const d = (type: string) => decide(parsePhoneEvent({ ...base, type })!);
  it("suspected crash is relayed at once as a sudden stop, no emergency yet", () => {
    expect(d("CRASH_SUSPECTED")).toMatchObject({ kind: "publish", startEmergency: false, hazard: { type: "HARD_BRAKE" } });
  });
  it("confirmed crash replaces the same marker and starts the emergency flow", () => {
    const s = d("CRASH_SUSPECTED"), c = d("CRASH_CONFIRMED");
    expect(c).toMatchObject({ kind: "publish", startEmergency: true, hazard: { type: "CRASH" } });
    if (s.kind === "publish" && c.kind === "publish") expect(s.hazard.id).toBe(c.hazard.id);
  });
  it("cancel and moving retract the device's hazard", () => {
    expect(d("CANCELLED")).toMatchObject({ kind: "retract", hazardId: hazardIdFor(base.deviceId) });
    expect(d("MOVING")).toMatchObject({ kind: "retract" });
  });
  it("crash hazards live 10 minutes, hard brakes 2", () => {
    const c = d("CRASH_CONFIRMED"), b = d("HARD_BRAKE");
    if (c.kind === "publish") expect(c.hazard.expiresAt - base.receivedAt).toBe(600000);
    if (b.kind === "publish") expect(b.hazard.expiresAt - base.receivedAt).toBe(120000);
  });
  it("hazard id is topic- and key-safe", () => {
    expect(hazardIdFor("ap-south-1:abc-123")).toMatch(/^hz-[A-Za-z0-9-]+$/);
  });
});
