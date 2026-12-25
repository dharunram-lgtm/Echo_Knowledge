import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/utils";

export interface TooltipProps {
  content: React.ReactNode;
  children: React.ReactElement;
  side?: "top" | "bottom" | "left" | "right";
  offset?: number;
  disabled?: boolean;
  className?: string;
}

export const Tooltip: React.FC<TooltipProps> = ({
  content,
  children,
  side = "right",
  offset = 8,
  disabled = false,
  className,
}) => {
  const triggerRef = useRef<HTMLSpanElement>(null);
  const [coords, setCoords] = useState<{ top: number; left: number } | null>(null);
  const tooltipId = useId();

  const hide = () => setCoords(null);

  const show = () => {
    if (disabled || !triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    let top = rect.top + rect.height / 2;
    let left = rect.right + offset;

    if (side === "left") {
      left = rect.left - offset;
    } else if (side === "top") {
      top = rect.top - offset;
      left = rect.left + rect.width / 2;
    } else if (side === "bottom") {
      top = rect.bottom + offset;
      left = rect.left + rect.width / 2;
    }

    setCoords({ top, left });
  };

  useEffect(() => {
    if (disabled) hide();
  }, [disabled]);

  useEffect(() => {
    if (!coords) return;
    const onDismiss = () => hide();
    window.addEventListener("resize", onDismiss);
    window.addEventListener("scroll", onDismiss, true);
    return () => {
      window.removeEventListener("resize", onDismiss);
      window.removeEventListener("scroll", onDismiss, true);
    };
  }, [coords]);

  const positionTransform =
    side === "top"
      ? "-translate-x-1/2 -translate-y-full"
      : side === "bottom"
        ? "-translate-x-1/2"
        : side === "left"
          ? "-translate-x-full -translate-y-1/2"
          : "-translate-y-1/2";

  return (
    <span
      ref={triggerRef}
      className="inline-flex"
      onMouseEnter={show}
      onMouseLeave={hide}
      onFocus={show}
      onBlur={hide}
      aria-describedby={coords ? tooltipId : undefined}
    >
      {children}
      {coords &&
        !disabled &&
        createPortal(
          <div
            id={tooltipId}
            role="tooltip"
            className={cn(
              "fluent-glass-flyout fluent-animate-fade pointer-events-none fixed z-[120] whitespace-nowrap rounded-[var(--radius-md)] px-2.5 py-1 text-[11px] font-medium text-[var(--text-primary)]",
              positionTransform,
              className
            )}
            style={{ top: coords.top, left: coords.left }}
          >
            {content}
          </div>,
          document.body
        )}
    </span>
  );
};
