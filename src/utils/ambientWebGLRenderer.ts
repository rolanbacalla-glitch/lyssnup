import type { ColorPalette } from '../types/media';

type RGBVec3 = [number, number, number];

const TEX_SIZE = 128; // Power-of-two for universal WebGL1/2 mipmaps (~64KB per texture)

const VERTEX_SHADER_SRC = `
attribute vec2 a_pos;
varying vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}
`;

const FRAGMENT_SHADER_SRC = `
precision mediump float;

varying vec2 v_uv;

uniform sampler2D u_prevTex;
uniform sampler2D u_currTex;
uniform float u_prevIsTex;
uniform float u_currIsTex;

uniform vec3 u_prevC0;
uniform vec3 u_prevC1;
uniform vec3 u_prevC2;

uniform vec3 u_currC0;
uniform vec3 u_currC1;
uniform vec3 u_currC2;

uniform vec3 u_baseColor;
uniform float u_mix;
uniform float u_time;
uniform vec2 u_resolution;
uniform float u_lightMode;

vec2 twirl(vec2 p, vec2 center, float radius, float angle) {
  vec2 d = p - center;
  float dist = length(d);
  if (dist < radius) {
    float k = (radius - dist) / radius;
    float theta = angle * k * k;
    float s = sin(theta);
    float c = cos(theta);
    d = mat2(c, -s, s, c) * d;
  }
  return center + d;
}

vec2 rotate2d(vec2 p, float a) {
  float s = sin(a);
  float c = cos(a);
  return mat2(c, -s, s, c) * p;
}

vec3 sampleSoftArtwork(sampler2D tex, vec2 uv, float t) {
  // Subtle aspect-aware centering
  vec2 aspect = vec2(u_resolution.x / max(1.0, u_resolution.y), 1.0);
  vec2 centered = (uv - 0.5) * vec2(min(aspect.x, 1.35), min(1.0 / aspect.x, 1.35)) + 0.5;

  // Two slow counter-drifting vortex centers for organic Apple-Music-style liquid warp
  vec2 c1 = vec2(0.5 + sin(t * 0.13) * 0.22, 0.5 + cos(t * 0.11) * 0.20);
  vec2 c2 = vec2(0.5 + cos(t * 0.09 + 1.4) * 0.24, 0.5 + sin(t * 0.12 + 2.1) * 0.22);

  vec2 w1 = twirl(centered, c1, 0.85, sin(t * 0.17) * 1.15);
  w1 = twirl(w1, c2, 0.78, cos(t * 0.14 + 0.8) * -0.95);

  // Harmonic liquid drift
  vec2 flow = vec2(
    sin(w1.y * 3.1 + t * 0.18) * 0.065 + cos(w1.x * 2.3 - t * 0.12) * 0.045,
    cos(w1.x * 2.9 - t * 0.15) * 0.065 + sin(w1.y * 2.5 + t * 0.11) * 0.045
  );

  // Octave 1 (slow clockwise rotation, gentle zoom into core palette)
  vec2 uv1 = rotate2d((w1 + flow - 0.5) * 0.74, t * 0.035) + 0.5;
  uv1 = clamp(uv1, 0.06, 0.94);

  // Octave 2 (counter-rotating secondary layer for depth & chromatic richness)
  vec2 uv2 = rotate2d((w1 - flow * 0.85 - 0.5) * 0.88, -t * 0.028 + 1.1) + 0.5;
  uv2 = clamp(uv2, 0.06, 0.94);

  // Soft 9-tap blur kernel over mipmapped 128x128 texture
  float r = 0.075;
  vec3 acc1 = texture2D(tex, uv1).rgb * 0.22;
  acc1 += texture2D(tex, clamp(uv1 + vec2( r,  0.0), 0.04, 0.96)).rgb * 0.11;
  acc1 += texture2D(tex, clamp(uv1 + vec2(-r,  0.0), 0.04, 0.96)).rgb * 0.11;
  acc1 += texture2D(tex, clamp(uv1 + vec2(0.0,  r ), 0.04, 0.96)).rgb * 0.11;
  acc1 += texture2D(tex, clamp(uv1 + vec2(0.0, -r ), 0.04, 0.96)).rgb * 0.11;
  acc1 += texture2D(tex, clamp(uv1 + vec2( r * 0.72,  r * 0.72), 0.04, 0.96)).rgb * 0.085;
  acc1 += texture2D(tex, clamp(uv1 + vec2(-r * 0.72,  r * 0.72), 0.04, 0.96)).rgb * 0.085;
  acc1 += texture2D(tex, clamp(uv1 + vec2( r * 0.72, -r * 0.72), 0.04, 0.96)).rgb * 0.085;
  acc1 += texture2D(tex, clamp(uv1 + vec2(-r * 0.72, -r * 0.72), 0.04, 0.96)).rgb * 0.085;

  float r2 = 0.095;
  vec3 acc2 = texture2D(tex, uv2).rgb * 0.34;
  acc2 += texture2D(tex, clamp(uv2 + vec2( r2,  r2), 0.04, 0.96)).rgb * 0.165;
  acc2 += texture2D(tex, clamp(uv2 + vec2(-r2,  r2), 0.04, 0.96)).rgb * 0.165;
  acc2 += texture2D(tex, clamp(uv2 + vec2( r2, -r2), 0.04, 0.96)).rgb * 0.165;
  acc2 += texture2D(tex, clamp(uv2 + vec2(-r2, -r2), 0.04, 0.96)).rgb * 0.165;

  return mix(acc1, acc2, 0.42);
}

vec3 samplePaletteMesh(vec3 c0, vec3 c1, vec3 c2, vec2 uv, float t) {
  vec2 p0 = vec2(0.32 + sin(t * 0.14) * 0.18, 0.36 + cos(t * 0.11) * 0.16);
  vec2 p1 = vec2(0.68 + cos(t * 0.12 + 1.2) * 0.18, 0.56 + sin(t * 0.15 + 0.7) * 0.18);
  vec2 p2 = vec2(0.48 + sin(t * 0.10 + 2.5) * 0.22, 0.72 + cos(t * 0.13 + 1.8) * 0.16);

  float w0 = exp(-3.4 * dot(uv - p0, uv - p0));
  float w1 = exp(-3.1 * dot(uv - p1, uv - p1));
  float w2 = exp(-3.6 * dot(uv - p2, uv - p2));
  float sum = w0 + w1 + w2 + 0.22;

  return (c0 * w0 + c1 * w1 + c2 * w2 + u_baseColor * 0.22) / sum;
}

vec3 enhanceColor(vec3 col, float lightMode) {
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  float satBoost = mix(1.36, 1.12, lightMode);
  vec3 vibrant = mix(vec3(lum), col, satBoost);
  vibrant = clamp(vibrant, 0.0, 1.0);
  // Soft highlight compression so bright covers glow smoothly without neon clipping
  vibrant = vibrant / (1.0 + vibrant * 0.12) * 1.12;
  return mix(u_baseColor, vibrant, mix(0.92, 0.78, lightMode));
}

// Interleaved gradient noise dithering eliminates 8-bit gradient banding on OLED/Retina screens
float ditherNoise(vec2 fragCoord) {
  vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
  return fract(magic.z * fract(dot(fragCoord, magic.xy))) - 0.5;
}

void main() {
  vec3 prevCol = u_prevIsTex > 0.5
    ? sampleSoftArtwork(u_prevTex, v_uv, u_time)
    : samplePaletteMesh(u_prevC0, u_prevC1, u_prevC2, v_uv, u_time);

  vec3 currCol = u_currIsTex > 0.5
    ? sampleSoftArtwork(u_currTex, v_uv, u_time)
    : samplePaletteMesh(u_currC0, u_currC1, u_currC2, v_uv, u_time);

  float easedMix = smoothstep(0.0, 1.0, clamp(u_mix, 0.0, 1.0));
  vec3 blended = mix(prevCol, currCol, easedMix);
  vec3 finalCol = enhanceColor(blended, u_lightMode);

  // Subtle +/- 0.65 LSB dithering to eliminate dark-mode color banding
  finalCol += ditherNoise(gl_FragCoord.xy) * (1.3 / 255.0);

  gl_FragColor = vec4(clamp(finalCol, 0.0, 1.0), 1.0);
}
`;

export function parseCssColorToRgb01(color: string, fallback: RGBVec3 = [0.25, 0.28, 0.42]): RGBVec3 {
  const clean = (color || '').trim();
  if (clean.startsWith('#')) {
    const hex = clean.slice(1);
    if (hex.length === 3) {
      const r = parseInt(hex[0] + hex[0], 16);
      const g = parseInt(hex[1] + hex[1], 16);
      const b = parseInt(hex[2] + hex[2], 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        return [r / 255, g / 255, b / 255];
      }
    } else if (hex.length >= 6) {
      const r = parseInt(hex.slice(0, 2), 16);
      const g = parseInt(hex.slice(2, 4), 16);
      const b = parseInt(hex.slice(4, 6), 16);
      if (Number.isFinite(r) && Number.isFinite(g) && Number.isFinite(b)) {
        return [r / 255, g / 255, b / 255];
      }
    }
  }
  const rgbMatch = clean.match(/rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/i);
  if (rgbMatch) {
    return [
      Math.max(0, Math.min(1, Number(rgbMatch[1]) / 255)),
      Math.max(0, Math.min(1, Number(rgbMatch[2]) / 255)),
      Math.max(0, Math.min(1, Number(rgbMatch[3]) / 255)),
    ];
  }
  return fallback;
}

function compileShader(gl: WebGLRenderingContext, type: number, src: string): WebGLShader | null {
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

function createPlaceholderTexture(gl: WebGLRenderingContext): WebGLTexture | null {
  const tex = gl.createTexture();
  if (!tex) return null;
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA,
    1,
    1,
    0,
    gl.RGBA,
    gl.UNSIGNED_BYTE,
    new Uint8Array([7, 7, 9, 255])
  );
  return tex;
}

function createSoftenedTextureCanvas(image: HTMLImageElement): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  // Two-step optical downsample (48 -> 128) pre-softens high-frequency artwork details
  // uniformly across Safari/WebKit, Chrome, and Firefox without relying on ctx.filter.
  const mid = document.createElement('canvas');
  mid.width = 40;
  mid.height = 40;
  const mctx = mid.getContext('2d');
  if (!mctx) return null;
  mctx.imageSmoothingEnabled = true;
  mctx.imageSmoothingQuality = 'high';
  mctx.drawImage(image, 0, 0, 40, 40);

  const out = document.createElement('canvas');
  out.width = TEX_SIZE;
  out.height = TEX_SIZE;
  const octx = out.getContext('2d');
  if (!octx) return null;
  octx.imageSmoothingEnabled = true;
  octx.imageSmoothingQuality = 'high';
  octx.drawImage(mid, 0, 0, TEX_SIZE, TEX_SIZE);
  return out;
}

interface UniformLocations {
  u_prevTex: WebGLUniformLocation | null;
  u_currTex: WebGLUniformLocation | null;
  u_prevIsTex: WebGLUniformLocation | null;
  u_currIsTex: WebGLUniformLocation | null;
  u_prevC0: WebGLUniformLocation | null;
  u_prevC1: WebGLUniformLocation | null;
  u_prevC2: WebGLUniformLocation | null;
  u_currC0: WebGLUniformLocation | null;
  u_currC1: WebGLUniformLocation | null;
  u_currC2: WebGLUniformLocation | null;
  u_baseColor: WebGLUniformLocation | null;
  u_mix: WebGLUniformLocation | null;
  u_time: WebGLUniformLocation | null;
  u_resolution: WebGLUniformLocation | null;
  u_lightMode: WebGLUniformLocation | null;
}

export class AmbientWebGLRenderer {
  private gl: WebGLRenderingContext;
  private program: WebGLProgram;
  private quadBuffer: WebGLBuffer;
  private uniforms: UniformLocations;
  private placeholderTex: WebGLTexture;

  private prevTex: WebGLTexture | null = null;
  private currTex: WebGLTexture | null = null;
  private prevIsTex = false;
  private currIsTex = false;

  private prevColors: [RGBVec3, RGBVec3, RGBVec3] = [
    [0.14, 0.16, 0.24],
    [0.1, 0.12, 0.2],
    [0.08, 0.09, 0.15],
  ];
  private currColors: [RGBVec3, RGBVec3, RGBVec3] = [
    [0.14, 0.16, 0.24],
    [0.1, 0.12, 0.2],
    [0.08, 0.09, 0.15],
  ];

  private disposed = false;

  static create(canvas: HTMLCanvasElement): AmbientWebGLRenderer | null {
    const gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: 'low-power',
    });
    if (!gl) return null;

    const vs = compileShader(gl, gl.VERTEX_SHADER, VERTEX_SHADER_SRC);
    const fs = compileShader(gl, gl.FRAGMENT_SHADER, FRAGMENT_SHADER_SRC);
    if (!vs || !fs) {
      if (vs) gl.deleteShader(vs);
      if (fs) gl.deleteShader(fs);
      return null;
    }

    const program = gl.createProgram();
    if (!program) {
      gl.deleteShader(vs);
      gl.deleteShader(fs);
      return null;
    }

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);
    gl.linkProgram(program);
    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      gl.deleteProgram(program);
      return null;
    }

    const quadBuffer = gl.createBuffer();
    const placeholderTex = createPlaceholderTexture(gl);
    if (!quadBuffer || !placeholderTex) {
      if (quadBuffer) gl.deleteBuffer(quadBuffer);
      if (placeholderTex) gl.deleteTexture(placeholderTex);
      gl.deleteProgram(program);
      return null;
    }

    gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 1, -1, -1, 1, -1, 1, 1, -1, 1, 1]),
      gl.STATIC_DRAW
    );

    const posLoc = gl.getAttribLocation(program, 'a_pos');
    gl.enableVertexAttribArray(posLoc);
    gl.vertexAttribPointer(posLoc, 2, gl.FLOAT, false, 0, 0);

    return new AmbientWebGLRenderer(gl, program, quadBuffer, placeholderTex);
  }

  private constructor(
    gl: WebGLRenderingContext,
    program: WebGLProgram,
    quadBuffer: WebGLBuffer,
    placeholderTex: WebGLTexture
  ) {
    this.gl = gl;
    this.program = program;
    this.quadBuffer = quadBuffer;
    this.placeholderTex = placeholderTex;
    this.uniforms = {
      u_prevTex: gl.getUniformLocation(program, 'u_prevTex'),
      u_currTex: gl.getUniformLocation(program, 'u_currTex'),
      u_prevIsTex: gl.getUniformLocation(program, 'u_prevIsTex'),
      u_currIsTex: gl.getUniformLocation(program, 'u_currIsTex'),
      u_prevC0: gl.getUniformLocation(program, 'u_prevC0'),
      u_prevC1: gl.getUniformLocation(program, 'u_prevC1'),
      u_prevC2: gl.getUniformLocation(program, 'u_prevC2'),
      u_currC0: gl.getUniformLocation(program, 'u_currC0'),
      u_currC1: gl.getUniformLocation(program, 'u_currC1'),
      u_currC2: gl.getUniformLocation(program, 'u_currC2'),
      u_baseColor: gl.getUniformLocation(program, 'u_baseColor'),
      u_mix: gl.getUniformLocation(program, 'u_mix'),
      u_time: gl.getUniformLocation(program, 'u_time'),
      u_resolution: gl.getUniformLocation(program, 'u_resolution'),
      u_lightMode: gl.getUniformLocation(program, 'u_lightMode'),
    };
  }

  isContextLost(): boolean {
    return this.disposed || this.gl.isContextLost();
  }

  private paletteToColors(palette: ColorPalette): [RGBVec3, RGBVec3, RGBVec3] {
    return [
      parseCssColorToRgb01(palette.primary, [0.22, 0.25, 0.4]),
      parseCssColorToRgb01(palette.secondary, [0.16, 0.18, 0.3]),
      parseCssColorToRgb01(palette.tertiary, [0.12, 0.14, 0.24]),
    ];
  }

  transitionToPalette(palette: ColorPalette): void {
    if (this.isContextLost()) return;
    if (this.prevTex) {
      this.gl.deleteTexture(this.prevTex);
    }
    this.prevTex = this.currTex;
    this.prevIsTex = this.currIsTex;
    this.prevColors = this.currColors;

    this.currTex = null;
    this.currIsTex = false;
    this.currColors = this.paletteToColors(palette);
  }

  transitionToImage(image: HTMLImageElement, palette: ColorPalette): boolean {
    if (this.isContextLost()) return false;
    const gl = this.gl;
    const softened = createSoftenedTextureCanvas(image);
    if (!softened) return false;

    const tex = gl.createTexture();
    if (!tex) return false;

    try {
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, 1);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, softened);
      gl.generateMipmap(gl.TEXTURE_2D);
    } catch {
      gl.deleteTexture(tex);
      return false;
    }

    if (this.prevTex) {
      gl.deleteTexture(this.prevTex);
    }
    this.prevTex = this.currTex;
    this.prevIsTex = this.currIsTex;
    this.prevColors = this.currColors;

    this.currTex = tex;
    this.currIsTex = true;
    this.currColors = this.paletteToColors(palette);
    return true;
  }

  render(params: {
    width: number;
    height: number;
    timeSec: number;
    mix: number;
    baseColorHex: string;
    isLightTheme: boolean;
  }): void {
    if (this.isContextLost()) return;
    const gl = this.gl;
    gl.viewport(0, 0, params.width, params.height);
    gl.useProgram(this.program);

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.prevTex ?? this.placeholderTex);
    gl.uniform1i(this.uniforms.u_prevTex, 0);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.currTex ?? this.placeholderTex);
    gl.uniform1i(this.uniforms.u_currTex, 1);

    gl.uniform1f(this.uniforms.u_prevIsTex, this.prevIsTex ? 1.0 : 0.0);
    gl.uniform1f(this.uniforms.u_currIsTex, this.currIsTex ? 1.0 : 0.0);

    gl.uniform3fv(this.uniforms.u_prevC0, this.prevColors[0]);
    gl.uniform3fv(this.uniforms.u_prevC1, this.prevColors[1]);
    gl.uniform3fv(this.uniforms.u_prevC2, this.prevColors[2]);

    gl.uniform3fv(this.uniforms.u_currC0, this.currColors[0]);
    gl.uniform3fv(this.uniforms.u_currC1, this.currColors[1]);
    gl.uniform3fv(this.uniforms.u_currC2, this.currColors[2]);

    const baseRgb = parseCssColorToRgb01(params.baseColorHex, [0.027, 0.027, 0.035]);
    gl.uniform3fv(this.uniforms.u_baseColor, baseRgb);
    gl.uniform1f(this.uniforms.u_mix, params.mix);
    gl.uniform1f(this.uniforms.u_time, params.timeSec);
    gl.uniform2f(this.uniforms.u_resolution, params.width, params.height);
    gl.uniform1f(this.uniforms.u_lightMode, params.isLightTheme ? 1.0 : 0.0);

    gl.drawArrays(gl.TRIANGLES, 0, 6);
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    const gl = this.gl;
    if (!gl.isContextLost()) {
      if (this.prevTex) gl.deleteTexture(this.prevTex);
      if (this.currTex) gl.deleteTexture(this.currTex);
      gl.deleteTexture(this.placeholderTex);
      gl.deleteBuffer(this.quadBuffer);
      gl.deleteProgram(this.program);
    }
    this.prevTex = null;
    this.currTex = null;
  }
}
