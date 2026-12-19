// Offline relay in the Android app: phones with no signal warn each other over Bluetooth LE.
// The crashed phone broadcasts its hazard; every phone that hears it checks "is it behind me?",
// speaks the warning and passes it on, up to MAX_HOPS times. The native add-on
// (android/.../RadioPlugin.java) only moves bytes; the packet format is in @fogmitra/geo.
import { registerPlugin, type PluginListenerHandle } from "@capacitor/core";
import {
  decodeRadio, encodeRadio, fromHex, isFresh, keyHex, radioHazard, relayOf, toHex,
  type Hazard, type RadioPacket,
} from "@fogmitra/geo";
import { IS_APP } from "./native";

export type RadioPerm = "granted" | "denied" | "prompt";
export interface RadioStatus { supported: boolean; enabled: boolean; permission: RadioPerm; scanning: boolean; advertising: number }

interface FogRadioPlugin {
  status(): Promise<RadioStatus>;
  request(): Promise<{ permission: RadioPerm }>;
  enable(): Promise<void>;
  startScan(): Promise<void>;
  advertise(o: { id: string; hex: string }): Promise<void>;
  stopAdvertise(o: { id: string }): Promise<void>;
  stop(): Promise<void>;
  addListener(e: "packet", f: (p: { hex: string; rssi: number }) => void): Promise<PluginListenerHandle>;
  addListener(e: "radioError", f: (p: { error: string }) => void): Promise<PluginListenerHandle>;
  addListener(e: "bluetooth", f: (p: { on: boolean }) => void): Promise<PluginListenerHandle>;
}

let plugin: FogRadioPlugin | null = null;
function fogRadio(): FogRadioPlugin {
  plugin ??= registerPlugin<FogRadioPlugin>("FogRadio");
  return plugin;
}

/** null on the website: browsers can't broadcast over Bluetooth. */
export async function radioStatus(): Promise<RadioStatus | null> {
  if (!IS_APP) return null;
  try { return await fogRadio().status(); } catch { return null; }
}
/** Android's "Allow FogMitra to find nearby devices?" prompt. */
export async function requestRadio(): Promise<RadioPerm> {
  try { return (await fogRadio().request()).permission; } catch { return "denied"; }
}
/** Android's "Turn on Bluetooth?" dialog. */
export async function enableBluetooth(): Promise<void> {
  try { await fogRadio().enable(); } catch { /* the checklist shows it is still off */ }
}

/** A relayed copy is broadcast this long; the crashed phone broadcasts until it moves again. */
const RELAY_MS = 3 * 60 * 1000;
/** Phones broadcast a handful of packets at once at most; the oldest relay makes room. */
const MAX_RELAYS = 3;
const OWN = "own";
/** How often to restart anything Bluetooth dropped (switched off and on, permission given late). */
const HEAL_MS = 3000;

export class RadioRelay {
  private handles: PluginListenerHandle[] = [];
  /** Broadcasts that should be on (id -> bytes) and the ones that are. */
  private wanted = new Map<string, string>();
  private live = new Set<string>();
  private relayTimers = new Map<number, ReturnType<typeof setTimeout>>(); // key -> when to stop relaying
  private heard = new Map<number, number>(); // key -> fewest hops heard
  private heal: ReturnType<typeof setInterval> | undefined;
  private healing = false;
  private running = false;
  private ownKey: number | null = null;
  private count = 0;
  private listening = false;
  /** A hazard heard for the first time (or by a shorter path). */
  onHazard: (h: Hazard) => void = () => {};
  /** Packets heard and broadcasts running, for the screen. */
  onActivity: (a: { heard: number; broadcasting: boolean; listening: boolean }) => void = () => {};

  async start() {
    if (!IS_APP || this.running) return;
    this.running = true;
    const r = fogRadio();
    this.handles.push(await r.addListener("packet", (p) => this.onPacket(p.hex)));
    this.handles.push(await r.addListener("radioError", () => { this.listening = false; this.emit(); }));
    this.handles.push(await r.addListener("bluetooth", (b) => {
      if (b.on) { void this.restore(); return; }
      this.listening = false; this.live.clear(); this.emit();
    }));
    await this.restore();
    this.heal = setInterval(() => void this.restore(), HEAL_MS);
  }

  /** Listen, and broadcast everything that should be on air but isn't. */
  private async restore() {
    if (!this.running || this.healing) return;
    this.healing = true;
    try {
      const r = fogRadio();
      if (!this.listening) {
        try { await r.startScan(); this.listening = true; } catch { this.listening = false; }
      }
      for (const [id, hex] of this.wanted) {
        if (this.live.has(id)) continue;
        try { await r.advertise({ id, hex }); this.live.add(id); } catch { /* Bluetooth off or too many broadcasts: next round */ }
      }
    } finally {
      this.healing = false;
      this.emit();
    }
  }

  private async put(id: string, hex: string) {
    this.wanted.set(id, hex);
    this.live.delete(id);
    if (!this.running) return;
    try { await fogRadio().advertise({ id, hex }); this.live.add(id); } catch { /* restored later */ }
    this.emit();
  }

  private async drop(id: string) {
    this.wanted.delete(id);
    this.live.delete(id);
    try { await fogRadio().stopAdvertise({ id }); } catch { /* already gone */ }
    this.emit();
  }

  /** Broadcast this phone's own hazard until stopOwn(): the cars behind hear it with no signal. */
  async broadcastOwn(p: RadioPacket) {
    if (!IS_APP) return;
    this.ownKey = p.key;
    await this.put(OWN, toHex(encodeRadio(p)));
  }

  async stopOwn() {
    if (!IS_APP) return;
    await this.drop(OWN);
  }

  /** This phone's own key, so its own broadcast heard back from a relay is ignored. */
  setOwnKey(key: number) { this.ownKey = key; }

  private onPacket(hex: string) {
    const p = decodeRadio(fromHex(hex));
    if (!p || !isFresh(p, Date.now()) || p.key === this.ownKey) return;
    const best = this.heard.get(p.key);
    if (best != null && best <= p.hops) return; // already heard, by as short a path
    this.heard.set(p.key, p.hops);
    this.count++;
    this.onHazard(radioHazard(p));
    void this.relay(p);
    this.emit();
  }

  private async relay(p: RadioPacket) {
    const next = relayOf(p);
    if (!next || this.relayTimers.has(p.key)) return;
    if (this.relayTimers.size >= MAX_RELAYS) await this.endRelay(this.relayTimers.keys().next().value!);
    this.relayTimers.set(p.key, setTimeout(() => void this.endRelay(p.key), RELAY_MS));
    await this.put(`relay-${keyHex(p.key)}`, toHex(encodeRadio(next)));
  }

  private async endRelay(key: number) {
    clearTimeout(this.relayTimers.get(key));
    this.relayTimers.delete(key);
    await this.drop(`relay-${keyHex(key)}`);
  }

  async stop() {
    if (!this.running) return;
    this.running = false;
    clearInterval(this.heal);
    for (const t of this.relayTimers.values()) clearTimeout(t);
    this.relayTimers.clear();
    this.wanted.clear(); this.live.clear(); this.heard.clear();
    for (const h of this.handles) void h.remove();
    this.handles = [];
    try { await fogRadio().stop(); } catch { /* already stopped */ }
    this.listening = false; this.count = 0; this.ownKey = null;
    this.emit();
  }

  private emit() { this.onActivity({ heard: this.count, broadcasting: this.live.size > 0, listening: this.listening }); }
}
