import { SESClient, SendEmailCommand } from "@aws-sdk/client-ses";
import nodemailer from "nodemailer";

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
}

export interface SendEmailResult {
  sent: boolean;
  skipped?: boolean;
  reason?: string;
  messageId?: string;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function getSmtpConfig(): SmtpConfig | null {
  if (process.env.SMTP_DISABLED === "true") {
    return null;
  }
  const host = process.env.SMTP_HOST?.trim();
  const user = process.env.SMTP_USER?.trim();
  const pass = process.env.SMTP_PASS?.trim();
  if (!host || !user || !pass) {
    return null;
  }

  const parsedPort = Number(process.env.SMTP_PORT || "587");
  const port = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 587;
  const secure =
    process.env.SMTP_SECURE === "true" ||
    (process.env.SMTP_SECURE !== "false" && port === 465);
  const from = process.env.SMTP_FROM?.trim() || `Troven AI Interview <${user}>`;

  return { host, port, secure, user, pass, from };
}

export function isSmtpConfigured(): boolean {
  return getSmtpConfig() !== null;
}

export async function sendEmail(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
}): Promise<SendEmailResult> {
  const sesAccessKey = process.env.SES_ACCESS_KEY_ID?.trim();
  const sesSecretKey = process.env.SES_SECRET_ACCESS_KEY?.trim();
  const sesRegion = process.env.SES_REGION?.trim() || "us-east-1";
  const from =
    process.env.SMTP_FROM?.trim() || "Troven AI Interview <info@thesmartbridge.com>";

  if (sesAccessKey && sesSecretKey) {
    try {
      const ses = new SESClient({
        region: sesRegion,
        credentials: {
          accessKeyId: sesAccessKey,
          secretAccessKey: sesSecretKey,
        },
      });
      const res = await ses.send(
        new SendEmailCommand({
          Source: from,
          Destination: { ToAddresses: [params.to] },
          Message: {
            Subject: { Data: params.subject, Charset: "UTF-8" },
            Body: {
              Text: { Data: params.text, Charset: "UTF-8" },
              Html: { Data: params.html, Charset: "UTF-8" },
            },
          },
        }),
      );
      return { sent: true, messageId: res.MessageId };
    } catch (err) {
      const reason = err instanceof Error ? err.message : "Failed to send email";
      console.warn("[SES] Email dispatch failed:", reason);
      return { sent: false, reason };
    }
  }

  const config = getSmtpConfig();
  if (!config) {
    return {
      sent: false,
      skipped: true,
      reason: "SMTP credentials not configured",
    };
  }

  try {
    const transporter = nodemailer.createTransport({
      host: config.host,
      port: config.port,
      secure: config.secure,
      auth: {
        user: config.user,
        pass: config.pass,
      },
    });

    const info = await transporter.sendMail({
      from: config.from,
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html,
    });

    return {
      sent: true,
      messageId: info.messageId,
    };
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Failed to send email";
    console.warn("[SMTP] Email dispatch failed:", reason);
    return {
      sent: false,
      reason,
    };
  }
}

export async function sendOrgAccountWelcomeEmail(params: {
  to: string;
  name: string;
  organizationName: string;
  loginUrl: string;
  temporaryPassword?: string;
}): Promise<SendEmailResult> {
  const safeName = escapeHtml(params.name);
  const safeOrg = escapeHtml(params.organizationName);
  const safeEmail = escapeHtml(params.to);
  const safeUrl = escapeHtml(params.loginUrl);
  const safePass = params.temporaryPassword
    ? escapeHtml(params.temporaryPassword)
    : null;

  const subject = `Your Troven AI Interview account for ${params.organizationName}`;

  const textLines = [
    `Hello ${params.name},`,
    "",
    `Your organization account for "${params.organizationName}" has been created on Troven AI Interview.`,
    "",
    `Login URL: ${params.loginUrl}`,
    `Email: ${params.to}`,
    ...(params.temporaryPassword
      ? [`Temporary Password: ${params.temporaryPassword}`]
      : []),
    "",
    "Please sign in and change your password after your first login.",
  ];

  const html = `
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; color: #111827;">
      <h2 style="margin: 0 0 12px; font-size: 20px; color: #111827;">Welcome to Troven AI Interview</h2>
      <p style="margin: 0 0 16px; line-height: 1.5; color: #374151;">
        Hello ${safeName},<br />
        Your organization account for <strong>${safeOrg}</strong> is ready.
      </p>
      <div style="background: #f9fafb; border: 1px solid #e5e7eb; border-radius: 8px; padding: 16px; margin-bottom: 20px;">
        <p style="margin: 0 0 8px; font-size: 14px;"><strong>Login URL:</strong> <a href="${safeUrl}" style="color: #2563eb;">${safeUrl}</a></p>
        <p style="margin: 0 0 8px; font-size: 14px;"><strong>Email:</strong> ${safeEmail}</p>
        ${safePass ? `<p style="margin: 0; font-size: 14px;"><strong>Temporary Password:</strong> <code style="background: #eef2ff; padding: 2px 6px; border-radius: 4px;">${safePass}</code></p>` : ""}
      </div>
      <p style="margin: 0; font-size: 13px; color: #6b7280;">
        For security, please change your password from Account Settings after signing in.
      </p>
    </div>
  `.trim();

  return sendEmail({
    to: params.to,
    subject,
    html,
    text: textLines.join("\n"),
  });
}
