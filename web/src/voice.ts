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

// Phones only allow sound after a tap. The clips are decoded into Web Audio
// buffers and played through one AudioContext that is unlocked by the tap that
// starts the demo or the drive, so every later warning can play on its own
// (a plain <audio> element can be blocked on phones when it isn't started by a tap).
let ctx: AudioContext | null = null;
function audio() { ctx ??= new AudioContext(); return ctx; }

/** Must be called from a tap: browsers only allow sound after a user gesture. */
export function unlockAudio() {
  const c = audio();
  void c.resume();
  // play one silent sample inside the tap: older iPhones need this to unlock
  const src = c.createBufferSource();
  src.buffer = c.createBuffer(1, 1, 22050);
  src.connect(c.destination); src.start(0);
  if ("speechSynthesis" in window) speechSynthesis.speak(new SpeechSynthesisUtterance(""));
}

function chime(c: AudioContext) {
  const t = c.currentTime + 0.02;
  for (const [i, f] of [880, 660, 880].entries()) {
    const o = c.createOscillator(), g = c.createGain();
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t + i * 0.18);
    g.gain.exponentialRampToValueAtTime(0.4, t + i * 0.18 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.18 + 0.16);
    o.connect(g).connect(c.destination);
    o.start(t + i * 0.18); o.stop(t + i * 0.18 + 0.17);
  }
}

const buffers = new Map<string, Promise<AudioBuffer | null>>();
function load(url: string) {
  let p = buffers.get(url);
  if (!p) {
    p = fetch(url).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(String(r.status)))))
      .then((b) => audio().decodeAudioData(b)).catch(() => { buffers.delete(url); return null; });
    buffers.set(url, p);
  }
  return p;
}

export function clipUrl(type: HazardType, bucket: number, lang: Lang) {
  const kind = type === "CRASH" ? "crash" : type === "STOPPED" ? "stopped" : "brake";
  return `/audio/${lang}/${kind}-${bucket}.mp3`;
}

function playBuffer(c: AudioContext, b: AudioBuffer) {
  return new Promise<void>((done) => {
    const src = c.createBufferSource();
    src.buffer = b; src.connect(c.destination);
    src.onended = () => done();
    src.start();
    setTimeout(done, b.duration * 1000 + 800); // never wait forever
  });
}

function speakText(text: string, lang: Lang) {
  return new Promise<void>((done) => {
    if (!("speechSynthesis" in window)) return done();
    const u = new SpeechSynthesisUtterance(text);
    u.lang = lang === "hi" ? "hi-IN" : "en-IN";
    u.rate = 1.05;
    u.onend = () => done(); u.onerror = () => done();
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
    setTimeout(done, 7000);
  });
}

// One voice at a time. A warning that arrives while another is being spoken
// waits for it to finish; if several arrive meanwhile (dragging the slider),
// only the newest is spoken next. The same warning is not repeated within 8 s.
interface Say { type: HazardType; bucket: number; lang: Lang }
let busy = false;
let next: Say | null = null;
let last = { key: "", at: 0 };

async function say(r: Say) {
  busy = true;
  try {
    const c = audio();
    if (c.state !== "running") await c.resume().catch(() => {});
    chime(c);
    const [buf] = await Promise.all([load(clipUrl(r.type, r.bucket, r.lang)), new Promise((z) => setTimeout(z, 600))]);
    if (buf && c.state === "running") await playBuffer(c, buf);
    else await speakText(warningText(r.type, r.bucket, r.lang), r.lang);
  } finally {
    busy = false;
    const n = next; next = null;
    if (n) void say(n);
  }
}

export async function speakWarning(type: HazardType, bucket: number, lang: Lang) {
  const key = type + ":" + bucket + ":" + lang;
  if (key === last.key && Date.now() - last.at < 8000) return;
  last = { key, at: Date.now() };
  if (busy) { next = { type, bucket, lang }; return; }
  await say({ type, bucket, lang });
}

/** Load every clip for a language up front, so the first warning plays with zero delay. */
export function preloadClips(lang: Lang, buckets: readonly number[]) {
  for (const t of ["CRASH", "HARD_BRAKE", "STOPPED"] as HazardType[]) for (const b of buckets) void load(clipUrl(t, b, lang));
}
