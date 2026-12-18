import { describe, expect, it } from "vitest";
import { G, replayTrace, type Trace } from "../src/index.js";

/** Build a synthetic trace: speed profile at 1 Hz + accel at 50 Hz with optional spikes. */
function synth(label: string, speedAt: (s: number) => number | null, spikes: Array<[number, number]>, seconds = 30): Trace {
  const samples: Trace["samples"] = [];
  for (let ms = 0; ms <= seconds * 1000; ms += 20) {
    const spike = spikes.find(([at]) => Math.abs(ms - at * 1000) < 60);
    samples.push({ t: ms, kind: "acc", mag: spike ? spike[1] * G : 0.3 * G });
    if (ms % 1000 === 0) samples.push({ t: ms, kind: "gps", kmh: speedAt(ms / 1000) });
  }
  return { label, samples };
}
const types = (t: Trace) => replayTrace(t).map((e) => e.type);

describe("crash classifier", () => {
  it("crash: spike at 70 km/h, then stopped", () => {
    const t = synth("crash", (s) => (s < 10 ? 70 : 0), [[10, 6]]);
    expect(types(t)).toEqual(expect.arrayContaining(["CRASH_SUSPECTED", "CRASH_CONFIRMED"]));
  });
  it("phone dropped while parked: ignored", () => {
    const t = synth("drop", () => 0, [[10, 8]]);
    expect(types(t)).not.toContain("CRASH_SUSPECTED");
  });
  it("pothole at speed: suspected, then rejected because the car kept moving", () => {
    const t = synth("pothole", () => 60, [[10, 3]]);
    const ev = types(t);
    expect(ev).toContain("CRASH_SUSPECTED");
    expect(ev).toContain("CRASH_REJECTED");
    expect(ev).not.toContain("CRASH_CONFIRMED");
  });
  it("small bump below threshold: nothing", () => {
    expect(types(synth("bump", () => 60, [[10, 1.5]]))).not.toContain("CRASH_SUSPECTED");
  });
  it("one crash, many spikes: one confirmation", () => {
    const t = synth("crash-multi", (s) => (s < 10 ? 80 : 0), [[10, 5], [10.2, 7], [10.5, 4]]);
    expect(types(t).filter((x) => x === "CRASH_CONFIRMED")).toHaveLength(1);
  });
  it("no GPS: cannot confirm, rejects", () => {
    const t = synth("nogps", () => null, [[10, 6]]);
    expect(types(t)).toContain("CRASH_REJECTED");
  });
});

describe("hard brake and stopped vehicle", () => {
  it("hard brake from 80 to 30 km/h in 2 s", () => {
    const t = synth("brake", (s) => (s < 10 ? 80 : s < 12 ? 80 - (s - 10) * 25 : 30), []);
    expect(types(t)).toContain("HARD_BRAKE");
  });
  it("normal slowing (80 to 60 over 10 s) is not a hard brake", () => {
    const t = synth("slow", (s) => (s < 10 ? 80 : Math.max(60, 80 - (s - 10) * 2)), []);
    expect(types(t)).not.toContain("HARD_BRAKE");
  });
  it("stops on the road after driving, then moves again", () => {
    const t = synth("stop", (s) => (s < 5 ? 50 : s < 30 ? 0 : 30), [], 40);
    const ev = types(t);
    expect(ev).toContain("STOPPED");
    expect(ev.indexOf("MOVING")).toBeGreaterThan(ev.indexOf("STOPPED"));
  });
  it("parked from the start is not a stopped-vehicle hazard", () => {
    expect(types(synth("parked", () => 0, [], 40))).not.toContain("STOPPED");
  });
});
