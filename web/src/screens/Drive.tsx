// The Drive screen: meant to be glanced at, never touched while moving.
import { useEffect, useMemo, useRef, useState } from "react";
import { MotionDetector, type MotionEvent } from "@fogmitra/geo";
import { Vehicle, type VehicleState } from "../vehicle";
import { startMotion, motionHelp, watchGps, keepAwake, type Fix, type MotionHandle, type MotionStats } from "../sensors";
import { preloadClips, speakWarning, unlockAudio, type Lang } from "../voice";
import { DISTANCE_BUCKETS } from "@fogmitra/geo";
import type { RuntimeConfig } from "../config";
import { label, Dot } from "./TryIt";
import { Contacts, loadContacts, loadName } from "../contacts";

const COUNTDOWN_S = 10;

export function Drive({ cfg, lang }: { cfg: RuntimeConfig; lang: Lang }) {
  const v = useMemo(() => new Vehicle(cfg), [cfg]);
  const [s, setS] = useState<VehicleState>(v.state);
  const [running, setRunning] = useState(false);
  const [fix, setFix] = useState<Fix | null>(null);
  const [note, setNote] = useState("");
  const [countdown, setCountdown] = useState<number | null>(null);
  const crash = useRef<{ at: number; simulated: boolean } | null>(null);
  const langRef = useRef(lang); langRef.current = lang;
  const stopFns = useRef<Array<() => void>>([]);
  const motion = useRef<MotionHandle | null>(null);
  const detector = useRef<MotionDetector | null>(null);
  const [mstats, setMstats] = useState<MotionStats | null>(null);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => motion.current && setMstats(motion.current.stats()), 1000);
    return () => clearInterval(t);
  }, [running]);

  useEffect(() => { const off = v.subscribe(setS); return () => { off(); v.stop(); stopFns.current.forEach((f) => f()); }; }, [v]);
  useEffect(() => { v.onWarn = (w) => void speakWarning(w.hazard.type, w.bucket, langRef.current); }, [v]);

  // Countdown after a confirmed crash: family is contacted only if not cancelled.
  useEffect(() => {
    if (countdown == null) return;
    if (countdown <= 0) {
      setCountdown(null);
      const ids = loadContacts().filter((c) => c.confirmed).map((c) => c.id);
      if (!ids.length) { setNote("No confirmed emergency contacts. Call 112 if you need help."); return; }
      const c = crash.current;
      const sent = v.sendEvent("SOS", { contacts: ids, name: loadName(), detectedAt: c?.at, simulated: c?.simulated });
      setNote(sent ? `Alerting your emergency contacts (${ids.length}), one at a time…` : "Offline: could not alert contacts. Call 112 if you need help.");
      return;
    }
    const t = setTimeout(() => setCountdown((c) => (c == null ? null : c - 1)), 1000);
    return () => clearTimeout(t);
  }, [countdown]);

  function handle(ev: MotionEvent) {
    switch (ev.type) {
      case "CRASH_SUSPECTED": v.sendEvent("CRASH_SUSPECTED", { detectedAt: ev.t }); break;
      case "CRASH_CONFIRMED": v.sendEvent("CRASH_CONFIRMED"); crash.current = { at: ev.spikeAt, simulated: false }; setCountdown(COUNTDOWN_S); break;
      case "CRASH_REJECTED": if (ev.reason === "kept_moving") v.sendEvent("CANCELLED"); break;
      case "HARD_BRAKE": v.sendEvent("HARD_BRAKE", { detectedAt: ev.t }); break;
      case "STOPPED": v.sendEvent("STOPPED"); break;
      case "MOVING": v.sendEvent("MOVING"); break;
    }
  }

  async function start() {
    unlockAudio();
    preloadClips(langRef.current, DISTANCE_BUCKETS);
    const det = new MotionDetector();
    detector.current = det;
    // Must start inside the tap: iOS shows its permission prompt only then.
    beginMotion();
    setRunning(true);
    stopFns.current.push(watchGps((f) => { setFix(f); v.setPosition(f); det.pushGps(f.t, f.speedKmh).forEach(handle); },
      (e) => setNote(`Location: ${e}`)));
    const tick = setInterval(() => det.tick(Date.now()).forEach(handle), 1000);
    stopFns.current.push(() => clearInterval(tick));
    stopFns.current.push(await keepAwake());
    await v.start().catch((e) => setNote(`Could not connect: ${e.message}`));
  }

  function beginMotion() {
    motion.current?.stop();
    const m = startMotion((t, mag) => detector.current?.pushAccel(t, mag).forEach(handle));
    motion.current = m;
    stopFns.current.push(() => m.stop());
    void m.ready.then((s) => setMstats(m.stats()));
  }

  function simulateCrash() {
    const at = Date.now();
    crash.current = { at, simulated: true };
    v.sendEvent("CRASH_SUSPECTED", { simulated: true, detectedAt: at });
    setTimeout(() => { v.sendEvent("CRASH_CONFIRMED", { simulated: true }); setCountdown(COUNTDOWN_S); }, 1500);
  }

  if (!running) {
    return (
      <section className="drive intro">
        <h2>Drive mode</h2>
        <p>Mount the phone, keep this screen open and the sound on. FogMitra speaks; you never need to touch it while moving.</p>
        <p className="small">It uses your location and motion sensors. Positions are kept for 60 seconds, under an anonymous ID that changes every session.</p>
        <button className="big" onClick={start}>Start driving</button>
        <p className="small">FogMitra is an extra warning, not a safety system. Drive to the conditions.</p>
        <Contacts cfg={cfg} />
      </section>
    );
  }

  const w = s.active;
  return (
    <section className={`drive ${w ? (w.hazard.type === "CRASH" ? "red" : "amber") : "green"}`}>
      <div className="status">
        {w ? <><div className="what">{label(w.hazard.type)}</div><div className="dist">{w.bucket >= 1000 ? `${w.bucket / 1000} km` : `${w.bucket} m`}</div><div className="act">ahead · slow down</div></>
          : <><div className="what">Road clear</div><div className="act">Watching ahead for you</div></>}
        {w?.hazard.simulated && <div className="simtag">SIMULATED</div>}
      </div>
      <div className="meta">
        <span><Dot s={s.status} /> {s.status}</span>
        <span>{fix ? `${Math.round(fix.speedKmh)} km/h` : "waiting for GPS"}</span>
        <span>{fix ? `±${Math.round(fix.accuracyM)} m` : ""}</span>
        {s.lastLatencyMs != null && <span>relay {s.lastLatencyMs} ms</span>}
        <span className={mstats?.status === "live" ? "sensor-ok" : "sensor-bad"}>
          {mstats == null ? "motion: checking…" : mstats.status === "live" ? `crash detection on · ${mstats.hz} Hz · ${mstats.peakG.toFixed(2)} g` : "crash detection OFF"}
        </span>
      </div>
      {mstats && mstats.status !== "live" && (
        <div className="note">
          <p>{motionHelp(mstats.status)}</p>
          <button onClick={() => { setMstats(null); beginMotion(); }}>Retry motion sensor</button>
        </div>
      )}
      {note && <p className="note">{note}</p>}
      <div className="row">
        <a className="btn sos" href="tel:112">Call 112</a>
        <button className="ghost" onClick={simulateCrash} disabled={s.status !== "online" || !fix}>Demo: simulate crash</button>
      </div>
      {countdown != null && (
        <div className="overlay">
          <h2>Crash detected</h2>
          <p>Your emergency contacts will be alerted in</p>
          <div className="count">{countdown}</div>
          <button className="big" onClick={() => { setCountdown(null); setNote("Glad you're OK. Cars behind are still being warned until you move."); }}>I'm OK</button>
          <button className="ghost" onClick={() => { setCountdown(null); v.sendEvent("CANCELLED"); setNote("False alarm cancelled."); }}>False alarm</button>
          <a className="btn sos" href="tel:112">Call 112</a>
        </div>
      )}
    </section>
  );
}
