// Spoken warnings. Pre-generated Amazon Polly clips (cached by the browser) play
// with no network round trip; the browser's own speech is the fallback.
import type { HazardType } from "@fogmitra/geo";

export type Lang = "en" | "hi";

export function warningText(type: HazardType, metres: number, lang: Lang): string {
  const d = metres >= 1000 ? (lang === "hi" ? `${metres / 1000} किलोमीटर` : `${metres / 1000} kilometre${metres === 1000 ? "" : "s"}`) : (lang === "hi" ? `${metres} मीटर` : `${metres} metres`);
  if (lang === "hi") {
    switch (type) {
      case "CRASH": return `सावधान! ${d} आगे दुर्घटना। धीमे चलें।`;
      case "STOPPED": return `${d} आगे सड़क पर रुका वाहन। धीमे चलें।`;
      default: return `${d} आगे अचानक ब्रेक। धीमे चलें।`;
    }
  }
  switch (type) {
    case "CRASH": return `Caution. Crash ${d} ahead. Slow down.`;
    case "STOPPED": return `Stopped vehicle ${d} ahead. Slow down.`;
    default: return `Sudden braking ${d} ahead. Slow down.`;
  }
}

let ctx: AudioContext | null = null;
/** Must be called from a tap: browsers only allow sound after a user gesture. */
export function unlockAudio() {
  ctx ??= new AudioContext();
  void ctx.resume();
  if ("speechSynthesis" in window) speechSynthesis.speak(new SpeechSynthesisUtterance(""));
}

function chime() {
  if (!ctx) return;
  const t = ctx.currentTime;
  for (const [i, f] of [880, 660, 880].entries()) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + i * 0.18);
    g.gain.exponentialRampToValueAtTime(0.4, t + i * 0.18 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.16);
    o.connect(g).connect(ctx.destination);
    o.start(t + i * 0.18); o.stop(t + i * 0.18 + 0.17);
  }
}

const clipCache = new Map<string, HTMLAudioElement>();
function clip(url: string) {
  let a = clipCache.get(url);
  if (!a) { a = new Audio(url); a.preload = "auto"; clipCache.set(url, a); }
  return a;
}

export function clipUrl(type: HazardType, bucket: number, lang: Lang) {
  const kind = type === "CRASH" ? "crash" : type === "STOPPED" ? "stopped" : "brake";
  return `/audio/${lang}/${kind}-${bucket}.mp3`;
}

// One voice at a time: a newer warning cuts off the one still playing, and the
// same warning repeated by the server (or a slider wiggle back to the same
// distance) is not spoken again while it is still fresh.
let turn = 0;
let last = { key: "", at: 0 };
function hush() {
  for (const a of clipCache.values()) if (!a.paused) { a.pause(); a.currentTime = 0; }
  if ("speechSynthesis" in window) speechSynthesis.cancel();
}

export async function speakWarning(type: HazardType, bucket: number, lang: Lang) {
  const key = type + ":" + bucket + ":" + lang;
  if (key === last.key && Date.now() - last.at < 8000) return;
  last = { key, at: Date.now() };
  const mine = ++turn;
  hush();
  chime();
  await new Promise((r) => setTimeout(r, 550));
  if (mine !== turn) return; // a newer warning arrived during the chime
  try {
    const a = clip(clipUrl(type, bucket, lang));
    a.currentTime = 0;
    await a.play();
  } catch {
    if (mine !== turn || !("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(warningText(type, bucket, lang));
    u.lang = lang === "hi" ? "hi-IN" : "en-IN";
    u.rate = 1.05;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }
}

/** Load every clip for a language up front, so the first warning plays with zero delay. */
export function preloadClips(lang: Lang, buckets: readonly number[]) {
  for (const t of ["CRASH", "HARD_BRAKE", "STOPPED"] as HazardType[]) for (const b of buckets) clip(clipUrl(t, b, lang)).load();
}
