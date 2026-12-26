import { useEffect, useState } from 'react';
import { PRESET_CHANNELS, sanitizeChannelCode } from './types/radio';
import { useWalkieTalkie } from './lib/useWalkieTalkie';
import { ChannelPanel } from './components/ChannelPanel';
import { TransceiverUnit } from './components/TransceiverUnit';
import { ActivityPanel } from './components/ActivityPanel';
import { GatewayPanel } from './components/GatewayPanel';
import { InviteButton } from './components/InviteButton';

type MobileTab = 'radio' | 'channels' | 'nearby';

export default function App() {
  const radio = useWalkieTalkie();
  const [mobileTab, setMobileTab] = useState<MobileTab>('radio');
  const [gatewayPanelOpen, setGatewayPanelOpen] = useState<boolean>(false);

  // Support direct channel join via shared link (?ch=CH-03 or ?ch=CREW-42&mode=private)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const chParam = params.get('ch');
    if (!chParam) return;
    const cleaned = sanitizeChannelCode(chParam);
    if (!cleaned) return;
    const isPrivateParam = params.get('mode') === 'private';
    if (isPrivateParam) {
      radio.joinPrivateChannel(cleaned);
    } else if (PRESET_CHANNELS.some((p) => p.id === cleaned)) {
      radio.selectPresetChannel(cleaned);
    }
    // run only once on initial mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Spacebar push-to-talk shortcut (ignored when typing inside inputs)
  useEffect(() => {
    const isEditable = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      const tag = target.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || isEditable(e.target)) return;
      e.preventDefault();
      void radio.startTransmit();
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || isEditable(e.target)) return;
      e.preventDefault();
      radio.stopTransmit();
    };

    const handleBlur = () => {
      radio.stopTransmit();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleBlur);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleBlur);
    };
  }, [radio.startTransmit, radio.stopTransmit]);

  const inRangeCount = radio.peers.filter((p) => p.inRange).length;
  const hasGatewayInRoom = radio.peers.some((p) => p.isGateway);

  const handleNav = (tab: MobileTab) => {
    setMobileTab(tab);
    if (window.innerWidth >= 1024) {
      const el = document.getElementById(`panel-${tab}`);
      if (el) {
        el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      }
    }
  };

  return (
    <div className="min-h-screen bg-chassis text-ink flex flex-col">
      {/* Three-Zone Top Bar */}
      <header className="sticky top-0 z-30 border-b border-line bg-chassis/95 backdrop-blur-sm">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between gap-8 px-4 sm:px-6">
          <a
            href="/"
            className="font-display text-lg font-bold tracking-tight text-ink whitespace-nowrap shrink-0"
          >
            FieldTalk
          </a>

          <nav
            className="flex items-center gap-5 sm:gap-7 text-sm font-medium"
            aria-label="Primary"
          >
            <button
              type="button"
              onClick={() => handleNav('radio')}
              className={`min-h-[40px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                mobileTab === 'radio'
                  ? 'text-ink underline underline-offset-8 decoration-2 decoration-signal lg:no-underline'
                  : 'text-ink-muted hover:text-ink lg:text-ink'
              }`}
            >
              Radio
            </button>
            <button
              type="button"
              onClick={() => handleNav('channels')}
              className={`min-h-[40px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                mobileTab === 'channels'
                  ? 'text-ink underline underline-offset-8 decoration-2 decoration-signal lg:no-underline'
                  : 'text-ink-muted hover:text-ink lg:text-ink-muted'
              }`}
            >
              Channels
            </button>
            <button
              type="button"
              onClick={() => handleNav('nearby')}
              className={`min-h-[40px] whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                mobileTab === 'nearby'
                  ? 'text-ink underline underline-offset-8 decoration-2 decoration-signal lg:no-underline'
                  : 'text-ink-muted hover:text-ink lg:text-ink-muted'
              }`}
            >
              Nearby ({radio.peers.length})
            </button>
          </nav>

          <div className="shrink-0">
            <InviteButton channel={radio.channel} isPrivate={radio.isPrivate} label="Invite" />
          </div>
        </div>
      </header>

      {/* Main Precision Radio Console */}
      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-5 sm:px-6 sm:py-7">
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:items-start">
          {/* Left Column: Channels & Area Range */}
          <div
            id="panel-channels"
            className={`lg:col-span-3 ${
              mobileTab === 'channels' ? 'block' : 'hidden lg:block'
            }`}
          >
            <ChannelPanel
              channel={radio.channel}
              isPrivate={radio.isPrivate}
              occupancy={radio.occupancy}
              rangeKm={radio.rangeKm}
              area={radio.area}
              ctcssCode={radio.ctcssCode}
              locationState={radio.locationState}
              locationError={radio.locationError}
              hasLocation={radio.hasLocation}
              onSelectPreset={(id) => {
                radio.selectPresetChannel(id);
                setMobileTab('radio');
              }}
              onJoinPrivate={(code) => {
                const ok = radio.joinPrivateChannel(code);
                if (ok) setMobileTab('radio');
                return ok;
              }}
              onChangeRange={radio.setRangeKm}
              onSaveArea={radio.setArea}
              onChangeCtcss={radio.setCtcssCode}
              onEnableLocation={radio.enableLocation}
              onDisableLocation={radio.disableLocation}
            />
          </div>

          {/* Center Column: Primary Handheld Transceiver */}
          <div
            id="panel-radio"
            className={`lg:col-span-5 ${
              mobileTab === 'radio' ? 'block' : 'hidden lg:block'
            }`}
          >
            <TransceiverUnit
              connectionState={radio.connectionState}
              callsign={radio.callsign}
              channel={radio.channel}
              isPrivate={radio.isPrivate}
              rangeKm={radio.rangeKm}
              ctcssCode={radio.ctcssCode}
              gatewayMode={radio.gatewayMode}
              gatewayPanelOpen={gatewayPanelOpen}
              hasGatewayInRoom={hasGatewayInRoom}
              hasLocation={radio.hasLocation}
              inRangeCount={inRangeCount}
              onlineTotal={radio.onlineTotal}
              activeRx={radio.activeRx}
              txMode={radio.txMode}
              txElapsedSec={radio.txElapsedSec}
              micLevel={radio.micLevel}
              rxLevel={radio.rxLevel}
              volume={radio.volume}
              muted={radio.muted}
              radioFilter={radio.radioFilter}
              rogerBeep={radio.rogerBeep}
              busyNotice={radio.busyNotice}
              errorBanner={radio.errorBanner}
              audioUnlocked={radio.audioUnlocked}
              latencyMs={radio.latencyMs}
              getAudioWaveform={radio.getAudioWaveform}
              onUnlockAudio={() => void radio.unlockAudio()}
              onStartTx={() => void radio.startTransmit()}
              onStopTx={radio.stopTransmit}
              onStartMicCheck={() => void radio.startMicCheck()}
              onFinishMicCheck={radio.finishMicCheck}
              onSaveCallsign={radio.setCallsign}
              onChangeVolume={radio.setVolume}
              onToggleMute={radio.toggleMute}
              onToggleRadioFilter={radio.toggleRadioFilter}
              onToggleRogerBeep={radio.toggleRogerBeep}
              onToggleGatewayPanel={() => {
                setGatewayPanelOpen((prev) => {
                  const next = !prev;
                  if (next) {
                    window.setTimeout(() => {
                      document.getElementById('panel-gateway')?.scrollIntoView({
                        behavior: 'smooth',
                        block: 'nearest',
                      });
                    }, 40);
                  }
                  return next;
                });
              }}
              onClearError={radio.clearError}
            />
          </div>

          {/* Right Column: Area Plot, Nearby Units & Recent Calls */}
          <div
            id="panel-nearby"
            className={`lg:col-span-4 ${
              mobileTab === 'nearby' ? 'block' : 'hidden lg:block'
            }`}
          >
            <ActivityPanel
              peers={radio.peers}
              history={radio.history}
              rangeKm={radio.rangeKm}
              isPrivate={radio.isPrivate}
              hasLocation={radio.hasLocation}
              channel={radio.channel}
              selfId={radio.selfId}
              playingClipId={radio.playingClipId}
              onPlayClip={(id) => void radio.playClip(id)}
            />
          </div>
        </div>

        {/* Digital Radio DSP Chip & RF Gateway Bridge Panel */}
        {gatewayPanelOpen ? (
          <div id="panel-gateway" className="mt-5">
            <GatewayPanel
              channel={radio.channel}
              isPrivate={radio.isPrivate}
              txMode={radio.txMode}
              isReceiving={radio.activeRx !== null}
              gatewayMode={radio.gatewayMode}
              voxState={radio.voxState}
              voxInputLevel={radio.voxInputLevel}
              voxThreshold={radio.voxThreshold}
              voxHangMs={radio.voxHangMs}
              voxWakeTone={radio.voxWakeTone}
              ctcssCode={radio.ctcssCode}
              agcEnabled={radio.agcEnabled}
              bandwidthKhz={radio.bandwidthKhz}
              squelchLevel={radio.squelchLevel}
              serialState={radio.serialState}
              errorBanner={radio.errorBanner}
              getSpectrumData={radio.getSpectrumData}
              onToggleGateway={() => void radio.toggleGatewayMode()}
              onChangeThreshold={radio.setVoxThreshold}
              onChangeHangMs={radio.setVoxHangMs}
              onToggleWakeTone={radio.toggleVoxWakeTone}
              onChangeCtcss={radio.setCtcssCode}
              onChangeAgc={radio.setAgcEnabled}
              onChangeBandwidth={radio.setBandwidthKhz}
              onChangeSquelch={radio.setSquelchLevel}
              onConnectSerial={() => void radio.connectSerialChip()}
              onDisconnectSerial={() => void radio.disconnectSerialChip()}
              onSyncSerial={() => void radio.syncSerialChip()}
              onClose={() => setGatewayPanelOpen(false)}
            />
          </div>
        ) : null}
      </main>

      {/* Quiet Footer */}
      <footer className="border-t border-line/70 py-4 px-4 sm:px-6">
        <div className="mx-auto max-w-7xl flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-ink-muted">
          <span>FieldTalk uses live internet voice streaming with rounded 1 km area matching.</span>
          <span className="font-mono tabular-nums">No account required</span>
        </div>
      </footer>
    </div>
  );
}
