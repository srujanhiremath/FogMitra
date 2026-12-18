// One phone's live link to AWS IoT Core: anonymous Cognito identity, MQTT over WSS.
import mqtt, { type MqttClient } from "mqtt";
import { getAnonymousCreds, type Creds } from "./cognito";
import { presignIotUrl } from "./sigv4";
import type { RuntimeConfig } from "../config";

export type LinkStatus = "connecting" | "online" | "offline";

export class IotLink {
  private client: MqttClient | null = null;
  private creds: Creds | null = null;
  private subs = new Set<string>();
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  status: LinkStatus = "offline";
  onStatus: (s: LinkStatus) => void = () => {};
  onMessage: (topic: string, body: unknown) => void = () => {};

  constructor(private cfg: RuntimeConfig) {}

  get deviceId() { return this.creds?.identityId ?? ""; }

  async connect(): Promise<void> {
    this.setStatus("connecting");
    this.creds = await getAnonymousCreds(this.cfg.region, this.cfg.identityPoolId, this.creds?.identityId);
    const url = await presignIotUrl(this.cfg.iotEndpoint, this.cfg.region, this.creds);
    const old = this.client;
    const client = mqtt.connect(url, {
      clientId: this.creds.identityId, // the IAM policy only lets an identity connect as itself
      protocolVersion: 4,
      clean: true,
      keepalive: 30,
      reconnectPeriod: 0, // we reconnect ourselves with fresh credentials
      connectTimeout: 10000,
    });
    this.client = client;
    old?.end(true);
    await new Promise<void>((resolve, reject) => {
      client.once("connect", () => resolve());
      client.once("error", reject);
    });
    client.on("message", (topic, payload) => {
      try { this.onMessage(topic, JSON.parse(new TextDecoder().decode(payload))); } catch { /* ignore junk */ }
    });
    client.on("close", () => {
      if (this.client !== client) return;
      this.setStatus("offline");
      setTimeout(() => this.connect().catch(() => this.setStatus("offline")), 2000);
    });
    if (this.subs.size) this.subscribeChunked(client, [...this.subs]);
    this.setStatus("online");
    // Credentials last an hour; reconnect with fresh ones a few minutes early.
    clearTimeout(this.refreshTimer);
    const ms = Math.max(60_000, this.creds.expiration - Date.now() - 5 * 60_000);
    this.refreshTimer = setTimeout(() => this.connect().catch(() => {}), ms);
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

  publish(kind: "event" | "telemetry", body: unknown, qos: 0 | 1 = 1) {
    if (!this.client?.connected || !this.creds) return false;
    this.client.publish(`fogmitra/${kind}/${this.creds.identityId}`, JSON.stringify(body), { qos });
    return true;
  }

  close() {
    clearTimeout(this.refreshTimer);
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
