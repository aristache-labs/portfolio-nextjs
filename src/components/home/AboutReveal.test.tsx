import { act, cleanup, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { REST_MS } from "@/lib/rest-watch";
import { AboutReveal } from "./AboutReveal";

describe("AboutReveal", () => {
  let onScreen: IntersectionObserverCallback;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("matchMedia", () => ({
      matches: false,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
    vi.stubGlobal(
      "IntersectionObserver",
      class {
        constructor(callback: IntersectionObserverCallback, options?: IntersectionObserverInit) {
          if (!options?.rootMargin) onScreen = callback;
        }
        observe = vi.fn();
        disconnect = vi.fn();
      },
    );
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("plays when a menu jump lands with it just short of the trigger line", () => {
    const { container } = render(<AboutReveal>Results</AboutReveal>);
    const node = container.firstElementChild as HTMLElement;
    expect(node.dataset.reveal).toBe("armed");
    vi.spyOn(node, "getBoundingClientRect").mockReturnValue({
      top: window.innerHeight - 20,
      bottom: window.innerHeight + 100,
    } as DOMRect);
    act(() =>
      onScreen(
        [{ target: node, isIntersecting: true } as unknown as IntersectionObserverEntry],
        {} as IntersectionObserver,
      ),
    );
    expect(node.dataset.reveal).toBe("armed");
    act(() => vi.advanceTimersByTime(REST_MS));
    expect(node.dataset.reveal).toBe("play");
  });
});
