import { useEffect, useState } from 'react';
import {
  Check,
  Mic,
  MicOff,
  Pencil,
  Radio,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  ActiveTransmission,
  MAX_TX_DURATION_MS,
  PRESET_CHANNELS,
  RangeOption,
  formatDistance,
  getCtcssFreq,
} from '../types/radio';
import { ConnectionState, TxMode } from '../lib/useWalkieTalkie';
import { WaveformCanvas } from './WaveformCanvas';

interface TransceiverUnitProps {
  connectionState: ConnectionState;
  callsign: string;
  channel: string;
  isPrivate: boolean;
  rangeKm: RangeOption;
  ctcssCode: number;
  gatewayMode: boolean;
  gatewayPanelOpen: boolean;
  hasGatewayInRoom: boolean;
  hasLocation: boolean;
  inRangeCount: number;
  onlineTotal: number;
  activeRx: ActiveTransmission | null;
  txMode: TxMode;
  txElapsedSec: number;
  micLevel: number;
  rxLevel: number;
  volume: number;
  muted: boolean;
  radioFilter: boolean;
  rogerBeep: boolean;
  busyNotice: string | null;
  errorBanner: string | null;
  audioUnlocked: boolean;
  latencyMs: number | null;
  getAudioWaveform: () => Uint8Array;
  onUnlockAudio: () => void;
  onStartTx: () => void;
  onStopTx: () => void;
  onStartMicCheck: () => void;
  onFinishMicCheck: () => void;
  onSaveCallsign: (next: string) => boolean;
  onChangeVolume: (val: number) => void;
  onToggleMute: () => void;
  onToggleRadioFilter: () => void;
  onToggleRogerBeep: () => void;
  onToggleGatewayPanel: () => void;
  onClearError: () => void;
}

export function TransceiverUnit({
  connectionState,
  callsign,
  channel,
  isPrivate,
  rangeKm,
  ctcssCode,
  gatewayMode,
  gatewayPanelOpen,
  hasGatewayInRoom,
  hasLocation,
  inRangeCount,
  onlineTotal,
  activeRx,
  txMode,
  txElapsedSec,
  micLevel,
  rxLevel,
  volume,
  muted,
  radioFilter,
  rogerBeep,
  busyNotice,
  errorBanner,
  audioUnlocked,
  latencyMs,
  getAudioWaveform,
  onUnlockAudio,
  onStartTx,
  onStopTx,
  onStartMicCheck,
  onFinishMicCheck,
  onSaveCallsign,
  onChangeVolume,
  onToggleMute,
  onToggleRadioFilter,
  onToggleRogerBeep,
  onToggleGatewayPanel,
  onClearError,
}: TransceiverUnitProps) {
  const [editingCallsign, setEditingCallsign] = useState(false);
  const [callsignDraft, setCallsignDraft] = useState(callsign);

  useEffect(() => {
    setCallsignDraft(callsign);
  }, [callsign]);

  const preset = !isPrivate ? PRESET_CHANNELS.find((c) => c.id === channel) : undefined;
  const isTx = txMode === 'transmitting';
  const isChecking = txMode === 'checking';
  const isPlayingCheck = txMode === 'playing_check';
  const isRequesting = txMode === 'requesting';
  const isRx = activeRx !== null && !isTx;

  const currentLevel = isTx || isChecking ? micLevel : isRx ? rxLevel : 0;
  const meterBars = 12;
  const activeBars = Math.round(Math.min(1, currentLevel) * meterBars);

  const maxSec = Math.round(MAX_TX_DURATION_MS / 1000);
  const progressPct = isTx ? Math.min(100, (txElapsedSec / maxSec) * 100) : 0;

  let statusHeadline = 'Standby';
  let statusDetail = inRangeCount > 0 ? `${inRangeCount} nearby ready` : 'Waiting for nearby units';
  let statusTone = 'text-lcd-text';

  if (connectionState !== 'connected') {
    statusHeadline = connectionState === 'connecting' ? 'Connecting' : 'Reconnecting';
    statusDetail = 'Opening live voice relay';
    statusTone = 'text-lcd-amber';
  } else if (isTx) {
    statusHeadline = 'Transmitting';
    statusDetail = `${txElapsedSec.toFixed(1)}s / ${maxSec}s`;
    statusTone = 'text-[#fdba74]';
  } else if (isRequesting) {
    statusHeadline = 'Keying mic';
    statusDetail = 'Requesting clear channel';
    statusTone = 'text-lcd-amber';
  } else if (isChecking) {
    statusHeadline = 'Mic check';
    statusDetail = `Recording · ${txElapsedSec.toFixed(1)}s`;
    statusTone = 'text-[#fdba74]';
  } else if (isPlayingCheck) {
    statusHeadline = 'Playback';
    statusDetail = 'Testing your voice audio';
    statusTone = 'text-lcd-amber';
  } else if (busyNotice) {
    statusHeadline = 'Busy';
    statusDetail = busyNotice;
    statusTone = 'text-lcd-amber';
  } else if (isRx && activeRx) {
    statusHeadline = `RX · ${activeRx.callsign}`;
    statusDetail = formatDistance(activeRx.distanceKm, hasLocation);
    statusTone = 'text-lcd-amber';
  }

  const handleCallsignSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = onSaveCallsign(callsignDraft);
    if (ok) setEditingCallsign(false);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.currentTarget.setPointerCapture(e.pointerId);
    onStartTx();
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLButtonElement>) => {
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    onStopTx();
  };

  return (
    <div className="rounded-3xl bg-panel border border-line p-5 sm:p-6 flex flex-col gap-5">
      {/* Hardware Speaker Grille + Callsign Bar */}
      <div className="flex items-center justify-between gap-4">
        <div
          className="speaker-grille h-7 flex-1 rounded-lg border border-line/60 bg-chassis/50"
          aria-hidden="true"
        />

        {editingCallsign ? (
          <form onSubmit={handleCallsignSubmit} className="flex items-center gap-1.5 shrink-0">
            <input
              type="text"
              value={callsignDraft}
              onChange={(e) => setCallsignDraft(e.target.value)}
              maxLength={20}
              autoFocus
              aria-label="Your callsign"
              className="w-28 min-h-[36px] rounded-lg border border-ink bg-white px-2.5 font-mono text-xs text-ink focus:outline-none"
            />
            <button
              type="submit"
              className="min-h-[36px] min-w-[36px] inline-flex items-center justify-center rounded-lg bg-ink text-panel hover:bg-[#313634] cursor-pointer"
              aria-label="Save callsign"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
          </form>
        ) : (
          <button
            type="button"
            onClick={() => setEditingCallsign(true)}
            className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg px-2.5 text-xs font-mono font-medium text-ink hover:bg-chassis transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            title="Edit your callsign"
          >
            <span>{callsign}</span>
            <Pencil className="h-3 w-3 text-ink-muted" />
          </button>
        )}
      </div>

      {/* Recessed Phosphor LCD Display */}
      <div className="rounded-2xl bg-lcd lcd-grid border border-[#28312d] p-4 sm:p-5 text-lcd-text">
        <div className="flex items-baseline justify-between gap-3 mb-3">
          <div className="min-w-0">
            <div className="flex items-baseline gap-2.5">
              <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-lcd-text truncate">
                {channel}
              </h1>
              <span className="font-mono text-xs sm:text-sm tabular-nums text-lcd-muted whitespace-nowrap">
                {preset ? `${preset.frequency} MHz` : 'Private'}
              </span>
            </div>
            <p className="text-xs text-lcd-muted mt-0.5 truncate">
              {preset
                ? preset.purpose
                : 'Shared group channel'}
              <span aria-hidden="true"> · </span>
              {isPrivate ? 'Any range' : rangeKm === 0 ? 'Global range' : `${rangeKm} km radius`}
              {ctcssCode > 0 ? (
                <>
                  <span aria-hidden="true"> · </span>
                  {`PL ${ctcssCode} (${getCtcssFreq(ctcssCode).toFixed(1)} Hz)`}
                </>
              ) : null}
              {gatewayMode ? (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="text-lcd-amber">Gateway Active</span>
                </>
              ) : hasGatewayInRoom ? (
                <>
                  <span aria-hidden="true"> · </span>
                  <span className="text-lcd-amber">RF Bridge Online</span>
                </>
              ) : null}
            </p>
          </div>

          <div className="text-right shrink-0">
            <div className="text-xs font-mono text-lcd-text whitespace-nowrap">
              {connectionState === 'connected' ? 'Live' : 'Offline'}
            </div>
            <div className="text-[11px] font-mono tabular-nums text-lcd-muted whitespace-nowrap">
              {latencyMs !== null && connectionState === 'connected'
                ? `${latencyMs} ms`
                : `${onlineTotal} online`}
            </div>
          </div>
        </div>

        {/* Live Waveform Oscilloscope */}
        <WaveformCanvas
          txMode={txMode}
          isReceiving={isRx}
          micLevel={micLevel}
          rxLevel={rxLevel}
          getAudioWaveform={getAudioWaveform}
        />

        {/* TX Duration Progress Hairline */}
        <div className="mt-2.5 h-1 w-full overflow-hidden rounded-full bg-[#242c29]">
          <div
            className="h-full bg-signal transition-transform duration-100 ease-linear origin-left"
            style={{ transform: `scaleX(${progressPct / 100})` }}
          />
        </div>

        {/* Status Readout + Signal Meter */}
        <div className="mt-3 flex items-end justify-between gap-4">
          <div className="min-w-0">
            <div className={`font-display text-base font-semibold tracking-wide truncate ${statusTone}`}>
              {statusHeadline}
            </div>
            <div className="font-mono text-xs tabular-nums text-lcd-muted truncate">
              {statusDetail}
            </div>
          </div>

          <div className="flex items-end gap-[3px] h-5 shrink-0" aria-label="Audio level meter">
            {Array.from({ length: meterBars }).map((_, i) => {
              const lit = i < activeBars;
              const barColor =
                i >= 9 ? 'bg-signal' : i >= 6 ? 'bg-lcd-amber' : 'bg-lcd-text';
              return (
                <span
                  key={i}
                  className={`w-1.5 rounded-[1px] transition-opacity duration-75 ${
                    lit ? barColor : 'bg-[#2b3430]'
                  }`}
                  style={{ height: `${35 + (i / (meterBars - 1)) * 65}%` }}
                />
              );
            })}
          </div>
        </div>
      </div>

      {/* Inline Audio Unlock Notice (only when browser blocks autoplay before interaction) */}
      {!audioUnlocked && connectionState === 'connected' ? (
        <button
          type="button"
          onClick={onUnlockAudio}
          className="w-full min-h-[42px] flex items-center justify-between gap-3 rounded-xl border border-line bg-chassis/75 px-4 py-2 text-left text-xs text-ink hover:bg-panel-inset transition-colors cursor-pointer"
        >
          <span className="font-medium">Tap to enable speaker audio for incoming calls</span>
          <Volume2 className="h-4 w-4 text-signal shrink-0" />
        </button>
      ) : null}

      {/* Inline Error Message */}
      {errorBanner ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-xl border border-signal/30 bg-[#faeae4] px-4 py-2.5 text-xs text-[#8f290a]"
        >
          <span>{errorBanner}</span>
          <button
            type="button"
            onClick={onClearError}
            className="font-semibold underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      ) : null}

      {/* Dominant Tactile Push-to-Talk Key */}
      <div className="flex flex-col gap-2.5">
        <button
          type="button"
          onPointerDown={handlePointerDown}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          onContextMenu={(e) => e.preventDefault()}
          disabled={connectionState !== 'connected' || isChecking || isPlayingCheck}
          className={`ptt-surface relative w-full min-h-[128px] sm:min-h-[144px] rounded-2xl flex flex-col items-center justify-center gap-2 transition-transform duration-100 cursor-pointer select-none disabled:opacity-55 disabled:cursor-not-allowed ${
            isTx
              ? 'bg-[#c53a10] text-white scale-[0.985] shadow-[inset_0_3px_10px_rgba(0,0,0,0.3)]'
              : isRx
                ? 'bg-chassis text-ink border border-line'
                : 'bg-signal hover:bg-signal-hover text-white shadow-[0_6px_0_#a6300c,0_12px_24px_rgba(224,72,25,0.18)] active:translate-y-[3px] active:shadow-[0_3px_0_#a6300c]'
          }`}
          aria-pressed={isTx}
        >
          {isRx ? (
            <Radio className="h-7 w-7 text-ink-muted" />
          ) : isTx ? (
            <Mic className="h-8 w-8" />
          ) : (
            <Mic className="h-8 w-8" />
          )}
          <span className="font-display text-xl sm:text-2xl font-bold tracking-wide">
            {isTx
              ? 'Release to send'
              : isRequesting
                ? 'Connecting mic...'
                : isRx && activeRx
                  ? `${activeRx.callsign} speaking`
                  : 'Hold to talk'}
          </span>
          <span
            className={`text-xs ${
              isRx ? 'text-ink-muted' : 'text-white/85'
            }`}
          >
            {isTx
              ? `Live on ${channel} · ${txElapsedSec.toFixed(1)}s`
              : isRx
                ? 'Wait for channel to clear'
                : 'Press and hold, or hold Spacebar'}
          </span>
        </button>

        {/* Tactile Hardware Utility Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
          <button
            type="button"
            onPointerDown={(e) => {
              if (e.button !== 0 && e.pointerType === 'mouse') return;
              e.currentTarget.setPointerCapture(e.pointerId);
              onStartMicCheck();
            }}
            onPointerUp={(e) => {
              if (e.currentTarget.hasPointerCapture(e.pointerId)) {
                e.currentTarget.releasePointerCapture(e.pointerId);
              }
              if (isChecking) onFinishMicCheck();
            }}
            onPointerCancel={() => {
              if (isChecking) onFinishMicCheck();
            }}
            onContextMenu={(e) => e.preventDefault()}
            disabled={isTx || isPlayingCheck}
            className={`ptt-surface min-h-[44px] rounded-xl border px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer disabled:opacity-50 ${
              isChecking
                ? 'border-signal bg-[#faeae4] text-[#8f290a]'
                : 'border-line bg-chassis/60 text-ink hover:bg-panel-inset'
            }`}
          >
            {isChecking ? 'Release' : isPlayingCheck ? 'Playing...' : 'Mic check'}
          </button>

          <button
            type="button"
            onClick={onToggleRadioFilter}
            aria-pressed={radioFilter}
            className={`min-h-[44px] rounded-xl border px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              radioFilter
                ? 'border-ink bg-ink text-panel'
                : 'border-line bg-chassis/60 text-ink-muted hover:text-ink'
            }`}
          >
            {radioFilter ? 'Radio tone' : 'Clear voice'}
          </button>

          <button
            type="button"
            onClick={onToggleRogerBeep}
            aria-pressed={rogerBeep}
            className={`min-h-[44px] rounded-xl border px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              rogerBeep
                ? 'border-ink bg-ink text-panel'
                : 'border-line bg-chassis/60 text-ink-muted hover:text-ink'
            }`}
          >
            Roger beep
          </button>

          <button
            type="button"
            onClick={onToggleGatewayPanel}
            aria-expanded={gatewayPanelOpen}
            className={`min-h-[44px] rounded-xl border px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
              gatewayMode
                ? 'border-signal bg-signal text-white'
                : gatewayPanelOpen
                  ? 'border-ink bg-ink text-panel'
                  : 'border-line bg-chassis/60 text-ink hover:bg-panel-inset'
            }`}
          >
            {gatewayMode ? 'Bridge on' : 'RF bridge'}
          </button>
        </div>
      </div>

      {/* Volume Control Row */}
      <div className="flex items-center gap-3 pt-2 border-t border-line/70">
        <button
          type="button"
          onClick={onToggleMute}
          className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center rounded-lg text-ink hover:bg-chassis transition-colors cursor-pointer"
          aria-label={muted ? 'Unmute speaker' : 'Mute speaker'}
        >
          {muted || volume === 0 ? (
            <VolumeX className="h-4 w-4 text-signal" />
          ) : (
            <Volume2 className="h-4 w-4" />
          )}
        </button>

        <input
          type="range"
          min={0}
          max={1}
          step={0.02}
          value={muted ? 0 : volume}
          onChange={(e) => onChangeVolume(parseFloat(e.target.value))}
          aria-label="Speaker volume"
          className="flex-1 h-1.5 rounded-full accent-signal cursor-pointer bg-panel-inset"
        />

        <span className="w-10 text-right font-mono text-xs tabular-nums text-ink-muted">
          {muted ? 'Mute' : `${Math.round(volume * 100)}%`}
        </span>
      </div>

      {/* Subtle Bottom Speaker Hint */}
      <div className="flex items-center justify-between text-[11px] text-ink-muted">
        <span className="inline-flex items-center gap-1.5">
          {muted ? <MicOff className="h-3 w-3" /> : null}
          Hold Mic check to hear yourself back
        </span>
        <span className="font-mono tabular-nums">16 kHz · Half-duplex</span>
      </div>
    </div>
  );
}
