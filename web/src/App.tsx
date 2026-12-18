import { useEffect, useState } from "react";
import { loadConfig, type RuntimeConfig } from "./config";
import { Drive } from "./screens/Drive";
import { TryIt } from "./screens/TryIt";
import type { Lang } from "./voice";

const ROUTES = { "#/drive": "Drive", "#/try": "Try it", "#/": "About" } as const;
type Route = keyof typeof ROUTES;

function useRoute(): Route {
  const get = () => ((location.hash in ROUTES ? location.hash : "#/") as Route);
  const [r, setR] = useState<Route>(get);
  useEffect(() => { const f = () => setR(get()); addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return r;
}

export function App() {
  const route = useRoute();
  const [cfg, setCfg] = useState<RuntimeConfig | null>(null);
  const [err, setErr] = useState("");
  const [lang, setLang] = useState<Lang>(() => (localStorage.getItem("lang") as Lang) || "en");
  useEffect(() => { loadConfig().then(setCfg, (e) => setErr(String(e.message ?? e))); }, []);
  useEffect(() => { localStorage.setItem("lang", lang); }, [lang]);

  return (
    <div className="app">
      <header>
        <a href="#/" className="brand"><img src="/icon.svg" alt="" width={28} height={28} /> FogMitra</a>
        <nav>{(Object.keys(ROUTES) as Route[]).filter((r) => r !== "#/").map((r) => <a key={r} href={r} className={route === r ? "on" : ""}>{ROUTES[r]}</a>)}</nav>
        <button className="lang" onClick={() => setLang(lang === "en" ? "hi" : "en")} aria-label="Switch language">{lang === "en" ? "हिंदी" : "English"}</button>
      </header>
      <main>
        {err && <p className="note">{err}</p>}
        {route === "#/" && <About />}
        {cfg && route === "#/drive" && <Drive cfg={cfg} lang={lang} />}
        {cfg && route === "#/try" && <TryIt cfg={cfg} lang={lang} />}
      </main>
    </div>
  );
}

function About() {
  return (
    <section className="about">
      <h1>In fog, the first crash is survivable.<br />The pile-up is what kills.</h1>
      <p className="lead">FogMitra tells the cars behind. When a phone running FogMitra detects a crash, a hard brake or a car stopped on the road, drivers approaching on the same side of the expressway hear a spoken warning, in Hindi or English, within about a second.</p>
      <div className="cta">
        <a className="btn big" href="#/try">Try it: three cars, one crash</a>
        <a className="btn ghost" href="#/drive">Drive mode</a>
      </div>
      <ul className="facts">
        <li><b>Only the cars behind.</b> Your phone decides locally if a hazard is ahead of you on your carriageway. Opposite traffic stays silent.</li>
        <li><b>Warn first, confirm later.</b> A sudden stop is relayed at once. Family is contacted only if you don't tap “I'm OK” within 10 seconds.</li>
        <li><b>Anonymous.</b> No account. A new ID every session; positions are kept for 60 seconds.</li>
      </ul>
      <p className="small">FogMitra is an extra warning, not a safety system. It helps only where other drivers run it too.</p>
    </section>
  );
}
