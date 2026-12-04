import { useEffect, useRef, useState } from 'react';
import { hexToRgbTuple, hexToUnitVec3 } from './colorUtils';
import type { LabVisualizerProps } from './types';

const VERT_SHADER = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

// Ray-heightfield liquid ferrofluid horizon shader with Fresnel chrome reflections
const FRAG_SHADER = `#version 300 es
precision highp float;

in vec2 v_uv;
out vec4 outColor;

uniform vec2 u_res;
uniform float u_time;
uniform float u_bass;
uniform float u_mid;
uniform float u_treble;
uniform float u_beat;
uniform float u_isPlaying;
uniform float u_lightSurface;
uniform vec3 u_colPrimary;
uniform vec3 u_colTertiary;
uniform float u_bands[32];

float sampleSpectrum(float xNorm) {
  float idx = clamp(xNorm, 0.0, 1.0) * 31.0;
  int i0 = int(floor(idx));
  int i1 = min(31, i0 + 1);
  float f = fract(idx);
  float a = 0.0;
  float b = 0.0;
  for (int i = 0; i < 32; i++) {
    if (i == i0) a = u_bands[i];
    if (i == i1) b = u_bands[i];
  }
  return mix(a, b, f);
}

// Ferrofluid height function over XZ plane
float ferroHeight(vec2 p) {
  float xNorm = clamp(p.x * 0.34 + 0.5, 0.0, 1.0);
  float spec = sampleSpectrum(xNorm);
  float radial = exp(-dot(p * vec2(0.55, 0.9), p * vec2(0.55, 0.9)) * 0.72);

  // Magnetic spike lattice sharpened by sub-bass
  float spikeFreq = 7.5 + u_mid * 4.5;
  float angle = u_time * 0.55;
  mat2 rot = mat2(cos(angle), -sin(angle), sin(angle), cos(angle));
  vec2 rp = rot * p;

  float s1 = sin(rp.x * spikeFreq + u_time * 2.1) * cos(rp.y * spikeFreq - u_time * 1.7);
  float s2 = sin((rp.x + rp.y) * (spikeFreq * 1.45) - u_time * 2.6);
  float spikes = pow(abs(s1 * 0.65 + s2 * 0.35), 1.55);

  float bassLift = (0.14 + u_bass * 0.78 + u_beat * 0.35) * radial;
  float waveRipple = sin(p.x * 4.5 - u_time * 3.0) * 0.045 * (0.3 + u_mid);
  float h = -0.22 + spec * (0.42 + u_bass * 0.38) * radial + spikes * bassLift * (0.48 + spec * 0.7) + waveRipple;
  return h;
}

vec3 calcNormal(vec2 p) {
  float eps = 0.014;
  float hL = ferroHeight(p - vec2(eps, 0.0));
  float hR = ferroHeight(p + vec2(eps, 0.0));
  float hD = ferroHeight(p - vec2(0.0, eps));
  float hU = ferroHeight(p + vec2(0.0, eps));
  return normalize(vec3(hL - hR, 2.0 * eps, hD - hU));
}

void main() {
  vec2 uv = v_uv;
  float aspect = max(1.0, u_res.x) / max(1.0, u_res.y);
  vec2 ndc = (uv * 2.0 - 1.0);
  // Keep panoramic width well-framed even on 7.7:1 compact strips (616x80)
  float xScale = mix(aspect * 0.55, min(aspect * 0.28, 2.25), smoothstep(2.6, 6.5, aspect));
  ndc.x *= xScale;

  // Camera slightly elevated looking across liquid ferrofluid plane
  vec3 ro = vec3(0.0, 0.68, 2.25);
  vec3 rd = normalize(vec3(ndc.x * 0.92, ndc.y * 0.72 - 0.24, -1.35));

  // Background horizon glow
  vec3 bgDark = mix(vec3(0.025, 0.028, 0.042), u_colPrimary * 0.16, smoothstep(-0.3, 0.85, uv.y));
  vec3 bgLight = mix(vec3(0.84, 0.87, 0.91), mix(vec3(0.92), u_colTertiary, 0.18), uv.y);
  vec3 bg = mix(bgDark, bgLight, u_lightSurface);

  // Subtle horizon aurora band reacting to treble
  float horizonBand = exp(-pow((uv.y - 0.56) * 4.5, 2.0)) * (0.22 + u_treble * 0.55 + u_beat * 0.25);
  bg += mix(u_colPrimary, u_colTertiary, uv.x) * horizonBand * (u_lightSurface > 0.5 ? 0.22 : 0.42);

  // Raymarch heightfield
  float t = 0.2;
  bool hit = false;
  vec3 pos = vec3(0.0);
  for (int i = 0; i < 48; i++) {
    pos = ro + rd * t;
    float h = ferroHeight(pos.xz);
    float diff = pos.y - h;
    if (diff < 0.008) {
      hit = true;
      break;
    }
    t += max(0.025, diff * 0.52);
    if (t > 6.5) break;
  }

  vec3 col = bg;
  if (hit) {
    // Refine surface intersection once
    for (int j = 0; j < 3; j++) {
      float h = ferroHeight(pos.xz);
      pos += rd * ((pos.y - h) * 0.5);
    }

    vec3 N = calcNormal(pos.xz);
    vec3 V = normalize(ro - pos);
    vec3 R = reflect(-V, N);

    // Metallic ferrofluid base (deep liquid obsidian-chrome)
    vec3 baseMetal = mix(vec3(0.03, 0.035, 0.05), vec3(0.11, 0.13, 0.17), u_lightSurface);
    float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);

    // Studio key light + moving rim light
    vec3 L1 = normalize(vec3(-0.65, 0.95, 0.55));
    vec3 L2 = normalize(vec3(0.85, 0.55, -0.35));
    float spec1 = pow(max(dot(R, L1), 0.0), 34.0) * (0.9 + u_treble * 0.9);
    float spec2 = pow(max(dot(R, L2), 0.0), 22.0) * (0.65 + u_mid * 0.7);
    float diff1 = max(dot(N, L1), 0.0) * 0.22;

    // Iridescent thin-film sheen tinted by album palette
    float irid = 0.5 + 0.5 * sin(N.x * 5.5 + N.z * 4.0 + u_time * 1.4);
    vec3 rimTint = mix(u_colPrimary, u_colTertiary, irid);

    vec3 envSky = mix(rimTint * (0.45 + u_treble * 0.65), vec3(0.95, 0.98, 1.0), smoothstep(0.25, 0.9, R.y));
    vec3 surfaceCol = baseMetal * (0.65 + diff1)
      + envSky * fresnel * (0.75 + u_bass * 0.45)
      + vec3(1.0) * spec1 * 0.85
      + rimTint * spec2 * 0.75;

    float fog = smoothstep(2.0, 5.8, t);
    col = mix(surfaceCol, bg, fog);
  }

  // Soft studio vignette
  float vig = 1.0 - dot(uv - 0.5, uv - 0.5) * 0.45;
  col *= vig;
  outColor = vec4(clamp(col, 0.0, 1.0), 1.0);
}
`;

function compileShader(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader | null {
  const shader = gl.createShader(type);
  if (!shader) return null;
  gl.shaderSource(shader, src);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    gl.deleteShader(shader);
    return null;
  }
  return shader;
}

export function FerrofluidVisualizer({
  getFrame,
  isPlaying,
  palette,
  isLightSurface = false,
}: LabVisualizerProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [contextLost, setContextLost] = useState(false);

  const propsRef = useRef({ getFrame, isPlaying, palette, isLightSurface });
  propsRef.current = { getFrame, isPlaying, palette, isLightSurface };

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let gl: WebGL2RenderingContext | null = null;
    try {
      gl = canvas.getContext('webgl2', { antialias: true, powerPreference: 'high-performance' });
    } catch {
      gl = null;
    }

    let animId = 0;

    if (gl) {
      const vs = compileShader(gl, gl.VERTEX_SHADER, VERT_SHADER);
      const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAG_SHADER);
      const prog = vs && fs ? gl.createProgram() : null;
      if (prog && vs && fs) {
        gl.attachShader(prog, vs);
        gl.attachShader(prog, fs);
        gl.linkProgram(prog);
      }

      if (prog && gl.getProgramParameter(prog, gl.LINK_STATUS)) {
        const quadBuf = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, quadBuf);
        gl.bufferData(
          gl.ARRAY_BUFFER,
          new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
          gl.STATIC_DRAW
        );
        const posLoc = gl.getAttribLocation(prog, 'a_pos');
        gl.enableVertexAttribArray(posLoc);
        gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

        const uRes = gl.getUniformLocation(prog, 'u_res');
        const uTime = gl.getUniformLocation(prog, 'u_time');
        const uBass = gl.getUniformLocation(prog, 'u_bass');
        const uMid = gl.getUniformLocation(prog, 'u_mid');
        const uTreble = gl.getUniformLocation(prog, 'u_treble');
        const uBeat = gl.getUniformLocation(prog, 'u_beat');
        const uIsPlaying = gl.getUniformLocation(prog, 'u_isPlaying');
        const uLightSurface = gl.getUniformLocation(prog, 'u_lightSurface');
        const uColPrimary = gl.getUniformLocation(prog, 'u_colPrimary');
        const uColTertiary = gl.getUniformLocation(prog, 'u_colTertiary');
        const uBands = gl.getUniformLocation(prog, 'u_bands');

        const bands32 = new Float32Array(32);

        const onLost = (e: Event) => {
          e.preventDefault();
          setContextLost(true);
        };
        const onRestored = () => {
          setContextLost(false);
        };
        canvas.addEventListener('webglcontextlost', onLost);
        canvas.addEventListener('webglcontextrestored', onRestored);

        const renderGl = () => {
          if (!gl || gl.isContextLost()) {
            animId = window.requestAnimationFrame(renderGl);
            return;
          }

          const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
          const rect = canvas.getBoundingClientRect();
          const w = Math.max(2, Math.floor(rect.width * dpr));
          const h = Math.max(2, Math.floor(rect.height * dpr));
          if (canvas.width !== w || canvas.height !== h) {
            canvas.width = w;
            canvas.height = h;
          }
          gl.viewport(0, 0, w, h);
          gl.useProgram(prog);

          const { getFrame: gf, isPlaying: playing, palette: pal, isLightSurface: light } =
            propsRef.current;
          const frame = gf();
          for (let i = 0; i < 32; i++) {
            bands32[i] = (frame.bands[i * 2] + frame.bands[i * 2 + 1]) * 0.5;
          }

          const [pr, pg, pb] = hexToUnitVec3(pal.primary);
          const [tr, tg, tb] = hexToUnitVec3(pal.tertiary);

          gl.uniform2f(uRes, w, h);
          gl.uniform1f(uTime, prefersReduced ? 0 : frame.timeSec);
          gl.uniform1f(uBass, frame.bass);
          gl.uniform1f(uMid, frame.mid);
          gl.uniform1f(uTreble, frame.treble);
          gl.uniform1f(uBeat, frame.beatPulse);
          gl.uniform1f(uIsPlaying, playing ? 1 : 0);
          gl.uniform1f(uLightSurface, light ? 1 : 0);
          gl.uniform3f(uColPrimary, pr, pg, pb);
          gl.uniform3f(uColTertiary, tr, tg, tb);
          gl.uniform1fv(uBands, bands32);

          gl.drawArrays(gl.TRIANGLES, 0, 6);
          animId = window.requestAnimationFrame(renderGl);
        };

        animId = window.requestAnimationFrame(renderGl);

        return () => {
          window.cancelAnimationFrame(animId);
          canvas.removeEventListener('webglcontextlost', onLost);
          canvas.removeEventListener('webglcontextrestored', onRestored);
          gl?.deleteBuffer(quadBuf);
          gl?.deleteProgram(prog);
          if (vs) gl?.deleteShader(vs);
          if (fs) gl?.deleteShader(fs);
        };
      }
    }

    // Graceful Canvas 2D liquid-chrome fallback if WebGL2 is unavailable
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;

    const render2d = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rect = canvas.getBoundingClientRect();
      const width = Math.max(1, Math.floor(rect.width));
      const height = Math.max(1, Math.floor(rect.height));
      if (canvas.width !== width * dpr || canvas.height !== height * dpr) {
        canvas.width = width * dpr;
        canvas.height = height * dpr;
      }
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);

      const { getFrame: gf, palette: pal, isLightSurface: light } = propsRef.current;
      const frame = gf();
      const [pr, pg, pb] = hexToRgbTuple(pal.primary);
      const [tr, tg, tb] = hexToRgbTuple(pal.tertiary);

      ctx2d.fillStyle = light ? '#d8dde5' : '#08090d';
      ctx2d.fillRect(0, 0, width, height);

      const baseLine = height * 0.68;
      const grad = ctx2d.createLinearGradient(0, height * 0.15, 0, height);
      grad.addColorStop(0, `rgba(${tr}, ${tg}, ${tb}, 0.85)`);
      grad.addColorStop(0.45, `rgba(${pr}, ${pg}, ${pb}, 0.55)`);
      grad.addColorStop(1, '#07080c');

      ctx2d.beginPath();
      ctx2d.moveTo(0, height);
      const steps = 96;
      for (let i = 0; i <= steps; i++) {
        const xNorm = i / steps;
        const bIdx = Math.min(63, Math.floor(xNorm * 63));
        const amp = frame.bands[bIdx] * height * (0.45 + frame.bass * 0.25);
        const spike = Math.pow(Math.abs(Math.sin(xNorm * 22 + frame.timeSec * 3.2)), 2) * amp * 0.35;
        ctx2d.lineTo(xNorm * width, baseLine - amp - spike);
      }
      ctx2d.lineTo(width, height);
      ctx2d.closePath();
      ctx2d.fillStyle = grad;
      ctx2d.fill();

      animId = window.requestAnimationFrame(render2d);
    };

    animId = window.requestAnimationFrame(render2d);
    return () => window.cancelAnimationFrame(animId);
  }, []);

  return (
    <div className="relative h-full w-full overflow-hidden">
      <canvas
        ref={canvasRef}
        aria-label="Liquid Ferrofluid Horizon audio visualizer"
        className="h-full w-full block"
      />
      {contextLost && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/75 text-xs text-white/80">
          Restoring WebGL shader surface…
        </div>
      )}
    </div>
  );
}
