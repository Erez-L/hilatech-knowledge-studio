"use client";

import { useEffect } from "react";

/**
 * Motion for the landing page, added on top of a page that is complete without it.
 *
 * - `[data-reveal]` elements rise into place the first time they enter the viewport.
 *   `data-reveal="stagger"` does the same for the element's children, one after another.
 * - `[data-spotlight]` sections get a soft light that follows the pointer.
 * - `[data-tilt]` cards lean a little towards the pointer.
 * - A thin bar at the top shows how far the page has been scrolled.
 *
 * Nothing is hidden until this has run (`html[data-motion]`), so the page reads the same
 * without JavaScript, and none of it runs for a visitor who asked for reduced motion.
 */
export function LandingMotion() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const root = document.documentElement;
    root.dataset.motion = "on";
    const cleanups: (() => void)[] = [() => delete root.dataset.motion];

    const seen = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          (entry.target as HTMLElement).dataset.shown = "";
          seen.unobserve(entry.target);
        }
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0.08 },
    );
    for (const element of document.querySelectorAll("[data-reveal]")) seen.observe(element);
    cleanups.push(() => seen.disconnect());

    // One frame-throttled handler for everything that follows the pointer.
    let frame = 0;
    let last: PointerEvent | null = null;
    const follow = () => {
      frame = 0;
      if (!last) return;
      for (const element of document.querySelectorAll<HTMLElement>("[data-spotlight]")) {
        const box = element.getBoundingClientRect();
        if (last.clientY < box.top - 200 || last.clientY > box.bottom + 200) continue;
        element.style.setProperty("--spot-x", `${last.clientX - box.left}px`);
        element.style.setProperty("--spot-y", `${last.clientY - box.top}px`);
      }
      for (const element of document.querySelectorAll<HTMLElement>("[data-tilt]")) {
        const box = element.getBoundingClientRect();
        const inside = last.clientX >= box.left && last.clientX <= box.right && last.clientY >= box.top && last.clientY <= box.bottom;
        const x = inside ? (last.clientX - box.left) / box.width - 0.5 : 0;
        const y = inside ? (last.clientY - box.top) / box.height - 0.5 : 0;
        element.style.setProperty("--tilt-x", `${(-y * 5).toFixed(2)}deg`);
        element.style.setProperty("--tilt-y", `${(x * 5).toFixed(2)}deg`);
      }
    };
    const onPointer = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      last = event;
      frame ||= requestAnimationFrame(follow);
    };
    window.addEventListener("pointermove", onPointer, { passive: true });
    cleanups.push(() => window.removeEventListener("pointermove", onPointer), () => cancelAnimationFrame(frame));

    const onScroll = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight;
      root.style.setProperty("--scroll-progress", max > 0 ? (window.scrollY / max).toFixed(4) : "0");
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    cleanups.push(() => window.removeEventListener("scroll", onScroll), () => root.style.removeProperty("--scroll-progress"));

    return () => cleanups.forEach((cleanup) => cleanup());
  }, []);

  return <div aria-hidden className="scroll-progress" />;
}

/** Slow drifting lights behind the hero. Decoration only. */
export function Aurora() {
  return (
    <div aria-hidden className="aurora">
      <span />
      <span />
      <span />
    </div>
  );
}
