import { isSuperAdminIdentity } from "@/lib/super-admin";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { NextResponse } from "next/server";

function estimateInrCost(inputTokens: number, outputTokens: number): number {
  const usd = (inputTokens / 1_000_000) * 10 + (outputTokens / 1_000_000) * 20;
  return Math.round(usd * 85 * 100) / 100;
}

export async function GET(req: Request) {
  try {
    const supabase = await createClient();
    const {
      data: { user },
    } = await supabase.auth.getUser();

    if (!user) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }

    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("role, email")
      .eq("id", user.id)
      .single();

    if (
      !isSuperAdminIdentity({
        role: profile?.role,
        email: profile?.email ?? user.email,
        envEmails: process.env.SUPER_ADMIN_EMAILS,
      })
    ) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const { searchParams } = new URL(req.url);
    const range = searchParams.get("range") || "all";

    let query = supabaseAdmin
      .from("sessions")
      .select(
        "id, status, participantName, participantEmail, totalDurationSeconds, createdAt, insights, interview:interviews(id, title, project:projects(id, organization:organizations(id, name)))",
      )
      .order("createdAt", { ascending: false });

    if (range === "today") {
      const start = new Date();
      start.setUTCHours(0, 0, 0, 0);
      query = query.gte("createdAt", start.toISOString());
    } else if (range === "7d") {
      query = query.gte("createdAt", new Date(Date.now() - 7 * 86400_000).toISOString());
    } else if (range === "30d") {
      query = query.gte("createdAt", new Date(Date.now() - 30 * 86400_000).toISOString());
    }

    const { data: sessions, error } = await query;

    if (error) {
      return NextResponse.json({ error: error.message }, { status: 500 });
    }

    const orgMap = new Map<
      string,
      { id: string; name: string; sessions: number; inputTokens: number; outputTokens: number; totalTokens: number }
    >();
    const interviewMap = new Map<
      string,
      { id: string; title: string; orgName: string; sessions: number; inputTokens: number; outputTokens: number; totalTokens: number }
    >();
    const bySession: Array<{
      id: string;
      candidateName: string;
      candidateEmail: string;
      interviewTitle: string;
      orgName: string;
      durationSeconds: number | null;
      createdAt: string;
      inputTokens: number;
      outputTokens: number;
      totalTokens: number;
      costInr: number;
    }> = [];

    let totalInput = 0;
    let totalOutput = 0;
    let totalTokens = 0;
    let trackedSessions = 0;

    for (const s of sessions ?? []) {
      const ins = (s.insights as Record<string, unknown> | null) ?? {};
      const tu = ins.tokenUsage as
        | { inputTokens?: number; outputTokens?: number; totalTokens?: number }
        | undefined;
      if (!tu || !tu.totalTokens) continue;

      trackedSessions += 1;
      const inTok = tu.inputTokens ?? 0;
      const outTok = tu.outputTokens ?? 0;
      const totTok = tu.totalTokens ?? inTok + outTok;

      totalInput += inTok;
      totalOutput += outTok;
      totalTokens += totTok;

      const interview = s.interview as unknown as {
        id: string;
        title: string;
        project?: { organization?: { id: string; name: string } | null } | null;
      } | null;

      const orgId = interview?.project?.organization?.id ?? "unknown";
      const orgName = interview?.project?.organization?.name ?? "Unknown Organization";

      const orgEntry = orgMap.get(orgId) ?? {
        id: orgId,
        name: orgName,
        sessions: 0,
        inputTokens: 0,
        outputTokens: 0,
        totalTokens: 0,
      };
      orgEntry.sessions += 1;
      orgEntry.inputTokens += inTok;
      orgEntry.outputTokens += outTok;
      orgEntry.totalTokens += totTok;
      orgMap.set(orgId, orgEntry);

      if (interview?.id) {
        const ivEntry = interviewMap.get(interview.id) ?? {
          id: interview.id,
          title: interview.title,
          orgName,
          sessions: 0,
          inputTokens: 0,
          outputTokens: 0,
          totalTokens: 0,
        };
        ivEntry.sessions += 1;
        ivEntry.inputTokens += inTok;
        ivEntry.outputTokens += outTok;
        ivEntry.totalTokens += totTok;
        interviewMap.set(interview.id, ivEntry);
      }

      bySession.push({
        id: s.id,
        candidateName: (s.participantName as string) || "Unknown",
        candidateEmail: (s.participantEmail as string) || "",
        interviewTitle: interview?.title || "Unknown Interview",
        orgName,
        durationSeconds: (s.totalDurationSeconds as number | null) ?? null,
        createdAt: s.createdAt as string,
        inputTokens: inTok,
        outputTokens: outTok,
        totalTokens: totTok,
        costInr: estimateInrCost(inTok, outTok),
      });
    }

    return NextResponse.json({
      totals: {
        trackedSessions,
        totalSessions: sessions?.length ?? 0,
        inputTokens: totalInput,
        outputTokens: totalOutput,
        totalTokens,
        avgTokensPerSession: trackedSessions > 0 ? Math.round(totalTokens / trackedSessions) : 0,
        estCostInr: estimateInrCost(totalInput, totalOutput),
      },
      byOrganization: Array.from(orgMap.values())
        .map((o) => ({ ...o, costInr: estimateInrCost(o.inputTokens, o.outputTokens) }))
        .sort((a, b) => b.totalTokens - a.totalTokens),
      byInterview: Array.from(interviewMap.values())
        .map((iv) => ({ ...iv, costInr: estimateInrCost(iv.inputTokens, iv.outputTokens) }))
        .sort((a, b) => b.totalTokens - a.totalTokens),
      bySession: bySession.slice(0, 100),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to load token usage" },
      { status: 500 },
    );
  }
}
