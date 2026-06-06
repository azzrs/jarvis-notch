import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { createPortal } from "react-dom";
import { useServerFn } from "@tanstack/react-start";
import { motion, AnimatePresence } from "framer-motion";
import { chatWithGemini, synthesizeSpeech, analyzeVision, getWeather } from "@/lib/ai.functions";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

type ChatMsg = { role: "user" | "assistant"; content: string };
type Status = "idle" | "armed" | "listening" | "thinking" | "speaking" | "paused" | "error";
type Weather = {
  location: string;
  country: string;
  description: string;
  icon: string;
  tempC: number;
  feelsLikeC: number;
  humidity: number;
  windKph: number;
};

export const Route = createFileRoute("/")({
  component: Index,
  head: () => ({
    meta: [
      { title: "JARVIS — System Online" },
      { name: "description", content: "JARVIS AI core interface." },
    ],
  }),
});

const VISION_INTENT =
  /(what (do|can) you see|what am i holding|describe (this|that|what)|how many fingers|what number|what is this|identify (this|that)|count (the|my)|apa (yang )?(kamu|lo|lu) lihat|apa ini|ini apa|apa yang (aku|saya) pegang|angka berapa|berapa (jari|ini)|benda apa|lihat ini|coba lihat|tunjukkan apa|baca angka|read (the )?number|jumlah jari)/i;
const FINGER_INTENT = /(berapa jari|how many fingers|jumlah jari|count (my|the) fingers)/i;
const NUMBER_INTENT = /(angka berapa|what number|baca angka|read (the )?number)/i;
const WEATHER_INTENT =
  /(weather|forecast|temperature|how (hot|cold|warm)|cuaca|hujan|suhu|panas|dingin)/i;
const MAP_OPEN_INTENT = /(?:show me|tampilkan|buka|open)\s+(?:a\s+)?(?:map|peta)\s+(?:of|untuk|dari)\s+([^\.\?!]+)/i;
const MAP_CLOSE_INTENT = /(close|hide|tutup)\s+(map|peta)/i;
const END_CALL_INTENT = /\b(end (call|session)|that'?s all|sudah cukup|selesai|akhiri sesi|tutup sesi|stop session)\b/i;
const ID_LANG_HINT = /[áéíóú]|(\b(apa|ini|itu|saya|kamu|tolong|berapa|jari|benda|lihat|halo|hai|cuaca|hujan|suhu)\b)/i;

function Index() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chat = useServerFn(chatWithGemini);
  const tts = useServerFn(synthesizeSpeech);
  const vision = useServerFn(analyzeVision);
  const weatherFn = useServerFn(getWeather);

  const [status, setStatus] = useState<Status>("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [muted, setMuted] = useState(false);
  const [sessionActive, setSessionActive] = useState(false);
  const [history, setHistory] = useState<ChatMsg[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [attachedFiles, setAttachedFiles] = useState<File[]>([]);
  const [confirmEndOpen, setConfirmEndOpen] = useState(false);
  const [showNewMsgPill, setShowNewMsgPill] = useState(false);
  const [visionOn, setVisionOn] = useState(false);
  const [weather, setWeather] = useState<Weather | null>(null);
  const [orbPulse, setOrbPulse] = useState(0);
  const [micPulse, setMicPulse] = useState(0);
  const [privacyOpen, setPrivacyOpen] = useState(false);
  const [cheatsheetOpen, setCheatsheetOpen] = useState(false);
  const [wakePaused, setWakePaused] = useState(false);
  const [screenShareOn, setScreenShareOn] = useState(false);
  const [clock, setClock] = useState<Date>(() => new Date());
  const [mapMode, setMapMode] = useState<string | null>(null);
  const [rippleKey, setRippleKey] = useState(0);
  const [popoutContainer, setPopoutContainer] = useState<HTMLElement | null>(null);
  const popoutWinRef = useRef<Window | null>(null);
  const prevCamBeforeShareRef = useRef<boolean>(false);

  const historyRef = useRef<ChatMsg[]>([]);
  const micStreamRef = useRef<MediaStream | null>(null);
  const micAnalyserRef = useRef<AnalyserNode | null>(null);
  const micCtxRef = useRef<AudioContext | null>(null);
  const micRafRef = useRef<number | null>(null);
  const wakePausedRef = useRef(false);
  const recognitionRef = useRef<any>(null);
  const wakeRecognitionRef = useRef<any>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const greetedRef = useRef(false);
  const mutedRef = useRef(false);
  const sessionRef = useRef(false);
  const silenceTimerRef = useRef<number | null>(null);
  const listeningRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const chatPanelRef = useRef<HTMLDivElement | null>(null);
  const miniOrbRef = useRef<HTMLButtonElement | null>(null);
  const isAtBottomRef = useRef(true);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const sourceMapRef = useRef<WeakMap<HTMLAudioElement, MediaElementAudioSourceNode>>(new WeakMap());
  const pulseRafRef = useRef<number | null>(null);
  const videoStreamRef = useRef<MediaStream | null>(null);
  const videoElRef = useRef<HTMLVideoElement | null>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const geoRef = useRef<{ lat: number; lon: number } | null>(null);
  const errorTimerRef = useRef<number | null>(null);
  const audioUnlockedRef = useRef(false);
  const recRestartsRef = useRef<{ count: number; windowStart: number }>({ count: 0, windowStart: 0 });

  const QUIET_PROMPT =
    "It appears you have gone quiet, Sir. Are you still there? Please let me know if you require any assistance or if we are simply enjoying a moment of silence. I remain on standby whenever you are ready to proceed.";

  useEffect(() => { mutedRef.current = muted; }, [muted]);
  useEffect(() => { sessionRef.current = sessionActive; }, [sessionActive]);
  useEffect(() => { wakePausedRef.current = wakePaused; }, [wakePaused]);

  // Holographic clock
  useEffect(() => {
    const id = window.setInterval(() => setClock(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // ---------- Helpers ----------
  const setError = useCallback((msg: string) => {
    setErrorMsg(msg);
    setStatus("error");
    if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current);
    errorTimerRef.current = window.setTimeout(() => {
      setErrorMsg("");
      setStatus((s) => (s === "error" ? "idle" : s));
    }, 6000);
  }, []);

  // 50ms silent MP3 — used to "unlock" audio autoplay from a user gesture
  const SILENT_MP3_DATA_URL =
    "data:audio/mp3;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjU4Ljc2LjEwMAAAAAAAAAAAAAAA//tQxAADB8AhSmxhIIEVCSiJrDCQBTcu3UrAIwUdkRgQbFAZC1CQEwTJ9mjRvBA4UOLD8nKVOWfh+UlK3z/177OXrfOdKl7pyn3Xf//WreyTRUoAWgBgkOAGbZHBgG1OF6zM82DWbZaUmMBptgQhGjsyYqc9ae9XFz3qZTw7Uh/aelOiUUFB0pUaCkE7sQFvfvg8VAUiFQTVAwzMpUSEsKxgQbpVWj/8AAAJAY/EAA5MEzcMxAAGOMQxBgI3wuiYbCD6OBQwhBhEgRDIgYBoOgaA2GhRgM5jaiQYBgGaG1Ix5wIyEgGYhAg0NoiAYbjAQYAQwOAGwgIA2BgQAYECDQ8FAGEBAxoOQGAYBcMA4AjAJgEMA8AYDIBhwHQDPzMGzNkSMyMA0wjMNQYBgEAEAYWQMA4AwAzCMgwAQNMOLDmwfMmwgMgQNMHQEMRACMagEDAQAjAOAGAYBVL+L4lAACQVMBBoIgWAxgWADEgPGAtBYTjxxRABYoEAFgYAQABMRAVMOPLNKZeXrHF1iMOAUMOBmAACDAGYABBgUM8VHvHF1eXqZBSYbjmYIimL45iwGmJAyZkB4UBQXAQwAGAOPb1RnQwAGgEwwMxJgKDIBA///70sQjg/qB+VHMaSPCfFmwAvDfgGYTGW7HCY8DKZQ4LpncqXgUSCBVuAQOhWGoAA8DQOh4MQyDQOg6FoXh+E4ZB+IQ6CYNAuFobiCCw3DEKw7BQYg6CIIA6CIIg2BkVgQDoCw6BgQAUKQQAYBg2BgIAaCwHAYBwBgGAYBwHAaBwHAYBwHAcBwHAcBwHAcBwHAcBwHAYBwHAcBwHAcBwHAcBwHAcBwHAYBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAcBwHAc";
  const unlockAudio = useCallback(() => {
    if (audioUnlockedRef.current) return;
    try {
      const a = new Audio(SILENT_MP3_DATA_URL);
      a.volume = 0;
      a.muted = true;
      a.play().then(() => { audioUnlockedRef.current = true; }).catch(() => { /* noop */ });
    } catch { /* noop */ }
  }, []);


  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current !== null) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const stopRecognition = useCallback(() => {
    listeningRef.current = false;
    try { recognitionRef.current?.abort?.(); } catch { /* noop */ }
    try { recognitionRef.current?.stop(); } catch { /* noop */ }
    recognitionRef.current = null;
  }, []);

  const stopWakeRecognition = useCallback(() => {
    try { wakeRecognitionRef.current?.abort?.(); } catch { /* noop */ }
    try { wakeRecognitionRef.current?.stop(); } catch { /* noop */ }
    wakeRecognitionRef.current = null;
  }, []);

  const pushHistory = useCallback((msg: ChatMsg) => {
    historyRef.current = [...historyRef.current, msg].slice(-30);
    setHistory(historyRef.current);
  }, []);

  // ---------- Smart auto-scroll ----------
  useEffect(() => {
    if (!chatOpen || !chatScrollRef.current) return;
    const el = chatScrollRef.current;
    if (isAtBottomRef.current) {
      el.scrollTop = el.scrollHeight;
      setShowNewMsgPill(false);
    } else {
      setShowNewMsgPill(true);
    }
  }, [history, chatOpen]);

  useEffect(() => {
    if (!chatOpen) return;
    const el = chatScrollRef.current;
    if (!el) return;
    // when freshly opened, snap to bottom
    el.scrollTop = el.scrollHeight;
    isAtBottomRef.current = true;
    const onScroll = () => {
      const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight <= 100;
      isAtBottomRef.current = atBottom;
      if (atBottom) setShowNewMsgPill(false);
    };
    el.addEventListener("scroll", onScroll);
    return () => el.removeEventListener("scroll", onScroll);
  }, [chatOpen]);

  const scrollChatToBottom = useCallback(() => {
    const el = chatScrollRef.current;
    if (!el) return;
    el.scrollTop = el.scrollHeight;
    isAtBottomRef.current = true;
    setShowNewMsgPill(false);
  }, []);

  // ---------- Click-outside + Esc for mini chat ----------
  useEffect(() => {
    if (!chatOpen) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (chatPanelRef.current?.contains(t)) return;
      if (miniOrbRef.current?.contains(t)) return;
      setChatOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setChatOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [chatOpen]);

  // ---------- Audio analyser for orb pulse ----------
  const ensureAudioCtx = useCallback(() => {
    if (audioCtxRef.current) return audioCtxRef.current;
    const Ctx: any = (window as any).AudioContext || (window as any).webkitAudioContext;
    if (!Ctx) return null;
    const ctx = new Ctx();
    audioCtxRef.current = ctx;
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 256;
    analyser.connect(ctx.destination);
    analyserRef.current = analyser;
    return ctx;
  }, []);

  const attachAnalyser = useCallback((audio: HTMLAudioElement) => {
    const ctx = ensureAudioCtx();
    if (!ctx || !analyserRef.current) return;
    let src = sourceMapRef.current.get(audio);
    if (!src) {
      try {
        const created = ctx.createMediaElementSource(audio);
        created.connect(analyserRef.current);
        sourceMapRef.current.set(audio, created);
        src = created;
      } catch {
        return;
      }
    }
    if (!src) return;
    if (ctx.state === "suspended") ctx.resume().catch(() => {});
    if (pulseRafRef.current) return;
    const buf = new Uint8Array(analyserRef.current.frequencyBinCount);
    const tick = () => {
      if (!analyserRef.current) {
        pulseRafRef.current = null;
        return;
      }
      analyserRef.current.getByteFrequencyData(buf);
      let sum = 0;
      for (let i = 0; i < buf.length; i++) sum += buf[i];
      const avg = sum / buf.length / 255;
      setOrbPulse(avg);
      pulseRafRef.current = requestAnimationFrame(tick);
    };
    pulseRafRef.current = requestAnimationFrame(tick);
  }, [ensureAudioCtx]);

  const stopPulse = useCallback(() => {
    if (pulseRafRef.current) {
      cancelAnimationFrame(pulseRafRef.current);
      pulseRafRef.current = null;
    }
    setOrbPulse(0);
  }, []);

  // ---------- Wake word recognizer ----------
  const startWakeRecognition = useCallback(() => {
    if (sessionRef.current || mutedRef.current || wakePausedRef.current) return;
    const SR: any =
      typeof window !== "undefined" &&
      ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
    if (!SR) return;
    stopWakeRecognition();
    const rec = new SR();
    rec.lang = "en-US";
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onresult = (e: any) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const t = (e.results[i][0]?.transcript || "").toLowerCase();
        if (/\bjarvis\b/.test(t)) {
          stopWakeRecognition();
          startSession();
          return;
        }
      }
    };
    rec.onerror = (ev: any) => {
      if (ev.error === "no-speech" || ev.error === "aborted") return;
      // Mic perms revoked etc. → soft error, do not block
    };
    rec.onend = () => {
      wakeRecognitionRef.current = null;
      // auto-restart
      if (!sessionRef.current && !mutedRef.current && !wakePausedRef.current) {
        setTimeout(() => startWakeRecognition(), 400);
      }
    };
    wakeRecognitionRef.current = rec;
    try { rec.start(); } catch { /* already running */ }
    if (!sessionRef.current) setStatus((s) => (s === "error" || s === "paused" ? s : "armed"));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stopWakeRecognition]);

  // ---------- Command recognizer ----------
  const beginRecognition = useCallback(() => {
    if (!sessionRef.current || mutedRef.current) return;
    const SR: any =
      typeof window !== "undefined" &&
      ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
    if (!SR) return;
    // Make sure wake recognizer isn't holding the mic
    try { wakeRecognitionRef.current?.abort?.(); } catch { /* noop */ }
    try { wakeRecognitionRef.current?.stop(); } catch { /* noop */ }
    wakeRecognitionRef.current = null;

    try { recognitionRef.current?.abort?.(); } catch { /* noop */ }
    try { recognitionRef.current?.stop(); } catch { /* noop */ }
    recognitionRef.current = null;

    const rec = new SR();
    rec.lang = "id-ID";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.continuous = false;
    rec.onresult = (e: any) => {
      clearSilenceTimer();
      listeningRef.current = false;
      recRestartsRef.current = { count: 0, windowStart: 0 };
      const text = e.results[0][0].transcript;
      handleTranscript(text);
    };
    rec.onerror = (e: any) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      setError(`Mic error: ${e.error}`);
    };
    rec.onend = () => {
      if (listeningRef.current && sessionRef.current && !mutedRef.current) {
        // Backoff: stop hammering if recognition keeps ending immediately
        const now = Date.now();
        const w = recRestartsRef.current;
        if (now - w.windowStart > 10000) {
          w.windowStart = now;
          w.count = 0;
        }
        w.count++;
        if (w.count > 6) {
          listeningRef.current = false;
          setStatus("paused");
          setErrorMsg("Mikrofon sibuk. Tap orb untuk lanjut.");
          return;
        }
        setTimeout(() => {
          if (listeningRef.current && sessionRef.current && !mutedRef.current) {
            beginRecognition();
          }
        }, 600);
      }
    };
    listeningRef.current = true;
    recognitionRef.current = rec;
    try { rec.start(); } catch { /* already started */ }

    clearSilenceTimer();
    silenceTimerRef.current = window.setTimeout(async () => {
      if (!sessionRef.current || mutedRef.current) return;
      stopRecognition();
      pushHistory({ role: "assistant", content: QUIET_PROMPT });
      await speak(QUIET_PROMPT);
    }, 30000);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clearSilenceTimer, stopRecognition, pushHistory, setError]);

  const resumeListening = useCallback(() => {
    if (!sessionRef.current || mutedRef.current) {
      setStatus(sessionRef.current ? "listening" : "idle");
      return;
    }
    setStatus("listening");
    setTimeout(() => {
      if (sessionRef.current && !mutedRef.current) {
        listeningRef.current = true;
        beginRecognition();
      }
    }, 250);
  }, [beginRecognition]);

  const speak = useCallback(async (text: string) => {
    listeningRef.current = false;
    stopRecognition();
    if (mutedRef.current) {
      if (sessionRef.current) resumeListening();
      else setStatus("idle");
      return;
    }
    setStatus("speaking");
    let audioB64 = "";
    try {
      const r = await tts({ data: { text } });
      audioB64 = r.audio;
    } catch (e: any) {
      stopPulse();
      setError(e?.message ?? "Suara JARVIS gagal dimuat.");
      if (sessionRef.current) resumeListening();
      else setStatus("idle");
      return;
    }
    try {
      const url = `data:audio/mpeg;base64,${audioB64}`;
      const a = new Audio(url);
      a.crossOrigin = "anonymous";
      a.volume = 1;
      a.muted = false;
      audioRef.current = a;
      attachAnalyser(a);
      const resume = () => {
        audioRef.current = null;
        stopPulse();
        if (sessionRef.current) resumeListening();
        else setStatus("idle");
      };
      a.onended = resume;
      a.onerror = resume;
      try {
        await a.play();
      } catch (playErr: any) {
        stopPulse();
        audioRef.current = null;
        if (playErr?.name === "NotAllowedError") {
          listeningRef.current = false;
          setSessionActive(false);
          sessionRef.current = false;
          setStatus("paused");
          setErrorMsg("Tap orb untuk mengaktifkan suara JARVIS.");
        } else {
          setError("Audio gagal diputar.");
          if (sessionRef.current) resumeListening();
          else setStatus("idle");
        }
      }
    } catch {
      stopPulse();
      if (sessionRef.current) resumeListening();
      else setStatus("idle");
    }
  }, [tts, resumeListening, stopRecognition, attachAnalyser, stopPulse, setError]);

  // ---------- Geolocation + weather ----------
  const requestGeo = useCallback(() => {
    if (!("geolocation" in navigator)) return;
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        geoRef.current = { lat: pos.coords.latitude, lon: pos.coords.longitude };
        weatherFn({ data: { lat: pos.coords.latitude, lon: pos.coords.longitude, units: "metric" } })
          .then((w) => setWeather(w as Weather))
          .catch(() => { /* ignore */ });
      },
      () => { geoRef.current = null; },
      { timeout: 8000, maximumAge: 600000 }
    );
  }, [weatherFn]);

  const runWeatherTurn = useCallback(async (userText: string) => {
    if (!geoRef.current) {
      const reply = "I do not have your location, Sir. Please grant location access.";
      pushHistory({ role: "assistant", content: reply });
      await speak(reply);
      return;
    }
    setStatus("thinking");
    try {
      const w = (await weatherFn({
        data: { lat: geoRef.current.lat, lon: geoRef.current.lon, units: "metric" },
      })) as Weather;
      setWeather(w);
      const ctxMsg: ChatMsg = {
        role: "user",
        content: `[WEATHER CONTEXT] location=${w.location}, ${w.description}, temp=${w.tempC}°C, feels=${w.feelsLikeC}°C, humidity=${w.humidity}%, wind=${w.windKph}kph. User asked: "${userText}". Reply briefly as JARVIS reporting the local weather.`,
      };
      const { reply } = await chat({ data: { messages: [...historyRef.current, ctxMsg] } });
      pushHistory({ role: "assistant", content: reply });
      await speak(reply);
    } catch (e: any) {
      setError(e?.message ?? "Weather unavailable");
    }
  }, [chat, pushHistory, speak, weatherFn, setError]);

  // ---------- Vision ----------
  const captureFrame = useCallback(async (): Promise<{ b64: string; mime: string } | null> => {
    // Wait for video element + stream + non-zero dimensions (up to ~1.5s)
    for (let attempt = 0; attempt < 15; attempt++) {
      const v = videoElRef.current;
      const stream = videoStreamRef.current;
      if (v && stream && v.videoWidth > 0 && v.videoHeight > 0 && v.readyState >= 2) {
        const w = 720;
        const ratio = v.videoHeight / Math.max(v.videoWidth, 1);
        const h = Math.round(w * (ratio || 0.75));
        if (!captureCanvasRef.current) captureCanvasRef.current = document.createElement("canvas");
        const c = captureCanvasRef.current;
        c.width = w;
        c.height = h;
        const cx = c.getContext("2d");
        if (!cx) return null;
        cx.drawImage(v, 0, 0, w, h);
        const dataUrl = c.toDataURL("image/jpeg", 0.7);
        const b64 = dataUrl.split(",")[1] || "";
        return { b64, mime: "image/jpeg" };
      }
      await new Promise((r) => setTimeout(r, 100));
    }
    return null;
  }, []);

  const runVisionTurn = useCallback(async (userText: string) => {
    setStatus("thinking");
    // Auto-enable camera if needed
    if (!videoStreamRef.current) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
        videoStreamRef.current = stream;
        setVisionOn(true);
        // Wait one tick so the <video> element mounts & binds the stream
        await new Promise((r) => setTimeout(r, 80));
        if (videoElRef.current) {
          videoElRef.current.srcObject = stream;
          await videoElRef.current.play().catch(() => {});
        }
      } catch {
        const reply = "Vision mode requires camera access, Sir. Please allow the camera.";
        pushHistory({ role: "assistant", content: reply });
        await speak(reply);
        return;
      }
    }
    const cap = await captureFrame();
    if (!cap) {
      const reply = "I couldn't capture a frame from the camera, Sir.";
      pushHistory({ role: "assistant", content: reply });
      await speak(reply);
      return;
    }
    try {
      const isId = ID_LANG_HINT.test(userText);
      const mode: "count_fingers" | "read_number" | undefined =
        FINGER_INTENT.test(userText)
          ? "count_fingers"
          : NUMBER_INTENT.test(userText)
            ? "read_number"
            : undefined;
      const prompt = isId
        ? `Jawab dalam Bahasa Indonesia singkat dan tepat. Pertanyaan: ${userText}`
        : userText;
      const { reply } = await vision({
        data: { prompt, imageBase64: cap.b64, mimeType: cap.mime, mode },
      });
      pushHistory({ role: "assistant", content: reply });
      await speak(reply);
    } catch (e: any) {
      setError(e?.message ?? "Vision unavailable");
    }
  }, [captureFrame, pushHistory, speak, vision, setError]);

  // ---------- Transcript routing ----------
  const handleTranscript = useCallback(async (text: string) => {
    clearSilenceTimer();
    listeningRef.current = false;
    stopRecognition();
    pushHistory({ role: "user", content: text });

    if (END_CALL_INTENT.test(text)) {
      const reply = "Ending session, Sir.";
      pushHistory({ role: "assistant", content: reply });
      await speak(reply);
      endSessionRef.current?.();
      return;
    }

    const mapOpen = text.match(MAP_OPEN_INTENT);
    if (mapOpen) {
      const loc = mapOpen[1].trim();
      setMapMode(loc);
      const reply = `Displaying map of ${loc}, Sir.`;
      pushHistory({ role: "assistant", content: reply });
      await speak(reply);
      return;
    }
    if (MAP_CLOSE_INTENT.test(text)) {
      setMapMode(null);
      const reply = "Closing map, Sir.";
      pushHistory({ role: "assistant", content: reply });
      await speak(reply);
      return;
    }

    if (VISION_INTENT.test(text)) {
      return runVisionTurn(text);
    }
    if (WEATHER_INTENT.test(text)) {
      return runWeatherTurn(text);
    }

    setStatus("thinking");
    try {
      const { reply: aiReply } = await chat({ data: { messages: historyRef.current } });
      pushHistory({ role: "assistant", content: aiReply });
      await speak(aiReply);
    } catch (e: any) {
      setError(e?.message ?? "Error");
    }
  }, [chat, speak, clearSilenceTimer, stopRecognition, pushHistory, runVisionTurn, runWeatherTurn, setError]);

  // ---------- Session control ----------
  const startSession = useCallback(async () => {
    setErrorMsg("");
    if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current);

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    stopWakeRecognition();

    const SR: any =
      typeof window !== "undefined" &&
      ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
    if (!SR) {
      setError("Browser tidak mendukung Speech Recognition. Gunakan Chrome/Edge.");
      return;
    }

    try {
      await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setError("Izin mikrofon ditolak.");
      return;
    }

    setSessionActive(true);
    sessionRef.current = true;
    listeningRef.current = false;

    if (!geoRef.current) requestGeo();

    if (!greetedRef.current) {
      greetedRef.current = true;
      const greeting = "System online. How can I assist you today, Sir?";
      pushHistory({ role: "assistant", content: greeting });
      await speak(greeting);
      return;
    }
    resumeListening();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [speak, resumeListening, pushHistory, stopWakeRecognition, setError, requestGeo]);

  // expose stable ref so wake handler can call it
  const startSessionRef = useRef(startSession);
  useEffect(() => { startSessionRef.current = startSession; }, [startSession]);

  const pauseConversation = useCallback(() => {
    setSessionActive(false);
    sessionRef.current = false;
    listeningRef.current = false;
    clearSilenceTimer();
    stopRecognition();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    stopPulse();
    setStatus("paused");
  }, [clearSilenceTimer, stopRecognition, stopPulse]);

  const endSession = useCallback(() => {
    setSessionActive(false);
    sessionRef.current = false;
    listeningRef.current = false;
    // greetedRef intentionally NOT reset — greeting plays only once per page load
    clearSilenceTimer();
    stopRecognition();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    stopPulse();
    setMuted(false);
    mutedRef.current = false;
    setStatus("idle");
    setTimeout(() => startWakeRecognition(), 200);
  }, [clearSilenceTimer, stopRecognition, stopPulse, startWakeRecognition]);

  // Stable ref so handleTranscript can trigger endSession without circular deps
  const endSessionRef = useRef(endSession);
  useEffect(() => { endSessionRef.current = endSession; }, [endSession]);

  const toggleMute = useCallback(() => {
    setMuted((m) => {
      const next = !m;
      mutedRef.current = next;
      if (next) {
        clearSilenceTimer();
        listeningRef.current = false;
        stopRecognition();
        if (audioRef.current) {
          audioRef.current.pause();
          audioRef.current = null;
        }
      } else if (sessionRef.current) {
        resumeListening();
      }
      return next;
    });
  }, [resumeListening, clearSilenceTimer, stopRecognition]);

  const handleOrbClick = useCallback(() => {
    setRippleKey((k) => k + 1);
    unlockAudio(); // ensure subsequent TTS Audio.play() is allowed (incl. wake-word triggered)
    if (status === "thinking") return;
    if (sessionRef.current) {
      pauseConversation();
      return;
    }
    if (errorMsg) {
      setErrorMsg("");
      if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current);
    }
    startSession();
  }, [status, startSession, pauseConversation, errorMsg, unlockAudio]);

  const handleFilePick = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length) setAttachedFiles((prev) => [...prev, ...files]);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

  // ---------- Vision toggle ----------
  const toggleVision = useCallback(async () => {
    if (visionOn) {
      videoStreamRef.current?.getTracks().forEach((t) => t.stop());
      videoStreamRef.current = null;
      setVisionOn(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
      videoStreamRef.current = stream;
      setVisionOn(true);
      // attach after render
      setTimeout(() => {
        if (videoElRef.current) {
          videoElRef.current.srcObject = stream;
          videoElRef.current.play().catch(() => {});
        }
      }, 50);
    } catch {
      setError("Camera permission denied.");
    }
  }, [visionOn, setError]);

  // ---------- Screen share toggle ----------
  const toggleScreenShare = useCallback(async () => {
    if (screenShareOn) {
      // revert to camera
      try {
        videoStreamRef.current?.getTracks().forEach((t) => t.stop());
        const cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
        videoStreamRef.current = cam;
        if (videoElRef.current) {
          videoElRef.current.srcObject = cam;
          videoElRef.current.play().catch(() => {});
        }
        setScreenShareOn(false);
      } catch {
        setError("Failed to switch back to camera.");
      }
      return;
    }
    try {
      const stream = await (navigator.mediaDevices as any).getDisplayMedia({ video: true });
      prevCamBeforeShareRef.current = visionOn;
      videoStreamRef.current?.getTracks().forEach((t) => t.stop());
      videoStreamRef.current = stream;
      setScreenShareOn(true);
      setVisionOn(true); // ensure PiP is visible
      stream.getVideoTracks()[0]?.addEventListener("ended", async () => {
        setScreenShareOn(false);
        videoStreamRef.current = null;
        if (prevCamBeforeShareRef.current) {
          // return to prior camera state
          try {
            const cam = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "user" }, audio: false });
            videoStreamRef.current = cam;
            if (videoElRef.current) {
              videoElRef.current.srcObject = cam;
              videoElRef.current.play().catch(() => {});
            }
            setVisionOn(true);
          } catch {
            setVisionOn(false);
          }
        } else {
          setVisionOn(false);
        }
      });
      setTimeout(() => {
        if (videoElRef.current) {
          videoElRef.current.srcObject = stream;
          videoElRef.current.play().catch(() => {});
        }
      }, 50);
    } catch {
      setError("Screen share permission denied.");
    }
  }, [screenShareOn, visionOn, setError]);

  // ---------- Privacy controls ----------
  const togglePauseWake = useCallback(() => {
    setWakePaused((p) => {
      const next = !p;
      wakePausedRef.current = next;
      if (next) {
        stopWakeRecognition();
      } else if (!sessionRef.current && !mutedRef.current) {
        setTimeout(() => startWakeRecognition(), 200);
      }
      return next;
    });
  }, [stopWakeRecognition, startWakeRecognition]);

  const disableAllFeeds = useCallback(() => {
    videoStreamRef.current?.getTracks().forEach((t) => t.stop());
    videoStreamRef.current = null;
    setVisionOn(false);
    setScreenShareOn(false);
  }, []);

  const clearMemory = useCallback(() => {
    historyRef.current = [];
    setHistory([]);
    setAttachedFiles([]);
  }, []);

  // ---------- Synthetic listening pulse (no extra mic stream — avoids conflict with SpeechRecognition) ----------
  useEffect(() => {
    const active = status === "listening" && sessionActive && !muted;
    if (!active) {
      if (micRafRef.current) cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
      setMicPulse(0);
      return;
    }
    const tick = () => {
      const t = performance.now();
      const v = 0.35 + 0.25 * (0.5 + 0.5 * Math.sin(t / 240));
      setMicPulse(v);
      micRafRef.current = requestAnimationFrame(tick);
    };
    micRafRef.current = requestAnimationFrame(tick);
    return () => {
      if (micRafRef.current) cancelAnimationFrame(micRafRef.current);
      micRafRef.current = null;
    };
  }, [status, sessionActive, muted]);

  // ---------- Mount: wake word + geo + watchdog ----------
  useEffect(() => {
    (async () => {
      try {
        await navigator.mediaDevices.getUserMedia({ audio: true });
        setStatus("armed");
        startWakeRecognition();
        requestGeo();
      } catch {
        setStatus("idle");
      }
    })();
    // Watchdog: every 8s ensure wake recognizer is alive when not in session
    const watchdog = window.setInterval(() => {
      if (
        !sessionRef.current &&
        !mutedRef.current &&
        !wakePausedRef.current &&
        !wakeRecognitionRef.current
      ) {
        startWakeRecognition();
      }
    }, 8000);
    return () => {
      window.clearInterval(watchdog);
      stopWakeRecognition();
      stopRecognition();
      videoStreamRef.current?.getTracks().forEach((t) => t.stop());
      stopPulse();
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---------- Particles canvas ----------
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    let raf = 0;
    let w = 0, h = 0;
    const DPR = Math.min(window.devicePixelRatio || 1, 2);
    const resize = () => {
      w = canvas.clientWidth;
      h = canvas.clientHeight;
      canvas.width = w * DPR;
      canvas.height = h * DPR;
      ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    };
    resize();
    window.addEventListener("resize", resize);
    type P = { x: number; y: number; vx: number; vy: number; size: number; life: number };
    const particles: P[] = Array.from({ length: 70 }, () => ({
      x: Math.random() * window.innerWidth,
      y: Math.random() * window.innerHeight,
      vx: (Math.random() - 0.5) * 0.15,
      vy: (Math.random() - 0.5) * 0.15,
      size: Math.random() * 1.4 + 0.3,
      life: Math.random(),
    }));
    const draw = () => {
      ctx.clearRect(0, 0, w, h);
      for (const p of particles) {
        p.x += p.vx; p.y += p.vy; p.life += 0.008;
        if (p.x < 0) p.x = w;
        if (p.x > w) p.x = 0;
        if (p.y < 0) p.y = h;
        if (p.y > h) p.y = 0;
        const alpha = 0.2 + 0.5 * Math.abs(Math.sin(p.life));
        ctx.beginPath();
        ctx.fillStyle = `rgba(120,200,255,${alpha})`;
        ctx.shadowColor = "rgba(80,180,255,0.9)";
        ctx.shadowBlur = 6;
        ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.shadowBlur = 0;
      raf = requestAnimationFrame(draw);
    };
    raf = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener("resize", resize);
    };
  }, []);

  const indicatorLabel =
    status === "paused" ? "PAUSED"
    : muted ? "MUTED"
    : status === "thinking" ? "THINKING…"
    : status === "speaking" ? "SPEAKING…"
    : status === "listening" ? "LISTENING…"
    : status === "error" ? "ERROR"
    : "";

  const indicatorClass =
    status === "armed" ? "ai-listen-indicator--armed"
    : status === "paused" ? "ai-listen-indicator--paused"
    : muted ? "ai-listen-indicator--muted"
    : status === "thinking" ? "ai-listen-indicator--thinking"
    : status === "speaking" ? "ai-listen-indicator--speaking"
    : status === "error" ? "ai-listen-indicator--error"
    : "ai-listen-indicator--live";

  // pulse-driven CSS variable on orb
  const pulseStyle = {
    ["--orb-pulse" as any]: orbPulse.toFixed(3),
    ["--mic-pulse" as any]: micPulse.toFixed(3),
  } as React.CSSProperties;

  const timeStr = clock.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false });
  const dateStr = clock.toLocaleDateString([], { weekday: "short", day: "2-digit", month: "short", year: "numeric" });

  // Spark particle positions (deterministic ring scatter)
  const sparks = useMemo(() => {
    return Array.from({ length: 28 }).map((_, i) => {
      const a = (i / 28) * Math.PI * 2 + (i % 2 ? 0.18 : -0.12);
      const r = 118 + (i % 4) * 9;
      return {
        sx: `${Math.cos(a) * r}px`,
        sy: `${Math.sin(a) * r}px`,
        delay: `${(i * 0.13) % 2.4}s`,
      };
    });
  }, []);

  // Pop-out (Float) mode via documentPictureInPicture
  const openPopout = useCallback(async () => {
    const dpip = (window as any).documentPictureInPicture;
    if (!dpip?.requestWindow) {
      setError("Float mode not supported in this browser.");
      return;
    }
    try {
      const win: Window = await dpip.requestWindow({ width: 280, height: 320 });
      // Copy stylesheets
      Array.from(document.styleSheets).forEach((ss) => {
        try {
          const css = Array.from((ss as CSSStyleSheet).cssRules).map((r) => r.cssText).join("");
          const style = win.document.createElement("style");
          style.textContent = css;
          win.document.head.appendChild(style);
        } catch {
          if ((ss as any).href) {
            const link = win.document.createElement("link");
            link.rel = "stylesheet";
            link.href = (ss as any).href;
            win.document.head.appendChild(link);
          }
        }
      });
      win.document.body.style.margin = "0";
      const container = win.document.createElement("div");
      container.className = "ai-popout-stage";
      win.document.body.appendChild(container);
      popoutWinRef.current = win;
      setPopoutContainer(container);
      win.addEventListener("pagehide", () => {
        popoutWinRef.current = null;
        setPopoutContainer(null);
      });
    } catch {
      setError("Failed to open Float window.");
    }
  }, [setError]);

  return (
    <main className="ai-stage">
      <canvas ref={canvasRef} className="ai-particles" />

      {/* Top HUD */}
      <header className="ai-hud-top">
        <div className="ai-brand">
          <span className="ai-brand__name">J.A.R.V.I.S.</span>
          <div className="ai-clock" aria-label="Current time">
            <span className="ai-clock__time">{timeStr}</span>
            <span className="ai-clock__date">{dateStr}</span>
          </div>
        </div>
        <div className="ai-hud-top__right">
          <div className="ai-hud-top__row">
            <button
              type="button"
              onClick={toggleVision}
              className={`ai-vision-toggle ${visionOn ? "ai-vision-toggle--on" : ""}`}
              aria-label="Toggle camera vision"
              title="Toggle Live Vision"
            >
              <span className="ai-vision-toggle__dot" />
              {visionOn ? "VISION ON" : "VISION"}
            </button>
            <button
              type="button"
              onClick={() => setPrivacyOpen((v) => !v)}
              className={`ai-privacy-toggle ${privacyOpen ? "ai-privacy-toggle--on" : ""}`}
              aria-label="Privacy settings"
              title="Privacy"
            >
              ⚿
            </button>
            <div className="ai-status-pill">
              <span className="ai-status-pill__dot" />
              <span>Online</span>
            </div>
          </div>
          {weather && (
            <div className="ai-weather-widget" title={`${weather.location}, ${weather.country}`}>
              {weather.icon && (
                <img
                  src={`https://openweathermap.org/img/wn/${weather.icon}.png`}
                  alt=""
                  className="ai-weather-widget__icon"
                />
              )}
              <span className="ai-weather-widget__temp">{weather.tempC}°</span>
              <span className="ai-weather-widget__loc">{weather.location}</span>
            </div>
          )}
          <AnimatePresence>
            {privacyOpen && (
              <motion.div
                key="priv"
                className="ai-privacy-panel"
                initial={{ opacity: 0, y: -6, scale: 0.96 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.96 }}
              >
                <div className="ai-privacy-panel__title">PRIVACY</div>
                <button type="button" className="ai-privacy-panel__item" onClick={togglePauseWake}>
                  <span>{wakePaused ? "Resume Wake-Word" : "Pause Wake-Word"}</span>
                  <span className={`ai-privacy-panel__pill ${wakePaused ? "off" : "on"}`}>
                    {wakePaused ? "OFF" : "ON"}
                  </span>
                </button>
                <button type="button" className="ai-privacy-panel__item" onClick={disableAllFeeds}>
                  <span>Disable Camera / Screen</span>
                  <span className={`ai-privacy-panel__pill ${visionOn || screenShareOn ? "on" : "off"}`}>
                    {visionOn || screenShareOn ? "LIVE" : "OFF"}
                  </span>
                </button>
                <button type="button" className="ai-privacy-panel__item ai-privacy-panel__item--danger" onClick={clearMemory}>
                  Clear Memory
                </button>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </header>

      {/* Map background (Map Mode) */}
      <AnimatePresence>
        {mapMode && (
          <motion.div
            key="map"
            className="ai-map-bg"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.6 }}
          >
            <iframe
              title={`Map of ${mapMode}`}
              src={`https://maps.google.com/maps?q=${encodeURIComponent(mapMode)}&t=k&z=12&output=embed`}
              loading="lazy"
              allowFullScreen
            />
          </motion.div>
        )}
      </AnimatePresence>
      {mapMode && (
        <button type="button" className="ai-map-close" onClick={() => setMapMode(null)}>
          ✕ CLOSE MAP
        </button>
      )}

      {/* HUD decor (stays full-screen; slides outward in map mode) */}
      <div className={`ai-hud-decor ${mapMode ? "ai-hud-decor--map" : ""}`} aria-hidden="true">
        <svg className="ai-hud-lines" viewBox="0 0 1200 600" preserveAspectRatio="xMidYMid meet">
          <g className="ai-hud-decor__left">
            <line x1="0" y1="400" x2="460" y2="400" stroke="rgba(100,190,255,0.45)" strokeWidth="1" fill="none" />
            <g fill="rgba(160,220,255,0.9)">
              {Array.from({ length: 14 }).map((_, i) => (
                <circle key={`l-${i}`} cx={40 + i * 35} cy={i % 2 === 0 ? 260 : 340} r="1.5" />
              ))}
            </g>
            <g fontFamily="JetBrains Mono, monospace" fill="rgba(170,225,255,0.85)" fontSize="10" letterSpacing="2">
              <text x="40" y="430">JARVIS</text>
              <text x="40" y="444" opacity="0.6">v1.0.7 // ONLINE</text>
            </g>
          </g>
          <g className="ai-hud-decor__right">
            <line x1="740" y1="220" x2="1200" y2="220" stroke="rgba(100,190,255,0.45)" strokeWidth="1" fill="none" />
            <g fill="rgba(160,220,255,0.9)">
              {Array.from({ length: 14 }).map((_, i) => (
                <circle key={`r-${i}`} cx={720 + i * 35} cy={i % 2 === 0 ? 300 : 220} r="1.5" />
              ))}
            </g>
            <g fontFamily="JetBrains Mono, monospace" fill="rgba(170,225,255,0.85)" fontSize="10" letterSpacing="2">
              <text x="760" y="200">SYS_STATUS: OPTIMAL</text>
              <text x="760" y="214">SCAN_ACTIVE [00.0.2]</text>
            </g>
          </g>
        </svg>
      </div>

      {/* Orb + rings (shrinks/moves to corner in map mode) */}
      <motion.div
        className={`ai-orb-wrap ${mapMode ? "ai-orb-wrap--map" : ""}`}
        animate={mapMode ? { rotate: 360 } : { rotate: 0 }}
        transition={{ duration: 1.2, ease: "easeInOut" }}
        transformTemplate={(_, generated) =>
          mapMode
            ? `scale(0.7) ${generated}`
            : `translate(-50%, -50%) ${generated}`
        }
      >

        <svg className="ai-ring ai-ring--1" viewBox="0 0 300 300">
          <circle cx="150" cy="150" r="140" fill="none" stroke="rgba(120,200,255,0.5)" strokeWidth="1" />
          <circle cx="150" cy="150" r="140" fill="none" stroke="rgba(160,220,255,0.95)" strokeWidth="1.4" strokeDasharray="50 380" />
        </svg>
        <svg className="ai-ring ai-ring--2" viewBox="0 0 300 300">
          <circle cx="150" cy="150" r="115" fill="none" stroke="rgba(120,200,255,0.55)" strokeWidth="1" strokeDasharray="3 8" />
        </svg>
        <svg className="ai-ring ai-ring--3" viewBox="0 0 300 300">
          <circle cx="150" cy="150" r="92" fill="none" stroke="rgba(140,210,255,0.6)" strokeWidth="0.8" />
          <g stroke="rgba(180,230,255,0.8)" strokeWidth="1" strokeLinecap="round">
            {Array.from({ length: 24 }).map((_, i) => {
              const a = (i / 24) * Math.PI * 2;
              const x1 = 150 + Math.cos(a) * 88;
              const y1 = 150 + Math.sin(a) * 88;
              const x2 = 150 + Math.cos(a) * (i % 3 === 0 ? 100 : 94);
              const y2 = 150 + Math.sin(a) * (i % 3 === 0 ? 100 : 94);
              return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />;
            })}
          </g>
        </svg>

        <div
          className={`ai-mic-ring ${status === "listening" ? "ai-mic-ring--active" : ""}`}
          style={pulseStyle}
          aria-hidden="true"
        />
        <motion.button
          type="button"
          onClick={handleOrbClick}
          aria-label="Activate JARVIS"
          className={`ai-core ai-core--btn ai-core--${status}`}
          style={pulseStyle}
          animate={{ scale: status === "speaking" ? 1 + orbPulse * 0.12 : 1 }}
          whileTap={{ scale: 0.92 }}
          transition={{ type: "spring", stiffness: 220, damping: 18 }}
          transformTemplate={(_, t) => `translate(-50%, -50%) ${t}`}
        >
          <div className="ai-core__glow" />
          <div className="ai-core__inner" />
          <div className="ai-core__hot" />
          <div key={rippleKey} className={`ai-core__ripple ${rippleKey ? "ai-core__ripple--fire" : ""}`} />
          <div className="ai-core__aura" aria-hidden="true" />
          <div className="ai-core__sparks" aria-hidden="true">
            {sparks.map((s, i) => (
              <span
                key={i}
                className="ai-spark"
                style={{
                  ["--sx" as any]: s.sx,
                  ["--sy" as any]: s.sy,
                  animationDelay: s.delay,
                }}
              />
            ))}
          </div>
        </motion.button>
      </motion.div>

      {/* Pop-out (Float) button */}
      <button
        type="button"
        className="ai-popout-btn"
        onClick={openPopout}
        aria-label="Pop out orb"
        title="Float (Picture-in-Picture)"
      >
        ⤢
      </button>

      {/* Pop-out portal — mirrors the orb in a floating window */}
      {popoutContainer && createPortal(
        <div className="ai-orb-wrap" style={{ position: "relative", width: 220, height: 220 }}>
          <div
            className={`ai-mic-ring ${status === "listening" ? "ai-mic-ring--active" : ""}`}
            style={pulseStyle}
            aria-hidden="true"
          />
          <div
            className={`ai-core ai-core--${status}`}
            style={pulseStyle}
          >
            <div className="ai-core__glow" />
            <div className="ai-core__inner" />
            <div className="ai-core__hot" />
          </div>
        </div>,
        popoutContainer
      )}

      {/* Top-left status indicator */}
      <AnimatePresence>
        {indicatorLabel && (
          <motion.div
            key={indicatorClass + indicatorLabel}
            initial={{ opacity: 0, scale: 0.9, y: -4 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.9, y: -4 }}
            transition={{ duration: 0.18 }}
            className={`ai-listen-indicator ${indicatorClass}`}
          >
            <span className="ai-listen-indicator__dot" />
            {indicatorLabel}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Error nudge near orb */}
      <AnimatePresence>
        {errorMsg && (
          <motion.div
            key="err"
            initial={{ opacity: 0, x: 10, scale: 0.95 }}
            animate={{ opacity: 1, x: 0, scale: 1 }}
            exit={{ opacity: 0, x: 10, scale: 0.95 }}
            className="ai-error-nudge"
          >
            <span className="ai-error-nudge__dot" />
            {errorMsg}
          </motion.div>
        )}
      </AnimatePresence>

      {/* Bottom HUD */}
      <div className="ai-convo">
        <AnimatePresence mode="wait">
          {sessionActive ? (
            <motion.button
              key="mute"
              type="button"
              onClick={toggleMute}
              className={`ai-mute-btn ${muted ? "ai-mute-btn--on" : ""}`}
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.18 }}
            >
              <span className="ai-mute-btn__dot" />
              {muted ? "UNMUTE" : "MUTE"}
            </motion.button>
          ) : status === "paused" ? (
            <motion.button
              key="end"
              type="button"
              onClick={() => setConfirmEndOpen(true)}
              className="ai-end-btn"
              initial={{ opacity: 0, scale: 0.9 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.9 }}
              transition={{ duration: 0.18 }}
            >
              <span className="ai-end-btn__dot" />
              END SESSION
            </motion.button>
          ) : (status === "thinking" || status === "speaking" || status === "error") ? (
            <motion.div
              key="hint"
              className="ai-convo__status"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
            >
              {status === "thinking" && "◌ THINKING…"}
              {status === "speaking" && "▶ SPEAKING…"}
              {status === "error" && "✕ ERROR"}
            </motion.div>
          ) : null}
        </AnimatePresence>
      </div>

      {/* Mini-orb chat launcher */}
      <button
        ref={miniOrbRef}
        type="button"
        onClick={() => setChatOpen((v) => !v)}
        className={`ai-mini-orb ${chatOpen ? "ai-mini-orb--open" : ""}`}
        aria-label="Open conversation log"
      >
        <span className="ai-mini-orb__core" />
        {history.length > 0 && !chatOpen && (
          <span className="ai-mini-orb__badge">{history.length}</span>
        )}
      </button>

      {/* Mini chat panel */}
      <AnimatePresence>
        {chatOpen && (
          <motion.aside
            ref={chatPanelRef}
            key="chat"
            className="ai-mini-chat"
            role="dialog"
            aria-label="Conversation log"
            initial={{ opacity: 0, scale: 0.1, x: -40, y: 40 }}
            animate={{ opacity: 1, scale: 1, x: 0, y: 0 }}
            exit={{ opacity: 0, scale: 0.1, x: -40, y: 40 }}
            transition={{ type: "spring", stiffness: 280, damping: 26 }}
            style={{ transformOrigin: "0% 100%" }}
          >
            <header className="ai-mini-chat__header">
              <span className="ai-mini-chat__title">CONVERSATION LOG</span>
              <div className="ai-mini-chat__header-actions">
                <button
                  type="button"
                  className="ai-mini-chat__help"
                  onClick={() => setCheatsheetOpen((v) => !v)}
                  aria-label="Show command examples"
                  title="Command examples"
                >
                  ?
                </button>
                <button
                  type="button"
                  className="ai-mini-chat__close"
                  onClick={() => setChatOpen(false)}
                  aria-label="Close conversation log"
                >
                  ×
                </button>
              </div>
            </header>

            <AnimatePresence>
              {cheatsheetOpen && (
                <motion.div
                  key="cheat"
                  className="ai-cheatsheet"
                  initial={{ opacity: 0, y: -8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -8 }}
                >
                  <div className="ai-cheatsheet__title">EXAMPLE COMMANDS</div>
                  <ul className="ai-cheatsheet__list">
                    <li>"Jarvis, show me a map of London"</li>
                    <li>"What is on my screen?"</li>
                    <li>"What do you see?"</li>
                    <li>"Weather update"</li>
                    <li>"Jarvis, what time is it?"</li>
                  </ul>
                  <button
                    type="button"
                    className="ai-cheatsheet__close"
                    onClick={() => setCheatsheetOpen(false)}
                  >
                    Close
                  </button>
                </motion.div>
              )}
            </AnimatePresence>

            <div className="ai-mini-chat__body" ref={chatScrollRef}>
              {history.length === 0 ? (
                <div className="ai-mini-chat__empty">No conversation yet. Say "Jarvis" or tap the core.</div>
              ) : (
                history.map((m, i) => (
                  <div
                    key={i}
                    className={`ai-mini-chat__msg ai-mini-chat__msg--${m.role}`}
                  >
                    <span className="ai-mini-chat__role">
                      {m.role === "user" ? "YOU" : "JARVIS"}
                    </span>
                    <span className="ai-mini-chat__text">{m.content}</span>
                  </div>
                ))
              )}
            </div>

            <AnimatePresence>
              {showNewMsgPill && (
                <motion.button
                  key="newpill"
                  type="button"
                  className="ai-newmsg-pill"
                  onClick={scrollChatToBottom}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 8 }}
                >
                  ↓ New messages
                </motion.button>
              )}
            </AnimatePresence>

            <footer className="ai-mini-chat__footer">
              <button
                type="button"
                className="ai-mini-chat__attach"
                onClick={() => fileInputRef.current?.click()}
                aria-label="Attach file"
                title="Attach file"
              >
                +
              </button>
              <input
                ref={fileInputRef}
                type="file"
                multiple
                hidden
                onChange={handleFilePick}
              />
              <div className="ai-mini-chat__files">
                {attachedFiles.length === 0 ? (
                  <span className="ai-mini-chat__files-empty">Attach files via +</span>
                ) : (
                  attachedFiles.map((f, i) => (
                    <span key={i} className="ai-mini-chat__file-chip" title={f.name}>
                      {f.name}
                    </span>
                  ))
                )}
              </div>
            </footer>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* Live Vision PIP */}
      <AnimatePresence>
        {visionOn && (
          <motion.div
            key="pip"
            className="ai-pip"
            drag
            dragMomentum={false}
            dragConstraints={{ top: 0, left: 0, right: window.innerWidth - 260, bottom: window.innerHeight - 200 }}
            initial={{ opacity: 0, scale: 0.8 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.8 }}
            transition={{ type: "spring", stiffness: 240, damping: 22 }}
          >
            <div className="ai-pip__frame">
              <video ref={videoElRef} className="ai-pip__video" autoPlay muted playsInline />
              <div className="ai-pip__corner ai-pip__corner--tl" />
              <div className="ai-pip__corner ai-pip__corner--tr" />
              <div className="ai-pip__corner ai-pip__corner--bl" />
              <div className="ai-pip__corner ai-pip__corner--br" />
              <div className="ai-pip__scan" />
              <div className="ai-pip__live"><span /> {screenShareOn ? "SCREEN" : "LIVE"}</div>
              <button
                type="button"
                className="ai-pip__close"
                onClick={toggleVision}
                aria-label="Close camera"
              >×</button>
              <button
                type="button"
                className={`ai-pip__share ${screenShareOn ? "ai-pip__share--on" : ""}`}
                onClick={toggleScreenShare}
                aria-label="Toggle screen share"
                title={screenShareOn ? "Switch to camera" : "Share screen"}
              >
                {screenShareOn ? "▣" : "⧉"}
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>

      {/* End-session confirmation */}
      <AlertDialog open={confirmEndOpen} onOpenChange={setConfirmEndOpen}>
        <AlertDialogContent className="ai-confirm">
          <AlertDialogHeader>
            <AlertDialogTitle className="ai-confirm__title">TERMINATE SESSION</AlertDialogTitle>
            <AlertDialogDescription className="ai-confirm__desc">
              Sir, are you sure you wish to terminate the current session?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="ai-confirm__cancel">Cancel</AlertDialogCancel>
            <AlertDialogAction
              className="ai-confirm__confirm"
              onClick={() => { setConfirmEndOpen(false); endSession(); }}
            >
              Confirm
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div className="ai-vignette" />
      <div className="ai-grid" />
    </main>
  );
}
