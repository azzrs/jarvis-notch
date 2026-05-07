import { createFileRoute } from "@tanstack/react-router";
import { useEffect, useRef } from "react";

export const Route = createFileRoute("/")({
  component: Index,
  head: () => ({
    meta: [
      { title: "AI Core — System Online" },
      { name: "description", content: "Advanced AI core interface." },
    ],
  }),
});

function Index() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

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

    type P = { a: number; r: number; speed: number; size: number; life: number };
    const particles: P[] = Array.from({ length: 90 }, () => ({
      a: Math.random() * Math.PI * 2,
      r: 140 + Math.random() * 220,
      speed: (Math.random() * 0.4 + 0.1) * (Math.random() > 0.5 ? 1 : -1) * 0.005,
      size: Math.random() * 1.6 + 0.3,
      life: Math.random(),
    }));

    const start = performance.now();
    const draw = (t: number) => {
      const dt = (t - start) / 1000;
      const cx = w / 2;
      const cy = h / 2;
      ctx.clearRect(0, 0, w, h);

      // particles
      for (const p of particles) {
        p.a += p.speed;
        p.life += 0.005;
        const wobble = Math.sin(dt * 0.8 + p.a * 4) * 6;
        const x = cx + Math.cos(p.a) * (p.r + wobble);
        const y = cy + Math.sin(p.a) * (p.r + wobble);
        const alpha = 0.25 + 0.5 * Math.abs(Math.sin(p.life));
        ctx.beginPath();
        ctx.fillStyle = `rgba(120,200,255,${alpha})`;
        ctx.shadowColor = "rgba(80,180,255,0.9)";
        ctx.shadowBlur = 8;
        ctx.arc(x, y, p.size, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.shadowBlur = 0;

      // faint connection arcs
      ctx.strokeStyle = "rgba(100,180,255,0.06)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 5; i++) {
        ctx.beginPath();
        ctx.arc(cx, cy, 180 + i * 30 + Math.sin(dt + i) * 4, 0, Math.PI * 2);
        ctx.stroke();
      }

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

      <div className="ai-orb-wrap">
        {/* outer rotating rings */}
        <svg className="ai-ring ai-ring--1" viewBox="0 0 300 300">
          <defs>
            <linearGradient id="rg1" x1="0" x2="1">
              <stop offset="0" stopColor="#7ecbff" stopOpacity="0" />
              <stop offset="0.5" stopColor="#7ecbff" stopOpacity="1" />
              <stop offset="1" stopColor="#7ecbff" stopOpacity="0" />
            </linearGradient>
          </defs>
          <circle cx="150" cy="150" r="140" fill="none" stroke="url(#rg1)" strokeWidth="1" strokeDasharray="6 10" />
        </svg>
        <svg className="ai-ring ai-ring--2" viewBox="0 0 300 300">
          <circle cx="150" cy="150" r="120" fill="none" stroke="rgba(120,200,255,0.45)" strokeWidth="0.8" strokeDasharray="2 6" />
          <circle cx="150" cy="150" r="120" fill="none" stroke="rgba(120,200,255,0.9)" strokeWidth="1.2" strokeDasharray="40 320" />
        </svg>
        <svg className="ai-ring ai-ring--3" viewBox="0 0 300 300">
          <circle cx="150" cy="150" r="100" fill="none" stroke="rgba(140,210,255,0.3)" strokeWidth="0.6" />
          <g stroke="rgba(180,230,255,0.85)" strokeWidth="1.2" strokeLinecap="round">
            {Array.from({ length: 24 }).map((_, i) => {
              const a = (i / 24) * Math.PI * 2;
              const x1 = 150 + Math.cos(a) * 96;
              const y1 = 150 + Math.sin(a) * 96;
              const x2 = 150 + Math.cos(a) * (i % 3 === 0 ? 108 : 102);
              const y2 = 150 + Math.sin(a) * (i % 3 === 0 ? 108 : 102);
              return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} />;
            })}
          </g>
        </svg>

        {/* core */}
        <div className="ai-core">
          <div className="ai-core__glow" />
          <div className="ai-core__inner" />
          <div className="ai-core__hot" />
          <div className="ai-core__scan" />
        </div>
      </div>

      <div className="ai-status" aria-live="polite">
        <span className="ai-status__dot" />
        <h1 className="ai-status__text">SYSTEM ONLINE</h1>
        <div className="ai-status__sub">
          <span>NEURAL LINK</span>
          <span>•</span>
          <span>v3.14.2</span>
          <span>•</span>
          <span>SECURE</span>
        </div>
      </div>

      <div className="ai-vignette" />
      <div className="ai-grid" />
    </main>
  );
}
