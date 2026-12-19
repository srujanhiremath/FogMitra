// Emergency contacts. Stored on this phone only; the backend keeps just an
// SNS subscription per contact, which the contact confirms once by email.
// In the app a contact can also have a mobile number: it never leaves this phone,
// and the crash SMS goes to it from the driver's own SIM.
import { useEffect, useState } from "react";
import type { RuntimeConfig } from "./config";
import { useLang, type Key } from "./i18n";
import { IS_APP } from "./native";
import { formatPhone, normalizePhone } from "./sms";
import { Smartphone } from "lucide-react";

export interface Contact { id: string; label: string; confirmed: boolean; phone?: string }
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
  const [phone, setPhone] = useState("");
  // Adding or changing the mobile number of a contact already in the list.
  const [editing, setEditing] = useState<{ id: string; value: string } | null>(null);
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
    const mobile = IS_APP && phone.trim() ? normalizePhone(phone) : undefined;
    if (mobile === null) { setMsg({ key: "contacts.phoneBad" }); return; }
    setBusy(true); setMsg(null);
    try {
      let r: Response;
      try {
        r = await fetch(`${cfg.apiUrl}/contacts`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email }) });
      } catch { setMsg({ key: "contacts.serverError" }); return; } // offline or no route
      const j = await r.json().catch(() => ({})) as { contactId?: string; confirmed?: boolean; error?: string };
      // 4xx carries a message meant for people ("Enter a valid email address"); 5xx does not.
      if (r.status >= 500 || (r.ok && !j.contactId)) { setMsg({ key: "contacts.serverError" }); return; }
      if (!r.ok) { setMsg(j.error ? { text: j.error } : { key: "contacts.error" }); return; }
      const contactId = j.contactId!;
      setList((l) => [...l.filter((c) => c.id !== contactId), { id: contactId, label: mask(email), confirmed: j.confirmed === true, ...(mobile ? { phone: mobile } : {}) }]);
      setEmail(""); setPhone("");
      setMsg({ key: j.confirmed ? "contacts.added" : "contacts.checkInbox" });
    } finally { setBusy(false); }
  }

  function savePhone(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    const v = editing.value.trim();
    const mobile = v ? normalizePhone(v) : undefined;
    if (mobile === null) { setMsg({ key: "contacts.phoneBad" }); return; }
    setList((l) => l.map((c) => (c.id === editing.id ? { ...c, phone: mobile } : c)));
    setEditing(null); setMsg(null);
  }

  async function remove(id: string) {
    setList((l) => l.filter((c) => c.id !== id));
    fetch(`${cfg.apiUrl}/contacts/${id}`, { method: "DELETE" }).catch(() => {});
  }

  return (
    <div className="card contacts">
      <h2 className="h3">{t("contacts.title")}</h2>
      <p className="muted">{t(IS_APP ? "contacts.bodyApp" : "contacts.body")}</p>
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
              {IS_APP && (editing?.id === c.id ? (
                <form className="contact-phone inline-form" onSubmit={savePhone}>
                  <input type="tel" inputMode="tel" autoFocus value={editing.value} onChange={(e) => setEditing({ id: c.id, value: e.target.value })} placeholder={t("contacts.phonePlaceholder")} aria-label={t("contacts.phoneAria")} />
                  <button className="btn btn-dark btn-sm">{t("contacts.phoneSave")}</button>
                </form>
              ) : (
                <button className="contact-phone contact-phone-btn" onClick={() => setEditing({ id: c.id, value: c.phone ? formatPhone(c.phone) : "" })}>
                  <Smartphone size={14} />{c.phone ? <><span className="num">{formatPhone(c.phone)}</span><span className="contact-phone-act">{t("contacts.phoneChange")}</span></> : <span className="contact-phone-act">{t("contacts.phoneAdd")}</span>}
                </button>
              ))}
            </li>
          ))}
        </ol>
      )}
      {list.length < 3 && (
        <form onSubmit={add} className={IS_APP ? "add-form" : "inline-form"}>
          <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} placeholder={t("contacts.emailPlaceholder")} aria-label={t("contacts.emailAria")} />
          {IS_APP && <input type="tel" inputMode="tel" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={t("contacts.phonePlaceholder")} aria-label={t("contacts.phoneAria")} />}
          <button className="btn btn-dark" disabled={busy}>{busy ? t("contacts.adding") : t("contacts.add")}</button>
        </form>
      )}
      {msg && <p className="muted small" role="status">{msg.key ? t(msg.key) : msg.text}</p>}
    </div>
  );
}
