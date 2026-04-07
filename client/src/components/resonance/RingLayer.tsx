import { CX, CY } from "./wheelConfig";

interface RingLayerProps {
  radius: number;
  fill?: string;
  stroke?: string;
  strokeWidth?: number;
  strokeOpacity?: number;
  fillOpacity?: number;
  filter?: string;
  className?: string;
  strokeDasharray?: string;
}

export function RingLayer({
  radius, fill = "none", stroke, strokeWidth, strokeOpacity,
  fillOpacity, filter, className, strokeDasharray,
}: RingLayerProps) {
  return (
    <circle cx={CX} cy={CY} r={radius}
      fill={fill} fillOpacity={fillOpacity}
      stroke={stroke} strokeWidth={strokeWidth} strokeOpacity={strokeOpacity}
      filter={filter} className={className}
      strokeDasharray={strokeDasharray} />
  );
}
