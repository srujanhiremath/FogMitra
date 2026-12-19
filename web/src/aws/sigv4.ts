// Presigned SigV4 URL for AWS IoT Core MQTT over WebSocket (service "iotdevicegateway").
// IoT requires the session token to be appended *after* signing.
import type { Creds } from "./cognito";

const enc = new TextEncoder();
const hex = (b: ArrayBuffer) => [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, "0")).join("");
async function sha256(s: string) { return hex(await crypto.subtle.digest("SHA-256", enc.encode(s))); }
async function hmac(key: ArrayBuffer | Uint8Array, s: string) {
  const k = await crypto.subtle.importKey("raw", key as BufferSource, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", k, enc.encode(s));
}

export async function presignIotUrl(endpoint: string, region: string, creds: Creds): Promise<string> {
  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, ""); // YYYYMMDDTHHMMSSZ
  const date = amzDate.slice(0, 8);
  const service = "iotdevicegateway";
  const scope = `${date}/${region}/${service}/aws4_request`;
  const q = new URLSearchParams({
    "X-Amz-Algorithm": "AWS4-HMAC-SHA256",
    "X-Amz-Credential": `${creds.accessKeyId}/${scope}`,
    "X-Amz-Date": amzDate,
    "X-Amz-Expires": "86400",
    "X-Amz-SignedHeaders": "host",
  });
  const canonicalQuery = [...q.entries()].sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  const canonicalRequest = ["GET", "/mqtt", canonicalQuery, `host:${endpoint}\n`, "host", await sha256("")].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256(canonicalRequest)].join("\n");
  let key: ArrayBuffer = await hmac(enc.encode(`AWS4${creds.secretKey}`), date);
  for (const part of [region, service, "aws4_request"]) key = await hmac(key, part);
  const sig = hex(await hmac(key, toSign));
  return `wss://${endpoint}/mqtt?${canonicalQuery}&X-Amz-Signature=${sig}&X-Amz-Security-Token=${encodeURIComponent(creds.sessionToken)}`;
}

/** SigV4 headers for an API Gateway (execute-api) request, so the API knows which anonymous identity called. */
export async function signApiRequest(url: string, method: string, body: string, region: string, creds: Creds): Promise<Record<string, string>> {
  const u = new URL(url);
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const date = amzDate.slice(0, 8);
  const service = "execute-api";
  const scope = `${date}/${region}/${service}/aws4_request`;
  const signedHeaders = "host;x-amz-date;x-amz-security-token";
  const canonicalHeaders = `host:${u.host}\nx-amz-date:${amzDate}\nx-amz-security-token:${creds.sessionToken}\n`;
  const path = u.pathname.split("/").map((p) => encodeURIComponent(decodeURIComponent(p))).join("/") || "/";
  const canonicalRequest = [method, path, "", canonicalHeaders, signedHeaders, await sha256(body)].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amzDate, scope, await sha256(canonicalRequest)].join("\n");
  let key: ArrayBuffer = await hmac(enc.encode(`AWS4${creds.secretKey}`), date);
  for (const part of [region, service, "aws4_request"]) key = await hmac(key, part);
  const sig = hex(await hmac(key, toSign));
  return {
    authorization: `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${sig}`,
    "x-amz-date": amzDate,
    "x-amz-security-token": creds.sessionToken,
  };
}
