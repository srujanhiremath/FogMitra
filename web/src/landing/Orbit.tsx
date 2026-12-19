// "Runs on AWS": eleven services orbit the FogMitra mark on a tilted ring.
// Items in front are larger and sharper; items behind fade back. Pauses off screen
// and on hover; static for "reduced motion".
import { useEffect, useRef } from "react";
import { Radio, Cpu, Database, Workflow, AudioLines, Map, KeyRound, Mail, Link2, HardDrive, ShieldCheck } from "lucide-react";
import { Mark } from "../ui/Logo";
import { useLang } from "../i18n";

const SERVICES = [
  [Radio, "AWS IoT Core"], [Cpu, "AWS Lambda"], [Database, "Amazon DynamoDB"], [Workflow, "AWS Step Functions"], [AudioLines, "Amazon Polly"],
  [Map, "Amazon Location"], [KeyRound, "Amazon Cognito"], [Mail, "Amazon SNS"], [Link2, "API Gateway"], [HardDrive, "Amazon S3"], [ShieldCheck, "AWS KMS"],
] as const;

export function Orbit() {
  const { t } = useLang();
  const wrap = useRef<HTMLDivElement>(null);
  const items = useRef<Array<HTMLDivElement | null>>([]);

  useEffect(() => {
    const el = wrap.current!;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let a = 0, raf = 0, last = performance.now(), visible = false, hover = false;
    const place = () => {
      const w = el.clientWidth, h = el.clientHeight;
      // phones: no ring, the services sit as a wrapped list under the title (CSS)
      if (w < 640) { items.current.forEach((n) => n?.removeAttribute("style")); return; }
      const rx = Math.max(110, Math.min(w / 2 - 110, 540)), ry = w < 900 ? 135 : 160;
      void h;
      el.style.setProperty("--rx", rx + "px"); el.style.setProperty("--ry", ry + "px");
      items.current.forEach((n, i) => {
        if (!n) return;
        const th = a + (i / SERVICES.length) * Math.PI * 2;
        const x = Math.cos(th) * rx, y = Math.sin(th) * ry;
        const depth = (Math.sin(th) + 1) / 2; // 0 back … 1 front
        n.style.transform = `translate(-50%, -50%) translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${(0.72 + depth * 0.38).toFixed(3)})`;
        n.style.opacity = (0.28 + depth * 0.72).toFixed(3);
        n.style.zIndex = String(Math.round(depth * 100));
        n.style.filter = depth < 0.35 ? `blur(${((0.35 - depth) * 4).toFixed(2)}px)` : "none";
      });
    };
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      if (!visible || reduce) return;
      a += dt * (hover ? 0.04 : 0.16);
      place();
    };
    const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; });
    io.observe(el);
    const on = () => { hover = true; }, off = () => { hover = false; };
    el.addEventListener("pointerenter", on); el.addEventListener("pointerleave", off);
    place();
    raf = requestAnimationFrame(tick);
    addEventListener("resize", place);
    return () => { cancelAnimationFrame(raf); io.disconnect(); removeEventListener("resize", place); el.removeEventListener("pointerenter", on); el.removeEventListener("pointerleave", off); };
  }, []);

  return (
    <section className="orbit-sec" aria-label={t("aws.label")}>
      <div className="orbit" ref={wrap}>
        <div className="orbit-ring" aria-hidden="true" />
        <div className="orbit-core">
          <Mark size={56} />
          <p className="orbit-title">{t("aws.title")}</p>
          <p className="orbit-sub">{t("aws.sub")}</p>
        </div>
        {SERVICES.map(([I, name], i) => (
          <div className="orbit-item" key={name} ref={(n) => { items.current[i] = n; }}>
            <I size={16} strokeWidth={2} /><span>{name}</span>
          </div>
        ))}
      </div>
    </section>
  );
}
