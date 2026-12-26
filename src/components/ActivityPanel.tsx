import { Play, Square } from 'lucide-react';
import {
  PeerSnapshot,
  RangeOption,
  TransmissionSummary,
  formatDistance,
} from '../types/radio';
import { ProximityRadar } from './ProximityRadar';
import { InviteButton } from './InviteButton';

interface ActivityPanelProps {
  peers: PeerSnapshot[];
  history: TransmissionSummary[];
  rangeKm: RangeOption;
  isPrivate: boolean;
  hasLocation: boolean;
  channel: string;
  selfId: string;
  playingClipId: string | null;
  onPlayClip: (txId: string) => void;
}

function formatAgo(timestamp: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestamp) / 1000));
  if (diffSec < 60) return `${diffSec}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  return `${Math.floor(diffMin / 60)}h ago`;
}

function formatDuration(ms: number): string {
  const sec = Math.max(0.1, ms / 1000);
  return `${sec.toFixed(1)}s`;
}

export function ActivityPanel({
  peers,
  history,
  rangeKm,
  isPrivate,
  hasLocation,
  channel,
  selfId,
  playingClipId,
  onPlayClip,
}: ActivityPanelProps) {
  return (
    <div className="space-y-5">
      {/* Live Proximity Plot */}
      <ProximityRadar
        peers={peers}
        rangeKm={rangeKm}
        isPrivate={isPrivate}
        hasLocation={hasLocation}
        channel={channel}
      />

      {/* Connected Nearby Units */}
      <section className="rounded-2xl bg-panel border border-line p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="font-display text-sm font-semibold text-ink tracking-wide">
            Nearby Stations
          </h2>
          <span className="font-mono text-xs tabular-nums text-ink-muted">
            {peers.length} connected
          </span>
        </div>

        {peers.length === 0 ? (
          <div className="rounded-xl bg-chassis/60 border border-line/60 p-4 text-center">
            <p className="text-xs font-medium text-ink">
              Nobody else on {channel} right now
            </p>
            <p className="text-xs text-ink-muted mt-1 mb-3">
              Send this link to someone nearby, or open a second tab to test live audio.
            </p>
            <InviteButton channel={channel} isPrivate={isPrivate} label="Copy channel link" />
          </div>
        ) : (
          <ul className="divide-y divide-line/60">
            {peers.map((peer) => {
              const dist = formatDistance(peer.distanceKm, hasLocation);
              const meta = [
                dist,
                peer.cardinal && peer.cardinal !== 'Here' ? peer.cardinal : null,
                peer.area || null,
              ]
                .filter(Boolean)
                .join(' · ');

              return (
                <li
                  key={peer.id}
                  className="min-h-[50px] py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-xs font-semibold text-ink truncate">
                      {peer.callsign}
                      {peer.isGateway ? (
                        <span className="font-sans font-medium text-signal"> · RF Bridge</span>
                      ) : null}
                    </div>
                    <div className="text-xs text-ink-muted font-mono tabular-nums truncate">
                      {meta || (peer.inRange ? 'In range' : 'Out of range')}
                      {peer.isGateway && peer.ctcssCode > 0 ? ` · PL ${peer.ctcssCode}` : ''}
                    </div>
                  </div>

                  <span
                    className={`text-xs font-medium whitespace-nowrap shrink-0 ${
                      peer.status === 'transmitting'
                        ? 'text-signal'
                        : peer.inRange
                          ? 'text-ink'
                          : 'text-ink-muted'
                    }`}
                  >
                    {peer.status === 'transmitting'
                      ? 'Talking'
                      : peer.inRange
                        ? 'Ready'
                        : 'Outside range'}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {/* Recent Transmissions Replay Log */}
      <section className="rounded-2xl bg-panel border border-line p-4 sm:p-5">
        <div className="flex items-center justify-between gap-2 mb-3">
          <h2 className="font-display text-sm font-semibold text-ink tracking-wide">
            Recent Calls
          </h2>
          <span className="font-mono text-xs tabular-nums text-ink-muted">
            {history.length} saved
          </span>
        </div>

        {history.length === 0 ? (
          <p className="text-xs text-ink-muted py-2">
            Voice transmissions on {channel} appear here for quick replay.
          </p>
        ) : (
          <ul className="divide-y divide-line/60">
            {history.map((item) => {
              const isPlaying = playingClipId === item.txId;
              const isSelf = item.senderId === selfId;
              return (
                <li
                  key={item.txId}
                  className="min-h-[52px] py-2.5 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5 font-mono text-xs font-medium text-ink truncate">
                      <span>{item.callsign}</span>
                      {item.fromGateway ? (
                        <span className="text-signal font-sans">· RF</span>
                      ) : null}
                      {isSelf ? <span className="text-ink-muted font-sans">(you)</span> : null}
                    </div>
                    <div className="text-[11px] font-mono tabular-nums text-ink-muted mt-0.5 truncate">
                      {formatDuration(item.durationMs)}
                      <span aria-hidden="true"> · </span>
                      {formatAgo(item.createdAt)}
                      {item.distanceKm !== null && !isSelf ? (
                        <>
                          <span aria-hidden="true"> · </span>
                          {formatDistance(item.distanceKm, hasLocation)}
                        </>
                      ) : null}
                    </div>
                  </div>

                  {item.hasAudio ? (
                    <button
                      type="button"
                      onClick={() => onPlayClip(item.txId)}
                      className={`min-h-[38px] inline-flex items-center gap-1.5 rounded-lg px-3 text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        isPlaying
                          ? 'bg-signal text-white'
                          : 'bg-chassis text-ink border border-line hover:bg-panel-inset'
                      }`}
                      aria-label={isPlaying ? 'Stop replay' : `Play message from ${item.callsign}`}
                    >
                      {isPlaying ? (
                        <>
                          <Square className="h-3 w-3 fill-current" />
                          <span>Stop</span>
                        </>
                      ) : (
                        <>
                          <Play className="h-3 w-3 fill-current" />
                          <span>Play</span>
                        </>
                      )}
                    </button>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
