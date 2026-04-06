import { useLocation } from "wouter";

function WolfGearIcon({ size = 36 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 22 22" fill="none">
      <circle cx="11" cy="11" r="6" fill="rgba(4,6,10,0.95)" stroke="rgba(207,164,92,0.5)" strokeWidth="0.8" />
      {Array.from({ length: 8 }, (_, i) => {
        const ba = (i / 8) * 2 * Math.PI;
        const rh = 12 * (Math.PI / 180);
        const th = 8 * (Math.PI / 180);
        const rR = 6;
        const tR = 9.5;
        const p1x = 11 + rR * Math.cos(ba - rh), p1y = 11 + rR * Math.sin(ba - rh);
        const p2x = 11 + tR * Math.cos(ba - th), p2y = 11 + tR * Math.sin(ba - th);
        const p3x = 11 + tR * Math.cos(ba + th), p3y = 11 + tR * Math.sin(ba + th);
        const p4x = 11 + rR * Math.cos(ba + rh), p4y = 11 + rR * Math.sin(ba + rh);
        return (
          <polygon
            key={i}
            points={`${p1x},${p1y} ${p2x},${p2y} ${p3x},${p3y} ${p4x},${p4y}`}
            fill="rgba(207,164,92,0.65)"
          />
        );
      })}
      <circle cx="11" cy="11" r="2.5" fill="rgba(4,6,10,0.95)" stroke="rgba(207,164,92,0.55)" strokeWidth="0.7" />
    </svg>
  );
}

export default function NotFound() {
  const [, setLocation] = useLocation();

  return (
    <div
      className="min-h-screen w-full flex items-center justify-center codex-grid-bg"
      style={{ background: "#040609" }}
    >
      <div
        className="codex-panel rounded-sm w-full max-w-sm mx-4 p-8 text-center"
        style={{ borderColor: "rgba(207,164,92,0.22)" }}
        data-testid="panel-not-found"
      >
        <div className="flex items-center justify-center mb-6">
          <div
            className="w-16 h-16 rounded-sm flex items-center justify-center"
            style={{
              background: "rgba(207,164,92,0.05)",
              border: "1px solid rgba(207,164,92,0.18)",
              boxShadow: "0 0 24px rgba(207,164,92,0.06)",
            }}
          >
            <WolfGearIcon size={36} />
          </div>
        </div>

        <div className="codex-badge-hardlock mb-5" style={{ justifyContent: "center" }}>
          ERR — 404
        </div>

        <h1
          className="font-orbitron text-base font-bold tracking-[0.12em] uppercase mb-3"
          style={{ color: "rgba(207,164,92,0.90)", textShadow: "0 0 24px rgba(207,164,92,0.16)" }}
          data-testid="heading-not-found"
        >
          Route Unregistered
        </h1>

        <p
          className="font-mono text-[10px] leading-relaxed tracking-[0.06em] mb-6"
          style={{ color: "rgba(207,164,92,0.38)" }}
        >
          The requested path is not registered in the Decision Engine routing matrix.
        </p>

        <div className="codex-divider mb-6" />

        <button
          data-testid="button-return-home"
          onClick={() => setLocation("/")}
          className="w-full font-mono text-[11px] tracking-[0.12em] uppercase py-2.5 px-6 rounded-sm transition-all duration-200"
          style={{
            background: "rgba(207,164,92,0.08)",
            border: "1px solid rgba(207,164,92,0.20)",
            color: "rgba(207,164,92,0.70)",
          }}
          onMouseEnter={e => {
            e.currentTarget.style.background = "rgba(207,164,92,0.13)";
            e.currentTarget.style.color = "rgba(207,164,92,0.95)";
            e.currentTarget.style.borderColor = "rgba(207,164,92,0.35)";
          }}
          onMouseLeave={e => {
            e.currentTarget.style.background = "rgba(207,164,92,0.08)";
            e.currentTarget.style.color = "rgba(207,164,92,0.70)";
            e.currentTarget.style.borderColor = "rgba(207,164,92,0.20)";
          }}
        >
          Return to Engine
        </button>

        <p
          className="font-mono text-[8px] tracking-[0.18em] uppercase mt-5"
          style={{ color: "rgba(207,164,92,0.20)" }}
        >
          CODEX / DECISION ENGINE
        </p>
      </div>
    </div>
  );
}
