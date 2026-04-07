import { CX, CY } from "./wheelConfig";
import { describeSegment } from "./wheelMath";

interface RadialSegmentProps {
  outerR: number;
  innerR: number;
  startAngle: number;
  endAngle: number;
  fill: string;
  fillOpacity: number;
  stroke?: string;
  strokeWidth?: number;
  strokeOpacity?: number;
  filter?: string;
  className?: string;
  hatchFill?: boolean;
}

export function RadialSegment({
  outerR, innerR, startAngle, endAngle,
  fill, fillOpacity, stroke, strokeWidth, strokeOpacity,
  filter, className, hatchFill,
}: RadialSegmentProps) {
  const segPath = describeSegment(CX, CY, outerR, innerR, startAngle, endAngle);
  return (
    <>
      <path d={segPath}
        fill={fill} fillOpacity={fillOpacity}
        stroke={stroke} strokeWidth={strokeWidth} strokeOpacity={strokeOpacity}
        filter={filter} className={className} />
      {hatchFill && (
        <path d={segPath} fill="url(#sealedHatch)" fillOpacity={0.3} />
      )}
    </>
  );
}
