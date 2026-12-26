import { useEffect, useState } from 'react';
import { Lock, MapPin, Navigation } from 'lucide-react';
import {
  CTCSS_TONES,
  ChannelOccupancy,
  PRESET_CHANNELS,
  RangeOption,
  sanitizeChannelCode,
} from '../types/radio';
import { LocationState } from '../lib/useWalkieTalkie';

interface ChannelPanelProps {
  channel: string;
  isPrivate: boolean;
  occupancy: ChannelOccupancy[];
  rangeKm: RangeOption;
  area: string;
  ctcssCode: number;
  locationState: LocationState;
  locationError: string | null;
  hasLocation: boolean;
  onSelectPreset: (channelId: string) => void;
  onJoinPrivate: (code: string) => boolean;
  onChangeRange: (range: RangeOption) => void;
  onSaveArea: (area: string) => void;
  onChangeCtcss: (code: number) => void;
  onEnableLocation: () => void;
  onDisableLocation: () => void;
}

const RANGE_OPTIONS: { value: RangeOption; label: string }[] = [
  { value: 5, label: '5 km' },
  { value: 25, label: '25 km' },
  { value: 100, label: '100 km' },
  { value: 0, label: 'Global' },
];

export function ChannelPanel({
  channel,
  isPrivate,
  occupancy,
  rangeKm,
  area,
  ctcssCode,
  locationState,
  locationError,
  hasLocation,
  onSelectPreset,
  onJoinPrivate,
  onChangeRange,
  onSaveArea,
  onChangeCtcss,
  onEnableLocation,
  onDisableLocation,
}: ChannelPanelProps) {
  const [privateInput, setPrivateInput] = useState(isPrivate ? channel : '');
  const [areaInput, setAreaInput] = useState(area);

  useEffect(() => {
    if (isPrivate) setPrivateInput(channel);
  }, [channel, isPrivate]);

  useEffect(() => {
    setAreaInput(area);
  }, [area]);

  const occupancyMap = new Map(occupancy.map((o) => [o.channel, o]));

  const handlePrivateSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = sanitizeChannelCode(privateInput);
    if (cleaned.length >= 2) {
      const ok = onJoinPrivate(cleaned);
      if (ok) setPrivateInput(cleaned);
    }
  };

  const handleAreaBlur = () => {
    if (areaInput.trim() !== area) {
      onSaveArea(areaInput.trim());
    }
  };

  const handleAreaSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveArea(areaInput.trim());
  };

  return (
    <div className="space-y-5">
      {/* Proximity & Area */}
      <section className="rounded-2xl bg-panel border border-line p-4 sm:p-5">
        <div className="flex items-center justify-between gap-3 mb-3">
          <h2 className="font-display text-sm font-semibold text-ink tracking-wide">
            Area Range
          </h2>
          {hasLocation ? (
            <button
              type="button"
              onClick={onDisableLocation}
              className="text-xs font-medium text-ink-muted hover:text-ink underline underline-offset-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              Clear GPS
            </button>
          ) : null}
        </div>

        {!hasLocation ? (
          <button
            type="button"
            onClick={onEnableLocation}
            disabled={locationState === 'locating'}
            className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 rounded-xl border border-line bg-chassis/70 px-4 py-2 text-xs font-medium text-ink transition-colors hover:bg-panel-inset disabled:opacity-60 cursor-pointer"
          >
            <Navigation className="h-3.5 w-3.5 shrink-0" />
            <span>{locationState === 'locating' ? 'Locating area...' : 'Use approximate location'}</span>
          </button>
        ) : (
          <div className="flex items-center gap-2 text-xs text-ink-muted rounded-xl bg-chassis/70 px-3 py-2.5 border border-line/70">
            <MapPin className="h-3.5 w-3.5 text-signal shrink-0" />
            <span>Location rounded to ~1 km grid for privacy</span>
          </div>
        )}

        {locationError ? (
          <p className="mt-2 text-xs text-signal">{locationError}</p>
        ) : null}

        <div className="mt-3 grid grid-cols-4 gap-1 rounded-xl bg-chassis p-1 border border-line/60">
          {RANGE_OPTIONS.map((opt) => {
            const active = rangeKm === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                onClick={() => onChangeRange(opt.value)}
                disabled={isPrivate}
                className={`min-h-[38px] rounded-lg px-2 text-xs font-medium font-mono tabular-nums transition-colors whitespace-nowrap cursor-pointer disabled:opacity-40 ${
                  active && !isPrivate
                    ? 'bg-ink text-panel'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            );
          })}
        </div>

        {isPrivate ? (
          <p className="mt-2 text-xs text-ink-muted">
            Private channels connect everyone using this code, regardless of range.
          </p>
        ) : (
          <form onSubmit={handleAreaSubmit} className="mt-3">
            <label htmlFor="area-input" className="block text-xs text-ink-muted mb-1.5">
              City or ZIP (optional fallback without GPS)
            </label>
            <div className="flex gap-2">
              <input
                id="area-input"
                type="text"
                value={areaInput}
                onChange={(e) => setAreaInput(e.target.value)}
                onBlur={handleAreaBlur}
                placeholder="e.g. Seattle or 98101"
                maxLength={32}
                className="min-h-[40px] flex-1 min-w-0 rounded-lg border border-line bg-white px-3 text-xs text-ink placeholder:text-ink-muted/60 focus:border-ink focus:outline-none"
              />
              <button
                type="submit"
                className="min-h-[40px] rounded-lg border border-line bg-chassis px-3 text-xs font-medium text-ink hover:bg-panel-inset whitespace-nowrap shrink-0 cursor-pointer"
              >
                Set
              </button>
            </div>
          </form>
        )}
      </section>

      {/* Preset FRS/GMRS 22 Channels */}
      <section className="rounded-2xl bg-panel border border-line p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="font-display text-sm font-semibold text-ink tracking-wide">
            FRS/GMRS Channels
          </h2>
          <span className="font-mono text-[11px] tabular-nums text-ink-muted">1–22</span>
        </div>

        <div className="max-h-[296px] overflow-y-auto pr-1 divide-y divide-line/60">
          {PRESET_CHANNELS.map((ch) => {
            const active = !isPrivate && channel === ch.id;
            const entry = occupancyMap.get(ch.id);
            const count = entry?.count ?? 0;
            const gateways = entry?.gateways ?? 0;
            return (
              <button
                key={ch.id}
                type="button"
                onClick={() => onSelectPreset(ch.id)}
                className={`w-full min-h-[46px] flex items-center justify-between gap-2 py-2 px-2 rounded-xl text-left transition-colors cursor-pointer ${
                  active ? 'bg-chassis' : 'hover:bg-chassis/60'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span
                      className={`font-display text-sm font-semibold whitespace-nowrap ${
                        active ? 'text-signal' : 'text-ink'
                      }`}
                    >
                      {ch.id}
                    </span>
                    <span className="font-mono text-[11px] tabular-nums text-ink-muted">
                      {ch.frequency}
                    </span>
                  </div>
                  <p className="text-[11px] text-ink-muted truncate">
                    {ch.purpose}
                    {gateways > 0 ? ' · RF Bridge' : ''}
                  </p>
                </div>

                <span
                  className={`font-mono text-[11px] tabular-nums whitespace-nowrap shrink-0 ${
                    gateways > 0
                      ? 'text-signal font-semibold'
                      : count > 0
                        ? 'text-ink font-semibold'
                        : 'text-ink-muted/70'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        <div className="mt-3 pt-3 border-t border-line/60">
          <label htmlFor="channel-ctcss" className="block text-xs text-ink-muted mb-1.5">
            Privacy code (CTCSS) for bridged radios
          </label>
          <select
            id="channel-ctcss"
            value={ctcssCode}
            onChange={(e) => onChangeCtcss(Number(e.target.value))}
            className="w-full min-h-[38px] rounded-lg border border-line bg-white px-2.5 font-mono text-xs text-ink focus:border-ink focus:outline-none"
          >
            {CTCSS_TONES.map((t) => (
              <option key={t.code} value={t.code}>
                {t.code === 0 ? 'Off' : `Code ${t.code} · ${t.freqHz.toFixed(1)} Hz`}
              </option>
            ))}
          </select>
        </div>
      </section>

      {/* Private Frequency Code */}
      <section className="rounded-2xl bg-panel border border-line p-4 sm:p-5">
        <div className="flex items-center gap-2 mb-2">
          <Lock className="h-3.5 w-3.5 text-ink-muted" />
          <h2 className="font-display text-sm font-semibold text-ink tracking-wide">
            Private Channel Code
          </h2>
        </div>
        <p className="text-xs text-ink-muted mb-3">
          Enter any shared word or number to talk with just your group.
        </p>

        <form onSubmit={handlePrivateSubmit} className="flex gap-2">
          <input
            type="text"
            value={privateInput}
            onChange={(e) => setPrivateInput(e.target.value.toUpperCase())}
            placeholder="e.g. CREW-42"
            maxLength={16}
            aria-label="Private channel code"
            className="min-h-[42px] flex-1 min-w-0 rounded-lg border border-line bg-white px-3 font-mono text-xs uppercase text-ink placeholder:text-ink-muted/60 focus:border-ink focus:outline-none"
          />
          <button
            type="submit"
            className="min-h-[42px] rounded-lg bg-ink px-4 text-xs font-medium text-panel hover:bg-[#313634] whitespace-nowrap shrink-0 cursor-pointer"
          >
            Join
          </button>
        </form>
      </section>
    </div>
  );
}
