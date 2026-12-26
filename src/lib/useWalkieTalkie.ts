import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActiveTransmission,
  ChannelOccupancy,
  ClientMessage,
  PRESET_CHANNELS,
  PeerSnapshot,
  RangeOption,
  ServerMessage,
  TransmissionSummary,
  buildAudioPacket,
  parseAudioPacketHeader,
  sanitizeArea,
  sanitizeCallsign,
  sanitizeChannelCode,
} from '../types/radio';
import { RadioAudioEngine } from './audioEngine';
import {
  SerialChipState,
  SerialRadioChipDriver,
  isWebSerialSupported,
} from './serialRadioChip';

const STORAGE_KEY = 'fieldtalk_prefs_v1';

interface SavedPrefs {
  callsign: string;
  channel: string;
  isPrivate: boolean;
  rangeKm: RangeOption;
  area: string;
  volume: number;
  radioFilter: boolean;
  rogerBeep: boolean;
  ctcssCode: number;
  voxThreshold: number;
  voxHangMs: number;
  voxWakeTone: boolean;
  agcEnabled: boolean;
  bandwidthKhz: 12.5 | 25;
  squelchLevel: number;
}

function generateDefaultCallsign(): string {
  const num = Math.floor(100 + Math.random() * 900);
  return `UNIT-${num}`;
}

function loadPrefs(): SavedPrefs {
  const fallback: SavedPrefs = {
    callsign: generateDefaultCallsign(),
    channel: PRESET_CHANNELS[0].id,
    isPrivate: false,
    rangeKm: 0,
    area: '',
    volume: 0.85,
    radioFilter: true,
    rogerBeep: true,
    ctcssCode: 0,
    voxThreshold: 0.06,
    voxHangMs: 1000,
    voxWakeTone: false,
    agcEnabled: true,
    bandwidthKhz: 12.5,
    squelchLevel: 0,
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<SavedPrefs>;
    const validRanges: RangeOption[] = [0, 5, 25, 100];
    const ctcss = typeof parsed.ctcssCode === 'number' && Number.isInteger(parsed.ctcssCode)
      ? Math.max(0, Math.min(38, parsed.ctcssCode))
      : 0;
    const voxThreshold = typeof parsed.voxThreshold === 'number'
      ? Math.max(0.02, Math.min(0.45, parsed.voxThreshold))
      : 0.12;
    const voxHangMs = parsed.voxHangMs === 600 || parsed.voxHangMs === 1000 || parsed.voxHangMs === 1600
      ? parsed.voxHangMs
      : 1000;
    const squelchLevel = typeof parsed.squelchLevel === 'number' && Number.isInteger(parsed.squelchLevel)
      ? Math.max(0, Math.min(9, parsed.squelchLevel))
      : 1;
    return {
      callsign: sanitizeCallsign(parsed.callsign ?? '') || fallback.callsign,
      channel: sanitizeChannelCode(parsed.channel ?? '') || fallback.channel,
      isPrivate: Boolean(parsed.isPrivate),
      rangeKm: validRanges.includes(parsed.rangeKm as RangeOption)
        ? (parsed.rangeKm as RangeOption)
        : 0,
      area: sanitizeArea(parsed.area ?? ''),
      volume: typeof parsed.volume === 'number' ? Math.max(0, Math.min(1, parsed.volume)) : 0.85,
      radioFilter: parsed.radioFilter !== undefined ? Boolean(parsed.radioFilter) : true,
      rogerBeep: parsed.rogerBeep !== undefined ? Boolean(parsed.rogerBeep) : true,
      ctcssCode: ctcss,
      voxThreshold,
      voxHangMs,
      voxWakeTone: parsed.voxWakeTone !== undefined ? Boolean(parsed.voxWakeTone) : true,
      agcEnabled: parsed.agcEnabled !== undefined ? Boolean(parsed.agcEnabled) : true,
      bandwidthKhz: parsed.bandwidthKhz === 25 ? 25 : 12.5,
      squelchLevel,
    };
  } catch {
    return fallback;
  }
}

export type ConnectionState = 'connecting' | 'connected' | 'reconnecting';
export type LocationState = 'off' | 'locating' | 'active' | 'denied';
export type TxMode = 'idle' | 'requesting' | 'transmitting' | 'checking' | 'playing_check';
export type VoxState = 'off' | 'monitoring' | 'triggered' | 'locked';

export function useWalkieTalkie() {
  const initialPrefsRef = useRef<SavedPrefs | null>(null);
  if (initialPrefsRef.current === null) {
    initialPrefsRef.current = loadPrefs();
  }
  const initial = initialPrefsRef.current;

  const [connectionState, setConnectionState] = useState<ConnectionState>('connecting');
  const [selfId, setSelfId] = useState<string>('');
  const [callsign, setCallsignState] = useState<string>(initial.callsign);
  const [channel, setChannelState] = useState<string>(initial.channel);
  const [isPrivate, setIsPrivateState] = useState<boolean>(initial.isPrivate);
  const [rangeKm, setRangeKmState] = useState<RangeOption>(initial.rangeKm);
  const [area, setAreaState] = useState<string>(initial.area);
  const [volume, setVolumeState] = useState<number>(initial.volume);
  const [muted, setMutedState] = useState<boolean>(false);
  const [radioFilter, setRadioFilterState] = useState<boolean>(initial.radioFilter);
  const [rogerBeep, setRogerBeepState] = useState<boolean>(initial.rogerBeep);
  const [ctcssCode, setCtcssCodeState] = useState<number>(initial.ctcssCode);
  const [gatewayMode, setGatewayModeState] = useState<boolean>(false);
  const [voxThreshold, setVoxThresholdState] = useState<number>(initial.voxThreshold);
  const [voxHangMs, setVoxHangMsState] = useState<number>(initial.voxHangMs);
  const [voxWakeTone, setVoxWakeToneState] = useState<boolean>(initial.voxWakeTone);
  const [voxInputLevel, setVoxInputLevel] = useState<number>(0);
  const [voxState, setVoxState] = useState<VoxState>('off');
  const [agcEnabled, setAgcEnabledState] = useState<boolean>(initial.agcEnabled);
  const [bandwidthKhz, setBandwidthKhzState] = useState<12.5 | 25>(initial.bandwidthKhz);
  const [squelchLevel, setSquelchLevelState] = useState<number>(initial.squelchLevel);
  const [serialState, setSerialState] = useState<SerialChipState>(() => ({
    supported: isWebSerialSupported(),
    connected: false,
    busy: false,
    lastResponse: 'Not connected',
    error: null,
    log: [],
  }));
  const serialDriverRef = useRef<SerialRadioChipDriver | null>(null);

  const [locationState, setLocationState] = useState<LocationState>('off');
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(null);
  const [locationError, setLocationError] = useState<string | null>(null);

  const [peers, setPeers] = useState<PeerSnapshot[]>([]);
  const [occupancy, setOccupancy] = useState<ChannelOccupancy[]>(
    PRESET_CHANNELS.map((c) => ({ channel: c.id, count: 0, gateways: 0 }))
  );
  const [onlineTotal, setOnlineTotal] = useState<number>(1);
  const [history, setHistory] = useState<TransmissionSummary[]>([]);
  const [activeRx, setActiveRx] = useState<ActiveTransmission | null>(null);
  const [txMode, setTxMode] = useState<TxMode>('idle');
  const [txElapsedSec, setTxElapsedSec] = useState<number>(0);
  const [micLevel, setMicLevel] = useState<number>(0);
  const [rxLevel, setRxLevel] = useState<number>(0);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [busyNotice, setBusyNotice] = useState<string | null>(null);
  const [playingClipId, setPlayingClipId] = useState<string | null>(null);
  const [audioUnlocked, setAudioUnlocked] = useState<boolean>(false);
  const [micReady, setMicReady] = useState<boolean>(false);
  const [latencyMs, setLatencyMs] = useState<number | null>(null);

  const engineRef = useRef<RadioAudioEngine | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptRef = useRef<number>(0);
  const mountedRef = useRef<boolean>(true);

  const activeTxIdRef = useRef<string | null>(null);
  const activeTxSeqRef = useRef<number | null>(null);
  const activeTxPeakRef = useRef<number>(0);
  const activeRxRef = useRef<ActiveTransmission | null>(null);
  const pttHeldRef = useRef<boolean>(false);
  const txStartedAtRef = useRef<number>(0);
  const checkChunksRef = useRef<Int16Array[]>([]);
  const checkTimerRef = useRef<number | null>(null);
  const busyTimerRef = useRef<number | null>(null);
  const errorTimerRef = useRef<number | null>(null);
  const pingSentAtRef = useRef<number>(0);

  const gatewayModeRef = useRef<boolean>(false);
  const voxThresholdRef = useRef<number>(initial.voxThreshold);
  const voxHangMsRef = useRef<number>(initial.voxHangMs);
  const voxWakeToneRef = useRef<boolean>(initial.voxWakeTone);
  const voxTriggeredRef = useRef<boolean>(false);
  const voxLastLoudAtRef = useRef<number>(0);
  const voxGuardUntilRef = useRef<number>(0);

  const profileRef = useRef({
    callsign: initial.callsign,
    channel: initial.channel,
    isPrivate: initial.isPrivate,
    rangeKm: initial.rangeKm,
    area: initial.area,
    lat: null as number | null,
    lon: null as number | null,
    isGateway: false,
    ctcssCode: initial.ctcssCode,
  });

  useEffect(() => {
    profileRef.current = {
      callsign,
      channel,
      isPrivate,
      rangeKm,
      area,
      lat: coords?.lat ?? null,
      lon: coords?.lon ?? null,
      isGateway: gatewayMode,
      ctcssCode,
    };
  }, [callsign, channel, isPrivate, rangeKm, area, coords, gatewayMode, ctcssCode]);

  useEffect(() => {
    gatewayModeRef.current = gatewayMode;
  }, [gatewayMode]);

  useEffect(() => {
    voxThresholdRef.current = voxThreshold;
  }, [voxThreshold]);

  useEffect(() => {
    voxHangMsRef.current = voxHangMs;
  }, [voxHangMs]);

  useEffect(() => {
    voxWakeToneRef.current = voxWakeTone;
  }, [voxWakeTone]);

  useEffect(() => {
    activeRxRef.current = activeRx;
  }, [activeRx]);


  const showError = useCallback((msg: string) => {
    setErrorBanner(msg);
    if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current);
    errorTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) setErrorBanner(null);
    }, 5000);
  }, []);

  const showBusy = useCallback((who: string) => {
    setBusyNotice(`Channel in use by ${who}`);
    if (busyTimerRef.current) window.clearTimeout(busyTimerRef.current);
    busyTimerRef.current = window.setTimeout(() => {
      if (mountedRef.current) setBusyNotice(null);
    }, 2400);
  }, []);

  const getEngine = useCallback(() => {
    if (!engineRef.current) {
      engineRef.current = new RadioAudioEngine();
      engineRef.current.setVolume(volume);
      engineRef.current.setMuted(muted);
      engineRef.current.setRadioFilter(radioFilter);
      engineRef.current.setRogerBeep(rogerBeep);
      engineRef.current.setCtcssCode(ctcssCode);
      engineRef.current.setAgcEnabled(agcEnabled);
      engineRef.current.setBandwidthKhz(bandwidthKhz);
      engineRef.current.setSquelchLevel(squelchLevel);
    }
    return engineRef.current;
  }, []);

  const sendControl = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify(msg));
    }
  }, []);

  const sendProfileUpdate = useCallback(() => {
    sendControl({
      type: 'profile:update',
      profile: profileRef.current,
    });
  }, [sendControl]);

  // Connect & auto-reconnect WebSocket
  useEffect(() => {
    mountedRef.current = true;
    const engine = getEngine();

    const connect = () => {
      if (!mountedRef.current) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      const ws = new WebSocket(wsUrl);
      ws.binaryType = 'arraybuffer';
      wsRef.current = ws;

      ws.onopen = () => {
        if (!mountedRef.current) return;
        reconnectAttemptRef.current = 0;
        setConnectionState('connected');
        ws.send(
          JSON.stringify({
            type: 'profile:update',
            profile: profileRef.current,
          } satisfies ClientMessage)
        );
        pingSentAtRef.current = Date.now();
        ws.send(JSON.stringify({ type: 'ping', clientTime: pingSentAtRef.current } satisfies ClientMessage));
      };

      ws.onmessage = (event) => {
        if (!mountedRef.current) return;

        if (event.data instanceof ArrayBuffer) {
          const parsed = parseAudioPacketHeader(event.data);
          if (!parsed) return;
          const currentRx = activeRxRef.current;
          if (!currentRx || currentRx.txSeq !== parsed.txSeq) return;
          const level = engine.enqueuePcmChunk(parsed.pcmBytes);
          setRxLevel(level);
          return;
        }

        if (typeof event.data !== 'string') return;
        let msg: ServerMessage;
        try {
          msg = JSON.parse(event.data) as ServerMessage;
        } catch {
          return;
        }

        switch (msg.type) {
          case 'welcome':
            setSelfId(msg.selfId);
            setPeers(msg.peers);
            setOccupancy(msg.occupancy);
            setOnlineTotal(msg.onlineTotal);
            setHistory(msg.history);
            activeRxRef.current = msg.activeTx;
            setActiveRx(msg.activeTx);
            if (!msg.activeTx) {
              setRxLevel(0);
              engine.resetRxStream();
            }
            break;

          case 'presence:sync':
            setPeers(msg.peers);
            setOccupancy(msg.occupancy);
            setOnlineTotal(msg.onlineTotal);
            break;

          case 'tx:granted':
            if (!pttHeldRef.current) {
              // Released before server answered; immediately release floor lock
              sendControl({ type: 'tx:cancel', txId: msg.txId });
              setTxMode('idle');
              return;
            }
            activeTxIdRef.current = msg.txId;
            activeTxSeqRef.current = msg.txSeq;
            activeTxPeakRef.current = 0;
            txStartedAtRef.current = Date.now();
            setTxElapsedSec(0);
            setTxMode('transmitting');
            if (!gatewayModeRef.current) {
              engine.playTxStartBeep();
            }
            engine.startCapture((pcm, rms) => {
              setMicLevel(rms);
              if (rms > activeTxPeakRef.current) activeTxPeakRef.current = rms;
              const socket = wsRef.current;
              const seq = activeTxSeqRef.current;
              if (socket && socket.readyState === WebSocket.OPEN && seq !== null) {
                socket.send(buildAudioPacket(seq, pcm));
              }
            });
            break;

          case 'tx:busy':
            pttHeldRef.current = false;
            voxTriggeredRef.current = false;
            setTxMode('idle');
            if (gatewayModeRef.current) {
              setVoxState('monitoring');
            } else {
              engine.playBusyTone();
            }
            showBusy(msg.byCallsign);
            break;

          case 'tx:start':
            // Update ref synchronously so immediate binary audio frames are never dropped
            activeRxRef.current = msg.tx;
            setActiveRx(msg.tx);
            setRxLevel(0.18);
            engine.resetRxStream();
            if (gatewayModeRef.current) {
              // Lock out VOX monitor while relaying outbound voice to the docked radio
              voxGuardUntilRef.current = Date.now() + 600;
              setVoxState('locked');
              if (voxWakeToneRef.current) {
                engine.playVoxWakeTone();
              }
              engine.startCtcssTone();
            } else {
              engine.playSquelchBurst(0.065, 0.12);
            }
            break;

          case 'tx:end': {
            const endedId = msg.summary.txId;
            if (activeRxRef.current?.txId === endedId) {
              activeRxRef.current = null;
              setActiveRx(null);
              setRxLevel(0);
              engine.stopCtcssTone();
              if (gatewayModeRef.current) {
                voxGuardUntilRef.current = Date.now() + 550;
                setVoxState('monitoring');
              } else {
                engine.playSquelchBurst(0.09, 0.1);
                engine.playRogerBeep();
              }
            }
            if (msg.summary.hasAudio) {
              setHistory((prev) => {
                if (prev.some((item) => item.txId === endedId)) return prev;
                return [msg.summary, ...prev].slice(0, 12);
              });
            }
            break;
          }

          case 'tx:error':
            showError(msg.message);
            break;

          case 'pong':
            if (pingSentAtRef.current > 0) {
              setLatencyMs(Math.max(1, Date.now() - pingSentAtRef.current));
            }
            break;
        }
      };

      ws.onclose = () => {
        if (!mountedRef.current) return;
        engine.stopCapture();
        activeTxIdRef.current = null;
        activeTxSeqRef.current = null;
        activeRxRef.current = null;
        pttHeldRef.current = false;
        voxTriggeredRef.current = false;
        setTxMode('idle');
        setActiveRx(null);
        setRxLevel(0);
        if (gatewayModeRef.current) {
          setVoxState('monitoring');
        }
        setConnectionState('reconnecting');
        const delay = Math.min(6000, 700 * Math.pow(1.6, reconnectAttemptRef.current));
        reconnectAttemptRef.current += 1;
        reconnectTimerRef.current = window.setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    };

    connect();

    const pingInterval = window.setInterval(() => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        pingSentAtRef.current = Date.now();
        ws.send(JSON.stringify({ type: 'ping', clientTime: pingSentAtRef.current } satisfies ClientMessage));
      }
    }, 15000);

    return () => {
      mountedRef.current = false;
      window.clearInterval(pingInterval);
      if (reconnectTimerRef.current) window.clearTimeout(reconnectTimerRef.current);
      if (checkTimerRef.current) window.clearTimeout(checkTimerRef.current);
      if (busyTimerRef.current) window.clearTimeout(busyTimerRef.current);
      if (errorTimerRef.current) window.clearTimeout(errorTimerRef.current);
      if (wsRef.current) {
        wsRef.current.onclose = null;
        wsRef.current.close();
      }
      engine.dispose();
    };
  }, [getEngine, sendControl, showBusy, showError]);

  // Live transmission timer
  useEffect(() => {
    if (txMode !== 'transmitting' && txMode !== 'checking') {
      setTxElapsedSec(0);
      return;
    }
    const id = window.setInterval(() => {
      setTxElapsedSec((Date.now() - txStartedAtRef.current) / 1000);
    }, 100);
    return () => window.clearInterval(id);
  }, [txMode]);

  const unlockAudio = useCallback(async () => {
    const engine = getEngine();
    const ok = await engine.unlock();
    setAudioUnlocked(ok);
    return ok;
  }, [getEngine]);

  const stopTransmit = useCallback(() => {
    pttHeldRef.current = false;
    const engine = getEngine();
    engine.stopCapture();
    setMicLevel(0);

    const txId = activeTxIdRef.current;
    if (txId) {
      activeTxIdRef.current = null;
      activeTxSeqRef.current = null;
      sendControl({
        type: 'tx:end',
        txId,
        peakLevel: activeTxPeakRef.current,
      });
      if (!gatewayModeRef.current) {
        engine.playRogerBeep();
      }
    }
    setTxMode((prev) => (prev === 'transmitting' || prev === 'requesting' ? 'idle' : prev));
  }, [getEngine, sendControl]);

  const startTransmit = useCallback(async () => {
    if (txMode === 'checking' || txMode === 'playing_check') return;
    if (connectionState !== 'connected') {
      showError('Reconnecting to radio relay...');
      return;
    }
    if (activeRxRef.current) {
      getEngine().playBusyTone();
      showBusy(activeRxRef.current.callsign);
      return;
    }

    pttHeldRef.current = true;
    const engine = getEngine();
    engine.stopReplay();
    setPlayingClipId(null);

    const unlocked = await engine.unlock();
    setAudioUnlocked(unlocked);

    const micResult = await engine.ensureMicrophone();
    if (!micResult.ok) {
      pttHeldRef.current = false;
      showError(micResult.error ?? 'Microphone unavailable.');
      return;
    }
    setMicReady(true);

    if (!pttHeldRef.current) {
      return; // User already released while granting permission
    }

    setTxMode('requesting');
    sendControl({
      type: 'tx:start',
      requestId: `${Date.now()}`,
    });
  }, [connectionState, getEngine, sendControl, showBusy, showError, txMode]);

  const finishMicCheck = useCallback(() => {
    if (checkTimerRef.current) {
      window.clearTimeout(checkTimerRef.current);
      checkTimerRef.current = null;
    }
    const engine = getEngine();
    engine.stopCapture();
    setMicLevel(0);
    const chunks = checkChunksRef.current;
    if (chunks.length === 0) {
      setTxMode('idle');
      return;
    }
    setTxMode('playing_check');
    engine.playLocalPcm(chunks, () => {
      if (mountedRef.current) {
        setTxMode('idle');
      }
    });
  }, [getEngine]);

  const startMicCheck = useCallback(async () => {
    if (txMode !== 'idle') return;
    const engine = getEngine();
    engine.stopReplay();
    setPlayingClipId(null);

    const unlocked = await engine.unlock();
    setAudioUnlocked(unlocked);

    const micResult = await engine.ensureMicrophone();
    if (!micResult.ok) {
      showError(micResult.error ?? 'Microphone unavailable.');
      return;
    }
    setMicReady(true);

    checkChunksRef.current = [];
    txStartedAtRef.current = Date.now();
    setTxMode('checking');
    engine.playTxStartBeep();
    engine.startCapture((pcm, rms) => {
      setMicLevel(rms);
      checkChunksRef.current.push(new Int16Array(pcm));
    });

    if (checkTimerRef.current) window.clearTimeout(checkTimerRef.current);
    checkTimerRef.current = window.setTimeout(() => {
      finishMicCheck();
    }, 5500);
  }, [finishMicCheck, getEngine, showError, txMode]);

  const playClip = useCallback(
    async (txId: string) => {
      const engine = getEngine();
      if (playingClipId === txId) {
        engine.stopReplay();
        setPlayingClipId(null);
        return;
      }
      const unlocked = await engine.unlock();
      setAudioUnlocked(unlocked);
      setPlayingClipId(txId);
      const ok = await engine.playClipUrl(`/api/clips/${encodeURIComponent(txId)}`, () => {
        if (mountedRef.current) setPlayingClipId(null);
      });
      if (!ok) {
        setPlayingClipId(null);
        showError('Audio clip has expired or could not be played.');
      }
    },
    [getEngine, playingClipId, showError]
  );

  const selectPresetChannel = useCallback(
    (channelId: string) => {
      if (channelId === channel && !isPrivate) return;
      getEngine().playChannelClick();
      if (activeTxIdRef.current) stopTransmit();
      setChannelState(channelId);
      setIsPrivateState(false);
      profileRef.current = { ...profileRef.current, channel: channelId, isPrivate: false };
      sendProfileUpdate();
    },
    [channel, getEngine, isPrivate, sendProfileUpdate, stopTransmit]
  );

  const joinPrivateChannel = useCallback(
    (rawCode: string) => {
      const code = sanitizeChannelCode(rawCode);
      if (code.length < 2) {
        showError('Channel code must be at least 2 letters or numbers.');
        return false;
      }
      getEngine().playChannelClick();
      if (activeTxIdRef.current) stopTransmit();
      setChannelState(code);
      setIsPrivateState(true);
      profileRef.current = { ...profileRef.current, channel: code, isPrivate: true };
      sendProfileUpdate();
      return true;
    },
    [getEngine, sendProfileUpdate, showError, stopTransmit]
  );

  const setCallsign = useCallback(
    (raw: string) => {
      const cleaned = sanitizeCallsign(raw);
      if (cleaned.length < 2) return false;
      setCallsignState(cleaned);
      profileRef.current = { ...profileRef.current, callsign: cleaned };
      sendProfileUpdate();
      return true;
    },
    [sendProfileUpdate]
  );

  const setRangeKm = useCallback(
    (next: RangeOption) => {
      getEngine().playChannelClick();
      setRangeKmState(next);
      profileRef.current = { ...profileRef.current, rangeKm: next };
      sendProfileUpdate();
    },
    [getEngine, sendProfileUpdate]
  );

  const setArea = useCallback(
    (raw: string) => {
      const cleaned = sanitizeArea(raw);
      setAreaState(cleaned);
      profileRef.current = { ...profileRef.current, area: cleaned };
      sendProfileUpdate();
    },
    [sendProfileUpdate]
  );

  const enableLocation = useCallback(() => {
    if (!navigator.geolocation) {
      setLocationState('denied');
      setLocationError('Location services are not available in this browser.');
      return;
    }
    setLocationState('locating');
    setLocationError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!mountedRef.current) return;
        const lat = Math.round(pos.coords.latitude * 100) / 100;
        const lon = Math.round(pos.coords.longitude * 100) / 100;
        setCoords({ lat, lon });
        setLocationState('active');
        setLocationError(null);
        // Automatically switch from Global to a crisp 25 km local radius on first GPS lock
        const nextRange: RangeOption = rangeKm === 0 ? 25 : rangeKm;
        setRangeKmState(nextRange);
        profileRef.current = { ...profileRef.current, lat, lon, rangeKm: nextRange };
        sendProfileUpdate();
      },
      (err) => {
        if (!mountedRef.current) return;
        setLocationState('denied');
        if (err.code === err.PERMISSION_DENIED) {
          setLocationError('Location denied. Use an area code or Global range instead.');
        } else {
          setLocationError('Could not determine location. Try an area name or Global.');
        }
      },
      { enableHighAccuracy: false, timeout: 9000, maximumAge: 300000 }
    );
  }, [rangeKm, sendProfileUpdate]);

  const disableLocation = useCallback(() => {
    setCoords(null);
    setLocationState('off');
    setLocationError(null);
    setRangeKmState(0);
    profileRef.current = { ...profileRef.current, lat: null, lon: null, rangeKm: 0 };
    sendProfileUpdate();
  }, [sendProfileUpdate]);

  const setVolume = useCallback(
    (v: number) => {
      const clamped = Math.max(0, Math.min(1, v));
      setVolumeState(clamped);
      getEngine().setVolume(clamped);
    },
    [getEngine]
  );

  const toggleMute = useCallback(() => {
    setMutedState((prev) => {
      const next = !prev;
      getEngine().setMuted(next);
      return next;
    });
  }, [getEngine]);

  const toggleRadioFilter = useCallback(() => {
    setRadioFilterState((prev) => {
      const next = !prev;
      getEngine().setRadioFilter(next);
      return next;
    });
  }, [getEngine]);

  const toggleRogerBeep = useCallback(() => {
    setRogerBeepState((prev) => {
      const next = !prev;
      getEngine().setRogerBeep(next);
      return next;
    });
  }, [getEngine]);

  const setCtcssCode = useCallback(
    (code: number) => {
      const clamped = Math.max(0, Math.min(38, Math.round(code)));
      setCtcssCodeState(clamped);
      getEngine().setCtcssCode(clamped);
      profileRef.current = { ...profileRef.current, ctcssCode: clamped };
      sendProfileUpdate();
    },
    [getEngine, sendProfileUpdate]
  );

  const disableGatewayMode = useCallback(() => {
    const engine = getEngine();
    engine.stopMonitor();
    engine.stopCtcssTone();
    if (voxTriggeredRef.current) {
      voxTriggeredRef.current = false;
      stopTransmit();
    }
    setGatewayModeState(false);
    setVoxState('off');
    setVoxInputLevel(0);
    profileRef.current = { ...profileRef.current, isGateway: false };
    sendProfileUpdate();
  }, [getEngine, sendProfileUpdate, stopTransmit]);

  const enableGatewayMode = useCallback(async () => {
    const engine = getEngine();
    const unlocked = await engine.unlock();
    setAudioUnlocked(unlocked);
    const micResult = await engine.ensureMicrophone();
    if (!micResult.ok) {
      showError(micResult.error ?? 'Microphone or line-in permission required for Gateway Mode.');
      return false;
    }
    setMicReady(true);
    engine.setCtcssCode(ctcssCode);

    setGatewayModeState(true);
    setVoxState('monitoring');
    profileRef.current = { ...profileRef.current, isGateway: true };
    sendProfileUpdate();

    engine.startMonitor((_pcm, rms) => {
      if (!mountedRef.current || !gatewayModeRef.current) return;
      setVoxInputLevel(rms);

      const now = Date.now();
      // Never re-trigger VOX while outbound FieldTalk audio is playing to the physical radio
      if (activeRxRef.current || now < voxGuardUntilRef.current) {
        setVoxState('locked');
        if (voxTriggeredRef.current) {
          voxTriggeredRef.current = false;
          stopTransmit();
        }
        return;
      }

      if (rms >= voxThresholdRef.current) {
        voxLastLoudAtRef.current = now;
        if (!voxTriggeredRef.current && !pttHeldRef.current) {
          const ws = wsRef.current;
          if (ws && ws.readyState === WebSocket.OPEN) {
            voxTriggeredRef.current = true;
            pttHeldRef.current = true;
            setTxMode('requesting');
            setVoxState('triggered');
            ws.send(JSON.stringify({ type: 'tx:start', requestId: `vox_${now}` } satisfies ClientMessage));
          }
        } else if (voxTriggeredRef.current) {
          setVoxState('triggered');
        }
      } else if (voxTriggeredRef.current) {
        if (now - voxLastLoudAtRef.current >= voxHangMsRef.current) {
          voxTriggeredRef.current = false;
          setVoxState('monitoring');
          stopTransmit();
        }
      } else {
        setVoxState('monitoring');
      }
    });

    return true;
  }, [ctcssCode, getEngine, sendProfileUpdate, showError, stopTransmit]);

  const toggleGatewayMode = useCallback(async () => {
    if (gatewayMode) {
      disableGatewayMode();
    } else {
      await enableGatewayMode();
    }
  }, [disableGatewayMode, enableGatewayMode, gatewayMode]);

  const setAgcEnabled = useCallback(
    (enabled: boolean) => {
      setAgcEnabledState(enabled);
      getEngine().setAgcEnabled(enabled);
    },
    [getEngine]
  );

  const setBandwidthKhz = useCallback(
    (bw: 12.5 | 25) => {
      setBandwidthKhzState(bw);
      getEngine().setBandwidthKhz(bw);
    },
    [getEngine]
  );

  const setSquelchLevel = useCallback(
    (level: number) => {
      const clamped = Math.max(0, Math.min(9, Math.round(level)));
      setSquelchLevelState(clamped);
      getEngine().setSquelchLevel(clamped);
    },
    [getEngine]
  );

  const getSerialDriver = useCallback(() => {
    if (!serialDriverRef.current) {
      serialDriverRef.current = new SerialRadioChipDriver((log, lastResponse) => {
        if (!mountedRef.current) return;
        setSerialState((prev) => ({ ...prev, log, lastResponse }));
      });
    }
    return serialDriverRef.current;
  }, []);

  const syncSerialChip = useCallback(async () => {
    const driver = serialDriverRef.current;
    if (!driver || !driver.isConnected()) return;
    const preset = PRESET_CHANNELS.find((c) => c.id === channel);
    const freqMhz = preset ? preset.frequency : '462.5625';
    setSerialState((prev) => ({ ...prev, busy: true, error: null }));
    await driver.tuneGroup({
      bandwidthKhz,
      frequencyMhz: freqMhz,
      ctcssCode,
      squelchLevel: Math.min(8, squelchLevel),
    });
    const vol18 = Math.max(1, Math.min(8, Math.round(volume * 8)));
    await driver.setVolume(vol18);
    setSerialState((prev) => ({ ...prev, busy: false }));
  }, [bandwidthKhz, channel, ctcssCode, squelchLevel, volume]);

  const connectSerialChip = useCallback(async () => {
    const driver = getSerialDriver();
    setSerialState((prev) => ({ ...prev, busy: true, error: null }));
    const result = await driver.connect();
    if (!result.ok) {
      setSerialState((prev) => ({
        ...prev,
        busy: false,
        connected: false,
        error: result.error ?? 'Failed to connect USB radio module.',
      }));
      return;
    }
    setSerialState((prev) => ({ ...prev, busy: false, connected: true, error: null }));
    const preset = PRESET_CHANNELS.find((c) => c.id === channel);
    await driver.tuneGroup({
      bandwidthKhz,
      frequencyMhz: preset ? preset.frequency : '462.5625',
      ctcssCode,
      squelchLevel: Math.min(8, squelchLevel),
    });
  }, [bandwidthKhz, channel, ctcssCode, getSerialDriver, squelchLevel]);

  const disconnectSerialChip = useCallback(async () => {
    const driver = serialDriverRef.current;
    if (driver) {
      await driver.disconnect();
    }
    setSerialState((prev) => ({ ...prev, connected: false, busy: false, error: null }));
  }, []);

  // Cleanly drive USB radio hardware PTT whenever Gateway Mode receives outbound voice
  useEffect(() => {
    const driver = serialDriverRef.current;
    if (!driver || !driver.isConnected() || !gatewayMode) return;
    void driver.setPtt(activeRx !== null);
  }, [activeRx, gatewayMode]);

  // Persist DSP settings cleanly
  useEffect(() => {
    try {
      const toSave: SavedPrefs = {
        callsign,
        channel,
        isPrivate,
        rangeKm,
        area,
        volume,
        radioFilter,
        rogerBeep,
        ctcssCode,
        voxThreshold,
        voxHangMs,
        voxWakeTone,
        agcEnabled,
        bandwidthKhz,
        squelchLevel,
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
    } catch {
      // ignore storage errors
    }
  }, [
    agcEnabled,
    area,
    bandwidthKhz,
    callsign,
    channel,
    ctcssCode,
    isPrivate,
    radioFilter,
    rangeKm,
    rogerBeep,
    squelchLevel,
    volume,
    voxHangMs,
    voxThreshold,
    voxWakeTone,
  ]);

  // Ensure serial port closes on unmount
  useEffect(() => {
    return () => {
      if (serialDriverRef.current) {
        void serialDriverRef.current.disconnect();
      }
    };
  }, []);

  return {
    connectionState,
    selfId,
    callsign,
    channel,
    isPrivate,
    rangeKm,
    area,
    volume,
    muted,
    radioFilter,
    rogerBeep,
    ctcssCode,
    gatewayMode,
    voxThreshold,
    voxHangMs,
    voxWakeTone,
    voxInputLevel,
    voxState,
    agcEnabled,
    bandwidthKhz,
    squelchLevel,
    serialState,
    locationState,
    locationError,
    hasLocation: coords !== null,
    peers,
    occupancy,
    onlineTotal,
    history,
    activeRx,
    txMode,
    txElapsedSec,
    micLevel,
    rxLevel,
    errorBanner,
    busyNotice,
    playingClipId,
    audioUnlocked,
    micReady,
    latencyMs,
    getAudioWaveform: () => getEngine().readOutputWaveform(),
    getSpectrumData: () => getEngine().readSpectrumData(),
    unlockAudio,
    startTransmit,
    stopTransmit,
    startMicCheck,
    finishMicCheck,
    playClip,
    selectPresetChannel,
    joinPrivateChannel,
    setCallsign,
    setRangeKm,
    setArea,
    enableLocation,
    disableLocation,
    setVolume,
    toggleMute,
    toggleRadioFilter,
    toggleRogerBeep,
    setCtcssCode,
    setAgcEnabled,
    setBandwidthKhz,
    setSquelchLevel,
    connectSerialChip,
    disconnectSerialChip,
    syncSerialChip,
    setVoxThreshold: (val: number) => setVoxThresholdState(Math.max(0.02, Math.min(0.45, val))),
    setVoxHangMs: (val: number) => setVoxHangMsState(val),
    toggleVoxWakeTone: () => setVoxWakeToneState((p) => !p),
    toggleGatewayMode,
    disableGatewayMode,
    clearError: () => setErrorBanner(null),
  };
}
