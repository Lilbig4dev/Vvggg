export type RangeOption = 5 | 25 | 100 | 0; // 0 = Global (any distance)

export type ChannelCategory = 'public' | 'private';

export interface PresetChannel {
  id: string;
  label: string;
  frequency: string;
  purpose: string;
  band: 'FRS/GMRS' | 'FRS';
}

export const PRESET_CHANNELS: PresetChannel[] = [
  { id: 'CH-01', label: 'Channel 1', frequency: '462.5625', purpose: 'Open calling', band: 'FRS/GMRS' },
  { id: 'CH-02', label: 'Channel 2', frequency: '462.5875', purpose: 'Road & commute', band: 'FRS/GMRS' },
  { id: 'CH-03', label: 'Channel 3', frequency: '462.6125', purpose: 'Trail & outdoor', band: 'FRS/GMRS' },
  { id: 'CH-04', label: 'Channel 4', frequency: '462.6375', purpose: 'Events & meetups', band: 'FRS/GMRS' },
  { id: 'CH-05', label: 'Channel 5', frequency: '462.6625', purpose: 'Makers & crew', band: 'FRS/GMRS' },
  { id: 'CH-06', label: 'Channel 6', frequency: '462.6875', purpose: 'Weather & alerts', band: 'FRS/GMRS' },
  { id: 'CH-07', label: 'Channel 7', frequency: '462.7125', purpose: 'General local', band: 'FRS/GMRS' },
  { id: 'CH-08', label: 'Channel 8', frequency: '467.5625', purpose: 'Low-power local', band: 'FRS' },
  { id: 'CH-09', label: 'Channel 9', frequency: '467.5875', purpose: 'Low-power local', band: 'FRS' },
  { id: 'CH-10', label: 'Channel 10', frequency: '467.6125', purpose: 'Low-power local', band: 'FRS' },
  { id: 'CH-11', label: 'Channel 11', frequency: '467.6375', purpose: 'Low-power local', band: 'FRS' },
  { id: 'CH-12', label: 'Channel 12', frequency: '467.6625', purpose: 'Low-power local', band: 'FRS' },
  { id: 'CH-13', label: 'Channel 13', frequency: '467.6875', purpose: 'Low-power local', band: 'FRS' },
  { id: 'CH-14', label: 'Channel 14', frequency: '467.7125', purpose: 'Low-power local', band: 'FRS' },
  { id: 'CH-15', label: 'Channel 15', frequency: '462.5500', purpose: 'High-power simplex', band: 'FRS/GMRS' },
  { id: 'CH-16', label: 'Channel 16', frequency: '462.5750', purpose: 'High-power simplex', band: 'FRS/GMRS' },
  { id: 'CH-17', label: 'Channel 17', frequency: '462.6000', purpose: 'High-power simplex', band: 'FRS/GMRS' },
  { id: 'CH-18', label: 'Channel 18', frequency: '462.6250', purpose: 'High-power simplex', band: 'FRS/GMRS' },
  { id: 'CH-19', label: 'Channel 19', frequency: '462.6500', purpose: 'High-power simplex', band: 'FRS/GMRS' },
  { id: 'CH-20', label: 'Channel 20', frequency: '462.6750', purpose: 'Travel / overland', band: 'FRS/GMRS' },
  { id: 'CH-21', label: 'Channel 21', frequency: '462.7000', purpose: 'High-power simplex', band: 'FRS/GMRS' },
  { id: 'CH-22', label: 'Channel 22', frequency: '462.7250', purpose: 'High-power simplex', band: 'FRS/GMRS' },
];

export interface CtcssTone {
  code: number;
  freqHz: number;
}

// Standard 38 EIA/TIA CTCSS sub-audible privacy tones used on consumer FRS/GMRS radios
export const CTCSS_TONES: CtcssTone[] = [
  { code: 0, freqHz: 0 },
  { code: 1, freqHz: 67.0 },
  { code: 2, freqHz: 71.9 },
  { code: 3, freqHz: 74.4 },
  { code: 4, freqHz: 77.0 },
  { code: 5, freqHz: 79.7 },
  { code: 6, freqHz: 82.5 },
  { code: 7, freqHz: 85.4 },
  { code: 8, freqHz: 88.5 },
  { code: 9, freqHz: 91.5 },
  { code: 10, freqHz: 94.8 },
  { code: 11, freqHz: 97.4 },
  { code: 12, freqHz: 100.0 },
  { code: 13, freqHz: 103.5 },
  { code: 14, freqHz: 107.2 },
  { code: 15, freqHz: 110.9 },
  { code: 16, freqHz: 114.8 },
  { code: 17, freqHz: 118.8 },
  { code: 18, freqHz: 123.0 },
  { code: 19, freqHz: 127.3 },
  { code: 20, freqHz: 131.8 },
  { code: 21, freqHz: 136.5 },
  { code: 22, freqHz: 141.3 },
  { code: 23, freqHz: 146.2 },
  { code: 24, freqHz: 151.4 },
  { code: 25, freqHz: 156.7 },
  { code: 26, freqHz: 162.2 },
  { code: 27, freqHz: 167.9 },
  { code: 28, freqHz: 173.8 },
  { code: 29, freqHz: 179.9 },
  { code: 30, freqHz: 186.2 },
  { code: 31, freqHz: 192.8 },
  { code: 32, freqHz: 203.5 },
  { code: 33, freqHz: 210.7 },
  { code: 34, freqHz: 218.1 },
  { code: 35, freqHz: 225.7 },
  { code: 36, freqHz: 233.6 },
  { code: 37, freqHz: 241.8 },
  { code: 38, freqHz: 250.3 },
];

export function getCtcssFreq(code: number): number {
  const match = CTCSS_TONES.find((t) => t.code === code);
  return match ? match.freqHz : 0;
}

export const SAMPLE_RATE = 16000;
export const AUDIO_HEADER_BYTES = 8;
export const MAX_TX_DURATION_MS = 30000;

export interface PeerSnapshot {
  id: string;
  callsign: string;
  channel: string;
  isPrivate: boolean;
  area: string;
  hasLocation: boolean;
  distanceKm: number | null;
  bearingDeg: number | null;
  cardinal: string | null;
  status: 'idle' | 'transmitting';
  inRange: boolean;
  isGateway: boolean;
  ctcssCode: number;
}

export interface TransmissionSummary {
  txId: string;
  txSeq: number;
  senderId: string;
  callsign: string;
  channel: string;
  area: string;
  distanceKm: number | null;
  durationMs: number;
  createdAt: number;
  peakLevel: number;
  hasAudio: boolean;
  fromGateway?: boolean;
}

export interface ActiveTransmission {
  txId: string;
  txSeq: number;
  senderId: string;
  callsign: string;
  channel: string;
  area: string;
  distanceKm: number | null;
  startedAt: number;
  fromGateway?: boolean;
}

export interface ClientProfileUpdate {
  callsign: string;
  channel: string;
  isPrivate: boolean;
  rangeKm: RangeOption;
  area: string;
  lat: number | null;
  lon: number | null;
  isGateway?: boolean;
  ctcssCode?: number;
}

export interface ChannelOccupancy {
  channel: string;
  count: number;
  gateways: number;
}

export type ServerMessage =
  | {
      type: 'welcome';
      selfId: string;
      channel: string;
      isPrivate: boolean;
      peers: PeerSnapshot[];
      activeTx: ActiveTransmission | null;
      history: TransmissionSummary[];
      occupancy: ChannelOccupancy[];
      onlineTotal: number;
    }
  | {
      type: 'presence:sync';
      channel: string;
      peers: PeerSnapshot[];
      occupancy: ChannelOccupancy[];
      onlineTotal: number;
    }
  | {
      type: 'tx:start';
      tx: ActiveTransmission;
    }
  | {
      type: 'tx:granted';
      txId: string;
      txSeq: number;
      maxDurationMs: number;
    }
  | {
      type: 'tx:busy';
      byCallsign: string;
      txId: string;
    }
  | {
      type: 'tx:end';
      summary: TransmissionSummary;
    }
  | {
      type: 'tx:error';
      message: string;
    }
  | {
      type: 'pong';
      serverTime: number;
    };

export type ClientMessage =
  | {
      type: 'profile:update';
      profile: ClientProfileUpdate;
    }
  | {
      type: 'tx:start';
      requestId: string;
    }
  | {
      type: 'tx:end';
      txId: string;
      peakLevel?: number;
    }
  | {
      type: 'tx:cancel';
      txId: string;
    }
  | {
      type: 'ping';
      clientTime: number;
    };

export function formatDistance(distanceKm: number | null, hasLocation: boolean): string {
  if (distanceKm !== null) {
    if (distanceKm < 1.2) return '< 1 km';
    if (distanceKm < 10) return `${distanceKm.toFixed(1)} km`;
    return `${Math.round(distanceKm)} km`;
  }
  return hasLocation ? 'Area' : 'Global';
}

export function sanitizeChannelCode(raw: string): string {
  const cleaned = raw
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 16);
  return cleaned;
}

export function sanitizeCallsign(raw: string): string {
  return raw
    .replace(/[\x00-\x1F\x7F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 20);
}

export function sanitizeArea(raw: string): string {
  return raw
    .replace(/[\x00-\x1F\x7F]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 32);
}

export function buildAudioPacket(txSeq: number, pcmInt16: Int16Array): ArrayBuffer {
  const byteLength = AUDIO_HEADER_BYTES + pcmInt16.byteLength;
  const buffer = new ArrayBuffer(byteLength);
  const view = new DataView(buffer);
  view.setUint8(0, 1); // protocol version
  view.setUint8(1, 0); // flags (reserved)
  view.setUint16(2, 0, true); // reserved
  view.setUint32(4, txSeq >>> 0, true);
  new Uint8Array(buffer, AUDIO_HEADER_BYTES).set(
    new Uint8Array(pcmInt16.buffer, pcmInt16.byteOffset, pcmInt16.byteLength)
  );
  return buffer;
}

export function parseAudioPacketHeader(data: ArrayBuffer | Uint8Array): {
  txSeq: number;
  pcmBytes: Uint8Array;
} | null {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.byteLength <= AUDIO_HEADER_BYTES) return null;
  if ((bytes.byteLength - AUDIO_HEADER_BYTES) % 2 !== 0) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (view.getUint8(0) !== 1) return null;
  const txSeq = view.getUint32(4, true);
  return {
    txSeq,
    pcmBytes: bytes.subarray(AUDIO_HEADER_BYTES),
  };
}
