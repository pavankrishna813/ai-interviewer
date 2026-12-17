import crypto from "crypto";

const OTP_TTL_MS = 10 * 60 * 1000; // 10 minutes
const VERIFIED_TTL_MS = 30 * 60 * 1000; // 30 minutes

function getSecret(): string {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.NEXTAUTH_SECRET ||
    process.env.OPENAI_API_KEY ||
    "troven-interview-otp-secret"
  );
}

function sign(payload: string): string {
  return crypto.createHmac("sha256", getSecret()).update(payload).digest("hex");
}

export function createOtpChallenge(email: string, interviewSlug: string) {
  const normalizedEmail = email.trim().toLowerCase();
  const otp = String(crypto.randomInt(100000, 999999));
  const expiresAt = Date.now() + OTP_TTL_MS;
  const sig = sign(`otp:${normalizedEmail}:${interviewSlug}:${otp}:${expiresAt}`);
  const challengeToken = Buffer.from(
    JSON.stringify({ email: normalizedEmail, interviewSlug, expiresAt, sig }),
  ).toString("base64url");

  return { otp, challengeToken };
}

export function verifyOtpAndIssueToken(
  email: string,
  interviewSlug: string,
  otp: string,
  challengeToken: string,
): string | null {
  try {
    const parsed = JSON.parse(
      Buffer.from(challengeToken, "base64url").toString("utf8"),
    ) as { email: string; interviewSlug: string; expiresAt: number; sig: string };

    const normalizedEmail = email.trim().toLowerCase();
    if (
      parsed.email !== normalizedEmail ||
      parsed.interviewSlug !== interviewSlug ||
      Date.now() > parsed.expiresAt
    ) {
      return null;
    }

    const expectedSig = sign(
      `otp:${normalizedEmail}:${interviewSlug}:${otp.trim()}:${parsed.expiresAt}`,
    );
    if (
      !crypto.timingSafeEqual(
        Buffer.from(parsed.sig, "hex"),
        Buffer.from(expectedSig, "hex"),
      )
    ) {
      return null;
    }

    const verifiedExpiresAt = Date.now() + VERIFIED_TTL_MS;
    const verifiedSig = sign(
      `verified:${normalizedEmail}:${interviewSlug}:${verifiedExpiresAt}`,
    );
    return Buffer.from(
      JSON.stringify({
        email: normalizedEmail,
        interviewSlug,
        expiresAt: verifiedExpiresAt,
        sig: verifiedSig,
      }),
    ).toString("base64url");
  } catch {
    return null;
  }
}

export function verifyEmailToken(
  email: string,
  interviewSlug: string,
  verifiedToken: string,
): boolean {
  try {
    const parsed = JSON.parse(
      Buffer.from(verifiedToken, "base64url").toString("utf8"),
    ) as { email: string; interviewSlug: string; expiresAt: number; sig: string };

    const normalizedEmail = email.trim().toLowerCase();
    if (
      parsed.email !== normalizedEmail ||
      parsed.interviewSlug !== interviewSlug ||
      Date.now() > parsed.expiresAt
    ) {
      return false;
    }

    const expectedSig = sign(
      `verified:${normalizedEmail}:${interviewSlug}:${parsed.expiresAt}`,
    );
    return crypto.timingSafeEqual(
      Buffer.from(parsed.sig, "hex"),
      Buffer.from(expectedSig, "hex"),
    );
  } catch {
    return false;
  }
}
