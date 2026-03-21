import { CX, CY } from "./wheelConfig";

interface RadialTicksProps {
  count: number;
  innerR: number;
  outerR: number;
  stroke: string;
  strokeWidth?: number;
  strokeOpacity?: number;
  majorEvery?: number;
  majorStrokeWidth?: number;
  majorStrokeOpacity?: number;
  majorLength?: number;
  minorLength?: number;
}

export function RadialTicks({
  count, innerR, outerR,
  stroke, strokeWidth = 0.2, strokeOpacity = 0.1,
  majorEvery, majorStrokeWidth, majorStrokeOpacity,
  majorLength, minorLength,
}: RadialTicksProps) {
  return (
    <>
      {Array.from({ length: count }, (_, i) => {
        const a = (i / count) * 2 * Math.PI - Math.PI / 2;
        const isMajor = majorEvery !== undefined && i % majorEvery === 0;
        const len = isMajor
          ? (majorLength ?? (outerR - innerR))
          : (minorLength ?? (outerR - innerR) * 0.5);
        const r2 = outerR - len;
        return (
          <line key={`tick${i}`}
            x1={CX + outerR * Math.cos(a)} y1={CY + outerR * Math.sin(a)}
            x2={CX + r2 * Math.cos(a)} y2={CY + r2 * Math.sin(a)}
            stroke={stroke}
            strokeWidth={isMajor ? (majorStrokeWidth ?? strokeWidth) : strokeWidth}
            strokeOpacity={isMajor ? (majorStrokeOpacity ?? strokeOpacity) : strokeOpacity} />
        );
      })}
    </>
  );
}
