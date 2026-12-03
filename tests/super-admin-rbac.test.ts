import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { isSuperAdminIdentity, parseSuperAdminEmails } from "@/lib/super-admin";
import {
  getSmtpConfig,
  isSmtpConfigured,
  sendOrgAccountWelcomeEmail,
} from "@/lib/email/smtp";

describe("super-admin identity rules", () => {
  it("parses SUPER_ADMIN_EMAILS case-insensitively", () => {
    const parsed = parseSuperAdminEmails(" Admin@Troven.in , owner@company.com ");
    assert.equal(parsed.has("admin@troven.in"), true);
    assert.equal(parsed.has("owner@company.com"), true);
    assert.equal(parsed.has("other@company.com"), false);
  });

  it("grants super admin when profile role is ADMIN", () => {
    assert.equal(
      isSuperAdminIdentity({
        role: "ADMIN",
        email: "user@example.com",
        envEmails: "",
      }),
      true,
    );
  });

  it("grants super admin when email is listed in SUPER_ADMIN_EMAILS", () => {
    assert.equal(
      isSuperAdminIdentity({
        role: "USER",
        email: "Super@Troven.in",
        envEmails: "super@troven.in",
      }),
      true,
    );
  });

  it("denies super admin for regular organization accounts", () => {
    assert.equal(
      isSuperAdminIdentity({
        role: "USER",
        email: "org@acme.com",
        envEmails: "super@troven.in",
      }),
      false,
    );
    assert.equal(
      isSuperAdminIdentity({
        role: "ENTERPRISE",
        email: "org@acme.com",
        envEmails: "",
      }),
      false,
    );
  });
});

describe("SMTP registration email helper", () => {
  const prevEnv: Record<string, string | undefined> = {};

  beforeEach(() => {
    for (const key of [
      "SMTP_HOST",
      "SMTP_PORT",
      "SMTP_SECURE",
      "SMTP_USER",
      "SMTP_PASS",
      "SMTP_FROM",
      "SMTP_DISABLED",
    ]) {
      prevEnv[key] = process.env[key];
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  });

  it("reports unconfigured and skips sending emails when SMTP credentials are absent", async () => {
    assert.equal(isSmtpConfigured(), false);
    assert.equal(getSmtpConfig(), null);

    const res = await sendOrgAccountWelcomeEmail({
      to: "org@acme.com",
      name: "Acme Admin",
      organizationName: "Acme Corp",
      loginUrl: "https://interview.troven.in/login",
      temporaryPassword: "TempPassword123!",
    });

    assert.equal(res.sent, false);
    assert.equal(res.skipped, true);
    assert.match(res.reason ?? "", /not configured/i);
  });

  it("reads full SMTP config when host, user, and pass are set and not disabled", () => {
    process.env.SMTP_HOST = "email-smtp.ap-south-1.amazonaws.com";
    process.env.SMTP_PORT = "465";
    process.env.SMTP_USER = "smtp-user";
    process.env.SMTP_PASS = "smtp-pass";
    process.env.SMTP_FROM = "Troven <noreply@troven.in>";

    assert.equal(isSmtpConfigured(), true);
    const cfg = getSmtpConfig();
    assert.ok(cfg);
    assert.equal(cfg.host, "email-smtp.ap-south-1.amazonaws.com");
    assert.equal(cfg.port, 465);
    assert.equal(cfg.secure, true);
    assert.equal(cfg.from, "Troven <noreply@troven.in>");

    process.env.SMTP_DISABLED = "true";
    assert.equal(isSmtpConfigured(), false);
  });
});
