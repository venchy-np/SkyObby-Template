import { Flame, Play, RotateCcw, Sparkles, Zap } from 'lucide-react';
import { HudSnapshot, RedeemKind } from '../game/types';

interface StatusModalProps {
  hud: HudSnapshot;
  onResume: () => void;
  onRestart: () => void;
  onTitle: () => void;
  onTriggerRedeem: (kind: RedeemKind) => void;
}

export function StatusModal({
  hud,
  onResume,
  onRestart,
  onTitle,
  onTriggerRedeem,
}: StatusModalProps) {
  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-[rgba(14,42,88,0.44)] p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Game Paused"
    >
      <div className="w-full max-w-[350px] rounded-3xl border-2 border-white bg-[rgba(255,255,255,0.96)] p-6 text-center text-[#13284d] shadow-[0_24px_60px_rgba(12,38,84,0.34)]">
        <h2 className="font-display text-3xl font-bold text-[#13284d]">Paused</h2>
        <p className="mt-1 text-sm font-medium text-[#526d99]">
          Stage {hud.stage} · {hud.stageName}
        </p>

        {/* Live Chat Redeem Test Section (ready for future YouTube Live Chat hookup) */}
        <div className="mt-5 rounded-2xl border border-[#dce8fa] bg-[#f3f7ff] p-3 text-left">
          <div className="mb-2 flex items-center justify-between">
            <span className="text-[11px] font-bold tracking-wider text-[#4b6796] uppercase">
              Live Chat Test Redeems
            </span>
            <span className="text-[10px] font-semibold text-[#758eb8]">YT Chat</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => onTriggerRedeem('tnt')}
              className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-[#ffd4d1] bg-white px-2 py-2 text-[#c92a22] shadow-xs transition-colors hover:bg-[#fff2f0] active:scale-[0.98]"
            >
              <Sparkles className="h-4 w-4 text-[#ef4444]" />
              <span className="font-mono-num text-[11px] font-bold">!tnt</span>
            </button>
            <button
              type="button"
              onClick={() => onTriggerRedeem('meteor')}
              className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-[#ffe1c4] bg-white px-2 py-2 text-[#c2540a] shadow-xs transition-colors hover:bg-[#fff6ed] active:scale-[0.98]"
            >
              <Flame className="h-4 w-4 text-[#f97316]" />
              <span className="font-mono-num text-[11px] font-bold">!meteor</span>
            </button>
            <button
              type="button"
              onClick={() => onTriggerRedeem('speedboost')}
              className="flex cursor-pointer flex-col items-center gap-1 rounded-xl border border-[#bfefff] bg-white px-2 py-2 text-[#087ea4] shadow-xs transition-colors hover:bg-[#effcff] active:scale-[0.98]"
            >
              <Zap className="h-4 w-4 text-[#06b6d4]" />
              <span className="font-mono-num text-[11px] font-bold">!speed</span>
            </button>
          </div>
        </div>

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            onClick={onResume}
            className="font-display flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl border-b-4 border-[#1451bd] bg-[#2072ff] py-3 text-lg font-bold text-white transition-colors hover:bg-[#317dff] active:translate-y-0.5"
          >
            <Play className="h-5 w-5 fill-current" />
            Resume
          </button>

          <button
            type="button"
            onClick={onRestart}
            className="font-display flex w-full cursor-pointer items-center justify-center gap-2 rounded-2xl bg-[#e9f1fc] py-2.5 text-base font-bold text-[#19386b] transition-colors hover:bg-[#dae7fa]"
          >
            <RotateCcw className="h-4 w-4" />
            Restart Course
          </button>

          <button
            type="button"
            onClick={onTitle}
            className="w-full cursor-pointer rounded-xl py-2 text-sm font-semibold text-[#526d99] transition-colors hover:bg-[#f2f6fc] hover:text-[#19386b]"
          >
            Back to Title
          </button>
        </div>
      </div>
    </div>
  );
}
