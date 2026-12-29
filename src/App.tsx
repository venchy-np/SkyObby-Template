import { useEffect, useRef, useState } from 'react';
import { GameHud } from './components/GameHud';
import { RedeemSplash } from './components/RedeemSplash';
import { StatusModal } from './components/StatusModal';
import { TitleOverlay } from './components/TitleOverlay';
import { ObbyEngine } from './game/ObbyEngine';
import { HudSnapshot, RedeemKind } from './game/types';

const INITIAL_HUD: HudSnapshot = {
  phase: 'title',
  stage: 1,
  stageName: 'Crimson Start',
  stageProgress: 0,
  jumps: 0,
  bestJumps: 0,
  elapsedSeconds: 0,
  falls: 0,
  muted: false,
  checkpointToast: null,
  activeRedeemToast: null,
  speedBoostRemaining: 0,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<ObbyEngine | null>(null);
  const [hud, setHud] = useState<HudSnapshot>(INITIAL_HUD);

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new ObbyEngine(container, (snapshot) => {
      setHud(snapshot);
    });
    engineRef.current = engine;

    return () => {
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  const handleTestRedeem = (kind: RedeemKind) => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.resumeGame();
    engine.triggerRedeem(kind, 'example');
  };

  return (
    <main className="relative h-full w-full overflow-hidden bg-[#6ab5ff]">
      {/* Isolated WebGL canvas mount container (never torn down on HUD updates) */}
      <div
        ref={mountRef}
        className="h-full w-full"
        aria-label="3D Sky Obby game viewport"
      />

      {hud.phase === 'title' && (
        <TitleOverlay onStart={() => engineRef.current?.startGame()} />
      )}

      {hud.phase === 'playing' && (
        <>
          <GameHud
            hud={hud}
            onRestart={() => engineRef.current?.restartGame()}
            onPause={() => engineRef.current?.pauseGame()}
          />
          <RedeemSplash toast={hud.activeRedeemToast} />
        </>
      )}

      {(hud.phase === 'paused' || hud.phase === 'gameover') && (
        <StatusModal
          hud={hud}
          onResume={() => engineRef.current?.resumeGame()}
          onRestart={() => engineRef.current?.restartGame()}
          onTitle={() => engineRef.current?.returnToTitle()}
          onTriggerRedeem={handleTestRedeem}
        />
      )}
    </main>
  );
}
