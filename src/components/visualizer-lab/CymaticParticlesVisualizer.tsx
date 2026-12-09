import { useEffect, useRef } from 'react';
import { hexToRgbTuple } from './colorUtils';
import type { LabVisualizerProps } from './types';

interface CymaticParticle {
  x: number; // normalized [-1..1]
  y: number; // normalized [-1..1]
  vx: number;
  vy: number;
  bandIndex: number;
  size: number;
  phase: number;
}

const PARTICLE_COUNT = 560;

function createParticles(): CymaticParticle[] {
  const list: CymaticParticle[] = [];
  for (let i = 0; i < PARTICLE_COUNT; i++) {
    const angle = (i / PARTICLE_COUNT) * Math.PI * 2 * 7.3;
    const rad = Math.sqrt((i + 0.5) / PARTICLE_COUNT) * 0.92;
    list.push({
      x: Math.cos(angle) * rad,
      y: Math.sin(angle) * rad,
      vx: 0,
      vy: 0,
      bandIndex: i % 64,
      size: 0.9 + (i % 5) * 0.32,
      phase: i * 0.37,
    });
  }
  return list;
}

// Chladni standing-wave function: nodal lines occur where f(x, y) == 0
function chladniValue(x: number, y: number, n: number, m: number): number {
  return (
    Math.cos(n * Math.PI * x) * Math.cos(m * Math.PI * y) -
    Math.cos(m * Math.PI * x) * Math.cos(n * Math.PI * y)
  );
}

export function CymaticParticlesVisualizer({
  getFrame,
  isPlaying,
  palette,
  isLightSurface = false,
}: LabVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<CymaticParticle[]>(createParticles());
  const lastNowRef = useRef<number>(0);
  const propsRef = useRef({ getFrame, isPlaying, palette, isLightSurface });
  propsRef.current = { getFrame, isPlaying, palette, isLightSurface };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;

    const draw = (now: number) => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width));
      const height = Math.max(1, Math.floor(rect.height));

      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const dt =
        lastNowRef.current > 0
          ? Math.min(0.035, Math.max(0.004, (now - lastNowRef.current) * 0.001))
          : 0.016;
      lastNowRef.current = now;

      const { getFrame: gf, isPlaying: playing, palette: pal, isLightSurface: light } =
        propsRef.current;
      const frame = gf();
      const [pr, pg, pb] = hexToRgbTuple(pal.primary);
      const [tr, tg, tb] = hexToRgbTuple(pal.tertiary);

      // Soft motion trail fade background
      ctx.fillStyle = light ? 'rgba(222, 227, 235, 0.28)' : 'rgba(6, 7, 11, 0.28)';
      ctx.fillRect(0, 0, width, height);

      // Harmonic mode numbers morph cleanly with mids & time
      const t = frame.timeSec;
      const n = 2 + Math.floor(frame.mid * 3.5 + Math.sin(t * 0.35) * 1.2 + 1.5);
      const m = 3 + Math.floor(frame.treble * 4.2 + Math.cos(t * 0.28) * 1.5 + 1.5);

      const particles = particlesRef.current;
      const halfW = width * 0.46;
      const halfH = height * 0.44;
      const cx = width * 0.5;
      const cy = height * 0.5;

      // Sub-bass beat shock impulse scatters particles gently away from center
      const kickForce = playing ? frame.beatPulse * 1.65 : 0;
      const swirlSpeed = playing ? 0.28 + frame.mid * 0.9 : 0.06;
      const settleStrength = playing ? 0.85 + frame.mid * 1.8 : 0.45;

      ctx.save();
      ctx.globalCompositeOperation = light ? 'source-over' : 'lighter';

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const bandVal = frame.bands[p.bandIndex] ?? 0;

        // Numerical gradient of |Chladni(x,y)| pulls particles toward resonant nodal curves
        const eps = 0.018;
        const c0 = Math.abs(chladniValue(p.x, p.y, n, m));
        const cxGrad = (Math.abs(chladniValue(p.x + eps, p.y, n, m)) - c0) / eps;
        const cyGrad = (Math.abs(chladniValue(p.x, p.y + eps, n, m)) - c0) / eps;

        // Swirl tangential vector
        const r = Math.hypot(p.x, p.y) + 0.001;
        const tanX = -p.y / r;
        const tanY = p.x / r;

        // Micro acoustic jitter scaled by local frequency band & bass kick
        const jitter = (0.12 + bandVal * 0.9 + kickForce * 0.65) * (playing ? 1 : 0.15);
        const jx = Math.sin(t * 7.2 + p.phase) * jitter;
        const jy = Math.cos(t * 6.4 + p.phase * 1.3) * jitter;

        const ax =
          -cxGrad * settleStrength * 0.24 +
          tanX * swirlSpeed * 0.55 +
          (p.x / r) * kickForce * 0.9 -
          p.x * 0.35 +
          jx;
        const ay =
          -cyGrad * settleStrength * 0.24 +
          tanY * swirlSpeed * 0.55 +
          (p.y / r) * kickForce * 0.9 -
          p.y * 0.35 +
          jy;

        p.vx = (p.vx + ax * dt) * 0.91;
        p.vy = (p.vy + ay * dt) * 0.91;
        p.x += p.vx * dt;
        p.y += p.vy * dt;

        // Soft boundary wrap/bounce inside normalized field
        if (p.x > 1.05 || p.x < -1.05) {
          p.x = Math.max(-1.02, Math.min(1.02, p.x));
          p.vx *= -0.7;
        }
        if (p.y > 1.05 || p.y < -1.05) {
          p.y = Math.max(-1.02, Math.min(1.02, p.y));
          p.vy *= -0.7;
        }

        const sx = cx + p.x * halfW;
        const sy = cy + p.y * halfH;
        const blend = p.bandIndex / 63;
        const rr = Math.round(pr * (1 - blend) + tr * blend);
        const gg = Math.round(pg * (1 - blend) + tg * blend);
        const bb = Math.round(pb * (1 - blend) + tb * blend);

        const alpha = playing
          ? Math.min(1, 0.28 + bandVal * 0.65 + frame.treble * 0.25)
          : 0.24;
        const radPx = p.size * (height < 115 ? 0.8 : 1.15) * (1 + bandVal * 0.75);

        ctx.fillStyle = `rgba(${rr}, ${gg}, ${bb}, ${alpha})`;
        ctx.beginPath();
        ctx.arc(sx, sy, radPx, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();

      animId = window.requestAnimationFrame(draw);
    };

    animId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(animId);
  }, []);

  return (
    <canvas
      ref={canvasRef}
      aria-label="Cymatic Resonance Particle Vortex audio visualizer"
      className="h-full w-full block"
    />
  );
}
