# JARVIS — Wake Word, Vision, Weather & Polish

Combines the previously-discussed interaction polish with two new capabilities: **Live Vision Mode** (camera PIP + Gemini Vision) and **Weather Context** (geolocation + OpenWeatherMap).

---

## A. Wake Word & Continuous Listening

- On page load, request mic permission. If granted, enter new `armed` state and start a dedicated `wakeRecognitionRef` (Web Speech API, `continuous=true`, `interimResults=true`).
- Match `/\bjarvis\b/i` on every interim transcript → tear down wake recognizer and call `startSession()` (existing pipeline).
- Auto-restart wake recognizer on `onend` so it truly runs forever; fully stop it during an active session to avoid mic contention.
- New status: `"armed"`. Top-left indicator shows "LISTENING FOR WAKE WORD".

## B. Smart Chat Auto-Scroll

- `scroll` listener on chat container tracks `isAtBottomRef` (true when within 100px of bottom).
- New messages auto-scroll **only** if user is at/near bottom; otherwise show a floating "↓ New messages" pill that scrolls on click.

## C. Framer Motion Transitions

- Add `framer-motion`.
- **Mini chat panel**: `AnimatePresence` with `transform-origin` set at the mini-orb position so it scales out from the orb when opening, shrinks back into it when closing.
- **END SESSION button & status pills**: fade + scale on mount/unmount when toggling listening ↔ paused.
- **Orb status changes**: subtle spring on `scale` between states.

## D. Click-Outside + Escape to Close Mini Chat

- `mousedown` listener on `document` while open: close if click target is outside both the chat panel ref and the mini-orb launcher ref.
- `keydown` listener: close on `Escape`.

## E. END SESSION Confirmation Dialog

- Reuse shadcn `AlertDialog`, restyled to match the JARVIS HUD (dark glass, cyan border).
- Body: **"Sir, are you sure you wish to terminate the current session?"** — Confirm / Cancel.
- Confirm runs existing `endSession()`. Cancel returns to paused.

## F. Audio-Reactive Orb Pulse

- Wrap each TTS `<audio>` in `AudioContext` → `MediaElementAudioSourceNode` → `AnalyserNode` (fftSize 256).
- `requestAnimationFrame` reads `getByteFrequencyData`, writes average amplitude to CSS variable `--orb-pulse` (0–1) on the orb.
- `box-shadow`, `scale`, glow opacity all `calc()` against `--orb-pulse`. Falls back to baseline pulse when not speaking.

## G. Polished Error State

- `.ai-core--error` variant: red glow + red rings.
- `errorMsg` rendered in a compact `motion.div` next to (not inside) the orb so layout never shifts; max-width capped, auto-clears after 6s or on next orb click.
- All async paths (`tts`, `chat`, `getUserMedia`, recognition, vision, weather) wrapped in try/catch that sets `status="error"` cleanly.

---

## H. Live Vision Mode (Camera PIP + Gemini Vision)

**Toggle button** (top-right HUD, camera icon) starts/stops `navigator.mediaDevices.getUserMedia({ video: true })`.

**Mini PIP window**
- Floating panel ~240×160 with cyan HUD frame, corner brackets, scanline overlay.
- Live `<video autoplay muted playsInline>` bound to the stream.
- **Draggable** via `framer-motion`'s `drag` with `dragConstraints` set to viewport bounds and `dragMomentum={false}`.
- Close (X) button stops all tracks and hides the window.
- Mini status dot ("● LIVE") inside the frame.

**Frame capture for vision questions**
- Hidden `<canvas>`; `captureFrame()` draws current video frame and returns base64 JPEG (~720px wide, quality 0.7 to keep payload small).
- Intent detection inside `handleTranscript`: regex matches phrases like *"what am I holding"*, *"what do you see"*, *"apa yang kamu lihat"*, *"apa ini"*. When matched **and** vision is on, route to a new vision flow instead of the normal chat call.

**New server function: `analyzeVision`** (in `src/lib/ai.functions.ts`)
- Input: `{ prompt: string, imageBase64: string }`.
- Calls Gemini 2.5 Flash with multimodal payload (`inline_data` part + text part).
- Returns `{ reply }`. Reuses the existing circuit-breaker / cooldown logic.
- Same `GEMINI_API_KEY` already configured — no new secret needed for vision.

If vision is off when user asks a vision question → JARVIS replies "Vision mode is offline, Sir. Please enable the camera first."

---

## I. Weather Context (Geolocation + OpenWeatherMap)

**Geolocation**
- On first session start (or via a "Location" toggle), call `navigator.geolocation.getCurrentPosition` with `timeout: 8000`, `maximumAge: 600000`.
- Cache `{ lat, lon }` in a ref; refresh every 30 minutes.
- Permission denied → store `null`; weather questions then get a graceful "I don't have your location, Sir."

**New server function: `getWeather`** (in `src/lib/ai.functions.ts`)
- Input: `{ lat: number, lon: number, units?: "metric" | "imperial" }`.
- Calls `https://api.openweathermap.org/data/2.5/weather?lat=&lon=&units=&appid=$OPENWEATHER_API_KEY`.
- Returns a normalized object:
  ```ts
  {
    location: string,         // city name
    description: string,      // "light rain"
    tempC: number,
    feelsLikeC: number,
    humidity: number,
    windKph: number,
    icon: string              // OWM icon code
  }
  ```
- 5-minute in-memory cache keyed by rounded lat/lon to stay well inside OWM free tier.

**Conversational integration**
- Intent regex inside `handleTranscript` for *"weather"*, *"cuaca"*, *"hujan"*, *"how hot"*, *"forecast"*.
- On match: fetch weather → build a system-style context message → send to Gemini with the user's question so the reply sounds natural (e.g. "Currently 27°C with light rain in Jakarta, Sir. Humidity sits at 78%.") instead of a raw data dump.
- The structured weather object is also exposed via a small HUD widget in the top-right (icon + temp), updated whenever fetched.

**Required secret**: `OPENWEATHER_API_KEY` — will be requested via the secret tool before this part is wired up. (Free tier at openweathermap.org → API keys → copy default key.)

---

## Technical Details

**Files**
- `src/routes/index.tsx` — wake recognizer, smart-scroll, motion wrappers, click-outside, confirm dialog, audio analyser, vision PIP, weather widget, intent routing.
- `src/styles.css` — `.ai-core--armed`, `.ai-core--error`, `--orb-pulse` driven shadows/scale, "new messages" pill, vision PIP frame, weather widget, dialog HUD theming.
- `src/lib/ai.functions.ts` — add `analyzeVision` and `getWeather` server functions.
- New deps: `framer-motion`.
- New secret: `OPENWEATHER_API_KEY`.

**State / refs added**
```ts
type Status = "idle" | "armed" | "listening" | "thinking" | "speaking" | "paused" | "error";
const [confirmEndOpen, setConfirmEndOpen] = useState(false);
const [showNewMsgPill, setShowNewMsgPill] = useState(false);
const [visionOn, setVisionOn] = useState(false);
const [weather, setWeather] = useState<WeatherSnapshot | null>(null);
const wakeRecognitionRef = useRef<any>(null);
const isAtBottomRef = useRef(true);
const audioCtxRef = useRef<AudioContext | null>(null);
const analyserRef = useRef<AnalyserNode | null>(null);
const videoStreamRef = useRef<MediaStream | null>(null);
const videoElRef = useRef<HTMLVideoElement | null>(null);
const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
const geoRef = useRef<{ lat: number; lon: number } | null>(null);
```

**Intent routing inside `handleTranscript`**
```ts
if (visionOn && /(what (do|can) you see|what am i holding|apa (yang )?(kamu|lo|lu) lihat|apa ini)/i.test(text)) {
  return runVisionTurn(text);
}
if (/(weather|forecast|cuaca|hujan|temperature|suhu)/i.test(text)) {
  return runWeatherTurn(text);
}
// otherwise: normal chat
```

**Order of execution**
1. Add `framer-motion` and request `OPENWEATHER_API_KEY`.
2. Wake-word listener + status changes.
3. Smart auto-scroll + new-messages pill.
4. Motion transitions for chat/orb/buttons + click-outside/Esc.
5. END SESSION confirmation dialog.
6. Audio-reactive orb pulse.
7. Polished error state.
8. Live Vision PIP + `analyzeVision` server fn + intent routing.
9. Weather widget + `getWeather` server fn + intent routing.

## Out of scope
- No persistent storage of conversations or weather history.
- No multi-day weather forecast (current conditions only — easy to extend later).
- No streaming for vision replies (single response per capture).
