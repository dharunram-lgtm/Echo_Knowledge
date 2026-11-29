import React, { memo } from "react";
import {
  BaseEdge,
  EdgeLabelRenderer,
  getBezierPath,
  type EdgeProps,
  type Edge,
} from "@xyflow/react";
import type { ConceptRelationshipRecord } from "@/types/graph";
import { useDeveloperMode } from "@/hooks/useDeveloperMode";
import { useTheme } from "@/hooks/useTheme";
import { cn } from "@/utils";

export interface RelationshipEdgeData extends Record<string, unknown> {
  relationship: ConceptRelationshipRecord;
  isSelected?: boolean;
  isDimmed?: boolean;
}

export type RelationshipEdgeType = Edge<RelationshipEdgeData, "relationshipEdge">;

  export function formatRelationshipLabel(relType: string): string {
    return relType
    .toLowerCase()
  .split("_")
  .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
  .join(" ");
}

export const RELATIONSHIP_COLOR_MAP: Record<
  string,
  { stroke: string; bg: string; text: string; lightText: string; border: string }
> = {
  USES: {
    stroke: "#0284c7",
    bg: "rgba(2, 132, 199, 0.14)",
    text: "#4cc2ff",
    lightText: "#0369a1",
    border: "rgba(2, 132, 199, 0.4)",
  },
  IS_A: {
    stroke: "#16a34a",
    bg: "rgba(22, 163, 74, 0.14)",
    text: "#6ccb5f",
    lightText: "#15803d",
    border: "rgba(22, 163, 74, 0.4)",
  },
  PART_OF: {
    stroke: "#64748b",
    bg: "rgba(100, 116, 139, 0.14)",
    text: "#cbd5e1",
    lightText: "#334155",
    border: "rgba(100, 116, 139, 0.4)",
  },
  RELATED_TO: {
    stroke: "#71717a",
    bg: "rgba(113, 113, 122, 0.14)",
    text: "#d4d4d8",
    lightText: "#3f3f46",
    border: "rgba(113, 113, 122, 0.4)",
  },
  IMPLEMENTS: {
    stroke: "#0d9488",
    bg: "rgba(13, 148, 136, 0.14)",
    text: "#2dd4bf",
    lightText: "#0f766e",
    border: "rgba(13, 148, 136, 0.4)",
  },
  REQUIRES: {
    stroke: "#d97706",
    bg: "rgba(217, 119, 6, 0.14)",
    text: "#fbbf24",
    lightText: "#b45309",
    border: "rgba(217, 119, 6, 0.4)",
  },
  COMPARED_WITH: {
    stroke: "#e11d48",
    bg: "rgba(225, 29, 72, 0.14)",
    text: "#fda4af",
    lightText: "#be123c",
    border: "rgba(225, 29, 72, 0.4)",
  },
  INCLUDES: {
    stroke: "#0891b2",
    bg: "rgba(8, 145, 178, 0.14)",
    text: "#67e8f9",
    lightText: "#0e7490",
    border: "rgba(8, 145, 178, 0.4)",
  },
};

export const RelationshipEdge: React.FC<EdgeProps<RelationshipEdgeType>> = memo((props) => {
  const { isDeveloperMode } = useDeveloperMode();
  const { resolvedTheme } = useTheme();

  const {
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
    data,
    selected,
    markerEnd,
  } = props;

  const relationship = data?.relationship;
  const isSelected = selected || data?.isSelected;
  const isDimmed = data?.isDimmed;

  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  });

  const relType = relationship?.relationship_type || "RELATED_TO";
  const styling = RELATIONSHIP_COLOR_MAP[relType] || RELATIONSHIP_COLOR_MAP.RELATED_TO;
  const isDark = resolvedTheme === "dark";

  const strokeWidth = isSelected ? 2.75 : 1.75;
  const strokeColor = isSelected ? "var(--accent-primary)" : styling.stroke;
  const opacity = isDimmed ? 0.15 : isSelected ? 1 : 0.78;

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        markerEnd={markerEnd}
        style={{
          stroke: strokeColor,
          strokeWidth,
          opacity,
          transition: "stroke 0.15s, stroke-width 0.15s, opacity 0.15s",
        }}
      />
      {relationship && (
        <EdgeLabelRenderer>
          <div
            style={{
              position: "absolute",
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
              pointerEvents: isDimmed ? "none" : "all",
              opacity,
              transition: "opacity 0.15s, transform 0.15s",
            }}
            className="nodrag nopan"
          >
            <div
              className={cn(
                "fluent-badge text-[9px] font-semibold py-0.5 px-2 rounded-full border shadow-xs flex items-center gap-1 cursor-pointer select-none transition-all",
                isSelected
                  ? "bg-[var(--accent-primary)] text-[var(--accent-foreground)] border-[var(--accent-primary)] ring-2 ring-[var(--accent-subtle)] scale-105 z-30"
                  : "hover:scale-105 hover:border-[var(--border-strong)] z-10",
              )}
              style={
                isSelected
                  ? undefined
                  : {
                    backgroundColor: isDark ? "rgba(24, 24, 28, 0.88)" : "rgba(255, 255, 255, 0.92)",
                    color: isDark ? styling.text : styling.lightText,
                    borderColor: styling.border,
                  }
              }
              title={
                isDeveloperMode
                  ? `${relType} (${(relationship.confidence * 100).toFixed(0)}% confidence)\n"${relationship.evidence}"`
                  : `${formatRelationshipLabel(relType)}\n"${relationship.evidence}"`
              }
            >
              <span>{isDeveloperMode ? relType : formatRelationshipLabel(relType)}</span>
              {isDeveloperMode && (
                <span className="opacity-75 font-mono text-[8px]">
                  {(relationship.confidence * 100).toFixed(0)}%
                </span>
              )}
            </div>
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
});

RelationshipEdge.displayName = "RelationshipEdge";
