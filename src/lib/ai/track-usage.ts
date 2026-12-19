import { supabaseAdmin } from "@/lib/supabase/admin";
import type { TokenUsage } from "./types";

export async function recordSessionTokenUsage(
  sessionId: string | undefined,
  usage: TokenUsage | undefined,
): Promise<void> {
  if (!sessionId || !usage) return;
  try {
    const { data: session } = await supabaseAdmin
      .from("sessions")
      .select("insights")
      .eq("id", sessionId)
      .maybeSingle();

    const currentInsights =
      (session?.insights as Record<string, unknown> | null) ?? {};
    const prev = (currentInsights.tokenUsage as {
      promptTokens?: number;
      completionTokens?: number;
      totalTokens?: number;
      calls?: number;
    }) ?? {};

    const tokenUsage = {
      promptTokens: (prev.promptTokens ?? 0) + (usage.promptTokens ?? 0),
      completionTokens:
        (prev.completionTokens ?? 0) + (usage.completionTokens ?? 0),
      totalTokens: (prev.totalTokens ?? 0) + (usage.totalTokens ?? 0),
      calls: (prev.calls ?? 0) + 1,
    };

    await supabaseAdmin
      .from("sessions")
      .update({
        insights: {
          ...currentInsights,
          tokenUsage,
        },
      })
      .eq("id", sessionId);
  } catch {
    // Non-fatal: never block interview flow on usage logging
  }
}

export async function recordSessionRateLimitError(
  sessionId: string | undefined,
  endpoint: string,
  err: unknown,
): Promise<void> {
  if (!sessionId) return;
  const message = err instanceof Error ? err.message : String(err);
  const isRateLimit =
    message.includes("429") ||
    message.toLowerCase().includes("rate limit") ||
    message.toLowerCase().includes("too many requests");
  if (!isRateLimit) return;

  try {
    const { data: session } = await supabaseAdmin
      .from("sessions")
      .select("insights")
      .eq("id", sessionId)
      .maybeSingle();

    const currentInsights =
      (session?.insights as Record<string, unknown> | null) ?? {};
    const prevErrors = Array.isArray(currentInsights.rateLimitErrors)
      ? currentInsights.rateLimitErrors
      : [];

    await supabaseAdmin
      .from("sessions")
      .update({
        insights: {
          ...currentInsights,
          rateLimitErrors: [
            ...prevErrors,
            {
              endpoint,
              message,
              timestamp: new Date().toISOString(),
            },
          ],
        },
      })
      .eq("id", sessionId);
  } catch {
    // Non-fatal
  }
}
