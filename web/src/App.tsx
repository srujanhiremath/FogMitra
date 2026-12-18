import { lazy, Suspense, useEffect, useState } from "react";
import { loadConfig, type RuntimeConfig } from "./config";
import { LangProvider, useLang } from "./i18n";
import { Landing } from "./screens/Landing";
import { Wordmark } from "./ui/Logo";
import { Car } from "lucide-react";
import { goSection } from "./ui/nav";

// Map and messaging libraries load only on the pages that need them.
// If a new version was deployed while this tab was open, the old file names are gone:
// reload once to pick up the new version instead of showing a blank page.
function load<T>(f: () => Promise<T>): Promise<T> {
  return f().then((m) => { sessionStorage.removeItem("fm.reloaded"); return m; }, (e) => {
    if (!sessionStorage.getItem("fm.reloaded")) { sessionStorage.setItem("fm.reloaded", "1"); location.reload(); }
    throw e;
  });
}
const Drive = lazy(() => load(() => import("./screens/Drive")).then((m) => ({ default: m.Drive })));
const TryIt = lazy(() => load(() => import("./screens/TryIt")).then((m) => ({ default: m.TryIt })));

const ROUTES = ["#/", "#/try", "#/drive"] as const;
type Route = (typeof ROUTES)[number];

function useRoute(): Route {
  const get = () => ((ROUTES as readonly string[]).includes(location.hash) ? location.hash : "#/") as Route;
  const [r, setR] = useState<Route>(get);
  useEffect(() => {
    const f = () => { setR(get()); scrollTo(0, 0); };
    addEventListener("hashchange", f);
    return () => removeEventListener("hashchange", f);
  }, []);
  return r;
}

export function App() {
  return <LangProvider><Shell /></LangProvider>;
}

const NAV = [
  ["problem", "nav.problem", "nav-l2"],
  ["difference", "nav.diff", ""],
  ["video", "nav.video", ""],
  ["how", "nav.how", ""],
  ["proof", "nav.proof", "nav-l1"],
  ["roadmap", "nav.roadmap", ""],
] as const;

function Shell() {
  const route = useRoute();
  const { t, lang, setLang } = useLang();
  const [cfg, setCfg] = useState<RuntimeConfig | null>(null);
  const [err, setErr] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [here, setHere] = useState("");
  useEffect(() => {
    if (route !== "#/") { setHere(""); return; }
    const io = new IntersectionObserver((es) => { for (const e of es) if (e.isIntersecting) setHere(e.target.id); }, { rootMargin: "-45% 0px -50% 0px" });
    const t = setTimeout(() => NAV.forEach(([id]) => { const el = document.getElementById(id); if (el) io.observe(el); }), 300);
    return () => { clearTimeout(t); io.disconnect(); };
  }, [route]);
  useEffect(() => {
    const f = () => setScrolled(scrollY > 40);
    f(); addEventListener("scroll", f, { passive: true });
    return () => removeEventListener("scroll", f);
  }, [route]);
  useEffect(() => {
    const r = route.slice(2) || "home";
    document.documentElement.dataset.route = r;
    document.querySelector('meta[name="theme-color"]')?.setAttribute("content", r === "drive" ? "#0b0c0e" : "#ffffff");
  }, [route]);
  const needsAws = route !== "#/";
  useEffect(() => { if (needsAws && !cfg) loadConfig().then(setCfg, () => setErr(true)); }, [needsAws, cfg]);

  return (
    <div className={`app route-${route.slice(2) || "home"}`}>
      <header className={`nav ${scrolled ? "is-scrolled" : ""}`}>
        <div className="nav-pill">
          <a href="#/" className="brand" aria-label="FogMitra home" onClick={(e) => { if (route === "#/") { e.preventDefault(); scrollTo({ top: 0, behavior: "smooth" }); } }}><Wordmark size={26} /></a>
          <nav aria-label="Main">
            {NAV.map(([id, key, cls]) => (
              <a key={id} href="#/" className={`${cls} ${here === id ? "is-here" : ""}`} onClick={(e) => { e.preventDefault(); goSection(id); }}>{t(key)}</a>
            ))}
          </nav>
          <div className="nav-end">
            <button className="lang" onClick={() => setLang(lang === "en" ? "hi" : "en")} aria-label={t("lang.aria")} lang={lang === "en" ? "hi" : "en"}>
              {t("lang.switchTo")}
            </button>
            <a className="nav-drive" href="#/drive" aria-current={route === "#/drive" ? "page" : undefined}><Car size={16} />{t("nav.drive")}</a>
            <a className="nav-cta" href="#/try" aria-current={route === "#/try" ? "page" : undefined}><span className="hide-sm">{t("nav.cta")}</span><span className="show-sm">{t("nav.try")}</span></a>
          </div>
        </div>
      </header>
      <main>
        {err && needsAws && <p className="banner" role="alert">{t("app.configError")}</p>}
        {route === "#/" && <Landing />}
        <Suspense fallback={<div className="loading" aria-busy="true" />}>
          {cfg && route === "#/drive" && <Drive cfg={cfg} />}
          {cfg && route === "#/try" && <TryIt cfg={cfg} />}
        </Suspense>
      </main>
    </div>
  );
}
