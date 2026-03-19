type Listener = (authenticated: boolean) => void;

let currentStatus: boolean = false;
let polling = false;
const listeners = new Set<Listener>();

async function fetchAdminCheck(): Promise<boolean> {
  try {
    const res = await fetch("/api/admin/check", { credentials: "include" });
    if (res.ok) {
      const data = await res.json();
      return !!data.authenticated;
    }
  } catch {}
  return false;
}

function notify(status: boolean) {
  currentStatus = status;
  listeners.forEach(fn => fn(status));
}

let intervalId: ReturnType<typeof setInterval> | null = null;

async function poll() {
  const status = await fetchAdminCheck();
  notify(status);
}

function ensurePolling() {
  if (polling) return;
  polling = true;
  poll();
  intervalId = setInterval(poll, 5000);
}

export function getAdminStatus(): boolean {
  return currentStatus;
}

export function subscribeAdminStatus(fn: Listener): () => void {
  listeners.add(fn);
  ensurePolling();
  fn(currentStatus);
  return () => {
    listeners.delete(fn);
  };
}

export async function refreshAdminStatus(): Promise<boolean> {
  const status = await fetchAdminCheck();
  notify(status);
  return status;
}
