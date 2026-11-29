import React from "react";
import { cn } from "@/utils";

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: "neutral" | "info" | "success" | "warning" | "danger";
}

export const Badge: React.FC<BadgeProps> = ({
  className,
  variant = "neutral",
  children,
  ...props
}) => {
  const variantClass =
    variant === "info"
      ? "fluent-badge-info"
      : variant === "success"
        ? "fluent-badge-success"
        : variant === "warning"
          ? "fluent-badge-warning"
          : variant === "danger"
            ? "fluent-badge-danger"
            : "";

  return (
      <span className={cn("fluent-badge", variantClass, className)} {...props}>
        {children}
      </span>
      );
};
