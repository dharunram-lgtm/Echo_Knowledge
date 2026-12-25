import React, { useState } from "react";
import { Activity as ActivityIcon, Clock, CheckCircle2, ShieldCheck } from "lucide-react";

type EventCategory = "all" | "runtime" | "security";

interface SystemEventItem {
  id: string;
  category: "runtime" | "security";
  title: string;
  timestamp: string;
  description: string;
  status: "success" | "info";
}

const SESSION_EVENTS: SystemEventItem[] = [
  {
    id: "runtime-init",
    category: "runtime",
    title: "ECHO Desktop Runtime Initialized",
    timestamp: "Current Session",
    description:
      "Core shell loaded, IPC communication channels established with safe capability profile.",
    status: "success",
  },
  {
    id: "security-boundaries",
    category: "security",
    title: "Security Boundaries Enforced",
    timestamp: "System Startup",
    description:
      "Restricted capability schema active. Arbitrary shell and raw disk access blocked.",
    status: "info",
  },
];

export const Activity: React.FC = () => {
  const [categoryFilter, setCategoryFilter] = useState<EventCategory>("all");

  const visibleEvents =
    categoryFilter === "all"
      ? SESSION_EVENTS
      : SESSION_EVENTS.filter((e) => e.category === categoryFilter);

  return (
    <div className="p-6 space-y-6 max-w-6xl mx-auto fluent-animate-fade">
      {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3 border-b border-[var(--border-subtle)]">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
                System Activity & Audit Log
              </h1>
              <span className="fluent-badge fluent-badge-info text-[10px]">Developer</span>
            </div>
            <p className="text-xs text-[var(--text-secondary)]">
              Runtime initialization, security boundary enforcement, and system audit trail.
            </p>
          </div>

          {/* Category Filters */}
          <div className="flex items-center gap-1.5" role="group" aria-label="Filter events by category">
            {(["all", "runtime", "security"] as EventCategory[]).map((cat) => (
              <button
                key={cat}
                type="button"
                aria-pressed={categoryFilter === cat}
                onClick={() => setCategoryFilter(cat)}
                className={`fluent-button text-xs py-1 px-2.5 capitalize ${categoryFilter === cat ? "fluent-button-primary" : ""
                  }`}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>

        {/* Activity Timeline */}
        <div className="fluent-card p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock className="w-4 h-4 text-[var(--text-secondary)]" />
                <h2 className="text-xs font-semibold text-[var(--text-primary)] uppercase tracking-wider">
                  Session Events
                </h2>
              </div>
              <span className="fluent-badge text-[10px]">
                {visibleEvents.length} {visibleEvents.length === 1 ? "event" : "events"}
              </span>
            </div>

            <div className="space-y-3">
                    {visibleEvents.map((event) => (
                      <div
                        key={event.id}
                        className="p-3.5 rounded-[var(--radius-md)] bg-[var(--bg-subtle)] border border-[var(--border-subtle)] flex items-start gap-3"
                      >
                        {event.status === "success" ? (
                          <CheckCircle2 className="w-4 h-4 text-[var(--status-success)] shrink-0 mt-0.5" />
                        ) : (
                          <ShieldCheck className="w-4 h-4 text-[var(--accent-primary)] shrink-0 mt-0.5" />
                        )}
                        <div className="flex-1 min-w-0">
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-medium text-[var(--text-primary)]">
                            <div className="flex items-center gap-2">
                              <span>{event.title}</span>
                              <span
                                className={`fluent-badge text-[9px] uppercase ${event.status === "success" ? "fluent-badge-success" : "fluent-badge-info"
                                  }`}
                              >
                                {event.category}
                              </span>
                            </div>
                            <span className="text-[10px] text-[var(--text-tertiary)] font-mono">
                              {event.timestamp}
                            </span>
                          </div>
                          <p className="text-[11px] text-[var(--text-secondary)] mt-1 leading-relaxed">
                            {event.description}
                          </p>
                        </div>
                      </div>
          ))}
                </div>
              </div>

                <div className="flex items-center justify-center p-4 text-[11px] text-[var(--text-tertiary)]">
                  <ActivityIcon className="w-3.5 h-3.5 mr-1.5" />
                  <span>Granular event logging will capture vector indexing and sync transactions in future phases.</span>
                </div>
              </div>
              );
};

              export default Activity;
