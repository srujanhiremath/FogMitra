// Small, purpose-made illustrations for the "How it works" bento. Pure SVG/CSS.
import { useLang } from "../i18n";

/** Accelerometer trace: calm, a sharp spike, then flat (stopped). */
export function AccelTrace() {
  const { t } = useLang();
  const pts: string[] = [];
  for (let x = 0; x <= 320; x += 4) {
    let y = 70 + Math.sin(x * 0.35) * 3 + Math.sin(x * 0.11) * 4;
    if (x > 150 && x < 178) y = 70 - Math.sin(((x - 150) / 28) * Math.PI) * 58 * (x < 164 ? 1 : 0.7);
    if (x >= 178) y = 70 + Math.sin(x * 0.9) * 0.6;
    pts.push(`${x},${y.toFixed(1)}`);
  }
  return (
    <div className="viz viz-accel">
      <svg viewBox="0 0 320 110" aria-hidden="true">
        <line x1="0" x2="320" y1="24" y2="24" className="viz-threshold" />
        <text x="4" y="18" className="viz-label">2.5 g</text>
        <polyline points={pts.join(" ")} className="viz-line" pathLength={1} />
        <circle cx="160" cy="13" r="5" className="viz-dot" />
      </svg>
      <div className="viz-chips">
        <span className="chip chip-mute">{t("how.b1.c1")}</span>
        <span className="chip chip-mute num">{t("how.b1.c2")}</span>
        <span className="chip chip-accent">{t("how.b1.c3")}</span>
      </div>
    </div>
  );
}

/** Top-down road: the crash, cars behind warned, oncoming traffic silent. */
export function WhoIsBehind() {
  const { t } = useLang();
  const behind = [40, 110, 175];
  const oncoming = [70, 150, 250];
  return (
    <div className="viz viz-road">
      <svg viewBox="0 0 340 150" aria-hidden="true">
        <rect x="0" y="18" width="340" height="50" rx="4" className="road-asphalt" />
        <rect x="0" y="80" width="340" height="50" rx="4" className="road-asphalt" />
        <rect x="0" y="70" width="340" height="8" className="road-median" />
        {[0, 1].map((r) => Array.from({ length: 12 }, (_, i) => <rect key={`${r}-${i}`} x={i * 30 + 6} y={r ? 104 : 42} width="14" height="2" className="road-dash" />))}
        {/* warning ripple travelling back from the crash */}
        <g className="ripples">{[0, 1, 2].map((i) => <circle key={i} cx="282" cy="43" r="10" className="ripple" style={{ animationDelay: `${i * 0.9}s` }} />)}</g>
        <g transform="translate(276 35) rotate(18 6 8)"><rect width="18" height="11" rx="3" className="car-crash" /></g>
        <text x="282" y="13" textAnchor="middle" className="viz-label strong">✕</text>
        {behind.map((x, i) => <g key={x} className="car-warned" style={{ animationDelay: `${0.4 + (2 - i) * 0.25}s` }}><rect x={x} y="37" width="18" height="11" rx="3" /></g>)}
        {oncoming.map((x) => <rect key={x} x={x} y="98" width="18" height="11" rx="3" className="car-silent" />)}
        <text x="110" y="148" textAnchor="middle" className="viz-label">← {t("how.b2.silent")}</text>
      </svg>
      <div className="viz-legend">
        <span><i className="lg lg-warn" />{t("how.b2.warned")}</span>
        <span><i className="lg lg-silent" />{t("how.b2.silent")}</span>
      </div>
    </div>
  );
}

/** Voice waveform with both languages' transcripts. */
export function Voice() {
  return (
    <div className="viz viz-voice">
      <div className="bars" aria-hidden="true">{Array.from({ length: 32 }, (_, i) => <i key={i} style={{ animationDelay: `${(i * 37) % 900}ms`, height: `${20 + ((i * 53) % 70)}%` }} />)}</div>
      <p lang="hi">“आगे 800 मीटर पर टक्कर। धीमे चलें।”</p>
      <p lang="en">“Crash ahead, 800 metres. Slow down.”</p>
    </div>
  );
}

/** 10-second ring and escalation list. */
export function Countdown() {
  const { t } = useLang();
  return (
    <div className="viz viz-count">
      <div className="ring" aria-hidden="true">
        <svg viewBox="0 0 80 80"><circle cx="40" cy="40" r="34" className="ring-bg" /><circle cx="40" cy="40" r="34" className="ring-fg" pathLength={1} /></svg>
        <span className="num">10</span>
      </div>
      <ul>
        <li><i className="dot online" />{t("how.b4.c1")}</li>
        <li><i className="dot" />{t("how.b4.c2")}</li>
      </ul>
    </div>
  );
}

/** Anonymous ID that changes, and a 60 s expiry bar. */
export function Anonymous() {
  return (
    <div className="viz viz-anon" aria-hidden="true">
      <code>id · 7f3a·c91e·04b2</code>
      <div className="anon-bar"><i /></div>
      <span className="num">60 s</span>
    </div>
  );
}
