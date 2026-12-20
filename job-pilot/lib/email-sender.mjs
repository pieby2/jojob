/**
 * email-sender.mjs — Optional direct email dispatch via Gmail SMTP (or any SMTP server)
 * plus pre-filled Gmail Compose Web URL and mailto: URL builders.
 *
 * Environment variables (optional, never exposed to client):
 *   GMAIL_USER          — e.g. prakharpragyan1000@gmail.com
 *   GMAIL_APP_PASSWORD  — 16-char Google App Password (requires 2FA)
 *   GMAIL_FROM_NAME     — optional display name (default: Prakhar Pragyan Chaubey)
 *
 * Or generic SMTP:
 *   SMTP_HOST, SMTP_PORT (default 465), SMTP_SECURE ('true'/'false'), SMTP_USER, SMTP_PASS, SMTP_FROM
 */

import nodemailer from "nodemailer";

const DEFAULT_FROM_NAME = "Prakhar Pragyan Chaubey";

export function getSmtpConfig() {
  const gmailUser = (process.env.GMAIL_USER || "").trim();
  const gmailAppPass = (process.env.GMAIL_APP_PASSWORD || "").replace(/\s+/g, "").trim();
  if (gmailUser && gmailAppPass) {
    return {
      configured: true,
      provider: "gmail_smtp",
      host: "smtp.gmail.com",
      port: 465,
      secure: true,
      user: gmailUser,
      pass: gmailAppPass,
      fromEmail: gmailUser,
      fromName: (process.env.GMAIL_FROM_NAME || DEFAULT_FROM_NAME).trim(),
    };
  }

  const host = (process.env.SMTP_HOST || "").trim();
  const user = (process.env.SMTP_USER || "").trim();
  const pass = (process.env.SMTP_PASS || "").trim();
  if (host && user && pass) {
    const port = Number(process.env.SMTP_PORT || 465);
    const secure =
      process.env.SMTP_SECURE !== undefined
        ? String(process.env.SMTP_SECURE).toLowerCase() === "true"
        : port === 465;
    return {
      configured: true,
      provider: "custom_smtp",
      host,
      port,
      secure,
      user,
      pass,
      fromEmail: (process.env.SMTP_FROM || user).trim(),
      fromName: (process.env.GMAIL_FROM_NAME || process.env.SMTP_FROM_NAME || DEFAULT_FROM_NAME).trim(),
    };
  }

  return {
    configured: false,
    provider: "none",
    fromEmail: gmailUser || process.env.SMTP_FROM || "",
    fromName: (process.env.GMAIL_FROM_NAME || DEFAULT_FROM_NAME).trim(),
  };
}

export function getPublicEmailStatus() {
  const cfg = getSmtpConfig();
  return {
    smtpConfigured: cfg.configured,
    provider: cfg.provider,
    fromEmail: cfg.fromEmail || null,
    fromName: cfg.fromName,
    deepseekConfigured: Boolean((process.env.DEEPSEEK_API_KEY || process.env.OPENAI_API_KEY || "").trim()),
  };
}

export function buildGmailComposeUrl({ to = "", subject = "", body = "" } = {}) {
  const params = new URLSearchParams();
  params.set("view", "cm");
  params.set("fs", "1");
  if (to) params.set("to", String(to).trim());
  if (subject) params.set("su", String(subject).trim());
  if (body) {
    // Keep URL safely under common browser/Gmail redirect limits (~2000 chars encoded)
    const clipped = String(body).trim().slice(0, 1500);
    params.set("body", clipped);
  }
  return `https://mail.google.com/mail/?${params.toString()}`;
}

export function buildMailtoUrl({ to = "", subject = "", body = "" } = {}) {
  const addr = encodeURIComponent(String(to || "").trim()).replace(/%40/g, "@");
  const qs = [];
  if (subject) qs.push(`subject=${encodeURIComponent(String(subject).trim())}`);
  if (body) qs.push(`body=${encodeURIComponent(String(body).trim().slice(0, 1500))}`);
  return `mailto:${addr}${qs.length ? "?" + qs.join("&") : ""}`;
}

export function isValidEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(email || "").trim());
}

export async function sendEmailDirect({ to, subject, body, replyTo } = {}) {
  const recipient = String(to || "").trim();
  const cleanSubject = String(subject || "").trim();
  const cleanBody = String(body || "").trim();

  if (!isValidEmail(recipient)) {
    throw new Error("A valid recipient email address is required.");
  }
  if (!cleanSubject) {
    throw new Error("Email subject cannot be empty.");
  }
  if (!cleanBody) {
    throw new Error("Email body cannot be empty.");
  }

  const cfg = getSmtpConfig();
  if (!cfg.configured) {
    return {
      sent: false,
      reason: "SMTP_NOT_CONFIGURED",
      message: "Direct SMTP is not configured yet. Set GMAIL_USER and GMAIL_APP_PASSWORD (or SMTP_HOST/SMTP_USER/SMTP_PASS) in .env / Render, or click Send via Gmail (Pre-filled) to send right now.",
    };
  }

  const transporter = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.secure,
    auth: {
      user: cfg.user,
      pass: cfg.pass,
    },
    connectionTimeout: 15000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });

  const safeFromName = cfg.fromName.replace(/["<>]/g, "").trim() || DEFAULT_FROM_NAME;
  const info = await transporter.sendMail({
    from: `"${safeFromName}" <${cfg.fromEmail}>`,
    to: recipient,
    replyTo: replyTo || cfg.fromEmail,
    subject: cleanSubject,
    text: cleanBody,
  });

  return {
    sent: true,
    provider: cfg.provider,
    messageId: info.messageId || null,
    accepted: info.accepted || [],
    fromEmail: cfg.fromEmail,
  };
}
