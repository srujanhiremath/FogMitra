import { describe, expect, it } from "vitest";
import { composeAlert, contactIdsIn, EMAIL, newAckCode, newContactId, policyWith, policyWithout } from "../src/sos.js";
import { decide, incidentIdFor } from "../src/decide.js";
import { CONTACT_ID, parsePhoneEvent } from "../src/events.js";

const facts = { name: "Riya", lat: 28.0905, lon: 77.6687, detectedAt: Date.UTC(2026, 11, 19, 0, 40), attempt: 1, total: 2, ackUrl: "https://x/ack/ABCDEFGH23" };

describe("alert email", () => {
  it("states who, when (IST), where, and how to acknowledge", () => {
    const { subject, body } = composeAlert({ ...facts, place: "Jewar, Gautam Buddha Nagar" });
    expect(subject).toContain("Riya");
    expect(body).toContain("6:10 am IST".replace("am", body.includes("AM") ? "AM" : "am"));
    expect(body).toContain("near Jewar");
    expect(body).toContain("maps?q=28.090500,77.668700");
    expect(body).toContain("https://x/ack/ABCDEFGH23");
    expect(body).toContain("contact 1 of 2");
    expect(body).toContain("112");
  });
  it("falls back to coordinates without a place, and marks simulated crashes", () => {
    const { subject, body } = composeAlert({ ...facts, name: undefined, simulated: true });
    expect(subject.startsWith("[TEST")).toBe(true);
    expect(body).toContain("at 28.09050, 77.66870");
  });
  it("subject fits SNS's 100-character limit", () => {
    expect(composeAlert({ ...facts, place: "x".repeat(200) }).subject.length).toBeLessThan(100);
  });
});

describe("ids and validation", () => {
  it("contact and ack ids have the expected shape", () => {
    expect(newContactId()).toMatch(CONTACT_ID);
    expect(newAckCode()).toMatch(/^[A-Z0-9]{10}$/);
  });
  it("email check", () => {
    expect(EMAIL.test("dadi@example.in")).toBe(true);
    expect(EMAIL.test("not an email")).toBe(false);
    expect(EMAIL.test("a@b")).toBe(false);
  });
});

describe("SOS decisions", () => {
  const base = { type: "SOS", lat: 28.1, lon: 77.6, heading: 0, speedKmh: 0, detectedAt: 1_766_100_000_000, deviceId: "ap-south-1:abc", receivedAt: 1_766_100_000_500 };
  it("starts one incident per crash: repeats map to the same execution name", () => {
    const a = decide(parsePhoneEvent({ ...base, contacts: ["c-abcdefghijkl"] })!);
    const b = decide(parsePhoneEvent({ ...base, detectedAt: base.detectedAt + 1000, contacts: ["c-abcdefghijkl"] })!);
    expect(a).toMatchObject({ kind: "sos" });
    if (a.kind === "sos" && b.kind === "sos") expect(a.incidentId).toBe(b.incidentId);
    expect(incidentIdFor("ap-south-1:abc", 0)).toMatch(/^[A-Za-z0-9-]{1,80}$/);
  });
  it("drops malformed contact ids and ignores SOS with none", () => {
    expect(decide(parsePhoneEvent({ ...base, contacts: ["DROP TABLE", 5] })!)).toMatchObject({ kind: "ignore" });
  });
  it("sanitises the name", () => {
    expect(parsePhoneEvent({ ...base, name: "<b>Riya</b>" })!.name).toBe("bRiyab");
    expect(parsePhoneEvent({ ...base, name: "रिया" })!.name).toBe("रिया");
  });
});

describe("one subscription shared by several contact ids", () => {
  const p1 = JSON.stringify({ contactId: ["c-aaaaaaaaaaaa"] });
  it("adds an id once and keeps the others", () => {
    expect(JSON.parse(policyWith(p1, "c-bbbbbbbbbbbb")).contactId).toEqual(["c-aaaaaaaaaaaa", "c-bbbbbbbbbbbb"]);
    expect(JSON.parse(policyWith(p1, "c-aaaaaaaaaaaa")).contactId).toEqual(["c-aaaaaaaaaaaa"]);
    expect(JSON.parse(policyWith(undefined, "c-bbbbbbbbbbbb")).contactId).toEqual(["c-bbbbbbbbbbbb"]);
  });
  it("removes an id, and says when none are left", () => {
    const p2 = policyWith(p1, "c-bbbbbbbbbbbb");
    expect(JSON.parse(policyWithout(p2, "c-aaaaaaaaaaaa")!).contactId).toEqual(["c-bbbbbbbbbbbb"]);
    expect(policyWithout(p1, "c-aaaaaaaaaaaa")).toBeNull();
    expect(contactIdsIn("not json")).toEqual([]);
  });
});
