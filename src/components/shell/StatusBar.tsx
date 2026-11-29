import React from "react";
import { CheckCircle2, Shield, CloudOff, Cpu } from "lucide-react";
import { useAppInfo } from "@/hooks/useAppInfo";
import { useDeveloperMode } from "@/hooks/useDeveloperMode";

export const StatusBar: React.FC = () => {
  const appInfo = useAppInfo();
  const { isDeveloperMode } = useDeveloperMode();

  return (
        <footer className="fluent-glass-shell h-6 shrink-0 flex items-center justify-between px-3 text-[11px] border-t border-[var(--border-subtle)] bg-[var(--bg-statusbar)] text-[var(--text-tertiary)] select-none">
          <div className="flex items-center gap-3.5">
            {/* Readiness Indicator */}
            <div className="flex items-center gap-1.5 text-[var(--status-success)]">
              <CheckCircle2 className="w-3 h-3" />
              <span className="font-medium text-[var(--text-secondary)]">ECHO Ready</span>
            </div>

            {isDeveloperMode && (
              <>
                <span className="hidden sm:inline h-3 w-px bg-[var(--border-subtle)]" />

                {/* Phase Indicator */}
                <div className="hidden sm:flex items-center gap-1">
                  <span className="text-[var(--text-secondary)]">{appInfo.phase}</span>
                </div>

                <span className="hidden md:inline h-3 w-px bg-[var(--border-subtle)]" />

                {/* Sandbox Indicator */}
                <div className="hidden md:flex items-center gap-1">
                  <Shield className="w-3 h-3 text-[var(--text-tertiary)]" />
                  <span>Restricted Sandbox</span>
                </div>
          </>
        )}
      </div>

        <div className="flex items-center gap-3.5">
          {isDeveloperMode && (
            <>
              {/* Cloud Sync State */}
              <div className="hidden sm:flex items-center gap-1">
                <CloudOff className="w-3 h-3 text-[var(--text-tertiary)]" />
                <span>Drive Sync: Unconfigured</span>
              </div>

              <span className="hidden sm:inline h-3 w-px bg-[var(--border-subtle)]" />

              {/* AI Provider State */}
              <div className="hidden sm:flex items-center gap-1">
                <Cpu className="w-3 h-3 text-[var(--text-tertiary)]" />
                <span>Provider: None</span>
              </div>

              <span className="h-3 w-px bg-[var(--border-subtle)]" />
            </>
          )}

  {/* Version / Platform Info */ }
  <div className="font-mono text-[10px] text-[var(--text-tertiary)]">
    v{appInfo.version}
    {isDeveloperMode ? ` (${appInfo.platform})` : ""}
  </div>
      </div >
    </footer >
  );
};

export default StatusBar;
