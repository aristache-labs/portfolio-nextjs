/** How long the page must stop scrolling before an element that is on screen counts as resting. */
export const REST_MS = 600;

/**
 * Calls `onRest` when the page rests with `node` on screen. Timed entrances wait until an element
 * is well into the screen. A layout shift or a menu landing can leave it short of that line with no
 * scroll to follow, and it would stay hidden in plain sight. Returns the cleanup.
 */
export function watchRest(node: HTMLElement, onRest: () => void) {
  let timer: number | undefined;
  const wait = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      timer = undefined;
      onRest();
    }, REST_MS);
  };
  const onScroll = () => {
    if (timer !== undefined) wait();
  };
  const observer = new IntersectionObserver((entries) => {
    if (entries.some((entry) => entry.target === node && entry.isIntersecting)) wait();
  });
  observer.observe(node);
  window.addEventListener("scroll", onScroll, { passive: true });
  return () => {
    observer.disconnect();
    window.clearTimeout(timer);
    window.removeEventListener("scroll", onScroll);
  };
}
