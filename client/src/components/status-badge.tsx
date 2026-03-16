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
    case "in_progress":
      variant = "secondary";
      displayText = "In Progress";
      break;
    case "interrupted":
      variant = "outline";
      displayText = "Interrupted";
      break;
    case "knowledge_gap":
      variant = "outline";
      displayText = "Knowledge Gap";
      extraClass = "text-amber-400 border-amber-500/40 bg-amber-500/10";
      break;
    case "hardlocked":
      variant = "destructive";
      displayText = "Blocked";
      break;
    case "hardlocked_reviewable":
      variant = "destructive";
      displayText = "Needs Review";
      extraClass = "text-orange-400 border-orange-500/40 bg-orange-500/10";
      break;
    case "failed":
    case "error":
      variant = "destructive";
      displayText = status.toLowerCase() === "failed" ? "Failed" : "Error";
      break;
  }

  return (
    <Badge variant={variant} className={`capitalize font-mono text-xs shadow-sm ${extraClass}`} data-testid="badge-session-status">
      {displayText}
    </Badge>
  );
}
