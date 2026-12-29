import { Pause, RotateCcw } from 'lucide-react';
import { HudSnapshot } from '../game/types';

interface GameHudProps {
  hud: HudSnapshot;
  onRestart: () => void;
  onPause: () => void;
}

export function GameHud({ hud, onRestart, onPause }: GameHudProps) {
  return (
    <div className="pointer-events-none fixed inset-0 z-10 flex flex-col justify-between p-3 sm:p-4">
      {/* Top perimeter row */}
      <div className="flex items-start justify-between gap-3">
        {/* Top-Left: Compact Stage card */}
        <div
          className="flex min-w-[118px] max-w-[172px] flex-col gap-1 rounded-xl border border-white/80 bg-[rgba(255,255,255,0.90)] px-3 py-1.5 text-[#13284d] shadow-[0_4px_14px_rgba(18,52,112,0.14)]"
          aria-label={`Stage ${hud.stage}: ${hud.stageName}`}
        >
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-baseline gap-1">
              <span className="text-[10px] font-bold tracking-wider text-[#4d6a99] uppercase">
                Stage
              </span>
              <span
                className="font-display font-mono-num text-base leading-none font-bold text-[#13284d]"
                data-testid="hud-stage"
              >
                {hud.stage}
              </span>
            </div>
            <span className="truncate text-[10px] font-semibold text-[#476391]">
              {hud.stageName}
            </span>
          </div>

          {/* Slim stage progress indicator */}
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-[#dce8fa]">
            <div
              className="h-full rounded-full bg-[#2072ff] transition-[width] duration-200 ease-out"
              style={{ width: `${Math.max(6, hud.stageProgress)}%` }}
            />
          </div>
        </div>

        {/* Top-Right: Compact Restart & Pause buttons only */}
        <div className="pointer-events-auto flex items-center gap-1.5">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onRestart();
            }}
            aria-label="Restart course"
            title="Restart (R)"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/80 bg-[rgba(255,255,255,0.90)] text-[#1a3461] shadow-[0_4px_12px_rgba(18,52,112,0.14)] transition-colors hover:bg-white sm:h-9 sm:w-9"
          >
            <RotateCcw className="h-4 w-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onPause();
            }}
            aria-label="Pause game"
            title="Pause (Esc)"
            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-xl border border-white/80 bg-[rgba(255,255,255,0.90)] text-[#1a3461] shadow-[0_4px_12px_rgba(18,52,112,0.14)] transition-colors hover:bg-white sm:h-9 sm:w-9"
          >
            <Pause className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Transient checkpoint notification banner */}
      {hud.checkpointToast && (
        <div
          key={hud.checkpointToast.id}
          className="animate-toast fixed top-16 left-1/2 z-20 flex flex-col items-center rounded-2xl border-2 border-white bg-[#25c95d] px-5 py-2 text-white shadow-[0_10px_28px_rgba(16,66,42,0.28)]"
          role="status"
          aria-live="polite"
        >
          <span className="text-[10px] font-bold tracking-widest uppercase opacity-90">
            Checkpoint Reached
          </span>
          <span className="font-display text-base font-bold leading-tight">
            Stage {hud.checkpointToast.stage}: {hud.checkpointToast.name}
          </span>
        </div>
      )}
    </div>
  );
}
