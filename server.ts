import crypto from 'crypto';
import express from 'express';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocket, WebSocketServer } from 'ws';
import { createServer as createViteServer } from 'vite';
import {
  AUDIO_HEADER_BYTES,
  ActiveTransmission,
  ChannelOccupancy,
  ClientMessage,
  MAX_TX_DURATION_MS,
  PRESET_CHANNELS,
  PeerSnapshot,
  RangeOption,
  SAMPLE_RATE,
  ServerMessage,
  TransmissionSummary,
  sanitizeArea,
  sanitizeCallsign,
  sanitizeChannelCode,
} from './src/types/radio.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

const MAX_CLIENTS = 500;
const MAX_PCM_BYTES_PER_CLIP = SAMPLE_RATE * 2 * (MAX_TX_DURATION_MS / 1000); // 960 KB
const MAX_CLIPS_PER_CHANNEL = 12;
const MAX_STORED_CLIPS_GLOBAL = 80;
const MAX_WS_PAYLOAD_BYTES = 65536;
const MIN_DURATION_FOR_REPLAY_MS = 220;

const VALID_RANGES = new Set<number>([0, 5, 25, 100]);
const VALID_CLIP_ID = /^[a-zA-Z0-9_-]{8,40}$/;

interface ClientState {
  id: string;
  ws: WebSocket;
  isAlive: boolean;
  callsign: string;
  channel: string;
  isPrivate: boolean;
  rangeKm: RangeOption;
  area: string;
  lat: number | null;
  lon: number | null;
  isGateway: boolean;
  ctcssCode: number;
  activeTxId: string | null;
  msgWindowStart: number;
  msgCount: number;
  lastAudioAt: number;
}

interface ActiveTxRecord {
  txId: string;
  txSeq: number;
  senderId: string;
  callsign: string;
  channel: string;
  isPrivate: boolean;
  area: string;
  lat: number | null;
  lon: number | null;
  fromGateway: boolean;
  startedAt: number;
  chunks: Buffer[];
  totalBytes: number;
  timeout: NodeJS.Timeout;
  peakLevel: number;
}

interface StoredClip {
  summary: TransmissionSummary;
  isPrivate: boolean;
  lat: number | null;
  lon: number | null;
  wav: Buffer;
}

const clients = new Map<string, ClientState>();
const activeByTxId = new Map<string, ActiveTxRecord>();
const activeBySeq = new Map<number, ActiveTxRecord>();
const channelHistory = new Map<string, TransmissionSummary[]>();
const storedClips = new Map<string, StoredClip>();
const storedClipOrder: string[] = [];

let txSequenceCounter = 1;

function randomCallsign(): string {
  const num = crypto.randomInt(100, 999);
  return `UNIT-${num}`;
}

function roundCoord(value: unknown): number | null {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return Math.round(value * 100) / 100;
}

function normalizeLatLon(latRaw: unknown, lonRaw: unknown): { lat: number | null; lon: number | null } {
  const lat = roundCoord(latRaw);
  const lon = roundCoord(lonRaw);
  if (lat === null || lon === null) return { lat: null, lon: null };
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return { lat: null, lon: null };
  return { lat, lon };
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 10) / 10;
}

function computeBearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const phi1 = (lat1 * Math.PI) / 180;
  const phi2 = (lat2 * Math.PI) / 180;
  const deltaLon = ((lon2 - lon1) * Math.PI) / 180;
  const y = Math.sin(deltaLon) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(deltaLon);
  const theta = (Math.atan2(y, x) * 180) / Math.PI;
  return (Math.round(theta) + 360) % 360;
}

function bearingToCardinal(deg: number): string {
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8];
}

function computeSpatial(
  viewer: { lat: number | null; lon: number | null },
  other: { lat: number | null; lon: number | null }
): { distanceKm: number | null; bearingDeg: number | null; cardinal: string | null } {
  if (viewer.lat === null || viewer.lon === null || other.lat === null || other.lon === null) {
    return { distanceKm: null, bearingDeg: null, cardinal: null };
  }
  const distanceKm = haversineKm(viewer.lat, viewer.lon, other.lat, other.lon);
  if (distanceKm < 0.2) {
    return { distanceKm: 0, bearingDeg: null, cardinal: 'Here' };
  }
  const bearingDeg = computeBearingDeg(viewer.lat, viewer.lon, other.lat, other.lon);
  return { distanceKm, bearingDeg, cardinal: bearingToCardinal(bearingDeg) };
}

function canReach(
  listener: {
    channel: string;
    isPrivate: boolean;
    rangeKm: RangeOption;
    area: string;
    lat: number | null;
    lon: number | null;
  },
  speaker: {
    channel: string;
    isPrivate: boolean;
    area: string;
    lat: number | null;
    lon: number | null;
  }
): boolean {
  if (listener.channel !== speaker.channel || listener.isPrivate !== speaker.isPrivate) {
    return false;
  }
  // Private custom channels connect everyone holding the code regardless of range.
  if (listener.isPrivate) {
    return true;
  }
  // Global mode receives all stations on this public frequency.
  if (listener.rangeKm === 0) {
    return true;
  }
  // If both have shared approximate GPS coordinates, apply Haversine range radius.
  if (
    listener.lat !== null &&
    listener.lon !== null &&
    speaker.lat !== null &&
    speaker.lon !== null
  ) {
    return haversineKm(listener.lat, listener.lon, speaker.lat, speaker.lon) <= listener.rangeKm;
  }
  // Otherwise fall back to matching manual Area / City / ZIP label (case-insensitive).
  if (listener.area && speaker.area) {
    return listener.area.toLowerCase() === speaker.area.toLowerCase();
  }
  return false;
}

function roomKey(channel: string, isPrivate: boolean): string {
  return `${isPrivate ? 'P' : 'O'}:${channel}`;
}

function sendJson(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function buildOccupancy(): ChannelOccupancy[] {
  const counts = new Map<string, { count: number; gateways: number }>();
  for (const ch of PRESET_CHANNELS) {
    counts.set(ch.id, { count: 0, gateways: 0 });
  }
  for (const c of clients.values()) {
    if (!c.isPrivate) {
      const entry = counts.get(c.channel) ?? { count: 0, gateways: 0 };
      entry.count += 1;
      if (c.isGateway) entry.gateways += 1;
      counts.set(c.channel, entry);
    }
  }
  return Array.from(counts.entries()).map(([channel, entry]) => ({
    channel,
    count: entry.count,
    gateways: entry.gateways,
  }));
}

function buildPeersFor(viewer: ClientState): PeerSnapshot[] {
  const peers: PeerSnapshot[] = [];
  for (const other of clients.values()) {
    if (other.id === viewer.id) continue;
    if (other.channel !== viewer.channel || other.isPrivate !== viewer.isPrivate) continue;
    const spatial = computeSpatial(viewer, other);
    peers.push({
      id: other.id,
      callsign: other.callsign,
      channel: other.channel,
      isPrivate: other.isPrivate,
      area: other.area,
      hasLocation: other.lat !== null && other.lon !== null,
      distanceKm: spatial.distanceKm,
      bearingDeg: spatial.bearingDeg,
      cardinal: spatial.cardinal,
      status: other.activeTxId ? 'transmitting' : 'idle',
      inRange: canReach(viewer, other),
      isGateway: other.isGateway,
      ctcssCode: other.ctcssCode,
    });
  }
  peers.sort((a, b) => {
    if (a.status !== b.status) return a.status === 'transmitting' ? -1 : 1;
    if (a.isGateway !== b.isGateway) return a.isGateway ? -1 : 1;
    if (a.inRange !== b.inRange) return a.inRange ? -1 : 1;
    if (a.distanceKm !== null && b.distanceKm !== null) return a.distanceKm - b.distanceKm;
    return a.callsign.localeCompare(b.callsign);
  });
  return peers;
}

function broadcastPresence(keys?: Set<string>): void {
  const occupancy = buildOccupancy();
  const onlineTotal = clients.size;
  for (const c of clients.values()) {
    if (keys && !keys.has(roomKey(c.channel, c.isPrivate))) continue;
    sendJson(c.ws, {
      type: 'presence:sync',
      channel: c.channel,
      peers: buildPeersFor(c),
      occupancy,
      onlineTotal,
    });
  }
}

function findActiveConflict(speaker: ClientState): ActiveTxRecord | null {
  for (const rec of activeByTxId.values()) {
    if (rec.senderId === speaker.id) continue;
    if (rec.isPrivate !== speaker.isPrivate || rec.channel !== speaker.channel) continue;
    if (rec.isPrivate) return rec;
    if (canReach(speaker, rec)) return rec;
  }
  return null;
}

function findActiveTxForViewer(viewer: ClientState): ActiveTransmission | null {
  for (const rec of activeByTxId.values()) {
    if (rec.senderId === viewer.id) continue;
    if (canReach(viewer, rec)) {
      const spatial = computeSpatial(viewer, rec);
      return {
        txId: rec.txId,
        txSeq: rec.txSeq,
        senderId: rec.senderId,
        callsign: rec.callsign,
        channel: rec.channel,
        area: rec.area,
        distanceKm: spatial.distanceKm,
        startedAt: rec.startedAt,
        fromGateway: rec.fromGateway,
      };
    }
  }
  return null;
}

function buildWavFromPcm(pcmChunks: Buffer[], sampleRate: number): Buffer {
  const pcmData = Buffer.concat(pcmChunks);
  const numChannels = 1;
  const bitsPerSample = 16;
  const byteRate = (sampleRate * numChannels * bitsPerSample) / 8;
  const blockAlign = (numChannels * bitsPerSample) / 8;
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + pcmData.length, 4);
  header.write('WAVE', 8);
  header.write('fmt ', 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20); // PCM
  header.writeUInt16LE(numChannels, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(byteRate, 28);
  header.writeUInt16LE(blockAlign, 32);
  header.writeUInt16LE(bitsPerSample, 34);
  header.write('data', 36);
  header.writeUInt32LE(pcmData.length, 40);
  return Buffer.concat([header, pcmData]);
}

function finishTransmission(txId: string, clientPeak?: number): void {
  const rec = activeByTxId.get(txId);
  if (!rec) return;

  clearTimeout(rec.timeout);
  activeByTxId.delete(txId);
  activeBySeq.delete(rec.txSeq);

  const sender = clients.get(rec.senderId);
  if (sender && sender.activeTxId === txId) {
    sender.activeTxId = null;
  }

  const durationMs = Math.max(0, Date.now() - rec.startedAt);
  const hasAudio = rec.totalBytes > 0 && durationMs >= MIN_DURATION_FOR_REPLAY_MS;
  const peakLevel =
    typeof clientPeak === 'number' && Number.isFinite(clientPeak)
      ? Math.max(0, Math.min(1, clientPeak))
      : Math.max(0, Math.min(1, rec.peakLevel));

  const baseSummary: TransmissionSummary = {
    txId: rec.txId,
    txSeq: rec.txSeq,
    senderId: rec.senderId,
    callsign: rec.callsign,
    channel: rec.channel,
    area: rec.area,
    distanceKm: null,
    durationMs,
    createdAt: Date.now(),
    peakLevel,
    hasAudio,
    fromGateway: rec.fromGateway,
  };

  if (hasAudio) {
    const key = roomKey(rec.channel, rec.isPrivate);
    const list = channelHistory.get(key) ?? [];
    list.unshift(baseSummary);
    if (list.length > MAX_CLIPS_PER_CHANNEL) {
      list.length = MAX_CLIPS_PER_CHANNEL;
    }
    channelHistory.set(key, list);

    const wav = buildWavFromPcm(rec.chunks, SAMPLE_RATE);
    storedClips.set(rec.txId, {
      summary: baseSummary,
      isPrivate: rec.isPrivate,
      lat: rec.lat,
      lon: rec.lon,
      wav,
    });
    storedClipOrder.push(rec.txId);
    while (storedClipOrder.length > MAX_STORED_CLIPS_GLOBAL) {
      const oldest = storedClipOrder.shift();
      if (oldest) storedClips.delete(oldest);
    }
  }

  for (const viewer of clients.values()) {
    if (viewer.id === rec.senderId || canReach(viewer, rec)) {
      const spatial = computeSpatial(viewer, rec);
      sendJson(viewer.ws, {
        type: 'tx:end',
        summary: {
          ...baseSummary,
          distanceKm: viewer.id === rec.senderId ? 0 : spatial.distanceKm,
        },
      });
    }
  }

  broadcastPresence(new Set([roomKey(rec.channel, rec.isPrivate)]));
}

function getHistoryFor(viewer: ClientState): TransmissionSummary[] {
  const key = roomKey(viewer.channel, viewer.isPrivate);
  const raw = channelHistory.get(key) ?? [];
  return raw
    .map((item) => {
      const clip = storedClips.get(item.txId);
      if (!clip) {
        return item;
      }
      if (!viewer.isPrivate && viewer.rangeKm !== 0) {
        const speakerMeta = {
          channel: item.channel,
          isPrivate: clip.isPrivate,
          area: item.area,
          lat: clip.lat,
          lon: clip.lon,
        };
        if (!canReach(viewer, speakerMeta)) return null;
      }
      const spatial = computeSpatial(viewer, clip);
      return {
        ...item,
        distanceKm: viewer.id === item.senderId ? 0 : spatial.distanceKm,
      };
    })
    .filter((v): v is TransmissionSummary => v !== null)
    .slice(0, MAX_CLIPS_PER_CHANNEL);
}

function isRateLimited(client: ClientState): boolean {
  const now = Date.now();
  if (now - client.msgWindowStart > 1000) {
    client.msgWindowStart = now;
    client.msgCount = 0;
  }
  client.msgCount += 1;
  return client.msgCount > 24;
}

function computeChunkPeak(pcmBytes: Buffer): number {
  let maxAbs = 0;
  const step = 4; // sample every other int16 for cheap peak check
  for (let i = 0; i + 1 < pcmBytes.length; i += step) {
    const sample = Math.abs(pcmBytes.readInt16LE(i));
    if (sample > maxAbs) maxAbs = sample;
  }
  return Math.min(1, maxAbs / 32768);
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      online: clients.size,
      channels: PRESET_CHANNELS.length,
    });
  });

  app.get('/api/clips/:txId', (req, res) => {
    const txId = req.params.txId;
    if (!VALID_CLIP_ID.test(txId)) {
      res.status(400).json({ error: 'Invalid clip ID' });
      return;
    }
    const clip = storedClips.get(txId);
    if (!clip) {
      res.status(404).json({ error: 'Clip expired or not found' });
      return;
    }
    res.setHeader('Content-Type', 'audio/wav');
    res.setHeader('Content-Length', String(clip.wav.length));
    res.setHeader('Cache-Control', 'private, max-age=120');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(clip.wav);
  });

  const server = http.createServer(app);
  const wss = new WebSocketServer({
    noServer: true,
    maxPayload: MAX_WS_PAYLOAD_BYTES,
  });

  server.on('upgrade', (request, socket, head) => {
    try {
      const url = new URL(request.url ?? '/', `http://${request.headers.host ?? 'localhost'}`);
      if (url.pathname !== '/ws') {
        return;
      }
      if (clients.size >= MAX_CLIENTS) {
        socket.write('HTTP/1.1 503 Service Unavailable\r\n\r\n');
        socket.destroy();
        return;
      }
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } catch {
      socket.destroy();
    }
  });

  const heartbeat = setInterval(() => {
    for (const [id, client] of clients.entries()) {
      if (!client.isAlive) {
        if (client.activeTxId) finishTransmission(client.activeTxId);
        clients.delete(id);
        client.ws.terminate();
        continue;
      }
      client.isAlive = false;
      try {
        client.ws.ping();
      } catch {
        // ignore ping failure
      }
    }
  }, 25000);

  wss.on('close', () => clearInterval(heartbeat));

  wss.on('connection', (ws) => {
    const id = crypto.randomBytes(8).toString('hex');
    const state: ClientState = {
      id,
      ws,
      isAlive: true,
      callsign: randomCallsign(),
      channel: PRESET_CHANNELS[0].id,
      isPrivate: false,
      rangeKm: 0,
      area: '',
      lat: null,
      lon: null,
      isGateway: false,
      ctcssCode: 0,
      activeTxId: null,
      msgWindowStart: Date.now(),
      msgCount: 0,
      lastAudioAt: 0,
    };
    clients.set(id, state);

    sendJson(ws, {
      type: 'welcome',
      selfId: id,
      channel: state.channel,
      isPrivate: state.isPrivate,
      peers: buildPeersFor(state),
      activeTx: findActiveTxForViewer(state),
      history: getHistoryFor(state),
      occupancy: buildOccupancy(),
      onlineTotal: clients.size,
    });
    broadcastPresence(new Set([roomKey(state.channel, state.isPrivate)]));

    ws.on('pong', () => {
      state.isAlive = true;
    });

    ws.on('message', (raw, isBinary) => {
      state.isAlive = true;

      if (isBinary) {
        const buffer = Buffer.isBuffer(raw)
          ? raw
          : Array.isArray(raw)
            ? Buffer.concat(raw)
            : Buffer.from(raw as ArrayBuffer);

        if (buffer.byteLength <= AUDIO_HEADER_BYTES || buffer.byteLength > 32768) {
          return;
        }
        if ((buffer.byteLength - AUDIO_HEADER_BYTES) % 2 !== 0) {
          return;
        }
        if (buffer.readUInt8(0) !== 1) return;
        const txSeq = buffer.readUInt32LE(4);
        const rec = activeBySeq.get(txSeq);
        if (!rec || rec.senderId !== state.id) return;

        const now = Date.now();
        if (now - state.lastAudioAt < 10) return; // slight throttle against flood
        state.lastAudioAt = now;

        const pcmSlice = buffer.subarray(AUDIO_HEADER_BYTES);
        if (rec.totalBytes + pcmSlice.length <= MAX_PCM_BYTES_PER_CLIP) {
          rec.chunks.push(Buffer.from(pcmSlice));
          rec.totalBytes += pcmSlice.length;
        }

        const chunkPeak = computeChunkPeak(pcmSlice);
        if (chunkPeak > rec.peakLevel) rec.peakLevel = chunkPeak;

        for (const listener of clients.values()) {
          if (listener.id === state.id) continue;
          if (listener.ws.readyState !== WebSocket.OPEN) continue;
          if (!canReach(listener, rec)) continue;
          try {
            listener.ws.send(buffer, { binary: true });
          } catch {
            // drop transient write errors cleanly
          }
        }
        return;
      }

      if (isRateLimited(state)) {
        return;
      }

      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString('utf8')) as ClientMessage;
      } catch {
        return;
      }

      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') {
        return;
      }

      if (msg.type === 'ping') {
        sendJson(ws, { type: 'pong', serverTime: Date.now() });
        return;
      }

      if (msg.type === 'profile:update' && msg.profile && typeof msg.profile === 'object') {
        const prevRoom = roomKey(state.channel, state.isPrivate);
        const p = msg.profile;

        const nextCallsign = sanitizeCallsign(typeof p.callsign === 'string' ? p.callsign : '');
        if (nextCallsign.length >= 2) {
          state.callsign = nextCallsign;
        }

        const isPrivate = Boolean(p.isPrivate);
        const rawChannel = typeof p.channel === 'string' ? p.channel : '';
        const sanitizedChannel = sanitizeChannelCode(rawChannel);
        let nextChannel = state.channel;
        let nextPrivate = state.isPrivate;

        if (isPrivate) {
          if (sanitizedChannel.length >= 2) {
            nextChannel = sanitizedChannel;
            nextPrivate = true;
          }
        } else {
          const matchedPreset = PRESET_CHANNELS.find((ch) => ch.id === sanitizedChannel);
          if (matchedPreset) {
            nextChannel = matchedPreset.id;
            nextPrivate = false;
          }
        }

        const switchingRoom = roomKey(nextChannel, nextPrivate) !== prevRoom;
        if (switchingRoom && state.activeTxId) {
          finishTransmission(state.activeTxId);
        }

        state.channel = nextChannel;
        state.isPrivate = nextPrivate;

        const rangeCandidate = Number(p.rangeKm);
        if (VALID_RANGES.has(rangeCandidate)) {
          state.rangeKm = rangeCandidate as RangeOption;
        }

        state.area = sanitizeArea(typeof p.area === 'string' ? p.area : '');
        const coords = normalizeLatLon(p.lat, p.lon);
        state.lat = coords.lat;
        state.lon = coords.lon;
        state.isGateway = Boolean(p.isGateway);
        const rawCtcss = Number(p.ctcssCode);
        state.ctcssCode = Number.isInteger(rawCtcss) && rawCtcss >= 0 && rawCtcss <= 38 ? rawCtcss : 0;

        const nextRoom = roomKey(state.channel, state.isPrivate);
        sendJson(ws, {
          type: 'welcome',
          selfId: state.id,
          channel: state.channel,
          isPrivate: state.isPrivate,
          peers: buildPeersFor(state),
          activeTx: findActiveTxForViewer(state),
          history: getHistoryFor(state),
          occupancy: buildOccupancy(),
          onlineTotal: clients.size,
        });

        const affected = new Set([prevRoom, nextRoom]);
        broadcastPresence(affected);
        return;
      }

      if (msg.type === 'tx:start') {
        if (state.activeTxId) {
          finishTransmission(state.activeTxId);
        }

        const conflict = findActiveConflict(state);
        if (conflict) {
          sendJson(ws, {
            type: 'tx:busy',
            byCallsign: conflict.callsign,
            txId: conflict.txId,
          });
          return;
        }

        const txId = `tx_${crypto.randomBytes(8).toString('hex')}`;
        const txSeq = txSequenceCounter++;
        const startedAt = Date.now();

        const timeout = setTimeout(() => {
          finishTransmission(txId);
        }, MAX_TX_DURATION_MS);

        const rec: ActiveTxRecord = {
          txId,
          txSeq,
          senderId: state.id,
          callsign: state.callsign,
          channel: state.channel,
          isPrivate: state.isPrivate,
          area: state.area,
          lat: state.lat,
          lon: state.lon,
          fromGateway: state.isGateway,
          startedAt,
          chunks: [],
          totalBytes: 0,
          timeout,
          peakLevel: 0,
        };

        state.activeTxId = txId;
        activeByTxId.set(txId, rec);
        activeBySeq.set(txSeq, rec);

        sendJson(ws, {
          type: 'tx:granted',
          txId,
          txSeq,
          maxDurationMs: MAX_TX_DURATION_MS,
        });

        for (const viewer of clients.values()) {
          if (viewer.id === state.id) continue;
          if (!canReach(viewer, rec)) continue;
          const spatial = computeSpatial(viewer, rec);
          sendJson(viewer.ws, {
            type: 'tx:start',
            tx: {
              txId,
              txSeq,
              senderId: state.id,
              callsign: state.callsign,
              channel: state.channel,
              area: state.area,
              distanceKm: spatial.distanceKm,
              startedAt,
              fromGateway: rec.fromGateway,
            },
          });
        }

        broadcastPresence(new Set([roomKey(state.channel, state.isPrivate)]));
        return;
      }

      if (msg.type === 'tx:end' || msg.type === 'tx:cancel') {
        const txId = typeof msg.txId === 'string' ? msg.txId : state.activeTxId;
        if (!txId) return;
        const rec = activeByTxId.get(txId);
        if (!rec || rec.senderId !== state.id) return;
        finishTransmission(txId, msg.type === 'tx:end' ? msg.peakLevel : undefined);
      }
    });

    ws.on('close', () => {
      const affectedRoom = roomKey(state.channel, state.isPrivate);
      if (state.activeTxId) {
        finishTransmission(state.activeTxId);
      }
      clients.delete(id);
      broadcastPresence(new Set([affectedRoom]));
    });

    ws.on('error', () => {
      if (state.activeTxId) {
        finishTransmission(state.activeTxId);
      }
      clients.delete(id);
    });
  });

  if (!IS_PROD) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.use((req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        next();
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`FieldTalk server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start FieldTalk server:', err);
  process.exit(1);
});
