import { NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { generateAndUploadReportPdf, type CriteriaEvalItem, type QuestionEvalItem } from "@/lib/report-pdf";
import { getSessionOverallScore, type SessionScoreInsights } from "@/lib/session-score";

export async function GET(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const { id: sessionId } = await params;

  if (!sessionId) {
    return NextResponse.json({ error: "Session ID required" }, { status: 400 });
  }

  // Fetch session and candidate details
  const { data: session, error } = await supabaseAdmin
    .from("sessions")
    .select(
      "id, status, summary, themes, insights, totalDurationSeconds, completedAt, createdAt, interview:interviews(id, title)",
    )
    .eq("id", sessionId)
    .maybeSingle();

  if (error || !session) {
    return NextResponse.json({ error: "Session not found" }, { status: 404 });
  }

  const insights = (session.insights as Record<string, unknown>) || {};
  let pdfUrl = (insights.reportPdfUrl as string) || (insights.reportUrl as string) || null;

  // 1. If PDF is already uploaded to S3, redirect directly
  if (pdfUrl && pdfUrl.startsWith("http")) {
    return NextResponse.redirect(pdfUrl, 307);
  }

  // 2. If not yet generated, build on the fly and upload to AWS S3
  const rawInterview = session.interview;
  const interview = (Array.isArray(rawInterview) ? rawInterview[0] : rawInterview) as { id?: string; title?: string } | null;

  // Resolve candidate details
  const { data: candidate } = await supabaseAdmin
    .from("candidates")
    .select("name, email")
    .eq("sessionId", sessionId)
    .maybeSingle();

  const rawScore = getSessionOverallScore(insights as SessionScoreInsights);

  // Fetch conversation transcript messages
  const { data: messages } = await supabaseAdmin
    .from("messages")
    .select("role, content, timestamp")
    .eq("sessionId", sessionId)
    .order("timestamp", { ascending: true });

  try {
    pdfUrl = await generateAndUploadReportPdf({
      sessionId: session.id,
      interviewId: interview?.id || "",
      interviewTitle: interview?.title || "AI Technical Interview",
      candidateName: candidate?.name || "Candidate",
      candidateEmail: candidate?.email || "",
      completedAt: session.completedAt || session.createdAt,
      durationSeconds: session.totalDurationSeconds,
      overallScore: rawScore,
      summary: session.summary,
      themes: session.themes,
      strengths: (insights.strengths as string[]) || (insights.keyInsights as string[]) || [],
      improvements: (insights.areasForImprovement as string[]) || [],
      questionEvaluations: (insights.questionEvaluations as QuestionEvalItem[]) || [],
      criteriaEvaluations: (insights.criteriaEvaluations as CriteriaEvalItem[]) || [],
      messages: (messages ?? []).map((m: { role?: string; content?: string; timestamp?: string }) => ({
        role: m.role,
        content: m.content,
        timestamp: m.timestamp,
      })),
    });

    if (pdfUrl) {
      // Cache in Supabase so subsequent visits redirect instantly
      await supabaseAdmin
        .from("sessions")
        .update({
          insights: {
            ...insights,
            reportPdfUrl: pdfUrl,
            reportUrl: pdfUrl,
          },
        })
        .eq("id", sessionId);

      return NextResponse.redirect(pdfUrl, 307);
    }
  } catch (err) {
    console.error("Error generating report PDF on-demand:", err);
  }

  // Fallback direct S3 bucket URL
  const fallbackS3 = `https://trovenapp.s3.ap-south-1.amazonaws.com/reports/${sessionId}_report.pdf`;
  return NextResponse.redirect(fallbackS3, 307);
}
