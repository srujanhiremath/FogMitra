// Three virtual cars, each a real anonymous phone identity with its own MQTT
// connection to AWS IoT Core. Press "crash" on A; B (behind) is warned, C
// (opposite carriageway) stays silent. Positions are SIMULATED.
import { useEffect, useMemo, useRef, useState } from "react";
import { DISTANCE_BUCKETS, YAMUNA, type Me } from "@fogmitra/geo";
import { Vehicle, type VehicleState } from "../vehicle";
import { preloadClips, speakWarning, unlockAudio } from "../voice";
import type { RuntimeConfig } from "../config";
import { FogMap, type MapMarker } from "../FogMap";
import { useLang, type Key } from "../i18n";
import { hazardKey, LinkDot } from "../components";
import { Play, Siren, OctagonAlert, RotateCcw, Navigation, Square } from "lucide-react";
import { Hl } from "../ui/Hl";

// Real geometry of the Yamuna Expressway (southbound), from Amazon Location Service.
const ROAD = YAMUNA.route;
const CRASH_S = 9000; // metres along the stretch
const CRASH = ROAD.at(CRASH_S);

function useVehicle(cfg: RuntimeConfig) {
  const v = useMemo(() => new Vehicle(cfg), [cfg]);
  const [s, setS] = useState<VehicleState>(v.state);
  useEffect(() => { const off = v.subscribe(setS); return () => { off(); v.stop(); }; }, [v]);
  return [v, s] as const;
}

interface LogLine { at: number; key: Key; vars?: Record<string, string | number> }

/** Colour of each event-log line. */
const LOG_KIND: Partial<Record<string, "crash" | "warn" | "ok" | "brake">> = {
  "try.logImpact": "crash", "try.logConfirmed": "crash", "try.logBWarned": "warn", "try.logBWarnedNoMs": "warn", "try.logCWarned": "crash",
  "try.logOnline": "ok", "try.logClear": "ok", "try.logBrake": "brake", "try.logSigned": "ok",
};

export function TryIt({ cfg }: { cfg: RuntimeConfig }) {
  const { t, lang, dist } = useLang();
  const [a, sa] = useVehicle(cfg);
  const [b, sb] = useVehicle(cfg);
  const [c, sc] = useVehicle(cfg);
  const [started, setStarted] = useState(false);
  const [gapM, setGapM] = useState(1200);
  const [driving, setDriving] = useState(false);
  const [log, setLog] = useState<LogLine[]>([]);
  const [aState, setAState] = useState<"driving" | "crashed" | "braked">("driving");
  const [lastMs, setLastMs] = useState<number | null>(null);
  const lastWarn = useRef({ sig: "", at: 0 });
  const langRef = useRef(lang); langRef.current = lang;
  const addLog = (key: Key, vars?: LogLine["vars"]) => setLog((l) => [{ at: Date.now(), key, vars }, ...l].slice(0, 30));

  const posA: Me = useMemo(() => ({ ...CRASH, speedKmh: 70 }), []);
  const posB: Me = useMemo(() => ({ ...ROAD.at(CRASH_S - gapM), speedKmh: driving ? 60 : 80 }), [gapM, driving]);
  const posC: Me = useMemo(() => ({ ...ROAD.oppositeAt(CRASH_S + 900), speedKmh: 80 }), []);

  useEffect(() => { if (started) a.setPosition(posA); }, [started, a, posA]);
  useEffect(() => { if (started) b.setPosition(posB); }, [started, b, posB]);
  useEffect(() => { if (started) c.setPosition(posC); }, [started, c, posC]);

  // B drives towards the crash at 60 km/h (≈17 m/s) and stops 40 m short.
  useEffect(() => {
    if (!driving) return;
    const id = setInterval(() => setGapM((g) => { if (g <= 60) { setDriving(false); return 40; } return g - 17; }), 1000);
    return () => clearInterval(id);
  }, [driving]);

  useEffect(() => {
    b.onWarn = (w) => {
      void speakWarning(w.hazard.type, w.bucket, langRef.current);
      // the same hazard is re-sent while it lasts: log it once, not on every repeat
      const sig = w.hazard.type + ":" + w.bucket;
      const fresh = sig !== lastWarn.current.sig || Date.now() - lastWarn.current.at > 15000;
      lastWarn.current = { sig, at: Date.now() };
      if (w.latencyMs != null) { setLastMs(w.latencyMs); addLog("try.logBWarned", { typeKey: hazardKey(w.hazard.type), d: w.bucket, ms: w.latencyMs }); }
      else if (fresh) addLog("try.logBWarnedNoMs", { typeKey: hazardKey(w.hazard.type), d: w.bucket });
    };
    c.onWarn = (w) => addLog("try.logCWarned", { typeKey: hazardKey(w.hazard.type) });
    a.link.onSigned = () => addLog("try.logSigned");
  }, [a, b, c]);

  async function start() {
    unlockAudio();
    preloadClips(langRef.current, DISTANCE_BUCKETS);
    setStarted(true);
    addLog("try.logConnecting");
    await Promise.all([a.start(), b.start(), c.start()]);
    addLog("try.logOnline");
  }

  function crashA() {
    // The impact alone stays on A; only the confirmed crash goes out.
    const at = Date.now();
    addLog("try.logImpact");
    setAState("crashed");
    setTimeout(() => { a.sendEvent("CRASH_CONFIRMED", { simulated: true, detectedAt: at }); addLog("try.logConfirmed"); }, 1500);
  }

  const line: Array<[number, number]> = useMemo(() => ROAD.slice(CRASH_S - 2600, CRASH_S + 1500, 50).map((p) => [p.lat, p.lon]), []);
  const center: [number, number] = useMemo(() => { const p = ROAD.at(CRASH_S - 150); return [p.lon, p.lat]; }, []);
  const markers: MapMarker[] = [
    { id: "a", ...posA, label: "A", color: "#e5484d", pulse: sb.hazards.length > 0 },
    { id: "b", ...posB, label: "B", color: sb.active ? "#f76b15" : "#30a46c" },
    { id: "c", ...posC, label: "C", color: "#8b8d98" },
  ];

  // Render a log line in the *current* language (hazard type is stored as a key).
  const renderLog = (l: LogLine) => {
    const vars = { ...l.vars } as Record<string, string | number>;
    if (vars.typeKey) { vars.type = t(vars.typeKey as Key); delete vars.typeKey; }
    if (typeof vars.d === "number") vars.d = dist(vars.d);
    return t(l.key, vars);
  };
  const silencedReason = Object.values(sc.silenced)[0];

  const online = [sa, sb, sc].filter((x) => x.status === "online").length;
  const ready = sa.status === "online";
  const warned = sb.active;
  const latency = sb.lastLatencyMs ?? lastMs;
  const cGood = !!warned && !sc.active;
  return (
    <section className="try2 container wide">
      <header className="try2-head">
        <div className="try2-intro">
          <p className="kicker">{t("try.kicker")}</p>
          <h1 className="try2-title"><Hl text={t("try.introTitle")} /></h1>
        </div>
        <div className="try2-side">
          <div className="try2-status">
            <span className={`try2-pill ${started && online === 3 ? "is-on" : ""}`}>
              <i className={`dot ${started ? (online === 3 ? "online" : "connecting") : ""}`} />
              {started ? t("try.online", { n: online }) : t("try.notStarted")}
            </span>
            <span className="window-region">ap-south-1</span>
          </div>
        </div>
      </header>

      <div className={`try2-grid ${started ? "is-live" : ""}`}>
        <div className="try2-map">
          <FogMap cfg={cfg} center={center} zoom={12.9} markers={markers} line={line} />
          <span className="simtag">{t("try.simtag")}</span>
          {!started && (
            <div className="start-card">
              <h2 className="h3">{t("try.startTitle")}</h2>
              <ul>
                <li><b className="car-chip a">A</b>{t("try.introA")}</li>
                <li><b className="car-chip b">B</b>{t("try.introB")}</li>
                <li><b className="car-chip c">C</b>{t("try.introC")}</li>
              </ul>
              <button className="btn btn-primary btn-lg btn-magic" onClick={start}><Play size={17} fill="currentColor" />{t("try.start")}</button>
            </div>
          )}
        </div>

        <div className="try2-cars">
          <article className={`tcar ${aState === "crashed" ? "is-crash" : aState === "braked" ? "is-brake" : ""}`}>
            <header className="tcar-head">
              <b className="car-chip a">A</b>
              <div><h3>{t("try.aTitle")}</h3><p>{t("try.aRole")}</p></div>
              <LinkDot s={sa.status} />
            </header>
            <p className={`tcar-state ${aState === "crashed" ? "s-bad" : "s-neutral"}`}>{aState === "crashed" ? t("try.aCrashed") : aState === "braked" ? t("try.hardBrake") : t("try.aDriving")}</p>
            <div className="tcar-actions">
              <button className="tbtn tbtn-crash" onClick={crashA} disabled={!ready}><Siren size={16} />{t("try.crash")}</button>
              <button className="tbtn" onClick={() => { a.sendEvent("HARD_BRAKE", { simulated: true }); setAState("braked"); addLog("try.logBrake"); }} disabled={!ready}><OctagonAlert size={16} />{t("try.hardBrake")}</button>
              <button className="tbtn tbtn-icon" title={t("try.clear")} aria-label={t("try.clear")} onClick={() => { a.sendEvent("MOVING", { simulated: true }); setAState("driving"); addLog("try.logClear"); }} disabled={!ready}><RotateCcw size={16} /></button>
            </div>
          </article>

          <article className={`tcar ${warned ? "is-warn" : ""}`} aria-live="polite">
            <header className="tcar-head">
              <b className="car-chip b">B</b>
              <div><h3>{t("try.bName")}</h3><p>{t("try.bRole")}</p></div>
              <span className="tcar-badge num">{t("try.behind", { n: Math.round(gapM) })}</span>
              <LinkDot s={sb.status} />
            </header>
            <p className={`tcar-state ${warned ? "s-warn" : "s-ok"}`}>
              {warned ? <>{t(hazardKey(warned.hazard.type))} · <span className="num">{dist(warned.bucket)}</span></> : t("warn.clear")}
            </p>
            <div className="tcar-drive">
              <label className="tcar-range">
                <span>{t("try.range")}</span>
                <input type="range" min={200} max={2500} step={50} value={gapM} onChange={(e) => setGapM(+e.target.value)} disabled={driving} aria-label={t("try.distanceAria")} />
              </label>
              <button className="tbtn" onClick={() => setDriving((d) => !d)} disabled={!started}>{driving ? <><Square size={15} />{t("try.stopDriving")}</> : <><Navigation size={15} />{t("try.drive")}</>}</button>
            </div>
            <p className="tcar-stat"><span>{t("try.latency")}</span><b className="num">{latency != null ? `${latency} ms` : "—"}</b></p>
          </article>

          <article className={`tcar ${sc.active ? "is-crash" : cGood ? "is-good" : ""}`} aria-live="polite">
            <header className="tcar-head">
              <b className="car-chip c">C</b>
              <div><h3>{t("try.cTitle")}</h3><p>{t("try.cRole")}</p></div>
              <LinkDot s={sc.status} />
            </header>
            <p className={`tcar-state ${sc.active ? "s-bad" : "s-ok"}`}>{sc.active ? `${t(hazardKey(sc.active.hazard.type))} ${t("try.shouldNot")}` : cGood ? t("try.cGood") : t("try.silent")}</p>
            <p className="tcar-stat"><span>{t("try.why")}</span><b>{silencedReason ? t(`reason.${silencedReason}` as Key) : "—"}</b></p>
          </article>
        </div>

        <aside className="try2-log" aria-label={t("try.log")}>
          <p className="log-title">{t("try.log")}<span className="log-count num">{log.length}</span></p>
          <ol className="timeline" aria-live="polite">
            {log.length === 0 && <li className="log-empty"><span>{t("try.logEmpty")}</span></li>}
            {log.map((l) => (
              <li key={l.at + l.key} className={`lv-${LOG_KIND[l.key] ?? "info"}`}><i className="lv-dot" /><span>{renderLog(l)}</span><time className="num">{new Date(l.at).toLocaleTimeString(lang === "hi" ? "hi-IN" : "en-IN")}</time></li>
            ))}
          </ol>
        </aside>
      </div>
    </section>
  );
}
