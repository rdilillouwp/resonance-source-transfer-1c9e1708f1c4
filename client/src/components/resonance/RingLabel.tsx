import { CX, CY } from "./wheelConfig";

interface RingLabelProps {
  arcId: string;
  arcRadius: number;
  startAngle: number;
  endAngle: number;
  text: string;
  fontSize: number;
  fontFamily?: string;
  fontWeight?: string | number;
  fill: string;
  fillOpacity: number;
  letterSpacing?: string;
  needsFlip?: boolean;
  paintStroke?: boolean;
}

export function RingLabel({
  arcId, arcRadius, startAngle, endAngle,
  text, fontSize, fontFamily = "'JetBrains Mono', monospace",
  fontWeight = "500", fill, fillOpacity, letterSpacing = "0.5",
  needsFlip = false, paintStroke = true,
}: RingLabelProps) {
  const arcPath = needsFlip
    ? `M ${CX + arcRadius * Math.cos(endAngle)} ${CY + arcRadius * Math.sin(endAngle)} A ${arcRadius} ${arcRadius} 0 0 0 ${CX + arcRadius * Math.cos(startAngle)} ${CY + arcRadius * Math.sin(startAngle)}`
    : `M ${CX + arcRadius * Math.cos(startAngle)} ${CY + arcRadius * Math.sin(startAngle)} A ${arcRadius} ${arcRadius} 0 0 1 ${CX + arcRadius * Math.cos(endAngle)} ${CY + arcRadius * Math.sin(endAngle)}`;

  return (
    <>
      <defs>
        <path id={arcId} d={arcPath} fill="none" />
      </defs>
      <text
        fontSize={fontSize}
        fontFamily={fontFamily}
        fontWeight={fontWeight}
        fill={fill}
        fillOpacity={fillOpacity}
        letterSpacing={letterSpacing}
        style={paintStroke ? { paintOrder: "stroke", stroke: "rgba(0,0,0,0.7)", strokeWidth: 1.5 } : undefined}>
        <textPath href={`#${arcId}`} startOffset="50%" textAnchor="middle" dominantBaseline="central">
          {text}
        </textPath>
      </text>
    </>
  );
}
