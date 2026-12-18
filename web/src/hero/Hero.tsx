import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { ArrowRight, Volume2 } from "lucide-react";
import { Magnetic } from "../ui/Magnetic";
import { Mark } from "../ui/Logo";
import { useLang } from "../i18n";
import { bucket, heroClock, phoneAt, type HeroStage } from "./timeline";

// The 3D scene is decoration: if it can't load, the hero still works without it.
const HeroScene = lazy(() => import("./HeroScene").catch(() => ({ default: (() => null) as unknown as typeof import("./HeroScene").default })));

function webglOk() {
  try { const c = document.createElement("canvas"); return !!(c.getContext("webgl2") || c.getContext("webgl")); } catch { return false; }
}

/** Reads the hero clock a few times a second; re-renders only when the phone should change. */
function usePhone() {
  const [p, setP] = useState<{ stage: HeroStage; d: number }>({ stage: "cruise", d: 800 });
  useEffect(() => {
    const id = setInterval(() => {
      const x = phoneAt(heroClock.t);
      const d = bucket(x.metres);
      setP((o) => (o.stage === x.stage && o.d === d ? o : { stage: x.stage, d }));
    }, 120);
    return () => clearInterval(id);
  }, []);
  return p;
}

export function Hero() {
  const { t, dist } = useLang();
  const section = useRef<HTMLElement>(null);
  const scroll = useRef(0);
  const [active, setActive] = useState(true);
  const [gl] = useState(webglOk);
  const [shown, setShown] = useState(false);
  const phone = usePhone();
  const tags = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    const el = section.current!;
    const onScroll = () => {
      const h = el.offsetHeight;
      const p = Math.min(1, Math.max(0, scrollY / (h * 0.7)));
      scroll.current = p;
      el.style.setProperty("--p", p.toFixed(3));
    };
    const io = new IntersectionObserver(([e]) => setActive(!!e?.isIntersecting));
    io.observe(el);
    onScroll();
    addEventListener("scroll", onScroll, { passive: true });
    return () => { io.disconnect(); removeEventListener("scroll", onScroll); };
  }, []);

  const stage = phone.stage;
  return (
    <section className="hero" ref={section}>
      <div className={`hero-stage ${shown ? "is-shown" : ""}`} aria-hidden="true">
        {gl && <Suspense fallback={null}><HeroScene scroll={scroll} active={active} tags={tags} onReady={() => setShown(true)} /></Suspense>}
      </div>
      <div className="hero-veil" aria-hidden="true" />
      {gl && (
        <div className="hero-tags" aria-hidden="true">
          {(["crash", "pulse", "oncoming", "stopped"] as const).map((k, i) => (
            <div key={k} className={`tag3d tag-${k}`} ref={(n) => { tags.current[i] = n; }}><span><i />{t(`hero.tag.${k}`)}</span></div>
          ))}
        </div>
      )}

      <div className="hero-copy container">
        <p className="eyebrow"><span className="eyebrow-dot" />{t("hero.eyebrow")}</p>
        <h1 className="display"><span>{t("hero.title1")}</span> <em>{t("hero.title2")}</em></h1>
        <p className="lead">{t("hero.sub")}</p>
        <div className="cta-row">
          <Magnetic><a className="btn btn-primary btn-lg btn-magic" href="#/try"><span>{t("hero.ctaTry")}</span><ArrowRight size={18} /></a></Magnetic>
          <Magnetic><a className="btn btn-glass btn-lg btn-shine" href="#/drive"><span>{t("hero.ctaDrive")}</span></a></Magnetic>
        </div>
        <p className="fine">{t("hero.note")}</p>
      </div>

      {/* The phone on the dashboard, in sync with the 3D scene: one Live Activity that changes state */}
      <div className={`hero-phone ${shown || !gl ? "is-in" : ""}`} role="img" aria-label={stage === "warned" ? t("phone.warnTitle", { d: dist(phone.d) }) : stage === "stopped" ? t("phone.stoppedTitle") : t("phone.live")}>
        <div className="device-float"><div className={`device ${stage === "warned" ? "is-buzz" : ""}`}>
          <i className="device-btn device-btn-a" /><i className="device-btn device-btn-b" /><i className="device-btn device-btn-c" />
          <div className="device-screen">
            <div className={`island ${stage === "warned" ? "is-alert" : ""}`}>
              <span className="island-dot" />
              <span className="island-text num">{stage === "warned" ? dist(phone.d) : ""}</span>
            </div>
            <div className="ls-time num">6:04</div>
            <div className="ls-date">{t("phone.date")}</div>

            <div className={`activity is-${stage}`}>
              <div className="act-head">
                <Mark size={20} />
                <b>FogMitra</b>
                <span className="act-state"><i />{stage === "warned" ? t("phone.now") : t("phone.liveShort")}</span>
              </div>
              <div className="act-title num">
                {stage === "warned" ? t("phone.warnTitle", { d: dist(phone.d) }) : stage === "stopped" ? t("phone.stoppedTitle") : t("warn.clear")}
              </div>
              <div className="act-body">{stage === "warned" ? t("phone.warnBody") : stage === "stopped" ? t("phone.stoppedBody") : t("phone.live")}</div>
              <div className="act-road" aria-hidden="true">
                <span className="act-you" />
                <span className="act-track"><i className="act-scan" />{stage !== "cruise" && <i className="act-hazard" style={{ left: `${Math.min(96, (phone.d / 2000) * 100)}%` }} />}</span>
                <span className="act-km">2 km</span>
              </div>
              {stage === "warned" && (
                <div className="act-voice">
                  <Volume2 size={14} />
                  <span className="wave" aria-hidden="true">{Array.from({ length: 16 }, (_, i) => <i key={i} style={{ animationDelay: `${(i % 8) * 0.07}s` }} />)}</span>
                  <span className="act-said">{t("phone.spoken", { d: dist(phone.d) })}</span>
                </div>
              )}
            </div>
          </div>
        </div></div>
      </div>
    </section>
  );
}
