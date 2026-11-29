import React from "react";
import { cn } from "@/utils";

export interface SwitchProps {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  disabled?: boolean;
  id?: string;
  "aria-label"?: string;
  className?: string;
}

export const Switch: React.FC<SwitchProps> = ({
  checked,
  onCheckedChange,
  disabled = false,
  id,
  "aria-label": ariaLabel,
  className,
}) => {
  return (
    <button
      id={id}
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "relative inline-flex h-5 w-10 shrink-0 items-center rounded-full border transition-colors duration-150 cursor-pointer",
        "focus-visible:outline-2 focus-visible:outline-[var(--border-focus)] focus-visible:outline-offset-2",
        disabled && "opacity-50 cursor-not-allowed",
        checked
          ? "bg-[var(--accent-primary)] border-[var(--accent-primary)]"
          : "bg-[var(--bg-subtle)] border-[var(--border-strong)] hover:bg-[var(--bg-active)]",
        className
      )}
    >
      <span
        className={cn(
          "inline-block h-3.5 w-3.5 rounded-full transition-transform duration-150 shadow-xs",
          checked
            ? "translate-x-5 bg-[var(--accent-foreground)]"
            : "translate-x-1 bg-[var(--text-secondary)]"
        )}
      />
    </button>
  );
};
