import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";

const chatSchema = z.object({
  messages: z.array(
    z.object({
      role: z.enum(["user", "assistant", "system"]),
      content: z.string().min(1).max(4000),
    })
  ).min(1).max(20),
});

// In-memory circuit breaker per API key (resets on server restart)
type KeyState = {
  errorCount: number;
  cooldownUntil: number | null;
};
const apiKeyStates = new Map<string, KeyState>();
const MAX_ERRORS_BEFORE_COOLDOWN = 3;
const COOLDOWN_DURATION_MS = 5 * 60 * 1000; // 5 minutes

function getState(key: string): KeyState {
  let s = apiKeyStates.get(key);
  if (!s) {
    s = { errorCount: 0, cooldownUntil: null };
    apiKeyStates.set(key, s);
  }
  return s;
}

export const chatWithGemini = createServerFn({ method: "POST" })
  .inputValidator((input) => chatSchema.parse(input))
  .handler(async ({ data }) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY not configured");

    const state = getState(apiKey);
    if (state.cooldownUntil && state.cooldownUntil > Date.now()) {
      const secs = Math.ceil((state.cooldownUntil - Date.now()) / 1000);
      throw new Error(
        `Gemini sedang dalam cooldown karena rate limit. Coba lagi dalam ${secs} detik.`
      );
    }

    const systemInstruction =
      "You are JARVIS, a sleek, concise high-tech AI assistant. Reply briefly (1-3 sentences) in the same language the user speaks.";

    const contents = data.messages
      .filter((m) => m.role !== "system")
      .map((m) => ({
        role: m.role === "assistant" ? "model" : "user",
        parts: [{ text: m.content }],
      }));

    const model = "gemini-2.5-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents,
        systemInstruction: { parts: [{ text: systemInstruction }] },
      }),
    });

    if (!res.ok) {
      const t = await res.text();
      if (res.status === 429) {
        state.errorCount++;
        if (state.errorCount >= MAX_ERRORS_BEFORE_COOLDOWN) {
          state.cooldownUntil = Date.now() + COOLDOWN_DURATION_MS;
          state.errorCount = 0;
          throw new Error(
            "Gemini rate limit terlalu sering. Cooldown 5 menit diaktifkan."
          );
        }
        throw new Error(
          `Gemini rate limit (percobaan ${state.errorCount}/${MAX_ERRORS_BEFORE_COOLDOWN}). Tunggu sebentar.`
        );
      }
      throw new Error(`Gemini error ${res.status}: ${t}`);
    }

    // Success → reset
    state.errorCount = 0;
    state.cooldownUntil = null;

    const json = await res.json();
    const reply =
      json?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
    return { reply };
  });

const ttsSchema = z.object({
  text: z.string().min(1).max(2000),
  voiceId: z.string().min(1).max(100).optional(),
});

export const synthesizeSpeech = createServerFn({ method: "POST" })
  .inputValidator((input) => ttsSchema.parse(input))
  .handler(async ({ data }) => {
    const apiKey = process.env.ELEVENLABS_API_KEY;
    if (!apiKey) throw new Error("ELEVENLABS_API_KEY not configured");

    const voiceId = data.voiceId || "JBFqnCBsd6RMkjVDRZzb"; // George
    const res = await fetch(
      `https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_128`,
      {
        method: "POST",
        headers: {
          "xi-api-key": apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          text: data.text,
          model_id: "eleven_turbo_v2_5",
        }),
      }
    );

    if (!res.ok) {
      const t = await res.text();
      throw new Error(`ElevenLabs error ${res.status}: ${t}`);
    }

    const buf = await res.arrayBuffer();
    const base64 = Buffer.from(buf).toString("base64");
    return { audio: base64 };
  });
