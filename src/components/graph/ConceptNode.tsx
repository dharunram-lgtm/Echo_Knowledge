import React, { memo } from "react";
import { Handle, Position, type NodeProps, type Node } from "@xyflow/react";
import { Network, Cpu, BookOpen } from "lucide-react";
import type { ConceptRecord } from "@/types/tags";
import { useDeveloperMode } from "@/hooks/useDeveloperMode";
import { cn } from "@/utils";

export interface ConceptNodeData extends Record<string, unknown> {
  concept: ConceptRecord;
  degree: number;
  isSelected: boolean;
  isNeighbor: boolean;
  isDimmed: boolean;
  isSearchMatch: boolean;
  clusterColor?: string;
  isClusterMatch?: boolean;
}

export type ConceptNodeType = Node<ConceptNodeData, "conceptNode">;

export const ConceptNode: React.FC<NodeProps<ConceptNodeType>> = memo(({ data }) => {
  const { isDeveloperMode } = useDeveloperMode();
  const {
    concept,
    degree,
    isSelected,
    isNeighbor,
    isDimmed,
    isSearchMatch,
    clusterColor,
    isClusterMatch,
  } = data;

  const renderIcon = (category: string) => {
    switch (category?.toLowerCase()) {
      case "technology":
        return <Cpu className="w-3.5 h-3.5 text-[var(--status-info)]" />;
      case "concept":
        return <Network className="w-3.5 h-3.5 text-[var(--accent-primary)]" />;
      default:
        return <BookOpen className="w-3.5 h-3.5 text-[var(--text-secondary)]" />;
    }
  };

  const getCategoryBadgeClass = (category: string) => {
    switch (category?.toLowerCase()) {
      case "technology":
      case "concept":
        return "fluent-badge-info";
      default:
        return "";
    }
  };

  return (
    <div
      className={cn(
          "relative min-w-[155px] max-w-[225px] rounded-[var(--radius-lg)] p-2.5 transition-all duration-150 select-none cursor-pointer border",
          isSelected
            ? "bg-[var(--bg-elevated)] border-[var(--accent-primary)] shadow-[var(--shadow-dialog)] ring-2 ring-[var(--accent-primary)]/45 scale-[1.03] z-30"
            : isClusterMatch
          ? "bg-[var(--bg-elevated)] shadow-[var(--shadow-flyout)] ring-2 scale-[1.02] z-25"
          : isNeighbor
          ? "bg-[var(--bg-card)] border-[var(--status-success)] shadow-[var(--shadow-flyout)] ring-1 ring-[var(--status-success)]/30 z-20"
          : isSearchMatch
          ? "bg-[var(--bg-card)] border-[var(--status-warning)] shadow-[var(--shadow-flyout)] ring-2 ring-[var(--status-warning)]/35 z-20"
          : "bg-[var(--bg-card)] border-[var(--border-default)] hover:border-[var(--border-strong)] hover:bg-[var(--bg-card-hover)] shadow-[var(--shadow-rest)] z-10",
        isDimmed ? "opacity-25 grayscale-[30%] pointer-events-none" : "opacity-100",
      )}
      style={isClusterMatch && clusterColor ? { borderColor: clusterColor } : undefined}
    >
      {/* Multi-directional handles for clean connection angles */}
      <Handle type="target" position={Position.Top} className="!w-2 !h-2 !bg-[var(--border-strong)] !border-none opacity-0" />
      <Handle type="source" position={Position.Top} className="!w-2 !h-2 !bg-[var(--border-strong)] !border-none opacity-0" />
      <Handle type="target" position={Position.Bottom} className="!w-2 !h-2 !bg-[var(--border-strong)] !border-none opacity-0" />
      <Handle type="source" position={Position.Bottom} className="!w-2 !h-2 !bg-[var(--border-strong)] !border-none opacity-0" />
      <Handle type="target" position={Position.Left} className="!w-2 !h-2 !bg-[var(--border-strong)] !border-none opacity-0" />
      <Handle type="source" position={Position.Left} className="!w-2 !h-2 !bg-[var(--border-strong)] !border-none opacity-0" />
      <Handle type="target" position={Position.Right} className="!w-2 !h-2 !bg-[var(--border-strong)] !border-none opacity-0" />
      <Handle type="source" position={Position.Right} className="!w-2 !h-2 !bg-[var(--border-strong)] !border-none opacity-0" />

      {/* Node Header */}
      <div className="flex items-center justify-between gap-1.5 pb-1">
        <div className="flex items-center gap-1.5 min-w-0">
          <div className="p-1 rounded-[var(--radius-sm)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] shrink-0">
            {renderIcon(concept.category)}
          </div>
          <span className="text-xs font-semibold text-[var(--text-primary)] truncate" title={concept.name}>
            {concept.name}
          </span>
          {clusterColor && (
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: clusterColor }}
              title="Knowledge Cluster Member"
            />
          )}
        </div>

        {isDeveloperMode && degree > 0 && (
          <span
            className="fluent-badge text-[9px] px-1.5 py-0 shrink-0 font-mono"
            title={`${ degree } connected relationship(s)`}
          >
            {degree}
          </span>
        )}
      </div>

      {/* Category Tag */}
      <div className="flex items-center justify-between gap-1 mt-1">
        <span
          className={cn(
            "fluent-badge text-[9px] uppercase px-1.5 py-0",
            getCategoryBadgeClass(concept.category),
          )}
        >
          {concept.category}
        </span>
        {isNeighbor && (
          <span className="text-[9px] text-[var(--status-success)] font-medium tracking-tight">
            Connected
          </span>
        )}
      </div>

      {/* Description Snippet (Developer Mode or when selected) */}
      {(isDeveloperMode || isSelected) && concept.description && (
        <p className="text-[10px] text-[var(--text-tertiary)] truncate mt-1.5 italic border-t border-[var(--border-subtle)] pt-1">
          {concept.description}
        </p>
      )}
    </div>
  );
});

ConceptNode.displayName = "ConceptNode";
