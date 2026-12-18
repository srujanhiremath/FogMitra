// Streaming motion detector. Feed it accelerometer and GPS samples with their
// timestamps; it emits events. Pure (time is passed in), so recorded traces
// replay exactly in tests.

export const G = 9.80665;

export interface MotionConfig {
  crashPeakG: number;        // linear-acceleration spike that may be a crash
  crashMinPreSpeedKmh: number; // must have been moving at least this fast just before
  crashPreWindowMs: number;  // look-back for that speed
  crashConfirmWindowMs: number; // must come to (near) stop within this time
  crashStopSpeedKmh: number;
  hardBrakeDecelMs2: number; // GPS-derived deceleration threshold
  hardBrakeMinSpeedKmh: number;
  hardBrakeWindowMs: number;
  hardBrakeCooldownMs: number;
  stoppedSpeedKmh: number;
  stoppedAfterMs: number;     // stationary this long counts as stopped on the road
  stoppedRecentMovingKmh: number; // ...if we were moving this fast recently
  stoppedRecentWindowMs: number;
  movingAgainKmh: number;
}

export const DEFAULT_MOTION: MotionConfig = {
  crashPeakG: 2.5,
  crashMinPreSpeedKmh: 25,
  crashPreWindowMs: 5000,
  crashConfirmWindowMs: 6000,
  crashStopSpeedKmh: 5,
  hardBrakeDecelMs2: 4.0,
  hardBrakeMinSpeedKmh: 30,
  hardBrakeWindowMs: 2500,
  hardBrakeCooldownMs: 10000,
  stoppedSpeedKmh: 3,
  stoppedAfterMs: 15000,
  stoppedRecentMovingKmh: 20,
  stoppedRecentWindowMs: 120000,
  movingAgainKmh: 10,
};

export type MotionEvent =
  | { type: "CRASH_SUSPECTED"; t: number; peakG: number; preSpeedKmh: number }
  | { type: "CRASH_CONFIRMED"; t: number; peakG: number; preSpeedKmh: number; spikeAt: number }
  | { type: "CRASH_REJECTED"; t: number; reason: "kept_moving" | "no_gps" }
  | { type: "HARD_BRAKE"; t: number; decelMs2: number; fromKmh: number; toKmh: number }
  | { type: "STOPPED"; t: number }
  | { type: "MOVING"; t: number };

interface SpeedSample { t: number; kmh: number }

export class MotionDetector {
  private speeds: SpeedSample[] = [];
  private pending: { spikeAt: number; peakG: number; preSpeedKmh: number } | null = null;
  private lastHardBrake = -Infinity;
  private stoppedSince: number | null = null;
  private isStopped = false;
  private lastSpikeAt = -Infinity;

  constructor(private cfg: MotionConfig = DEFAULT_MOTION) {}

  /** Linear acceleration magnitude in m/s² (gravity removed). */
  pushAccel(t: number, linearMagMs2: number): MotionEvent[] {
    const g = linearMagMs2 / G;
    const out: MotionEvent[] = [];
    if (g < this.cfg.crashPeakG) return out;
    if (this.pending) { this.pending.peakG = Math.max(this.pending.peakG, g); return out; }
    if (t - this.lastSpikeAt < this.cfg.crashConfirmWindowMs) return out;
    this.lastSpikeAt = t;
    const pre = this.maxSpeedBetween(t - this.cfg.crashPreWindowMs, t);
    if (pre == null) { out.push({ type: "CRASH_REJECTED", t, reason: "no_gps" }); return out; }
    if (pre < this.cfg.crashMinPreSpeedKmh) return out; // a drop or knock while stationary/slow: ignore silently
    this.pending = { spikeAt: t, peakG: g, preSpeedKmh: pre };
    out.push({ type: "CRASH_SUSPECTED", t, peakG: g, preSpeedKmh: pre });
    return out;
  }

  /** GPS speed in km/h (null when the fix has no speed). */
  pushGps(t: number, kmh: number | null): MotionEvent[] {
    const out: MotionEvent[] = [];
    if (kmh != null && Number.isFinite(kmh)) {
      this.speeds.push({ t, kmh });
      const keep = t - this.cfg.stoppedRecentWindowMs;
      while (this.speeds.length && this.speeds[0]!.t < keep) this.speeds.shift();
    }
    out.push(...this.checkCrash(t, kmh));
    if (kmh != null) {
      out.push(...this.checkHardBrake(t, kmh));
      out.push(...this.checkStopped(t, kmh));
    }
    return out;
  }

  /** Call periodically (e.g. 1 Hz) so a crash with no further GPS still resolves. */
  tick(t: number): MotionEvent[] {
    return this.checkCrash(t, null);
  }

  private checkCrash(t: number, kmh: number | null): MotionEvent[] {
    const p = this.pending;
    if (!p) return [];
    if (kmh != null && t > p.spikeAt && kmh <= this.cfg.crashStopSpeedKmh) {
      this.pending = null;
      return [{ type: "CRASH_CONFIRMED", t, peakG: p.peakG, preSpeedKmh: p.preSpeedKmh, spikeAt: p.spikeAt }];
    }
    if (t - p.spikeAt >= this.cfg.crashConfirmWindowMs) {
      this.pending = null;
      const after = this.speeds.filter((s) => s.t > p.spikeAt);
      if (after.length === 0) return [{ type: "CRASH_REJECTED", t, reason: "no_gps" }];
      return [{ type: "CRASH_REJECTED", t, reason: "kept_moving" }];
    }
    return [];
  }

  private checkHardBrake(t: number, kmh: number): MotionEvent[] {
    if (t - this.lastHardBrake < this.cfg.hardBrakeCooldownMs) return [];
    const from = this.speeds.find((s) => s.t >= t - this.cfg.hardBrakeWindowMs);
    if (!from || from.t === t || from.kmh < this.cfg.hardBrakeMinSpeedKmh) return [];
    const decel = ((from.kmh - kmh) / 3.6) / ((t - from.t) / 1000);
    if (decel < this.cfg.hardBrakeDecelMs2) return [];
    this.lastHardBrake = t;
    return [{ type: "HARD_BRAKE", t, decelMs2: decel, fromKmh: from.kmh, toKmh: kmh }];
  }

  private checkStopped(t: number, kmh: number): MotionEvent[] {
    if (this.isStopped) {
      if (kmh >= this.cfg.movingAgainKmh) { this.isStopped = false; this.stoppedSince = null; return [{ type: "MOVING", t }]; }
      return [];
    }
    if (kmh > this.cfg.stoppedSpeedKmh) { this.stoppedSince = null; return []; }
    this.stoppedSince ??= t;
    if (t - this.stoppedSince < this.cfg.stoppedAfterMs) return [];
    const wasMoving = this.speeds.some((s) => s.t < this.stoppedSince! && s.kmh >= this.cfg.stoppedRecentMovingKmh);
    if (!wasMoving) return [];
    this.isStopped = true;
    return [{ type: "STOPPED", t }];
  }

  private maxSpeedBetween(a: number, b: number): number | null {
    let m: number | null = null;
    for (const s of this.speeds) if (s.t >= a && s.t <= b) m = Math.max(m ?? 0, s.kmh);
    return m;
  }
}

/** Recorded trace format (from the web Recorder screen). */
export interface Trace {
  label: string;
  note?: string;
  samples: Array<{ t: number; kind: "acc"; mag: number } | { t: number; kind: "gps"; kmh: number | null }>;
}

export function replayTrace(trace: Trace, cfg: MotionConfig = DEFAULT_MOTION): MotionEvent[] {
  const d = new MotionDetector(cfg);
  const events: MotionEvent[] = [];
  let lastTick = -Infinity;
  for (const s of trace.samples) {
    events.push(...(s.kind === "acc" ? d.pushAccel(s.t, s.mag) : d.pushGps(s.t, s.kmh)));
    if (s.t - lastTick >= 1000) { events.push(...d.tick(s.t)); lastTick = s.t; }
  }
  const end = trace.samples.at(-1)?.t ?? 0;
  events.push(...d.tick(end + 60000));
  return events;
}
