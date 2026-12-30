interface TitleOverlayProps {
  onStart: () => void;
  onOpenConfig: () => void;
}

export function TitleOverlay({ onStart, onOpenConfig }: TitleOverlayProps) {
  return (
    <div className="pointer-events-none fixed inset-0 z-20 flex flex-col justify-between p-6 sm:p-10">
      {/* Upper calm-sky title lockup & single primary CTA */}
      <div className="flex flex-col items-center pt-2 sm:pt-5">
        {/* Custom blocky sky-emblem SVG title */}
        <svg
          viewBox="0 0 480 124"
          className="h-auto w-[min(420px,82vw)] drop-shadow-[0_8px_18px_rgba(18,52,112,0.28)]"
          role="img"
          aria-label="Sky Obby"
        >
          {/* Floating accent cubes framing the emblem */}
          <rect x="26" y="28" width="20" height="20" rx="4" fill="#f42c3c" stroke="#ffffff" strokeWidth="3" transform="rotate(-14 36 38)" />
          <rect x="434" y="24" width="18" height="18" rx="4" fill="#2072ff" stroke="#ffffff" strokeWidth="3" transform="rotate(16 443 33)" />
          <rect x="418" y="76" width="13" height="13" rx="3" fill="#facc15" stroke="#ffffff" strokeWidth="2.5" transform="rotate(-10 424 82)" />
          <rect x="48" y="78" width="12" height="12" rx="3" fill="#25c95d" stroke="#ffffff" strokeWidth="2.5" transform="rotate(12 54 84)" />

          {/* Main title with crisp blocky white outline and deep cobalt extrusion */}
          <text
            x="240"
            y="84"
            textAnchor="middle"
            fill="#143a7a"
            stroke="#143a7a"
            strokeWidth="16"
            strokeLinejoin="round"
            style={{
              fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
              fontSize: '74px',
              fontWeight: 700,
              letterSpacing: '2px',
            }}
          >
            SKY OBBY
          </text>
          <text
            x="240"
            y="78"
            textAnchor="middle"
            fill="#ffffff"
            stroke="#ffffff"
            strokeWidth="12"
            strokeLinejoin="round"
            style={{
              fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
              fontSize: '74px',
              fontWeight: 700,
              letterSpacing: '2px',
            }}
          >
            SKY OBBY
          </text>
          <text
            x="240"
            y="78"
            textAnchor="middle"
            fill="#173f85"
            style={{
              fontFamily: "'Fredoka', 'Plus Jakarta Sans', sans-serif",
              fontSize: '74px',
              fontWeight: 700,
              letterSpacing: '2px',
            }}
          >
            SKY OBBY
          </text>
          {/* Vibrant color accents echoing the obstacle path */}
          <rect x="132" y="96" width="44" height="8" rx="4" fill="#f42c3c" />
          <rect x="184" y="96" width="44" height="8" rx="4" fill="#2072ff" />
          <rect x="236" y="96" width="44" height="8" rx="4" fill="#933dff" />
          <rect x="288" y="96" width="44" height="8" rx="4" fill="#25c95d" />
        </svg>

        <div className="pointer-events-auto mt-5 flex flex-col items-center gap-3">
          <button
            type="button"
            data-start="true"
            onClick={onStart}
            className="font-display cursor-pointer rounded-2xl border-b-[5px] border-[#b71928] bg-[#f42c3c] px-11 py-3.5 text-2xl font-bold tracking-wide text-white shadow-[0_10px_24px_rgba(18,52,112,0.30)] transition-transform duration-150 hover:scale-[1.03] hover:bg-[#ff3b4a] active:translate-y-0.5 active:border-b-[3px] focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-white"
          >
            PLAY
          </button>
          <button
            type="button"
            onClick={onOpenConfig}
            className="cursor-pointer rounded-xl bg-[rgba(255,255,255,0.22)] px-5 py-2 text-sm font-bold text-white backdrop-blur-md hover:bg-[rgba(255,255,255,0.32)] transition-colors shadow-sm"
          >
            ⚙️ Stream & FFmpeg Settings
          </button>
        </div>
      </div>

      {/* Flat borderless inline control hint along bottom safe margin */}
      <div className="flex justify-center pb-1">
        <p className="text-center text-xs font-semibold tracking-wide text-white sm:text-sm [text-shadow:0_2px_6px_rgba(15,44,96,0.62)]">
          Auto-Play Obby &nbsp;·&nbsp; Live Events: !tnt &nbsp; !meteor &nbsp; !speed &nbsp;·&nbsp; Esc Pause
        </p>
      </div>
    </div>
  );
}
