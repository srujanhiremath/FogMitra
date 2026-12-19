// Drive: a white setup screen, then a dark high-contrast "road mode" that is
// glanced at, never touched while moving.
import { useEffect, useMemo, useRef, useState } from "react";
import { DISTANCE_BUCKETS, MotionDetector, type MotionEvent, type RadioPacket } from "@fogmitra/geo";
import { Vehicle, type VehicleState } from "../vehicle";
import { startMotion, motionHelp, watchGps, keepAwake, type Fix, type MotionHandle, type MotionStats } from "../sensors";
import { preloadClips, speakWarning, unlockAudio } from "../voice";
import type { RuntimeConfig } from "../config";
import { Contacts, loadContacts, loadName } from "../contacts";
import { useLang, type Key } from "../i18n";
import { hazardKey, LinkDot } from "../components";
import { Volume2, MapPin, Activity, Users, Phone, Siren, Power, Gauge, Crosshair, TriangleAlert, ChevronRight, MessageSquareText, Bluetooth, Route as RouteIcon } from "lucide-react";
import { Wordmark } from "../ui/Logo";
import { APP_BUILD, APP_VERSION, IS_APP, fetchLatest, resetZoom, composeSmsApp, smsStatus, type LatestApk, type SmsStatus } from "../native";
import { composeSms } from "../sms";
import { SITE_URL } from "../site";
import { Download } from "lucide-react";
import { RadioRelay, enableBluetooth, radioStatus, requestRadio, type RadioStatus } from "../radio";
import { loadDemoRole, saveDemoRole, watchDemoRoad, type DemoRole } from "../demoRoad";

/** In the app: the newest published APK, if it is newer than this one. */
function useUpdate(): LatestApk | null {
  const [u, setU] = useState<LatestApk | null>(null);
  useEffect(() => { if (IS_APP) void fetchLatest().then((l) => setU(l && l.build > APP_BUILD ? l : null)); }, []);
  return u;
}
const ON_ANDROID_WEB = !IS_APP && typeof navigator !== "undefined" && /Android/i.test(navigator.userAgent);

type Perm = "ok" | "ask" | "bad";
function useLocationPerm(): Perm {
  const [p, setP] = useState<Perm>("ask");
  useEffect(() => {
    let st: PermissionStatus | null = null;
    navigator.permissions?.query({ name: "geolocation" as PermissionName }).then((r) => {
      st = r;
      const f = () => setP(r.state === "granted" ? "ok" : r.state === "denied" ? "bad" : "ask");
      f(); r.onchange = f;
    }).catch(() => {});
    return () => { if (st) st.onchange = null; };
  }, []);
  return p;
}

/** In the app: can the crash SMS go out? Re-checked when the app comes back to the front. */
function useSms(): [SmsStatus | null, () => void] {
  const [st, setSt] = useState<SmsStatus | null>(null);
  const refresh = () => { void smsStatus().then(setSt); };
  useEffect(() => {
    if (!IS_APP) return;
    refresh();
    const f = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", f);
    return () => document.removeEventListener("visibilitychange", f);
  }, []);
  return [st, refresh];
}

/** In the app: can this phone warn and hear nearby phones over Bluetooth? Re-checked on return to the app. */
function useRadio(): [RadioStatus | null, () => void] {
  const [st, setSt] = useState<RadioStatus | null>(null);
  const refresh = () => { void radioStatus().then(setSt); };
  useEffect(() => {
    if (!IS_APP) return;
    refresh();
    const f = () => { if (document.visibilityState === "visible") refresh(); };
    document.addEventListener("visibilitychange", f);
    const id = setInterval(refresh, 3000); // Bluetooth switched on from the quick settings: no visibility change
    return () => { document.removeEventListener("visibilitychange", f); clearInterval(id); };
  }, []);
  return [st, refresh];
}

const COUNTDOWN_S = 10;
interface Note { key: Key; vars?: Record<string, string | number> }

export function Drive({ cfg }: { cfg: RuntimeConfig }) {
  const { t, lang, dist } = useLang();
  const v = useMemo(() => new Vehicle(cfg), [cfg]);
  const [s, setS] = useState<VehicleState>(v.state);
  const [running, setRunning] = useState(false);
  const [fix, setFix] = useState<Fix | null>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [countdown, setCountdown] = useState<number | null>(null);
  const crash = useRef<{ at: number; simulated: boolean } | null>(null);
  const langRef = useRef(lang); langRef.current = lang;
  const stopFns = useRef<Array<() => void>>([]);
  const motion = useRef<MotionHandle | null>(null);
  const detector = useRef<MotionDetector | null>(null);
  const [mstats, setMstats] = useState<MotionStats | null>(null);
  const [sheet, setSheet] = useState(false);
  // Road mode is one fixed screen: the page behind it must not scroll.
  useEffect(() => {
    document.documentElement.classList.toggle("is-driving", running);
    return () => document.documentElement.classList.remove("is-driving");
  }, [running]);
  const locPerm = useLocationPerm();
  const update = useUpdate();
  const [sms, refreshSms] = useSms();
  const [rs, refreshRadio] = useRadio();
  const radio = useMemo(() => new RadioRelay(), []);
  const [ra, setRa] = useState({ heard: 0, broadcasting: false, listening: false });
  const [demo, setDemo] = useState<DemoRole>(() => (IS_APP ? loadDemoRole() : "off"));
  const demoRef = useRef(demo); demoRef.current = demo;
  useEffect(() => {
    radio.onHazard = (h) => v.addRadioHazard(h);
    radio.onActivity = setRa;
    return () => { void radio.stop(); };
  }, [radio, v]);
  // In the app the WebView's permission check never says "granted": use Android's answer.
  const [locAsked, setLocAsked] = useState<Perm | null>(null);
  const loc: Perm = locAsked ?? (IS_APP && sms ? (sms.location === "granted" ? "ok" : locPerm) : locPerm);
  function askLocation() {
    navigator.geolocation.getCurrentPosition(
      () => { setLocAsked("ok"); refreshSms(); },
      (e) => { if (e.code === e.PERMISSION_DENIED) setLocAsked("bad"); refreshSms(); },
      { enableHighAccuracy: true, timeout: 20000 },
    );
  }
  const [nPhones, setNPhones] = useState(() => loadContacts().filter((c) => c.phone).length);
  useEffect(() => { if (running) return; const id = setInterval(() => setNPhones(loadContacts().filter((c) => c.phone).length), 2000); return () => clearInterval(id); }, [running]);
  const countContacts = () => { const all = loadContacts(); return { confirmed: all.filter((c) => c.confirmed).length, total: all.length }; };
  const [nc, setNc] = useState(countContacts);
  useEffect(() => { if (running) return; const id = setInterval(() => setNc((p) => { const n = countContacts(); return n.confirmed === p.confirmed && n.total === p.total ? p : n; }), 2000); return () => clearInterval(id); }, [running]);
  const nContacts = nc.confirmed;

  useEffect(() => {
    if (!running) return;
    const id = setInterval(() => motion.current && setMstats(motion.current.stats()), 1000);
    return () => clearInterval(id);
  }, [running]);

  useEffect(() => { const off = v.subscribe(setS); return () => { off(); v.stop(); stopFns.current.forEach((f) => f()); stopFns.current = []; }; }, [v]);
  // A "could not connect" note is stale once the link is back.
  useEffect(() => { if (s.status === "online") setNote((n) => (n?.key === "drive.noteConnect" || n?.key === "drive.noteNoSignal" ? null : n)); }, [s.status]);
  useEffect(() => { v.onWarn = (w) => void speakWarning(w.hazard.type, w.bucket, langRef.current); }, [v]);
  // Switching language mid-drive: fetch that language's clips too.
  useEffect(() => { if (running) preloadClips(lang, DISTANCE_BUCKETS); }, [lang, running]);

  // Countdown after a confirmed crash: family is contacted only if not cancelled.
  useEffect(() => {
    if (countdown == null) return;
    if (countdown <= 0) {
      setCountdown(null);
      const all = loadContacts();
      const ids = all.filter((c) => c.confirmed).map((c) => c.id);
      const phones = IS_APP ? all.flatMap((c) => (c.phone ? [c.phone] : [])) : [];
      if (!ids.length && !phones.length) { setNote({ key: "drive.noteNoContacts" }); return; }
      const c = crash.current;
      const at = c?.at ?? Date.now();
      // Email escalation through AWS (needs data); runs alongside the SMS as the backup.
      const emailed = ids.length > 0 && v.sendEvent("SOS", { contacts: ids, name: loadName(), detectedAt: at, simulated: c?.simulated });
      if (!phones.length) { setNote(emailed ? { key: "drive.noteAlerting", vars: { n: ids.length } } : { key: "drive.noteOfflineSos" }); return; }
      // SMS from this phone's own SIM: Messages opens with the alert and every contact's number
      // filled in, one tap on Send. Works with no data.
      const me = v.state.me;
      const text = composeSms({ name: loadName(), lat: me?.lat, lon: me?.lon, detectedAt: at, simulated: c?.simulated });
      void composeSmsApp(phones, text).then(
        (r) => setNote({ key: emailed ? "drive.noteSmsOpenedEmail" : "drive.noteSmsOpened", vars: { n: r.total } }),
        () => setNote({ key: emailed ? "drive.noteSmsFailedEmail" : "drive.noteSmsFailed" }),
      );
      return;
    }
    const id = setTimeout(() => setCountdown((c) => (c == null ? null : c - 1)), 1000);
    return () => clearTimeout(id);
  }, [countdown, v]);

  /** This phone's crash, for the phones behind it with no signal. */
  function broadcastCrash(at: number, simulated: boolean) {
    const me = v.state.me;
    if (!IS_APP || !me) return;
    const p: RadioPacket = { key: v.radioKey(), type: "CRASH", hops: 0, simulated, lat: me.lat, lon: me.lon, heading: me.heading, detectedAt: at };
    radio.setOwnKey(p.key);
    void radio.broadcastOwn(p);
  }

  function handle(ev: MotionEvent) {
    switch (ev.type) {
      // An impact spike alone stays on this phone (a dropped phone or a pothole warns no one).
      // Only a confirmed crash reaches the cars behind, stamped with the time of the impact.
      case "CRASH_SUSPECTED": case "CRASH_REJECTED": break;
      case "CRASH_CONFIRMED": v.sendEvent("CRASH_CONFIRMED", { detectedAt: ev.spikeAt }); broadcastCrash(ev.spikeAt, false); crash.current = { at: ev.spikeAt, simulated: false }; setCountdown(COUNTDOWN_S); break;
      case "HARD_BRAKE": v.sendEvent("HARD_BRAKE", { detectedAt: ev.t }); break;
      case "STOPPED": v.sendEvent("STOPPED"); break;
      case "MOVING": v.sendEvent("MOVING"); void radio.stopOwn(); break;
    }
  }

  async function start() {
    unlockAudio();
    preloadClips(langRef.current, DISTANCE_BUCKETS);
    const det = new MotionDetector();
    detector.current = det;
    beginMotion(); // must start inside the tap: iOS only prompts then
    setRunning(true);
    const role = demoRef.current;
    if (role !== "off") {
      // Demo road: simulated positions, so no stop/start events from them reach AWS.
      stopFns.current.push(watchDemoRoad(role, (f) => { setFix(f); v.setPosition(f); }));
    } else {
      stopFns.current.push(watchGps((f) => { setFix(f); v.setPosition(f); det.pushGps(f.t, f.speedKmh).forEach(handle); },
        (e) => setNote({ key: "drive.noteLocation", vars: { e } })));
    }
    if (IS_APP) void radio.start();
    const tick = setInterval(() => det.tick(Date.now()).forEach(handle), 1000);
    stopFns.current.push(() => clearInterval(tick));
    stopFns.current.push(await keepAwake());
    // In the app with no signal, the Bluetooth relay still carries warnings both ways.
    await v.start().catch((e: Error) => setNote(IS_APP ? { key: "drive.noteNoSignal" } : { key: "drive.noteConnect", vars: { e: e.message } }));
  }

  function beginMotion() {
    motion.current?.stop();
    const m = startMotion((at, mag) => detector.current?.pushAccel(at, mag).forEach(handle));
    motion.current = m;
    stopFns.current.push(() => m.stop());
    void m.ready.then(() => setMstats(m.stats()));
  }

  function simulateCrash() {
    const at = Date.now();
    crash.current = { at, simulated: true };
    v.sendEvent("CRASH_CONFIRMED", { simulated: true, detectedAt: at });
    broadcastCrash(at, true);
    setCountdown(COUNTDOWN_S);
  }

  function endDrive() {
    v.stop();
    void radio.stop();
    stopFns.current.forEach((f) => f()); stopFns.current = [];
    motion.current = null; setMstats(null); setFix(null); setNote(null); setRunning(false);
    requestAnimationFrame(() => { resetZoom(); scrollTo(0, 0); }); // back to the top of the setup screen, at normal size
  }

  if (!running) {
    type Row = { icon: typeof Volume2; label: Key; hint: string; ok: boolean | null; action?: { label: Key; run: () => void } };
    const rows: Row[] = [
      { icon: Volume2, label: "drive.chkSound", hint: t("drive.chkSoundHint"), ok: null },
      { icon: MapPin, label: "drive.chkLocation", hint: t(loc === "ok" ? "drive.chkLocationOk" : loc === "bad" ? (IS_APP ? "drive.chkLocationBadApp" : "drive.chkLocationBad") : "drive.chkLocationAsk"), ok: loc === "ok" ? true : loc === "bad" ? false : null,
        action: loc === "ask" ? { label: "drive.allow", run: askLocation } : undefined },
      { icon: Activity, label: "drive.chkMotion", hint: t("drive.chkMotionHint"), ok: null },
    ];
    if (IS_APP && sms) {
      const noSim = !sms.telephony || !sms.simReady;
      rows.push({
        icon: MessageSquareText, label: "drive.chkSms",
        hint: t(noSim ? "drive.chkSmsNoSim" : nPhones ? "drive.chkSmsOk" : "drive.chkSmsNoNumbers", { n: nPhones }),
        ok: noSim ? false : nPhones > 0 ? true : null,
      });
    }
    if (IS_APP && rs) {
      const off = !rs.supported ? "no" : rs.permission !== "granted" ? (rs.permission === "denied" ? "denied" : "ask") : !rs.enabled ? "off" : "ok";
      rows.push({
        icon: Bluetooth, label: "drive.chkRadio",
        hint: t(off === "no" ? "drive.chkRadioNo" : off === "denied" ? "drive.chkRadioDenied" : off === "ask" ? "drive.chkRadioAsk" : off === "off" ? "drive.chkRadioOff" : "drive.chkRadioOk"),
        ok: off === "ok" ? true : off === "no" || off === "denied" ? false : null,
        action: off === "ask" || off === "denied" ? { label: "drive.allow", run: () => { void requestRadio().then(refreshRadio); } }
          : off === "off" ? { label: "drive.turnOn", run: () => { void enableBluetooth().then(() => setTimeout(refreshRadio, 1500)); } } : undefined,
      });
    }
    rows.push({ icon: Users, label: "drive.chkContacts", hint: nContacts ? t("drive.chkContactsN", { n: nContacts }) : nc.total ? t("drive.chkContactsWaiting", { n: nc.total }) : t("drive.chkContactsNone"), ok: nContacts ? true : null });
    return (
      <section className="drive-setup">
        <div className="container setup-grid">
          <div className="setup-main">
            <p className="kicker">{t("drive.title")}</p>
            <h1 className="h2">{t("drive.headline")}</h1>
            <p className="body-lg setup-lead">{t("drive.intro")}</p>
            {update && (
              <p className="app-update" role="status">
                <span>{t("app.update", { v: update.version })}</span>
                <a href={`${SITE_URL}/#/download`} target="_blank" rel="noreferrer"><Download size={16} />{t("app.updateCta")}</a>
              </p>
            )}
            {ON_ANDROID_WEB && (
              <p className="get-app">
                <span>{t("drive.getApp")}</span>
                <a href="#/download"><Download size={16} />{t("drive.getAppCta")}</a>
              </p>
            )}
            <div className="checklist-card">
              <p className="check-title">{t("drive.checkTitle")}</p>
              <ul>
                {rows.map(({ icon: I, label, hint, ok, action }) => (
                  <li key={label}>
                    <span className="check-icon"><I size={18} strokeWidth={1.9} /></span>
                    <span className="check-text"><b>{t(label)}</b><span>{hint}</span></span>
                    {action
                      ? <button className="btn btn-light btn-sm check-act" onClick={action.run}>{t(action.label)}</button>
                      : <span className={`chip ${ok === true ? "chip-ok" : ok === false ? "chip-bad" : "chip-idle"}`}>{ok === true ? t("drive.ready") : ok === false ? t("drive.check") : "—"}</span>}
                  </li>
                ))}
              </ul>
            </div>
            {IS_APP && (
              <div className="demo-road">
                <p className="demo-road-title"><RouteIcon size={16} /><b>{t("drive.demoRoad")}</b></p>
                <div className="seg" role="radiogroup" aria-label={t("drive.demoRoad")}>
                  {(["off", "ahead", "behind"] as const).map((r) => (
                    <button key={r} role="radio" aria-checked={demo === r} className={demo === r ? "is-on" : ""}
                      onClick={() => { setDemo(r); saveDemoRole(r); }}>{t(r === "off" ? "drive.demoOff" : r === "ahead" ? "drive.demoAhead" : "drive.demoBehind")}</button>
                  ))}
                </div>
                <p className="fine">{t("drive.demoRoadHint")}</p>
              </div>
            )}
            <button className="btn btn-primary btn-xl start-btn" onClick={start}>{t("drive.start")}</button>
            <p className="fine">{t("drive.privacy")}</p>
            <p className="fine">{t("drive.disclaimer")}</p>
            {IS_APP && <p className="fine app-ver num">{t("app.version", { v: APP_VERSION })}</p>}
          </div>
          <aside className="setup-side"><Contacts cfg={cfg} /></aside>
        </div>
      </section>
    );
  }

  const w = s.active;
  const help = mstats && mstats.status !== "live" ? motionHelp(mstats.status) : null;
  const level = w ? (w.hazard.type === "CRASH" ? "is-crash" : "is-warn") : "is-clear";
  // where the hazard sits on the 2 km "radar"
  const radarPct = w ? Math.min(100, (w.bucket / 2000) * 100) : null;
  const issue = help ? { text: t(help), retry: true } : note ? { text: t(note.key, note.vars), retry: false } : null;
  return (
    <section className={`road ${level}`}>
      <div className="road-head">
        <Wordmark size={24} />
        <span className="rchip"><LinkDot s={s.status} />{t(`link.${s.status}`)}</span>
      </div>
      <div className="road-chips">
        <span className="rchip num"><Gauge size={14} />{fix ? t("drive.speed", { n: Math.round(fix.speedKmh) }) : t("drive.gpsWaiting")}</span>
        {fix && <span className="rchip num"><Crosshair size={14} />{t("drive.accuracy", { n: Math.round(fix.accuracyM) })}</span>}
        <span className={`rchip ${mstats?.status === "live" ? "rchip-ok" : mstats ? "rchip-bad" : ""}`}><Activity size={14} />
          {mstats == null ? t("drive.motionChecking") : mstats.status === "live" ? t("drive.motionOn", { hz: mstats.hz, g: mstats.peakG.toFixed(2) }) : t("drive.motionOff")}
        </span>
        {s.lastLatencyMs != null && <span className="rchip num">{t("drive.relay", { n: s.lastLatencyMs })}</span>}
        {IS_APP && <span className={`rchip ${ra.listening ? "rchip-ok" : ""}`}><Bluetooth size={14} />{t(ra.broadcasting ? "drive.radioBroadcasting" : ra.listening ? "drive.radioOn" : "drive.radioOff")}</span>}
      </div>

      <div className="road-main">
        <div className="road-status" role="status" aria-live="assertive">
          {w ? <>
            <div className="road-what">{t(hazardKey(w.hazard.type))}</div>
            <div className="road-dist num">{dist(w.bucket)}</div>
            <div className="road-act">{t("warn.ahead")}</div>
            {w.hazard.via === "radio" && <div className="road-via"><Bluetooth size={16} />{t((w.hazard.hops ?? 0) > 0 ? "drive.viaRadioHops" : "drive.viaRadio", { n: (w.hazard.hops ?? 0) + 1 })}</div>}
          </> : <>
            <div className="road-ok-ring" aria-hidden="true"><i /><i /><i /></div>
            <div className="road-what">{t("warn.clear")}</div>
            <div className="road-act">{t("drive.scanning")}</div>
          </>}
          {w?.hazard.simulated && <div className="tag">{t("tag.simulated")}</div>}
          {demo !== "off" && <div className="tag">{t("tag.demoRoad")}</div>}
        </div>
        <div className="radar" aria-hidden="true">
          <span className="radar-km">2 km</span>
          <div className="radar-track">
            {radarPct != null && <span className="radar-hazard" style={{ bottom: `${radarPct}%` }} />}
            <span className="radar-you" />
          </div>
          <span className="radar-km">{t("drive.you")}</span>
        </div>
      </div>

      {issue && (
        <button className="road-alert" onClick={() => setSheet(true)}>
          <TriangleAlert size={18} /><span>{issue.text}</span><ChevronRight size={18} />
        </button>
      )}

      <div className="road-bar">
        <a className="btn btn-danger btn-lg" href="tel:112"><Phone size={18} />{t("drive.call112")}</a>
        <button className="btn btn-on-dark btn-lg" onClick={simulateCrash} disabled={!fix || (s.status !== "online" && !IS_APP)}><Siren size={18} />{t("drive.demoCrash")}</button>
        <button className="btn btn-on-dark btn-lg btn-icon" onClick={endDrive} aria-label={t("drive.stop")} title={t("drive.stop")}><Power size={18} /></button>
      </div>

      {sheet && issue && (
        <div className="road-sheet" role="dialog" aria-modal="true" onClick={() => setSheet(false)}>
          <div className="road-sheet-card" onClick={(e) => e.stopPropagation()}>
            <p>{issue.text}</p>
            <div className="road-sheet-row">
              {issue.retry && <button className="btn btn-light" onClick={() => { setSheet(false); setMstats(null); beginMotion(); }}>{t("drive.motionRetry")}</button>}
              <button className="btn btn-on-dark" onClick={() => setSheet(false)}>{t("drive.close")}</button>
            </div>
          </div>
        </div>
      )}

      {countdown != null && (
        <div className="countdown" role="alertdialog" aria-labelledby="cd-title">
          <h2 id="cd-title">{t("drive.countdownTitle")}</h2>
          <p>{t("drive.countdownBody")}</p>
          <div className="cd-ring">
            <svg viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="90" className="cd-bg" /><circle cx="100" cy="100" r="90" className="cd-fg" pathLength={1} style={{ strokeDashoffset: 1 - countdown / COUNTDOWN_S }} /></svg>
            <span className="count num" aria-live="assertive">{countdown}</span>
          </div>
          <button className="btn btn-light btn-xl ok-btn" autoFocus onClick={() => { setCountdown(null); setNote({ key: "drive.noteGlad" }); }}>{t("drive.ok")}</button>
          <div className="countdown-row">
            <button className="btn btn-on-dark" onClick={() => { setCountdown(null); v.sendEvent("CANCELLED"); void radio.stopOwn(); setNote({ key: "drive.noteFalseAlarm" }); }}>{t("drive.falseAlarm")}</button>
            <a className="btn btn-danger" href="tel:112"><Phone size={16} />{t("drive.call112")}</a>
          </div>
        </div>
      )}
    </section>
  );
}
