import { useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { PreviewRedeemDock } from './components/PreviewRedeemDock';
import { RedeemSplash } from './components/RedeemSplash';
import { StatusModal } from './components/StatusModal';
import { StreamStudioDashboard } from './components/StreamStudioDashboard';
import { ObbyEngine } from './game/ObbyEngine';
import { ALL_REDEEM_KINDS } from './game/redeems';
import { drawStreamFrameOverlay, getStreamOutputDimensions } from './game/streamOverlay';
import { HudSnapshot, RedeemKind } from './game/types';
import type { StreamConfig } from './types/desktop';

const INITIAL_HUD: HudSnapshot = {
  phase: 'playing',
  stage: 1,
  stageName: 'Crimson Start',
  stageProgress: 0,
  jumps: 0,
  bestJumps: 0,
  elapsedSeconds: 0,
  falls: 0,
  muted: true,
  checkpointToast: null,
  activeRedeemToast: null,
  mostActiveUser: null,
  speedBoostRemaining: 0,
  hoverBoardRemaining: 0,
  jumpBoostRemaining: 0,
  shieldRemaining: 0,
  flyRemaining: 0,
  eventCooldownRemaining: 0,
  activeEventRemaining: 0,
  exclusiveEventLocked: false,
};

function detectAppMode(): 'studio' | 'output' | 'preview' {
  if (typeof window === 'undefined') return 'preview';
  if (Boolean(window.desktopAPI)) return 'studio';
  const mode = new URLSearchParams(window.location.search).get('mode');
  if (mode === 'studio') return 'studio';
  if (mode === 'output') return 'output';
  return 'preview';
}

function getEnabledCommandsFromConfig(cfg: StreamConfig | null): RedeemKind[] {
  if (!cfg) return [...ALL_REDEEM_KINDS];
  return ALL_REDEEM_KINDS.filter((kind) => {
    if (kind === 'tnt') return cfg.tntEnabled !== false;
    if (kind === 'meteor') return cfg.meteorEnabled !== false;
    if (kind === 'speedboost') return cfg.speedBoostEnabled !== false;
    if (kind === 'hoverboard') return cfg.hoverBoardEnabled !== false;
    if (kind === 'drone') return cfg.droneAttackEnabled !== false;
    if (kind === 'jumpboost') return cfg.jumpBoostEnabled !== false;
    if (kind === 'shield') return cfg.shieldEnabled !== false;
    if (kind === 'fly') return cfg.flyEnabled !== false;
    return true;
  });
}

export default function App() {
  const appMode = detectAppMode();
  const isDesktopStudio = appMode === 'studio';
  const isCleanOutput = appMode === 'output';

  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<ObbyEngine | null>(null);
  const pipeIntervalRef = useRef<number | null>(null);
  const compositorCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const hudRef = useRef<HudSnapshot>(INITIAL_HUD);
  const enabledCommandsRef = useRef<RedeemKind[]>([...ALL_REDEEM_KINDS]);

  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);
  const [enabledCommands, setEnabledCommands] = useState<RedeemKind[]>([...ALL_REDEEM_KINDS]);
  const [studioOverlayOpen, setStudioOverlayOpen] = useState(false);
  const [desktopStreamActive, setDesktopStreamActive] = useState(false);

  // In Desktop .AppImage mode, only boot WebGL offscreen while actively streaming gamewindow frames (saves RAM when idle!).
  // In AI Studio web preview & ?mode=output, mount and show the live 3D game immediately!
  const shouldRunEngine = !isDesktopStudio || desktopStreamActive;

  useEffect(() => {
    if (!shouldRunEngine) return;
    const container = mountRef.current;
    if (!container) return;

    const engine = new ObbyEngine(container, (snapshot) => {
      hudRef.current = snapshot;
      setHud(snapshot);
    });
    engineRef.current = engine;
    engine.setKeepRunningInBackground(isDesktopStudio);
    // Start muted so preview/stream-only never blasts unwanted background music locally
    engine.setMuted(true);
    engine.startGame();

    return () => {
      if (pipeIntervalRef.current !== null) {
        window.clearInterval(pipeIntervalRef.current);
        pipeIntervalRef.current = null;
      }
      engine.dispose();
      engineRef.current = null;
    };
  }, [shouldRunEngine, isDesktopStudio]);

  const stopFramePipe = () => {
    if (pipeIntervalRef.current !== null) {
      window.clearInterval(pipeIntervalRef.current);
      pipeIntervalRef.current = null;
    }
  };

  const startFramePipe = (config: StreamConfig) => {
    stopFramePipe();
    if (!window.desktopAPI || config.captureSource === 'testsrc') return;
    const fps = Math.max(15, Math.min(30, Number(config.fps) || 30));
    const { width, height } = getStreamOutputDimensions(
      config.resolution,
      config.aspectRatio || '9:16',
    );

    if (!compositorCanvasRef.current) {
      compositorCanvasRef.current = document.createElement('canvas');
    }
    const compCanvas = compositorCanvasRef.current;
    compCanvas.width = width;
    compCanvas.height = height;
    const compCtx = compCanvas.getContext('2d');
    if (!compCtx) return;

    let busy = false;
    let lastFrameBytes: Uint8Array | null = null;
    let lastWriteMs = 0;
    const frameIntervalMs = Math.max(16, Math.round(1000 / fps));

    pipeIntervalRef.current = window.setInterval(() => {
      if (busy) {
        // Keep FFmpeg's image2pipe clock fed steadily without flooding IPC while WebGL/encoder is busy
        const now = performance.now();
        if (lastFrameBytes && window.desktopAPI && now - lastWriteMs >= 100) {
          lastWriteMs = now;
          void window.desktopAPI.writeStreamFrame(lastFrameBytes);
        }
        return;
      }

      const engine = engineRef.current;
      const gameCanvas = engine?.getCanvas();
      if (!engine || !gameCanvas || gameCanvas.width === 0 || gameCanvas.height === 0) {
        const now = performance.now();
        if (lastFrameBytes && window.desktopAPI && now - lastWriteMs >= 100) {
          lastWriteMs = now;
          void window.desktopAPI.writeStreamFrame(lastFrameBytes);
        }
        return;
      }

      busy = true;
      let toBlobStarted = false;
      try {
        // Render fresh frame synchronously so WebGL drawing buffer is never cleared/black
        engine.renderNow();

        // Composite clean stream output (no buttons) directly onto the piped video frame
        drawStreamFrameOverlay(
          compCtx,
          width,
          height,
          gameCanvas,
          hudRef.current,
          enabledCommandsRef.current,
        );

        toBlobStarted = true;
        compCanvas.toBlob(
          async (blob) => {
            try {
              if (blob && window.desktopAPI) {
                const buf = new Uint8Array(await blob.arrayBuffer());
                if (buf.length > 100) {
                  lastFrameBytes = buf;
                  lastWriteMs = performance.now();
                  await window.desktopAPI.writeStreamFrame(buf);
                }
              }
            } catch (err) {
              console.warn('Frame pipe write error:', err);
            } finally {
              busy = false;
            }
          },
          'image/jpeg',
          0.78,
        );
      } catch (err) {
        console.warn('Frame capture error:', err);
        if (!toBlobStarted) busy = false;
      }
    }, frameIntervalMs);
  };

  const handleConfigChange = (cfg: StreamConfig) => {
    const enabled = getEnabledCommandsFromConfig(cfg);
    enabledCommandsRef.current = enabled;
    setEnabledCommands(enabled);
    if (cfg.eventCooldownSeconds !== undefined) {
      engineRef.current?.setEventCooldownDuration(cfg.eventCooldownSeconds);
    }
    if (!isDesktopStudio) {
      engineRef.current?.setVolume(cfg.gameVolume ?? 80);
    }
  };

  const handleStreamStateChange = (active: boolean, cfg: StreamConfig) => {
    const enabled = getEnabledCommandsFromConfig(cfg);
    enabledCommandsRef.current = enabled;
    setEnabledCommands(enabled);
    if (isDesktopStudio) {
      setDesktopStreamActive(active);
    }
    if (active) {
      // Allow offscreen canvas a tick to mount before piping composited frames
      window.setTimeout(() => startFramePipe(cfg), 180);
    } else {
      stopFramePipe();
    }
  };

  const handleTriggerRedeem = (kind: RedeemKind, username: string, avatarUrl?: string) => {
    const engine = engineRef.current;
    if (!engine) return;
    if (hud.phase === 'paused') engine.resumeGame();
    engine.triggerRedeem(kind, username, avatarUrl);
  };

  const handleToggleMute = () => {
    engineRef.current?.toggleMute();
  };

  // DESKTOP .APPIMAGE MODE: Stream Studio dashboard ONLY (game hidden / offscreen to save RAM)
  if (isDesktopStudio) {
    return (
      <main className="relative h-[100dvh] w-screen overflow-hidden bg-slate-950">
        {desktopStreamActive && (
          <div
            ref={mountRef}
            className="pointer-events-none fixed top-0 left-0 -z-50 h-[720px] w-[1280px] opacity-[0.01]"
            aria-hidden="true"
            tabIndex={-1}
          />
        )}
        <div className="relative z-10 h-full w-full">
          <StreamStudioDashboard
            hud={hud}
            onConfigChange={handleConfigChange}
            onStreamStateChange={handleStreamStateChange}
            onTriggerRedeem={handleTriggerRedeem}
          />
        </div>
        <RedeemSplash toast={hud.activeRedeemToast} />
      </main>
    );
  }

  // DEDICATED CLEAN STREAM OUTPUT (?mode=output): Zero buttons, zero dock — pure smooth stream view
  if (isCleanOutput) {
    return (
      <main className="relative h-[100dvh] w-screen overflow-hidden bg-[#6ab5ff]">
        <div
          ref={mountRef}
          className="h-full w-full"
          aria-label="Sky Obby clean stream output"
        />
        <GameHud hud={hud} showCommandsList enabledCommands={enabledCommands} />
        <RedeemSplash toast={hud.activeRedeemToast} />
      </main>
    );
  }

  // AI STUDIO WEB PREVIEW MODE: Clean top stream view + discreet bottom testing dock + optional Stream Studio overlay
  return (
    <main className="relative h-[100dvh] w-screen overflow-hidden bg-[#6ab5ff]">
      <div
        ref={mountRef}
        className="h-full w-full"
        aria-label="3D Sky Obby live game preview"
      />

      {hud.phase === 'playing' && !studioOverlayOpen && (
        <>
          <GameHud hud={hud} showCommandsList enabledCommands={enabledCommands} />
          <PreviewRedeemDock
            exclusiveLocked={hud.exclusiveEventLocked}
            lockRemaining={Math.max(hud.eventCooldownRemaining, hud.activeEventRemaining)}
            muted={hud.muted}
            onTriggerRedeem={handleTriggerRedeem}
            onToggleMute={handleToggleMute}
            onRestart={() => engineRef.current?.restartGame()}
            onPause={() => engineRef.current?.pauseGame()}
            onOpenStudio={() => setStudioOverlayOpen(true)}
          />
          <RedeemSplash toast={hud.activeRedeemToast} />
        </>
      )}

      {(hud.phase === 'paused' || hud.phase === 'gameover') && !studioOverlayOpen && (
        <StatusModal
          hud={hud}
          onResume={() => engineRef.current?.resumeGame()}
          onRestart={() => engineRef.current?.restartGame()}
          onTitle={() => engineRef.current?.restartGame()}
          onTriggerRedeem={handleTriggerRedeem}
          onOpenConfig={() => setStudioOverlayOpen(true)}
        />
      )}

      {studioOverlayOpen && (
        <>
          <StreamStudioDashboard
            hud={hud}
            isOverlay
            onClose={() => setStudioOverlayOpen(false)}
            onConfigChange={handleConfigChange}
            onStreamStateChange={handleStreamStateChange}
            onTriggerRedeem={handleTriggerRedeem}
          />
          <RedeemSplash toast={hud.activeRedeemToast} />
        </>
      )}
    </main>
  );
}
