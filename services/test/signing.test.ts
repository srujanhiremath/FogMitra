import { describe, expect, it } from "vitest";
import { generateKeyPairSync, sign } from "node:crypto";
import { certText, checkSigned, phoneKey, CERT_TTL_MS, EVENT_MAX_AGE_MS } from "../src/signing.js";

// Stand-in for KMS: an ECDSA P-256 key that signs DER, like KMS ECDSA_SHA_256.
const ca = generateKeyPairSync("ec", { namedCurve: "P-256" });
const other = generateKeyPairSync("ec", { namedCurve: "P-256" });
const kmsSign = (text: string, key = ca.privateKey) => sign("sha256", Buffer.from(text), key).toString("base64");

const subtle = globalThis.crypto.subtle;
const DEV = "ap-south-1:11111111-2222-3333-4444-555555555555";
const NOW = Date.UTC(2026, 11, 19, 20, 0);

/** A phone exactly as the web app makes one: WebCrypto key, raw public key, P1363 signatures. */
async function phone(sub = DEV, at = NOW) {
  const keys = await subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"]);
  const pk = Buffer.from(await subtle.exportKey("raw", keys.publicKey)).toString("base64url");
  const c = certText(sub, pk, at);
  const cs = kmsSign(c);
  return {
    async send(event: Record<string, unknown>) {
      const e = JSON.stringify({ n: Math.random().toString(36).slice(2), ...event });
      const s = Buffer.from(await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, keys.privateKey, new TextEncoder().encode(e))).toString("base64");
      return { e, s, c, cs };
    },
  };
}
const crash = (sentAt = NOW) => ({ type: "CRASH_CONFIRMED", lat: 28.09, lon: 77.67, heading: 120, speedKmh: 0, detectedAt: sentAt - 500, sentAt });

describe("signed events", () => {
  it("accepts a phone's own signed event, and hands back the event", async () => {
    const p = await phone();
    const v = checkSigned({ ...(await p.send(crash())), deviceId: DEV, receivedAt: NOW }, DEV, ca.publicKey, NOW);
    expect(v.ok).toBe(true);
    if (v.ok) { expect(v.event.type).toBe("CRASH_CONFIRMED"); expect(v.replayKey).toMatch(/^[\w-]{43}$/); }
  });

  it("refuses an unsigned event (old app versions)", () => {
    expect(checkSigned({ ...crash(), deviceId: DEV }, DEV, ca.publicKey, NOW)).toEqual({ ok: false, reason: "unsigned" });
  });

  it("refuses a certificate KMS did not sign", async () => {
    const m = await (await phone()).send(crash());
    expect(checkSigned({ ...m, cs: kmsSign(m.c, other.privateKey) }, DEV, ca.publicKey, NOW)).toEqual({ ok: false, reason: "bad-cert-signature" });
  });

  it("refuses a certificate edited to name another phone", async () => {
    const m = await (await phone()).send(crash());
    expect(checkSigned({ ...m, c: m.c.replace(DEV, "ap-south-1:x") }, DEV, ca.publicKey, NOW)).toEqual({ ok: false, reason: "bad-cert-signature" });
  });

  it("refuses another phone's certificate", async () => {
    const m = await (await phone("ap-south-1:someone-else")).send(crash());
    expect(checkSigned(m, DEV, ca.publicKey, NOW)).toEqual({ ok: false, reason: "cert-other-device" });
  });

  it("refuses an expired certificate", async () => {
    const m = await (await phone(DEV, NOW - CERT_TTL_MS - 1)).send(crash());
    expect(checkSigned(m, DEV, ca.publicKey, NOW)).toEqual({ ok: false, reason: "cert-expired" });
  });

  it("refuses an event changed after signing (moved crash)", async () => {
    const m = await (await phone()).send(crash());
    expect(checkSigned({ ...m, e: m.e.replace("28.09", "28.19") }, DEV, ca.publicKey, NOW)).toEqual({ ok: false, reason: "bad-signature" });
  });

  it("refuses an event signed by a key other than the certified one", async () => {
    const a = await (await phone()).send(crash());
    const b = await (await phone()).send(crash());
    expect(checkSigned({ ...a, s: b.s, e: b.e }, DEV, ca.publicKey, NOW)).toEqual({ ok: false, reason: "bad-signature" });
  });

  it("accepts events queued offline for two minutes, refuses old or future ones", async () => {
    const p = await phone();
    expect(checkSigned(await p.send(crash(NOW - 120_000)), DEV, ca.publicKey, NOW).ok).toBe(true);
    expect(checkSigned(await p.send(crash(NOW - EVENT_MAX_AGE_MS - 1)), DEV, ca.publicKey, NOW)).toEqual({ ok: false, reason: "stale" });
    expect(checkSigned(await p.send(crash(NOW + 120_000)), DEV, ca.publicKey, NOW)).toEqual({ ok: false, reason: "stale" });
  });

  it("gives a copied event the same replay key, even with its signature rewritten", async () => {
    const m = await (await phone()).send(crash());
    const a = checkSigned(m, DEV, ca.publicKey, NOW);
    // ECDSA malleability: (r, s) and (r, n - s) both verify.
    const sig = Buffer.from(m.s, "base64");
    const n = BigInt("0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551");
    const s2 = (n - BigInt("0x" + sig.subarray(32).toString("hex"))).toString(16).padStart(64, "0");
    const flipped = Buffer.concat([sig.subarray(0, 32), Buffer.from(s2, "hex")]).toString("base64");
    const b = checkSigned({ ...m, s: flipped }, DEV, ca.publicKey, NOW);
    expect(a.ok && b.ok).toBe(true);
    if (a.ok && b.ok) expect(b.replayKey).toBe(a.replayKey);
    // Two separate events never share one.
    const c = checkSigned(await (await phone()).send(crash()), DEV, ca.publicKey, NOW);
    if (a.ok && c.ok) expect(c.replayKey).not.toBe(a.replayKey);
  });

  it("only takes real P-256 public keys for a certificate", () => {
    expect(() => phoneKey("AAAA")).toThrow();
    expect(() => phoneKey(Buffer.concat([Buffer.from([4]), Buffer.alloc(64, 1)]).toString("base64url"))).toThrow();
  });
});
