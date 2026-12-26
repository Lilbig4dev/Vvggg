import { useEffect, useRef } from 'react';
import { TxMode } from '../lib/useWalkieTalkie';

interface SpectrumWaterfallProps {
  frequencyMhz: string;
  bandwidthKhz: 12.5 | 25;
  txMode: TxMode;
  isReceiving: boolean;
  getSpectrumData: () => Uint8Array;
}

export function SpectrumWaterfall({
  frequencyMhz,
  bandwidthKhz,
  txMode,
  isReceiving,
  getSpectrumData,
}: SpectrumWaterfallProps) {
  const spectrumRef = useRef<HTMLCanvasElement | null>(null);
  const waterfallRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ txMode, isReceiving, bandwidthKhz });

  useEffect(() => {
    stateRef.current = { txMode, isReceiving, bandwidthKhz };
  }, [txMode, isReceiving, bandwidthKhz]);

  useEffect(() => {
    const specCanvas = spectrumRef.current;
    const wfCanvas = waterfallRef.current;
    if (!specCanvas || !wfCanvas) return;
    const sCtx = specCanvas.getContext('2d');
    const wCtx = wfCanvas.getContext('2d');
    if (!sCtx || !wCtx) return;

    let rafId = 0;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const wfHeight = 96;
    const wfWidth = 256;
    wfCanvas.width = wfWidth;
    wfCanvas.height = wfHeight;
    wCtx.fillStyle = '#121715';
    wCtx.fillRect(0, 0, wfWidth, wfHeight);

    const draw = () => {
      const rect = specCanvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      if (specCanvas.width !== targetW || specCanvas.height !== targetH) {
        specCanvas.width = targetW;
        specCanvas.height = targetH;
      }

      const bins = getSpectrumData();
      const { txMode: mode, isReceiving: rx, bandwidthKhz: bw } = stateRef.current;
      const isTx = mode === 'transmitting' || mode === 'checking';
      const active = isTx || rx || mode === 'playing_check';

      // --- Top Spectrum Graph ---
      sCtx.fillStyle = '#121715';
      sCtx.fillRect(0, 0, targetW, targetH);

      // Subtle vertical frequency grid
      sCtx.strokeStyle = 'rgba(230,236,232,0.08)';
      sCtx.lineWidth = Math.max(1, dpr);
      for (let i = 1; i < 4; i++) {
        const gx = (targetW * i) / 4;
        sCtx.beginPath();
        sCtx.moveTo(gx, 0);
        sCtx.lineTo(gx, targetH);
        sCtx.stroke();
      }

      // NFM Passband overlay box centered around carrier
      const passFrac = bw === 12.5 ? 0.34 : 0.62;
      const passW = targetW * passFrac;
      const passX = (targetW - passW) / 2;
      sCtx.fillStyle = active ? 'rgba(245, 158, 11, 0.1)' : 'rgba(230, 236, 232, 0.04)';
      sCtx.fillRect(passX, 0, passW, targetH);

      // Mirror bins symmetrically around DC center like a real IF spectrum display
      const half = Math.min(48, Math.floor(bins.length / 2));
      sCtx.beginPath();
      sCtx.strokeStyle = isTx ? '#f97316' : rx ? '#f59e0b' : '#8a9790';
      sCtx.lineWidth = 1.6 * dpr;

      for (let x = 0; x < targetW; x++) {
        const norm = (x / targetW) * 2 - 1; // -1..1
        const absNorm = Math.abs(norm);
        const binIdx = Math.min(half - 1, Math.floor(absNorm * half));
        const baseNoise = active ? 8 : 6 + (prefersReduced ? 0 : Math.random() * 6);
        const energy = active ? bins[binIdx] * (1 - absNorm * 0.45) : baseNoise;
        const clamped = Math.max(0, Math.min(255, energy));
        const py = targetH - (clamped / 255) * (targetH * 0.85) - 3 * dpr;
        if (x === 0) sCtx.moveTo(x, py);
        else sCtx.lineTo(x, py);
      }
      sCtx.stroke();

      // --- Bottom Scrolling Waterfall ---
      if (!prefersReduced) {
        wCtx.drawImage(wfCanvas, 0, 0, wfWidth, wfHeight - 1, 0, 1, wfWidth, wfHeight - 1);
      }
      const row = wCtx.createImageData(wfWidth, 1);
      for (let px = 0; px < wfWidth; px++) {
        const norm = (px / wfWidth) * 2 - 1;
        const absNorm = Math.abs(norm);
        const binIdx = Math.min(half - 1, Math.floor(absNorm * half));
        const baseFloor = active ? 10 : 7 + (prefersReduced ? 0 : Math.random() * 9);
        const val = active ? Math.max(baseFloor, bins[binIdx] * (1 - absNorm * 0.42)) : baseFloor;
        const intensity = Math.min(1, val / 220);

        let r = 18;
        let g = 23;
        let b = 21;
        if (intensity > 0.65) {
          const t = (intensity - 0.65) / 0.35;
          r = isTx ? 249 : 255;
          g = Math.round((isTx ? 115 : 185) + t * 55);
          b = Math.round(25 + t * 140);
        } else if (intensity > 0.22) {
          const t = (intensity - 0.22) / 0.43;
          r = Math.round(24 + t * (isTx ? 215 : 210));
          g = Math.round(32 + t * (isTx ? 85 : 120));
          b = Math.round(28 + t * 10);
        } else {
          r = Math.round(18 + intensity * 40);
          g = Math.round(24 + intensity * 48);
          b = Math.round(22 + intensity * 40);
        }

        const idx = px * 4;
        row.data[idx] = r;
        row.data[idx + 1] = g;
        row.data[idx + 2] = b;
        row.data[idx + 3] = 255;
      }
      wCtx.putImageData(row, 0, 0);

      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [getSpectrumData]);

  const spanKhz = bandwidthKhz === 12.5 ? 12.5 : 25;

  return (
    <div className="rounded-2xl bg-lcd border border-[#28312d] p-3 text-lcd-text">
      <div className="flex items-center justify-between text-[11px] font-mono text-lcd-muted mb-2">
        <span>IF Spectrum · {frequencyMhz} MHz</span>
        <span className="tabular-nums">NFM ±{spanKhz} kHz</span>
      </div>

      <canvas
        ref={spectrumRef}
        className="w-full h-20 rounded-t-lg block border border-[#252e2a] border-b-0"
        aria-label="Live radio frequency spectrum analyzer"
      />
      <canvas
        ref={waterfallRef}
        className="w-full h-20 rounded-b-lg block border border-[#252e2a]"
        aria-label="Live scrolling waterfall display"
      />

      <div className="flex items-center justify-between text-[10px] font-mono tabular-nums text-lcd-muted mt-1.5">
        <span>-{spanKhz} kHz</span>
        <span className="text-lcd-text">{frequencyMhz}</span>
        <span>+{spanKhz} kHz</span>
      </div>
    </div>
  );
}
