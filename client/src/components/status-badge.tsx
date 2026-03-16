import { Badge } from "@/components/ui/badge";

export function StatusBadge({ status }: { status: string }) {
  let variant: "default" | "secondary" | "destructive" | "outline" = "outline";
  let displayText = status.replace("_", " ");
  let extraClass = "";
  
  switch (status.toLowerCase()) {
    case "completed":
      variant = "default";
      break;
    case "in_progress":
      variant = "secondary";
      break;
    case "interrupted":
      variant = "outline";
      break;
    case "knowledge_gap":
      variant = "outline";
      displayText = "Knowledge Gap";
      extraClass = "text-amber-400 border-amber-500/40 bg-amber-500/10";
      break;
    case "hardlocked":
      variant = "destructive";
      displayText = "Stopped";
      break;
    case "failed":
    case "error":
      variant = "destructive";
      break;
    case "hardlocked_reviewable":
      variant = "destructive";
      displayText = "Reviewable Gate";
      extraClass = "text-orange-400 border-orange-500/40 bg-orange-500/10";
      break;
  }

  return (
    <Badge variant={variant} className={`capitalize font-mono text-xs shadow-sm ${extraClass}`} data-testid="badge-session-status">
      {displayText}
    </Badge>
  );
}
