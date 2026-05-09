import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef, useState, useCallback } from "react";
import { useServerFn } from "@tanstack/react-start";
import { chatWithGemini, synthesizeSpeech } from "@/lib/ai.functions";

type ChatMsg = { role: "user" | "assistant"; content: string };
type Status = "idle" | "listening" | "thinking" | "speaking" | "error";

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
  const [transcript, setTranscript] = useState("");
  const [reply, setReply] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [muted, setMuted] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const historyRef = useRef<ChatMsg[]>([]);
  const recognitionRef = useRef<any>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const greetedRef = useRef(false);
  const mutedRef = useRef(false);
  useEffect(() => { mutedRef.current = muted; }, [muted]);

  const speak = useCallback(async (text: string) => {
    if (mutedRef.current) { setStatus("idle"); return; }
    setStatus("speaking");
    try {
      const { audio } = await tts({ data: { text } });
      const url = `data:audio/mpeg;base64,${audio}`;
      const a = new Audio(url);
      audioRef.current = a;
      a.onended = () => setStatus("idle");
      a.onerror = () => setStatus("idle");
      await a.play();
    } catch {
      setStatus("idle");
    }
  }, [tts]);

  const handleTranscript = useCallback(async (text: string) => {
    setTranscript(text);
    setStatus("thinking");
    try {
      const next: ChatMsg[] = [...historyRef.current, { role: "user", content: text }];
      const { reply: aiReply } = await chat({ data: { messages: next } });
      historyRef.current = [...next, { role: "assistant" as const, content: aiReply }].slice(-12);
      setReply(aiReply);
      await speak(aiReply);
    } catch (e: any) {
      setErrorMsg(e?.message ?? "Error");
      setStatus("error");
    }
  }, [chat, speak]);

  const startListening = useCallback(async () => {
    setErrorMsg("");
    setReply("");
    setTranscript("");
    setMenuOpen(false);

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

    // First-time greeting after mic is successfully activated
    if (!greetedRef.current) {
      greetedRef.current = true;
      const greeting = "System online. How can I assist you today, Sir?";
      setReply(greeting);
      setStatus("idle");
      await speak(greeting);
      return;
    }

    const rec = new SR();
    rec.lang = "id-ID";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.continuous = false;
    rec.onresult = (e: any) => {
      const text = e.results[0][0].transcript;
      handleTranscript(text);
    };
    rec.onerror = (e: any) => {
      setErrorMsg(`Mic error: ${e.error}`);
      setStatus("error");
    };
    rec.onend = () => {
      setStatus((s) => (s === "listening" ? "idle" : s));
    };

    recognitionRef.current = rec;
    setStatus("listening");
    rec.start();
  }, [handleTranscript, speak]);

  const handleOrbClick = useCallback(() => {
    if (status === "listening") {
      setMenuOpen((o) => !o);
      return;
    }
    if (status === "speaking") {
      audioRef.current?.pause();
      setStatus("idle");
      return;
    }
    if (status === "thinking") return;
    // idle / error → start (or resume) listening
    startListening();
  }, [status, startListening]);

  const pauseConversation = useCallback(() => {
    setMenuOpen(false);
    try { recognitionRef.current?.stop(); } catch { /* noop */ }
    setStatus("idle");
  }, []);

  const toggleMute = useCallback(() => {
    setMenuOpen(false);
    setMuted((m) => {
      const next = !m;
      if (next && audioRef.current) {
        audioRef.current.pause();
        audioRef.current = null;
      }
      return next;
    });
  }, []);

  // Close menu on outside click / Escape
  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    const onClick = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest(".ai-orb-menu") && !target.closest(".ai-core--btn")) {
        setMenuOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("mousedown", onClick);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("mousedown", onClick);
    };
  }, [menuOpen]);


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

        {/* Indicator badge next to orb */}
        {(status === "listening" || muted) && (
          <div className={`ai-orb-badge ${muted ? "ai-orb-badge--muted" : "ai-orb-badge--live"}`}>
            <span className="ai-orb-badge__dot" />
            {muted ? "MUTED" : "LISTENING"}
          </div>
        )}
        {menuOpen && status === "listening" && (
          <div className="ai-orb-menu" role="menu">
            <button type="button" className="ai-orb-menu__item" onClick={pauseConversation}>
              ⏸  Pause Conversation
            </button>
            <button type="button" className="ai-orb-menu__item" onClick={toggleMute}>
              {muted ? "🔊  Unmute" : "🔇  Mute"}
            </button>
          </div>
        )}
      </div>

      {/* Status / transcript HUD */}
      <div className="ai-convo">
        <div className="ai-convo__status">
          {status === "idle" && "TAP CORE TO SPEAK"}
          {status === "listening" && "● LISTENING…"}
          {status === "thinking" && "◌ THINKING…"}
          {status === "speaking" && "▶ SPEAKING…"}
          {status === "error" && "✕ ERROR"}
        </div>
        {transcript && <div className="ai-convo__user">YOU: {transcript}</div>}
        {reply && <div className="ai-convo__ai">JARVIS: {reply}</div>}
        {errorMsg && <div className="ai-convo__err">{errorMsg}</div>}
      </div>

      <div className="ai-vignette" />
      <div className="ai-grid" />
    </main>
  );
}
