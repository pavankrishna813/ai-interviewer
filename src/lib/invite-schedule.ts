import { TRPCError } from "@trpc/server";

export type InviteAccessState = "NOT_STARTED" | "ACTIVE" | "EXPIRED";

export interface InviteScheduleEvaluation {
  hasSchedule: boolean;
  scheduledStartUtc: string | null;
  scheduledEndUtc: string | null;
  accessState: InviteAccessState;
  scheduleAllowed: boolean;
  secondsUntilStart: number | null;
  secondsRemaining: number | null;
}

function parseIsoTimestamp(raw: unknown): Date | null {
  if (typeof raw !== "string" || !raw.trim()) return null;
  const d = new Date(raw.trim());
  return Number.isNaN(d.getTime()) ? null : d;
}

function parseNotesObject(notes: string | null | undefined): Record<string, unknown> | null {
  if (!notes || typeof notes !== "string") return null;
  const trimmed = notes.trim();
  if (!trimmed.startsWith("{")) return null;
  try {
    const parsed = JSON.parse(trimmed);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

/**
 * Merges optional scheduledAt / expiresAt ISO timestamps into the candidate's `notes` JSON
 * so schedule windows are persisted cleanly without requiring extra database columns.
 */
export function mergeScheduleIntoNotes(
  notes: unknown,
  scheduledAt?: unknown,
  expiresAt?: unknown,
): { notes: string | null; error?: string } {
  const startRaw = typeof scheduledAt === "string" && scheduledAt.trim() ? scheduledAt.trim() : null;
  const endRaw = typeof expiresAt === "string" && expiresAt.trim() ? expiresAt.trim() : null;

  const startDate = startRaw ? parseIsoTimestamp(startRaw) : null;
  const endDate = endRaw ? parseIsoTimestamp(endRaw) : null;

  if (startRaw && !startDate) {
    return { notes: null, error: "Invalid scheduledAt timestamp" };
  }
  if (endRaw && !endDate) {
    return { notes: null, error: "Invalid expiresAt timestamp" };
  }
  if (startDate && endDate && endDate.getTime() <= startDate.getTime()) {
    return { notes: null, error: "expiresAt must be after scheduledAt" };
  }

  const cleanNotesStr = typeof notes === "string" ? notes.trim() || null : null;
  if (!startDate && !endDate) {
    return { notes: cleanNotesStr };
  }

  const parsedObj = parseNotesObject(cleanNotesStr);
  const merged: Record<string, unknown> = parsedObj
    ? { ...parsedObj }
    : cleanNotesStr
    ? { noteText: cleanNotesStr }
    : {};

  if (startDate) merged.scheduledStartUtc = startDate.toISOString();
  if (endDate) merged.scheduledEndUtc = endDate.toISOString();

  return { notes: JSON.stringify(merged) };
}

/**
 * Evaluates a candidate's scheduled access window against the current server UTC time.
 */
export function evaluateInviteSchedule(
  notes: string | null | undefined,
  nowMs: number = Date.now(),
): InviteScheduleEvaluation {
  const obj = parseNotesObject(notes);
  const startDate = parseIsoTimestamp(obj?.scheduledStartUtc ?? obj?.scheduledAt);
  const endDate = parseIsoTimestamp(obj?.scheduledEndUtc ?? obj?.expiresAt);

  if (!startDate && !endDate) {
    return {
      hasSchedule: false,
      scheduledStartUtc: null,
      scheduledEndUtc: null,
      accessState: "ACTIVE",
      scheduleAllowed: true,
      secondsUntilStart: null,
      secondsRemaining: null,
    };
  }

  const startIso = startDate ? startDate.toISOString() : null;
  const endIso = endDate ? endDate.toISOString() : null;

  if (startDate && nowMs < startDate.getTime()) {
    return {
      hasSchedule: true,
      scheduledStartUtc: startIso,
      scheduledEndUtc: endIso,
      accessState: "NOT_STARTED",
      scheduleAllowed: false,
      secondsUntilStart: Math.max(1, Math.ceil((startDate.getTime() - nowMs) / 1000)),
      secondsRemaining: null,
    };
  }

  if (endDate && nowMs > endDate.getTime()) {
    return {
      hasSchedule: true,
      scheduledStartUtc: startIso,
      scheduledEndUtc: endIso,
      accessState: "EXPIRED",
      scheduleAllowed: false,
      secondsUntilStart: null,
      secondsRemaining: 0,
    };
  }

  return {
    hasSchedule: true,
    scheduledStartUtc: startIso,
    scheduledEndUtc: endIso,
    accessState: "ACTIVE",
    scheduleAllowed: true,
    secondsUntilStart: null,
    secondsRemaining: endDate ? Math.max(0, Math.floor((endDate.getTime() - nowMs) / 1000)) : null,
  };
}

/**
 * Throws TRPCError FORBIDDEN when the candidate attempts to verify or start outside their window.
 */
export function assertInviteScheduleWindowOpen(
  notes: string | null | undefined,
  nowMs: number = Date.now(),
): InviteScheduleEvaluation {
  const evalRes = evaluateInviteSchedule(notes, nowMs);
  if (evalRes.accessState === "NOT_STARTED") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "Your interview has not started yet. Please join during your scheduled slot.",
    });
  }
  if (evalRes.accessState === "EXPIRED") {
    throw new TRPCError({
      code: "FORBIDDEN",
      message: "This interview invite link has expired because the scheduled time window has ended.",
    });
  }
  return evalRes;
}
