import { subscribeAdminStatus, getAdminStatus } from "@/lib/admin-status";

type SignalType =
  | "view_duration"
  | "hover_time"
  | "scroll_pause"
  | "click_through"
  | "save_bookmark"
  | "share"
  | "repeat_view"
  | "abandonment"
  | "rapid_scroll"
  | "element_focus"
  | "cursor_hesitation"
  | "zoom_behavior";

interface BehavioralSignal {
  signalType: SignalType;
  signalValue: string;
  elementId?: string;
  metadata?: Record<string, unknown>;
}

const BATCH_INTERVAL_MS = 10000;
const MAX_BATCH_SIZE = 50;
const MAX_BUFFER_SIZE = 1000; // BUG C Fix: Cap the signal buffer to prevent memory leaks

let signalBuffer: BehavioralSignal[] = [];
let batchTimer: ReturnType<typeof setTimeout> | null = null;
let currentSessionId: number | null = null;
let viewStartTime: number | null = null;
let isTracking = false;
let lastScrollY = 0;
let scrollPauseTimer: ReturnType<typeof setTimeout> | null = null;
let hoverTimers = new Map<string, number>();
let lastMouseX = 0;
let lastMouseY = 0;
let lastMouseMoveTime = 0;
let cursorHesitationTimer: ReturnType<typeof setTimeout> | null = null;
let lastPinchDistance: number | null = null;

let cachedAdminStatus: boolean | null = null;

function isAdminAuthenticated(): boolean {
  return cachedAdminStatus === true;
}

subscribeAdminStatus((authenticated) => {
  cachedAdminStatus = authenticated;
});

function addSignal(signal: BehavioralSignal) {
  signalBuffer.push(signal);
  // BUG C Fix: Prevent infinite accumulation by capping the buffer size
  if (signalBuffer.length > MAX_BUFFER_SIZE) {
    signalBuffer = signalBuffer.slice(-MAX_BUFFER_SIZE);
  }
  if (signalBuffer.length >= MAX_BATCH_SIZE) {
    flushSignals();
  }
}

async function flushSignals() {
  if (signalBuffer.length === 0 || !currentSessionId) return;

  const batch = [...signalBuffer];
  signalBuffer = [];

  const isAdmin = isAdminAuthenticated();
  const url = isAdmin
    ? `/api/admin/sessions/${currentSessionId}/behavioral-events`
    : `/api/public/sessions/${currentSessionId}/behavioral-events`;

  try {
    await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      credentials: "include",
      body: JSON.stringify({ events: batch }),
    });
  } catch {
    signalBuffer.push(...batch);
    // BUG C Fix: Also cap the buffer in the catch block
    if (signalBuffer.length > MAX_BUFFER_SIZE) {
      signalBuffer = signalBuffer.slice(-MAX_BUFFER_SIZE);
    }
  }
}

function handleScroll() {
  const scrollY = window.scrollY;
  const scrollDelta = Math.abs(scrollY - lastScrollY);

  if (scrollDelta > 500) {
    addSignal({
      signalType: "rapid_scroll",
      signalValue: String(scrollDelta),
      metadata: { direction: scrollY > lastScrollY ? "down" : "up" },
    });
  }

  lastScrollY = scrollY;

  if (scrollPauseTimer) clearTimeout(scrollPauseTimer);
  scrollPauseTimer = setTimeout(() => {
    addSignal({
      signalType: "scroll_pause",
      signalValue: String(scrollY),
      metadata: { viewportHeight: window.innerHeight, documentHeight: document.documentElement.scrollHeight },
    });
  }, 1500);
}

function handleMouseEnter(e: MouseEvent) {
  const target = e.target as HTMLElement;
  const testId = target.closest("[data-testid]")?.getAttribute("data-testid");
  if (!testId) return;
  hoverTimers.set(testId, Date.now());
}

function handleMouseLeave(e: MouseEvent) {
  const target = e.target as HTMLElement;
  const testId = target.closest("[data-testid]")?.getAttribute("data-testid");
  if (!testId) return;
  const start = hoverTimers.get(testId);
  if (start) {
    const duration = Date.now() - start;
    if (duration > 500) {
      addSignal({
        signalType: "hover_time",
        signalValue: String(duration),
        elementId: testId,
      });
    }
    hoverTimers.delete(testId);
  }
}

function handleMouseMove(e: MouseEvent) {
  const now = Date.now();
  const dx = Math.abs(e.clientX - lastMouseX);
  const dy = Math.abs(e.clientY - lastMouseY);
  const dt = now - lastMouseMoveTime;

  if (dt > 100 && dt < 2000 && dx < 5 && dy < 5 && lastMouseMoveTime > 0) {
    if (cursorHesitationTimer) clearTimeout(cursorHesitationTimer);
    cursorHesitationTimer = setTimeout(() => {
      const target = document.elementFromPoint(e.clientX, e.clientY);
      const testId = target?.closest("[data-testid]")?.getAttribute("data-testid");
      addSignal({
        signalType: "cursor_hesitation",
        signalValue: String(dt),
        elementId: testId || undefined,
        metadata: { x: e.clientX, y: e.clientY },
      });
    }, 800);
  } else {
    if (cursorHesitationTimer) clearTimeout(cursorHesitationTimer);
  }

  lastMouseX = e.clientX;
  lastMouseY = e.clientY;
  lastMouseMoveTime = now;
}

function handleTouchMove(e: TouchEvent) {
  if (e.touches.length === 2) {
    const touch1 = e.touches[0];
    const touch2 = e.touches[1];
    const distance = Math.hypot(touch1.clientX - touch2.clientX, touch1.clientY - touch2.clientY);

    if (lastPinchDistance !== null) {
      const delta = distance - lastPinchDistance;
      if (Math.abs(delta) > 20) {
        addSignal({
          signalType: "zoom_behavior",
          signalValue: String(Math.round(delta)),
          metadata: { direction: delta > 0 ? "zoom_in" : "zoom_out" },
        });
      }
    }
    lastPinchDistance = distance;
  } else {
    lastPinchDistance = null;
  }
}

function handleTouchEnd() {
  lastPinchDistance = null;
}

function handleWheel(e: WheelEvent) {
  if (e.ctrlKey) {
    addSignal({
      signalType: "zoom_behavior",
      signalValue: String(Math.round(-e.deltaY)),
      metadata: { direction: e.deltaY < 0 ? "zoom_in" : "zoom_out", method: "ctrl_wheel" },
    });
  }
}

function handleClick(e: MouseEvent) {
  const target = e.target as HTMLElement;
  const link = target.closest("a[href]");
  const button = target.closest("button");
  const testId = (link || button || target.closest("[data-testid]"))?.getAttribute("data-testid");

  if (link || button) {
    addSignal({
      signalType: "click_through",
      signalValue: "1",
      elementId: testId || undefined,
      metadata: {
        tagName: (link || button)?.tagName,
        href: link?.getAttribute("href"),
      },
    });
  }
}

function handleVisibilityChange() {
  if (document.hidden && viewStartTime) {
    const duration = Date.now() - viewStartTime;
    addSignal({
      signalType: "view_duration",
      signalValue: String(duration),
    });

    if (duration < 3000) {
      addSignal({
        signalType: "abandonment",
        signalValue: String(duration),
      });
    }

    flushSignals();
  }
}

function handleBeforeUnload() {
  if (viewStartTime) {
    const duration = Date.now() - viewStartTime;
    addSignal({
      signalType: "view_duration",
      signalValue: String(duration),
    });
    flushSignals();
  }
}

export function startBehavioralTracking(sessionId: number) {
  if (isTracking && currentSessionId === sessionId) return;

  stopBehavioralTracking();

  currentSessionId = sessionId;
  viewStartTime = Date.now();
  isTracking = true;
  lastScrollY = window.scrollY;

  const visitKey = `bh_visit_${sessionId}`;
  const priorVisit = sessionStorage.getItem(visitKey);
  if (priorVisit) {
    addSignal({
      signalType: "repeat_view",
      signalValue: String(parseInt(priorVisit) + 1),
    });
    sessionStorage.setItem(visitKey, String(parseInt(priorVisit) + 1));
  } else {
    sessionStorage.setItem(visitKey, "1");
  }

  window.addEventListener("scroll", handleScroll, { passive: true });
  document.addEventListener("mouseover", handleMouseEnter, { passive: true });
  document.addEventListener("mouseout", handleMouseLeave, { passive: true });
  document.addEventListener("click", handleClick, { passive: true });
  document.addEventListener("mousemove", handleMouseMove, { passive: true });
  document.addEventListener("touchmove", handleTouchMove, { passive: true });
  document.addEventListener("touchend", handleTouchEnd, { passive: true });
  document.addEventListener("wheel", handleWheel, { passive: false });
  document.addEventListener("visibilitychange", handleVisibilityChange);
  window.addEventListener("beforeunload", handleBeforeUnload);

  batchTimer = setInterval(flushSignals, BATCH_INTERVAL_MS);
}

export function stopBehavioralTracking() {
  if (!isTracking) return;

  if (viewStartTime) {
    addSignal({
      signalType: "view_duration",
      signalValue: String(Date.now() - viewStartTime),
    });
  }

  flushSignals();

  window.removeEventListener("scroll", handleScroll);
  document.removeEventListener("mouseover", handleMouseEnter);
  document.removeEventListener("mouseout", handleMouseLeave);
  document.removeEventListener("click", handleClick);
  document.removeEventListener("mousemove", handleMouseMove);
  document.removeEventListener("touchmove", handleTouchMove);
  document.removeEventListener("touchend", handleTouchEnd);
  document.removeEventListener("wheel", handleWheel);
  document.removeEventListener("visibilitychange", handleVisibilityChange);
  window.removeEventListener("beforeunload", handleBeforeUnload);

  if (batchTimer) clearInterval(batchTimer);
  if (scrollPauseTimer) clearTimeout(scrollPauseTimer);
  if (cursorHesitationTimer) clearTimeout(cursorHesitationTimer);
  batchTimer = null;
  scrollPauseTimer = null;
  cursorHesitationTimer = null;
  hoverTimers.clear();
  lastPinchDistance = null;
  viewStartTime = null;
  isTracking = false;
}

export function trackSaveBookmark(sessionId: number) {
  if (currentSessionId !== sessionId) return;
  addSignal({ signalType: "save_bookmark", signalValue: "1" });
}

export function trackShare(sessionId: number, platform?: string) {
  if (currentSessionId !== sessionId) return;
  addSignal({
    signalType: "share",
    signalValue: "1",
    metadata: { platform },
  });
}

export function trackElementFocus(elementId: string, durationMs?: number) {
  addSignal({
    signalType: "element_focus",
    signalValue: durationMs ? String(durationMs) : "1",
    elementId,
  });
}
