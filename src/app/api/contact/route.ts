import { createHash } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { Resend } from "resend";
import { clientIpFromHeaders } from "@/lib/client-ip";
import { createDbRateLimiter } from "@/lib/rate-limit-db";
import { contactSchema } from "@/lib/contact-schema";

const hour = 60 * 60 * 1000;
const limit = createDbRateLimiter({ limit: 5, windowMs: hour, prefix: "contact" });
const limitSite = createDbRateLimiter({ limit: 30, windowMs: hour, prefix: "contact-site" });
const limitRecipient = createDbRateLimiter({
  limit: 1,
  windowMs: hour,
  prefix: "contact-confirmation",
});

const confirmationMessage =
  "Thank you for reaching out. I've received your message and will review it personally.";

const confirmationHtml = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="color-scheme" content="light dark">
  <meta name="supported-color-schemes" content="light dark">
  <style>
    @media (prefers-color-scheme: dark) {
      .card { background-color:#080c0d !important; color:#dce5e6 !important; border-color:#243234 !important; border-top-color:#58e5d0 !important; }
      .heading { color:#f5f7f7 !important; }
      .accent { color:#58e5d0 !important; }
      .footer { border-color:#243234 !important; }
    }
  </style>
</head>
<body style="margin:0;font-family:sans-serif;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
    <tr><td align="center" style="padding:24px 12px;">
      <table role="presentation" class="card" width="560" cellspacing="0" cellpadding="0"
        style="width:100%;max-width:560px;background-color:#f5f7f7;color:#243234;border:1px solid #dce5e6;border-top:3px solid #0f6e68;">
        <tr><td style="padding:28px 28px 0;">
          <p class="accent" style="margin:0;color:#0f6e68;font-size:13px;font-weight:bold;letter-spacing:2px;">ARISTACHE</p>
        </td></tr>
        <tr><td style="padding:24px 28px 28px;">
          <h1 class="heading" style="margin:0 0 14px;color:#080c0d;font-family:Sora,sans-serif;font-size:28px;line-height:1.2;">Message received</h1>
          <p style="margin:0 0 20px;font-size:16px;line-height:1.6;">${confirmationMessage}</p>
          <p style="margin:0 0 24px;font-size:16px;line-height:1.6;">If you have anything to add, you can reply directly to this email.</p>
          <p style="margin:0;font-size:15px;line-height:1.6;">Best regards,<br><strong class="heading" style="color:#080c0d;">Cristache Adrian</strong></p>
        </td></tr>
        <tr><td class="footer" style="padding:16px 28px;border-top:1px solid #dce5e6;font-size:13px;">
          <a class="accent" href="https://aristache.dev" style="color:#0f6e68;text-decoration:underline;">aristache.dev</a>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function limiterUnavailable() {
  return NextResponse.json(
    { error: "Messages are temporarily unavailable. Try again later." },
    { status: 503, headers: { "Retry-After": "60" } },
  );
}

function tooManyMessages(resetAt: number) {
  return NextResponse.json(
    { error: "Too many messages. Try again later." },
    {
      status: 429,
      headers: { "Retry-After": String(Math.max(1, Math.ceil((resetAt - Date.now()) / 1000))) },
    },
  );
}

export async function POST(req: NextRequest) {
  const ipLimit = await limit(clientIpFromHeaders(req.headers));
  if (!ipLimit) return limiterUnavailable();
  if (!ipLimit.success) return tooManyMessages(ipLimit.resetAt);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid request." }, { status: 400 });
  }

  const data = (body ?? {}) as Record<string, unknown>;
  if (typeof data.website === "string" && data.website.trim()) {
    return NextResponse.json({ ok: true });
  }

  const parsed = contactSchema.safeParse(data);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  }
  const { name, email, subject, message } = parsed.data;

  const apiKey = process.env.RESEND_API_KEY;
  const to = process.env.CONTACT_EMAIL;
  const from = process.env.RESEND_FROM_EMAIL;
  const templateId = process.env.RESEND_CONTACT_TEMPLATE_ID;
  if (!apiKey || !to || !from || !templateId) {
    return NextResponse.json({ error: "Messages are not set up yet." }, { status: 503 });
  }

  const escapedMessage = escapeHtml(message);
  // Resend limits each template variable to 2000 characters, including HTML entities.
  if (escapedMessage.length > 2000) {
    return NextResponse.json(
      { error: "Message is too long after HTML encoding. Please shorten it." },
      { status: 400 },
    );
  }

  const siteLimit = await limitSite("all");
  if (!siteLimit) return limiterUnavailable();
  if (!siteLimit.success) return tooManyMessages(siteLimit.resetAt);

  const recipientKey = createHash("sha256").update(email.toLowerCase()).digest("hex");
  const recipientLimit = await limitRecipient(recipientKey);
  if (!recipientLimit) return limiterUnavailable();

  const resend = new Resend(apiKey);
  const { error } = await resend.emails.send({
    from,
    to,
    replyTo: email,
    subject: `Contact: ${subject}`,
    template: {
      id: templateId,
      variables: {
        CONTACT_NAME: escapeHtml(name),
        CONTACT_EMAIL: escapeHtml(email),
        CONTACT_SUBJECT: escapeHtml(subject),
        CONTACT_MESSAGE: escapedMessage,
      },
    },
  });

  if (error) {
    return NextResponse.json({ error: "Could not send the message." }, { status: 502 });
  }

  if (!recipientLimit.success) return NextResponse.json({ ok: true });

  // The inquiry was accepted. A failed acknowledgment must not prompt a duplicate submission.
  try {
    const confirmation = await resend.emails.send({
      from: "Cristache Adrian <contact@aristache.dev>",
      to: email,
      replyTo: "contact@aristache.dev",
      subject: "Thank you for reaching out to Aristache",
      headers: { "Auto-Submitted": "auto-replied" },
      html: confirmationHtml,
      text: [
        "Message received",
        confirmationMessage,
        "If you have anything to add, you can reply directly to this email.",
        "Best regards,\nCristache Adrian\nAristache | aristache.dev",
      ].join("\n\n"),
    });
    if (confirmation.error) {
      console.error("Contact confirmation rejected by Resend", confirmation.error.name);
    }
  } catch {
    console.error("Contact confirmation request failed");
  }

  return NextResponse.json({ ok: true });
}
