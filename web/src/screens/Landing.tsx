import { useEffect, useRef, type ReactNode } from "react";
import { ArrowRight, ArrowUp, Code, Plus, Play, Smartphone, Radio, Cpu, Database, Workflow, Mail, Link2, AudioLines, Map, HardDrive, KeyRound, Car, ShieldCheck } from "lucide-react";
import { Hero } from "../hero/Hero";
import { useLang, type Key } from "../i18n";
import { Mark, Wordmark } from "../ui/Logo";
import { goSection } from "../ui/nav";
import { Hl } from "../ui/Hl";
import { Magnetic } from "../ui/Magnetic";
import { AccelTrace, Anonymous, Countdown, Voice, WhoIsBehind } from "../landing/visuals";
import { Orbit } from "../landing/Orbit";
import { IsoSecond, IsoSight, IsoStop, IsoDuel } from "../landing/Iso";
import { Proof } from "../landing/Proof";
import { Roadmap } from "../landing/Roadmap";
import { Video } from "../landing/Video";
import { REPO_URL as REPO } from "../site";

/** Fade sections up as they enter the viewport (once). */
function useReveal() {
  useEffect(() => {
    const els = document.querySelectorAll<HTMLElement>(".reveal");
    const io = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -10% 0px" });
    els.forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
}

function SectionHead({ kicker, title, children }: { kicker: Key; title: Key; children?: ReactNode }) {
  const { t } = useLang();
  return (
    <header className="sec-head reveal">
      <p className="kicker">{t(kicker)}</p>
      <h2 className="h2"><Hl text={t(title)} /></h2>
      {children}
    </header>
  );
}

export function Landing() {
  const { t } = useLang();
  useReveal();
  return (
    <>
      <Hero />

      <Orbit />

      {/* Problem */}
      <section className="sec container" id="problem">
        <div className="problem-head reveal">
          <div>
            <p className="kicker">{t("prob.kicker")}</p>
            <h2 className="h2 h2-xl"><Hl text={t("prob.title")} /></h2>
          </div>
          <p className="problem-lead"><Hl text={t("prob.body")} /></p>
        </div>
        <div className="problem-cards reveal">
          {([[1, IsoSecond], [2, IsoStop], [3, IsoSight]] as const).map(([i, Viz]) => (
            <article key={i} className={`pcard pcard-${i}`}>
              <Viz />
              <div className="pcard-copy">
                <div className="pcard-v num">{t(`prob.n${i}`)}</div>
                <p><Hl text={t(`prob.l${i}`)} tone={i === 3 ? "stop" : "go"} /></p>
              </div>
            </article>
          ))}
        </div>
        <div className="reveal"><IsoDuel /></div>
        <p className="fine prob-foot">{t("prob.foot")}</p>
      </section>

      {/* Two endings */}
      <section className="sec sec-soft" id="difference">
        <div className="container">
          <SectionHead kicker="tl.kicker" title="tl.title" />
          <div className="endings reveal" role="table">
            <div className="end-row end-head" role="row">
              <span role="columnheader" />
              <span role="columnheader" className="end-without">{t("tl.without")}</span>
              <span role="columnheader" className="end-with"><Mark size={20} />{t("tl.with")}</span>
            </div>
            {([1, 2, 3, 4, 5] as const).map((i) => (
              <div className="end-row" role="row" key={i}>
                <span role="cell" className="end-time num">{t(`tl.t${i}`)}</span>
                <span role="cell" className="end-without"><Hl text={t(`tl.w${i}`)} tone="stop" /></span>
                <span role="cell" className="end-with"><Hl text={t(`tl.f${i}`)} /></span>
              </div>
            ))}
          </div>
        </div>
      </section>

      <Video />

      {/* How it works: bento */}
      <section className="sec container" id="how">
        <SectionHead kicker="how.kicker" title="how.title" />
        <div className="bento reveal">
          <Cell n={1} cls="cell-a" viz={<AccelTrace />} />
          <Cell n={2} cls="cell-b" viz={<WhoIsBehind />} />
          <Cell n={3} viz={<Voice />} />
          <Cell n={4} viz={<Countdown />} />
          <Cell n={5} viz={<Anonymous />} />
        </div>
      </section>

      <Proof />

      {/* Architecture */}
      <section className="sec container" id="arch">
        <SectionHead kicker="arch.kicker" title="arch.title"><p className="body-lg muted">{t("arch.body")}</p></SectionHead>
        <div className="arch reveal">
          <ArchRow label="arch.row1" nodes={[
            [Smartphone, t("arch.phone"), "arch.phone.j"],
            [KeyRound, "Cognito", "arch.cognito.j"],
            [Radio, "IoT Core", "arch.iot.j"],
            [Cpu, "Lambda", "arch.lambda.j"],
            [Database, "DynamoDB", "arch.ddb.j"],
            [Car, t("arch.behind"), "arch.behind.j"],
          ]} live time="< 1 s" />
          <ArchRow label="arch.row2" nodes={[
            [Smartphone, t("arch.phone"), "arch.phone.j"],
            [Radio, "IoT Core", "arch.iot.j"],
            [Workflow, "Step Functions", "arch.sfn.j"],
            [Mail, "SNS", "arch.sns.j"],
            [Link2, "API Gateway", "arch.apigw.j"],
          ]} time="90 s" />
          <ArchRow label="arch.row3" plain nodes={[
            [AudioLines, "Polly", "arch.polly.j"],
            [Map, "Amazon Location", "arch.loc.j"],
            [HardDrive, "S3", "arch.s3.j"],
            [ShieldCheck, "KMS", "arch.kms.j"],
          ]} />
        </div>
      </section>

      <Roadmap />

      {/* FAQ */}
      <section className="sec container faq-wrap" id="faq">
        <SectionHead kicker="faq.kicker" title="faq.title" />
        <div className="faq reveal">
          {([1, 2, 3, 4, 5, 6] as const).map((i) => (
            <details key={i}>
              <summary>{t(`faq.q${i}`)}<Plus size={18} aria-hidden="true" /></summary>
              <p>{t(`faq.a${i}`)}</p>
            </details>
          ))}
        </div>
      </section>

      {/* Final CTA */}
      <section className="container cta-wrap">
        <div className="cta-band reveal">
          <div className="cta-fog" aria-hidden="true"><i /><i /><i /></div>
          <div className="cta-mark"><Mark size={88} /></div>
          <h2 className="cta-title"><Hl text={t("cta.title")} /></h2>
          <p className="cta-sub"><Hl text={t("cta.sub")} /></p>
          <div className="cta-row">
            <Magnetic><a className="btn btn-primary btn-lg btn-magic" href="#/try"><span>{t("hero.ctaTry")}</span><ArrowRight size={18} /></a></Magnetic>
            <Magnetic><a className="btn btn-glass btn-lg btn-shine" href="#/drive"><span>{t("hero.ctaDrive")}</span></a></Magnetic>
          </div>
        </div>
      </section>

      <footer className="footer">
        <div className="container">
          <div className="foot-top">
            <div className="foot-brand">
              <a href="#/" className="brand"><Wordmark size={34} /></a>
              <p className="foot-tag"><Hl text={t("foot.tag")} /></p>
              <span className="foot-status"><i />{t("foot.status")}</span>
            </div>
            <nav aria-label={t("foot.product")}>
              <h4>{t("foot.product")}</h4>
              <a href="#/try">{t("nav.try")}</a>
              <a href="#/drive">{t("nav.drive")}</a>
              <a href="#/download">{t("nav.app")}</a>
              <a href="#/" onClick={(e) => { e.preventDefault(); goSection("how"); }}>{t("nav.how")}</a>
              <a href="#/" onClick={(e) => { e.preventDefault(); goSection("roadmap"); }}>{t("nav.roadmap")}</a>
            </nav>
            <nav aria-label={t("foot.project")}>
              <h4>{t("foot.project")}</h4>
              <a href="#/" onClick={(e) => { e.preventDefault(); goSection("video"); }}><Play size={15} /> {t("foot.video")}</a>
              <a href={REPO} target="_blank" rel="noreferrer"><Code size={15} /> {t("foot.source")}</a>
              <span className="muted">{t("foot.event")}</span>
            </nav>
            <button className="foot-up" onClick={() => scrollTo({ top: 0, behavior: "smooth" })}><ArrowUp size={16} />{t("foot.top")}</button>
          </div>
          <div className="foot-giant" aria-hidden="true">Fog<span>Mitra</span></div>
          <div className="foot-base">
            <p>{t("foot.disclaimer")}</p>
            <p>{t("foot.credits")}</p>
          </div>
        </div>
      </footer>
    </>
  );
}

type Icon = typeof Smartphone;
function ArchRow({ label, nodes, live, plain, time }: { label: Key; nodes: Array<[Icon, string, Key]>; live?: boolean; plain?: boolean; time?: string }) {
  const { t } = useLang();
  return (
    <div className={`arch-row ${plain ? "arch-plain" : ""} ${live ? "arch-live" : ""}`}>
      <div className="arch-head">
        <p className="arch-label">{t(label).split(" · ")[0]}</p>
        {time && <span className="arch-time num">{time}</span>}
      </div>
      <div className="arch-nodes" style={{ ["--n" as string]: nodes.length }}>
        {!plain && <i className="arch-packet" aria-hidden="true" />}
        {nodes.map(([I, name, job], i) => (
          <div className="arch-node" key={i} style={{ ["--i" as string]: i }}>
            <span className="arch-icon"><I size={18} strokeWidth={1.8} /></span>
            <b>{name}</b>
            <span>{t(job)}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

function Cell({ n, cls = "", viz }: { n: 1 | 2 | 3 | 4 | 5; cls?: string; viz: ReactNode }) {
  const { t } = useLang();
  return (
    <article className={`cell ${cls}`} onPointerMove={(e) => { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.setProperty("--x", `${e.clientX - r.left}px`); e.currentTarget.style.setProperty("--y", `${e.clientY - r.top}px`); }}>
      {viz}
      <div className="cell-copy">
        <span className="cell-n num">0{n}</span>
        <h3><Hl text={t(`how.b${n}.title`)} /></h3>
        <p><Hl text={t(`how.b${n}.body`)} /></p>
      </div>
    </article>
  );
}
