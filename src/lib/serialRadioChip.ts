// WebSerial driver for real SA818 / DRA818 / AT1846S-based UHF/VHF walkie-talkie modules.
// Uses the standard AT+DMO UART protocol (9600 8N1) and RTS line for hardware PTT keying.

interface SerialPortSignals {
  dataTerminalReady?: boolean;
  requestToSend?: boolean;
  break?: boolean;
}

interface SerialPortLike {
  open(options: { baudRate: number; dataBits?: number; stopBits?: number; parity?: string }): Promise<void>;
  close(): Promise<void>;
  setSignals(signals: SerialPortSignals): Promise<void>;
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
}

interface SerialLike {
  requestPort(): Promise<SerialPortLike>;
}

export interface SerialChipState {
  supported: boolean;
  connected: boolean;
  busy: boolean;
  lastResponse: string;
  error: string | null;
  log: string[];
}

export function isWebSerialSupported(): boolean {
  return typeof navigator !== 'undefined' && 'serial' in navigator;
}

function formatCtcssParam(code: number): string {
  const clamped = Math.max(0, Math.min(38, Math.round(code)));
  return String(clamped).padStart(4, '0');
}

function formatFreqParam(mhzString: string): string {
  const val = parseFloat(mhzString);
  if (!Number.isFinite(val)) return '462.5625';
  return val.toFixed(4);
}

export class SerialRadioChipDriver {
  private port: SerialPortLike | null = null;
  private writer: WritableStreamDefaultWriter<Uint8Array> | null = null;
  private reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  private reading = false;
  private encoder = new TextEncoder();
  private decoder = new TextDecoder();
  private rxBuffer = '';
  private logLines: string[] = [];
  private onLogChange?: (log: string[], lastResponse: string) => void;

  constructor(onLogChange?: (log: string[], lastResponse: string) => void) {
    this.onLogChange = onLogChange;
  }

  private pushLog(entry: string, lastResp?: string): void {
    const time = new Date().toLocaleTimeString([], {
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    this.logLines = [`${time}  ${entry}`, ...this.logLines].slice(0, 12);
    this.onLogChange?.(this.logLines, lastResp ?? entry);
  }

  public isConnected(): boolean {
    return this.port !== null;
  }

  public async connect(): Promise<{ ok: boolean; error?: string }> {
    if (!isWebSerialSupported()) {
      return {
        ok: false,
        error: 'WebSerial is only supported in desktop Chrome, Edge, or Opera over HTTPS.',
      };
    }
    try {
      const serial = (navigator as unknown as { serial: SerialLike }).serial;
      const port = await serial.requestPort();
      await port.open({ baudRate: 9600, dataBits: 8, stopBits: 1, parity: 'none' });
      this.port = port;
      if (port.writable) {
        this.writer = port.writable.getWriter();
      }
      if (port.readable) {
        this.reader = port.readable.getReader();
        this.reading = true;
        void this.readLoop();
      }
      // Make sure PTT line starts released
      await this.setPtt(false);
      this.pushLog('Port opened (9600 8N1)');
      await this.sendCommand('AT+DMOCONNECT');
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to open serial port.';
      if (msg.toLowerCase().includes('no port selected')) {
        return { ok: false, error: 'No USB radio port selected.' };
      }
      return { ok: false, error: msg };
    }
  }

  private async readLoop(): Promise<void> {
    while (this.reading && this.reader) {
      try {
        const { value, done } = await this.reader.read();
        if (done) break;
        if (!value) continue;
        this.rxBuffer += this.decoder.decode(value, { stream: true });
        let idx = this.rxBuffer.indexOf('\n');
        while (idx !== -1) {
          const line = this.rxBuffer.slice(0, idx).replace(/\r/g, '').trim();
          this.rxBuffer = this.rxBuffer.slice(idx + 1);
          if (line) {
            this.pushLog(`RX  ${line}`, line);
          }
          idx = this.rxBuffer.indexOf('\n');
        }
      } catch {
        break;
      }
    }
  }

  public async sendCommand(cmd: string): Promise<boolean> {
    if (!this.writer) return false;
    try {
      const payload = this.encoder.encode(`${cmd}\r\n`);
      await this.writer.write(payload);
      this.pushLog(`TX  ${cmd}`);
      return true;
    } catch {
      this.pushLog(`ERR Failed to write ${cmd}`);
      return false;
    }
  }

  public async tuneGroup(params: {
    bandwidthKhz: 12.5 | 25;
    frequencyMhz: string;
    ctcssCode: number;
    squelchLevel: number;
  }): Promise<boolean> {
    const bw = params.bandwidthKhz === 25 ? 1 : 0;
    const freq = formatFreqParam(params.frequencyMhz);
    const ctcss = formatCtcssParam(params.ctcssCode);
    const sql = Math.max(0, Math.min(8, Math.round(params.squelchLevel)));
    // SA818 / DRA818 format: AT+DMOSETGROUP=BW,TX_F,RX_F,Tx_subaudio,SQ,Rx_subaudio
    return this.sendCommand(`AT+DMOSETGROUP=${bw},${freq},${freq},${ctcss},${sql},${ctcss}`);
  }

  public async setVolume(level1To8: number): Promise<boolean> {
    const v = Math.max(1, Math.min(8, Math.round(level1To8)));
    return this.sendCommand(`AT+DMOSETVOLUME=${v}`);
  }

  public async setPtt(active: boolean): Promise<void> {
    if (!this.port) return;
    try {
      await this.port.setSignals({ requestToSend: active, dataTerminalReady: active });
      this.pushLog(active ? 'PTT KEYED (RTS high)' : 'PTT RELEASED (RTS low)');
    } catch {
      // ignore if USB adapter doesn't expose modem control lines
    }
  }

  public async disconnect(): Promise<void> {
    this.reading = false;
    try {
      if (this.port) {
        await this.port.setSignals({ requestToSend: false, dataTerminalReady: false });
      }
    } catch {
      // ignore
    }
    try {
      if (this.reader) {
        await this.reader.cancel();
        this.reader.releaseLock();
        this.reader = null;
      }
    } catch {
      // ignore
    }
    try {
      if (this.writer) {
        this.writer.releaseLock();
        this.writer = null;
      }
    } catch {
      // ignore
    }
    try {
      if (this.port) {
        await this.port.close();
        this.port = null;
      }
    } catch {
      // ignore
    }
    this.pushLog('Disconnected');
  }
}
