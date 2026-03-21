import type { RunState } from "./wheelTypes";
import { CX, CY } from "./wheelConfig";

export function WheelDefs({ runState }: { runState: RunState }) {
  return (
    <defs>
      <filter id="amberGlow" x="-100%" y="-100%" width="300%" height="300%">
        <feGaussianBlur stdDeviation="4" result="b" />
        <feComposite in="SourceGraphic" in2="b" operator="over" />
      </filter>
      <filter id="deepAmberGlow" x="-150%" y="-150%" width="400%" height="400%">
        <feGaussianBlur stdDeviation="6" result="b" />
        <feComposite in="SourceGraphic" in2="b" operator="over" />
      </filter>
      <filter id="subtleGlow" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="2" result="b" />
        <feComposite in="SourceGraphic" in2="b" operator="over" />
      </filter>
      <filter id="crimsonBleed" x="-100%" y="-100%" width="300%" height="300%">
        <feGaussianBlur stdDeviation="5" result="b" />
        <feComposite in="SourceGraphic" in2="b" operator="over" />
      </filter>
      <filter id="intenseCrimson" x="-150%" y="-150%" width="400%" height="400%">
        <feGaussianBlur stdDeviation="8" result="b" />
        <feComposite in="SourceGraphic" in2="b" operator="over" />
      </filter>
      <pattern id="sealedHatch" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(45)">
        <line x1="0" y1="0" x2="0" y2="4" stroke="#00b8d4" strokeWidth="0.3" strokeOpacity="0.12" />
      </pattern>
      <filter id="atmosphereBloom" x="-60%" y="-60%" width="220%" height="220%">
        <feGaussianBlur stdDeviation="8" result="b" />
        <feComposite in="SourceGraphic" in2="b" operator="over" />
      </filter>
      <filter id="handGlow" x="-200%" y="-200%" width="500%" height="500%">
        <feGaussianBlur stdDeviation="3" result="b" />
        <feComposite in="SourceGraphic" in2="b" operator="over" />
      </filter>
      <filter id="pulseRipple" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="4" result="b" />
        <feComposite in="SourceGraphic" in2="b" operator="over" />
      </filter>
      <filter id="smokeBlur" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="12" />
      </filter>
      <filter id="validationGlow" x="-100%" y="-100%" width="300%" height="300%">
        <feGaussianBlur stdDeviation="4" result="b" />
        <feComposite in="SourceGraphic" in2="b" operator="over" />
      </filter>
      <filter id="desyncFlicker" x="-50%" y="-50%" width="200%" height="200%">
        <feGaussianBlur stdDeviation="2" result="b" />
        <feTurbulence type="turbulence" baseFrequency="0.05" numOctaves="2" result="turb" />
        <feDisplacementMap in="SourceGraphic" in2="turb" scale="3" />
      </filter>
      <radialGradient id="pulseOutwardGrad" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#00e5ff" stopOpacity="1" />
        <stop offset="30%" stopColor="#00e5ff" stopOpacity="0.5" />
        <stop offset="70%" stopColor="#00b8d4" stopOpacity="0.15" />
        <stop offset="100%" stopColor="#0097a7" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="atmosphereGlow" cx="42%" cy="38%" r="55%">
        <stop offset="0%" stopColor={runState === "running" ? "#00e5ff" : "#8B7355"} stopOpacity={runState === "running" ? 0.08 : 0.03} />
        <stop offset="50%" stopColor="#8B7355" stopOpacity="0.015" />
        <stop offset="100%" stopColor="#000" stopOpacity="0" />
      </radialGradient>
      <radialGradient id="coreGrad" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#2a2520" />
        <stop offset="70%" stopColor="#1a1714" />
        <stop offset="100%" stopColor="#12100e" />
      </radialGradient>
      <path id="sigilArcTop" d={`M ${CX - 86} ${CY} A 86 86 0 0 1 ${CX + 86} ${CY}`} fill="none" />
      <path id="sigilArcBottom" d={`M ${CX - 86} ${CY} A 86 86 0 0 0 ${CX + 86} ${CY}`} fill="none" />
    </defs>
  );
}
