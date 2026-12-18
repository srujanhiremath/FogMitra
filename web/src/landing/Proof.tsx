// "Proof": the measured numbers, each drawn. The latency race runs in real time:
// the FogMitra bar fills in 217 ms, the driver's bar in 1.5 s.
import { Check } from "lucide-react";
import { useLang } from "../i18n";
import { Hl } from "../ui/Hl";

const FM_MS = 217;
const HUMAN_MS = 1500;

export function Proof() {
  const { t } = useLang();
  return (
    <section className="sec sec-proof" id="proof">
      <div className="container">
        <header className="sec-head reveal">
          <p className="kicker">{t("stats.kicker")}</p>
          <h2 className="h2"><Hl text={t("stats.title")} /></h2>
        </header>

        <div className="proof reveal">
          {/* the race */}
          <article className="proof-race">
            <div className="race-top">
              <div>
                <p className="proof-k">{t("stats.chartTitle")}</p>
                <p className="proof-big num">{t("stats.v1")}</p>
                <p className="proof-l">{t("stats.l1")}</p>
              </div>
              <span className="race-x">{t("stats.faster")}</span>
            </div>
            <div className="race" role="img" aria-label={`${t("stats.bar1")}: ${FM_MS} ms. ${t("stats.bar3")}: ${HUMAN_MS} ms.`}>
              <div className="race-row race-fm">
                <span className="race-name">{t("stats.bar1")}</span>
                <span className="race-track"><i style={{ width: `${(FM_MS / HUMAN_MS) * 100}%`, ["--d" as string]: `${FM_MS}ms` }} /></span>
                <span className="race-v num">{FM_MS} ms</span>
              </div>
              <div className="race-row race-human">
                <span className="race-name">{t("stats.bar3")}</span>
                <span className="race-track"><i style={{ width: "100%", ["--d" as string]: `${HUMAN_MS}ms` }} /></span>
                <span className="race-v num">1,500 ms</span>
              </div>
              <div className="race-axis num" aria-hidden="true"><span>0</span><span>500 ms</span><span>1 s</span><span>1.5 s</span></div>
            </div>
          </article>

          {/* range */}
          <article className="proof-card">
            <svg viewBox="0 0 200 110" className="proof-viz" aria-hidden="true">
              <rect x="0" y="48" width="200" height="16" rx="3" className="pv-road" />
              <path d="M174 30v52" className="pv-crash-line" />
              <circle cx="174" cy="56" r="6" className="pv-crash" />
              {[0, 1, 2].map((i) => <circle key={i} cx="174" cy="56" r="10" className="pv-ring" style={{ animationDelay: `${i * 0.8}s` }} />)}
              {[30, 72, 114].map((x) => <rect key={x} x={x} y="52" width="16" height="8" rx="2" className="pv-car-warn" />)}
              <path d="M14 92h160" className="pv-bracket" /><path d="M14 87v10M174 87v10" className="pv-bracket" />
              <text x="94" y="108" textAnchor="middle" className="pv-t num">{t("stats.v2")}</text>
            </svg>
            <p className="proof-v num">{t("stats.v2")}</p>
            <p className="proof-l">{t("stats.l2")}</p>
          </article>

          {/* 10 / 10 */}
          <article className="proof-card">
            <div className="proof-dots" aria-hidden="true">
              {Array.from({ length: 10 }, (_, i) => <i key={i} style={{ animationDelay: `${0.25 + i * 0.12}s` }}><Check size={14} strokeWidth={3} /></i>)}
            </div>
            <p className="proof-v num">{t("stats.v3")}</p>
            <p className="proof-l">{t("stats.l3")}</p>
          </article>

          {/* 0 oncoming */}
          <article className="proof-card">
            <svg viewBox="0 0 200 110" className="proof-viz" aria-hidden="true">
              <rect x="0" y="22" width="200" height="26" rx="3" className="pv-road" />
              <rect x="0" y="52" width="200" height="4" className="pv-median" />
              <rect x="0" y="60" width="200" height="26" rx="3" className="pv-road" />
              {[24, 78, 132].map((x) => <rect key={x} x={x} y="31" width="16" height="8" rx="2" className="pv-car-warn" />)}
              {[46, 100, 154].map((x) => <rect key={x} x={x} y="69" width="16" height="8" rx="2" className="pv-car-quiet" />)}
              <text x="4" y="104" className="pv-t pv-t-l">← {t("stats.oncoming")} · 0</text>
            </svg>
            <p className="proof-v num">{t("stats.v4")}</p>
            <p className="proof-l">{t("stats.l4")}</p>
          </article>
        </div>
        <p className="fine proof-foot">{t("stats.foot")}</p>
      </div>
    </section>
  );
}
