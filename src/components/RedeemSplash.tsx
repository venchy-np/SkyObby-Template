import { REDEEM_META } from '../game/redeems';
import { RedeemKind, RedeemToast } from '../game/types';

interface RedeemSplashProps {
  toast: RedeemToast | null;
}

function RedeemIcon({ kind }: { kind: RedeemKind }) {
  if (kind === 'tnt') {
    return (
      <svg
        width="34"
        height="34"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0 drop-shadow-[0_2px_4px_rgba(0,0,0,0.4)]"
      >
        {/* Isometric top cap */}
        <polygon points="16,3 28,9 16,15 4,9" fill="#991b1b" />
        <polygon points="16,4.5 25.5,9 16,13.5 6.5,9" fill="#dc2626" />
        <rect x="14.5" y="7.5" width="3" height="2.5" fill="#d1d5db" />
        {/* Left face */}
        <polygon points="4,9 16,15 16,29 4,23" fill="#b91c1c" />
        <polygon points="6,10 8,11 8,25 6,24" fill="#dc2626" />
        <polygon points="10,12 12,13 12,27 10,26" fill="#dc2626" />
        <polygon points="4,14 16,20 16,24.2 4,18.2" fill="#f3f4f6" />
        {/* Right face */}
        <polygon points="16,15 28,9 28,23 16,29" fill="#991b1b" />
        <polygon points="19,13.5 21,12.5 21,26.5 19,27.5" fill="#b91c1c" />
        <polygon points="23,11.5 25,10.5 25,24.5 23,25.5" fill="#b91c1c" />
        <polygon points="16,20 28,14 28,18.2 16,24.2" fill="#e5e7eb" />
        {/* Crisp tiny TNT letters on both isometric bands */}
        <path
          d="M5.6 15.8l2.8 1.4m-1.4-.7v2.4M9.4 17.7v2.5l1.8-1.6v2.5M12.2 19.1l2.6 1.3m-1.3-.6v2.4"
          stroke="#111827"
          strokeWidth="1.05"
          strokeLinecap="square"
        />
        <path
          d="M17.2 20.5l2.6-1.3m-1.3.7v2.3M21 18.6v2.4l1.8-3.3v2.4M24 17.1l2.6-1.3m-1.3.7v2.3"
          stroke="#111827"
          strokeWidth="1.05"
          strokeLinecap="square"
        />
      </svg>
    );
  }

  if (kind === 'meteor') {
    return (
      <svg
        width="34"
        height="34"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className="shrink-0 drop-shadow-[0_2px_6px_rgba(255,106,0,0.45)]"
      >
        <path d="M12 10L26 3L22 15L29 8L21 20L10 17Z" fill="#ff7b00" />
        <path d="M14 12L25 5L19 16L13 15Z" fill="#fde047" />
        <polygon
          points="7,16 12,13 18,15 20,21 16,27 9,27 5,22"
          fill="#3b231d"
          stroke="#ff6a00"
          strokeWidth="1.6"
        />
        <path d="M9 18l4 2-2 4M14 17l3 4" stroke="#ff9500" strokeWidth="1.5" strokeLinecap="round" />
      </svg>
    );
  }

  return (
    <svg
      width="34"
      height="34"
      viewBox="0 0 32 32"
      fill="none"
      aria-hidden="true"
      className="shrink-0 drop-shadow-[0_2px_6px_rgba(34,211,238,0.45)]"
    >
      <path d="M4 11h8M2 16h7M5 21h6" stroke="#67e8f9" strokeWidth="2" strokeLinecap="round" />
      <polygon
        points="19,4 11,17 17,17 14,28 25,14 18.5,14"
        fill="#22d3ee"
        stroke="#fef08a"
        strokeWidth="1.4"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function RedeemSplash({ toast }: RedeemSplashProps) {
  if (!toast) return null;
  const meta = REDEEM_META[toast.kind];

  return (
    <div
      key={toast.id}
      data-testid="redeem-splash"
      role="status"
      aria-live="polite"
      className="animate-redeem pointer-events-none fixed top-[28%] right-3 z-20 sm:right-6"
    >
      <div className="relative flex items-center gap-3 rounded-2xl border border-white/20 bg-[rgba(24,33,48,0.91)] px-4 py-2.5 shadow-[0_12px_30px_rgba(12,24,48,0.36)]">
        {/* Crisp 3-line comic pop ticks matching reference image */}
        <svg
          width="28"
          height="28"
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
          className="pointer-events-none absolute -top-5 -left-4"
        >
          <path
            d="M17 3.5L18.5 9.5M7.5 6.5L12 11.5M3.5 15.5L9.5 16.5"
            stroke="#ffffff"
            strokeWidth="2.6"
            strokeLinecap="round"
          />
        </svg>

        <RedeemIcon kind={toast.kind} />

        <div className="flex flex-col text-left leading-tight">
          <span className="text-[14px] font-bold tracking-tight text-white">
            @{toast.username}
          </span>
          <span className="text-[14px] font-semibold text-white/95">
            redeemed
            <strong
              className="font-display ml-1 font-bold tracking-wide"
              style={{ color: meta.accentColor }}
            >
              {toast.label}
            </strong>
          </span>
        </div>
      </div>
    </div>
  );
}
