import { Badge } from "@/components/ui/badge";

export function StatusBadge({ status }: { status: string }) {
  let variant: "default" | "secondary" | "destructive" | "outline" = "outline";
  let displayText = status.replace("_", " ");
  let extraClass = "";
  
  switch (status.toLowerCase()) {
    case "completed":
      variant = "default";
      displayText = "Completed";
      break;
    case "completed_with_errors":
      variant = "outline";
      displayText = "Completed (Errors)";
      extraClass = "text-amber-400 border-amber-500/40 bg-amber-500/10";
      break;
    case "finalizing":
      variant = "secondary";
      displayText = "Finalizing";
      extraClass = "text-blue-400 border-blue-500/40 bg-blue-500/10";
      break;
    case "in_progress":
      variant = "secondary";
      displayText = "Running";
      break;
    case "interrupted":
      variant = "outline";
      displayText = "Interrupted";
      break;
    case "knowledge_gap":
      variant = "outline";
      displayText = "Incomplete";
      extraClass = "text-amber-400 border-amber-500/40 bg-amber-500/10";
      break;
    case "hardlocked":
      variant = "destructive";
      displayText = "Blocked";
      break;
    case "hardlocked_reviewable":
      variant = "destructive";
      displayText = "Under Review";
      extraClass = "text-orange-400 border-orange-500/40 bg-orange-500/10";
      break;
    case "failed":
    case "error":
      variant = "destructive";
      displayText = status.toLowerCase() === "failed" ? "Failed" : "Error";
      break;
  }

  return (
    <Badge variant={variant} className={`capitalize text-sm shadow-sm ${extraClass}`} data-testid="badge-session-status">
      {displayText}
    </Badge>
  );
}
