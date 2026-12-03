import { assertInterviewProjectAccess } from "@/app/api/v1/_lib/interview-access";
import {
    apiError,
    isAuthError,
    validateApiKey,
} from "@/lib/api-key-auth";
import { nanoid } from "@/lib/id";
import { evaluateInviteSchedule, mergeScheduleIntoNotes } from "@/lib/invite-schedule";
import { getSessionOverallScore, type SessionScoreInsights } from "@/lib/session-score";
import { supabaseAdmin } from "@/lib/supabase/admin";

const APP_BASE = process.env.NEXT_PUBLIC_APP_URL ?? "https://interview.troven.in";

type CandidateInput = {
  name?: unknown;
  email?: unknown;
  phone?: unknown;
  notes?: unknown;
  scheduledAt?: unknown;
  expiresAt?: unknown;
};

function normalizeCandidateInput(raw: unknown): CandidateInput | null {
  if (!raw || typeof raw !== "object") return null;
  return raw as CandidateInput;
}

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await validateApiKey(request);
  if (isAuthError(auth)) return auth;

  const { id: interviewId } = await params;

  const access = await assertInterviewProjectAccess(interviewId, auth.projectIds);
  if (access instanceof Response) return access;

  const { data: candidates, error } = await supabaseAdmin
    .from("candidates")
    .select(
      "id, name, email, phone, notes, inviteToken, sessionId, createdAt, session:sessions(id, status, insights, totalDurationSeconds, audioRecordingUrl, completedAt)",
    )
    .eq("interviewId", interviewId)
    .order("createdAt", { ascending: false });

  if (error) {
    return apiError("INTERNAL_ERROR", error.message, 500);
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const formattedCandidates = (candidates ?? []).map((c: any) => {
    const sess = Array.isArray(c.session) ? c.session[0] : c.session;
    const insights = (sess?.insights as Record<string, unknown>) || {};
    const rawScore = sess ? getSessionOverallScore(sess.insights as SessionScoreInsights) : null;
    const score = rawScore !== null ? Math.round(rawScore <= 10 ? rawScore * 10 : rawScore) : null;
    const videoRecordingUrl = (insights.videoRecordingUrl as string) || null;
    const audioRecordingUrl = (sess?.audioRecordingUrl as string) || null;
    const recordingUrl = videoRecordingUrl || audioRecordingUrl;
    const reportPdfUrl = (insights.reportPdfUrl as string) || (insights.reportUrl as string) || null;
    const directReportUrl = reportPdfUrl || (c.sessionId ? `${APP_BASE}/report/${c.sessionId}` : null);

    let status = "invited";
    if (sess) {
      if (sess.status === "COMPLETED") {
        status = "completed";
      } else if (sess.status === "IN_PROGRESS") {
        status = "in_progress";
      } else {
        status = sess.status?.toLowerCase() || "invited";
      }
    } else if (c.sessionId) {
      status = "in_progress";
    }

    const schedule = evaluateInviteSchedule(c.notes);

    return {
      id: c.id,
      name: c.name,
      email: c.email,
      phone: c.phone,
      notes: c.notes,
      inviteToken: c.inviteToken,
      sessionId: c.sessionId,
      status,
      score,
      rawScore,
      durationSeconds: sess?.totalDurationSeconds ?? null,
      completedAt: sess?.completedAt ?? null,
      recordingUrl,
      reportPdfUrl,
      reportUrl: directReportUrl,
      createdAt: c.createdAt,
      scheduledAt: schedule.scheduledStartUtc,
      expiresAt: schedule.scheduledEndUtc,
      accessState: status === "completed" ? "COMPLETED" : schedule.accessState,
      inviteUrl: c.inviteToken ? `${APP_BASE}/i/invite/${c.inviteToken}` : null,
    };
  });

  return Response.json({ data: formattedCandidates });
}

export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const auth = await validateApiKey(request);
  if (isAuthError(auth)) return auth;

  const { id: interviewId } = await params;

  const access = await assertInterviewProjectAccess(interviewId, auth.projectIds);
  if (access instanceof Response) return access;

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return apiError("BAD_REQUEST", "Invalid JSON body", 400);
  }

  const rawItems = Array.isArray(body) ? body : [body];
  if (rawItems.length === 0) {
    return apiError("BAD_REQUEST", "At least one candidate is required", 400);
  }
  if (rawItems.length > 500) {
    return apiError("BAD_REQUEST", "Maximum 500 candidates per request", 400);
  }

  const rows: {
    interviewId: string;
    name: string;
    email: string | null;
    phone: string | null;
    notes: string | null;
    inviteToken: string;
  }[] = [];

  for (const item of rawItems) {
    const c = normalizeCandidateInput(item);
    if (!c) {
      return apiError("BAD_REQUEST", "Each candidate must be an object", 400);
    }

    const name =
      typeof c.name === "string" ? c.name.trim() : "";
    const emailRaw = typeof c.email === "string" ? c.email.trim().toLowerCase() : "";
    const phone = typeof c.phone === "string" ? c.phone.trim() || null : null;
    const merged = mergeScheduleIntoNotes(c.notes, c.scheduledAt, c.expiresAt);
    if (merged.error) {
      return apiError("BAD_REQUEST", merged.error, 400);
    }

    rows.push({
      interviewId,
      name,
      email: emailRaw || null,
      phone,
      notes: merged.notes,
      inviteToken: nanoid(12),
    });
  }

  const { data: created, error } = await supabaseAdmin
    .from("candidates")
    .insert(rows)
    .select(
      "id, name, email, phone, notes, inviteToken, sessionId, createdAt, updatedAt",
    );

  if (error) {
    return apiError("INTERNAL_ERROR", error.message, 500);
  }

  const data = (created ?? []).map((row) => ({
    ...row,
    inviteUrl: `${APP_BASE}/i/invite/${row.inviteToken as string}`,
  }));

  return Response.json({ data });
}
