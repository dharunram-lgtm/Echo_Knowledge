import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ChevronRight, Layers, RotateCcw, X } from "lucide-react";
import type { KnowledgeCluster } from "@/types/graph";

interface ClusterFilterBarProps {
  clusters: KnowledgeCluster[];
  selectedClusterId: string | null;
  onSelectCluster: (clusterId: string | null) => void;
  onRecomputeClusters: () => void;
  isRecomputing?: boolean;
}

interface PopupPosition {
  top: number;
  left: number;
  maxHeight: number;
}

export const ClusterFilterBar: React.FC<ClusterFilterBarProps> = ({
  clusters,
  selectedClusterId,
  onSelectCluster,
  onRecomputeClusters,
  isRecomputing = false,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [popupPos, setPopupPos] = useState<PopupPosition | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);

  const selectedCluster = selectedClusterId
    ? clusters.find((cl) => cl.id === selectedClusterId) ?? null
    : null;

  const updatePosition = () => {
    if (!triggerRef.current) return;
    const rect = triggerRef.current.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;
    const popupWidth = Math.min(320, viewportW - 24);
    const spaceBelow = viewportH - rect.bottom - 16;
    const maxHeight = Math.max(200, Math.min(360, spaceBelow));
    const left = Math.max(12, Math.min(rect.left, viewportW - popupWidth - 12));

    setPopupPos({
      top: rect.bottom + 6,
      left,
      maxHeight,
    });
  };

  useEffect(() => {
    if (!isOpen) return;
    updatePosition();

    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popupRef.current?.contains(target)
      ) {
        return;
      }
      setIsOpen(false);
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        setIsOpen(false);
        triggerRef.current?.focus();
      }
    };

    const handleResize = () => updatePosition();

    document.addEventListener("mousedown", handleClickOutside);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("resize", handleResize);

    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("resize", handleResize);
    };
  }, [isOpen]);

  if (clusters.length === 0) return null;

  return (
    <div className="fluent-card px-3 py-2 text-xs">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <button
            ref={triggerRef}
            type="button"
            onClick={() => setIsOpen((prev) => !prev)}
            aria-expanded={isOpen}
            aria-controls="cluster-filter-popup"
            aria-haspopup="listbox"
            className="fluent-button-subtle inline-flex items-center gap-1.5 px-2 py-1 rounded-[var(--radius-md)] text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            {isOpen ? (
              <ChevronDown className="w-3.5 h-3.5 text-[var(--text-tertiary)] shrink-0" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 text-[var(--text-tertiary)] shrink-0" />
            )}
            <Layers className="w-3.5 h-3.5 text-[var(--status-success)] shrink-0" />
            <span>Clusters</span>
            <span className="fluent-badge text-[10px] py-0 px-1.5">
              {clusters.length}
            </span>
          </button>

          {selectedCluster && (
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="fluent-badge text-[11px] py-0.5 px-2.5 text-white flex items-center gap-1.5 truncate"
                style={{
                  backgroundColor: selectedCluster.color,
                  borderColor: selectedCluster.color,
                }}
              >
                <span className="w-1.5 h-1.5 rounded-full bg-white shrink-0" />
                <span className="truncate max-w-[180px] font-medium">
                  {selectedCluster.name}
                </span>
              </span>
              <button
                type="button"
                onClick={() => onSelectCluster(null)}
                className="fluent-button-subtle p-1 rounded-[var(--radius-xs)] text-[var(--text-tertiary)] hover:text-[var(--text-primary)]"
                title="Clear cluster filter"
                aria-label="Clear cluster filter"
              >
                <X className="w-3 h-3" />
              </button>
            </div>
          )}
        </div>

        <button
          type="button"
          onClick={onRecomputeClusters}
          disabled={isRecomputing}
          className="fluent-button p-1.5 text-[var(--text-tertiary)] hover:text-[var(--text-primary)] shrink-0"
          title="Recompute clusters using graph community detection"
          aria-label="Recompute clusters"
        >
          <RotateCcw className={`w-3.5 h-3.5 ${isRecomputing ? "animate-spin" : ""}`} />
        </button>
      </div>

      {/* Floating Vertical Cluster Selection Popup */}
      {isOpen &&
        popupPos &&
        createPortal(
          <div
            ref={popupRef}
            id="cluster-filter-popup"
            role="listbox"
            aria-label="Knowledge clusters"
            className="fluent-glass-flyout fixed z-[80] w-80 max-w-[calc(100vw-24px)] rounded-[var(--radius-lg)] overflow-hidden flex flex-col"
            style={{
              top: popupPos.top,
              left: popupPos.left,
              maxHeight: popupPos.maxHeight,
            }}
          >
            {/* Popup Header */}
            <div className="px-3 py-2 border-b border-[var(--border-subtle)] flex items-center justify-between text-[11px] font-semibold text-[var(--text-secondary)]">
              <span>Filter by Cluster</span>
              <span className="fluent-badge text-[10px] py-0 px-1.5">
                {clusters.length}
              </span>
            </div>

            {/* Vertically Scrollable List (hidden scrollbar) */}
            <div className="fluent-scrollbar-hidden flex-1 overflow-y-auto overflow-x-hidden p-1.5 space-y-1">
              {/* All Clusters Reset Option */}
              <button
                type="button"
                role="option"
                aria-selected={selectedClusterId === null}
                onClick={() => {
                  onSelectCluster(null);
                  setIsOpen(false);
                }}
                className={`w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-[var(--radius-md)] text-xs text-left transition-colors cursor-pointer ${selectedClusterId === null
                  ? "bg-[var(--accent-subtle)] text-[var(--accent-primary)] font-semibold"
                  : "text-[var(--text-primary)] hover:bg-[var(--bg-active)]"
                  }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <Layers className="w-3.5 h-3.5 shrink-0" />
                  <span>All Clusters</span>
                </span>
                {selectedClusterId === null && (
                  <Check className="w-3.5 h-3.5 shrink-0" />
                )}
              </button>

              {/* Cluster Entries */}
              {clusters.map((cl) => {
                const isSelected = selectedClusterId === cl.id;
                return (
                  <button
                    key={cl.id}
                    type="button"
                    role="option"
                    aria-selected={isSelected}
                    onClick={() => {
                      onSelectCluster(isSelected ? null : cl.id);
                      setIsOpen(false);
                    }}
                    title={cl.description || cl.name}
                    className={`w-full flex items-start justify-between gap-2.5 px-2.5 py-2 rounded-[var(--radius-md)] text-xs text-left transition-colors cursor-pointer ${isSelected
                      ? "bg-[var(--accent-subtle)] text-[var(--text-primary)] font-semibold"
                      : "text-[var(--text-secondary)] hover:bg-[var(--bg-active)] hover:text-[var(--text-primary)]"
                      }`}
                  >
                    <span className="flex items-start gap-2 min-w-0 flex-1">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0 mt-1"
                        style={{ backgroundColor: cl.color }}
                      />
                      <span className="break-words whitespace-normal leading-snug">
                        {cl.name}
                      </span>
                    </span>
                    <span className="flex items-center gap-1.5 shrink-0 mt-0.5">
                      <span className="fluent-badge text-[10px] py-0 px-1.5 font-mono">
                        {cl.size}
                      </span>
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-[var(--accent-primary)] shrink-0" />
                      )}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>,
          document.body,
        )}
    </div>
  );
};
