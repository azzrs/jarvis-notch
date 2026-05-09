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

export const chatWithGemini = createServerFn({ method: "POST" })
  .inputValidator((input) => chatSchema.parse(input))
  .handler(async ({ data }) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY not configured");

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

    const body = JSON.stringify({
      contents,
      systemInstruction: { parts: [{ text: systemInstruction }] },
    });

    const MAX_RETRIES = 4;
    let res: Response | null = null;
    let lastErr = "";
    for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
      res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
      });
      if (res.ok) break;
      lastErr = await res.text();
      if (res.status === 429 || res.status >= 500) {
        const delay = Math.min(8000, 2 ** attempt * 600);
        await new Promise((r) => setTimeout(r, delay));
        continue;
      }
      throw new Error(`Gemini error ${res.status}: ${lastErr}`);
    }

    if (!res || !res.ok) {
      throw new Error(
        "Gemini sedang sibuk (rate limit). Coba lagi beberapa detik lagi atau aktifkan billing di Google AI Studio."
      );
    }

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
