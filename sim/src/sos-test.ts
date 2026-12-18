// End-to-end test of the emergency lifecycle on the deployed stack.
// Dummy contact ids (no real inbox). Contact 1 never acknowledges, so after
// 90 s Step Functions escalates to contact 2, which acknowledges via the link.
// Also checks that a repeated SOS for the same crash does not start a second incident.
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import mqtt from "mqtt";
import { getAnonymousCreds } from "../../web/src/aws/cognito.js";
import { presignIotUrl } from "../../web/src/aws/sigv4.js";

const out = JSON.parse(readFileSync(new URL("../../cdk-outputs.json", import.meta.url), "utf8")).FogMitra;
const aws = (...args: string[]) => JSON.parse(execFileSync("aws", [...args, "--output", "json"], { env: { ...process.env, AWS_PROFILE: "fogmitra", AWS_REGION: "ap-south-1" } }).toString() || "{}");
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const creds = await getAnonymousCreds(out.Region, out.IdentityPoolId);
const client = mqtt.connect(await presignIotUrl(out.IotEndpoint, out.Region, creds), { clientId: creds.identityId, protocolVersion: 4, reconnectPeriod: 0 });
await new Promise<void>((r, j) => { client.once("connect", () => r()); client.once("error", j); });
const crashAt = Date.now();
const sos = { type: "SOS", lat: 28.0905, lon: 77.6687, heading: 148, speedKmh: 0, detectedAt: crashAt, simulated: true, name: "Test", contacts: ["c-test00000001", "c-test00000002"] };
client.publish(`fogmitra/event/${creds.identityId}`, JSON.stringify(sos), { qos: 1 });
await sleep(800);
client.publish(`fogmitra/event/${creds.identityId}`, JSON.stringify(sos), { qos: 1 }); // duplicate
await sleep(4000);

const id = creds.identityId.replace(/[^A-Za-z0-9-]/g, "").slice(-20);
const execs = aws("stepfunctions", "list-executions", "--state-machine-arn", out.LifecycleArn).executions.filter((e: { name: string }) => e.name.includes(id));
console.log(`executions for this crash: ${execs.length} (expect 1)`);
const arn = execs[0].executionArn;

const acks = () => aws("dynamodb", "scan", "--table-name", out.TableName, "--filter-expression", "begins_with(pk, :a)", "--expression-attribute-values", JSON.stringify({ ":a": { S: "ACK#" } })).Items
  .filter((i: { incidentId: { S: string } }) => i.incidentId.S.includes(id));
console.log(`alerted so far: ${acks().map((a: { contactId: { S: string } }) => a.contactId.S).join(", ")}`);
console.log("waiting 95 s for contact 1 to time out…");
await sleep(95000);
const second = acks().find((a: { contactId: { S: string } }) => a.contactId.S === "c-test00000002");
console.log(`escalated to contact 2: ${!!second}`);
if (second) {
  const code = second.pk.S.slice(4);
  const res = await fetch(`${out.ApiUrl}/ack/${code}`);
  const html = await res.text();
  console.log(`ack page: ${res.status} "${html.match(/<h1>(.*?)<\/h1>/)?.[1]}"`);
}
await sleep(3000);
const d = aws("stepfunctions", "describe-execution", "--execution-arn", arn);
const inc = aws("dynamodb", "get-item", "--table-name", out.TableName, "--key", JSON.stringify({ pk: { S: `INCIDENT#${execs[0].name}` }, sk: { S: "META" } })).Item;
console.log(`execution: ${d.status}; incident status: ${inc?.status?.S}, acked by: ${inc?.ackedBy?.S}`);
client.end(true);
process.exit(0);
