// End-to-end check against the deployed stack, from this machine:
// car A publishes a crash; car B (800 m behind) must receive it, car C
// (opposite carriageway) receives it too but must decide it is not relevant.
// Prints relay latency. Usage: npm run smoke -w sim [-- runs]
import { readFileSync } from "node:fs";
import mqtt from "mqtt";
import { assessHazard, cellAndNeighbours, destination, encodeGeohash, GEOHASH_PRECISION, type Hazard, type Me } from "@fogmitra/geo";
import { getAnonymousCreds } from "../../web/src/aws/cognito.js";
import { presignIotUrl } from "../../web/src/aws/sigv4.js";

const out = JSON.parse(readFileSync(new URL("../../cdk-outputs.json", import.meta.url), "utf8")).FogMitra;
const cfg = { region: out.Region, identityPoolId: out.IdentityPoolId, iotEndpoint: out.IotEndpoint };

async function car(name: string) {
  const creds = await getAnonymousCreds(cfg.region, cfg.identityPoolId);
  const url = await presignIotUrl(cfg.iotEndpoint, cfg.region, creds);
  const client = mqtt.connect(url, { clientId: creds.identityId, protocolVersion: 4, reconnectPeriod: 0 });
  await new Promise<void>((res, rej) => { client.once("connect", () => res()); client.once("error", rej); });
  return { name, client, id: creds.identityId };
}

const CRASH = { lat: 28.0905, lon: 77.6687 }, ROAD = 148;
const runs = Number(process.argv[2] ?? 5);
const [a, b, c] = await Promise.all([car("A"), car("B"), car("C")]);
console.log("connected:", a.id.slice(-8), b.id.slice(-8), c.id.slice(-8));
const meB: Me = { ...destination(CRASH, ROAD + 180, 800), heading: ROAD, speedKmh: 80 };
const meC: Me = { ...destination(CRASH, ROAD, 800), heading: (ROAD + 180) % 360, speedKmh: 80 };
const topics = cellAndNeighbours(encodeGeohash(CRASH.lat, CRASH.lon, GEOHASH_PRECISION)).map((x) => `fogmitra/hazard/${x}`);
// AWS IoT Core: at most 8 topic filters per SUBSCRIBE.
for (const x of [b, c]) for (let i = 0; i < topics.length; i += 8) await x.client.subscribeAsync(topics.slice(i, i + 8), { qos: 1 });

// Try publishing as someone else: the IAM policy must refuse it (connection gets dropped).
const lat: number[] = [];
for (let i = 0; i < runs; i++) {
  const sent = Date.now();
  const got = new Promise<{ b: Hazard; cRel: boolean }>((resolve) => {
    let hb: Hazard | null = null, cRel: boolean | null = null;
    const done = () => { if (hb && cRel != null) resolve({ b: hb, cRel }); };
    b.client.once("message", (_t, p) => { const m = JSON.parse(p.toString()); if (m.action === "upsert") { hb = m.hazard; lat.push(Date.now() - sent); } done(); });
    c.client.once("message", (_t, p) => { const m = JSON.parse(p.toString()); cRel = m.action === "upsert" && assessHazard(meC, m.hazard, Date.now(), c.id).relevant; done(); });
  });
  a.client.publish(`fogmitra/event/${a.id}`, JSON.stringify({ type: "HARD_BRAKE", ...CRASH, heading: ROAD, speedKmh: 70, detectedAt: sent, simulated: true }), { qos: 1 });
  const r = await Promise.race([got, new Promise<null>((res) => setTimeout(() => res(null), 8000))]);
  if (!r) { console.log(`run ${i + 1}: TIMEOUT`); continue; }
  const relB = assessHazard(meB, r.b, Date.now(), b.id);
  console.log(`run ${i + 1}: B got it in ${lat.at(-1)} ms, B relevant=${relB.relevant} (${Math.round(relB.distanceM)} m), C relevant=${r.cRel}`);
  await new Promise((res) => setTimeout(res, 300));
}
a.client.publish(`fogmitra/event/${a.id}`, JSON.stringify({ type: "MOVING", ...CRASH, heading: ROAD, speedKmh: 30, detectedAt: Date.now(), simulated: true }), { qos: 1 });
const sorted = [...lat].sort((x, y) => x - y);
const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))];
console.log(`latency phone->AWS->phone: n=${sorted.length} p50=${pct(50)} ms p95=${pct(95)} ms max=${sorted.at(-1)} ms`);

// Security check: A tries to publish an event as B. IoT should close A's connection.
const denied = await new Promise<boolean>((res) => {
  a.client.once("close", () => res(true));
  a.client.publish(`fogmitra/event/${b.id}`, JSON.stringify({ type: "CRASH_CONFIRMED", ...CRASH }), { qos: 1 });
  setTimeout(() => res(false), 4000);
});
console.log(`impersonation blocked by IAM policy: ${denied}`);
await new Promise((r) => setTimeout(r, 500));
for (const x of [a, b, c]) x.client.end(true);
process.exit(0);
