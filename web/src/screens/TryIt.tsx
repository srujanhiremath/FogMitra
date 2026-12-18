// Three virtual cars, each a real anonymous phone identity with its own MQTT
// connection to AWS IoT Core. Press "crash" on A; B (behind) is warned, C
// (opposite carriageway) stays silent. Positions are SIMULATED.
import { useEffect, useMemo, useRef, useState } from "react";
import { destination, type Me } from "@fogmitra/geo";
import { Vehicle, type VehicleState } from "../vehicle";
import { preloadClips, speakWarning, unlockAudio, type Lang } from "../voice";
import { DISTANCE_BUCKETS } from "@fogmitra/geo";
import type { RuntimeConfig } from "../config";
import { FogMap, type MapMarker } from "../FogMap";

// A straight stretch of the Yamuna Expressway (illustrative), travelling south-east.
const CRASH = { lat: 28.0905, lon: 77.6687 };
const ROAD = 148;

function useVehicle(cfg: RuntimeConfig) {
  const v = useMemo(() => new Vehicle(cfg), [cfg]);
  const [s, setS] = useState<VehicleState>(v.state);
  useEffect(() => { const off = v.subscribe(setS); return () => { off(); v.stop(); }; }, [v]);
  return [v, s] as const;
}

export function TryIt({ cfg, lang }: { cfg: RuntimeConfig; lang: Lang }) {
  const [a, sa] = useVehicle(cfg);
  const [b, sb] = useVehicle(cfg);
  const [c, sc] = useVehicle(cfg);
  const [started, setStarted] = useState(false);
  const [gapM, setGapM] = useState(1200);
  const [driving, setDriving] = useState(false);
  const [log, setLog] = useState<string[]>([]);
  const langRef = useRef(lang); langRef.current = lang;
  const addLog = (s: string) => setLog((l) => [`${new Date().toLocaleTimeString()}  ${s}`, ...l].slice(0, 8));

  const posA: Me = { ...CRASH, heading: ROAD, speedKmh: 70 };
  const posB: Me = { ...destination(CRASH, ROAD + 180, gapM), heading: ROAD, speedKmh: driving ? 60 : 80 };
  const posC: Me = { ...destination(CRASH, ROAD, 900), heading: (ROAD + 180) % 360, speedKmh: 80 };

  useEffect(() => { if (started) a.setPosition(posA); }, [started]);
  useEffect(() => { if (started) b.setPosition(posB); }, [started, gapM, driving]);
  useEffect(() => { if (started) c.setPosition(posC); }, [started]);

  // B drives towards the crash at 60 km/h (≈17 m/s) and stops 40 m short.
  useEffect(() => {
    if (!driving) return;
    const t = setInterval(() => setGapM((g) => { if (g <= 60) { setDriving(false); return 40; } return g - 17; }), 1000);
    return () => clearInterval(t);
  }, [driving]);

  useEffect(() => {
    b.onWarn = (w) => {
      void speakWarning(w.hazard.type, w.bucket, langRef.current);
      addLog(`B warned: ${w.hazard.type} ${w.bucket} m ahead${w.latencyMs != null ? `, ${w.latencyMs} ms after A detected it` : ""}`);
    };
    c.onWarn = (w) => addLog(`C warned (unexpected): ${w.hazard.type}`);
  }, [b, c]);

  async function start() {
    unlockAudio();
    preloadClips(langRef.current, DISTANCE_BUCKETS);
    setStarted(true);
    addLog("Connecting three anonymous phones to AWS IoT Core…");
    await Promise.all([a.start(), b.start(), c.start()]);
    addLog("All three online.");
  }

  function crashA() {
    const now = Date.now();
    a.sendEvent("CRASH_SUSPECTED", { simulated: true, detectedAt: now });
    addLog("A: impact detected → relayed as sudden stop");
    setTimeout(() => { a.sendEvent("CRASH_CONFIRMED", { simulated: true }); addLog("A: came to a stop → confirmed crash"); }, 1500);
  }

  const markers: MapMarker[] = started ? [
    { id: "a", ...posA, label: sa.status === "online" ? "A" : "A…", color: "#ff5a4f", pulse: sb.hazards.length > 0 },
    { id: "b", ...posB, label: "B", color: sb.active ? "#ffb020" : "#33c07a" },
    { id: "c", ...posC, label: "C", color: "#8a99ab" },
  ] : [];
  const line: Array<[number, number]> = useMemo(() => {
    const s = destination(CRASH, ROAD + 180, 2600), e = destination(CRASH, ROAD, 1500);
    return [[s.lat, s.lon], [e.lat, e.lon]];
  }, []);

  if (!started) {
    return (
      <section className="try intro">
        <h2>Try it: three cars, one crash</h2>
        <p>Each car below is a separate anonymous phone connected to AWS IoT Core. Positions are <b>simulated</b>; the messages are real.</p>
        <ul>
          <li><b>A</b> crashes in fog.</li>
          <li><b>B</b> is behind A on the same side. It should hear the warning.</li>
          <li><b>C</b> is on the other side of the divider, driving towards A. It should stay silent.</li>
        </ul>
        <button className="big" onClick={start}>Start the three cars (sound on)</button>
      </section>
    );
  }

  return (
    <section className="try">
      <div className="simtag">SIMULATED POSITIONS · real AWS messages</div>
      <FogMap cfg={cfg} center={[CRASH.lon, CRASH.lat]} zoom={13} markers={markers} line={line} />
      <div className="cars">
        <div className="car a">
          <h3>A · crashing car <Dot s={sa.status} /></h3>
          <button className="danger" onClick={crashA} disabled={sa.status !== "online"}>Simulate crash</button>
          <button onClick={() => { a.sendEvent("HARD_BRAKE", { simulated: true }); addLog("A: hard brake"); }} disabled={sa.status !== "online"}>Hard brake</button>
          <button onClick={() => { a.sendEvent("MOVING", { simulated: true }); addLog("A: moving again → hazard cleared"); }} disabled={sa.status !== "online"}>Clear</button>
        </div>
        <div className={`car b ${sb.active ? "alert" : ""}`}>
          <h3>B · {Math.round(gapM)} m behind <Dot s={sb.status} /></h3>
          {sb.active ? <p className="warn">{label(sb.active.hazard.type)} {sb.active.bucket} m ahead</p> : <p className="ok">Road clear</p>}
          <p className="small">Relay latency: {sb.lastLatencyMs != null ? <b>{sb.lastLatencyMs} ms</b> : "–"}</p>
          <input type="range" min={200} max={2500} step={50} value={gapM} onChange={(e) => setGapM(+e.target.value)} disabled={driving} aria-label="Distance behind A" />
          <button onClick={() => setDriving((d) => !d)}>{driving ? "Stop driving" : "Drive towards A"}</button>
        </div>
        <div className="car c">
          <h3>C · opposite carriageway <Dot s={sc.status} /></h3>
          {sc.active ? <p className="warn">{label(sc.active.hazard.type)} (should not happen)</p> : <p className="ok">Silent</p>}
          <p className="small">{Object.values(sc.silenced)[0] ? `Ignored: ${Object.values(sc.silenced)[0]?.replace(/_/g, " ")}` : "No hazards seen yet"}</p>
        </div>
      </div>
      <ol className="log">{log.map((l, i) => <li key={i}>{l}</li>)}</ol>
    </section>
  );
}

export const label = (t: string) => (t === "CRASH" ? "Crash" : t === "STOPPED" ? "Stopped vehicle" : t === "BRAKE_WAVE" ? "Traffic braking" : "Sudden stop");
export function Dot({ s }: { s: string }) { return <span className={`dot ${s}`} title={s} />; }
