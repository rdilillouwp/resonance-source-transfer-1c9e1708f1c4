import * as React from "react"
import * as SeparatorPrimitive from "@radix-ui/react-separator"

import { cn } from "@/lib/utils"

const Separator = React.forwardRef<
  React.ElementRef<typeof SeparatorPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof SeparatorPrimitive.Root>
>(
  (
    { className, orientation = "horizontal", decorative = true, ...props },
    ref
  ) => (
    <SeparatorPrimitive.Root
      ref={ref}
      decorative={decorative}
      orientation={orientation}
      className={cn(
        "shrink-0",
        orientation === "horizontal" ? "h-[1px] w-full" : "h-full w-[1px]",
        className
      )}
      style={{
        background: orientation === "horizontal"
          ? "linear-gradient(90deg, transparent 0%, rgba(207,164,92,0.12) 20%, rgba(207,164,92,0.18) 50%, rgba(207,164,92,0.12) 80%, transparent 100%)"
          : "linear-gradient(180deg, transparent 0%, rgba(207,164,92,0.12) 20%, rgba(207,164,92,0.18) 50%, rgba(207,164,92,0.12) 80%, transparent 100%)",
      }}
      {...props}
    />
  )
)
Separator.displayName = SeparatorPrimitive.Root.displayName

export { Separator }
