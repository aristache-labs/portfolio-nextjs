"use client";

import { useSectionNavigation } from "@/hooks/useSectionNavigation";
import { createTravelGate } from "@/lib/section-navigation";

import Image from "next/image";
import { CardBorderGlow } from "@/components/ui/CardBorderGlow";
import portraitCss from "@/components/ui/portrait-card-surface.module.css";
import { animate, m } from "framer-motion";
import { useContext, useEffect, useRef } from "react";
import { useAnimationPolicy } from "@/hooks/useAnimationPolicy";
import { RevealSequence } from "@/components/motion/RevealSequence";
import { useSkillEntry } from "./SkillsSequence";
import styles from "./skill-card.module.css";

/** The bar is drawn at full width and scaled, so filling it never triggers layout. */
function paintLevel(fill: HTMLElement, percent: number) {
  fill.style.transform = `scaleX(${Math.max(0, Math.min(100, percent)) / 100})`;
}

const LEVEL_PERCENT: Record<string, number> = {
  Expert: 90,
  Intermediate: 75,
  Beginner: 55,
};

/** Old rows stored /skills/brand/*.svg. Files now live in /skills/. */
export function skillIconSrc(iconPath: string) {
  return iconPath.replace("/skills/brand/", "/skills/");
}

export function skillPercent(level?: string | null): number | null {
  if (!level) return null;
  if (level in LEVEL_PERCENT) return LEVEL_PERCENT[level];
  const numeric = Number(level);
  if (Number.isFinite(numeric) && numeric >= 0 && numeric <= 100) return numeric;
  return null;
}

export function SkillCard({
  name,
  iconPath,
  level,
  loadIcon = true,
}: {
  name: string;
  iconPath: string;
  level?: string | null;
  loadIcon?: boolean;
}) {
  const { mode, ready } = useAnimationPolicy();
  const sequence = useContext(RevealSequence);
  const src = skillIconSrc(iconPath);
  const percent = skillPercent(level);
  const card = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLSpanElement>(null);
  const label = useRef<HTMLSpanElement>(null);
  const started = useRef(false);
  const navigation = useSectionNavigation(card, () => !started.current);
  const entry = useSkillEntry();

  // Inside the pinned scene the level follows the card's entry, in both scroll directions.
  useEffect(() => {
    if (!entry || percent == null || !bar.current || !label.current) return;
    const fill = bar.current;
    const text = label.current;
    const update = (current: number) => {
      paintLevel(fill, percent * current);
      text.textContent = `${current === 1 ? percent : Math.round(percent * current)}%`;
    };
    update(entry.get());
    const unsubscribe = entry.on("change", update);
    return () => {
      unsubscribe();
      update(1);
    };
  }, [entry, percent]);

  useEffect(() => {
    if (entry || navigation.pending) return;
    if (!ready || percent == null || !card.current || !bar.current || !label.current) return;
    const node = card.current;
    const fill = bar.current;
    const text = label.current;
    let active = true;
    let observer: IntersectionObserver | undefined;
    let animation: ReturnType<typeof animate> | undefined;
    const update = (current: number) => {
      paintLevel(fill, current);
      text.textContent = `${current === percent ? percent : Math.round(current)}%`;
    };
    const finish = () => {
      started.current = true;
      observer?.disconnect();
      animation?.stop();
      update(percent);
    };
    let travel: ReturnType<typeof createTravelGate> | undefined;
    const onScrollEnd = () => {
      if (travel?.passing() || travel?.isSkipped()) return;
      if (!started.current && node.getBoundingClientRect().top < window.innerHeight) finish();
    };
    const start = (delay: number) => {
      if (started.current) return;
      started.current = true;
      observer?.disconnect();
      animation = animate(0, percent, {
        duration: 1.3,
        delay,
        ease: [0.22, 1, 0.36, 1],
        onUpdate: (current) => {
          if (active) update(current);
        },
        onComplete: () => {
          if (!active) return;
          update(percent);
          // One pass of light along the finished bar; CSS ignores it under reduced motion.
          fill.dataset.glint = "";
        },
      });
    };
    let unsubscribe: (() => void) | undefined;

    if (started.current || mode === "static" || typeof IntersectionObserver !== "function") {
      finish();
    } else if (sequence) {
      unsubscribe = sequence.subscribe((phase) => {
        if (phase === "prepared") {
          animation?.stop();
          started.current = false;
          update(0);
        }
        if (phase === "complete") start(0);
        if (phase === "static") finish();
      });
    } else {
      update(0);
      const gate = createTravelGate(node, () => start(0.4));
      travel = gate;
      observer = new IntersectionObserver((entries) => {
        if (!active || started.current || gate.passing()) return;
        const entry = entries.find((item) => item.target === node);
        if (!entry) return;
        if (!entry.isIntersecting) {
          if (entry.boundingClientRect.bottom <= 0 && !gate.isSkipped()) finish();
          return;
        }
        start(0.4);
      });
      observer.observe(node);
      window.addEventListener("scrollend", onScrollEnd);
    }
    return () => {
      active = false;
      travel?.dispose();
      unsubscribe?.();
      observer?.disconnect();
      animation?.stop();
      window.removeEventListener("scrollend", onScrollEnd);
      update(percent);
    };
  }, [entry, mode, ready, percent, sequence, navigation.pending, navigation.replay]);
  const icon = (
    <Image
      src={src}
      alt=""
      width={36}
      height={36}
      unoptimized
      className="h-full w-full object-contain"
    />
  );

  return (
    <m.div
      ref={card}
      transition={{ duration: 0.2 }}
      whileHover={mode === "expressive" ? { y: -3 } : undefined}
      className={`${portraitCss.surface} ${styles.card} group hover:border-brand-mid/40 relative flex h-full min-w-0 flex-col rounded-2xl border border-white/6 bg-[linear-gradient(180deg,rgb(255_255_255/0.045),rgb(255_255_255/0.01))] px-3 py-3 backdrop-blur-[18px] transition-colors duration-300 hover:shadow-[0_16px_50px_rgb(var(--brand-mid-rgb)/0.22)] sm:px-4 sm:py-3.5`}
    >
      <CardBorderGlow variant="subtle" rotate={false} />
      <span className="flex min-w-0 items-center gap-2.5">
        <span className="relative flex size-9 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white/4 transition-colors duration-300 group-hover:bg-white/7">
          {loadIcon ? icon : <noscript>{icon}</noscript>}
        </span>
        <span
          title={name}
          className={`${styles.name} text-foreground min-w-0 flex-1 leading-snug font-semibold`}
        >
          {name}
        </span>
      </span>

      {percent != null && (
        <span className="mt-2.5 flex items-center gap-2">
          <span
            role="progressbar"
            aria-label={`${name} proficiency`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            className="block h-0.5 min-w-0 flex-1 overflow-hidden rounded-full bg-white/8"
          >
            <span
              ref={bar}
              style={{ transform: `scaleX(${percent / 100})` }}
              className={`${styles.fill} block h-full rounded-full bg-(image:--gradient-brand) shadow-[0_0_12px_rgb(var(--brand-mid-rgb)/0.6)]`}
            />
          </span>
          <span
            ref={label}
            aria-hidden
            style={{ minWidth: `${String(percent).length + 1}ch` }}
            className={`${styles.percent} text-foreground/80 shrink-0 text-right font-mono text-xs tabular-nums`}
          >
            {percent}%
          </span>
        </span>
      )}
    </m.div>
  );
}
