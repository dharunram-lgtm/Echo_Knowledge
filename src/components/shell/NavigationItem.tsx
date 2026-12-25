import React, { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { NavigationItemConfig } from "@/types/navigation";
import { cn } from "@/utils";

interface NavigationItemProps {
  item: NavigationItemConfig;
  isActive: boolean;
  isCollapsed?: boolean;
  onClick: () => void;
}

interface TooltipPosition {
  top: number;
  left: number;
}

export const NavigationItem: React.FC<NavigationItemProps> = ({
  item,
  isActive,
  isCollapsed = false,
  onClick,
}) => {
  const Icon = item.icon;
  const buttonRef = useRef<HTMLButtonElement>(null);
  const [tooltipPosition, setTooltipPosition] = useState<TooltipPosition | null>(
    null,
  );
  const tooltipId = useId();

  const hideTooltip = () => setTooltipPosition(null);

  const showTooltip = () => {
    if (!isCollapsed || !buttonRef.current) return;
    const rect = buttonRef.current.getBoundingClientRect();
    setTooltipPosition({
      top: rect.top + rect.height / 2,
      left: rect.right + 10,
    });
  };

  useEffect(() => {
    if (!isCollapsed) {
      hideTooltip();
    }
  }, [isCollapsed]);

  useEffect(() => {
    if (!tooltipPosition) return;

    const hide = () => hideTooltip();
    window.addEventListener("resize", hide);
    window.addEventListener("scroll", hide, true);

    return () => {
      window.removeEventListener("resize", hide);
      window.removeEventListener("scroll", hide, true);
    };
  }, [tooltipPosition]);

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={() => {
          hideTooltip();
          onClick();
        }}
        onMouseEnter={showTooltip}
        onMouseLeave={hideTooltip}
        onFocus={showTooltip}
        onBlur={hideTooltip}
        aria-label={item.label}
        aria-current={isActive ? "page" : undefined}
        aria-describedby={
          isCollapsed && tooltipPosition ? tooltipId : undefined
        }
      className={cn(
        "fluent-nav-item w-full",
        isCollapsed ? "fluent-nav-item--collapsed" : "text-left",
        isActive
          ? "active font-medium"
          : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]",
      )}
      >
      <Icon
        className={cn(
          "h-4 w-4 shrink-0 transition-colors",
          isActive && "text-[var(--accent-primary)]",
        )}
        strokeWidth={isActive ? 2.1 : 1.85}
      />
      {!isCollapsed && (
        <span className="flex-1 truncate text-xs tracking-normal">
          {item.label}
        </span>
      )}
      {!isCollapsed && item.badge !== undefined && (
        <span className="fluent-badge ml-auto px-1.5 py-0 text-[10px]">
          {item.badge}
        </span>
      )}
    </button >

      { isCollapsed &&
      tooltipPosition &&
      createPortal(
        <div
          id={tooltipId}
          role="tooltip"
          className="fluent-glass-flyout fluent-animate-fade pointer-events-none fixed z-[100] -translate-y-1/2 whitespace-nowrap rounded-[var(--radius-md)] px-2.5 py-1.5 text-[11px] font-medium text-[var(--text-primary)]"
          style={{
            top: tooltipPosition.top,
            left: tooltipPosition.left,
          }}
        >
          {item.label}
        </div>,
        document.body,
      )
}
    </>
  );
};

export default NavigationItem;
