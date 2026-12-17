import { createAdminClient } from "@/lib/supabase/admin";
import type { TokenUsage } from "./types";

export async function recordSessionTokenUsage(
  sessionId: string | undefined,
  usage: TokenUsage | undefined,
): Promise<void> {
  if (!sessionId || !usage) return;
  try {
    const supabase = createAdminClient();
    const { data: session } = await supabase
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

    await supabase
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
