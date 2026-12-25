import React from "react";
import { cn } from "@/utils";

export interface SkeletonProps extends React.HTMLAttributes<HTMLDivElement> {
  rounded?: "sm" | "md" | "lg" | "full";
}

export const Skeleton: React.FC<SkeletonProps> = ({
  className,
  rounded = "md",
  ...props
}) => {
  const radiusClass =
    rounded === "sm"
      ? "rounded-[var(--radius-sm)]"
      : rounded === "lg"
        ? "rounded-[var(--radius-lg)]"
        : rounded === "full"
          ? "rounded-full"
          : "rounded-[var(--radius-md)]";

  return (
    <div
      aria-hidden="true"
      className={cn("fluent-skeleton", radiusClass, className)}
      {...props}
    />
  );
};
