import { useState, useEffect, useRef, useCallback } from "react";
import { Wifi, WifiOff } from "lucide-react";

const HEALTH_URL = "/api/health";
const POLL_INTERVAL_OFFLINE = 3_000;
const POLL_INTERVAL_ONLINE = 30_000;
const OFFLINE_THRESHOLD_MS = 1_500;

type ConnectionState = "online" | "reconnecting" | "offline";

function useServerAvailability(): ConnectionState {
  const [state, setState] = useState<ConnectionState>("online");
  const offlineSince = useRef<number | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const ping = useCallback(async () => {
    try {
      const res = await fetch(HEALTH_URL, { method: "GET", cache: "no-store" });
      if (res.ok) {
        offlineSince.current = null;
        setState("online");
        timerRef.current = setTimeout(ping, POLL_INTERVAL_ONLINE);
      } else {
        throw new Error("non-ok");
      }
    } catch {
      const now = Date.now();
      if (offlineSince.current === null) {
        offlineSince.current = now;
      }
      const elapsed = now - offlineSince.current;
      setState(elapsed > OFFLINE_THRESHOLD_MS ? "reconnecting" : "online");
      timerRef.current = setTimeout(ping, POLL_INTERVAL_OFFLINE);
    }
  }, []);

  useEffect(() => {
    timerRef.current = setTimeout(ping, POLL_INTERVAL_ONLINE);
    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [ping]);

  return state;
}

export function ReconnectingBanner() {
  const state = useServerAvailability();
  const [visible, setVisible] = useState(false);
  const [fadingOut, setFadingOut] = useState(false);

  useEffect(() => {
    if (state === "reconnecting") {
      setFadingOut(false);
      setVisible(true);
    } else if (visible) {
      setFadingOut(true);
      const t = setTimeout(() => setVisible(false), 600);
      return () => clearTimeout(t);
    }
  }, [state, visible]);

  if (!visible) return null;

  const isBack = state === "online";

  return (
    <div
      data-testid="banner-reconnecting"
      className={`
        fixed top-0 inset-x-0 z-[9999] flex items-center justify-center gap-2
        px-4 py-2 text-xs font-mono font-medium
        transition-all duration-500 ease-in-out
        ${fadingOut ? "opacity-0 -translate-y-2" : "opacity-100 translate-y-0"}
        ${isBack
          ? "bg-emerald-900/90 text-emerald-300 border-b border-emerald-700/50"
          : "bg-yellow-900/90 text-yellow-300 border-b border-yellow-700/50"
        }
      `}
    >
      {isBack ? (
        <>
          <Wifi className="w-3 h-3" />
          <span>Connection restored</span>
        </>
      ) : (
        <>
          <WifiOff className="w-3 h-3 animate-pulse" />
          <span>Reconnecting to server…</span>
        </>
      )}
    </div>
  );
}
