import { describe, expect, it } from "vitest";
import { composeSms, formatPhone, normalizePhone } from "./sms";

describe("normalizePhone", () => {
  it("accepts the usual ways of writing an Indian mobile number", () => {
    for (const s of ["9876543210", "98765 43210", "+91 98765 43210", "+91-98765-43210", "919876543210", "098765 43210"]) {
      expect(normalizePhone(s)).toBe("+919876543210");
    }
  });
  it("rejects emergency numbers, short codes, landline-like and foreign numbers", () => {
    for (const s of ["112", "100", "108", "12345", "1234567890", "5876543210", "+1 415 555 0100", "98765", ""]) {
      expect(normalizePhone(s)).toBeNull();
    }
  });
  it("formats for the screen", () => {
    expect(formatPhone("+919876543210")).toBe("+91 98765 43210");
  });
});

describe("composeSms", () => {
  const at = Date.UTC(2026, 11, 19, 13, 12); // 6:42 pm IST
  const f = { name: "Riya", lat: 28.123456, lon: 77.654321, detectedAt: at };
  it("says who, when, where and what to do, in plain ASCII", () => {
    const s = composeSms(f);
    expect(s).toContain("Riya's phone detected a crash at 6:42 pm IST");
    expect(s).toContain("https://maps.google.com/?q=28.12346,77.65432");
    expect(s).toContain("call 112");
    expect(/^[\x20-\x7e]*$/.test(s)).toBe(true);
  });
  it("marks a demo crash as a test", () => {
    expect(composeSms({ ...f, simulated: true })).toMatch(/^TEST: FogMitra demo, no action needed\./);
  });
  it("works without a name", () => {
    expect(composeSms({ ...f, name: "" })).toContain("My phone detected a crash");
  });
});

describe("composeSms without a location", () => {
  it("says the location is not known instead of linking to 0,0", () => {
    const s = composeSms({ name: "Riya", detectedAt: Date.UTC(2026, 11, 19, 13, 12) });
    expect(s).toContain("Location not known yet");
    expect(s).not.toContain("maps.google.com");
  });
});
