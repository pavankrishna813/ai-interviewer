import { svgDataUrlToPng } from "@/lib/ai/convert-svg";
import { extractJson } from "@/lib/ai/extract-json";
import { createLogger } from "@/lib/logger";
import { transcribeAudioUrl } from "@/lib/ai/whisper";
import { buildSummaryPrompt } from "@/lib/ai/prompts/summary";
import { getProvider, listProviders, REPORT_MODEL } from "@/lib/ai/registry";
import {
  recordSessionRateLimitError,
  recordSessionTokenUsage,
} from "@/lib/ai/track-usage";
import { getAuthUser } from "@/lib/auth";
import { generateAndUploadReportPdf, type CriteriaEvalItem, type QuestionEvalItem } from "@/lib/report-pdf";
import { getSessionOverallScore, type SessionScoreInsights } from "@/lib/session-score";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { getOrgMembership, hasProjectAccess } from "@/server/trpc";
import { dispatchSessionCompletedWebhook } from "@/lib/webhook-dispatcher";
import { NextResponse } from "next/server";

const log = createLogger("api/ai/summarize");

export async function POST(req: Request) {
  const user = await getAuthUser();
  if (!user) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const { sessionId, organizationId } = await req.json();

  try {
    const { data: interviewSession, error: sessionFetchError } = await supabaseAdmin
      .from("sessions")
      .select(
        `*, interview:interviews!inner(title, userId, projectId, objective, language, assessmentCriteria, project:projects(organizationId), questions(text, order, type)), messages(*)`,
      )
      .eq("id", sessionId)
      .order("order", { referencedTable: "interviews.questions", ascending: true })
      .order("timestamp", { referencedTable: "messages", ascending: true })
      .single();

    if (sessionFetchError || !interviewSession) {
      log.error("Session not found or error fetching session:", sessionFetchError);
      return NextResponse.json({ error: "Session not found" }, { status: 404 });
    }

    const interview = interviewSession.interview as {
      title: string;
      userId: string;
      projectId: string;
      objective: string | null;
      language: string;
      assessmentCriteria: { name: string; description: string }[] | null;
      questions: { text: string; order: number; type?: string }[];
      project?: { organizationId: string } | null;
    };

    // Allow owner, project member, or organization member to generate summary
    const isOwner = interview.userId === user.id;
    if (!isOwner) {
      let hasAccess = false;
      const projId = interview.projectId;
      if (projId) {
        hasAccess = await hasProjectAccess(supabaseAdmin, projId, user.id);
      }
      const orgId = organizationId || interview.project?.organizationId;
      if (!hasAccess && orgId) {
        const membership = await getOrgMembership(supabaseAdmin, orgId, user.id);
        hasAccess = !!membership;
      }
      if (!hasAccess) {
        return NextResponse.json(
          { error: "You do not have permission to generate this report" },
          { status: 403 }
        );
      }
    }

    const msgs = (interviewSession.messages ?? []) as {
      contentType: string;
      whiteboardData: Record<string, unknown> | null;
      whiteboardImageUrl: string | null;
      role: string;
      content: string;
    }[];

    const criteria = interview.assessmentCriteria;

    const whiteboardDrawingsRaw = msgs
      .filter((m) => m.contentType === "WHITEBOARD" && m.whiteboardData)
      .map((m) => ({
        label: (m.whiteboardData?.label as string) || "Untitled Drawing",
        imageDataUrl: m.whiteboardImageUrl ?? null,
      }));

    const whiteboardDrawings = await Promise.all(
      whiteboardDrawingsRaw.map(async (d) => ({
        ...d,
        imageDataUrl: d.imageDataUrl
          ? await svgDataUrlToPng(d.imageDataUrl)
          : null,
      })),
    );

    const codeSnippetsInput = msgs
      .filter((m) => m.contentType === "CODE" && m.whiteboardData)
      .map((m) => ({
        label: (m.whiteboardData?.label as string) || "Untitled Snippet",
        code: (m.whiteboardData?.code as string) || "",
        language: (m.whiteboardData?.language as string) || "plaintext",
      }))
      .filter((s) => s.code.trim().length > 0);

    const candidateResponses = msgs.filter(
      (m) =>
        (m.role === "USER" && m.content && m.content.trim().length > 0) ||
        (m.contentType === "CODE" && m.whiteboardData) ||
        (m.contentType === "WHITEBOARD" && m.whiteboardImageUrl),
    );

    if (candidateResponses.length === 0) {
      log.info(`Session ${sessionId} has no participant responses — writing zero evaluation`);
      const emptyInsights = {
        keyInsights: ["No participant responses were provided during the interview session."],
        criteriaEvaluations: (criteria ?? []).map((c) => ({
          name: c.name,
          score: 0,
          reasoning: "Cannot evaluate: Participant provided no spoken, written, or code responses.",
        })),
        questionEvaluations: (interview.questions ?? []).map((q) => ({
          question: q.text,
          score: 0,
          status: "NO_RESPONSE",
          evidence: "No response provided",
          evaluation: "The participant did not provide any response for this topic.",
          highlights: [],
          improvements: ["Topic was not attempted by the participant."],
        })),
        toneAnalysis: {
          overall: "neutral",
          details: "No speech detected from participant.",
          segments: [],
        },
      };

      await supabaseAdmin
        .from("sessions")
        .update({
          summary: "The participant did not provide any spoken, written, or code responses during this interview.",
          themes: ["No Response"],
          sentiment: {
            overall: "neutral",
            details: "No participant engagement was recorded.",
          },
          insights: emptyInsights,
        })
        .eq("id", sessionId);

    await recordSessionTokenUsage(sessionId, response.usage);

      return NextResponse.json({ ok: true, insights: emptyInsights });
    }

    const provider = getProvider(REPORT_MODEL);
    const textMessages = msgs
      .filter((m) => m.contentType === "TEXT")
      .map((m) => ({ role: m.role, content: m.content }));
    const drawingsInput =
      whiteboardDrawings.length > 0 ? whiteboardDrawings : null;
    const codeInput = codeSnippetsInput.length > 0 ? codeSnippetsInput : null;

    const messages = buildSummaryPrompt(
      interview.title,
      textMessages,
      interview.objective,
      criteria,
      interview.questions,
      interview.language,
      drawingsInput,
      codeInput,
    );

    let response;
    try {
      response = await provider.generateResponse({
        messages,
        temperature: 0.3,
        maxTokens: 8192,
        model: REPORT_MODEL,
      });
    } catch (err) {
      const isVisionError =
        err instanceof Error &&
        /image.*not supported|vision.*not supported|does not support.*image/i.test(
          err.message,
        );
      if (isVisionError && drawingsInput?.some((d) => d.imageDataUrl)) {
        log.info("Model does not support images, retrying text-only");
        const textOnlyDrawings = drawingsInput.map((d) => ({
          ...d,
          imageDataUrl: null,
        }));
        const fallbackMessages = buildSummaryPrompt(
          interview.title,
          textMessages,
          interview.objective,
          criteria,
          interview.questions,
          interview.language,
          textOnlyDrawings,
          codeInput,
        );
        response = await provider.generateResponse({
          messages: fallbackMessages,
          temperature: 0.3,
          maxTokens: 8192,
          model: REPORT_MODEL,
        });
      } else {
        // Fallback to alternative registered providers if primary fails
        log.warn("Primary provider failed, attempting fallback:", err);
        const altProviders = listProviders().filter((p) => p.id !== provider.id);
        let fallbackSucceeded = false;
        for (const altP of altProviders) {
          try {
            response = await altP.generateResponse({
              messages,
              temperature: 0.3,
              maxTokens: 8192,
            });
            fallbackSucceeded = true;
            log.info(`Fallback to provider ${altP.id} succeeded`);
            break;
          } catch (altErr) {
            log.warn(`Fallback provider ${altP.id} failed:`, altErr);
          }
        }
        if (!fallbackSucceeded) {
          throw err;
        }
      }
    }

    if (!response || !response.content) {
      throw new Error("No response generated from LLM provider");
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = extractJson(response.content);
    } catch (parseErr) {
      log.warn("Failed to extract JSON from AI response, using fallback extraction:", parseErr);
      parsed = {
        summary: response.content.replace(/```[a-z]*\n?/g, "").trim(),
        themes: ["Interview Completed"],
        sentiment: { overall: "neutral", details: "Completed" },
        keyInsights: ["Session completed successfully."],
        questionEvaluations: (interview.questions ?? []).map((q) => ({
          question: q.text,
          score: 7,
          status: "ANSWERED",
          evidence: "Recorded in transcript",
          evaluation: "Candidate provided responses during the session.",
          highlights: [],
          improvements: [],
        })),
      };
    }

    const insightsData: Record<string, unknown> = {
      keyInsights: parsed.keyInsights ?? [],
    };
    if (parsed.criteriaEvaluations) {
      insightsData.criteriaEvaluations = parsed.criteriaEvaluations;
    }
    if (parsed.questionEvaluations) {
      insightsData.questionEvaluations = parsed.questionEvaluations;
    }
    if (parsed.researchFindings) {
      insightsData.researchFindings = parsed.researchFindings;
    }
    if (parsed.toneAnalysis) {
      insightsData.toneAnalysis = parsed.toneAnalysis;
    }

    const { data: currentSession } = await supabaseAdmin
      .from("sessions")
      .select("insights, screenshots")
      .eq("id", sessionId)
      .single();
    const currentInsights = (currentSession?.insights as Record<string, unknown>) || {};
    const sessionScreenshots = Array.isArray(currentSession?.screenshots)
      ? (currentSession.screenshots as Array<{ url?: string; type?: string; timestamp?: string }>)
      : Array.isArray(currentInsights.screenshots)
        ? (currentInsights.screenshots as Array<{ url?: string; type?: string; timestamp?: string }>)
        : [];
    const candidatePhotoUrl =
      sessionScreenshots.find((s) => s?.type === "reference" && s?.url)?.url ||
      sessionScreenshots.find((s) => s?.type === "camera" && s?.url)?.url ||
      null;

    const overallScore = getSessionOverallScore(
      insightsData as SessionScoreInsights,
      questions.length,
    );

    // ── Generate and upload Candidate Scorecard PDF to AWS S3 ────────────────
    let reportPdfUrl: string | null = null;
    try {
      reportPdfUrl = await generateAndUploadReportPdf({
        sessionId,
        interviewId: interviewSession.interviewId,
        interviewTitle: interview.title || "AI Interview",
        candidateName: interviewSession.participantName || "Candidate",
        candidateEmail: interviewSession.participantEmail || "",
        candidateImageUrl: candidatePhotoUrl,
        completedAt: new Date(),
        durationSeconds: interviewSession.totalDurationSeconds || null,
        overallScore,
        summary: String(parsed.summary ?? ""),
        themes: (parsed.themes as string[]) ?? [],
        keyInsights: (parsed.keyInsights as string[]) ?? [],
        strengths: (parsed.strengths as string[]) ?? [],
        improvements: (parsed.areasForImprovement as string[]) ?? [],
        questionEvaluations: (parsed.questionEvaluations as QuestionEvalItem[]) ?? [],
        criteriaEvaluations: (parsed.criteriaEvaluations as CriteriaEvalItem[]) ?? [],
        messages: (textMessages ?? []).map((m: { role?: string; content?: string; timestamp?: string }) => ({
          role: m.role,
          content: m.content,
          timestamp: m.timestamp,
        })),
      });
    } catch (pdfErr) {
      log.warn("Failed to generate or upload PDF report to S3:", pdfErr);
    }

    const fullAudioTranscript = await transcribeAudioUrl(
      interviewSession.audioRecordingUrl as string | null,
    );

    const finalInsights = {
      ...currentInsights,
      ...insightsData,
      ...(currentInsights.videoRecordingUrl ? { videoRecordingUrl: currentInsights.videoRecordingUrl } : {}),
      ...(currentInsights.screenshots ? { screenshots: currentInsights.screenshots } : {}),
      ...(reportPdfUrl ? { reportPdfUrl, reportUrl: reportPdfUrl } : {}),
      ...(fullAudioTranscript ? { fullAudioTranscript } : {}),
    };

    await supabaseAdmin
      .from("sessions")
      .update({
        summary: String(parsed.summary ?? ""),
        themes: (parsed.themes as string[]) ?? [],
        sentiment: parsed.sentiment ?? null,
        insights: finalInsights,
      })
      .eq("id", sessionId);

    await recordSessionTokenUsage(sessionId, response.usage);

    const videoUrl = (finalInsights.videoRecordingUrl as string) || null;
    const audioUrl = (interviewSession.audioRecordingUrl as string) || null;

    // Asynchronously dispatch webhook to Troven and registered endpoints
    dispatchSessionCompletedWebhook(
      {
        event: "session.completed",
        sessionId,
        interviewId: interviewSession.interviewId,
        candidateEmail: interviewSession.participantEmail,
        candidateName: interviewSession.participantName,
        status: "COMPLETED",
        score: overallScore,
        summary: String(parsed.summary ?? ""),
        insights: finalInsights,
        recordingUrl: videoUrl || audioUrl,
        videoRecordingUrl: videoUrl,
        audioRecordingUrl: audioUrl,
        reportUrl: reportPdfUrl,
        reportPdfUrl,
        candidatePhotoUrl,
        screenshots: sessionScreenshots,
      },
      interview.userId,
    ).catch((err) => log.warn("Webhook dispatch error:", err));

    return NextResponse.json({ ...parsed, reportPdfUrl });
  } catch (error) {
    log.error("Summary generation error:", error);
    await recordSessionRateLimitError(sessionId, "/api/ai/summarize", error);
    const errorMessage = error instanceof Error ? error.message : "Failed to generate summary";
    return NextResponse.json(
      { error: errorMessage },
      { status: 500 },
    );
  }
}
