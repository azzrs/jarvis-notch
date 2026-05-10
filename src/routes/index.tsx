import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState, useCallback } from "react";
import { useServerFn } from "@tanstack/react-start";
import { chatWithGemini, synthesizeSpeech } from "@/lib/ai.functions";

type ChatMsg = { role: "user" | "assistant"; content: string };
type Status = "idle" | "listening" | "thinking" | "speaking" | "paused" | "error";

export const Route = createFileRoute("/")({
  component: Index,
  head: () => ({
    meta: [
      { title: "JARVIS — System Online" },
      { name: "description", content: "JARVIS AI core interface." },
    ],
  }),
});

function Index() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const chat = useServerFn(chatWithGemini);
  const tts = useServerFn(synthesizeSpeech);
  const [status, setStatus] = useState<Status>("idle");
  const [errorMsg, setErrorMsg] = useState("");
  const [muted, setMuted] = useState(false);
  const [sessionActive, setSessionActive] = useState(false);
  const [history, setHistory] = useState<ChatMsg[]>([]);
  const [chatOpen, setChatOpen] = useState(false);
  const [attachedFiles, setAttachedFiles] = useState<File[]>([]);
  const historyRef = useRef<ChatMsg[]>([]);
  const recognitionRef = useRef<any>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const greetedRef = useRef(false);
  const mutedRef = useRef(false);
  const sessionRef = useRef(false);
  const silenceTimerRef = useRef<number | null>(null);
  const listeningRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const QUIET_PROMPT =
    "It appears you have gone quiet, Sir. Are you still there? Please let me know if you require any assistance or if we are simply enjoying a moment of silence. I remain on standby whenever you are ready to proceed.";

  useEffect(() => { mutedRef.current = muted; }, [muted]);
  useEffect(() => { sessionRef.current = sessionActive; }, [sessionActive]);
  useEffect(() => {
    if (chatOpen && chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatOpen, history]);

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

  const pushHistory = useCallback((msg: ChatMsg) => {
    historyRef.current = [...historyRef.current, msg].slice(-30);
    setHistory(historyRef.current);
  }, []);

  const beginRecognition = useCallback(() => {
    if (!sessionRef.current || mutedRef.current) return;
    const SR: any =
      typeof window !== "undefined" &&
      ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
    if (!SR) return;
    // Tear down any existing instance silently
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
      const text = e.results[0][0].transcript;
      handleTranscript(text);
    };
    rec.onerror = (e: any) => {
      if (e.error === "no-speech" || e.error === "aborted") return;
      setErrorMsg(`Mic error: ${e.error}`);
    };
    rec.onend = () => {
      // Only auto-restart if we are still in active listening mode
      if (listeningRef.current && sessionRef.current && !mutedRef.current) {
        setTimeout(() => {
          if (listeningRef.current && sessionRef.current && !mutedRef.current) {
            beginRecognition();
          }
        }, 300);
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
  }, [clearSilenceTimer, stopRecognition, pushHistory]);

  const resumeListening = useCallback(() => {
    if (!sessionRef.current || mutedRef.current) {
      setStatus(sessionRef.current ? "listening" : "idle");
      return;
    }
    setStatus("listening");
    // Small delay to let mic resources settle after audio playback
    setTimeout(() => {
      if (sessionRef.current && !mutedRef.current) {
        listeningRef.current = true;
        beginRecognition();
      }
    }, 250);
  }, [beginRecognition]);

  const speak = useCallback(async (text: string) => {
    // Ensure recognition is fully torn down before speaking
    listeningRef.current = false;
    stopRecognition();

    if (mutedRef.current) {
      if (sessionRef.current) {
        resumeListening();
      } else {
        setStatus("idle");
      }
      return;
    }
    setStatus("speaking");
    try {
      const { audio } = await tts({ data: { text } });
      const url = `data:audio/mpeg;base64,${audio}`;
      const a = new Audio(url);
      audioRef.current = a;
      const resume = () => {
        audioRef.current = null;
        if (sessionRef.current) {
          resumeListening();
        } else {
          setStatus("idle");
        }
      };
      a.onended = resume;
      a.onerror = resume;
      await a.play();
    } catch {
      if (sessionRef.current) {
        resumeListening();
      } else {
        setStatus("idle");
      }
    }
  }, [tts, resumeListening, stopRecognition]);

  const handleTranscript = useCallback(async (text: string) => {
    clearSilenceTimer();
    listeningRef.current = false;
    stopRecognition();
    pushHistory({ role: "user", content: text });
    setStatus("thinking");
    try {
      const { reply: aiReply } = await chat({ data: { messages: historyRef.current } });
      pushHistory({ role: "assistant", content: aiReply });
      await speak(aiReply);
    } catch (e: any) {
      setErrorMsg(e?.message ?? "Error");
      setStatus("error");
      setSessionActive(false);
    }
  }, [chat, speak, clearSilenceTimer, stopRecognition, pushHistory]);

  const startSession = useCallback(async () => {
    setErrorMsg("");

    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }

    const SR: any =
      typeof window !== "undefined" &&
      ((window as any).SpeechRecognition || (window as any).webkitSpeechRecognition);
    if (!SR) {
      setErrorMsg("Browser tidak mendukung Speech Recognition. Gunakan Chrome/Edge.");
      setStatus("error");
      return;
    }

    try {
      await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      setErrorMsg("Izin mikrofon ditolak.");
      setStatus("error");
      return;
    }

    setSessionActive(true);
    sessionRef.current = true;
    listeningRef.current = false;

    if (!greetedRef.current) {
      greetedRef.current = true;
      const greeting = "System online. How can I assist you today, Sir?";
      pushHistory({ role: "assistant", content: greeting });
      await speak(greeting);
      return;
    }

    resumeListening();
  }, [speak, resumeListening, pushHistory]);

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
    setStatus("paused");
  }, [clearSilenceTimer, stopRecognition]);

  const endSession = useCallback(() => {
    setSessionActive(false);
    sessionRef.current = false;
    listeningRef.current = false;
    greetedRef.current = false;
    clearSilenceTimer();
    stopRecognition();
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current = null;
    }
    setMuted(false);
    mutedRef.current = false;
    setStatus("idle");
  }, [clearSilenceTimer, stopRecognition]);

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
    if (status === "thinking") return;
    if (sessionRef.current) {
      pauseConversation();
      return;
    }
    // From idle, paused, or error → start/resume session
    startSession();
  }, [status, startSession, pauseConversation]);

  const handleFilePick = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files ? Array.from(e.target.files) : [];
    if (files.length) setAttachedFiles((prev) => [...prev, ...files]);
    if (fileInputRef.current) fileInputRef.current.value = "";
  }, []);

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
        p.x += p.vx;
        p.y += p.vy;
        p.life += 0.008;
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

  const lastUser = [...history].reverse().find((m) => m.role === "user");
  const lastAssistant = [...history].reverse().find((m) => m.role === "assistant");

  return (
    <main className="ai-stage">
      <canvas ref={canvasRef} className="ai-particles" />

      {/* Top HUD bar */}
      <header className="ai-hud-top">
        <div className="ai-brand">
          <span className="ai-brand__dot" />
          <span className="ai-brand__name">JARVIS</span>
        </div>
        <div className="ai-status-pill">
          <span className="ai-status-pill__dot" />
          <span>Online</span>
        </div>
      </header>

      {/* Orb + HUD */}
      <div className="ai-orb-wrap">
        {/* HUD lines extending from the orb */}
        <svg className="ai-hud-lines" viewBox="0 0 1200 600" preserveAspectRatio="xMidYMid meet">
          <g stroke="rgba(100,190,255,0.45)" strokeWidth="1" fill="none">
            <line x1="0" y1="260" x2="520" y2="260" />
            <line x1="0" y1="300" x2="500" y2="300" />
            <line x1="0" y1="340" x2="540" y2="340" />
            <line x1="680" y1="260" x2="1200" y2="260" />
            <line x1="700" y1="300" x2="1200" y2="300" />
            <line x1="660" y1="340" x2="1200" y2="340" />
            <line x1="0" y1="400" x2="460" y2="400" />
            <line x1="740" y1="220" x2="1200" y2="220" />
          </g>
          <g fill="rgba(160,220,255,0.9)">
            {Array.from({ length: 14 }).map((_, i) => (
              <circle key={`l-${i}`} cx={40 + i * 35} cy={i % 2 === 0 ? 260 : 340} r="1.5" />
            ))}
            {Array.from({ length: 14 }).map((_, i) => (
              <circle key={`r-${i}`} cx={720 + i * 35} cy={i % 2 === 0 ? 300 : 220} r="1.5" />
            ))}
          </g>
          <g fontFamily="JetBrains Mono, monospace" fill="rgba(170,225,255,0.85)" fontSize="10" letterSpacing="2">
            <text x="760" y="200">SYS_STATUS: OPTIMAL</text>
            <text x="760" y="214">SCAN_ACTIVE [00.0.2]</text>
            <text x="40" y="430">JARVIS</text>
            <text x="40" y="444" opacity="0.6">v1.0.7 // ONLINE</text>
          </g>
          <g stroke="rgba(120,200,255,0.4)" strokeWidth="0.8" fill="none">
            <path d="M520 260 L580 290 L620 290" />
            <path d="M680 340 L640 310 L600 310" />
          </g>
        </svg>

        {/* Outer rotating rings */}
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

        {/* Core (clickable) */}
        <button
          type="button"
          onClick={handleOrbClick}
          aria-label="Activate JARVIS"
          className={`ai-core ai-core--btn ai-core--${status}`}
        >
          <div className="ai-core__glow" />
          <div className="ai-core__inner" />
          <div className="ai-core__hot" />
        </button>

      </div>

      {/* Top-left listening / muted / paused indicator */}
      {(sessionActive || status === "paused") && (
        <div
          className={`ai-listen-indicator ${
            status === "paused"
              ? "ai-listen-indicator--paused"
              : muted
              ? "ai-listen-indicator--muted"
              : status === "thinking"
              ? "ai-listen-indicator--thinking"
              : status === "speaking"
              ? "ai-listen-indicator--speaking"
              : "ai-listen-indicator--live"
          }`}
        >
          <span className="ai-listen-indicator__dot" />
          {status === "paused"
            ? "PAUSED"
            : muted
            ? "MUTED"
            : status === "thinking"
            ? "THINKING…"
            : status === "speaking"
            ? "SPEAKING…"
            : "LISTENING…"}
        </div>
      )}

      {/* Bottom HUD: mute toggle when active, end-session when paused, status hint otherwise */}
      <div className="ai-convo">
        {sessionActive ? (
          <button
            type="button"
            onClick={toggleMute}
            className={`ai-mute-btn ${muted ? "ai-mute-btn--on" : ""}`}
          >
            <span className="ai-mute-btn__dot" />
            {muted ? "UNMUTE" : "MUTE"}
          </button>
        ) : status === "paused" ? (
          <button
            type="button"
            onClick={endSession}
            className="ai-end-btn"
          >
            <span className="ai-end-btn__dot" />
            END SESSION
          </button>
        ) : (
          <div className="ai-convo__status">
            {status === "thinking" && "◌ THINKING…"}
            {status === "speaking" && "▶ SPEAKING…"}
            {status === "error" && "✕ ERROR"}
            {status === "idle" && "TAP CORE TO SPEAK"}
          </div>
        )}
        {errorMsg && <div className="ai-convo__err">{errorMsg}</div>}
      </div>

      {/* Mini-orb chat launcher (bottom left) */}
      <button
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

      {chatOpen && (
        <aside className="ai-mini-chat" role="dialog" aria-label="Conversation log">
          <header className="ai-mini-chat__header">
            <span className="ai-mini-chat__title">CONVERSATION LOG</span>
            <button
              type="button"
              className="ai-mini-chat__close"
              onClick={() => setChatOpen(false)}
              aria-label="Close conversation log"
            >
              ×
            </button>
          </header>

          <div className="ai-mini-chat__body" ref={chatScrollRef}>
            {history.length === 0 ? (
              <div className="ai-mini-chat__empty">No conversation yet. Tap the core to begin.</div>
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

          {(lastUser || lastAssistant) && (
            <div className="ai-mini-chat__latest">
              <span className="ai-mini-chat__latest-label">LATEST</span>
              <span className="ai-mini-chat__latest-text">
                {(lastAssistant ?? lastUser)?.content}
              </span>
            </div>
          )}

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
        </aside>
      )}

      <div className="ai-vignette" />
      <div className="ai-grid" />
    </main>
  );
}
