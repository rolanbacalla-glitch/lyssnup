import { useCallback, useEffect, useRef, useState } from 'react';
import { Lightbulb, Link2, RotateCcw, Unlink2 } from 'lucide-react';
import { liveAudioBridge } from '../services/liveAudioBridge';
import { playbackTimeStore } from '../services/playbackTimeStore';
import type { TrackAudioProfile } from '../types/media';
import { computeTrackSyncedVuSample } from '../utils/trackVuModel';

import {
  VU_FLOOR_DB,
  VU_REF_CALIBRATION_OPTIONS,
  type VuBallisticsState,
  type VuRefCalibration,
  createInitialVuBallisticsState,
  formatCompactVuReadout,
  measurePcmRmsAndPeak,
  pctModulationToMeterNorm,
  stepVuBallistics,
  vuToMeterNorm,
} from '../utils/vuBallistics';

export interface AnalogVuMeterProps {
  analyser: AnalyserNode | null;
  isPlaying: boolean;
  useOrganicFallback: boolean;
  sensitivity?: number;
  trackTime?: number;
  trackDuration?: number;
  trackKey?: string;
  audioProfile?: TrackAudioProfile | null;
  compact?: boolean;
}

const LAMP_STORAGE_KEY = 'lyssnup_vu_lamp_on';

const ANGLE_MIN_RAD = (-45 * Math.PI) / 180; // -20 VU resting pin
const ANGLE_MAX_RAD = (45 * Math.PI) / 180; // +3 VU overload stop

const VU_TICKS: { vu: number; label: string; isRed: boolean }[] = [
  { vu: -20, label: '-20', isRed: false },
  { vu: -10, label: '-10', isRed: false },
  { vu: -7, label: '-7', isRed: false },
  { vu: -5, label: '-5', isRed: false },
  { vu: -3, label: '-3', isRed: false },
  { vu: -2, label: '-2', isRed: false },
  { vu: -1, label: '-1', isRed: false },
  { vu: 0, label: '0', isRed: false },
  { vu: 1, label: '+1', isRed: true },
  { vu: 2, label: '+2', isRed: true },
  { vu: 3, label: '+3', isRed: true },
];

const PCT_TICKS: { pct: number; label: string }[] = [
  { pct: 0, label: '0' },
  { pct: 20, label: '20' },
  { pct: 40, label: '40' },
  { pct: 60, label: '60' },
  { pct: 80, label: '80' },
  { pct: 100, label: '100' },
];

function normToAngle(norm: number): number {
  const clamped = Math.max(0, Math.min(1.035, norm));
  return ANGLE_MIN_RAD + clamped * (ANGLE_MAX_RAD - ANGLE_MIN_RAD);
}

function vuToAngle(vu: number): number {
  return normToAngle(vuToMeterNorm(vu));
}

function pctToAngle(pct: number): number {
  return normToAngle(pctModulationToMeterNorm(pct));
}

let cachedGrainCanvas: HTMLCanvasElement | null = null;

function getCardstockGrainCanvas(): HTMLCanvasElement | null {
  if (typeof document === 'undefined') return null;
  if (cachedGrainCanvas) return cachedGrainCanvas;
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const img = ctx.createImageData(size, size);
  const data = img.data;
  let seed = 1337;
  for (let i = 0; i < data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    const v = (seed & 0xff) > 128 ? 225 : 42;
    const a = ((seed >> 8) & 0x1f) + 6;
    data[i] = v;
    data[i + 1] = v - 6;
    data[i + 2] = v - 14;
    data[i + 3] = a;
  }
  ctx.putImageData(img, 0, 0);
  cachedGrainCanvas = canvas;
  return canvas;
}

function drawMeterFace(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  needleNorm: number,
  needleVel: number,
  olGlow: number,
  channelLabel: 'L' | 'R',
  variant: 'matte' | 'lamp' = 'matte'
): void {
  ctx.clearRect(0, 0, width, height);

  const isLamp = variant === 'lamp';
  const cx = width * 0.5;
  const pivotY = height * 1.19;
  const lampBoost = isLamp ? 1 + Math.min(0.08, needleNorm * 0.075) : 1;

  // 1. Dial background: flat matte cream OR warm tungsten-lit paper with moody falloff
  if (isLamp) {
    const baseGrad = ctx.createRadialGradient(
      cx,
      height * 0.28,
      width * 0.03,
      cx,
      height * 0.42,
      Math.max(width, height) * 0.72
    );
    baseGrad.addColorStop(0, '#F6E2B7');
    baseGrad.addColorStop(0.32, '#DEC089');
    baseGrad.addColorStop(0.68, '#A98757');
    baseGrad.addColorStop(1, '#473624');
    ctx.fillStyle = baseGrad;
    ctx.fillRect(0, 0, width, height);

    // Conical incandescent wash spilled down from the top-center bulb
    ctx.save();
    ctx.translate(cx, height * 0.08);
    ctx.scale(1.18, 0.92);
    const coneGrad = ctx.createRadialGradient(0, 0, 2, 0, height * 0.14, width * 0.46);
    coneGrad.addColorStop(0, `rgba(255, 248, 224, ${Math.min(0.95, 0.78 * lampBoost)})`);
    coneGrad.addColorStop(0.28, `rgba(255, 224, 156, ${Math.min(0.75, 0.48 * lampBoost)})`);
    coneGrad.addColorStop(0.65, 'rgba(218, 158, 78, 0.16)');
    coneGrad.addColorStop(1, 'rgba(218, 158, 78, 0)');
    ctx.fillStyle = coneGrad;
    ctx.fillRect(-width, -height, width * 2, height * 2);
    ctx.restore();
  } else {
    const faceGrad = ctx.createRadialGradient(
      cx,
      height * 0.56,
      width * 0.06,
      cx,
      height * 0.52,
      Math.max(width, height) * 0.72
    );
    faceGrad.addColorStop(0, '#DFDCD3');
    faceGrad.addColorStop(0.58, '#CECAC0');
    faceGrad.addColorStop(1, '#B5B1A6');
    ctx.fillStyle = faceGrad;
    ctx.fillRect(0, 0, width, height);

    // Subtle warm tungsten glow behind the center dial
    const lampGrad = ctx.createRadialGradient(cx, height * 0.75, 4, cx, height * 0.72, width * 0.48);
    lampGrad.addColorStop(0, 'rgba(255, 245, 214, 0.24)');
    lampGrad.addColorStop(1, 'rgba(255, 245, 214, 0)');
    ctx.fillStyle = lampGrad;
    ctx.fillRect(0, 0, width, height);
  }

  // Geometry calibrated for wide rectangular meter windows (~1.9:1 to 2.2:1 aspect)
  const radius = Math.min(height * 0.78, width * 0.36);
  const scaleFactor = Math.max(0.66, Math.min(1.12, Math.min(width / 290, height / 142)));

  const inkDark = isLamp ? '#1E1812' : '#242321';
  const inkMuted = isLamp ? '#33291E' : '#3E3C38';
  const inkRed = isLamp ? '#BC261D' : '#B32822';

  // Helper to convert meter angle (0 = straight up) to canvas coordinates
  const pointOnArc = (angleRad: number, r: number): [number, number] => [
    cx + Math.sin(angleRad) * r,
    pivotY - Math.cos(angleRad) * r,
  ];

  // 2. Main black scale arc (-20 VU to 0 VU)
  const angleZeroPct = normToAngle(0);
  const angleZeroVu = vuToAngle(0);
  const anglePlusThreeVu = vuToAngle(3);

  ctx.save();
  ctx.beginPath();
  ctx.arc(
    cx,
    pivotY,
    radius,
    angleZeroPct - Math.PI / 2,
    angleZeroVu - Math.PI / 2,
    false
  );
  ctx.strokeStyle = inkDark;
  ctx.lineWidth = Math.max(1.2, 1.5 * scaleFactor);
  ctx.stroke();

  // 3. Thick red overload band (0 VU to +3 VU) matching classic studio VU meters
  const redBandThickness = Math.max(6.5, 8.5 * scaleFactor);
  ctx.beginPath();
  ctx.arc(
    cx,
    pivotY,
    radius + redBandThickness * 0.5,
    angleZeroVu - Math.PI / 2,
    anglePlusThreeVu - Math.PI / 2,
    false
  );
  ctx.strokeStyle = inkRed;
  ctx.lineWidth = redBandThickness;
  ctx.stroke();

  // 4. Precision non-colliding subdivision ticks across the entire -20 .. +3 VU arc
  const arcSubIntervals: { fromVu: number; toVu: number; divisions: number; medIndex?: number; isRed: boolean }[] = [
    { fromVu: -20, toVu: -10, divisions: 4, medIndex: 2, isRed: false },
    { fromVu: -10, toVu: -7, divisions: 3, isRed: false },
    { fromVu: -7, toVu: -5, divisions: 2, isRed: false },
    { fromVu: -5, toVu: -3, divisions: 2, isRed: false },
    { fromVu: -3, toVu: -2, divisions: 2, isRed: false },
    { fromVu: -2, toVu: -1, divisions: 2, isRed: false },
    { fromVu: -1, toVu: 0, divisions: 2, isRed: false },
    { fromVu: 0, toVu: 1, divisions: 2, isRed: true },
    { fromVu: 1, toVu: 2, divisions: 2, isRed: true },
    { fromVu: 2, toVu: 3, divisions: 2, isRed: true },
  ];

  for (const seg of arcSubIntervals) {
    const aStart = vuToAngle(seg.fromVu);
    const aEnd = vuToAngle(seg.toVu);
    for (let s = 1; s < seg.divisions; s++) {
      const midA = aStart + ((aEnd - aStart) * s) / seg.divisions;
      const isMed = seg.medIndex === s;
      const baseR = seg.isRed ? radius + redBandThickness : radius;
      const len = (isMed ? 7 : 4.8) * scaleFactor;
      const [mx1, my1] = pointOnArc(midA, baseR);
      const [mx2, my2] = pointOnArc(midA, baseR + len);
      ctx.beginPath();
      ctx.moveTo(mx1, my1);
      ctx.lineTo(mx2, my2);
      ctx.strokeStyle = seg.isRed ? inkRed : inkMuted;
      ctx.lineWidth = (isMed ? 1.0 : 0.8) * scaleFactor;
      ctx.stroke();
    }
  }

  // Primary VU ticks & labels
  const labelFontSize = Math.max(9.5, Math.round(11.5 * scaleFactor));
  ctx.font = `600 ${labelFontSize}px "Space Grotesk", "Inter", system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  for (const tick of VU_TICKS) {
    const a = vuToAngle(tick.vu);
    const innerR = radius;
    const outerR = tick.isRed
      ? radius + redBandThickness + 7 * scaleFactor
      : radius + (tick.vu === 0 || tick.vu === -3 || tick.vu === -10 || tick.vu === -20 ? 11 : 9) * scaleFactor;

    const [x1, y1] = pointOnArc(a, innerR);
    const [x2, y2] = pointOnArc(a, outerR);

    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.strokeStyle = tick.isRed ? inkRed : inkDark;
    ctx.lineWidth = tick.isRed ? Math.max(1.2, 1.5 * scaleFactor) : Math.max(1.0, 1.2 * scaleFactor);
    ctx.stroke();

    if (tick.vu === -2 && width < 380) {
      continue;
    }

    const labelR = outerR + 8 * scaleFactor;
    const [lx, ly] = pointOnArc(a, labelR);
    ctx.fillStyle = tick.isRed ? inkRed : inkDark;
    ctx.fillText(tick.label, lx, ly);
  }

  // 5. Secondary Percentage Modulation Scale underneath arc (mathematically aligned to VU scale)
  const pctFontSize = Math.max(7.5, Math.round(9 * scaleFactor));
  ctx.font = `600 ${pctFontSize}px "JetBrains Mono", "Inter", monospace`;
  ctx.fillStyle = inkMuted;

  for (const pctTick of PCT_TICKS) {
    const a = pctToAngle(pctTick.pct);
    const dotR = radius - 5 * scaleFactor;
    const [dx, dy] = pointOnArc(a, dotR);
    ctx.beginPath();
    ctx.arc(dx, dy, Math.max(1.0, 1.2 * scaleFactor), 0, Math.PI * 2);
    ctx.fill();

    const lblR = radius - 13.5 * scaleFactor;
    const [px, py] = pointOnArc(a, lblR);
    ctx.fillText(pctTick.label, px, py);
  }

  // 6. Center VU typography & subtle L/R stamp
  const vuTitleSize = Math.max(15, Math.round(21 * scaleFactor));
  ctx.font = `600 ${vuTitleSize}px "Space Grotesk", "Inter", system-ui, sans-serif`;
  ctx.fillStyle = isLamp ? '#1D1711' : '#2A2926';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('VU', cx, Math.min(pivotY - radius * 0.66, height - 38));

  // Subtle channel stamp tucked neatly near top-left inside bezel
  ctx.font = `700 ${Math.max(7.5, Math.round(9 * scaleFactor))}px "JetBrains Mono", monospace`;
  ctx.fillStyle = isLamp ? 'rgba(245, 224, 182, 0.52)' : 'rgba(36, 35, 33, 0.52)';
  ctx.textAlign = 'left';
  ctx.fillText(`CH ${channelLabel}`, Math.max(8, width * 0.038), Math.max(12, height * 0.1));

  // 7. Overload (OL) LED indicator on right side, well clear of +3 VU label
  const ledX = width * 0.905;
  const ledY = height * 0.49;
  const ledR = Math.max(3.6, 4.4 * scaleFactor);

  // Outer ambient crimson bloom when OL active
  if (olGlow > 0.02) {
    const bloom = ctx.createRadialGradient(ledX, ledY, ledR * 0.4, ledX, ledY, ledR * 4.5);
    bloom.addColorStop(0, `rgba(255, 42, 32, ${0.65 * olGlow})`);
    bloom.addColorStop(0.5, `rgba(220, 28, 22, ${0.24 * olGlow})`);
    bloom.addColorStop(1, 'rgba(220, 28, 22, 0)');
    ctx.fillStyle = bloom;
    ctx.beginPath();
    ctx.arc(ledX, ledY, ledR * 4.5, 0, Math.PI * 2);
    ctx.fill();
  }

  // Metallic bezel ring around OL LED
  ctx.beginPath();
  ctx.arc(ledX, ledY, ledR + 1.2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(25, 24, 22, 0.42)';
  ctx.fill();

  // LED jewel dome
  const ledGrad = ctx.createRadialGradient(
    ledX - ledR * 0.3,
    ledY - ledR * 0.35,
    ledR * 0.15,
    ledX,
    ledY,
    ledR
  );
  if (olGlow > 0.05) {
    const hot = Math.min(1, olGlow);
    ledGrad.addColorStop(0, `rgba(255, 210, 200, ${0.5 + hot * 0.5})`);
    ledGrad.addColorStop(0.45, `rgba(255, 48, 36, ${0.75 + hot * 0.25})`);
    ledGrad.addColorStop(1, '#8C120E');
  } else {
    ledGrad.addColorStop(0, '#782825');
    ledGrad.addColorStop(0.65, '#4F1815');
    ledGrad.addColorStop(1, '#2D0D0B');
  }
  ctx.beginPath();
  ctx.arc(ledX, ledY, ledR, 0, Math.PI * 2);
  ctx.fillStyle = ledGrad;
  ctx.fill();

  // OL label
  ctx.font = `600 ${Math.max(8, Math.round(9.5 * scaleFactor))}px "Space Grotesk", system-ui, sans-serif`;
  ctx.fillStyle = olGlow > 0.25 ? inkRed : inkMuted;
  ctx.textAlign = 'center';
  ctx.fillText('OL', ledX + ledR * 1.4, ledY + ledR * 2.1);

  // 8. Physical Moving-Coil Needle + Transient Motion Blur + Cast Shadow
  const needleAngle = normToAngle(needleNorm);
  const needleLength = radius + 12 * scaleFactor;
  const [tipX, tipY] = pointOnArc(needleAngle, needleLength);
  const [baseX, baseY] = pointOnArc(needleAngle, radius * 0.16);

  // Subtle velocity-coupled angular motion blur during fast drum / vocal transients
  if (Math.abs(needleVel) > 0.45) {
    const blurSpanRad = Math.max(-0.085, Math.min(0.085, needleVel * 0.017));
    const trailAngle = needleAngle - blurSpanRad;
    const [trailTipX, trailTipY] = pointOnArc(trailAngle, needleLength);
    const [trailBaseX, trailBaseY] = pointOnArc(trailAngle, radius * 0.22);
    const smearAlpha = Math.min(0.2, Math.abs(blurSpanRad) * 2.4);
    const smearGrad = ctx.createLinearGradient(trailTipX, trailTipY, tipX, tipY);
    smearGrad.addColorStop(0, 'rgba(28, 22, 16, 0)');
    smearGrad.addColorStop(1, `rgba(28, 22, 16, ${smearAlpha})`);
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(trailBaseX, trailBaseY);
    ctx.lineTo(trailTipX, trailTipY);
    ctx.lineTo(tipX, tipY);
    ctx.lineTo(baseX, baseY);
    ctx.closePath();
    ctx.fillStyle = smearGrad;
    ctx.fill();
    ctx.restore();
  }

  // Directional cast shadow (away from overhead bulb in lamp mode)
  const shadowDx = isLamp ? ((tipX + baseX) * 0.5 - cx) * 0.055 + 1.4 : 2.5;
  const shadowDy = isLamp ? 3.2 : 3.5;

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(baseX + shadowDx, baseY + shadowDy);
  ctx.lineTo(tipX + shadowDx, tipY + shadowDy);
  ctx.strokeStyle = isLamp ? 'rgba(14, 9, 4, 0.36)' : 'rgba(20, 18, 15, 0.22)';
  ctx.lineWidth = Math.max(2.0, 2.6 * scaleFactor);
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();

  // Tapered physical needle polygon
  const perpX = Math.cos(needleAngle);
  const perpY = Math.sin(needleAngle);
  const baseHalfW = Math.max(1.25, 1.55 * scaleFactor);
  const tipHalfW = Math.max(0.42, 0.55 * scaleFactor);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(baseX - perpX * baseHalfW, baseY - perpY * baseHalfW);
  ctx.lineTo(tipX - perpX * tipHalfW, tipY - perpY * tipHalfW);
  ctx.lineTo(tipX + perpX * tipHalfW, tipY + perpY * tipHalfW);
  ctx.lineTo(baseX + perpX * baseHalfW, baseY + perpY * baseHalfW);
  ctx.closePath();
  ctx.fillStyle = isLamp ? '#26211B' : '#171716';
  ctx.fill();

  // Specular metallic highlight along needle edge facing the top-center bulb
  if (isLamp) {
    ctx.beginPath();
    ctx.moveTo(baseX - perpX * (baseHalfW * 0.5), baseY - perpY * (baseHalfW * 0.5));
    ctx.lineTo(tipX - perpX * (tipHalfW * 0.5), tipY - perpY * (tipHalfW * 0.5));
    ctx.strokeStyle = 'rgba(255, 240, 205, 0.62)';
    ctx.lineWidth = Math.max(0.7, 0.9 * scaleFactor);
    ctx.stroke();
  }
  ctx.restore();

  // 9. Atmospheric Corner Vignette, Bulb Hotspot & Recessed Glass Depth
  if (isLamp) {
    // Deep unlit corner & peripheral falloff vignette preserving bright center lamp cone
    const vignette = ctx.createRadialGradient(
      cx,
      height * 0.34,
      width * 0.16,
      cx,
      height * 0.44,
      Math.max(width, height) * 0.68
    );
    vignette.addColorStop(0, 'rgba(12, 8, 4, 0)');
    vignette.addColorStop(0.55, 'rgba(16, 11, 6, 0.16)');
    vignette.addColorStop(0.84, 'rgba(14, 9, 5, 0.54)');
    vignette.addColorStop(1, 'rgba(10, 7, 4, 0.78)');
    ctx.fillStyle = vignette;
    ctx.fillRect(0, 0, width, height);

    // Top-center recessed incandescent filament hotspot & glass halo
    ctx.save();
    ctx.globalCompositeOperation = 'screen';
    const bulbHalo = ctx.createRadialGradient(cx, 1, 1, cx, 6, width * 0.28);
    bulbHalo.addColorStop(0, `rgba(255, 252, 238, ${Math.min(0.95, 0.85 * lampBoost)})`);
    bulbHalo.addColorStop(0.18, `rgba(255, 232, 175, ${Math.min(0.75, 0.56 * lampBoost)})`);
    bulbHalo.addColorStop(0.52, 'rgba(235, 175, 88, 0.18)');
    bulbHalo.addColorStop(1, 'rgba(235, 175, 88, 0)');
    ctx.fillStyle = bulbHalo;
    ctx.fillRect(0, 0, width, height * 0.65);
    ctx.restore();

    // Brushed metallic inner bezel rim catching the overhead bulb light
    const rimGrad = ctx.createLinearGradient(0, 0, width, 0);
    rimGrad.addColorStop(0, 'rgba(120, 108, 92, 0.35)');
    rimGrad.addColorStop(0.32, 'rgba(210, 190, 155, 0.55)');
    rimGrad.addColorStop(0.5, 'rgba(255, 246, 224, 0.88)');
    rimGrad.addColorStop(0.68, 'rgba(210, 190, 155, 0.55)');
    rimGrad.addColorStop(1, 'rgba(120, 108, 92, 0.35)');
    ctx.strokeStyle = rimGrad;
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, width - 2, height - 2);
  } else {
    const topShadow = ctx.createLinearGradient(0, 0, 0, Math.min(26, height * 0.18));
    topShadow.addColorStop(0, 'rgba(10, 10, 12, 0.52)');
    topShadow.addColorStop(0.5, 'rgba(10, 10, 12, 0.14)');
    topShadow.addColorStop(1, 'rgba(10, 10, 12, 0)');
    ctx.fillStyle = topShadow;
    ctx.fillRect(0, 0, width, Math.min(26, height * 0.18));

    const leftShadow = ctx.createLinearGradient(0, 0, Math.min(18, width * 0.08), 0);
    leftShadow.addColorStop(0, 'rgba(10, 10, 12, 0.34)');
    leftShadow.addColorStop(1, 'rgba(10, 10, 12, 0)');
    ctx.fillStyle = leftShadow;
    ctx.fillRect(0, 0, Math.min(18, width * 0.08), height);

    const rightShadow = ctx.createLinearGradient(width - Math.min(18, width * 0.08), 0, width, 0);
    rightShadow.addColorStop(0, 'rgba(10, 10, 12, 0)');
    rightShadow.addColorStop(1, 'rgba(10, 10, 12, 0.34)');
    ctx.fillStyle = rightShadow;
    ctx.fillRect(width - Math.min(18, width * 0.08), 0, Math.min(18, width * 0.08), height);

    const bottomShadow = ctx.createLinearGradient(0, height - 14, 0, height);
    bottomShadow.addColorStop(0, 'rgba(10, 10, 12, 0)');
    bottomShadow.addColorStop(1, 'rgba(10, 10, 12, 0.28)');
    ctx.fillStyle = bottomShadow;
    ctx.fillRect(0, height - 14, width, 14);

    // Subtle curved meter-glass highlight
    const glassSheen = ctx.createLinearGradient(0, 0, width * 0.55, height * 0.55);
    glassSheen.addColorStop(0, 'rgba(255, 255, 255, 0.12)');
    glassSheen.addColorStop(0.45, 'rgba(255, 255, 255, 0.02)');
    glassSheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
    ctx.fillStyle = glassSheen;
    ctx.fillRect(0, 0, width, height);
  }

  ctx.restore();
}

function drawLinearMeterFace(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  needleNorm: number,
  needleVel: number,
  olGlow: number,
  theme: 'lamp' | 'matte'
) {
  ctx.save();
  ctx.clearRect(0, 0, width, height);

  const isLamp = theme === 'lamp';
  const cx = width * 0.5;
  const normPos = Math.max(0, Math.min(1.032, needleNorm));
  const lampDynamic = isLamp ? 1 + Math.min(0.06, normPos * 0.045) : 1;

  // 1. Archival Cardstock Dial Face: Dual-Filament Warm Tungsten vs Studio Matte Daylight
  if (isLamp) {
    const faceGrad = ctx.createRadialGradient(
      cx,
      height * 0.36,
      width * 0.04,
      cx,
      height * 0.48,
      width * 0.68
    );
    faceGrad.addColorStop(0, '#FCF0CE');
    faceGrad.addColorStop(0.42, '#F1D69C');
    faceGrad.addColorStop(0.78, '#D5B374');
    faceGrad.addColorStop(1, '#9E7E4B');
    ctx.fillStyle = faceGrad;
    ctx.fillRect(0, 0, width, height);

    // Dual warm incandescent side-top filament cones (like real edgewise studio meters)
    for (const lampFrac of [0.28, 0.72]) {
      const lx = width * lampFrac;
      const cone = ctx.createRadialGradient(lx, 2, 2, lx, height * 0.24, width * 0.36);
      cone.addColorStop(0, `rgba(255, 251, 232, ${Math.min(0.75, 0.56 * lampDynamic)})`);
      cone.addColorStop(0.38, `rgba(255, 230, 168, ${Math.min(0.45, 0.28 * lampDynamic)})`);
      cone.addColorStop(1, 'rgba(230, 174, 88, 0)');
      ctx.fillStyle = cone;
      ctx.fillRect(0, 0, width, height);
    }
  } else {
    const faceGrad = ctx.createRadialGradient(
      cx,
      height * 0.32,
      width * 0.05,
      cx,
      height * 0.52,
      width * 0.72
    );
    faceGrad.addColorStop(0, '#E3DFD4');
    faceGrad.addColorStop(0.55, '#D2CEC2');
    faceGrad.addColorStop(0.88, '#BEB9AC');
    faceGrad.addColorStop(1, '#A7A295');
    ctx.fillStyle = faceGrad;
    ctx.fillRect(0, 0, width, height);
  }

  // Subtle physical cardstock micro-grain texture
  const grain = getCardstockGrainCanvas();
  if (grain) {
    ctx.save();
    ctx.globalAlpha = isLamp ? 0.16 : 0.14;
    const pattern = ctx.createPattern(grain, 'repeat');
    if (pattern) {
      ctx.fillStyle = pattern;
      ctx.fillRect(0, 0, width, height);
    }
    ctx.restore();
  }

  // 2. Precision Engraved Horizontal Scale (perceptual studio VU spacing matching Optical Linear VU)
  const trackLeft = Math.max(30, width * 0.068);
  const trackRight = width * 0.848;
  const trackW = Math.max(40, trackRight - trackLeft);
  const railY = height * 0.58;

  const vuToX = (vu: number) => trackLeft + vuToMeterNorm(vu) * trackW;
  const xZero = vuToX(0);
  const xPlusThree = vuToX(3);

  const inkDark = isLamp ? '#1E1710' : '#1B1A18';
  const inkMuted = isLamp ? 'rgba(34, 26, 17, 0.56)' : 'rgba(28, 27, 24, 0.54)';
  const inkRed = isLamp ? '#A61D17' : '#9E1F1A';
  const inkRedMuted = isLamp ? 'rgba(166, 29, 23, 0.68)' : 'rgba(158, 31, 26, 0.66)';

  // Subtle upper mechanical needle carriage guide slot
  const slotY = Math.max(6, height * 0.11);
  ctx.fillStyle = isLamp ? 'rgba(38, 26, 12, 0.24)' : 'rgba(18, 18, 20, 0.18)';
  ctx.fillRect(trackLeft - 2, slotY, trackW + 4, 2.2);
  ctx.fillStyle = isLamp ? 'rgba(255, 248, 224, 0.25)' : 'rgba(255, 255, 255, 0.22)';
  ctx.fillRect(trackLeft - 2, slotY + 2.2, trackW + 4, 0.8);

  // Horizontal baseline (-∞ .. 0 VU in dark ink, 0 .. +3 VU with classic bold crimson band)
  ctx.lineCap = 'butt';
  ctx.beginPath();
  ctx.moveTo(trackLeft, railY);
  ctx.lineTo(xZero, railY);
  ctx.strokeStyle = inkDark;
  ctx.lineWidth = 1.15;
  ctx.stroke();

  // Classic Studio Red Overload Band (0 .. +3 VU)
  const redBandH = 3.2;
  ctx.fillStyle = inkRed;
  ctx.fillRect(xZero, railY - redBandH + 0.6, Math.max(1, xPlusThree - xZero), redBandH);

  // Mathematically exact non-colliding subdivision ticks
  const majorTickH = Math.min(15.5, height * 0.21);
  const medTickH = Math.min(10.5, height * 0.14);
  const minorTickH = Math.min(6.2, height * 0.085);

  const drawTickAtX = (x: number, h: number, color: string, lw: number) => {
    const px = Math.round(x) + 0.5;
    ctx.beginPath();
    ctx.moveTo(px, railY);
    ctx.lineTo(px, railY - h);
    ctx.strokeStyle = color;
    ctx.lineWidth = lw;
    ctx.stroke();
  };

  // Resting pin mark at far left (0%)
  drawTickAtX(trackLeft, medTickH * 0.9, inkMuted, 1.0);

  // Exact VU subdivisions between major ticks (zero overlap with VU_TICKS)
  const subIntervals: { fromVu: number; toVu: number; divisions: number; medIndex?: number; isRed: boolean }[] = [
    { fromVu: -20, toVu: -10, divisions: 6, medIndex: 3, isRed: false },
    { fromVu: -10, toVu: -7, divisions: 3, isRed: false },
    { fromVu: -7, toVu: -5, divisions: 2, medIndex: 1, isRed: false },
    { fromVu: -5, toVu: -3, divisions: 4, medIndex: 2, isRed: false },
    { fromVu: -3, toVu: -2, divisions: 2, isRed: false },
    { fromVu: -2, toVu: -1, divisions: 2, isRed: false },
    { fromVu: -1, toVu: 0, divisions: 2, isRed: false },
    { fromVu: 0, toVu: 1, divisions: 4, medIndex: 2, isRed: true },
    { fromVu: 1, toVu: 2, divisions: 4, medIndex: 2, isRed: true },
    { fromVu: 2, toVu: 3, divisions: 4, medIndex: 2, isRed: true },
  ];

  for (const seg of subIntervals) {
    const xA = vuToX(seg.fromVu);
    const xB = vuToX(seg.toVu);
    for (let s = 1; s < seg.divisions; s++) {
      const tx = xA + ((xB - xA) * s) / seg.divisions;
      const isMed = seg.medIndex === s;
      drawTickAtX(
        tx,
        isMed ? medTickH : minorTickH,
        seg.isRed ? inkRedMuted : inkMuted,
        isMed ? 0.95 : 0.75
      );
    }
  }

  // Major labelled VU ticks & engraved typography
  const fontSize = Math.max(9.5, Math.min(11.5, width * 0.0185));
  ctx.font = `600 ${fontSize}px "Plus Jakarta Sans", "DM Sans", -apple-system, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'top';
  const isNarrow = width < 380;

  for (const tick of VU_TICKS) {
    const tx = vuToX(tick.vu);
    const isPrimary = tick.vu === -20 || tick.vu === -10 || tick.vu === 0 || tick.isRed;
    drawTickAtX(
      tx,
      isPrimary ? majorTickH : majorTickH * 0.88,
      tick.isRed ? inkRed : inkDark,
      isPrimary ? 1.35 : 1.15
    );

    if (isNarrow && (tick.vu === -7 || tick.vu === -2 || tick.vu === -1)) {
      continue;
    }

    ctx.fillStyle = tick.isRed ? inkRed : inkDark;
    ctx.fillText(tick.label, tx, railY + 6.5);
  }

  // "VU" stamp cleanly right of +3
  const vuLabelX = Math.min(width * 0.896, xPlusThree + Math.max(15, width * 0.032));
  ctx.font = `700 ${Math.max(9.5, fontSize)}px "Plus Jakarta Sans", "DM Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = inkRed;
  ctx.fillText('VU', vuLabelX, railY - 1);

  // 3. Recessed Chrome-Bezel Ruby PEAK Jewel LED
  const ledX = width * 0.948;
  const ledY = railY - 1;
  const ledR = 4.2;

  ctx.font = `700 ${Math.max(7.5, fontSize - 2.3)}px "Plus Jakarta Sans", "DM Sans", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'bottom';
  ctx.fillStyle = olGlow > 0.2 ? inkRed : inkDark;
  ctx.fillText('PEAK', ledX, ledY - ledR - 5);

  // Ambient crimson spill onto surrounding cardstock when PEAK triggers
  if (olGlow > 0.02) {
    const glow = ctx.createRadialGradient(ledX, ledY, 0.5, ledX, ledY, ledR * 4.4);
    glow.addColorStop(0, `rgba(255, 58, 48, ${0.82 * olGlow})`);
    glow.addColorStop(0.45, `rgba(220, 32, 26, ${0.34 * olGlow})`);
    glow.addColorStop(1, 'rgba(220, 32, 26, 0)');
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(ledX, ledY, ledR * 4.4, 0, Math.PI * 2);
    ctx.fill();
  }

  // Machined metallic collar ring
  const collarGrad = ctx.createLinearGradient(ledX - ledR - 1.5, ledY - ledR - 1.5, ledX + ledR + 1.5, ledY + ledR + 1.5);
  collarGrad.addColorStop(0, 'rgba(255, 255, 255, 0.55)');
  collarGrad.addColorStop(0.5, 'rgba(72, 68, 62, 0.72)');
  collarGrad.addColorStop(1, 'rgba(18, 16, 14, 0.85)');
  ctx.beginPath();
  ctx.arc(ledX, ledY, ledR + 1.4, 0, Math.PI * 2);
  ctx.fillStyle = collarGrad;
  ctx.fill();

  // Ruby glass jewel dome
  const ledGrad = ctx.createRadialGradient(
    ledX - ledR * 0.32,
    ledY - ledR * 0.34,
    ledR * 0.12,
    ledX,
    ledY,
    ledR
  );
  if (olGlow > 0.05) {
    const hot = Math.min(1, olGlow);
    ledGrad.addColorStop(0, `rgba(255, 224, 212, ${0.55 + hot * 0.45})`);
    ledGrad.addColorStop(0.4, `rgba(255, 48, 38, ${0.78 + hot * 0.22})`);
    ledGrad.addColorStop(1, '#7D0F0B');
  } else {
    ledGrad.addColorStop(0, '#8A2B26');
    ledGrad.addColorStop(0.55, '#521512');
    ledGrad.addColorStop(1, '#2B0907');
  }
  ctx.beginPath();
  ctx.arc(ledX, ledY, ledR, 0, Math.PI * 2);
  ctx.fillStyle = ledGrad;
  ctx.fill();

  // Tiny glass specular catchlight on LED dome
  ctx.beginPath();
  ctx.arc(ledX - ledR * 0.3, ledY - ledR * 0.32, ledR * 0.24, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255, 255, 255, 0.48)';
  ctx.fill();

  // 4. Photorealistic Moving-Carriage Knife-Edge Needle + Parallax Shadow + Motion Blur
  const needleX = trackLeft + normPos * trackW;
  const needleTop = slotY + 1;
  const needleBot = Math.min(height - 7, height * 0.87);

  // Subtle velocity-coupled motion blur ghost during fast musical transients
  const velPx = needleVel * trackW * 0.015;
  if (Math.abs(velPx) > 0.65) {
    const blurSpan = Math.max(-14, Math.min(14, velPx));
    const smearGrad = ctx.createLinearGradient(needleX - blurSpan, 0, needleX, 0);
    smearGrad.addColorStop(0, 'rgba(28, 22, 16, 0)');
    smearGrad.addColorStop(1, `rgba(28, 22, 16, ${Math.min(0.22, Math.abs(blurSpan) * 0.02)})`);
    ctx.fillStyle = smearGrad;
    ctx.fillRect(
      Math.min(needleX, needleX - blurSpan),
      needleTop + 2,
      Math.abs(blurSpan),
      needleBot - needleTop - 4
    );
  }

  // Dynamic parallax cast shadow shifting realistically relative to overhead light
  const shadowDx = (normPos - 0.5) * 4.0 + 2.0;
  const shadowDy = 1.6;
  ctx.save();
  // Soft outer penumbra
  ctx.beginPath();
  ctx.moveTo(needleX + shadowDx * 1.15, needleTop + shadowDy);
  ctx.lineTo(needleX + shadowDx * 1.15, needleBot + shadowDy);
  ctx.strokeStyle = isLamp ? 'rgba(32, 20, 8, 0.16)' : 'rgba(14, 14, 16, 0.14)';
  ctx.lineWidth = 5.2;
  ctx.lineCap = 'round';
  ctx.stroke();

  // Crisp inner umbra
  ctx.beginPath();
  ctx.moveTo(needleX + shadowDx * 0.85, needleTop + shadowDy * 0.8);
  ctx.lineTo(needleX + shadowDx * 0.85, needleBot + shadowDy * 0.8);
  ctx.strokeStyle = isLamp ? 'rgba(24, 15, 6, 0.30)' : 'rgba(14, 14, 16, 0.24)';
  ctx.lineWidth = 2.4;
  ctx.lineCap = 'round';
  ctx.stroke();
  ctx.restore();

  // Tapered physical anodized knife-edge needle polygon (wider at carriage hub, fine precision edge)
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(needleX - 1.55, needleTop);
  ctx.lineTo(needleX + 1.55, needleTop);
  ctx.lineTo(needleX + 1.15, needleBot - 2);
  ctx.lineTo(needleX, needleBot + 1);
  ctx.lineTo(needleX - 1.15, needleBot - 2);
  ctx.closePath();

  const needleGrad = ctx.createLinearGradient(needleX - 1.5, 0, needleX + 1.5, 0);
  needleGrad.addColorStop(0, '#0E0C0A');
  needleGrad.addColorStop(0.35, isLamp ? '#3D3124' : '#353431');
  needleGrad.addColorStop(0.65, '#191613');
  needleGrad.addColorStop(1, '#090807');
  ctx.fillStyle = needleGrad;
  ctx.fill();

  // Specular metallic ridge catching overhead lamp
  ctx.beginPath();
  ctx.moveTo(needleX - 0.35, needleTop + 1.5);
  ctx.lineTo(needleX - 0.25, needleBot - 2.5);
  ctx.strokeStyle = isLamp ? 'rgba(255, 244, 214, 0.42)' : 'rgba(255, 255, 255, 0.26)';
  ctx.lineWidth = 0.65;
  ctx.stroke();

  // Top precision carriage guide collar riding inside the slot
  ctx.fillStyle = '#181512';
  ctx.fillRect(needleX - 2.4, slotY - 0.5, 4.8, 3.6);
  ctx.restore();

  // 5. Recessed 4-Sided Bezel Shadow & Curved Anti-Reflective Glass Cover
  const shadowTop = ctx.createLinearGradient(0, 0, 0, 14);
  shadowTop.addColorStop(0, isLamp ? 'rgba(26, 17, 7, 0.58)' : 'rgba(12, 12, 14, 0.48)');
  shadowTop.addColorStop(0.5, isLamp ? 'rgba(26, 17, 7, 0.16)' : 'rgba(12, 12, 14, 0.12)');
  shadowTop.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shadowTop;
  ctx.fillRect(0, 0, width, 14);

  const shadowBot = ctx.createLinearGradient(0, height - 11, 0, height);
  shadowBot.addColorStop(0, 'rgba(0, 0, 0, 0)');
  shadowBot.addColorStop(1, isLamp ? 'rgba(26, 17, 7, 0.42)' : 'rgba(12, 12, 14, 0.34)');
  ctx.fillStyle = shadowBot;
  ctx.fillRect(0, height - 11, width, 11);

  const shadowLeft = ctx.createLinearGradient(0, 0, 16, 0);
  shadowLeft.addColorStop(0, isLamp ? 'rgba(26, 17, 7, 0.46)' : 'rgba(12, 12, 14, 0.38)');
  shadowLeft.addColorStop(1, 'rgba(0, 0, 0, 0)');
  ctx.fillStyle = shadowLeft;
  ctx.fillRect(0, 0, 16, height);

  const shadowRight = ctx.createLinearGradient(width - 16, 0, width, 0);
  shadowRight.addColorStop(0, 'rgba(0, 0, 0, 0)');
  shadowRight.addColorStop(1, isLamp ? 'rgba(26, 17, 7, 0.46)' : 'rgba(12, 12, 14, 0.38)');
  ctx.fillStyle = shadowRight;
  ctx.fillRect(width - 16, 0, 16, height);

  // Subtle curved studio glass sheen across upper face
  const glassSheen = ctx.createLinearGradient(0, 0, 0, height * 0.46);
  glassSheen.addColorStop(0, isLamp ? 'rgba(255, 252, 240, 0.14)' : 'rgba(255, 255, 255, 0.13)');
  glassSheen.addColorStop(0.55, 'rgba(255, 255, 255, 0.025)');
  glassSheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
  ctx.fillStyle = glassSheen;
  ctx.fillRect(0, 0, width, height * 0.46);

  ctx.restore();
}

interface RotaryTrimKnobProps {
  channel: 'L' | 'R';
  trimDb: number;
  onChange: (nextDb: number) => void;
}

function RotaryTrimKnob({ channel, trimDb, onChange }: RotaryTrimKnobProps) {
  const dragStartRef = useRef<{ y: number; startDb: number } | null>(null);
  const angleDeg = (trimDb / 12) * 135;

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = { y: e.clientY, startDb: trimDb };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (!dragStartRef.current) return;
    const deltaY = dragStartRef.current.y - e.clientY;
    const raw = dragStartRef.current.startDb + deltaY * 0.14;
    const snapped = Math.round(Math.max(-12, Math.min(12, raw)) * 2) / 2;
    onChange(snapped);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (dragStartRef.current) {
      dragStartRef.current = null;
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        // Ignore if capture already lost
      }
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'ArrowUp' || e.key === 'ArrowRight') {
      e.preventDefault();
      onChange(Math.min(12, Math.round((trimDb + 0.5) * 2) / 2));
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowLeft') {
      e.preventDefault();
      onChange(Math.max(-12, Math.round((trimDb - 0.5) * 2) / 2));
    } else if (e.key === 'Home' || e.key === '0') {
      e.preventDefault();
      onChange(0);
    }
  };

  return (
    <div className="relative flex flex-col items-center justify-end select-none">
      {/* Semicircular dark bezel shroud emerging from bottom center of meter bay */}
      <div className="relative flex h-7 w-[58px] sm:h-8 sm:w-[64px] items-center justify-center rounded-t-full bg-[#101215] border-t border-x border-white/12 shadow-[0_-2px_8px_rgba(0,0,0,0.65)]">
        {/* Top 0 dB center dot */}
        <span
          aria-hidden="true"
          className={`absolute top-1 h-1 w-1 rounded-full ${
            Math.abs(trimDb) < 0.1 ? 'bg-white/75' : 'bg-amber-300/80'
          }`}
        />

        {/* - / + tactile markers */}
        <span
          aria-hidden="true"
          className="absolute bottom-0.5 left-1.5 text-[8.5px] font-mono text-white/45 leading-none"
        >
          &minus;
        </span>
        <span
          aria-hidden="true"
          className="absolute bottom-0.5 right-1.5 text-[8.5px] font-mono text-white/45 leading-none"
        >
          +
        </span>

        <button
          type="button"
          role="slider"
          aria-label={`Channel ${channel} input trim`}
          aria-valuemin={-12}
          aria-valuemax={12}
          aria-valuenow={trimDb}
          aria-valuetext={`${trimDb > 0 ? '+' : ''}${trimDb.toFixed(1)} dB`}
          title={`Ch ${channel} Trim: ${trimDb > 0 ? '+' : ''}${trimDb.toFixed(1)} dB (drag up/down or double-click to reset)`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onDoubleClick={() => onChange(0)}
          onKeyDown={handleKeyDown}
          className="mt-1.5 relative h-5 w-5 sm:h-[22px] sm:w-[22px] rounded-full bg-gradient-to-b from-[#2E3138] to-[#16181C] border border-white/15 shadow-[0_2px_5px_rgba(0,0,0,0.8),inset_0_1px_1px_rgba(255,255,255,0.16)] cursor-ns-resize focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80"
        >
          <span
            className="block h-full w-full rounded-full transition-transform duration-75"
            style={{ transform: `rotate(${angleDeg}deg)` }}
          >
            <span className="mx-auto mt-0.5 block h-1.5 w-[2px] rounded-full bg-white/85" />
          </span>
        </button>
      </div>
    </div>
  );
}

export function AnalogVuMeter({
  analyser,
  isPlaying,
  useOrganicFallback,
  sensitivity = 1,
  trackTime = 0,
  trackDuration = 0,
  trackKey,
  audioProfile,
  compact = false,
}: AnalogVuMeterProps) {
  const [isLamp, setIsLamp] = useState<boolean>(() => {
    try {
      const saved = window.localStorage.getItem(LAMP_STORAGE_KEY);
      return saved === null ? true : saved === 'true';
    } catch {
      return true;
    }
  });
  const isLampRef = useRef<boolean>(isLamp);
  isLampRef.current = isLamp;

  const toggleLamp = useCallback(() => {
    setIsLamp((prev) => {
      const next = !prev;
      isLampRef.current = next;
      try {
        window.localStorage.setItem(LAMP_STORAGE_KEY, String(next));
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const leftCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const rightCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stereoAnalysersRef = useRef<{
    source: AnalyserNode;
    splitter: ChannelSplitterNode;
    left: AnalyserNode;
    right: AnalyserNode;
    silentSink: GainNode | null;
  } | null>(null);

  const [isLinked, setIsLinked] = useState<boolean>(true);
  const [trimLeftDb, setTrimLeftDb] = useState<number>(0);
  const [trimRightDb, setTrimRightDb] = useState<number>(0);
  const [refCalibration, setRefCalibration] = useState<VuRefCalibration>(-18);

  const [readoutLeft, setReadoutLeft] = useState<{ current: string; max: string }>({
    current: '-∞',
    max: '-∞',
  });
  const [readoutRight, setReadoutRight] = useState<{ current: string; max: string }>({
    current: '-∞',
    max: '-∞',
  });

  const physicsRef = useRef<{
    left: VuBallisticsState;
    right: VuBallisticsState;
    lastTimeMs: number;
    lastReadoutMs: number;
  }>({
    left: createInitialVuBallisticsState(),
    right: createInitialVuBallisticsState(),
    lastTimeMs: 0,
    lastReadoutMs: 0,
  });

  // Live parameter ref keeps the rAF loop running continuously without tearing down
  // when Trim knobs, Calibration (-20/-18/-14), or async AudioProfile change.
  const liveParamsRef = useRef({
    isPlaying,
    useOrganicFallback,
    sensitivity,
    trackDuration,
    audioProfile,
    trimLeftDb,
    trimRightDb,
    refCalibration,
  });
  liveParamsRef.current = {
    isPlaying,
    useOrganicFallback,
    sensitivity,
    trackDuration,
    audioProfile,
    trimLeftDb,
    trimRightDb,
    refCalibration,
  };

  const clockAnchorRef = useRef<{ baseTime: number; basePerf: number }>({
    baseTime: trackTime || playbackTimeStore.getSnapshot(),
    basePerf: typeof performance !== 'undefined' ? performance.now() : 0,
  });

  useEffect(() => {
    clockAnchorRef.current = {
      baseTime: trackTime || playbackTimeStore.getSnapshot(),
      basePerf: performance.now(),
    };
  }, [trackTime, isPlaying]);

  useEffect(() => {
    return playbackTimeStore.subscribe(() => {
      clockAnchorRef.current = {
        baseTime: playbackTimeStore.getSnapshot(),
        basePerf: performance.now(),
      };
    });
  }, []);

  useEffect(() => {
    if (!trackKey) return;
    physicsRef.current.left.maxVu = VU_FLOOR_DB;
    physicsRef.current.right.maxVu = VU_FLOOR_DB;
    setReadoutLeft((prev) => ({ ...prev, max: '-∞' }));
    setReadoutRight((prev) => ({ ...prev, max: '-∞' }));
  }, [trackKey]);

  // Tap true Left & Right channels from the active AnalyserNode without disturbing destination output.
  // A zero-gain silent sink guarantees browsers continuously pull fresh stereo PCM samples every render quantum.
  useEffect(() => {
    if (!analyser || !analyser.context || analyser.context.state === 'closed') {
      stereoAnalysersRef.current = null;
      return;
    }

    const ctx = analyser.context;
    let splitter: ChannelSplitterNode | null = null;
    let left: AnalyserNode | null = null;
    let right: AnalyserNode | null = null;
    let silentSink: GainNode | null = null;

    try {
      splitter = ctx.createChannelSplitter(2);
      left = ctx.createAnalyser();
      right = ctx.createAnalyser();
      const targetFft = Math.max(1024, Math.min(4096, analyser.fftSize || 2048));
      left.fftSize = targetFft;
      right.fftSize = targetFft;
      left.smoothingTimeConstant = 0;
      right.smoothingTimeConstant = 0;

      analyser.connect(splitter);
      splitter.connect(left, 0);
      try {
        splitter.connect(right, 1);
      } catch {
        splitter.connect(right, 0);
      }

      try {
        silentSink = ctx.createGain();
        silentSink.gain.value = 0;
        left.connect(silentSink);
        right.connect(silentSink);
        silentSink.connect(ctx.destination);
      } catch {
        silentSink = null;
      }

      stereoAnalysersRef.current = { source: analyser, splitter, left, right, silentSink };
    } catch {
      stereoAnalysersRef.current = null;
    }

    return () => {
      if (splitter) {
        try {
          analyser.disconnect(splitter);
        } catch {
          // Context or node already torn down
        }
        try {
          splitter.disconnect();
        } catch {
          // Ignore
        }
      }
      if (left) {
        try {
          left.disconnect();
        } catch {
          // Ignore
        }
      }
      if (right) {
        try {
          right.disconnect();
        } catch {
          // Ignore
        }
      }
      if (silentSink) {
        try {
          silentSink.disconnect();
        } catch {
          // Ignore
        }
      }
      stereoAnalysersRef.current = null;
    };
  }, [analyser]);

  const handleTrimChange = useCallback(
    (channel: 'L' | 'R', nextDb: number) => {
      if (isLinked) {
        setTrimLeftDb(nextDb);
        setTrimRightDb(nextDb);
      } else if (channel === 'L') {
        setTrimLeftDb(nextDb);
      } else {
        setTrimRightDb(nextDb);
      }
    },
    [isLinked]
  );

  const handleToggleLink = useCallback(() => {
    setIsLinked((prev) => {
      const next = !prev;
      if (next) {
        setTrimRightDb(trimLeftDb);
      }
      return next;
    });
  }, [trimLeftDb]);

  const resetMaxPeak = useCallback((channel?: 'L' | 'R') => {
    if (!channel || channel === 'L') {
      physicsRef.current.left.maxVu = VU_FLOOR_DB;
      setReadoutLeft((prev) => ({ ...prev, max: '-∞' }));
    }
    if (!channel || channel === 'R') {
      physicsRef.current.right.maxVu = VU_FLOOR_DB;
      setReadoutRight((prev) => ({ ...prev, max: '-∞' }));
    }
  }, []);

  const cycleCalibration = useCallback(() => {
    setRefCalibration((prev) => {
      const idx = VU_REF_CALIBRATION_OPTIONS.indexOf(prev);
      return VU_REF_CALIBRATION_OPTIONS[(idx + 1) % VU_REF_CALIBRATION_OPTIONS.length];
    });
  }, []);

  useEffect(() => {
    const leftCanvas = leftCanvasRef.current;
    const rightCanvas = rightCanvasRef.current;
    if (!leftCanvas || (!compact && !rightCanvas)) return;

    const leftCtx = leftCanvas.getContext('2d');
    const rightCtx = rightCanvas ? rightCanvas.getContext('2d') : null;
    if (!leftCtx || (!compact && !rightCtx)) return;

    let animId = 0;
    const fftLen = Math.max(1024, analyser?.fftSize || 2048);
    let leftBuf = new Float32Array(fftLen);
    let rightBuf = new Float32Array(fftLen);
    let monoBuf = new Float32Array(fftLen);

    const drawFrame = (now: number) => {
      const phys = physicsRef.current;
      const params = liveParamsRef.current;
      const dt =
        phys.lastTimeMs > 0
          ? Math.min(0.05, Math.max(1 / 144, (now - phys.lastTimeMs) * 0.001))
          : 1 / 60;
      phys.lastTimeMs = now;

      const refLinear = Math.pow(10, params.refCalibration / 20);
      const sensScale = Math.max(0.4, Math.min(2.2, params.sensitivity));
      const leftGain = Math.pow(10, params.trimLeftDb / 20) * sensScale;
      const rightGain = Math.pow(10, params.trimRightDb / 20) * sensScale;

      let leftTargetRatio = 0;
      let rightTargetRatio = 0;
      let leftPeakDbfs = -144;
      let rightPeakDbfs = -144;

      const stereoPair = stereoAnalysersRef.current;
      const canReadLivePcm =
        params.isPlaying &&
        !params.useOrganicFallback &&
        Boolean(analyser && analyser.context?.state !== 'closed');

      let gotLiveAudio = false;
      if (canReadLivePcm && stereoPair) {
        if (leftBuf.length !== stereoPair.left.fftSize) {
          leftBuf = new Float32Array(stereoPair.left.fftSize);
        }
        if (rightBuf.length !== stereoPair.right.fftSize) {
          rightBuf = new Float32Array(stereoPair.right.fftSize);
        }
        stereoPair.left.getFloatTimeDomainData(leftBuf);
        stereoPair.right.getFloatTimeDomainData(rightBuf);

        const measL = measurePcmRmsAndPeak(leftBuf);
        const measR = measurePcmRmsAndPeak(rightBuf);

        if (measL.peak > 1e-5 || measR.peak > 1e-5) {
          gotLiveAudio = true;
          const rmsL = measL.rms * leftGain;
          const rmsR = measR.rms * rightGain;
          leftTargetRatio = rmsL / refLinear;
          rightTargetRatio = rmsR / refLinear;
          leftPeakDbfs = measL.peak * leftGain > 1e-7 ? 20 * Math.log10(measL.peak * leftGain) : -144;
          rightPeakDbfs = measR.peak * rightGain > 1e-7 ? 20 * Math.log10(measR.peak * rightGain) : -144;
        }
      }

      // Direct mono fallback if ChannelSplitter hasn't pulled samples yet on some browsers/streams
      if (!gotLiveAudio && canReadLivePcm && analyser) {
        if (monoBuf.length !== analyser.fftSize) {
          monoBuf = new Float32Array(Math.max(1024, analyser.fftSize));
        }
        analyser.getFloatTimeDomainData(monoBuf);
        const meas = measurePcmRmsAndPeak(monoBuf);
        if (meas.peak > 1e-5) {
          gotLiveAudio = true;
          const rmsL = meas.rms * leftGain;
          const rmsR = meas.rms * rightGain;
          leftTargetRatio = rmsL / refLinear;
          rightTargetRatio = rmsR / refLinear;
          leftPeakDbfs = meas.peak * leftGain > 1e-7 ? 20 * Math.log10(meas.peak * leftGain) : -144;
          rightPeakDbfs = meas.peak * rightGain > 1e-7 ? 20 * Math.log10(meas.peak * rightGain) : -144;
        }
      }

      if (!gotLiveAudio && params.isPlaying && !params.useOrganicFallback) {
        const bridgeFrame = liveAudioBridge.getLatestFrame();
        if (bridgeFrame) {
          gotLiveAudio = true;
          const sensDbOffset = 20 * Math.log10(Math.max(0.01, sensScale));
          leftTargetRatio = (bridgeFrame.rmsL * leftGain) / refLinear;
          rightTargetRatio = (bridgeFrame.rmsR * rightGain) / refLinear;
          leftPeakDbfs =
            bridgeFrame.peakDbfsL > -135
              ? Math.min(0, bridgeFrame.peakDbfsL + params.trimLeftDb + sensDbOffset)
              : -144;
          rightPeakDbfs =
            bridgeFrame.peakDbfsR > -135
              ? Math.min(0, bridgeFrame.peakDbfsR + params.trimRightDb + sensDbOffset)
              : -144;
        }
      }

      if (!gotLiveAudio && params.isPlaying && params.useOrganicFallback) {
        // Track-matched musical loudness & dynamic envelope synced to real playback position
        const playbackSec = Math.max(
          0,
          clockAnchorRef.current.baseTime + (now - clockAnchorRef.current.basePerf) * 0.001
        );
        const sample = computeTrackSyncedVuSample({
          playbackSec,
          trackDuration: params.trackDuration,
          audioProfile: params.audioProfile,
        });
        const simRmsL = sample.rmsL * leftGain;
        const simRmsR = sample.rmsR * rightGain;
        const simPeakL = sample.peakL * leftGain;
        const simPeakR = sample.peakR * rightGain;

        leftTargetRatio = simRmsL / refLinear;
        rightTargetRatio = simRmsR / refLinear;
        leftPeakDbfs = simPeakL > 1e-6 ? 20 * Math.log10(simPeakL) : -144;
        rightPeakDbfs = simPeakR > 1e-6 ? 20 * Math.log10(simPeakR) : -144;
      }

      if (compact) {
        // Power-accurate stereo-to-mono RMS sum through shared perceptual scale-space ballistics
        const monoRatio = Math.sqrt(
          0.5 * (leftTargetRatio * leftTargetRatio + rightTargetRatio * rightTargetRatio)
        );
        const monoPeakDbfs = Math.max(leftPeakDbfs, rightPeakDbfs);
        stepVuBallistics(phys.left, monoRatio, dt, monoPeakDbfs);

        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const rect = leftCanvas.getBoundingClientRect();
        const w = Math.max(1, Math.floor(rect.width));
        const h = Math.max(1, Math.floor(rect.height));
        if (leftCanvas.width !== w * dpr || leftCanvas.height !== h * dpr) {
          leftCanvas.width = w * dpr;
          leftCanvas.height = h * dpr;
        }
        leftCtx.setTransform(dpr, 0, 0, dpr, 0, 0);

        drawLinearMeterFace(
          leftCtx,
          w,
          h,
          phys.left.needleNorm,
          phys.left.needleVel,
          phys.left.olGlow,
          isLampRef.current ? 'lamp' : 'matte'
        );
      } else if (rightCanvas && rightCtx) {
        stepVuBallistics(phys.left, leftTargetRatio, dt, leftPeakDbfs);
        stepVuBallistics(phys.right, rightTargetRatio, dt, rightPeakDbfs);

        // Resize & render both canvases cleanly at device pixel ratio
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const renderSide = (
          canvas: HTMLCanvasElement,
          ctx: CanvasRenderingContext2D,
          state: VuBallisticsState,
          label: 'L' | 'R'
        ) => {
          const rect = canvas.getBoundingClientRect();
          const w = Math.max(1, Math.floor(rect.width));
          const h = Math.max(1, Math.floor(rect.height));
          if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
            canvas.width = w * dpr;
            canvas.height = h * dpr;
          }
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          drawMeterFace(
            ctx,
            w,
            h,
            state.needleNorm,
            state.needleVel,
            state.olGlow,
            label,
            isLampRef.current ? 'lamp' : 'matte'
          );
        };

        renderSide(leftCanvas, leftCtx, phys.left, 'L');
        renderSide(rightCanvas, rightCtx, phys.right, 'R');
      }

      // Update numeric LCD readouts at ~10 Hz so digits stay steady & readable
      if (now - phys.lastReadoutMs >= 95) {
        phys.lastReadoutMs = now;
        const nextL = {
          current: formatCompactVuReadout(phys.left.displayDb),
          max: formatCompactVuReadout(phys.left.maxVu),
        };
        const nextR = {
          current: formatCompactVuReadout(phys.right.displayDb),
          max: formatCompactVuReadout(phys.right.maxVu),
        };
        setReadoutLeft((prev) =>
          prev.current === nextL.current && prev.max === nextL.max ? prev : nextL
        );
        setReadoutRight((prev) =>
          prev.current === nextR.current && prev.max === nextR.max ? prev : nextR
        );
      }

      animId = window.requestAnimationFrame(drawFrame);
    };

    animId = window.requestAnimationFrame(drawFrame);
    return () => window.cancelAnimationFrame(animId);
  }, [analyser, compact]);

  if (compact) {
    return (
      <div
        className="lyssn-vu-strip relative h-full w-full rounded-[8px] bg-gradient-to-b from-[#23252A] via-[#15161A] to-[#0D0E11] p-[3px] border border-white/12 shadow-[0_10px_28px_rgba(0,0,0,0.68),inset_0_1px_0_rgba(255,255,255,0.09)] select-none"
        role="region"
        aria-label="Compact linear analog VU meter"
      >
        <div className="relative h-full w-full overflow-hidden rounded-[5px] border border-black/85 shadow-[inset_0_1px_5px_rgba(0,0,0,0.92)]">
          <canvas
            ref={leftCanvasRef}
            aria-label="Linear analog VU meter"
            className="h-full w-full block"
          />
          <button
            type="button"
            onClick={toggleLamp}
            aria-pressed={isLamp}
            title={isLamp ? 'Turn VU warm tungsten lamp off' : 'Turn VU warm tungsten lamp on'}
            className={`absolute top-1.5 left-1.5 flex h-5 w-5 items-center justify-center rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 ${
              isLamp
                ? 'border-[#4A3418]/45 bg-[#2A1D0E]/75 text-amber-200 hover:bg-[#3A2812]/90 focus-visible:ring-amber-200/70'
                : 'border-black/25 bg-[#CFCBC0]/85 text-[#2F2E2B] hover:bg-[#C3BFB2]/95 focus-visible:ring-black/60'
            }`}
          >
            <Lightbulb className={`h-3 w-3 ${isLamp ? 'fill-amber-300/45' : ''}`} />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="lyssn-vu-strip h-full flex flex-col w-full rounded-xl bg-gradient-to-b from-[#202228] via-[#131419] to-[#0B0C0F] p-1.5 sm:p-2 border border-white/12 shadow-[0_14px_34px_rgba(0,0,0,0.58),inset_0_1px_0_rgba(255,255,255,0.08)] select-none"
      role="region"
      aria-label="Dual stereo analog VU meter"
    >
      {/* Twin Recessed Meter Bays */}
      <div className="flex-1 min-h-0 grid grid-cols-1 min-[460px]:grid-cols-2 gap-1.5 sm:gap-2">
        {[
          {
            channel: 'L' as const,
            canvasRef: leftCanvasRef,
            readout: readoutLeft,
            trimDb: trimLeftDb,
          },
          {
            channel: 'R' as const,
            canvasRef: rightCanvasRef,
            readout: readoutRight,
            trimDb: trimRightDb,
          },
        ].map((bay) => (
          <div
            key={bay.channel}
            className="relative h-full flex flex-col overflow-hidden rounded-lg bg-[#090A0D] p-[3px] shadow-[inset_0_2px_6px_rgba(0,0,0,0.9),0_1px_0_rgba(255,255,255,0.06)]"
          >
            {/* Meter Window (sleek rectangular ratio matching studio rack VU proportions) */}
            <div className="relative flex-1 min-h-0 w-full overflow-hidden rounded-[6px] border border-black/80">
              <canvas
                ref={bay.canvasRef}
                aria-label={`Channel ${bay.channel} analog VU dial`}
                className="h-full w-full block"
              />

              {/* Top-Right Recessed Stereo Link Switch (inspired by reference unit) */}
              <button
                type="button"
                onClick={handleToggleLink}
                aria-pressed={isLinked}
                title={isLinked ? 'Stereo trim linked — click to unlink L/R' : 'Stereo trim unlinked — click to link L/R'}
                className={`absolute top-1.5 right-1.5 flex h-5 w-9 items-center justify-center rounded-[4px] border transition-colors focus-visible:outline-none focus-visible:ring-2 ${
                  isLamp
                    ? isLinked
                      ? 'bg-[#1C140C]/80 border-[#E8C88E]/30 text-[#F4E0B5] shadow-[inset_0_1px_2px_rgba(0,0,0,0.45)] focus-visible:ring-amber-200/70'
                      : 'bg-[#17110B]/60 border-[#E8C88E]/15 text-[#BFA882] hover:bg-[#241B11]/80 focus-visible:ring-amber-200/70'
                    : isLinked
                      ? 'bg-[#B9B5A8]/85 border-black/30 text-[#1F1F1D] shadow-[inset_0_1px_2px_rgba(0,0,0,0.25)] focus-visible:ring-black/60'
                      : 'bg-[#CFCBC0]/65 border-black/20 text-[#4B4944] hover:bg-[#C3BFB2]/85 focus-visible:ring-black/60'
                }`}
              >
                {isLinked ? <Link2 className="h-3 w-3" /> : <Unlink2 className="h-3 w-3" />}
              </button>

              {/* Bottom-Left CURRENT Numeric Readout */}
              <div className="pointer-events-none absolute bottom-1 left-1.5 flex flex-col items-start">
                <span
                  className={`text-[8px] font-medium tracking-[0.08em] leading-none mb-0.5 ${
                    isLamp ? 'text-[#DEC79E]/75' : 'text-[#2F2E2B]/80'
                  }`}
                >
                  CURRENT
                </span>
                <div
                  className={`min-w-[54px] sm:min-w-[58px] rounded-[3px] border px-1.5 py-[1px] text-center shadow-[inset_0_1px_2px_rgba(0,0,0,0.25)] ${
                    isLamp
                      ? 'border-[#E6C78E]/25 bg-[#18120B]/78'
                      : 'border-black/25 bg-[#B7B3A6]/75'
                  }`}
                >
                  <span
                    className={`font-mono tabular-nums text-[11px] sm:text-[12px] font-bold tracking-tight leading-none ${
                      isLamp ? 'text-[#F6E3BC]' : 'text-[#1E1E1C]'
                    }`}
                  >
                    {bay.readout.current}
                  </span>
                </div>
              </div>

              {/* Bottom-Right MAX. Peak Hold Readout (click to reset) */}
              <div className="absolute bottom-1 right-1.5 flex flex-col items-end">
                <span
                  className={`pointer-events-none text-[8px] font-medium tracking-[0.08em] leading-none mb-0.5 ${
                    isLamp ? 'text-[#DEC79E]/75' : 'text-[#2F2E2B]/80'
                  }`}
                >
                  MAX.
                </span>
                <button
                  type="button"
                  onClick={() => resetMaxPeak(bay.channel)}
                  title={`Click to reset Channel ${bay.channel} max peak hold`}
                  className={`min-w-[54px] sm:min-w-[58px] rounded-[3px] border px-1.5 py-[1px] text-center shadow-[inset_0_1px_2px_rgba(0,0,0,0.25)] transition-colors focus-visible:outline-none focus-visible:ring-2 ${
                    isLamp
                      ? 'border-[#E6C78E]/25 bg-[#18120B]/78 hover:bg-[#241B11]/90 focus-visible:ring-amber-200/70'
                      : 'border-black/25 bg-[#B7B3A6]/75 hover:bg-[#ACA89A]/90 focus-visible:ring-black/60'
                  }`}
                >
                  <span
                    className={`font-mono tabular-nums text-[11px] sm:text-[12px] font-bold tracking-tight leading-none ${
                      isLamp ? 'text-[#F6E3BC]' : 'text-[#1E1E1C]'
                    }`}
                  >
                    {bay.readout.max}
                  </span>
                </button>
              </div>

              {/* Bottom-Center Semicircular Pivot Housing & Interactive Trim Knob */}
              <div className="absolute bottom-0 left-1/2 -translate-x-1/2 z-10">
                <RotaryTrimKnob
                  channel={bay.channel}
                  trimDb={bay.trimDb}
                  onChange={(nextDb) => handleTrimChange(bay.channel, nextDb)}
                />
              </div>
            </div>
          </div>
        ))}
      </div>

      {/* Bottom Matte Chassis Calibration & Reset Strip */}
      <div className="lyssn-vu-strip shrink-0 mt-1.5 flex flex-wrap items-center justify-between gap-2 px-1 text-[11px] text-white/60">
        <div className="flex items-center gap-2">
          <span className="font-semibold tracking-[0.12em] text-amber-400/90 uppercase">
            Verlune
          </span>
          <span className="text-white/30">·</span>
          <span className="font-mono tracking-wider text-white/70">
            ANSI C16.5 VU
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={toggleLamp}
            aria-pressed={isLamp}
            aria-label={isLamp ? 'Turn VU dial light off' : 'Turn VU dial light on'}
            title={isLamp ? 'Dial light is ON — tap to switch off' : 'Dial light is OFF — tap to switch warm lamp on'}
            className={`inline-flex h-7 items-center gap-1.5 rounded-lg border px-2.5 text-[11px] font-medium transition-all cursor-pointer active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/80 ${
              isLamp
                ? 'border-amber-300/70 bg-amber-400/20 text-amber-100 shadow-[0_0_14px_rgba(251,191,36,0.28),inset_0_1px_0_rgba(255,255,255,0.18)] hover:bg-amber-400/30'
                : 'border-white/25 bg-white/[0.09] text-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] hover:bg-white/[0.16] hover:border-white/40'
            }`}
          >
            <Lightbulb
              className={`h-3.5 w-3.5 transition-colors ${
                isLamp ? 'text-amber-300 fill-amber-300/45' : 'text-white/75'
              }`}
            />
            <span>{isLamp ? 'Light On' : 'Light Off'}</span>
            <span
              aria-hidden="true"
              className={`h-1.5 w-1.5 rounded-full transition-all ${
                isLamp
                  ? 'bg-amber-300 shadow-[0_0_6px_rgba(252,211,77,0.95)]'
                  : 'bg-white/30'
              }`}
            />
          </button>

          <button
            type="button"
            onClick={cycleCalibration}
            title="Cycle 0 VU digital reference level (-20 / -18 / -14 dBFS)"
            className="inline-flex h-7 items-center rounded-lg border border-white/15 bg-white/[0.05] px-2.5 font-mono tabular-nums text-[10.5px] text-white/85 hover:bg-white/12 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            0 VU = {refCalibration} dBFS
          </button>

          <button
            type="button"
            onClick={() => resetMaxPeak()}
            title="Reset L/R peak hold readouts"
            className="inline-flex h-7 items-center gap-1.5 rounded-lg border border-white/15 bg-white/[0.05] px-2.5 text-[11px] font-medium text-white/85 hover:bg-white/12 hover:text-white transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <RotateCcw className="h-3 w-3" />
            <span>Reset Peak</span>
          </button>
        </div>
      </div>
    </div>
  );
}
