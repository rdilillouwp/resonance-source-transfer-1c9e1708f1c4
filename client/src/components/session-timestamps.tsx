import { format, isToday, isYesterday, isThisYear } from "date-fns";
import { Clock } from "lucide-react";

function formatDuration(startDate: Date, endDate: Date): string {
  const diffMs = endDate.getTime() - startDate.getTime();
  if (diffMs < 1000) return "<1s";
  if (diffMs < 60000) return `${Math.round(diffMs / 1000)}s`;
  const totalMinutes = Math.floor(diffMs / 60000);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0) return minutes > 0 ? `${hours}h ${minutes}m` : `${hours}h`;
  return `${minutes}m`;
}

function isValidDate(d: Date): boolean {
  return !isNaN(d.getTime());
}

function formatTime(date: Date): string {
  if (!isValidDate(date)) return "Pending";
  return format(date, "h:mm a");
}

function formatDatePrefix(date: Date): string {
  if (!isValidDate(date)) return "";
  if (isToday(date)) return "Today";
  if (isYesterday(date)) return "Yesterday";
  if (isThisYear(date)) return format(date, "MMM d");
  return format(date, "MMM d, yyyy");
}

function formatFullDateTime(date: Date): string {
  if (!isValidDate(date)) return "Pending";
  const datePrefix = formatDatePrefix(date);
  const time = formatTime(date);
  return `${datePrefix}, ${time}`;
}

export function SessionTimestamps({
  startTime,
  endTime,
  isRunning = false,
  compact = false,
  className = "",
}: {
  startTime: string | Date;
  endTime?: string | Date | null;
  isRunning?: boolean;
  compact?: boolean;
  className?: string;
}) {
  const start = new Date(startTime);
  const end = endTime ? new Date(endTime) : null;
  const now = new Date();

  if (!isValidDate(start)) return <span className={`text-xs font-mono text-muted-foreground/30 ${className}`}>Pending</span>;

  const durationStr = isRunning
    ? formatDuration(start, now)
    : end && isValidDate(end)
    ? formatDuration(start, end)
    : "Pending";

  if (compact) {
    const datePrefix = formatDatePrefix(start);
    const timeStr = formatTime(start);
    return (
      <span className={`text-xs font-mono text-muted-foreground/50 ${className}`} data-testid="session-timestamps">
        {datePrefix}, {timeStr} · {isRunning ? `${durationStr}…` : durationStr}
      </span>
    );
  }

  const startFullStr = formatFullDateTime(start);
  const endFullStr = isRunning ? "running…" : end && isValidDate(end) ? formatFullDateTime(end) : "Pending";

  return (
    <span className={`text-xs font-mono text-muted-foreground/50 inline-flex items-center gap-1 flex-wrap ${className}`} data-testid="session-timestamps">
      <Clock className="w-3 h-3 shrink-0" />
      <span>Started {startFullStr}</span>
      <span className="text-muted-foreground/30">·</span>
      <span>{isRunning ? `Running ${durationStr}` : `Ran ${durationStr}`}</span>
      <span className="text-muted-foreground/30">·</span>
      <span>{isRunning ? <span className="text-blue-400/60">running…</span> : `Ended ${endFullStr}`}</span>
    </span>
  );
}

export function PhaseTimestamps({
  logs,
  className = "",
}: {
  logs: { createdAt: string }[];
  className?: string;
}) {
  if (!logs.length) return null;
  const sorted = [...logs].sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  const first = new Date(sorted[0].createdAt);
  const last = new Date(sorted[sorted.length - 1].createdAt);
  if (!isValidDate(first) || !isValidDate(last)) return null;
  const duration = formatDuration(first, last);

  return (
    <span className={`text-xs font-mono text-muted-foreground/40 ${className}`} data-testid="phase-timestamps">
      {formatTime(first)} · {duration} · {formatTime(last)}
    </span>
  );
}
