"use client";

import { cn } from "@/lib/utils";

type BadgeVariant = "default" | "success" | "warning" | "error" | "info" | "outline";

const variantClasses: Record<BadgeVariant, string> = {
  default: "bg-secondary text-secondary-foreground",
  success: "bg-emerald-500/10 text-emerald-600 ring-1 ring-emerald-500/20",
  warning: "bg-amber-500/10 text-amber-600 ring-1 ring-amber-500/20",
  error: "bg-red-500/10 text-red-600 ring-1 ring-red-500/20",
  info: "bg-blue-500/10 text-blue-600 ring-1 ring-blue-500/20",
  outline: "border border-border text-muted-foreground",
};

interface BadgeProps {
  children: React.ReactNode;
  variant?: BadgeVariant;
  dot?: string;
  className?: string;
}

export function Badge({ children, variant = "default", dot, className }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium",
        variantClasses[variant],
        className
      )}
    >
      {dot && <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: dot }} />}
      {children}
    </span>
  );
}

const STATUS_MAP: Record<string, BadgeVariant> = {
  active: "success",
  installed: "success",
  completed: "success",
  on_track: "success",
  working: "success",
  open: "info",
  in_progress: "warning",
  at_risk: "warning",
  sales_check: "info",
  under_maintenance: "warning",
  client_property: "info",
  pending: "warning",
  delayed: "error",
  decommissioned: "error",
  out_of_order: "error",
  critical: "error",
  closed: "outline",
  resolved: "success",
  blocked: "error",
  pending_review: "warning",
  approved: "success",
  rejected: "error",
};

export function StatusBadge({ status, label }: { status: string; label?: string }) {
  const variant = STATUS_MAP[status] || "default";
  const displayLabel = label || status.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
  return <Badge variant={variant}>{displayLabel}</Badge>;
}

/** How a fact reads: its colour, by what it says. */
export type InfoTone = "success" | "warning" | "error" | "info" | "violet" | "neutral";

const INFO_TONES: Record<InfoTone, { box: string; dot: string; text: string }> = {
  success: { box: "bg-emerald-500/10", dot: "bg-emerald-500", text: "text-emerald-700 dark:text-emerald-400" },
  warning: { box: "bg-amber-500/10", dot: "bg-amber-500", text: "text-amber-700 dark:text-amber-400" },
  error: { box: "bg-red-500/10", dot: "bg-red-500", text: "text-red-700 dark:text-red-400" },
  info: { box: "bg-blue-500/10", dot: "bg-blue-500", text: "text-blue-700 dark:text-blue-400" },
  violet: { box: "bg-violet-500/10", dot: "bg-violet-500", text: "text-violet-700 dark:text-violet-400" },
  neutral: { box: "bg-secondary", dot: "bg-slate-400", text: "text-foreground" },
};

/** The tone a status reads in, the same as its StatusBadge. */
export function statusTone(status: string): InfoTone {
  const v = STATUS_MAP[status];
  return v === "success" || v === "warning" || v === "error" || v === "info" ? v : "neutral";
}

/**
 * A fact about the record, not something to press (CR 23-Dec-2026 ref 15):
 * a small caption, a coloured dot and the value on a flat tint. No border,
 * no hover, no pointer, so it never passes for a button beside one.
 */
export function InfoPill({ label, tone = "neutral", title, children }: {
  label?: string;
  tone?: InfoTone;
  title?: string;
  children: React.ReactNode;
}) {
  const t = INFO_TONES[tone];
  return (
    <span title={title} className={cn("inline-flex cursor-default items-center gap-1.5 rounded-md px-2 py-1 text-xs leading-none", t.box)}>
      {label && <span className="text-muted-foreground">{label}</span>}
      <span aria-hidden className={cn("h-1.5 w-1.5 shrink-0 rounded-full", t.dot)} />
      <span className={cn("font-semibold", t.text)}>{children}</span>
    </span>
  );
}
