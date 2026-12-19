// Signed events. Each drive makes its own ECDSA P-256 key (WebCrypto, non-extractable: the private
// key cannot be read out, even by this app). AWS KMS certifies it for 24 h via POST /cert, tied to
// this phone's anonymous AWS identity; every event is then signed, and AWS checks it before it can
// warn anyone. Checking happens in services/src/signing.ts.
import type { Creds } from "./cognito";
import { signApiRequest } from "./sigv4";
import type { RuntimeConfig } from "../config";

const subtle = globalThis.crypto.subtle;
/** Fetch a new certificate when less than this is left. */
const RENEW_MS = 30 * 60 * 1000;

interface Cert { text: string; sig: string; sub: string; exp: number }

const b64 = (b: ArrayBuffer) => btoa(String.fromCharCode(...new Uint8Array(b)));
const b64url = (b: ArrayBuffer) => b64(b).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

export class EventSigner {
  private keys = subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]) as Promise<CryptoKeyPair>;
  private cert: Cert | null = null;
  private pending: Promise<Cert> | null = null;

  constructor(private cfg: RuntimeConfig) {}

  /** True once this drive's key holds a valid certificate. */
  get certified() { return !!this.cert && this.cert.exp > Date.now(); }

  /** The event as AWS accepts it: { e: event text, s: signature, c: certificate, cs: KMS signature }. */
  async envelope(body: Record<string, unknown>, creds: Creds): Promise<string> {
    const cert = await this.certFor(creds);
    // A random nonce makes every signed event unique, so AWS can refuse an exact copy.
    const e = JSON.stringify({ ...body, n: b64url(globalThis.crypto.getRandomValues(new Uint8Array(12)).buffer) });
    const s = await subtle.sign({ name: "ECDSA", hash: "SHA-256" }, (await this.keys).privateKey, new TextEncoder().encode(e));
    return JSON.stringify({ e, s: b64(s), c: cert.text, cs: cert.sig });
  }

  /** Get the certificate as soon as the phone is online, so the first warning isn't held up by it. */
  prepare(creds: Creds) { this.certFor(creds).catch(() => { /* fetched again when the first event is signed */ }); }

  private async certFor(creds: Creds): Promise<Cert> {
    const c = this.cert;
    if (c && c.sub === creds.identityId && c.exp - Date.now() > RENEW_MS) return c;
    this.pending ??= this.fetchCert(creds).finally(() => { this.pending = null; });
    return this.pending;
  }

  private async fetchCert(creds: Creds): Promise<Cert> {
    const pk = b64url(await subtle.exportKey("raw", (await this.keys).publicKey));
    const url = `${this.cfg.apiUrl}/cert`;
    const body = JSON.stringify({ pk });
    const headers = await signApiRequest(url, "POST", body, this.cfg.region, creds);
    const r = await fetch(url, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body });
    if (!r.ok) throw new Error(`certificate: ${r.status}`);
    const { cert, sig } = (await r.json()) as { cert: string; sig: string };
    const parsed = JSON.parse(cert) as { sub: string; exp: number };
    this.cert = { text: cert, sig, sub: parsed.sub, exp: parsed.exp };
    return this.cert;
  }
}
