// Emergency contacts. Stored on this phone only; the backend keeps just an
// SNS subscription per contact, which the contact confirms once by email.
import { useEffect, useState } from "react";
import type { RuntimeConfig } from "./config";

export interface Contact { id: string; label: string; confirmed: boolean }
const KEY = "fogmitra.contacts";
const NAME = "fogmitra.name";

export function loadContacts(): Contact[] { try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; } }
function save(c: Contact[]) { localStorage.setItem(KEY, JSON.stringify(c)); }
export function loadName(): string { return localStorage.getItem(NAME) ?? ""; }

function mask(email: string) {
  const [u = "", d = ""] = email.split("@");
  return `${u.slice(0, 2)}${"•".repeat(Math.max(1, u.length - 2))}@${d}`;
}

export function Contacts({ cfg }: { cfg: RuntimeConfig }) {
  const [list, setList] = useState<Contact[]>(loadContacts);
  const [email, setEmail] = useState("");
  const [name, setName] = useState(loadName);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  useEffect(() => save(list), [list]);
  useEffect(() => localStorage.setItem(NAME, name), [name]);

  // Refresh confirmation status of unconfirmed contacts.
  useEffect(() => {
    const pending = list.filter((c) => !c.confirmed);
    if (!pending.length) return;
    const t = setInterval(async () => {
      for (const c of pending) {
        try {
          const r = await fetch(`${cfg.apiUrl}/contacts/${c.id}`);
          if (r.ok && (await r.json()).confirmed) setList((l) => l.map((x) => (x.id === c.id ? { ...x, confirmed: true } : x)));
        } catch { /* try again */ }
      }
    }, 5000);
    return () => clearInterval(t);
  }, [list, cfg]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    if (list.length >= 3) { setMsg("Up to 3 contacts."); return; }
    setBusy(true); setMsg("");
    try {
      const r = await fetch(`${cfg.apiUrl}/contacts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? "Could not add contact");
      setList((l) => [...l, { id: j.contactId, label: mask(email), confirmed: false }]);
      setEmail("");
      setMsg("Ask them to open the email from AWS Notifications and tap “Confirm subscription”.");
    } catch (err) { setMsg((err as Error).message); } finally { setBusy(false); }
  }

  async function remove(id: string) {
    setList((l) => l.filter((c) => c.id !== id));
    fetch(`${cfg.apiUrl}/contacts/${id}`, { method: "DELETE" }).catch(() => {});
  }

  return (
    <div className="contacts">
      <h3>Emergency contacts</h3>
      <p className="small">If FogMitra detects a crash and you don't tap “I'm OK” in 10 seconds, they are emailed one at a time, in this order, until one of them responds.</p>
      <label className="field">Your first name (shown to your contacts)
        <input value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} placeholder="e.g. Riya" autoComplete="given-name" />
      </label>
      <ol>
        {list.map((c) => (
          <li key={c.id}>
            <span>{c.label}</span>
            <span className={c.confirmed ? "ok-chip" : "wait-chip"}>{c.confirmed ? "confirmed" : "waiting for confirmation"}</span>
            <button className="ghost small-btn" onClick={() => remove(c.id)} aria-label={`Remove ${c.label}`}>Remove</button>
          </li>
        ))}
      </ol>
      {list.length < 3 && (
        <form onSubmit={add} className="add">
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder="contact@email.com" aria-label="Contact email" />
          <button disabled={busy}>{busy ? "Adding…" : "Add contact"}</button>
        </form>
      )}
      {msg && <p className="small">{msg}</p>}
    </div>
  );
}
