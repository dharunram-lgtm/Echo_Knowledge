import React from "react";
import { cn } from "@/utils";

export interface CardProps extends React.HTMLAttributes<HTMLDivElement> {
  elevated?: boolean;
}

export const Card = React.forwardRef<HTMLDivElement, CardProps>(
    ({ className, elevated = false, children, ...props }, ref) => {
      return (
          <div
            ref={ref}
            className={cn(
              elevated ? "fluent-glass-flyout rounded-[var(--radius-lg)]" : "fluent-card",
              className
            )}
            {...props}
          >
            {children}
          </div>
          );
  }
          );

          Card.displayName = "Card";
