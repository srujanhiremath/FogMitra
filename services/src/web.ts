// Serves the web app from a private S3 bucket over the HTTPS API Gateway
// domain (phone sensors require HTTPS). Hashed assets are cached for a year,
// voice clips for a day, index.html and config.json never.
// The Android APK is too big for a Lambda response (about 6 MB once encoded), so its
// link answers with a short-lived signed S3 link instead; the bucket stays private.
import { S3Client, GetObjectCommand, NoSuchKey } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import type { APIGatewayProxyEventV2, APIGatewayProxyResultV2 } from "aws-lambda";

const s3 = new S3Client({});
const BUCKET = process.env.SITE_BUCKET!;
const TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8",
  json: "application/json", svg: "image/svg+xml", png: "image/png", mp3: "audio/mpeg",
  webmanifest: "application/manifest+json", map: "application/json", ico: "image/x-icon", txt: "text/plain",
  apk: "application/vnd.android.package-archive",
};
const APK_LINK_SECONDS = 300;

/** download/<name>.apk: answered with a redirect to S3, never through the Lambda. */
export function isApk(key: string): boolean {
  return /^download\/[\w.-]+\.apk$/.test(key);
}

export function keyFor(path: string): string {
  const clean = decodeURIComponent(path).replace(/\.\.+/g, "").replace(/\/{2,}/g, "/").replace(/^\/+/, "");
  if (!clean || !/\.[a-z0-9]+$/i.test(clean)) return "index.html"; // SPA routes
  return clean;
}

export function cacheFor(key: string): string {
  if (key.startsWith("assets/")) return "public, max-age=31536000, immutable";
  if (key.startsWith("audio/")) return "public, max-age=86400";
  if (isApk(key)) return "public, max-age=31536000, immutable"; // each build has its own file name
  return "no-cache";
}

export async function handler(ev: APIGatewayProxyEventV2): Promise<APIGatewayProxyResultV2> {
  const key = keyFor(ev.rawPath);
  if (isApk(key)) {
    const name = key.slice("download/".length);
    const url = await getSignedUrl(s3, new GetObjectCommand({
      Bucket: BUCKET, Key: key,
      ResponseContentType: TYPES.apk, ResponseContentDisposition: `attachment; filename="${name}"`,
    }), { expiresIn: APK_LINK_SECONDS });
    return { statusCode: 302, headers: { location: url, "cache-control": "no-store" }, body: "" };
  }
  try {
    const obj = await s3.send(new GetObjectCommand({ Bucket: BUCKET, Key: key }));
    const body = Buffer.from(await obj.Body!.transformToByteArray());
    const ext = key.split(".").pop()!.toLowerCase();
    return {
      statusCode: 200,
      isBase64Encoded: true,
      headers: { "content-type": TYPES[ext] ?? "application/octet-stream", "cache-control": cacheFor(key), "x-content-type-options": "nosniff" },
      body: body.toString("base64"),
    };
  } catch (e) {
    if (e instanceof NoSuchKey || (e as { name?: string }).name === "NoSuchKey") return { statusCode: 404, body: "not found" };
    throw e;
  }
}
