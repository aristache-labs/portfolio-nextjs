import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./e2e",
  // These specs require the production server configured in playwright.production.config.ts.
  testIgnore: [
    "analytics-consent.spec.ts",
    "seo-security.spec.ts",
    "legal-pages.spec.ts",
    "section-navigation.spec.ts",
  ],
  fullyParallel: true,
  retries: process.env.CI ? 1 : 0,
  // The list prints how long each test took, which the CI log otherwise lacks.
  reporter: process.env.CI ? [["list"], ["html"]] : "html",
  use: {
    baseURL: "http://localhost:4000",
    trace: "on-first-retry",
  },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    {
      name: "responsive-webkit",
      testMatch: "responsive-tablets.spec.ts",
      use: { ...devices["Desktop Safari"] },
    },
    ...(["chromium", "webkit"] as const).map((browserName) => ({
      name: `mobile-${browserName}`,
      testMatch: ["mobile-layout.spec.ts", "mobile-section-reset.spec.ts"],
      use: { ...devices["iPhone 15 Pro Max"], browserName },
    })),
  ],
  webServer: {
    // CI has already built the site, and the production server leaves the browsers more of the
    // machine. Not `bun run dev` locally: that script binds the developer's LAN address.
    command: process.env.CI ? "bun run start --port 4000" : "bun run dev:ci",
    url: "http://localhost:4000",
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: {
      DATABASE_URL: process.env.DATABASE_URL ?? "postgres://build:build@localhost:5432/build",
      AUTH_SECRET: process.env.AUTH_SECRET ?? "ci-dummy-secret",
      NEXT_PUBLIC_GTAG_ID: process.env.NEXT_PUBLIC_GTAG_ID || "G-E2E000000",
    },
  },
});
