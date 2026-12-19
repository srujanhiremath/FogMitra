// Lambda: POST /cert {pk}. IAM-authorised, so the caller is a phone's own anonymous Cognito identity.
// AWS KMS signs a 24 h certificate binding the phone's public key to that identity.
import { KMSClient, SignCommand } from "@aws-sdk/client-kms";
import type { APIGatewayProxyEventV2WithIAMAuthorizer, APIGatewayProxyResultV2 } from "aws-lambda";
import { certText, phoneKey } from "./signing.js";

const { KMS_KEY_ID, POOL_ID } = process.env as Record<string, string>;
const kms = new KMSClient({});

export async function handler(ev: APIGatewayProxyEventV2WithIAMAuthorizer): Promise<APIGatewayProxyResultV2> {
  // HTTP API puts the Cognito identity of a SigV4 caller here (the @types leave it as null).
  const who = (ev.requestContext.authorizer?.iam as unknown as { cognitoIdentity?: { identityId?: string; identityPoolId?: string } } | undefined)?.cognitoIdentity;
  if (!who?.identityId || who.identityPoolId !== POOL_ID) return json(403, { error: "phones only" });

  let pk = "";
  try {
    const body = JSON.parse(ev.isBase64Encoded ? Buffer.from(ev.body ?? "", "base64").toString() : ev.body ?? "{}");
    pk = typeof body.pk === "string" ? body.pk : "";
    phoneKey(pk); // throws unless it is a real P-256 public key
  } catch {
    return json(400, { error: "pk must be a P-256 public key (base64url, uncompressed)" });
  }

  const cert = certText(who.identityId, pk, Date.now());
  const r = await kms.send(new SignCommand({
    KeyId: KMS_KEY_ID,
    Message: new TextEncoder().encode(cert),
    MessageType: "RAW",
    SigningAlgorithm: "ECDSA_SHA_256",
  }));
  console.log(JSON.stringify({ msg: "cert issued" }));
  return json(200, { cert, sig: Buffer.from(r.Signature!).toString("base64") });
}

function json(statusCode: number, body: unknown): APIGatewayProxyResultV2 {
  return { statusCode, headers: { "content-type": "application/json" }, body: JSON.stringify(body) };
}
