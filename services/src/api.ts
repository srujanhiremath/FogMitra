// HTTP API:
//   GET    /hazards?cells=a,b     active hazards in those map cells
//   POST   /contacts {email,name}  register an emergency contact (SNS email subscription)
//   GET    /contacts/{id}          has the contact confirmed the subscription?
//   DELETE /contacts/{id}          remove a contact
//   GET    /ack/{code}             a contact acknowledges an alert (resumes Step Functions)
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand, PutCommand, GetCommand, DeleteCommand } from "@aws-sdk/lib-dynamodb";
import { SNSClient, SubscribeCommand, GetSubscriptionAttributesCommand, SetSubscriptionAttributesCommand, UnsubscribeCommand, ListSubscriptionsByTopicCommand } from "@aws-sdk/client-sns";
import { SFNClient, SendTaskSuccessCommand } from "@aws-sdk/client-sfn";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";
import { EMAIL, newContactId, policyWith, policyWithout } from "./sos.js";
import { CONTACT_ID } from "./events.js";

const { TABLE_NAME: TABLE, TOPIC_ARN } = process.env as Record<string, string>;
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const sns = new SNSClient({});
const sfn = new SFNClient({});
const CELL = /^[0-9b-hjkmnp-z]{4,7}$/;

export async function handler(ev: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const method = ev.requestContext.http.method;
  const path = ev.rawPath;
  try {
    if (method === "GET" && path === "/hazards") return await hazards(ev);
    if (method === "POST" && path === "/contacts") return await addContact(ev);
    const cm = path.match(/^\/contacts\/(c-[a-z0-9]{12})$/);
    if (cm && method === "GET") return await contactStatus(cm[1]!);
    if (cm && method === "DELETE") return await removeContact(cm[1]!);
    const am = path.match(/^\/ack\/([A-Z0-9]{10})$/);
    if (am && method === "GET") return await ack(am[1]!);
    return json(404, { error: "not found" });
  } catch (e) {
    console.error(e);
    return json(500, { error: "internal error" });
  }
}

async function hazards(ev: APIGatewayProxyEventV2) {
  const cells = (ev.queryStringParameters?.cells ?? "").split(",").filter((c) => CELL.test(c)).slice(0, 25);
  const now = Date.now();
  const results = await Promise.all(cells.map((c) => ddb.send(new QueryCommand({
    TableName: TABLE,
    KeyConditionExpression: "pk = :pk AND begins_with(sk, :h)",
    ExpressionAttributeValues: { ":pk": `CELL#${c}`, ":h": "HAZ#" },
  }))));
  const list = results.flatMap((r) => r.Items ?? [])
    .filter((h) => (h.expiresAt as number) > now) // DynamoDB TTL deletion lags; filter ourselves
    .map(({ pk, sk, ttl, ...h }) => h);
  return json(200, { hazards: list, now });
}

async function addContact(ev: APIGatewayProxyEventV2) {
  const body = parseBody(ev);
  const email = typeof body.email === "string" ? body.email.trim() : "";
  if (!EMAIL.test(email)) return json(400, { error: "Enter a valid email address" });
  const contactId = newContactId();
  let arn: string;
  try {
    const sub = await sns.send(new SubscribeCommand({
      TopicArn: TOPIC_ARN, Protocol: "email", Endpoint: email, ReturnSubscriptionArn: true,
      Attributes: { FilterPolicy: JSON.stringify({ contactId: [contactId] }) }, // each alert reaches exactly one inbox
    }));
    arn = sub.SubscriptionArn!;
  } catch (e) {
    // SNS keeps one subscription per address. If this address was added before (another
    // phone, a reinstall), it refuses a second one "with different attributes": reuse it.
    if (!isAlreadySubscribed(e)) throw e;
    const existing = await existingSubscription(email);
    if (!existing) return json(409, { error: "This address is still waiting to confirm an earlier FogMitra email. Ask them to tap “Confirm subscription” in it, then add them again." });
    arn = existing;
    const a = await sns.send(new GetSubscriptionAttributesCommand({ SubscriptionArn: arn }));
    await sns.send(new SetSubscriptionAttributesCommand({ SubscriptionArn: arn, AttributeName: "FilterPolicy", AttributeValue: policyWith(a.Attributes?.FilterPolicy, contactId) }));
    console.log(JSON.stringify({ msg: "contact reuses an existing subscription", contactId }));
  }
  // The email address lives only in SNS; we keep just the subscription pointer.
  await ddb.send(new PutCommand({ TableName: TABLE, Item: { pk: `CONTACT#${contactId}`, sk: "CONTACT", subscriptionArn: arn, createdAt: Date.now() } }));
  return json(201, { contactId, confirmed: await isConfirmed(arn) });
}

function isAlreadySubscribed(e: unknown): boolean {
  const { name, message } = e as { name?: string; message?: string };
  return name === "InvalidParameterException" && /already exists/i.test(message ?? "");
}

/** The ARN of this address's subscription on our topic, if SNS will give it to us. */
async function existingSubscription(email: string): Promise<string | undefined> {
  // Subscribing again with no attributes returns the existing subscription.
  try {
    const sub = await sns.send(new SubscribeCommand({ TopicArn: TOPIC_ARN, Protocol: "email", Endpoint: email, ReturnSubscriptionArn: true }));
    if (sub.SubscriptionArn?.startsWith("arn:")) return sub.SubscriptionArn;
  } catch (e) { if (!isAlreadySubscribed(e)) throw e; }
  // Otherwise look it up. Confirmed subscriptions are listed with their ARN; pending ones are not.
  let next: string | undefined;
  do {
    const page = await sns.send(new ListSubscriptionsByTopicCommand({ TopicArn: TOPIC_ARN, NextToken: next }));
    const hit = page.Subscriptions?.find((s) => s.Protocol === "email" && s.Endpoint?.toLowerCase() === email.toLowerCase() && s.SubscriptionArn?.startsWith("arn:"));
    if (hit) return hit.SubscriptionArn;
    next = page.NextToken;
  } while (next);
  return undefined;
}

async function isConfirmed(arn: string): Promise<boolean> {
  const a = await sns.send(new GetSubscriptionAttributesCommand({ SubscriptionArn: arn }));
  return a.Attributes?.PendingConfirmation === "false";
}

async function contactStatus(id: string) {
  if (!CONTACT_ID.test(id)) return json(400, { error: "bad id" });
  const item = (await ddb.send(new GetCommand({ TableName: TABLE, Key: { pk: `CONTACT#${id}`, sk: "CONTACT" } }))).Item;
  if (!item) return json(404, { error: "unknown contact" });
  return json(200, { contactId: id, confirmed: await isConfirmed(item.subscriptionArn) });
}

async function removeContact(id: string) {
  const item = (await ddb.send(new GetCommand({ TableName: TABLE, Key: { pk: `CONTACT#${id}`, sk: "CONTACT" } }))).Item;
  if (item) {
    // The subscription may be shared with other contact ids for the same address:
    // drop just this id, and unsubscribe only when it was the last one.
    try {
      const a = await sns.send(new GetSubscriptionAttributesCommand({ SubscriptionArn: item.subscriptionArn }));
      const rest = policyWithout(a.Attributes?.FilterPolicy, id);
      if (rest) await sns.send(new SetSubscriptionAttributesCommand({ SubscriptionArn: item.subscriptionArn, AttributeName: "FilterPolicy", AttributeValue: rest }));
      else await sns.send(new UnsubscribeCommand({ SubscriptionArn: item.subscriptionArn }));
    } catch (e) { console.warn("unsubscribe failed", (e as Error).name); }
    await ddb.send(new DeleteCommand({ TableName: TABLE, Key: { pk: `CONTACT#${id}`, sk: "CONTACT" } }));
  }
  return json(200, { removed: true });
}

async function ack(code: string) {
  const item = (await ddb.send(new GetCommand({ TableName: TABLE, Key: { pk: `ACK#${code}`, sk: "ACK" } }))).Item;
  if (!item) return page("Link expired", "This alert link is no longer active. If you are still worried, call them, or call 112.");
  try {
    await sfn.send(new SendTaskSuccessCommand({ taskToken: item.taskToken, output: JSON.stringify({ ackedBy: item.contactId, ackedAt: Date.now() }) }));
  } catch (e) {
    const n = (e as { name?: string }).name;
    if (n === "TaskTimedOut" || n === "TaskDoesNotExist" || n === "InvalidToken") {
      return page("Thank you", "The alert had already moved on to the next contact, but your response is noted. Please call them, or 112 if you cannot reach them.");
    }
    throw e;
  }
  await ddb.send(new DeleteCommand({ TableName: TABLE, Key: { pk: `ACK#${code}`, sk: "ACK" } }));
  return page("Thank you, you're on it", "FogMitra will not alert anyone else. Please call them now. If you cannot reach them, call 112 and share the map location from the email.");
}

function parseBody(ev: APIGatewayProxyEventV2): Record<string, unknown> {
  try {
    const raw = ev.isBase64Encoded ? Buffer.from(ev.body ?? "", "base64").toString() : ev.body ?? "{}";
    const v = JSON.parse(raw);
    return typeof v === "object" && v ? v : {};
  } catch { return {}; }
}

function json(statusCode: number, body: unknown): APIGatewayProxyResultV2 {
  return { statusCode, headers: { "content-type": "application/json", "cache-control": "no-store" }, body: JSON.stringify(body) };
}

function page(title: string, text: string): APIGatewayProxyResultV2 {
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title} · FogMitra</title>
<style>body{font-family:system-ui,sans-serif;background:#0b0f14;color:#e8eef5;display:grid;place-items:center;min-height:100vh;margin:0;padding:24px}main{max-width:520px}h1{font-size:30px}p{font-size:19px;line-height:1.5;color:#c9d4df}a{display:inline-block;margin-top:12px;background:#ff5a4f;color:#fff;padding:14px 22px;border-radius:10px;text-decoration:none;font-weight:700}</style>
</head><body><main><h1>${title}</h1><p>${text}</p><a href="tel:112">Call 112</a></main></body></html>`;
  return { statusCode: 200, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" }, body: html };
}
