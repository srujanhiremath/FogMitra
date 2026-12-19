// A FogMitra vehicle: the client brain shared by the Drive screen (real sensors)
// and the Try-it screen (virtual cars). Decides locally which hazards matter.
import {
  assessHazard, cellAndNeighbours, distanceBucket, encodeGeohash, GEOHASH_PRECISION,
  DEFAULT_RELEVANCE, incidentKey, radioKey, relayLatencyMs, warningRangeM, type Hazard, type Me,
} from "@fogmitra/geo";
import { IotLink, type LinkStatus } from "./aws/link";
import type { RuntimeConfig } from "./config";

export interface Warning { hazard: Hazard; distanceM: number; bucket: number; latencyMs: number | null; at: number }

export interface VehicleState {
  status: LinkStatus;
  deviceId: string;
  me: Me | null;
  hazards: Hazard[];
  active: Warning | null;   // the nearest relevant hazard right now
  lastLatencyMs: number | null;
  silenced: Record<string, string>; // hazardId -> why it was not relevant (for the demo panel)
}

type PhoneEventType = "CRASH_SUSPECTED" | "CRASH_CONFIRMED" | "CANCELLED" | "HARD_BRAKE" | "STOPPED" | "MOVING" | "SOS";

export class Vehicle {
  readonly link: IotLink;
  private hazards = new Map<string, Hazard>();
  private spoken = new Map<string, number>(); // hazardId -> smallest bucket already announced
  private latency = new Map<string, number>();
  private cell = "";
  private listeners = new Set<(s: VehicleState) => void>();
  visibilityM: number | null = null;
  state: VehicleState = { status: "offline", deviceId: "", me: null, hazards: [], active: null, lastLatencyMs: null, silenced: {} };
  /** Called when a hazard newly becomes relevant or gets closer by a bucket. */
  onWarn: (w: Warning) => void = () => {};

  constructor(private cfg: RuntimeConfig) {
    this.link = new IotLink(cfg);
    this.link.onStatus = (s) => this.patch({ status: s, deviceId: this.link.deviceId });
    this.link.onMessage = (_t, body) => this.onHazardMessage(body);
  }

  private timer: ReturnType<typeof setInterval> | undefined;
  // Back on screen (after a call, the dialer, another app) or back on the network: reconnect at once.
  private wake = () => { if (document.visibilityState === "visible") this.link.nudge(); };
  async start() {
    if (!this.timer) {
      this.timer = setInterval(() => this.evaluate(), 1000); // expiry + re-check
      document.addEventListener("visibilitychange", this.wake);
      window.addEventListener("online", this.wake);
      window.addEventListener("focus", this.wake);
    }
    await this.link.connect();
    this.patch({ deviceId: this.link.deviceId });
  }
  stop() {
    clearInterval(this.timer); this.timer = undefined;
    document.removeEventListener("visibilitychange", this.wake);
    window.removeEventListener("online", this.wake);
    window.removeEventListener("focus", this.wake);
    this.link.close();
    this.ownKey = null;
    for (const [id, h] of this.hazards) if (h.via === "radio") { this.hazards.delete(id); this.spoken.delete(id); }
  }

  subscribe(fn: (s: VehicleState) => void) { this.listeners.add(fn); fn(this.state); return () => this.listeners.delete(fn); }

  setPosition(me: Me) {
    this.state.me = me;
    const cell = encodeGeohash(me.lat, me.lon, GEOHASH_PRECISION);
    if (cell !== this.cell) {
      this.cell = cell;
      const cells = cellAndNeighbours(cell);
      this.link.setSubscriptions(cells.map((c) => `fogmitra/hazard/${c}`));
      void this.backfill(cells);
    }
    this.evaluate();
  }

  sendEvent(type: PhoneEventType, extra: { simulated?: boolean; detectedAt?: number; contacts?: string[]; name?: string } = {}) {
    const me = this.state.me;
    if (!me) return false;
    return this.link.publish("event", {
      type, lat: me.lat, lon: me.lon, heading: me.heading, speedKmh: me.speedKmh,
      detectedAt: extra.detectedAt ?? Date.now(), sentAt: Date.now(), simulated: !!extra.simulated,
      ...(extra.contacts ? { contacts: extra.contacts, name: extra.name ?? "" } : {}),
    });
  }

  /** Hazards already active when we arrive in a cell (missed live messages). */
  private async backfill(cells: string[]) {
    try {
      const r = await fetch(`${this.cfg.apiUrl}/hazards?cells=${cells.join(",")}`);
      const { hazards } = (await r.json()) as { hazards: Hazard[] };
      for (const h of hazards) if (!this.hazards.has(h.id)) this.hazards.set(h.id, h);
      this.evaluate();
    } catch { /* offline: live messages still work */ }
  }

  /** Before any connection this phone has no AWS id yet: a per-session one keys its radio broadcasts. */
  private sessionId = `local-${Math.random().toString(36).slice(2)}${Date.now().toString(36)}`;
  private ownKey: number | null = null;
  /**
   * The key this phone's own hazard carries on the radio: the same key AWS's copy of it maps to.
   * Fixed for the whole drive once used, so a phone that connects later never mistakes its own
   * crash, relayed back to it, for someone else's.
   */
  radioKey(): number { return (this.ownKey ??= radioKey(this.link.deviceId || this.sessionId)); }

  /** A hazard heard from a nearby phone over Bluetooth. If AWS already told us about it, it is the same crash. */
  addRadioHazard(h: Hazard) {
    const k = incidentKey(h);
    if (k === this.radioKey()) return; // our own, heard back from a relay
    for (const known of this.hazards.values()) if (known.id !== h.id && incidentKey(known) === k) return;
    const prev = this.hazards.get(h.id);
    if (prev && prev.type !== h.type) this.spoken.delete(h.id);
    this.hazards.set(h.id, prev ? { ...h, hops: Math.min(prev.hops ?? h.hops ?? 0, h.hops ?? 0) } : h);
    this.latency.delete(h.id); // phones' clocks differ: no relay time for radio warnings
    this.evaluate();
  }

  private onHazardMessage(body: unknown) {
    const m = body as { action: string; hazard?: Hazard; id?: string };
    if (m.action === "upsert" && m.hazard) {
      // The same crash already heard over the radio: AWS's copy takes over, and is not spoken twice.
      const k = incidentKey(m.hazard);
      for (const [id, known] of this.hazards) {
        if (known.via === "radio" && incidentKey(known) === k) {
          const said = this.spoken.get(id);
          if (said != null && known.type === m.hazard.type) this.spoken.set(m.hazard.id, said);
          this.hazards.delete(id); this.spoken.delete(id);
        }
      }
      const prev = this.hazards.get(m.hazard.id);
      // Upgrading "sudden stop" to "crash" must be spoken again.
      if (prev && prev.type !== m.hazard.type) this.spoken.delete(m.hazard.id);
      this.hazards.set(m.hazard.id, m.hazard);
      const ms = relayLatencyMs(m.hazard, Date.now());
      if (ms != null) this.latency.set(m.hazard.id, ms); else this.latency.delete(m.hazard.id);
    } else if (m.action === "retract" && m.id) {
      this.hazards.delete(m.id);
      this.spoken.delete(m.id);
    }
    this.evaluate();
  }

  private evaluate() {
    const now = Date.now();
    const me = this.state.me;
    for (const [id, h] of this.hazards) if (h.expiresAt <= now) { this.hazards.delete(id); this.spoken.delete(id); }
    let best: Warning | null = null;
    const silenced: Record<string, string> = {};
    if (me) {
      const opts = { ...DEFAULT_RELEVANCE, maxDistanceM: warningRangeM(this.visibilityM) };
      for (const h of this.hazards.values()) {
        const r = assessHazard(me, h, now, this.link.deviceId, opts);
        if (!r.relevant) { silenced[h.id] = r.reason; continue; }
        const w: Warning = { hazard: h, distanceM: r.distanceM, bucket: distanceBucket(r.distanceM), latencyMs: this.latency.get(h.id) ?? null, at: now };
        if (!best || w.distanceM < best.distanceM) best = w;
        const prev = this.spoken.get(h.id);
        if (prev == null || w.bucket < prev) {
          this.spoken.set(h.id, w.bucket);
          this.onWarn(w);
        }
      }
    }
    // The nearest warning's own relay time, or none if its clocks disagree: never another hazard's.
    const lastLatencyMs = best ? best.latencyMs : this.state.lastLatencyMs;
    this.patch({ hazards: [...this.hazards.values()], active: best, silenced, lastLatencyMs });
  }

  private patch(p: Partial<VehicleState>) {
    this.state = { ...this.state, ...p };
    for (const l of this.listeners) l(this.state);
  }
}
