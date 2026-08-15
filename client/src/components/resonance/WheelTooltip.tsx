import { useRef, useLayoutEffect, useState } from "react";

interface WheelTooltipProps {
  visible: boolean;
  x: number;
  y: number;
  label: string;
  description?: string;
}

export function WheelTooltip({ visible, x, y, label, description }: WheelTooltipProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [offset, setOffset] = useState({ dx: 0, dy: 0 });

  useLayoutEffect(() => {
    if (!visible || !ref.current) {
      setOffset({ dx: 0, dy: 0 });
      return;
    }
    const rect = ref.current.getBoundingClientRect();
    const pad = 8;
    let dx = 0;
    let dy = 0;

    if (rect.right > window.innerWidth - pad) {
      dx = -(rect.right - (window.innerWidth - pad));
    }
    if (rect.left < pad) {
      dx = pad - rect.left;
    }
    if (rect.top < pad) {
      dy = pad - rect.top;
    }
    if (rect.bottom > window.innerHeight - pad) {
      dy = -(rect.bottom - (window.innerHeight - pad));
    }

    setOffset({ dx, dy });
  }, [visible, x, y]);

  if (!visible) return null;

  return (
    <div
      ref={ref}
      className="absolute z-50 pointer-events-none"
      style={{
        left: x + offset.dx,
        top: y + offset.dy,
        transform: "translate(-50%, -100%)",
      }}
      data-testid="wheel-tooltip"
    >
      <div
        className="px-3 py-2 rounded-lg text-xs font-mono max-w-[200px]"
        style={{
          background: "rgba(11,15,20,0.95)",
          border: "1px solid rgba(45,212,216,0.25)",
          boxShadow: "0 4px 12px rgba(0,0,0,0.5)",
          color: "rgba(229,233,240,0.9)",
        }}
      >
        <div className="font-bold tracking-wider" style={{ color: "rgba(45,212,216,0.9)" }}>
          {label}
        </div>
        {description && (
          <div className="mt-1 opacity-70 leading-relaxed">
            {description}
          </div>
        )}
      </div>
    </div>
  );
}
