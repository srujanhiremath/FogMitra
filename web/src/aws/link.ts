// One phone's live link to AWS IoT Core: anonymous Cognito identity, MQTT over WSS.
import mqtt, { type MqttClient } from "mqtt";
import { getAnonymousCreds, type Creds } from "./cognito";
import { presignIotUrl } from "./sigv4";
import { EventSigner } from "./signer";
import type { RuntimeConfig } from "../config";

export type LinkStatus = "connecting" | "online" | "offline";

/** Events published while offline are kept this long and sent once the link is back. */
export const QUEUE_MAX_AGE_MS = 120_000;
const QUEUE_MAX = 20;
const RETRY_MS = [2000, 4000, 8000, 15000];

export class IotLink {
  private client: MqttClient | null = null;
  private creds: Creds | null = null;
  private subs = new Set<string>();
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private retryTimer: ReturnType<typeof setTimeout> | undefined;
  private attempt = 0;
  private connecting = false;
  private stopped = true;
  /** Events not yet sent (offline, or waiting for the certificate), oldest first. */
  private queue: { body: Record<string, unknown>; at: number }[] = [];
  private sending = false;
  private signer: EventSigner;
  status: LinkStatus = "offline";
  /** An event left signed, for the event log. */
  onSigned: (type: string) => void = () => {};
  onStatus: (s: LinkStatus) => void = () => {};
  onMessage: (topic: string, body: unknown) => void = () => {};

  constructor(private cfg: RuntimeConfig) { this.signer = new EventSigner(cfg); }

  get deviceId() { return this.creds?.identityId ?? ""; }

  /** Connect now. If it fails, or the link later drops, it keeps retrying until close(). */
  async connect(): Promise<void> {
    this.stopped = false;
    if (this.connecting) return;
    this.connecting = true;
    clearTimeout(this.retryTimer);
    this.setStatus("connecting");
    let client: MqttClient | null = null;
    try {
      this.creds = await getAnonymousCreds(this.cfg.region, this.cfg.identityPoolId, this.creds?.identityId);
      const url = await presignIotUrl(this.cfg.iotEndpoint, this.cfg.region, this.creds);
      if (this.stopped) return;
      const c = mqtt.connect(url, {
        clientId: this.creds.identityId, // the IAM policy only lets an identity connect as itself
        protocolVersion: 4,
        clean: true,
        keepalive: 30,
        reconnectPeriod: 0, // we reconnect ourselves with fresh credentials
        connectTimeout: 10000,
      });
      client = c;
      c.on("error", () => {}); // failures also arrive as "close"; never let an error event go unhandled
      const old = this.client;
      this.client = c;
      old?.end(true);
      await new Promise<void>((resolve, reject) => {
        c.once("connect", () => resolve());
        c.once("error", reject);
        c.once("close", () => reject(new Error("connection closed")));
      });
      if (this.stopped || this.client !== c) { c.end(true); return; }
      c.on("message", (topic, payload) => {
        try { this.onMessage(topic, JSON.parse(new TextDecoder().decode(payload))); } catch { /* ignore junk */ }
      });
      c.on("close", () => {
        if (this.client !== c || this.stopped) return;
        this.setStatus("offline");
        this.scheduleRetry();
      });
      if (this.subs.size) this.subscribeChunked(c, [...this.subs]);
      this.attempt = 0;
      this.setStatus("online");
      this.signer.prepare(this.creds);
      void this.drain();
      // Credentials last an hour; reconnect with fresh ones a few minutes early.
      clearTimeout(this.refreshTimer);
      const ms = Math.max(60_000, this.creds.expiration - Date.now() - 5 * 60_000);
      this.refreshTimer = setTimeout(() => this.connect().catch(() => {}), ms);
    } catch (e) {
      if (client && this.client === client) { client.end(true); this.client = null; }
      if (!this.stopped) { this.setStatus("offline"); this.scheduleRetry(); }
      throw e;
    } finally {
      this.connecting = false;
    }
  }

  /** The app came back to the screen or the network returned: reconnect now if the link is down. */
  nudge() {
    if (this.stopped || this.connecting || this.client?.connected) return;
    this.attempt = 0;
    this.connect().catch(() => {});
  }

  private scheduleRetry() {
    clearTimeout(this.retryTimer);
    const ms = RETRY_MS[Math.min(this.attempt++, RETRY_MS.length - 1)];
    this.retryTimer = setTimeout(() => this.connect().catch(() => {}), ms);
  }

  /** Keep subscriptions equal to exactly these topics. */
  setSubscriptions(topics: string[]) {
    const want = new Set(topics);
    const add = [...want].filter((t) => !this.subs.has(t));
    const remove = [...this.subs].filter((t) => !want.has(t));
    this.subs = want;
    if (!this.client?.connected) return;
    for (const part of chunks(remove)) this.client.unsubscribe(part);
    this.subscribeChunked(this.client, add);
  }

  /** AWS IoT Core accepts at most 8 topic filters per SUBSCRIBE; more closes the connection. */
  private subscribeChunked(client: MqttClient, topics: string[]) {
    for (const part of chunks(topics)) client.subscribe(part, { qos: 1 });
  }

  /**
   * Telemetry is dropped while offline (a newer position follows within seconds).
   * Events are signed and sent in order; while offline they wait up to two minutes.
   * Returns true when the link is up (the event leaves right away, once signed).
   */
  publish(kind: "event" | "telemetry", body: Record<string, unknown>, qos: 0 | 1 = 1) {
    const up = !!this.client?.connected && !!this.creds;
    if (kind === "telemetry") {
      if (up) this.client!.publish(`fogmitra/telemetry/${this.creds!.identityId}`, JSON.stringify(body), { qos });
      return up;
    }
    if (this.stopped) return false;
    this.queue.push({ body, at: Date.now() });
    if (this.queue.length > QUEUE_MAX) this.queue.shift();
    void this.drain();
    return up;
  }

  /** Sign and send queued events, oldest first. Stops (keeping the rest) if the link or the certificate is not ready. */
  private async drain() {
    if (this.sending) return;
    this.sending = true;
    try {
      while (this.queue.length) {
        const q = this.queue[0]!;
        if (Date.now() - q.at > QUEUE_MAX_AGE_MS) { this.queue.shift(); continue; }
        const c = this.client, creds = this.creds;
        if (!c?.connected || !creds) return;
        let text: string;
        try { text = await this.signer.envelope(q.body, creds); }
        catch { setTimeout(() => void this.drain(), 3000); return; } // certificate not reachable yet: try again shortly
        if (this.client !== c || !c.connected) return; // dropped while signing: sent after reconnect
        c.publish(`fogmitra/event/${creds.identityId}`, text, { qos: 1 });
        this.queue.shift();
        this.onSigned(String(q.body.type));
      }
    } finally {
      this.sending = false;
    }
  }

  close() {
    this.stopped = true;
    clearTimeout(this.refreshTimer);
    clearTimeout(this.retryTimer);
    this.queue = [];
    const c = this.client;
    this.client = null;
    c?.end(true);
    this.setStatus("offline");
  }

  private setStatus(s: LinkStatus) { this.status = s; this.onStatus(s); }
}

export function chunks<T>(xs: T[], n = 8): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}
