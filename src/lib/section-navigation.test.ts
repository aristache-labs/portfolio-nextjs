import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  beginSectionNavigation,
  sectionNavigationInProgress,
  subscribeSectionNavigationComplete,
} from "./section-navigation";

const TIMEOUT = 6000;

describe("section navigation completion", () => {
  const completed = vi.fn();
  let unsubscribe: () => void;

  beforeEach(() => {
    vi.useFakeTimers();
    completed.mockClear();
    unsubscribe = subscribeSectionNavigationComplete(completed);
  });

  afterEach(() => {
    unsubscribe();
    vi.useRealTimers();
  });

  it("reports the arrival of a jump that outlives the timeout", () => {
    const target = document.createElement("section");
    const finish = beginSectionNavigation(target);
    vi.advanceTimersByTime(TIMEOUT);
    expect(sectionNavigationInProgress()).toBe(false);
    expect(completed.mock.calls).toEqual([[target, false]]);
    finish(true);
    finish(true);
    expect(completed.mock.calls).toEqual([
      [target, false],
      [target, true],
    ]);
  });

  it("reports a jump that lands in time once", () => {
    const target = document.createElement("section");
    beginSectionNavigation(target)(true);
    vi.advanceTimersByTime(TIMEOUT);
    expect(completed.mock.calls).toEqual([[target, true]]);
  });

  it("leaves a newer jump open when an older one finishes late", () => {
    const older = beginSectionNavigation(document.createElement("section"));
    vi.advanceTimersByTime(TIMEOUT);
    const newer = beginSectionNavigation(document.createElement("section"));
    older(false);
    expect(sectionNavigationInProgress()).toBe(true);
    newer(true);
  });
});
