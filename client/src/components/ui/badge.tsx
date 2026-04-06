import * as React from "react"
import { cva, type VariantProps } from "class-variance-authority"

import { cn } from "@/lib/utils"

const badgeVariants = cva(
  "whitespace-nowrap inline-flex items-center rounded-sm border px-2.5 py-0.5 text-xs font-semibold font-mono tracking-wider transition-colors focus:outline-none focus:ring-2 focus:ring-ring focus:ring-offset-2" +
  " hover-elevate",
  {
    variants: {
      variant: {
        default:
          "border-transparent bg-primary text-primary-foreground shadow-xs",
        secondary:
          "border-transparent bg-secondary text-secondary-foreground",
        destructive:
          "border-transparent bg-destructive text-destructive-foreground shadow-xs",
        outline:
          "border [border-color:var(--badge-outline)] text-[color:var(--codex-text-dim)] shadow-xs",
        codex:
          "bg-[rgba(207,164,92,0.10)] border-[rgba(207,164,92,0.30)] text-[rgba(207,164,92,0.90)] uppercase tracking-[0.15em]",
        "codex-complete":
          "bg-[rgba(54,215,183,0.08)] border-[rgba(54,215,183,0.22)] text-[rgba(54,215,183,0.85)] uppercase tracking-[0.15em]",
        "codex-pending":
          "bg-[rgba(207,164,92,0.05)] border-[rgba(207,164,92,0.14)] text-[rgba(207,164,92,0.45)] uppercase tracking-[0.15em]",
        "codex-retry":
          "bg-[rgba(245,158,11,0.10)] border-[rgba(245,158,11,0.28)] text-[rgba(245,158,11,0.88)] uppercase tracking-[0.15em]",
        "codex-hardlock":
          "bg-[rgba(225,29,72,0.10)] border-[rgba(225,29,72,0.30)] text-[rgba(225,29,72,0.88)] uppercase tracking-[0.15em]",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  );
}

export { Badge, badgeVariants }
