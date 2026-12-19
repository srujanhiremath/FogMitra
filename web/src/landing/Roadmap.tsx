// Roadmap: what is already built leads (big, with what each part does), what comes
// next follows (smaller). The rising line shows reach over time; we are at step 2.
import { Check, Smartphone, Cpu, Truck, Globe, ArrowRight } from "lucide-react";
import { useLang, type Key } from "../i18n";
import { Hl } from "../ui/Hl";

// milestone heights on the 0–100 reach axis (0 = bottom)
const PTS = [
  { x: 12.5, y: 20, Icon: Globe },
  { x: 37.5, y: 42, Icon: Smartphone },
  { x: 62.5, y: 68, Icon: Cpu },
  { x: 87.5, y: 90, Icon: Truck },
] as const;

const H = 200; // graph height in px

export function Roadmap() {
  const { t } = useLang();
  const P = PTS.map((p) => [p.x * 10, H - (p.y / 100) * H] as const);
  const [x0, y0] = P[0]!;
  const seg = (i: number) => { const [xa, ya] = P[i - 1]!, [x1, y1] = P[i]!; const dx = (x1 - xa) * 0.5; return `C ${xa + dx} ${ya}, ${x1 - dx} ${y1}, ${x1} ${y1}`; };
  const start = `M0 ${H - 6} C 60 ${H - 8}, ${x0 - 50} ${y0 + 4}, ${x0} ${y0}`;
  const all = [start, seg(1), seg(2), seg(3)].join(" ");
  const done = [start, seg(1)].join(" ");

  return (
    <section className="sec sec-soft" id="roadmap">
      <div className="container">
        <header className="sec-head reveal">
          <p className="kicker">{t("rm.kicker")}</p>
          <h2 className="h2"><Hl text={t("rm.title")} /></h2>
        </header>

        <div className="rmg reveal">
          <div className="rmg-graph" style={{ height: H }} aria-hidden="true">
            <span className="rmg-axis-y">{t("rm.axis")} ↑</span>
            <span className="rmg-axis-x">{t("rm.time")} →</span>
            <svg viewBox={`0 0 1000 ${H}`} preserveAspectRatio="none">
              <defs>
                <linearGradient id="rmFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#12805c" stopOpacity=".16" /><stop offset="1" stopColor="#12805c" stopOpacity="0" /></linearGradient>
                <linearGradient id="rmDone" x1="0" x2="1"><stop offset="0" stopColor="#111214" /><stop offset="1" stopColor="#12805c" /></linearGradient>
              </defs>
              {[0.25, 0.5, 0.75].map((f) => <line key={f} x1="0" x2="1000" y1={H * f} y2={H * f} className="rmg-grid" vectorEffect="non-scaling-stroke" />)}
              <path d={`${done} L ${P[1]![0]} ${H} L 0 ${H} Z`} fill="url(#rmFill)" />
              <path d={all} className="rmg-future" vectorEffect="non-scaling-stroke" />
              <path d={done} className="rmg-done" pathLength={1} vectorEffect="non-scaling-stroke" />
            </svg>
            {PTS.map((p, i) => (
              <span key={i} className={`rmg-pt ${i < 2 ? "is-done" : "is-next"} ${i === 1 ? "is-here" : ""}`} style={{ left: `${p.x}%`, bottom: `${p.y}%` }}>
                <p.Icon size={16} strokeWidth={2} />
                {i === 1 && <span className="rmg-here">{t("rm.here")}</span>}
              </span>
            ))}
          </div>

          <div className="rm-split">
            <div className="rm-built">
              <header className="rm-col-head">
                <span className="rm-col-k"><Check size={14} strokeWidth={3} />{t("rm.builtHead")}</span>
                <p><Hl text={t("rm.builtSub")} /></p>
              </header>
              <div className="rm-built-grid">
                {([1, 2] as const).map((n) => {
                  const Icon = PTS[n - 1]!.Icon;
                  return (
                    <article key={n} className={`rmb rmb-${n}`}>
                      <div className="rmb-top">
                        <span className="rmb-icon"><Icon size={20} /></span>
                        <span className="rm-status rm-status-done"><Check size={12} strokeWidth={3} />{t(n === 1 ? "rm.now" : "rm.next")}</span>
                      </div>
                      <h3>{t(`rm.${n}.title`)}</h3>
                      <p className="rmc-reach"><Hl text={t(`rm.${n}.reach`)} /></p>
                      <ul className="rmb-list">
                        {t(`rm.${n}.items` as Key).split(" · ").map((it) => <li key={it}><i><Check size={12} strokeWidth={3} /></i><span><Hl text={it} /></span></li>)}
                      </ul>
                      {n === 2 && <a className="rmb-link" href="#/download">{t("rm.download")}<ArrowRight size={15} /></a>}
                    </article>
                  );
                })}
              </div>
              <ul className="rm-stats">
                <li><b className="num">10</b><span>{t("rm.stat.aws")}</span></li>
                <li><b className="num">2</b><span>{t("rm.stat.lang")}</span></li>
                <li><b className="num">&lt; 1 s</b><span>{t("rm.stat.fast")}</span></li>
                <li><b className="num">0</b><span>{t("rm.stat.acct")}</span></li>
              </ul>
            </div>

            <div className="rm-next">
              <header className="rm-col-head">
                <span className="rm-col-k rm-col-k-next">{t("rm.nextHead")}</span>
                <p><Hl text={t("rm.nextSub")} /></p>
              </header>
              {([3, 4] as const).map((n) => {
                const Icon = PTS[n - 1]!.Icon;
                return (
                  <article key={n} className="rmn">
                    <span className="rmb-icon rmn-icon"><Icon size={18} /></span>
                    <div>
                      <span className="rm-status">{t(n === 3 ? "rm.then" : "rm.later")}</span>
                      <h3>{t(`rm.${n}.title`)}</h3>
                      <p className="rmn-reach"><Hl text={t(`rm.${n}.reach`)} /></p>
                      <ul className="rmc-tags">{t(`rm.${n}.tags`).split(" · ").map((g) => <li key={g}>{g}</li>)}</ul>
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
