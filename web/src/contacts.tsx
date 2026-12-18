// Emergency contacts. Stored on this phone only; the backend keeps just an
// SNS subscription per contact, which the contact confirms once by email.
import { useEffect, useState } from "react";
import type { RuntimeConfig } from "./config";
import { useLang, type Key } from "./i18n";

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
  const { t } = useLang();
  // Either a dictionary key or a server error message (shown as is).
  const [msg, setMsg] = useState<{ key?: Key; text?: string } | null>(null);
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
    if (list.length >= 3) { setMsg({ key: "contacts.max" }); return; }
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(`${cfg.apiUrl}/contacts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error ?? t("contacts.error"));
      setList((l) => [...l, { id: j.contactId, label: mask(email), confirmed: false }]);
      setEmail("");
      setMsg({ key: "contacts.checkInbox" });
    } catch (err) { setMsg({ text: (err as Error).message }); } finally { setBusy(false); }
  }

  async function remove(id: string) {
    setList((l) => l.filter((c) => c.id !== id));
    fetch(`${cfg.apiUrl}/contacts/${id}`, { method: "DELETE" }).catch(() => {});
  }

  return (
    <div className="card contacts">
      <h2 className="h3">{t("contacts.title")}</h2>
      <p className="muted">{t("contacts.body")}</p>
      <label className="field">{t("contacts.nameLabel")}
        <input value={name} onChange={(e) => setName(e.target.value.slice(0, 40))} placeholder={t("contacts.namePlaceholder")} autoComplete="given-name" />
      </label>
      {list.length > 0 && (
        <ol className="contact-list">
          {list.map((c) => (
            <li key={c.id}>
              <span className="contact-who">{c.label}</span>
              <span className={`chip ${c.confirmed ? "chip-ok" : "chip-wait"}`}>{c.confirmed ? t("contacts.confirmed") : t("contacts.waiting")}</span>
              <button className="btn btn-ghost btn-sm" onClick={() => remove(c.id)} aria-label={t("contacts.removeAria", { x: c.label })}>{t("contacts.remove")}</button>
            </li>
          ))}
        </ol>
      )}
      {list.length < 3 && (
        <form onSubmit={add} className="inline-form">
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t("contacts.emailPlaceholder")} aria-label={t("contacts.emailAria")} />
          <button className="btn btn-dark" disabled={busy}>{busy ? t("contacts.adding") : t("contacts.add")}</button>
        </form>
      )}
      {msg && <p className="muted small" role="status">{msg.key ? t(msg.key) : msg.text}</p>}
    </div>
  );
}
