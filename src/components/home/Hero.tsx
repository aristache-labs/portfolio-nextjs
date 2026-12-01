"use client";

import { Fragment, useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { preload } from "react-dom";
import { ArrowRight, ArrowUpRight, Pause, Play } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Magnetic } from "@/components/motion/Magnetic";
import { useReducedMotion } from "@/hooks/useReducedMotion";
import { useAnimationPolicy } from "@/hooks/useAnimationPolicy";
import {
  FOLD_VIEWPORT_QUERY,
  HERO_VIDEO_QUERY,
  PORTRAIT_PHONE_QUERY,
  TOUCH_LANDSCAPE_QUERY,
  useMediaQuery,
} from "@/hooks/useMediaQuery";
import { SocialGlyph } from "./social-icons";
import { SectionEdge } from "./SectionBackdrop";
import { HERO_LANDSCAPE_PIN_QUERY, HERO_PIN_QUERY, HeroScrollMotion } from "./HeroScrollMotion";
const PULL_REFRESH_DELAY_MS = 500;

// Measure before the first paint without waiting for the portrait poster's hydration gate.
const SUMMARY_LINES_SCRIPT = `(() => {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const words = Array.from(document.currentScript.parentElement.querySelectorAll(":scope > p > span"));
  const tops = words.map(word => word.getBoundingClientRect().top);
  let line = 0;
  let top = tops[0];
  words.forEach((word, index) => {
    if (index > 0 && (word.parentElement !== words[index - 1].parentElement || tops[index] > top + 1)) {
      line++;
      top = tops[index];
    }
    word.style.setProperty("--summary-line", String(line));
  });
})()`;

import styles from "./hero-motion.module.css";
import { scrollToSection } from "@/lib/scroll-to-section";
import { subscribeScroll } from "@/lib/scroll-state";
import { HERO_DEFAULTS } from "@/lib/identity";
export type HeroProfile = {
  name: string;
  roles: string[];
  /** Admin-edited; the last word takes the accent. Defaults live in HERO_DEFAULTS. */
  headline?: string;
  summary?: string;
};
const PORTRAIT_POSTER = "/media/hero-portrait.webp";
const PORTRAIT_POSTER_QUERY =
  "(max-width: 767px) and (orientation: portrait) and (max-aspect-ratio: 3/4)";
const FULL_POSTER_SOURCES =
  "/media/hero-960.webp 960w, /media/hero-1280.webp 1280w, /media/hero.webp 1672w";
const FULL_POSTER_SIZES = "max(100vw, 178lvh)";

/**
 * The poster is the LCP element, but a <picture> source is invisible to the preload scanner
 * until the body is parsed, and React only auto-preloads plain <img> tags. Announce exactly the
 * one candidate this screen will use, in the head and at high priority, ahead of small icons.
 */
function preloadPoster() {
  preload(PORTRAIT_POSTER, { as: "image", fetchPriority: "high", media: PORTRAIT_POSTER_QUERY });
  preload("/media/hero.webp", {
    as: "image",
    fetchPriority: "high",
    imageSrcSet: FULL_POSTER_SOURCES,
    imageSizes: FULL_POSTER_SIZES,
    media: `not all and ${PORTRAIT_POSTER_QUERY}`,
  });
}
/** Quiet scroll time before a paused hero video may play again. */
const VIDEO_RESUME_DELAY = 400;
/**
 * On touch devices the hero video's decoder is released once the hero has been out of view this
 * long, and a fresh video is built when it comes back, so the video always plays again. A phone
 * parked on Contact or the footer is no longer holding a hardware decoder for a scene nobody sees.
 */
const VIDEO_RELEASE_DELAY = 1500;

/** Stops playback and drops the sources so the browser can free the decoder and its frames. */
function releaseVideo(node: HTMLVideoElement) {
  node.pause();
  node.removeAttribute("src");
  node.querySelectorAll("source").forEach((source) => source.remove());
  node.load();
}
/** Cover-fit box for the 16:9 hero plate, centered in its size container. */
const PLATE =
  "absolute top-1/2 left-1/2 aspect-video w-[max(100cqw,calc(100cqh*16/9))] -translate-x-1/2 -translate-y-1/2";

function staggerStyle(index: number) {
  return { "--i": index } as CSSProperties;
}

/** Live text reserves the responsive layout; SVG draws the same glyphs over it, letter by letter. */
function HeroNameText({ text, startIndex = 0 }: { text: string; startIndex?: number }) {
  return (
    <span className={`${styles.nameLine}${startIndex > 0 ? ` ${styles.surname}` : ""}`}>
      <span className={styles.nameDraw}>
        {/* CSS-generated, so the page text holds the name once: in the drawn SVG below. */}
        <span className={styles.nameMeasure} data-text={text} />
        <svg className={styles.nameOutline} aria-hidden="true" focusable="false">
          <text x="0" y="0.82em">
            {[...text].map((char, index) => (
              <tspan key={index} style={staggerStyle(startIndex + index)}>
                {char}
              </tspan>
            ))}
          </text>
        </svg>
      </span>
    </span>
  );
}

/**
 * First screen: looping plate on the right, copy on the left, teal vignette.
 * Video and poster live in public/media. Accents stay on the Obsidian ramp.
 */
export function Hero({
  profile,
  heroTagline,
  resumeUrl,
  socials = [],
  transitionToAbout = false,
  showProjects = true,
  showContact = true,
}: {
  profile: HeroProfile;
  heroTagline?: string | null;
  resumeUrl?: string | null;
  socials?: { platform: string; url: string }[];
  transitionToAbout?: boolean;
  showProjects?: boolean;
  showContact?: boolean;
}) {
  preloadPoster();
  const reduce = useReducedMotion();
  const { mode } = useAnimationPolicy();
  const expressive = mode === "expressive";
  const ultraPortrait = useMediaQuery(
    "(min-width: 1105px) and (min-height: 1500px) and (orientation: portrait)",
  );
  const desktopPinned =
    useMediaQuery(HERO_PIN_QUERY) && expressive && transitionToAbout && !ultraPortrait;
  const touchLandscape = useMediaQuery(HERO_LANDSCAPE_PIN_QUERY);
  const portraitPhone = useMediaQuery(PORTRAIT_PHONE_QUERY);
  const touchLandscapeRefresh = useMediaQuery(TOUCH_LANDSCAPE_QUERY);
  const inlineScrollCue = useMediaQuery(
    `${TOUCH_LANDSCAPE_QUERY} and (max-width: 1024px) and (max-height: 500px)`,
  );
  const delayedPullRefresh = portraitPhone || touchLandscapeRefresh;
  const touchScene = (touchLandscape || portraitPhone) && mode !== "static" && transitionToAbout;
  const stopAnchorScroll = useRef<(() => void) | undefined>(undefined);
  useEffect(() => () => stopAnchorScroll.current?.(), []);
  const navigateToSection = (event: MouseEvent<HTMLAnchorElement>, id: string) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
      return;
    if (!document.getElementById(id)) return;
    event.preventDefault();
    stopAnchorScroll.current?.();
    stopAnchorScroll.current = scrollToSection(id, reduce);
  };
  const cssPortraitMotion =
    portraitPhone &&
    touchScene &&
    typeof CSS !== "undefined" &&
    CSS.supports?.("animation-timeline: scroll()");
  const canPlayVideo = useMediaQuery(HERO_VIDEO_QUERY);
  const foldViewport = useMediaQuery(FOLD_VIEWPORT_QUERY);
  const portraitPoster = useMediaQuery(PORTRAIT_POSTER_QUERY);
  const sectionRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const hero = sectionRef.current;
    if (!hero || !showProjects || !portraitPhone || !touchScene || reduce) return;

    const update = () => {
      const expanded = hero.hasAttribute("data-portrait-cta-expanded");
      const threshold = expanded ? 32 : 64;
      const shouldExpand = window.scrollY >= threshold;
      if (expanded !== shouldExpand) {
        hero.toggleAttribute("data-portrait-cta-expanded", shouldExpand);
      }
    };

    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      window.removeEventListener("scroll", update);
      hero.removeAttribute("data-portrait-cta-expanded");
    };
  }, [portraitPhone, touchScene, reduce, showProjects]);
  useEffect(() => {
    const hero = sectionRef.current;
    if (!delayedPullRefresh || !hero) return;

    let timer: ReturnType<typeof setTimeout> | undefined;
    const update = () => {
      if (window.scrollY > 0) {
        clearTimeout(timer);
        timer = undefined;
        hero.removeAttribute("data-pull-refresh");
      } else if (timer === undefined && !hero.hasAttribute("data-pull-refresh")) {
        timer = setTimeout(() => {
          timer = undefined;
          hero.toggleAttribute("data-pull-refresh", window.scrollY <= 0);
        }, PULL_REFRESH_DELAY_MS);
      }
    };

    update();
    const unsubscribe = subscribeScroll(update);
    return () => {
      unsubscribe();
      clearTimeout(timer);
      hero.removeAttribute("data-pull-refresh");
    };
  }, [delayedPullRefresh]);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(!reduce);
  const playingRef = useRef(playing);
  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);
  const [posterLoaded, setPosterLoaded] = useState<"portrait" | "full" | null>(null);
  const [videoOk, setVideoOk] = useState(true);
  // A new epoch replaces the <video>, which is how a released decoder is rebuilt.
  const [videoEpoch, setVideoEpoch] = useState(0);
  const touchDevice = useMediaQuery("(pointer: coarse)");
  const [posterOk, setPosterOk] = useState(true);

  const showVideo = videoOk && !reduce;
  // Wait for the selected poster before requesting video, including after rotation
  // changes the picture source from the portrait crop to the full frame.
  const mountVideo =
    showVideo &&
    (canPlayVideo || foldViewport) &&
    (posterLoaded === (portraitPoster ? "portrait" : "full") || !posterOk);

  const markPosterLoaded = (node: HTMLImageElement) => {
    setPosterLoaded(node.currentSrc.endsWith(PORTRAIT_POSTER) ? "portrait" : "full");
  };

  // The img may finish loading before hydration attaches onLoad.
  const posterRef = (node: HTMLImageElement | null) => {
    if (node?.complete && node.naturalWidth > 0) markPosterLoaded(node);
  };

  // Pause while scrolled away, resume only if the visitor has not paused it themselves.
  // Resuming waits for scrolling to settle: phones rebuild the video decoder on every
  // play(), and repeated jumps to Contact and back made landscape phones freeze, then crash.
  // On touch devices a long absence also releases the decoder; the return builds a fresh video.
  useEffect(() => {
    const section = sectionRef.current;
    if (!mountVideo || !section) return;
    let visible = false;
    let released = false;
    let resumeTimer: ReturnType<typeof setTimeout> | undefined;
    let releaseTimer: ReturnType<typeof setTimeout> | undefined;
    const scheduleResume = () => {
      clearTimeout(resumeTimer);
      resumeTimer = setTimeout(() => {
        const node = videoRef.current;
        if (visible && playingRef.current && node?.paused) node.play().catch(() => {});
      }, VIDEO_RESUME_DELAY);
    };
    const io = new IntersectionObserver(
      ([entry]) => {
        visible = entry.isIntersecting;
        clearTimeout(releaseTimer);
        if (visible && released) {
          released = false;
          setVideoEpoch((epoch) => epoch + 1);
          return;
        }
        const node = videoRef.current;
        if (!node) return;
        if (visible) scheduleResume();
        else {
          clearTimeout(resumeTimer);
          if (!node.paused) node.pause();
          if (touchDevice) {
            releaseTimer = setTimeout(() => {
              const current = videoRef.current;
              if (!current || visible) return;
              releaseVideo(current);
              released = true;
            }, VIDEO_RELEASE_DELAY);
          }
        }
      },
      { rootMargin: "200px 0px", threshold: 0 },
    );
    const onScroll = () => {
      if (visible && videoRef.current?.paused) scheduleResume();
    };
    io.observe(section);
    const unsubscribe = subscribeScroll(onScroll);
    return () => {
      io.disconnect();
      unsubscribe();
      clearTimeout(resumeTimer);
      clearTimeout(releaseTimer);
    };
  }, [mountVideo, touchDevice]);
  // A page left for Privacy, GDPR or anywhere else can stay alive in the browser's back-forward
  // cache, and WebKit keeps its video decoder and frames with it. Several round trips to the
  // legal pages piled those up until iPhones killed the tab. Letting go of the video as the page
  // is hidden frees them; a page restored from the cache gets a fresh video that plays again.
  useEffect(() => {
    if (!mountVideo) return;
    const release = () => {
      if (videoRef.current) releaseVideo(videoRef.current);
    };
    const restored = (event: PageTransitionEvent) => {
      if (event.persisted) setVideoEpoch((epoch) => epoch + 1);
    };
    window.addEventListener("pagehide", release);
    window.addEventListener("pageshow", restored);
    return () => {
      window.removeEventListener("pagehide", release);
      window.removeEventListener("pageshow", restored);
    };
  }, [mountVideo]);
  const iconSocials = ["github", "linkedin"].flatMap((id) => {
    const match = socials.find((s) => s.platform.toLowerCase() === id && s.url);
    return match ? [match] : [];
  });

  const [firstName, ...remainingName] = profile.name.trim().split(/\s+/);
  const surname = remainingName.join(" ");
  const headlineWords = (profile.headline?.trim() || HERO_DEFAULTS.headline).split(/\s+/);
  const summary = profile.summary?.trim() || HERO_DEFAULTS.summary;

  const toggleVideo = () => {
    const node = videoRef.current;
    if (!node) return;
    if (node.paused) {
      node.play().catch(() => {});
      setPlaying(true);
    } else {
      node.pause();
      setPlaying(false);
    }
  };

  const renderScrollCue = (className: string) => (
    <a
      href="#about"
      onClick={(event) => navigateToSection(event, "about")}
      className={`${styles.sceneControl} ${styles.scrollCue} text-foreground/50 hover:text-foreground flex items-center gap-2 ${className}`}
      aria-label="Scroll to explore About"
    >
      <span className="border-foreground/25 flex h-10 w-6 items-start justify-center rounded-full border p-1.5 [@media(max-height:500px)]:h-6 [@media(max-height:500px)]:w-4 [@media(max-height:500px)]:p-1">
        <span className="animate-scroll-dot h-2 w-1 rounded-full bg-(--brand-bright)" />
      </span>
      <span className="text-xs tracking-wide">Scroll to explore</span>
    </a>
  );

  return (
    <section
      id="hero"
      ref={sectionRef}
      data-cinematic={transitionToAbout || undefined}
      data-touch-scene={touchScene || undefined}
      className={`${styles.hero} relative scroll-mt-24`}
    >
      {mode !== "static" && !reduce && !cssPortraitMotion && (
        <HeroScrollMotion
          section={sectionRef}
          expressive={expressive}
          expandProjects={showProjects}
          variant={desktopPinned ? "desktop" : touchScene ? "touch" : undefined}
        />
      )}
      <div
        className={`${styles.scene} relative flex flex-col overflow-clip md:min-h-[min(100svh,56rem)] md:justify-center max-md:portrait:min-h-[min(100svh,44rem)]`}
      >
        <div
          className="[container-type:size] pointer-events-none absolute inset-0 z-0 overflow-clip"
          aria-hidden
        >
          <div className={`${styles.scrollMedia} absolute inset-0`}>
            {posterOk && (
              <picture className={`${styles.poster} absolute inset-0`}>
                <source media={PORTRAIT_POSTER_QUERY} srcSet={PORTRAIT_POSTER} type="image/webp" />
                {/* Cover-fit depends on height as well as width. Keep enough pixels for tall
                viewports; the portrait source preserves the original full-height detail. */}
                <img
                  ref={posterRef}
                  src="/media/hero.webp"
                  srcSet={FULL_POSTER_SOURCES}
                  sizes={FULL_POSTER_SIZES}
                  alt=""
                  fetchPriority="high"
                  onLoad={(event) => markPosterLoaded(event.currentTarget)}
                  onError={() => setPosterOk(false)}
                  className="absolute inset-0 h-full w-full object-cover"
                />
              </picture>
            )}
            <div className="bg-background/70 absolute inset-0 md:hidden" />
            {/* Desktop plate: sized exactly like object-cover on a 16:9 picture, so anything placed
            inside it by percentage stays on the same spot of the picture at any screen size. */}
            <div className={`${styles.videoPlate} ${PLATE} hidden md:block landscape:block`}>
              {/* The poster stays put beneath the video, preserving its framing during playback. */}
              {mountVideo && (
                <video
                  key={videoEpoch}
                  ref={videoRef}
                  className="absolute inset-0 h-full w-full object-cover"
                  autoPlay={playing}
                  muted
                  loop
                  playsInline
                  preload="metadata"
                  // Fades in over the matching poster once frames flow; see .videoPlate video.
                  onPlaying={(event) => event.currentTarget.setAttribute("data-playing", "")}
                  onError={() => setVideoOk(false)}
                >
                  <source src="/media/hero-v2.mp4" type="video/mp4" />
                </video>
              )}
            </div>
          </div>
          <div className={`${styles.scrim} hero-vignette absolute inset-0`} />
          <div className={styles.handoff} />
          <SectionEdge edge="bottom" />
        </div>

        {mountVideo && (
          <button
            type="button"
            onClick={toggleVideo}
            aria-label={playing ? "Pause background video" : "Play background video"}
            className={`${styles.sceneControl} border-border bg-background/40 text-foreground/70 hover:text-foreground absolute right-6 bottom-24 z-20 hidden size-10 items-center justify-center rounded-full border backdrop-blur-md md:flex landscape:flex`}
          >
            {playing ? <Pause className="size-4" /> : <Play className="size-4" />}
          </button>
        )}

        <div
          className={`${styles.content} site-container relative z-10 grid items-center gap-10 pt-28 pb-8 md:pb-24 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)] [@media(max-height:500px)]:gap-0 [@media(max-height:500px)]:pt-[92px] [@media(max-height:500px)]:pb-10 [@media(max-height:500px)]:md:pb-10`}
        >
          <div className={`${styles.intro} min-w-0 lg:col-start-1 lg:row-start-1 lg:pl-8`}>
            <p className={styles.specialization}>
              {profile.roles.length > 0 && (
                <span className={styles.specializationEntrance}>
                  <span className={styles.specializationText}>
                    {profile.roles.map((role, i) => (
                      <Fragment key={role}>
                        {i > 0 && " · "}
                        <span className={styles.role}>{role}</span>
                      </Fragment>
                    ))}
                  </span>
                </span>
              )}
            </p>

            {/* The visible name is SVG text marked aria-hidden, so the heading names itself. */}
            <h1
              className={`${styles.exitTitle} max-w-3xl`}
              aria-label={[firstName, ...remainingName, ...headlineWords].join(" ")}
            >
              <span className={`${styles.name} font-display block`}>
                <HeroNameText text={firstName} />
                {remainingName.length > 0 && (
                  <>
                    {" "}
                    <HeroNameText text={surname} startIndex={[...firstName].length} />
                  </>
                )}
              </span>{" "}
              <span
                className={`${styles.headline} font-display mt-3 block text-[clamp(1.15rem,2.2vw,1.75rem)] leading-[1.2] font-bold tracking-tight [@media(max-height:500px)]:mt-1 [@media(max-height:500px)]:text-[0.9rem]`}
              >
                {headlineWords.map((word, index) => {
                  const accent = index === headlineWords.length - 1 && headlineWords.length > 1;
                  return (
                    <Fragment key={`${word}-${index}`}>
                      {index > 0 && " "}
                      <span
                        className={
                          accent
                            ? `${styles.word} ${styles.accentWord} text-(--brand-mid)`
                            : styles.word
                        }
                        style={staggerStyle(index)}
                      >
                        {word}
                      </span>
                    </Fragment>
                  );
                })}
              </span>
            </h1>

            <div className={styles.exitDetails}>
              <p
                className={`${styles.copy} text-foreground/95 mt-5 max-w-xl text-[15px] leading-relaxed sm:text-base [@media(max-height:500px)]:mt-2 [@media(max-height:500px)]:text-[12px] [@media(max-height:500px)]:leading-snug`}
              >
                {summary.split(/(\s+)/).map((word, index) =>
                  index % 2 === 0 ? (
                    <span className={styles.summaryWord} key={index} suppressHydrationWarning>
                      <span>{word}</span>
                    </span>
                  ) : (
                    word
                  ),
                )}
              </p>
              {heroTagline && (
                <p className={`${styles.taglineRow} mt-4 [@media(max-height:500px)]:mt-2`}>
                  <span className={styles.summaryWord} suppressHydrationWarning>
                    <span className={styles.tagline}>{heroTagline}</span>
                  </span>
                </p>
              )}
              <script dangerouslySetInnerHTML={{ __html: SUMMARY_LINES_SCRIPT }} />
            </div>

            {(showProjects || showContact) && (
              <div
                className={`${styles.actions} ${styles.exitActions} mt-7 flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:gap-4 [@media(max-height:500px)]:mt-3 [@media(max-height:500px)]:gap-2`}
              >
                {showProjects && (
                  <span className={`${styles.actionEntrance} ${styles.actionFirst} inline-block`}>
                    <Button
                      variant="primary"
                      size="lg"
                      href="#projects"
                      onClick={(event) => navigateToSection(event, "projects")}
                      className={`${styles.primaryAction} rounded-2xl`}
                    >
                      <span aria-hidden="true" className={styles.buttonShadow} />
                      <span aria-hidden="true" className={styles.buttonFoundation} />
                      <span aria-hidden="true" className={styles.buttonSurface} />
                      <span aria-hidden="true" className={styles.buttonLid} />
                      <span aria-hidden="true" className={styles.buttonGuides} />
                      <span className={styles.buttonLabel}>
                        Explore Projects
                        <ArrowRight aria-hidden="true" className="size-4" />
                      </span>
                      <span aria-hidden="true" className={styles.buttonAnnotations}>
                        {["Ideas", "Projects", "Code"].map((label) => (
                          <span key={label}>{label}</span>
                        ))}
                      </span>
                    </Button>
                  </span>
                )}
                {showContact && (
                  <div className="flex gap-3 sm:contents">
                    <Magnetic
                      className={`${styles.actionEntrance} ${styles.actionSecond} max-sm:min-w-0 max-sm:flex-1`}
                    >
                      <Button
                        variant="secondary"
                        size="lg"
                        href="#contact"
                        onClick={(event) => navigateToSection(event, "contact")}
                        className={`${styles.contactAction} rounded-xl px-7 py-4 text-base max-sm:w-full`}
                      >
                        Get in Touch
                      </Button>
                    </Magnetic>
                  </div>
                )}
              </div>
            )}

            <div className={`${styles.secondaryLinks} ${styles.exitActions}`}>
              {resumeUrl && (
                <a
                  href={resumeUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className={styles.textLink}
                >
                  Resume <ArrowUpRight className="size-6" aria-hidden />
                </a>
              )}
              {iconSocials.map((social) => (
                <a
                  key={social.platform}
                  href={social.url}
                  aria-label={social.platform}
                  {...(social.url.startsWith("http")
                    ? { target: "_blank", rel: "noopener noreferrer" }
                    : {})}
                  className={styles.textLink}
                >
                  {/* Lazy keeps React from preloading these icons ahead of the poster. */}
                  <SocialGlyph
                    platform={social.platform}
                    loading="lazy"
                    className="size-8 object-contain"
                  />
                  {social.platform}
                </a>
              ))}
              {transitionToAbout && inlineScrollCue && renderScrollCue(styles.landscapeCue)}
            </div>
          </div>
        </div>

        {transitionToAbout &&
          !inlineScrollCue &&
          renderScrollCue(
            "relative z-10 mb-[8.5rem] flex-col self-center md:absolute md:bottom-6 md:left-1/2 md:mb-0 md:-translate-x-1/2 [@media(max-height:500px)]:flex-row [@media(orientation:landscape)_and_(max-width:1024px)_and_(max-height:500px)]:-translate-y-10",
          )}
      </div>
    </section>
  );
}

export default Hero;
