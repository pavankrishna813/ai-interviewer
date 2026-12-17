import { createLogger } from "@/lib/logger";

const log = createLogger("ai/whisper");

/**
 * Transcribe a recorded session audio URL using OpenAI Whisper (`whisper-1`)
 * so that quiet or fast speech missed by live VAD is still captured verbatim.
 */
export async function transcribeAudioUrl(audioUrl: string | null | undefined): Promise<string | null> {
  if (!audioUrl || !process.env.OPENAI_API_KEY) return null;

  try {
    const audioRes = await fetch(audioUrl);
    if (!audioRes.ok) {
      log.warn("Failed to fetch audio for Whisper transcription:", audioRes.status);
      return null;
    }

    const blob = await audioRes.blob();
    if (blob.size === 0) return null;

    const ext = audioUrl.includes(".webm") ? "webm" : "m4a";
    const form = new FormData();
    form.append("file", blob, `recording.${ext}`);
    form.append("model", "whisper-1");
    form.append("language", "en");

    const res = await fetch("https://api.openai.com/v1/audio/transcriptions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${process.env.OPENAI_API_KEY}`,
      },
      body: form,
    });

    if (!res.ok) {
      log.warn("Whisper transcription failed:", res.status, await res.text().catch(() => ""));
      return null;
    }

    const data = (await res.json()) as { text?: string };
    return data.text?.trim() || null;
  } catch (err) {
    log.warn("Whisper transcription error:", err);
    return null;
  }
}
