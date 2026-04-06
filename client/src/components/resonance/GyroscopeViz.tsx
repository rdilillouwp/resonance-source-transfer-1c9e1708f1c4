const C = 160;

function ticks(n: number, r: number, rInner: number, rx: number, ry: number) {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * 2 * Math.PI;
    const cos = Math.cos(a), sin = Math.sin(a);
    return (
      <line
        key={i}
        x1={C + rx * cos} y1={C + ry * sin}
        x2={C + rInner * (rx / r) * cos} y2={C + rInner * (ry / r) * sin}
        stroke="#00e5ff" strokeWidth={1.2} strokeOpacity={0.38}
      />
    );
  });
}

export function GyroscopeViz({ size = 320 }: { size?: number }) {
  return (
    <svg
      viewBox="0 0 320 320"
      width={size}
      height={size}
      style={{ overflow: "visible", display: "block" }}
    >
      <defs>
        <filter id="gg-glow" x="-60%" y="-60%" width="220%" height="220%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="5" result="b1" />
          <feComposite in="SourceGraphic" in2="b1" operator="over" />
        </filter>
        <filter id="gg-soft" x="-40%" y="-40%" width="180%" height="180%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="2.5" result="b2" />
          <feComposite in="SourceGraphic" in2="b2" operator="over" />
        </filter>
        <filter id="gg-hub" x="-80%" y="-80%" width="260%" height="260%">
          <feGaussianBlur in="SourceGraphic" stdDeviation="8" result="b3" />
          <feComposite in="SourceGraphic" in2="b3" operator="over" />
        </filter>
        <radialGradient id="gg-sphere" cx="38%" cy="32%" r="62%">
          <stop offset="0%" stopColor="#00e5ff" stopOpacity="0.55" />
          <stop offset="55%" stopColor="#00455a" stopOpacity="0.40" />
          <stop offset="100%" stopColor="#001820" stopOpacity="0.85" />
        </radialGradient>
        <radialGradient id="gg-bg" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#00e5ff" stopOpacity="0.04" />
          <stop offset="100%" stopColor="#00e5ff" stopOpacity="0" />
        </radialGradient>
      </defs>

      {/* Ambient background glow */}
      <circle cx={C} cy={C} r={155} fill="url(#gg-bg)" />

      {/* ── OUTER GIMBAL — horizontal plane, spins around Y ── */}
      <g className="gyro-ring-outer">
        {/* Shadow/depth ring */}
        <ellipse cx={C} cy={C} rx={148} ry={42}
          fill="none" stroke="#00e5ff" strokeWidth={14} strokeOpacity={0.07} />
        {/* Main body */}
        <ellipse cx={C} cy={C} rx={148} ry={42}
          fill="none" stroke="#00e5ff" strokeWidth={9} strokeOpacity={0.42}
          filter="url(#gg-soft)" />
        {/* Inner edge bevel */}
        <ellipse cx={C} cy={C} rx={136} ry={38}
          fill="none" stroke="#00e5ff" strokeWidth={1.5} strokeOpacity={0.22} />
        {/* Outer edge */}
        <ellipse cx={C} cy={C} rx={156} ry={44}
          fill="none" stroke="#00e5ff" strokeWidth={1} strokeOpacity={0.18} />
        {/* Gear ticks */}
        {ticks(24, 148, 138, 148, 42)}
        {/* 4 large alignment markers */}
        {[0, 1, 2, 3].map(i => {
          const a = (i / 4) * 2 * Math.PI;
          return (
            <ellipse key={i}
              cx={C + 148 * Math.cos(a)}
              cy={C + 42 * Math.sin(a)}
              rx={3.5} ry={2.2}
              fill="#00e5ff" fillOpacity={0.55}
              filter="url(#gg-soft)"
            />
          );
        })}
      </g>

      {/* ── MIDDLE GIMBAL — vertical circle, spins around X ── */}
      <g className="gyro-ring-mid">
        {/* Shadow depth */}
        <ellipse cx={C} cy={C} rx={108} ry={108}
          fill="none" stroke="#00e5ff" strokeWidth={12} strokeOpacity={0.07} />
        {/* Main body */}
        <ellipse cx={C} cy={C} rx={108} ry={108}
          fill="none" stroke="#00e5ff" strokeWidth={8} strokeOpacity={0.52}
          filter="url(#gg-soft)" />
        {/* Inner bevel */}
        <ellipse cx={C} cy={C} rx={98} ry={98}
          fill="none" stroke="#00e5ff" strokeWidth={1.2} strokeOpacity={0.20} />
        {/* Outer edge */}
        <ellipse cx={C} cy={C} rx={115} ry={115}
          fill="none" stroke="#00e5ff" strokeWidth={0.8} strokeOpacity={0.14} />
        {ticks(20, 108, 98, 108, 108)}
        {/* 4 large markers */}
        {[0, 1, 2, 3].map(i => {
          const a = (i / 4) * 2 * Math.PI;
          return (
            <circle key={i}
              cx={C + 108 * Math.cos(a)}
              cy={C + 108 * Math.sin(a)}
              r={3.2}
              fill="#00e5ff" fillOpacity={0.60}
              filter="url(#gg-soft)"
            />
          );
        })}
      </g>

      {/* ── INNER ROTOR — spins freely around Z ── */}
      <g className="gyro-ring-inner">
        {/* Outer glow band */}
        <ellipse cx={C} cy={C} rx={65} ry={65}
          fill="none" stroke="#00e5ff" strokeWidth={14} strokeOpacity={0.08} />
        {/* Main ring */}
        <ellipse cx={C} cy={C} rx={65} ry={65}
          fill="none" stroke="#00e5ff" strokeWidth={7} strokeOpacity={0.75}
          filter="url(#gg-glow)" />
        {/* Inner bevel */}
        <ellipse cx={C} cy={C} rx={56} ry={56}
          fill="none" stroke="#00e5ff" strokeWidth={1} strokeOpacity={0.28} />
        {/* 4 structural spokes */}
        {[0, 1, 2, 3].map(i => {
          const a = (i / 4) * 2 * Math.PI;
          return (
            <line key={i}
              x1={C + 22 * Math.cos(a)} y1={C + 22 * Math.sin(a)}
              x2={C + 60 * Math.cos(a)} y2={C + 60 * Math.sin(a)}
              stroke="#00e5ff" strokeWidth={1.8} strokeOpacity={0.38}
            />
          );
        })}
        {/* 4 spoke-end dots */}
        {[0, 1, 2, 3].map(i => {
          const a = (i / 4) * 2 * Math.PI;
          return (
            <circle key={i}
              cx={C + 65 * Math.cos(a)}
              cy={C + 65 * Math.sin(a)}
              r={2.8}
              fill="#00e5ff" fillOpacity={0.75}
              filter="url(#gg-soft)"
            />
          );
        })}
        {ticks(16, 65, 57, 65, 65)}
      </g>

      {/* ── CENTER HUB ── */}
      {/* Axle cross */}
      <line x1={C - 130} y1={C} x2={C + 130} y2={C}
        stroke="#00e5ff" strokeWidth={0.6} strokeOpacity={0.10} />
      <line x1={C} y1={C - 130} x2={C} y2={C + 130}
        stroke="#00e5ff" strokeWidth={0.6} strokeOpacity={0.10} />

      {/* Hub outer glow */}
      <circle cx={C} cy={C} r={28}
        fill="#00e5ff" fillOpacity={0.06}
        filter="url(#gg-hub)" />
      {/* Hub ring */}
      <circle cx={C} cy={C} r={22}
        fill="none" stroke="#00e5ff" strokeWidth={2.5} strokeOpacity={0.55}
        filter="url(#gg-soft)" />
      {/* Hub sphere fill */}
      <circle cx={C} cy={C} r={21}
        fill="url(#gg-sphere)" />
      {/* Hub inner ring */}
      <circle cx={C} cy={C} r={13}
        fill="none" stroke="#00e5ff" strokeWidth={1} strokeOpacity={0.35} />

      {/* RESONANCE label */}
      <text
        x={C} y={C + 52}
        textAnchor="middle"
        fontFamily="'Orbitron', monospace"
        fontSize={7.5}
        letterSpacing={3.5}
        fill="#00e5ff"
        fillOpacity={0.55}
      >
        RESONANCE
      </text>
      <text
        x={C} y={C + 63}
        textAnchor="middle"
        fontFamily="'Orbitron', monospace"
        fontSize={5.5}
        letterSpacing={2}
        fill="#00e5ff"
        fillOpacity={0.30}
      >
        PROTOCOL
      </text>
    </svg>
  );
}
