// Lambda: IoT rule on fogmitra/event/+ -> check signature -> decide -> store -> fan out to the map cell.
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand, DeleteCommand, GetCommand } from "@aws-sdk/lib-dynamodb";
import { IoTDataPlaneClient, PublishCommand } from "@aws-sdk/client-iot-data-plane";
import { SFNClient, StartExecutionCommand, ExecutionAlreadyExists } from "@aws-sdk/client-sfn";
import { KMSClient, GetPublicKeyCommand } from "@aws-sdk/client-kms";
import { ConditionalCheckFailedException } from "@aws-sdk/client-dynamodb";
import { checkSigned, issuerKey, REPLAY_WINDOW_MS, type RejectReason } from "./signing.js";
import { decide } from "./decide.js";
import { parsePhoneEvent } from "./events.js";

const TABLE = process.env.TABLE_NAME!;
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const sfn = new SFNClient({});
const iot = new IoTDataPlaneClient({ endpoint: `https://${process.env.IOT_ENDPOINT}` });
const kms = new KMSClient({});
// KMS's public key, fetched once per container (started at cold start, before the first event needs it).
let issuer = loadIssuer();
function loadIssuer() {
  const p = kms.send(new GetPublicKeyCommand({ KeyId: process.env.KMS_KEY_ID })).then((r) => issuerKey(r.PublicKey!));
  p.catch(() => { issuer = loadIssuer(); });
  return p;
}

export async function handler(raw: unknown): Promise<void> {
  const env = (raw ?? {}) as { deviceId?: unknown; receivedAt?: unknown };
  const deviceId = typeof env.deviceId === "string" ? env.deviceId : "";
  const now = Date.now();
  const v = checkSigned(raw, deviceId, await issuer, now);
  if (!v.ok) return reject(v.reason);
  // A signed event is accepted once: a copy sent again is refused.
  try {
    await ddb.send(new PutCommand({
      TableName: TABLE,
      Item: { pk: `SIG#${v.replayKey}`, sk: "SIG", ttl: Math.ceil((now + REPLAY_WINDOW_MS) / 1000) },
      ConditionExpression: "attribute_not_exists(pk)",
    }));
  } catch (err) {
    if (err instanceof ConditionalCheckFailedException || (err as { name?: string }).name === "ConditionalCheckFailedException") return reject("replay");
    throw err;
  }
  const e = parsePhoneEvent({ ...v.event, deviceId, receivedAt: env.receivedAt });
  if (!e) { console.warn(JSON.stringify({ msg: "bad event", raw })); return; }
  const d = decide(e);
  if (d.kind === "ignore") return;

  if (d.kind === "sos") {
    try {
      await sfn.send(new StartExecutionCommand({
        stateMachineArn: process.env.LIFECYCLE_ARN,
        name: d.incidentId,
        input: JSON.stringify({ incidentId: d.incidentId, contacts: d.contacts, index: 0, lat: e.lat, lon: e.lon, detectedAt: e.detectedAt, name: e.name ?? "", simulated: !!e.simulated, count: d.contacts.length }),
      }));
      log("sos", e, d.incidentId);
    } catch (err) {
      if (err instanceof ExecutionAlreadyExists || (err as { name?: string }).name === "ExecutionAlreadyExists") log("sos-duplicate", e, d.incidentId);
      else throw err;
    }
    return;
  }

  if (d.kind === "retract") {
    // The car may have rolled into another cell since; use the cell we stored.
    const ptr = await ddb.send(new GetCommand({ TableName: TABLE, Key: { pk: `DEV#${e.deviceId}`, sk: "HAZ" } }));
    const cell: string = ptr.Item?.cell ?? d.cell;
    await Promise.all([
      ddb.send(new DeleteCommand({ TableName: TABLE, Key: { pk: `CELL#${cell}`, sk: `HAZ#${d.hazardId}` } })),
      ddb.send(new DeleteCommand({ TableName: TABLE, Key: { pk: `DEV#${e.deviceId}`, sk: "HAZ" } })),
    ]);
    await publish(cell, { action: "retract", id: d.hazardId, reason: d.reason, publishedAt: Date.now() });
    log("retract", e, d.hazardId);
    return;
  }

  const hazard = { ...d.hazard, publishedAt: Date.now() };
  // Fan out first: latency matters more than the write.
  await Promise.all([
    publish(d.cell, { action: "upsert", hazard, receivedAt: e.receivedAt }),
    ddb.send(new PutCommand({
      TableName: TABLE,
      Item: { pk: `CELL#${d.cell}`, sk: `HAZ#${hazard.id}`, ...hazard, ttl: Math.ceil(hazard.expiresAt / 1000) },
    })),
    ddb.send(new PutCommand({
      TableName: TABLE,
      Item: { pk: `DEV#${e.deviceId}`, sk: "HAZ", cell: d.cell, hazardId: hazard.id, ttl: Math.ceil(hazard.expiresAt / 1000) },
    })),
  ]);
  log("publish", e, hazard.id, hazard.publishedAt - e.detectedAt);
}

async function publish(cell: string, body: unknown) {
  await iot.send(new PublishCommand({ topic: `fogmitra/hazard/${cell}`, qos: 1, payload: new TextEncoder().encode(JSON.stringify(body)) }));
}

function log(action: string, e: { type: string; deviceId: string; simulated?: boolean }, id: string, phoneToPublishMs?: number) {
  console.log(JSON.stringify({ msg: "hazard", action, type: e.type, id, simulated: !!e.simulated, phoneToPublishMs }));
}

/** Refused events are logged with the reason, and counted as a CloudWatch metric (embedded metric format). */
function reject(reason: RejectReason) {
  console.log(JSON.stringify({
    _aws: { Timestamp: Date.now(), CloudWatchMetrics: [{ Namespace: "FogMitra", Dimensions: [["Reason"]], Metrics: [{ Name: "RejectedEvents", Unit: "Count" }] }] },
    msg: "rejected", Reason: reason, RejectedEvents: 1,
  }));
}
