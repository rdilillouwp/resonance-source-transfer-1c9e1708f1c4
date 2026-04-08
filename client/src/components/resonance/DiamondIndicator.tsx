interface DiamondIndicatorProps {
  cx: number;
  cy: number;
  size: number;
  fill: string;
  fillOpacity: number | string;
  stroke?: string;
  strokeOpacity?: number | string;
  strokeWidth?: number | string;
  filter?: string;
  className?: string;
}

export function DiamondIndicator({ cx, cy, size, fill, fillOpacity, stroke, strokeOpacity, strokeWidth, filter, className }: DiamondIndicatorProps) {
  const d = `M ${cx} ${cy - size} L ${cx + size * 0.7} ${cy} L ${cx} ${cy + size} L ${cx - size * 0.7} ${cy} Z`;
  return <path d={d} fill={fill} fillOpacity={fillOpacity}
    stroke={stroke} strokeOpacity={strokeOpacity} strokeWidth={strokeWidth}
    style={filter ? { filter } : undefined} className={className} />;
}
