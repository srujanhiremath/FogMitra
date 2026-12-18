// Build the web app, add config.json from the stack outputs, and publish it to
// Amplify Hosting as a manual deployment. Usage: node scripts/deploy-web.mjs
import { execSync } from "node:child_process";
import { readFileSync, readdirSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { zipSync } from "fflate";

const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1");
const out = JSON.parse(readFileSync(join(root, "cdk-outputs.json"), "utf8")).FogMitra;
const env = { ...process.env, AWS_PROFILE: process.env.AWS_PROFILE ?? "fogmitra", AWS_REGION: "ap-south-1" };
const sh = (cmd, opts = {}) => execSync(cmd, { cwd: root, env, stdio: ["ignore", "pipe", "inherit"], ...opts }).toString();

console.log("building web…");
execSync("npm run build -w web", { cwd: root, env, stdio: "inherit" });
const dist = join(root, "web/dist");
writeFileSync(join(dist, "config.json"), out.RuntimeConfig);

const files = {};
(function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else files[relative(dist, p).split("\\").join("/")] = readFileSync(p); // Amplify needs forward slashes
  }
})(dist);
const zip = zipSync(files, { level: 9 });
console.log(`zipped ${Object.keys(files).length} files, ${(zip.length / 1024).toFixed(0)} KB`);

const appId = out.AmplifyAppId;
const dep = JSON.parse(sh(`aws amplify create-deployment --app-id ${appId} --branch-name main --output json`));
const put = await fetch(dep.zipUploadUrl, { method: "PUT", body: zip, headers: { "content-type": "application/zip" } });
if (!put.ok) throw new Error(`upload failed: ${put.status} ${await put.text()}`);
sh(`aws amplify start-deployment --app-id ${appId} --branch-name main --job-id ${dep.jobId}`);
for (;;) {
  await new Promise((r) => setTimeout(r, 4000));
  const job = JSON.parse(sh(`aws amplify get-job --app-id ${appId} --branch-name main --job-id ${dep.jobId} --output json`));
  const st = job.job.summary.status;
  process.stdout.write(`  ${st}\n`);
  if (st === "SUCCEED") break;
  if (["FAILED", "CANCELLED"].includes(st)) throw new Error(`deployment ${st}`);
}
console.log(`live: ${out.Url}`);
