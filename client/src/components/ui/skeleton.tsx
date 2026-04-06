import { cn } from "@/lib/utils"

function Skeleton({
  className,
  ...props
}: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      className={cn("codex-skeleton rounded-md", className)}
      {...props}
    />
  )
}

export { Skeleton }
