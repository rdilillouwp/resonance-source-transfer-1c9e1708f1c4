import { Badge } from "@/components/ui/badge";

export function StatusBadge({ status }: { status: string }) {
  let variant: "default" | "secondary" | "destructive" | "outline" = "outline";
  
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
    case "hardlocked":
    case "failed":
    case "error":
      variant = "destructive";
      break;
  }

  return (
    <Badge variant={variant} className="capitalize font-mono text-xs shadow-sm">
      {status.replace("_", " ")}
    </Badge>
  );
}
