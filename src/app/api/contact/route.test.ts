// @vitest-environment node
import { NextRequest } from "next/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { send, allowRequest, allowSite, allowRecipient } = vi.hoisted(() => ({
  send: vi.fn(),
  allowRequest: vi.fn(),
  allowSite: vi.fn(),
  allowRecipient: vi.fn(),
}));

vi.mock("resend", () => ({
  Resend: class {
    emails = { send };
  },
}));

vi.mock("@/lib/client-ip", () => ({
  clientIpFromHeaders: () => "127.0.0.1",
}));

vi.mock("@/lib/rate-limit-db", () => ({
  createDbRateLimiter: ({ prefix }: { prefix: string }) =>
    ({
      contact: allowRequest,
      "contact-site": allowSite,
      "contact-confirmation": allowRecipient,
    })[prefix],
}));

import { POST } from "./route";

const validMessage = {
  name: "Alex & Team",
  email: "alex@example.com",
  subject: "Project inquiry",
  message: 'Hello <team> & "Adrian"!\nLet us discuss a project.',
};

function request(data = validMessage) {
  return new NextRequest("http://localhost/api/contact", {
    method: "POST",
    body: JSON.stringify(data),
    headers: { "Content-Type": "application/json" },
  });
}

describe("contact template delivery", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("RESEND_API_KEY", "test-key");
    vi.stubEnv("RESEND_FROM_EMAIL", "Portfolio <mail@example.com>");
    vi.stubEnv("CONTACT_EMAIL", "owner@example.com");
    vi.stubEnv("RESEND_CONTACT_TEMPLATE_ID", "portfolio-contact");
    allowRequest.mockReturnValue({ success: true });
    allowSite.mockReturnValue({ success: true });
    allowRecipient.mockReturnValue({ success: true });
    send.mockResolvedValue({ error: null });
  });

  afterEach(() => vi.unstubAllEnvs());

  it("uses the hosted template, escapes visitor content, and keeps reply-to", async () => {
    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenNthCalledWith(1, {
      from: "Portfolio <mail@example.com>",
      to: "owner@example.com",
      replyTo: "alex@example.com",
      subject: "Contact: Project inquiry",
      template: {
        id: "portfolio-contact",
        variables: {
          CONTACT_NAME: "Alex &amp; Team",
          CONTACT_EMAIL: "alex@example.com",
          CONTACT_SUBJECT: "Project inquiry",
          CONTACT_MESSAGE:
            "Hello &lt;team&gt; &amp; &quot;Adrian&quot;!\nLet us discuss a project.",
        },
      },
    });
    expect(send).toHaveBeenNthCalledWith(2, {
      from: "Cristache Adrian <contact@aristache.dev>",
      to: "alex@example.com",
      replyTo: "contact@aristache.dev",
      subject: "Thank you for reaching out to Aristache",
      headers: { "Auto-Submitted": "auto-replied" },
      html: expect.stringContaining("Message received"),
      text: expect.stringContaining("I've received your message"),
    });
  });

  it("does not send when the template is not configured", async () => {
    vi.stubEnv("RESEND_CONTACT_TEMPLATE_ID", "");

    const response = await POST(request());

    expect(response.status).toBe(503);
    expect(send).not.toHaveBeenCalled();
  });

  it("reports a delivery failure when Resend rejects the template", async () => {
    send.mockResolvedValue({ error: { message: "Template is not published" } });

    const response = await POST(request());

    expect(response.status).toBe(502);
    expect(send).toHaveBeenCalledOnce();
    expect(await response.json()).toEqual({ error: "Could not send the message." });
  });

  it("keeps the successful submission when Resend rejects the confirmation", async () => {
    send.mockResolvedValueOnce({ error: null }).mockResolvedValueOnce({
      error: { name: "rate_limit_exceeded" },
    });

    const response = await POST(request());

    expect(response.status).toBe(200);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("accepts a message at the template variable limit", async () => {
    const response = await POST(request({ ...validMessage, message: "a".repeat(2000) }));

    expect(response.status).toBe(200);
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("rejects content that exceeds the variable limit after escaping", async () => {
    const response = await POST(request({ ...validMessage, message: "&".repeat(401) }));

    expect(response.status).toBe(400);
    expect(send).not.toHaveBeenCalled();
  });

  it("keeps rate-limited requests from sending", async () => {
    allowRequest.mockReturnValue({ success: false, resetAt: Date.now() + 60_000 });

    const response = await POST(request());

    expect(response.status).toBe(429);
    expect(Number(response.headers.get("Retry-After"))).toBeGreaterThan(0);
    expect(send).not.toHaveBeenCalled();
  });

  it("enforces the site-wide limit before sending", async () => {
    allowSite.mockReturnValue({ success: false, resetAt: Date.now() + 60_000 });
    expect((await POST(request())).status).toBe(429);
    expect(send).not.toHaveBeenCalled();
  });

  it("delivers the inquiry while the recipient is cooling down", async () => {
    allowRecipient.mockReturnValue({ success: false });
    expect((await POST(request())).status).toBe(200);
    expect(send).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledWith(expect.objectContaining({ to: "owner@example.com" }));
  });

  it.each([allowRequest, allowSite, allowRecipient])(
    "returns a retryable failure when a rate limit is unavailable",
    async (limiter) => {
      limiter.mockReturnValue(null);
      const response = await POST(request());
      expect(response.status).toBe(503);
      expect(response.headers.get("Retry-After")).toBe("60");
      expect(send).not.toHaveBeenCalled();
    },
  );
});
