// The demo video. Set VIDEO_URL in src/site.ts; until then a "coming soon" frame shows.
// Loads nothing from YouTube until the visitor presses play (thumbnail only, then the player).
import { useState } from "react";
import { Play } from "lucide-react";
import { useLang } from "../i18n";
import { VIDEO_URL, youTubeId } from "../site";

export function Video() {
  const { t } = useLang();
  const id = youTubeId(VIDEO_URL);
  const [playing, setPlaying] = useState(false);
  return (
    <section className="sec container" id="video">
      <header className="sec-head sec-head-center reveal">
        <p className="kicker">{t("video.kicker")}</p>
        <h2 className="h2">{t("video.title")}</h2>
      </header>
      <div className="video reveal">
        {id && playing ? (
          <iframe
            src={`https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&modestbranding=1`}
            title={t("video.title")}
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
          />
        ) : id ? (
          <button className="video-poster" onClick={() => setPlaying(true)} aria-label={t("video.play")}>
            <img src={`https://i.ytimg.com/vi/${id}/maxresdefault.jpg`} alt="" loading="lazy" />
            <span className="video-play"><Play size={30} fill="currentColor" /></span>
          </button>
        ) : (
          <div className="video-soon">
            <div className="video-fog" aria-hidden="true" />
            <span className="video-play is-idle" aria-hidden="true"><Play size={30} fill="currentColor" /></span>
            <p className="video-soon-t">{t("video.soon")}</p>
            <p className="video-soon-s">{t("video.soonSub")}</p>
          </div>
        )}
      </div>
    </section>
  );
}
