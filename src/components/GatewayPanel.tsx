import { useState } from 'react';
import { Cable, Cpu, Radio, Usb, X } from 'lucide-react';
import { CTCSS_TONES, PRESET_CHANNELS, getCtcssFreq } from '../types/radio';
import { TxMode, VoxState } from '../lib/useWalkieTalkie';
import { SerialChipState } from '../lib/serialRadioChip';
import { SpectrumWaterfall } from './SpectrumWaterfall';

interface GatewayPanelProps {
  channel: string;
  isPrivate: boolean;
  txMode: TxMode;
  isReceiving: boolean;
  gatewayMode: boolean;
  voxState: VoxState;
  voxInputLevel: number;
  voxThreshold: number;
  voxHangMs: number;
  voxWakeTone: boolean;
  ctcssCode: number;
  agcEnabled: boolean;
  bandwidthKhz: 12.5 | 25;
  squelchLevel: number;
  serialState: SerialChipState;
  errorBanner: string | null;
  getSpectrumData: () => Uint8Array;
  onToggleGateway: () => void;
  onChangeThreshold: (val: number) => void;
  onChangeHangMs: (val: number) => void;
  onToggleWakeTone: () => void;
  onChangeCtcss: (code: number) => void;
  onChangeAgc: (enabled: boolean) => void;
  onChangeBandwidth: (bw: 12.5 | 25) => void;
  onChangeSquelch: (level: number) => void;
  onConnectSerial: () => void;
  onDisconnectSerial: () => void;
  onSyncSerial: () => void;
  onClose: () => void;
}

const HANG_OPTIONS = [
  { value: 600, label: '0.6s' },
  { value: 1000, label: '1.0s' },
  { value: 1600, label: '1.6s' },
];

export function GatewayPanel({
  channel,
  isPrivate,
  txMode,
  isReceiving,
  gatewayMode,
  voxState,
  voxInputLevel,
  voxThreshold,
  voxHangMs,
  voxWakeTone,
  ctcssCode,
  agcEnabled,
  bandwidthKhz,
  squelchLevel,
  serialState,
  errorBanner,
  getSpectrumData,
  onToggleGateway,
  onChangeThreshold,
  onChangeHangMs,
  onToggleWakeTone,
  onChangeCtcss,
  onChangeAgc,
  onChangeBandwidth,
  onChangeSquelch,
  onConnectSerial,
  onDisconnectSerial,
  onSyncSerial,
  onClose,
}: GatewayPanelProps) {
  const [tab, setTab] = useState<'dsp' | 'bridge'>('bridge');

  const preset = !isPrivate ? PRESET_CHANNELS.find((c) => c.id === channel) : undefined;
  const frequencyMhz = preset ? preset.frequency : '462.5625';
  const ctcssHz = getCtcssFreq(ctcssCode);

  const meterPct = Math.min(100, Math.round((voxInputLevel / 0.5) * 100));
  const thresholdPct = Math.min(100, Math.round((voxThreshold / 0.5) * 100));

  let stateLabel = 'Off';
  if (voxState === 'monitoring') stateLabel = 'Listening to radio input';
  else if (voxState === 'triggered') stateLabel = 'Relaying RF audio live';
  else if (voxState === 'locked') stateLabel = 'Relaying web call out to radio';

  return (
    <section
      className="rounded-3xl bg-panel border border-line p-5 sm:p-6 space-y-5"
      aria-label="Digital Radio Chip & RF Bridge"
    >
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Cpu className="h-4 w-4 text-signal shrink-0" />
            <h2 className="font-display text-base font-bold text-ink tracking-tight">
              Digital Radio DSP &amp; Hardware Bridge
            </h2>
          </div>
          <p className="mt-1.5 text-xs text-ink-muted leading-relaxed max-w-2xl">
            Includes a software-defined Narrowband FM audio processor (squelch gate, AGC,
            de-emphasis, CTCSS tones, and live spectrum waterfall) plus WebSerial control for real
            USB SA818 / DRA818 walkie-talkie chips. Because browsers have no RF antenna, sending
            over-the-air 462 MHz waves still requires attaching a physical radio module or handset.
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="min-h-[38px] min-w-[38px] inline-flex items-center justify-center rounded-lg border border-line text-ink-muted hover:text-ink hover:bg-chassis shrink-0 cursor-pointer"
          aria-label="Close digital chip panel"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Mode Switch Tabs */}
      <div className="inline-flex items-center gap-1 rounded-xl bg-chassis p-1 border border-line/70">
        <button
          type="button"
          onClick={() => setTab('dsp')}
          className={`min-h-[38px] rounded-lg px-4 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
            tab === 'dsp' ? 'bg-ink text-panel' : 'text-ink-muted hover:text-ink'
          }`}
        >
          Digital DSP Chip
        </button>
        <button
          type="button"
          onClick={() => setTab('bridge')}
          className={`min-h-[38px] rounded-lg px-4 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
            tab === 'bridge' ? 'bg-ink text-panel' : 'text-ink-muted hover:text-ink'
          }`}
        >
          RF Bridge &amp; USB Chip
        </button>
      </div>

      {tab === 'dsp' ? (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-stretch">
            <div className="lg:col-span-7">
              <SpectrumWaterfall
                frequencyMhz={frequencyMhz}
                bandwidthKhz={bandwidthKhz}
                txMode={txMode}
                isReceiving={isReceiving}
                getSpectrumData={getSpectrumData}
              />
            </div>

            <div className="lg:col-span-5 rounded-2xl bg-chassis/60 border border-line/70 p-4 flex flex-col justify-between gap-4">
              <div className="space-y-4">
                {/* IF Channel Bandwidth */}
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-semibold text-ink">Channel Bandwidth</span>
                    <span className="font-mono tabular-nums text-ink-muted">
                      {bandwidthKhz === 12.5 ? '3.0 kHz audio' : '4.4 kHz audio'}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-1 rounded-lg bg-panel p-1 border border-line/70">
                    <button
                      type="button"
                      onClick={() => onChangeBandwidth(12.5)}
                      className={`min-h-[36px] rounded-md font-mono text-xs cursor-pointer transition-colors ${
                        bandwidthKhz === 12.5
                          ? 'bg-ink text-panel font-medium'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      12.5 kHz (NFM)
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeBandwidth(25)}
                      className={`min-h-[36px] rounded-md font-mono text-xs cursor-pointer transition-colors ${
                        bandwidthKhz === 25
                          ? 'bg-ink text-panel font-medium'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      25 kHz (WFM)
                    </button>
                  </div>
                </div>

                {/* Digital Squelch Level 0–9 */}
                <div>
                  <div className="flex items-center justify-between text-xs mb-1.5">
                    <span className="font-semibold text-ink">Digital Squelch (SQL)</span>
                    <span className="font-mono tabular-nums text-ink-muted">
                      {squelchLevel === 0 ? '0 · Open' : `Level ${squelchLevel}`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={9}
                    step={1}
                    value={squelchLevel}
                    onChange={(e) => onChangeSquelch(Number(e.target.value))}
                    aria-label="Digital squelch level"
                    className="w-full h-1.5 rounded-full accent-signal cursor-pointer bg-panel-inset"
                  />
                  <p className="text-[11px] text-ink-muted mt-1">
                    Silences weak background noise below the squelch gate during live receive.
                  </p>
                </div>

                {/* Automatic Gain Control */}
                <label className="flex items-center justify-between gap-3 text-xs cursor-pointer pt-1">
                  <span>
                    <span className="font-semibold text-ink block">Automatic Gain Control (AGC)</span>
                    <span className="text-[11px] text-ink-muted">Levels quiet and loud voices</span>
                  </span>
                  <input
                    type="checkbox"
                    checked={agcEnabled}
                    onChange={(e) => onChangeAgc(e.target.checked)}
                    className="h-4 w-4 accent-signal rounded cursor-pointer shrink-0"
                  />
                </label>
              </div>

              {/* Clean DSP Signal Path Summary */}
              <div className="pt-3 border-t border-line/70 text-[11px] font-mono text-ink-muted leading-relaxed">
                Path: Mic 16k → Bandpass → De-emphasis → Soft Limiter →{' '}
                {agcEnabled ? 'AGC' : 'Linear'} → SQL {squelchLevel} → Speaker
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          {/* USB Serial SA818 / DRA818 RF Chip Controller */}
          <div className="rounded-2xl bg-chassis/60 border border-line/70 p-4 space-y-3">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2 font-display text-sm font-semibold text-ink">
                  <Usb className="h-4 w-4 text-signal shrink-0" />
                  <span>USB Radio Chip (SA818 / DRA818 / AT1846S)</span>
                </div>
                <p className="text-xs text-ink-muted mt-0.5">
                  Plug a UART transceiver module into USB to program its real frequency, CTCSS code,
                  squelch, and hardware RTS PTT directly from FieldTalk.
                </p>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {serialState.connected ? (
                  <>
                    <button
                      type="button"
                      onClick={onSyncSerial}
                      disabled={serialState.busy}
                      className="min-h-[40px] rounded-lg border border-line bg-panel px-3.5 text-xs font-medium text-ink hover:bg-panel-inset whitespace-nowrap cursor-pointer"
                    >
                      Sync {channel}
                    </button>
                    <button
                      type="button"
                      onClick={onDisconnectSerial}
                      className="min-h-[40px] rounded-lg bg-signal px-3.5 text-xs font-medium text-white hover:bg-signal-hover whitespace-nowrap cursor-pointer"
                    >
                      Disconnect
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    onClick={onConnectSerial}
                    disabled={serialState.busy || !serialState.supported}
                    className="min-h-[40px] rounded-lg bg-ink px-4 text-xs font-medium text-panel hover:bg-[#313634] disabled:opacity-45 whitespace-nowrap cursor-pointer"
                  >
                    {serialState.supported ? 'Connect USB radio' : 'Chrome/Edge required'}
                  </button>
                )}
              </div>
            </div>

            {serialState.error ? (
              <p className="text-xs text-signal">{serialState.error}</p>
            ) : null}

            {serialState.log.length > 0 ? (
              <div className="rounded-xl bg-lcd border border-[#28312d] p-3 font-mono text-[11px] text-lcd-text max-h-28 overflow-y-auto space-y-0.5">
                {serialState.log.map((line, i) => (
                  <div key={`${line}-${i}`} className="truncate text-lcd-muted">
                    {line}
                  </div>
                ))}
              </div>
            ) : null}
          </div>

          {/* Main Audio/VOX Gateway Activation Strip */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl bg-lcd lcd-grid border border-[#28312d] p-4 text-lcd-text">
            <div className="min-w-0">
              <div className="font-display text-sm font-semibold text-lcd-text">
                {gatewayMode ? stateLabel : 'Audio / VOX Bridge Standby'}
              </div>
              <div className="font-mono text-xs tabular-nums text-lcd-muted mt-0.5 truncate">
                {preset ? `${preset.id} · ${preset.frequency} MHz` : `Private ${channel}`}
                <span aria-hidden="true"> · </span>
                {ctcssCode > 0 ? `CTCSS ${ctcssCode} (${ctcssHz.toFixed(1)} Hz)` : 'CTCSS Off'}
              </div>
            </div>

            <button
              type="button"
              onClick={onToggleGateway}
              className={`min-h-[44px] rounded-xl px-5 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                gatewayMode
                  ? 'bg-signal text-white hover:bg-signal-hover'
                  : 'bg-lcd-text text-lcd hover:bg-white'
              }`}
            >
              {gatewayMode ? 'Stop Gateway Mode' : 'Start Gateway Mode'}
            </button>
          </div>

          {errorBanner ? (
            <div
              role="alert"
              className="rounded-xl border border-signal/30 bg-[#faeae4] px-4 py-2.5 text-xs text-[#8f290a]"
            >
              {errorBanner}
            </div>
          ) : null}

          {/* Live VOX Squelch Calibration & CTCSS Settings */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="rounded-2xl bg-chassis/60 border border-line/70 p-4 space-y-3">
              <div className="flex items-center justify-between text-xs gap-2">
                <span className="font-semibold text-ink">VOX Squelch Threshold</span>
                <span className="font-mono tabular-nums text-ink-muted whitespace-nowrap">
                  In {Math.round(voxInputLevel * 100)}% · Gate {Math.round(voxThreshold * 100)}%
                </span>
              </div>

              <div className="relative h-6 w-full overflow-hidden rounded-lg bg-lcd border border-[#28312d]">
                <div
                  className={`h-full transition-all duration-75 ${
                    voxState === 'triggered'
                      ? 'bg-signal'
                      : voxState === 'locked'
                        ? 'bg-lcd-amber/70'
                        : 'bg-lcd-text/80'
                  }`}
                  style={{ width: `${meterPct}%` }}
                />
                <div
                  className="absolute top-0 bottom-0 w-0.5 bg-lcd-amber"
                  style={{ left: `${thresholdPct}%` }}
                  aria-hidden="true"
                />
              </div>

              <input
                type="range"
                min={0.02}
                max={0.45}
                step={0.01}
                value={voxThreshold}
                onChange={(e) => onChangeThreshold(parseFloat(e.target.value))}
                aria-label="VOX squelch threshold"
                className="w-full h-1.5 rounded-full accent-signal cursor-pointer bg-panel-inset"
              />

              <p className="text-[11px] text-ink-muted">
                Set the amber marker just above background static so incoming walkie-talkie voices
                open the channel automatically.
              </p>
            </div>

            <div className="rounded-2xl bg-chassis/60 border border-line/70 p-4 space-y-3">
              <div>
                <label
                  htmlFor="gateway-ctcss"
                  className="block text-xs font-semibold text-ink mb-1.5"
                >
                  CTCSS Privacy Tone (PL Code)
                </label>
                <select
                  id="gateway-ctcss"
                  value={ctcssCode}
                  onChange={(e) => onChangeCtcss(Number(e.target.value))}
                  className="w-full min-h-[40px] rounded-lg border border-line bg-white px-3 font-mono text-xs text-ink focus:border-ink focus:outline-none"
                >
                  {CTCSS_TONES.map((t) => (
                    <option key={t.code} value={t.code}>
                      {t.code === 0
                        ? '0 · Off (Open squelch)'
                        : `${t.code} · ${t.freqHz.toFixed(1)} Hz`}
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-ink">Release Hang Time</span>
                <div className="flex gap-1 rounded-lg bg-panel p-1 border border-line/70">
                  {HANG_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onChangeHangMs(opt.value)}
                      className={`min-h-[32px] rounded-md px-2.5 font-mono text-[11px] tabular-nums cursor-pointer ${
                        voxHangMs === opt.value
                          ? 'bg-ink text-panel font-medium'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <label className="flex items-center justify-between gap-3 text-xs text-ink cursor-pointer pt-1">
                <span>VOX wake tone before outbound speech</span>
                <input
                  type="checkbox"
                  checked={voxWakeTone}
                  onChange={onToggleWakeTone}
                  className="h-4 w-4 accent-signal rounded cursor-pointer"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2 border-t border-line/70 text-xs text-ink-muted">
            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-ink">
                <Cable className="h-3.5 w-3.5" />
                <span>Wired Audio Cable (Best Quality)</span>
              </div>
              <p className="leading-relaxed">
                Connect a handheld radio via a TRRS/K1 cable or USB audio interface. Turn on{' '}
                <strong className="text-ink">VOX</strong> on the radio, volume ~50%, and turn off
                the radio&apos;s Roger Beep.
              </p>
            </div>

            <div className="space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-ink">
                <Radio className="h-3.5 w-3.5" />
                <span>Wireless Acoustic VOX (No Cable)</span>
              </div>
              <p className="leading-relaxed">
                Set one real walkie-talkie to <strong className="text-ink">{channel}</strong>
                {ctcssCode > 0 ? ` code ${ctcssCode}` : ''} with{' '}
                <strong className="text-ink">VOX On</strong> beside this device in a quiet room.
              </p>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
