// HTTP API: GET /hazards?cells=ttnfv,ttnfy  -> active hazards in those cells.
import { DynamoDBClient } from "@aws-sdk/client-dynamodb";
import { DynamoDBDocumentClient, QueryCommand } from "@aws-sdk/lib-dynamodb";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";

const TABLE = process.env.TABLE_NAME!;
const ddb = DynamoDBDocumentClient.from(new DynamoDBClient({}));
const CELL = /^[0-9b-hjkmnp-z]{4,7}$/;

export async function handler(ev: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const route = `${ev.requestContext.http.method} ${ev.rawPath}`;
  if (route === "GET /hazards") {
    const cells = (ev.queryStringParameters?.cells ?? "").split(",").filter((c) => CELL.test(c)).slice(0, 25);
    const now = Date.now();
    const results = await Promise.all(cells.map((c) => ddb.send(new QueryCommand({
      TableName: TABLE,
      KeyConditionExpression: "pk = :pk AND begins_with(sk, :h)",
      ExpressionAttributeValues: { ":pk": `CELL#${c}`, ":h": "HAZ#" },
    }))));
    const hazards = results.flatMap((r) => r.Items ?? [])
      .filter((h) => (h.expiresAt as number) > now) // DynamoDB TTL deletion lags; filter ourselves
      .map(({ pk, sk, ttl, ...h }) => h);
    return json(200, { hazards, now });
  }
  return json(404, { error: "not found" });
}

function json(statusCode: number, body: unknown): APIGatewayProxyResultV2 {
  return { statusCode, headers: { "content-type": "application/json", "cache-control": "no-store" }, body: JSON.stringify(body) };
}
