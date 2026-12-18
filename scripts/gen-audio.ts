// Pre-generate every spoken warning with Amazon Polly (voice Kajal, neural,
// Hindi + Indian English) into web/public/audio. Phones cache the clips, so a
// warning plays instantly with no network round trip.
// Usage: npx tsx scripts/gen-audio.ts
import { execFileSync } from "node:child_process";
import { mkdirSync, existsSync } from "node:fs";
import { DISTANCE_BUCKETS, type HazardType } from "@fogmitra/geo";
import { warningText, clipUrl, type Lang } from "../web/src/voice.js";

const env = { ...process.env, AWS_PROFILE: process.env.AWS_PROFILE ?? "fogmitra", AWS_REGION: "ap-south-1" };
const types: HazardType[] = ["CRASH", "HARD_BRAKE", "STOPPED"];
let n = 0;
for (const lang of ["en", "hi"] as Lang[]) {
  mkdirSync(`web/public/audio/${lang}`, { recursive: true });
  for (const type of types) for (const b of DISTANCE_BUCKETS) {
    const file = `web/public${clipUrl(type, b, lang)}`;
    if (existsSync(file)) continue;
    const ssml = `<speak><prosody rate="105%">${warningText(type, b, lang)}</prosody></speak>`;
    execFileSync("aws", ["polly", "synthesize-speech", "--engine", "neural", "--voice-id", "Kajal",
      "--language-code", lang === "hi" ? "hi-IN" : "en-IN", "--text-type", "ssml", "--text", ssml,
      "--output-format", "mp3", "--sample-rate", "24000", file], { env, stdio: ["ignore", "ignore", "inherit"] });
    n++;
  }
}
console.log(`generated ${n} clips`);
