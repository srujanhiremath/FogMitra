// Step Functions task (waitForTaskToken): email one contact, store a short
// acknowledge code -> task token. The execution waits until the contact taps
// the link (ack -> SendTaskSuccess) or 90 s pass (timeout -> next contact).
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, PutCommand } from "@aws-sdk/lib-dynamodb";
import { SNSClient, PublishCommand } from "@aws-sdk/client-sns";
import { GeoPlacesClient, ReverseGeocodeCommand } from "@aws-sdk/client-geo-places";
import { composeAlert, newAckCode } from "./sos.js";

const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const sns = new SNSClient({});
const places = new GeoPlacesClient({});
const { TABLE_NAME, TOPIC_ARN, PUBLIC_URL } = process.env as Record<string, string>;

interface Input {
  taskToken: string;
  incidentId: string;
  contacts: string[];
  index: number;
  lat: number; lon: number; detectedAt: number;
  name?: string; simulated?: boolean; place?: string;
}

export async function handler(ev: { taskToken: string; input: Omit<Input, "taskToken"> }): Promise<void> {
  const i: Input = { ...ev.input, taskToken: ev.taskToken };
  const contactId = i.contacts[i.index]!;
  const place = i.place ?? (await reverseGeocode(i.lat, i.lon));
  const code = newAckCode();
  await ddb.send(new PutCommand({
    TableName: TABLE_NAME,
    Item: { pk: `ACK#${code}`, sk: "ACK", taskToken: i.taskToken, incidentId: i.incidentId, contactId, ttl: Math.floor(Date.now() / 1000) + 86400 },
  }));
  const { subject, body } = composeAlert({
    name: i.name || undefined, lat: i.lat, lon: i.lon, detectedAt: i.detectedAt, place, simulated: i.simulated,
    attempt: i.index + 1, total: i.contacts.length, ackUrl: `${PUBLIC_URL}/ack/${code}`,
  });
  await sns.send(new PublishCommand({
    TopicArn: TOPIC_ARN, Subject: subject, Message: body,
    MessageAttributes: { contactId: { DataType: "String", StringValue: contactId } }, // filter policy routes it to one inbox
  }));
  console.log(JSON.stringify({ msg: "contact alerted", incidentId: i.incidentId, attempt: i.index + 1, of: i.contacts.length }));
}

async function reverseGeocode(lat: number, lon: number): Promise<string | undefined> {
  try {
    const r = await places.send(new ReverseGeocodeCommand({ QueryPosition: [lon, lat], MaxResults: 1, Language: "en" }));
    const a = r.ResultItems?.[0]?.Address;
    return [a?.Locality, a?.District, a?.Region?.Name].filter(Boolean).slice(0, 2).join(", ") || r.ResultItems?.[0]?.Title;
  } catch (e) {
    console.warn("reverse geocode failed", (e as Error).message);
    return undefined;
  }
}
