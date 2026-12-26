import { useEffect, useRef } from 'react';
import { TxMode } from '../lib/useWalkieTalkie';

interface WaveformCanvasProps {
  txMode: TxMode;
  isReceiving: boolean;
  micLevel: number;
  rxLevel: number;
  getAudioWaveform: () => Uint8Array;
}

export function WaveformCanvas({
  txMode,
  isReceiving,
  micLevel,
  rxLevel,
  getAudioWaveform,
}: WaveformCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const stateRef = useRef({ txMode, isReceiving, micLevel, rxLevel });

  useEffect(() => {
    stateRef.current = { txMode, isReceiving, micLevel, rxLevel };
  }, [txMode, isReceiving, micLevel, rxLevel]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;
    let phase = 0;
    let smoothedLevel = 0;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    const draw = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.max(1, Math.round(rect.width * dpr));
      const targetH = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }

      const w = targetW;
      const h = targetH;
      const midY = h / 2;

      ctx.clearRect(0, 0, w, h);

      // Subtle center reference hairline
      ctx.strokeStyle = 'rgba(230, 236, 232, 0.14)';
      ctx.lineWidth = Math.max(1, dpr);
      ctx.setLineDash([4 * dpr, 4 * dpr]);
      ctx.beginPath();
      ctx.moveTo(0, midY);
      ctx.lineTo(w, midY);
      ctx.stroke();
      ctx.setLineDash([]);

      const { txMode: mode, isReceiving: rx, micLevel: mLvl, rxLevel: rLvl } = stateRef.current;
      const isTx = mode === 'transmitting' || mode === 'checking';
      const isPlayback = mode === 'playing_check';
      const targetLevel = isTx ? mLvl : rx || isPlayback ? Math.max(rLvl, 0.12) : 0;
      smoothedLevel = smoothedLevel * 0.78 + targetLevel * 0.22;

      const strokeColor = isTx
        ? '#F97316'
        : rx || isPlayback
          ? '#F59E0B'
          : 'rgba(138, 151, 144, 0.6)';

      ctx.strokeStyle = strokeColor;
      ctx.lineWidth = (isTx || rx || isPlayback ? 2.2 : 1.5) * dpr;
      ctx.lineJoin = 'round';
      ctx.lineCap = 'round';

      ctx.beginPath();

      if (rx || isPlayback) {
        const samples = getAudioWaveform();
        const sliceWidth = w / Math.max(1, samples.length - 1);
        for (let i = 0; i < samples.length; i++) {
          const normalized = (samples[i] - 128) / 128;
          const x = i * sliceWidth;
          const y = midY + normalized * (h * 0.42);
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      } else if (isTx) {
        const points = 96;
        const amp = Math.max(0.06, Math.min(0.95, smoothedLevel)) * (h * 0.38);
        for (let i = 0; i <= points; i++) {
          const t = i / points;
          const envelope = Math.sin(t * Math.PI);
          const wave =
            Math.sin(t * 18 + phase * 3.1) * 0.62 +
            Math.sin(t * 37 - phase * 2.2) * 0.38;
          const x = t * w;
          const y = midY + wave * amp * envelope;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      } else {
        const points = 80;
        const idleAmp = prefersReduced ? 0 : h * 0.028;
        for (let i = 0; i <= points; i++) {
          const t = i / points;
          const x = t * w;
          const y = midY + Math.sin(t * 12 + phase * 0.65) * idleAmp;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      }

      ctx.stroke();

      phase += prefersReduced ? 0 : 0.09;
      rafId = window.requestAnimationFrame(draw);
    };

    rafId = window.requestAnimationFrame(draw);
    return () => window.cancelAnimationFrame(rafId);
  }, [getAudioWaveform]);

  return (
    <div className="relative h-24 w-full overflow-hidden rounded-xl bg-lcd-surface/90 border border-[#2a332f]">
      <canvas
        ref={canvasRef}
        className="h-full w-full block"
        aria-label={
          txMode === 'transmitting'
            ? 'Live microphone waveform'
            : isReceiving
              ? 'Incoming radio audio waveform'
              : 'Idle radio carrier waveform'
        }
      />
    </div>
  );
}
