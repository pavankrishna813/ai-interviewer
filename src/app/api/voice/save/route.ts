import { svgDataUrlToPng } from "@/lib/ai/convert-svg";
import { extractJson } from "@/lib/ai/extract-json";
import { buildSummaryPrompt } from "@/lib/ai/prompts/summary";
import { getProvider, REPORT_MODEL } from "@/lib/ai/registry";
import { recordSessionTokenUsage } from "@/lib/ai/track-usage";
import { createLogger } from "@/lib/logger";
import { supabaseAdmin } from "@/lib/supabase/admin";
import { NextResponse } from "next/server";
import { createHash, randomUUID } from "node:crypto";
import { handleVoiceSave, type CompletionSession, type ProgressSession, type VoiceSaveOps, type VoiceSavePayload } from "./logic";

const log = createLogger("api/voice/save");
const voiceSaveOps: VoiceSaveOps = {
  async insertMessages(sessionId, messages, complete) {
    const legacyBatch = complete && messages.some((message) => !message.id)
      ? JSON.stringify([sessionId, messages])
      : null;
    const rows = messages.map((message, index) => ({
      id: message.id ?? (legacyBatch ? legacyMessageId(legacyBatch, index) : randomUUID()),
      sessionId,
      role: message.role === "user" ? ("USER" as const) : ("ASSISTANT" as const),
      content: message.content,
      contentType: "TEXT" as const,
      questionId: message.questionId || null,
      wordCount: message.content.split(/\s+/).length,
      transcription: message.source === "chat" ? "chat" : null,
    }));
    const { error } = await supabaseAdmin.from("messages").upsert(rows, {
      onConflict: "id",
      ignoreDuplicates: true,
    });
    if (error) throw error;
  },
  async loadSessionForCompletion(sessionId) {
    const { data, error } = await supabaseAdmin
      .from("sessions")
      .select(
        `*, interview:interviews!inner(title, objective, language, userId, projectId, assessmentCriteria, questions(text, order, type))`,
      )
      .eq("id", sessionId)
      .order("order", {
        referencedTable: "interviews.questions",
        ascending: true,
      })
      .maybeSingle();

    if (error) throw error;
    return (data as CompletionSession | null) ?? null;
  },
  async loadFirstMessageTimestamp(sessionId) {
    const { data, error } = await supabaseAdmin
      .from("messages")
      .select("timestamp")
      .eq("sessionId", sessionId)
      .order("timestamp", { ascending: true })
      .limit(1)
      .maybeSingle();

    if (error) throw error;
    return (data?.timestamp as string | undefined) ?? null;
  },
  async loadSessionForProgress(sessionId) {
    const { data, error } = await supabaseAdmin
      .from("sessions")
      .select(`*, interview:interviews!inner(questions(*))`)
      .eq("id", sessionId)
      .order("order", {
        referencedTable: "interviews.questions",
        ascending: true,
      })
      .maybeSingle();

    if (error) throw error;
    return (data as ProgressSession | null) ?? null;
  },
  async updateSession(sessionId, payload) {
    const query = supabaseAdmin.from("sessions").update(payload).eq("id", sessionId);
    if (payload.status === "COMPLETED") query.neq("status", "COMPLETED");
    const { data, error } = await query.select("id").maybeSingle();
    if (error) throw error;
    return Boolean(data);
  },
  generateSummary,
  log,
  now: () => new Date(),
};

// Older clients omit IDs. Identical final payloads still need stable row IDs.
function legacyMessageId(batch: string, index: number): string {
  const hex = createHash("sha256").update(batch).update(String(index)).digest("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

/**
 * POST /api/voice/save
 * Save voice interview messages, optionally complete the session,
 * and fire-and-forget an AI summary/analysis so the interviewee isn't blocked.
 */
export async function POST(req: Request) {
  const payload = (await req.json()) as VoiceSavePayload;
  const result = await handleVoiceSave(payload, voiceSaveOps);
  return NextResponse.json(result.body, { status: result.status });
}

async function generateSummary(
  sessionId: string,
  interviewTitle: string,
  objective?: string | null,
  language?: string | null,
  questions?: { text: string; order: number; type?: string }[] | null,
  assessmentCriteria?: { name: string; description: string }[] | null,
): Promise<void> {
  try {
    const { data: allMessages } = await supabaseAdmin
      .from("messages")
      .select("*")
      .eq("sessionId", sessionId)
      .order("timestamp", { ascending: true });

    if (!allMessages || allMessages.length === 0) {
      log.info("No messages to summarize");
      return;
    }

    const candidateResponses = allMessages.filter(
      (m) =>
        (m.role === "USER" && m.content && m.content.trim().length > 0) ||
        (m.contentType === "CODE" && m.whiteboardData) ||
        (m.contentType === "WHITEBOARD" && m.whiteboardImageUrl),
    );

    if (candidateResponses.length === 0) {
      log.info(`Session ${sessionId} has no participant responses — writing zero evaluation`);
      const emptyInsights = {
        keyInsights: ["No participant responses were provided during the interview session."],
        criteriaEvaluations: (assessmentCriteria ?? []).map((c) => ({
          name: c.name,
          score: 0,
          reasoning: "Cannot evaluate: Participant provided no spoken, written, or code responses.",
        })),
        questionEvaluations: (questions ?? []).map((q) => ({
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

      const { data: currentSession } = await supabaseAdmin
        .from("sessions")
        .select("insights")
        .eq("id", sessionId)
        .single();
      const currentInsights = (currentSession?.insights as Record<string, unknown>) || {};

      await supabaseAdmin
        .from("sessions")
        .update({
          summary: "The participant did not provide any spoken, written, or code responses during this interview.",
          themes: ["No Response"],
          sentiment: {
            overall: "neutral",
            details: "No participant engagement was recorded.",
          },
          insights: {
            ...currentInsights,
            ...emptyInsights,
            ...(currentInsights.videoRecordingUrl ? { videoRecordingUrl: currentInsights.videoRecordingUrl } : {}),
            ...(currentInsights.screenshots ? { screenshots: currentInsights.screenshots } : {}),
          },
        })
        .eq("id", sessionId);

      return;
    }

    const whiteboardDrawingsRaw = allMessages
      .filter((m) => m.contentType === "WHITEBOARD" && m.whiteboardData)
      .map((m) => {
        const data = m.whiteboardData as Record<string, unknown>;
        return {
          label: (data.label as string) || "Untitled Drawing",
          imageDataUrl: m.whiteboardImageUrl ?? null,
        };
      });

    const whiteboardDrawings = await Promise.all(
      whiteboardDrawingsRaw.map(async (d) => ({
        ...d,
        imageDataUrl: d.imageDataUrl
          ? await svgDataUrlToPng(d.imageDataUrl)
          : null,
      })),
    );

    const codeSnippetsInput = allMessages
      .filter(
        (m) => (m.contentType as string) === "CODE" && m.whiteboardData,
      )
      .map((m) => {
        const data = m.whiteboardData as Record<string, unknown>;
        return {
          label: (data.label as string) || "Untitled Snippet",
          code: (data.code as string) || "",
          language: (data.language as string) || "plaintext",
        };
      })
      .filter((s) => s.code.trim().length > 0);

    const provider = getProvider(REPORT_MODEL);
    const textMessages = allMessages
      .filter((m) => m.contentType === "TEXT")
      .map((m) => ({
        role: m.role === "USER" ? "user" : "assistant",
        content: m.content,
      }));
    const drawingsInput =
      whiteboardDrawings.length > 0 ? whiteboardDrawings : null;
    const codeInput = codeSnippetsInput.length > 0 ? codeSnippetsInput : null;

    const promptMessages = buildSummaryPrompt(
      interviewTitle,
      textMessages,
      objective,
      assessmentCriteria,
      questions,
      language,
      drawingsInput,
      codeInput,
    );

    let response;
    try {
      response = await provider.generateResponse({
        messages: promptMessages,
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
          interviewTitle,
          textMessages,
          objective,
          assessmentCriteria,
          questions,
          language,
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
        throw err;
      }
    }

    let parsed: Record<string, unknown>;
    try {
      parsed = extractJson(response.content);
    } catch (parseErr) {
      log.error(
        "Raw AI response (first 1000 chars):",
        response.content.slice(0, 1000),
      );
      throw parseErr;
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
      .select("insights")
      .eq("id", sessionId)
      .single();
    const currentInsights = (currentSession?.insights as Record<string, unknown>) || {};

    await supabaseAdmin
      .from("sessions")
      .update({
        summary: String(parsed.summary ?? ""),
        themes: (parsed.themes as string[]) ?? [],
        sentiment: parsed.sentiment ?? null,
        insights: {
          ...currentInsights,
          ...insightsData,
          ...(currentInsights.videoRecordingUrl ? { videoRecordingUrl: currentInsights.videoRecordingUrl } : {}),
          ...(currentInsights.screenshots ? { screenshots: currentInsights.screenshots } : {}),
        },
      })
      .eq("id", sessionId);

    const themeCount = Array.isArray(parsed.themes) ? parsed.themes.length : 0;
    const insightCount = Array.isArray(parsed.keyInsights)
      ? parsed.keyInsights.length
      : 0;
    const qEvalCount = Array.isArray(parsed.questionEvaluations)
      ? parsed.questionEvaluations.length
      : 0;
    await recordSessionTokenUsage(sessionId, response.usage);
    log.info(
      `Summary generated for session ${sessionId}: ` +
      `${themeCount} themes, ${insightCount} insights, ${qEvalCount} question evaluations`,
    );
  } catch (error) {
    log.error("Summary generation failed:", error);
  }
}
