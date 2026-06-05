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

const visionSchema = z.object({
  prompt: z.string().min(1).max(2000),
  imageBase64: z.string().min(10),
  mimeType: z.string().optional(),
  mode: z.enum(["general", "count_fingers", "read_number"]).optional(),
});

export const analyzeVision = createServerFn({ method: "POST" })
  .inputValidator((input) => visionSchema.parse(input))
  .handler(async ({ data }) => {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY not configured");

    const baseInstruction =
      "You are JARVIS, a sleek high-tech AI assistant analyzing what you see through the user's camera. Reply briefly (1-2 sentences) in the same language the user speaks. Be specific and confident.";
    const modeInstruction =
      data.mode === "count_fingers"
        ? " TASK: Count the number of clearly extended human fingers visible in the frame. Reply with ONLY the integer (e.g. '2'). If a hand is shown but no extended fingers, say '0'. If no hand is visible, say 'tidak ada tangan terlihat'."
        : data.mode === "read_number"
          ? " TASK: Perform OCR on the image and read the digits/number visible. Reply with ONLY the number (digits), no extra words. If multiple, pick the most prominent. If unreadable, say 'tidak terbaca'."
          : "";
    const systemInstruction = baseInstruction + modeInstruction;

    const model = "gemini-2.5-flash";
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;

    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [
          {
            role: "user",
            parts: [
              { inline_data: { mime_type: data.mimeType ?? "image/jpeg", data: data.imageBase64 } },
              { text: data.prompt },
            ],
          },
        ],
        systemInstruction: { parts: [{ text: systemInstruction }] },
      }),
    });

    if (!res.ok) {
      const t = await res.text();
      throw new Error(`Vision error ${res.status}: ${t}`);
    }
    const json = await res.json();
    const reply =
      json?.candidates?.[0]?.content?.parts?.map((p: { text?: string }) => p.text ?? "").join("") ?? "";
    return { reply };
  });

const weatherSchema = z.object({
  lat: z.number(),
  lon: z.number(),
  units: z.enum(["metric", "imperial"]).optional(),
});

type WeatherCacheEntry = { at: number; data: any };
const weatherCache = new Map<string, WeatherCacheEntry>();
const WEATHER_TTL_MS = 5 * 60 * 1000;

export const getWeather = createServerFn({ method: "POST" })
  .inputValidator((input) => weatherSchema.parse(input))
  .handler(async ({ data }) => {
    const apiKey = process.env.OPENWEATHER_API_KEY;
    if (!apiKey) throw new Error("OPENWEATHER_API_KEY not configured");

    const units = data.units ?? "metric";
    const key = `${data.lat.toFixed(2)},${data.lon.toFixed(2)},${units}`;
    const cached = weatherCache.get(key);
    if (cached && Date.now() - cached.at < WEATHER_TTL_MS) {
      return cached.data;
    }

    const url = `https://api.openweathermap.org/data/2.5/weather?lat=${data.lat}&lon=${data.lon}&units=${units}&appid=${apiKey}`;
    const res = await fetch(url);
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`Weather error ${res.status}: ${t}`);
    }
    const j = await res.json();
    const out = {
      location: j?.name ?? "Unknown",
      country: j?.sys?.country ?? "",
      description: j?.weather?.[0]?.description ?? "",
      icon: j?.weather?.[0]?.icon ?? "",
      tempC: Math.round(j?.main?.temp ?? 0),
      feelsLikeC: Math.round(j?.main?.feels_like ?? 0),
      humidity: j?.main?.humidity ?? 0,
      windKph: Math.round(((j?.wind?.speed ?? 0) * 3.6) * 10) / 10,
    };
    weatherCache.set(key, { at: Date.now(), data: out });
    return out;
  });
