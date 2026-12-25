import React, { useEffect } from "react";
import { CheckCircle2, AlertTriangle, Info, XCircle, X } from "lucide-react";
import { cn } from "@/utils";

export type ToastVariant = "info" | "success" | "warning" | "danger";

export interface ToastProps {
  message: React.ReactNode;
  variant?: ToastVariant;
  onDismiss?: () => void;
  autoHideMs?: number;
  className?: string;
}

const ICONS: Record<ToastVariant, React.ReactNode> = {
  info: <Info className="h-4 w-4 text-[var(--status-info)] shrink-0" />,
  success: <CheckCircle2 className="h-4 w-4 text-[var(--status-success)] shrink-0" />,
  warning: <AlertTriangle className="h-4 w-4 text-[var(--status-warning)] shrink-0" />,
  danger: <XCircle className="h-4 w-4 text-[var(--status-danger)] shrink-0" />,
};

export const Toast: React.FC<ToastProps> = ({
  message,
  variant = "info",
  onDismiss,
  autoHideMs,
  className,
}) => {
  useEffect(() => {
    if (!autoHideMs || !onDismiss) return;
    const timer = window.setTimeout(onDismiss, autoHideMs);
    return () => window.clearTimeout(timer);
  }, [autoHideMs, onDismiss]);

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "fluent-glass-flyout fluent-animate-flyout flex items-center gap-2.5 rounded-[var(--radius-lg)] px-3.5 py-2.5 text-xs text-[var(--text-primary)]",
        className
      )}
    >
      {ICONS[variant]}
      <div className="flex-1 min-w-0">{message}</div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="fluent-button-subtle p-0.5 rounded-[var(--radius-xs)] shrink-0"
          aria-label="Dismiss notification"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
};
