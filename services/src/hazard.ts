// Lambda: IoT rule on fogmitra/event/+ -> decide -> store -> fan out to the map cell.
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand, DeleteCommand, GetCommand } from "@aws-sdk/lib-dynamodb";
import { IoTDataPlaneClient, PublishCommand } from "@aws-sdk/client-iot-data-plane";
import { SFNClient, StartExecutionCommand, ExecutionAlreadyExists } from "@aws-sdk/client-sfn";
import { decide } from "./decide.js";
import { parsePhoneEvent } from "./events.js";

const TABLE = process.env.TABLE_NAME!;
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const sfn = new SFNClient({});
const iot = new IoTDataPlaneClient({ endpoint: `https://${process.env.IOT_ENDPOINT}` });

export async function handler(raw: unknown): Promise<void> {
  const e = parsePhoneEvent(raw);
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
