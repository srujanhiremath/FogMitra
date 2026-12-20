// Download page for the Android app (APK). Everything about the file (version, size,
// checksum) is read live from /download/latest.json, written by scripts/publish-apk.mjs,
// so the page always describes the file that is actually there.
import { useEffect, useState } from "react";
import { Download as DownloadIcon, Check, Copy, ShieldCheck, RefreshCw, Trash2, Smartphone, MapPin, ChevronDown } from "lucide-react";
import { useLang } from "../i18n";
import { Hl } from "../ui/Hl";
import { fetchLatest, type LatestApk } from "../native";

export function Download() {
  const { t } = useLang();
  const [apk, setApk] = useState<LatestApk | null | undefined>(undefined);
  const [qr, setQr] = useState("");
  const [copied, setCopied] = useState(false);

  useEffect(() => { document.title = `${t("dl.kicker")} · FogMitra`; return () => { document.title = "FogMitra: A friend in the fog, warning the cars behind a crash"; }; }, [t]);
  useEffect(() => { void fetchLatest().then(setApk); }, []);
  useEffect(() => {
    let live = true;
    void import("qrcode").then((q) => q.toString(`${location.origin}/#/download`, { type: "svg", margin: 0, errorCorrectionLevel: "M", color: { dark: "#111214", light: "#ffffff" } }))
      .then((svg) => { if (live) setQr(svg); }, () => {});
    return () => { live = false; };
  }, []);

  const copy = () => {
    if (!apk) return;
    void navigator.clipboard?.writeText(apk.sha256).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1800); });
  };

  return (
    <section className="dl">
      <div className="container">
        <div className="dl-head">
          <p className="kicker">{t("dl.kicker")}</p>
          <h1 className="h2 h2-xl dl-title"><Hl text={t("dl.title")} /></h1>
          <p className="body-lg dl-sub">{t("dl.sub")}</p>
        </div>

        <div className="dl-row">
          <div className="dl-card" aria-live="polite">
            {apk === undefined && <p className="dl-wait">{t("dl.loading")}</p>}
            {apk === null && <p className="dl-wait">{t("dl.none")}</p>}
            {apk && <>
              <a className="btn btn-primary btn-xl dl-btn" href={`/download/${apk.file}`} download={apk.file}>
                <DownloadIcon size={22} />{t("dl.button")}
              </a>
              <ul className="dl-meta">
                <li className="num"><b>{t("dl.version", { v: apk.version })}</b></li>
                <li className="num">{t("dl.size", { n: (apk.bytes / 1048576).toFixed(1) })}</li>
                <li>{t("dl.needs")}</li>
              </ul>
              <details className="dl-sha">
                <summary><ShieldCheck size={15} />{t("dl.checksum")}<ChevronDown size={15} className="dl-sha-chev" /></summary>
                <div className="dl-sha-body">
                  <code>{apk.sha256}</code>
                  <button className="dl-copy" onClick={copy}>{copied ? <Check size={14} /> : <Copy size={14} />}{t(copied ? "dl.copied" : "dl.copy")}</button>
                </div>
              </details>
            </>}
          </div>
          <div className="dl-qr">
            <div className="dl-qr-img" aria-hidden="true" dangerouslySetInnerHTML={{ __html: qr }} />
            <p>{t("dl.qr")}</p>
          </div>
        </div>
      </div>

      <div className="container">
        <h2 className="dl-h3">{t("dl.stepsTitle")}</h2>
        <ol className="dl-steps">
          {(["dl.s1", "dl.s2", "dl.s3", "dl.s4"] as const).map((k, i) => (
            <li key={k}><span className="dl-n num">{i + 1}</span><p><Hl text={t(k)} /></p></li>
          ))}
        </ol>
        <div className="dl-more">
          <div><MapPin size={18} /><b>{t("dl.permsTitle")}</b><p><Hl text={t("dl.perms")} /></p></div>
          <div><RefreshCw size={18} /><b>{t("dl.updateTitle")}</b><p>{t("dl.updateBody")}</p></div>
          <div><Trash2 size={18} /><b>{t("dl.uninstallTitle")}</b><p><Hl text={t("dl.uninstallBody")} /></p></div>
          <div><Smartphone size={18} /><b>iPhone</b><p>{t("dl.iphone")}</p></div>
        </div>
        <p className="fine dl-fine">{t("dl.fine")}</p>
      </div>
    </section>
  );
}
