import { useEffect, useRef, useState, type ReactNode } from "react";

const ADMIN_TOKEN_KEY = "resonance_admin_token";

function useIsAdmin(): boolean {
  const [isAdmin, setIsAdmin] = useState(() => !!localStorage.getItem(ADMIN_TOKEN_KEY));
  const isAdminRef = useRef(isAdmin);
  isAdminRef.current = isAdmin;

  useEffect(() => {
    const check = () => {
      const current = !!localStorage.getItem(ADMIN_TOKEN_KEY);
      if (current !== isAdminRef.current) {
        setIsAdmin(current);
      }
    };

    const handleStorage = (e: StorageEvent) => {
      if (e.key === ADMIN_TOKEN_KEY || e.key === null) check();
    };

    window.addEventListener("storage", handleStorage);
    const interval = setInterval(check, 300);

    return () => {
      window.removeEventListener("storage", handleStorage);
      clearInterval(interval);
    };
  }, []);

  return isAdmin;
}

function generateSessionFingerprint(): string {
  const timestamp = Date.now();
  const random = Math.random().toString(36).substring(2, 8).toUpperCase();
  return `${random}-${timestamp}`;
}

function WatermarkOverlay({ sessionId }: { sessionId: string }) {
  const text = `${sessionId} • ${new Date().toISOString().slice(0, 16)}`;

  return (
    <div
      data-testid="watermark-overlay"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: 99999,
        pointerEvents: "none",
        overflow: "hidden",
        opacity: 0.035,
      }}
    >
      <svg width="100%" height="100%" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern
            id="watermark-pattern"
            x="0"
            y="0"
            width="400"
            height="200"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(-35)"
          >
            <text
              x="10"
              y="100"
              fill="white"
              fontSize="14"
              fontFamily="monospace"
              fontWeight="bold"
            >
              {text}
            </text>
          </pattern>
        </defs>
        <rect width="100%" height="100%" fill="url(#watermark-pattern)" />
      </svg>
    </div>
  );
}

function VisibilityShield({ children, isAdmin }: { children: ReactNode; isAdmin: boolean }) {
  const [isHidden, setIsHidden] = useState(false);

  useEffect(() => {
    if (isAdmin) return;

    const handleVisibilityChange = () => {
      setIsHidden(document.hidden);
    };

    const handleBlur = () => {
      setIsHidden(true);
    };

    const handleFocus = () => {
      setIsHidden(false);
    };

    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("blur", handleBlur);
    window.addEventListener("focus", handleFocus);

    return () => {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("blur", handleBlur);
      window.removeEventListener("focus", handleFocus);
    };
  }, [isAdmin]);

  return (
    <div
      data-testid="visibility-shield"
      style={{
        filter: !isAdmin && isHidden ? "blur(30px)" : "none",
        transition: "filter 0.15s ease",
      }}
    >
      {children}
    </div>
  );
}

function useDevToolsDetection(isAdmin: boolean) {
  const [devToolsOpen, setDevToolsOpen] = useState(false);

  useEffect(() => {
    if (isAdmin) {
      setDevToolsOpen(false);
      return;
    }

    let threshold = 160;

    const checkDevTools = () => {
      const widthDiff = window.outerWidth - window.innerWidth > threshold;
      const heightDiff = window.outerHeight - window.innerHeight > threshold;
      setDevToolsOpen(widthDiff || heightDiff);
    };

    const checkDebugger = () => {
      const start = performance.now();
      (function () {})
        .constructor("debugger")();
      const duration = performance.now() - start;
      if (duration > 100) {
        setDevToolsOpen(true);
      }
    };

    const interval = setInterval(() => {
      checkDevTools();
      checkDebugger();
    }, 1000);

    window.addEventListener("resize", checkDevTools);

    return () => {
      clearInterval(interval);
      window.removeEventListener("resize", checkDevTools);
    };
  }, [isAdmin]);

  return devToolsOpen;
}

export function ContentProtectionProvider({ children }: { children: ReactNode }) {
  const [sessionId] = useState(() => generateSessionFingerprint());
  const isAdmin = useIsAdmin();
  const devToolsOpen = useDevToolsDetection(isAdmin);
  const isAdminRef = useRef(isAdmin);
  isAdminRef.current = isAdmin;

  useEffect(() => {
    const handleContextMenu = (e: MouseEvent) => {
      if (isAdminRef.current) return;
      e.preventDefault();
      return false;
    };

    const handleCopy = (e: ClipboardEvent) => {
      if (isAdminRef.current) return;
      e.preventDefault();
      return false;
    };

    const handleCut = (e: ClipboardEvent) => {
      if (isAdminRef.current) return;
      e.preventDefault();
      return false;
    };

    const handlePaste = (e: ClipboardEvent) => {
      if (isAdminRef.current) return;
      return;
    };

    const handleDragStart = (e: DragEvent) => {
      if (isAdminRef.current) return;
      e.preventDefault();
      return false;
    };

    const handleDrop = (e: DragEvent) => {
      if (isAdminRef.current) return;
      e.preventDefault();
      return false;
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (isAdminRef.current) return;
      const isMac = navigator.platform.toUpperCase().indexOf("MAC") >= 0;
      const ctrlOrCmd = isMac ? e.metaKey : e.ctrlKey;

      if (e.key === "F12") {
        e.preventDefault();
        return false;
      }

      if (ctrlOrCmd && e.shiftKey && (e.key === "I" || e.key === "i")) {
        e.preventDefault();
        return false;
      }

      if (ctrlOrCmd && e.shiftKey && (e.key === "J" || e.key === "j")) {
        e.preventDefault();
        return false;
      }

      if (ctrlOrCmd && e.shiftKey && (e.key === "C" || e.key === "c")) {
        e.preventDefault();
        return false;
      }

      if (e.metaKey && e.altKey && (e.key === "I" || e.key === "i")) {
        e.preventDefault();
        return false;
      }

      if (e.metaKey && e.altKey && (e.key === "J" || e.key === "j")) {
        e.preventDefault();
        return false;
      }

      if (e.metaKey && e.altKey && (e.key === "C" || e.key === "c")) {
        e.preventDefault();
        return false;
      }

      if (e.metaKey && e.altKey && (e.key === "U" || e.key === "u")) {
        e.preventDefault();
        return false;
      }

      if (ctrlOrCmd && e.shiftKey && (e.key === "K" || e.key === "k")) {
        e.preventDefault();
        return false;
      }

      if (ctrlOrCmd && e.shiftKey && (e.key === "E" || e.key === "e")) {
        e.preventDefault();
        return false;
      }

      if (ctrlOrCmd && (e.key === "u" || e.key === "U")) {
        e.preventDefault();
        return false;
      }

      if (ctrlOrCmd && (e.key === "s" || e.key === "S")) {
        e.preventDefault();
        return false;
      }

      if (ctrlOrCmd && (e.key === "p" || e.key === "P")) {
        e.preventDefault();
        return false;
      }

      if (e.key === "PrintScreen") {
        e.preventDefault();
        return false;
      }

      if (ctrlOrCmd && (e.key === "a" || e.key === "A")) {
        e.preventDefault();
        return false;
      }
    };

    const handleSelectStart = (e: Event) => {
      if (isAdminRef.current) return;
      e.preventDefault();
      return false;
    };

    document.addEventListener("contextmenu", handleContextMenu, true);
    document.addEventListener("copy", handleCopy, true);
    document.addEventListener("cut", handleCut, true);
    document.addEventListener("paste", handlePaste, true);
    document.addEventListener("dragstart", handleDragStart, true);
    document.addEventListener("drop", handleDrop, true);
    document.addEventListener("keydown", handleKeyDown, true);
    document.addEventListener("selectstart", handleSelectStart, true);

    return () => {
      document.removeEventListener("contextmenu", handleContextMenu, true);
      document.removeEventListener("copy", handleCopy, true);
      document.removeEventListener("cut", handleCut, true);
      document.removeEventListener("paste", handlePaste, true);
      document.removeEventListener("dragstart", handleDragStart, true);
      document.removeEventListener("drop", handleDrop, true);
      document.removeEventListener("keydown", handleKeyDown, true);
      document.removeEventListener("selectstart", handleSelectStart, true);
    };
  }, []);

  const showDevToolsWarning = devToolsOpen && !isAdmin;

  return (
    <div
      data-testid="content-protection-wrapper"
      style={{
        filter: showDevToolsWarning ? "blur(30px)" : "none",
        transition: "filter 0.15s ease",
      }}
    >
      <VisibilityShield isAdmin={isAdmin}>
        {children}
      </VisibilityShield>
      {!isAdmin && <WatermarkOverlay sessionId={sessionId} />}
      {showDevToolsWarning && (
        <div
          data-testid="devtools-warning"
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 100000,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            backgroundColor: "rgba(0, 0, 0, 0.95)",
          }}
        >
          <p style={{ color: "#cfa45c", fontFamily: "monospace", fontSize: "18px" }}>
            Content protected. Please close developer tools.
          </p>
        </div>
      )}
    </div>
  );
}