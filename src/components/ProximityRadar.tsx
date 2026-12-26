import { PeerSnapshot, RangeOption } from '../types/radio';

interface ProximityRadarProps {
  peers: PeerSnapshot[];
  rangeKm: RangeOption;
  isPrivate: boolean;
  hasLocation: boolean;
  channel: string;
}

export function ProximityRadar({
  peers,
  rangeKm,
  isPrivate,
  hasLocation,
  channel,
}: ProximityRadarProps) {
  const size = 240;
  const center = size / 2;
  const maxR = 96;

  const ringLabels =
    isPrivate || rangeKm === 0
      ? ['Close', 'Mid', 'Wide']
      : [`${Math.round(rangeKm / 3)} km`, `${Math.round((rangeKm * 2) / 3)} km`, `${rangeKm} km`];

  const plotted = peers.map((peer, idx) => {
    let radius = 64;
    let angleRad = ((idx * 137.5) % 360) * (Math.PI / 180) - Math.PI / 2;

    if (peer.bearingDeg !== null) {
      angleRad = ((peer.bearingDeg - 90) * Math.PI) / 180;
    }

    if (peer.distanceKm !== null) {
      if (peer.distanceKm === 0) {
        radius = 18;
      } else if (rangeKm > 0 && !isPrivate) {
        radius = Math.max(18, Math.min(maxR, (peer.distanceKm / rangeKm) * maxR));
      } else {
        // Log scale for Global mode so 1 km, 25 km, 200 km, and 2000 km all stay readable
        const scaled = Math.log10(peer.distanceKm + 1) / Math.log10(4000);
        radius = Math.max(20, Math.min(maxR, scaled * maxR));
      }
    } else {
      radius = 44 + (idx % 3) * 20;
    }

    return {
      peer,
      x: center + Math.cos(angleRad) * radius,
      y: center + Math.sin(angleRad) * radius,
    };
  });

  return (
    <div className="rounded-2xl bg-lcd lcd-grid border border-[#28312d] p-4">
      <div className="flex items-center justify-between text-xs text-lcd-muted mb-2">
        <span className="font-display font-semibold tracking-wide text-lcd-text">
          {isPrivate ? 'Private Plot' : hasLocation ? 'Area Plot' : 'Global Plot'}
        </span>
        <span className="font-mono tabular-nums">
          {isPrivate ? channel : rangeKm === 0 ? 'All distances' : `0–${rangeKm} km`}
        </span>
      </div>

      <div className="flex items-center justify-center">
        <svg
          viewBox={`0 0 ${size} ${size}`}
          className="w-full max-w-[236px] aspect-square overflow-visible"
          role="img"
          aria-label={`Radar plot showing ${peers.length} connected stations on ${channel}`}
        >
          {/* Concentric range rings */}
          {[maxR / 3, (maxR * 2) / 3, maxR].map((r, i) => (
            <circle
              key={r}
              cx={center}
              cy={center}
              r={r}
              fill="none"
              stroke={i === 2 ? 'rgba(230,236,232,0.2)' : 'rgba(230,236,232,0.1)'}
              strokeWidth="1"
              strokeDasharray={i === 2 ? undefined : '3 4'}
            />
          ))}

          {/* Crosshair axes */}
          <line
            x1={center}
            y1={center - maxR}
            x2={center}
            y2={center + maxR}
            stroke="rgba(230,236,232,0.09)"
            strokeWidth="1"
          />
          <line
            x1={center - maxR}
            y1={center}
            x2={center + maxR}
            y2={center}
            stroke="rgba(230,236,232,0.09)"
            strokeWidth="1"
          />

          {/* Cardinal markers */}
          <text x={center} y={14} textAnchor="middle" fill="#8a9790" fontSize="10" fontFamily="JetBrains Mono, monospace">N</text>
          <text x={center} y={size - 6} textAnchor="middle" fill="#8a9790" fontSize="10" fontFamily="JetBrains Mono, monospace">S</text>
          <text x={size - 10} y={center + 4} textAnchor="middle" fill="#8a9790" fontSize="10" fontFamily="JetBrains Mono, monospace">E</text>
          <text x={10} y={center + 4} textAnchor="middle" fill="#8a9790" fontSize="10" fontFamily="JetBrains Mono, monospace">W</text>

          {/* Outer ring label */}
          <text
            x={center + 4}
            y={center - maxR + 11}
            fill="rgba(230,236,232,0.45)"
            fontSize="8.5"
            fontFamily="JetBrains Mono, monospace"
          >
            {ringLabels[2]}
          </text>

          {/* Self marker */}
          <circle cx={center} cy={center} r="4.5" fill="#e6ece8" />
          <circle cx={center} cy={center} r="9" fill="none" stroke="rgba(230,236,232,0.35)" strokeWidth="1" />

          {/* Connected peers */}
          {plotted.map(({ peer, x, y }) => {
            const isTalking = peer.status === 'transmitting';
            const fill = isTalking ? '#f97316' : peer.inRange ? '#f59e0b' : '#58635e';
            return (
              <g key={peer.id}>
                {isTalking && (
                  <circle cx={x} cy={y} r="10" fill="none" stroke="#f97316" strokeWidth="1.5" opacity="0.8" />
                )}
                <circle cx={x} cy={y} r={isTalking ? 5 : 4} fill={fill} />
                <text
                  x={x}
                  y={y - 9}
                  textAnchor="middle"
                  fill={isTalking ? '#fdba74' : peer.inRange ? '#e6ece8' : '#8a9790'}
                  fontSize="9"
                  fontFamily="JetBrains Mono, monospace"
                >
                  {peer.callsign.slice(0, 10)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>

      <div className="mt-2 flex items-center justify-between text-[11px] text-lcd-muted border-t border-[#252e2a] pt-2.5">
        <span>You are centered</span>
        <span className="font-mono tabular-nums">
          {peers.length === 0 ? 'No other units' : `${peers.filter((p) => p.inRange).length} in range`}
        </span>
      </div>
    </div>
  );
}
