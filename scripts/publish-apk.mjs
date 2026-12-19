// Publish the APK built by scripts/build-apk.mjs to the website's download page.
//   node scripts/publish-apk.mjs
// Uploads dist-apk/fogmitra-<version>-b<build>.apk and download/latest.json (version, size,
// SHA-256, date) to the FogMitra stack's private site bucket, then removes older APKs,
// keeping the previous one so a download already in progress still finishes.
// Only touches the FogMitra stack's own bucket (stack output SiteBucket). Uses AWS_PROFILE=fogmitra.
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, statSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const env = { ...process.env, AWS_PROFILE: process.env.AWS_PROFILE ?? "fogmitra", AWS_REGION: "ap-south-1" };
const aws = (...args) => execFileSync("aws", [...args, "--region", "ap-south-1", "--output", "json"], { env, encoding: "utf8" });

const v = JSON.parse(readFileSync(join(root, "web/app-version.json"), "utf8"));
const file = `fogmitra-${v.version}-b${v.build}.apk`;
const apkPath = join(root, "dist-apk", file);
const bytes = statSync(apkPath).size;
const sha256 = createHash("sha256").update(readFileSync(apkPath)).digest("hex");

const outputs = JSON.parse(aws("cloudformation", "describe-stacks", "--stack-name", "FogMitra")).Stacks[0].Outputs;
const bucket = outputs.find((o) => o.OutputKey === "SiteBucket")?.OutputValue;
if (!bucket) throw new Error("Stack output SiteBucket not found: deploy the stack first");

// The APK first, then latest.json, so the page never points at a file that isn't there yet.
aws("s3", "cp", apkPath, `s3://${bucket}/download/${file}`, "--content-type", "application/vnd.android.package-archive", "--cache-control", "public, max-age=31536000, immutable", "--only-show-errors");
const latest = { version: v.version, build: v.build, file, bytes, sha256, publishedAt: new Date().toISOString() };
const tmp = join(mkdtempSync(join(tmpdir(), "fm-")), "latest.json");
writeFileSync(tmp, JSON.stringify(latest, null, 2));
aws("s3", "cp", tmp, `s3://${bucket}/download/latest.json`, "--content-type", "application/json", "--cache-control", "no-cache", "--only-show-errors");

// Keep this build and the one before it.
const listed = JSON.parse(aws("s3api", "list-objects-v2", "--bucket", bucket, "--prefix", "download/")).Contents ?? [];
const builds = listed.map((o) => ({ key: o.Key, b: Number(o.Key.match(/-b(\d+)\.apk$/)?.[1]) })).filter((o) => o.b).sort((x, y) => y.b - x.b);
for (const old of builds.slice(2)) aws("s3", "rm", `s3://${bucket}/${old.key}`, "--only-show-errors");

console.log(`Published ${file}: ${(bytes / 1048576).toFixed(1)} MB, SHA-256 ${sha256}`);
