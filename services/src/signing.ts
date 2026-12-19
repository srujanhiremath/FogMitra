// Signed phone events.
// Each phone makes its own ECDSA P-256 key per drive (WebCrypto, private key never leaves the phone).
// POST /cert: AWS KMS signs a 24 h certificate binding that key to the phone's anonymous AWS identity.
// Every event goes out as { e: event JSON text, s: phone signature, c: certificate text, cs: KMS signature };
// the hazard Lambda checks all of it before the event can warn anyone.
import { createHash, createPublicKey, verify, type KeyObject } from "node:crypto";

export const CERT_TTL_MS = 24 * 60 * 60 * 1000;
/** Events queued offline are sent up to two minutes late; allow a little more, plus clock drift. */
export const EVENT_MAX_AGE_MS = 5 * 60 * 1000;
export const EVENT_MAX_AHEAD_MS = 60 * 1000;
/** How long a used signature is remembered, so a copied event is refused. Longer than EVENT_MAX_AGE_MS. */
export const REPLAY_WINDOW_MS = 10 * 60 * 1000;

export interface Cert { v: 1; sub: string; pk: string; exp: number }

export type Verdict =
  | { ok: true; event: Record<string, unknown>; replayKey: string }
  | { ok: false; reason: RejectReason };

export type RejectReason =
  | "unsigned" | "bad-cert-signature" | "bad-cert" | "cert-other-device" | "cert-expired"
  | "bad-signature" | "bad-event" | "stale" | "replay";

/** The certificate text KMS signs. Key order is fixed, so the text is the same everywhere. */
export function certText(sub: string, pk: string, now: number): string {
  const c: Cert = { v: 1, sub, pk, exp: now + CERT_TTL_MS };
  return JSON.stringify(c);
}

/** A phone's public key, sent as base64url of the 65-byte uncompressed P-256 point. Throws if it isn't one. */
export function phoneKey(pk: string): KeyObject {
  const raw = Buffer.from(pk, "base64url");
  if (raw.length !== 65 || raw[0] !== 4) throw new Error("not an uncompressed P-256 point");
  return createPublicKey({
    key: { kty: "EC", crv: "P-256", x: raw.subarray(1, 33).toString("base64url"), y: raw.subarray(33).toString("base64url") },
    format: "jwk",
  });
}

/** KMS's public key (DER SubjectPublicKeyInfo, from GetPublicKey). */
export function issuerKey(spkiDer: Uint8Array): KeyObject {
  return createPublicKey({ key: Buffer.from(spkiDer), format: "der", type: "spki" });
}

/**
 * Check a signed event from the IoT rule. deviceId comes from the topic, which AWS IoT
 * already restricts to the phone's own identity; the certificate must name the same one.
 * Replay is checked by the caller (it needs the table): replayKey is what to remember. It hashes
 * the signed event text (which carries a random nonce), not the signature: an ECDSA signature
 * can be rewritten into a second valid form, the signed text cannot.
 */
export function checkSigned(raw: unknown, deviceId: string, issuer: KeyObject, now: number): Verdict {
  if (typeof raw !== "object" || raw == null) return { ok: false, reason: "unsigned" };
  const { e, s, c, cs } = raw as Record<string, unknown>;
  if (typeof e !== "string" || typeof s !== "string" || typeof c !== "string" || typeof cs !== "string") return { ok: false, reason: "unsigned" };

  // 1. KMS issued this certificate.
  let certOk = false;
  try { certOk = verify("sha256", Buffer.from(c), issuer, Buffer.from(cs, "base64")); } catch { certOk = false; }
  if (!certOk) return { ok: false, reason: "bad-cert-signature" };
  let cert: Cert;
  try { cert = JSON.parse(c) as Cert; } catch { return { ok: false, reason: "bad-cert" }; }
  if (cert.v !== 1 || typeof cert.sub !== "string" || typeof cert.pk !== "string" || typeof cert.exp !== "number") return { ok: false, reason: "bad-cert" };

  // 2. ...for this phone, and it is still valid.
  if (cert.sub !== deviceId) return { ok: false, reason: "cert-other-device" };
  if (cert.exp <= now) return { ok: false, reason: "cert-expired" };

  // 3. The phone's key signed this exact event.
  let sigOk = false;
  try { sigOk = verify("sha256", Buffer.from(e), { key: phoneKey(cert.pk), dsaEncoding: "ieee-p1363" }, Buffer.from(s, "base64")); } catch { sigOk = false; }
  if (!sigOk) return { ok: false, reason: "bad-signature" };

  // 4. It is fresh.
  let event: Record<string, unknown>;
  try { event = JSON.parse(e) as Record<string, unknown>; } catch { return { ok: false, reason: "bad-event" }; }
  if (typeof event !== "object" || event == null) return { ok: false, reason: "bad-event" };
  const sentAt = event.sentAt;
  if (typeof sentAt !== "number" || sentAt < now - EVENT_MAX_AGE_MS || sentAt > now + EVENT_MAX_AHEAD_MS) return { ok: false, reason: "stale" };

  return { ok: true, event, replayKey: createHash("sha256").update(deviceId).update("\n").update(e).digest("base64url") };
}
