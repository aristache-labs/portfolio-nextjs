import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isAdminSession, isAllowedGitHubId } from "./auth-callbacks";

beforeEach(() => vi.stubEnv("ADMIN_GITHUB_ID", "123"));
afterEach(() => vi.unstubAllEnvs());

describe("GitHub admin authorization", () => {
  it("allows only the configured GitHub account ID", () => {
    expect(isAllowedGitHubId("123")).toBe(true);
    expect(isAllowedGitHubId("456")).toBe(false);
    expect(isAllowedGitHubId(undefined)).toBe(false);
  });

  it("checks the current admin ID on existing sessions", () => {
    const session = { user: { githubId: "123" } };
    expect(isAdminSession(session)).toBe(true);
    vi.stubEnv("ADMIN_GITHUB_ID", "456");
    expect(isAdminSession(session)).toBe(false);
    vi.stubEnv("ADMIN_GITHUB_ID", "");
    expect(isAdminSession(session)).toBe(false);
  });

  it("refuses a missing session or a session without the account ID", () => {
    expect(isAdminSession(null)).toBe(false);
    expect(isAdminSession({ user: {} })).toBe(false);
  });
});
