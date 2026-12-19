// Build the signed Android release APK.
//   node scripts/build-apk.mjs          build the version in web/app-version.json
//   node scripts/build-apk.mjs --bump   raise the build number (and patch version) first
// Output: dist-apk/fogmitra-<version>-b<build>.apk (gitignored). Publish it with scripts/publish-apk.mjs.
// Needs: Java 21, the Android SDK, and the signing key in .private/ (never committed).
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const web = join(root, "web"), android = join(web, "android");
const verFile = join(web, "app-version.json");
const run = (cmd, args, cwd, env = {}) => execFileSync(cmd, args, { cwd, stdio: "inherit", shell: process.platform === "win32", env: { ...process.env, ...env } });

if (!existsSync(join(root, ".private/keystore.properties"))) throw new Error("Signing key missing: .private/keystore.properties");

const v = JSON.parse(readFileSync(verFile, "utf8"));
if (process.argv.includes("--bump")) {
  const [a, b, c] = v.version.split(".").map(Number);
  v.version = `${a}.${b}.${c + 1}`;
  v.build += 1;
  writeFileSync(verFile, JSON.stringify(v, null, 2) + "\n");
}
console.log(`Building FogMitra ${v.version} (build ${v.build})`);

// The APK carries a copy of the live site's settings, so its very first launch works with no signal.
const site = JSON.parse(readFileSync(join(web, "src/site.ts"), "utf8").match(/SITE_URL = (".*?")/)[1]);
const cfg = await fetch(`${site}/config.json`, { cache: "no-store" });
if (!cfg.ok) throw new Error(`Could not fetch ${site}/config.json: ${cfg.status}`);
writeFileSync(join(web, "public/config.json"), JSON.stringify(await cfg.json()));

run("npm", ["run", "build"], web);
run("npx", ["cap", "sync", "android"], web);

const sdk = process.env.ANDROID_HOME ?? join(process.env.LOCALAPPDATA ?? "", "Android", "Sdk");
run(process.platform === "win32" ? `"${join(android, "gradlew.bat")}"` : "./gradlew", ["assembleRelease", "--no-daemon", "-q"], android, { ANDROID_HOME: sdk });

const out = join(root, "dist-apk");
mkdirSync(out, { recursive: true });
const name = `fogmitra-${v.version}-b${v.build}.apk`;
copyFileSync(join(android, "app/build/outputs/apk/release/app-release.apk"), join(out, name));
console.log(`\nAPK ready: dist-apk/${name}`);
