"use client";

import { Flag as FlagIcon, PackagePlus, Pause } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { NewIssueRequest } from "@/components/inventory/new-issue-request";
import { askReason } from "@/components/ui/confirm";
import api from "@/lib/api";
import { getApiError } from "@/lib/api-error";
import { formatDateTime } from "@/lib/utils";

export interface OpenFlag {
  id: string;
  kind: "flag" | "hold";
  reason: string;
  by: string;
  at: string;
}

interface FlagRow {
  id: string;
  kind: "flag" | "hold";
  kind_display: string;
  reason: string;
  raised_by: string | null;
  raised_by_name: string;
  created_at: string;
  cleared_at: string | null;
  cleared_by_name: string;
  clear_note: string;
}

const TONE = {
  flag: "border-amber-500/30 bg-amber-500/5 text-amber-700 dark:text-amber-400",
  hold: "border-slate-400/40 bg-slate-500/5 text-slate-700 dark:text-slate-300",
};

/** The open flags and holds of one list row, as small labels. */
export function FlagBadges({ flags, issueRequests }: { flags?: OpenFlag[]; issueRequests?: number }) {
  const holds = (flags ?? []).filter((f) => f.kind === "hold");
  const raised = (flags ?? []).filter((f) => f.kind === "flag");
  if (!holds.length && !raised.length && !issueRequests) return null;
  const tip = (rows: OpenFlag[]) => rows.map((f) => `${f.reason} (${f.by}, ${formatDateTime(f.at)})`).join("\n");
  return (
    <span className="inline-flex flex-wrap gap-1">
      {holds.length > 0 && (
        <span title={tip(holds)} className="inline-flex items-center gap-1 rounded border border-slate-400/40 px-1.5 py-0.5 text-2xs font-medium text-slate-600 dark:text-slate-300">
          <Pause className="h-3 w-3" aria-hidden /> On hold
        </span>
      )}
      {raised.length > 0 && (
        <span title={tip(raised)} className="inline-flex items-center gap-1 rounded border border-amber-500/40 px-1.5 py-0.5 text-2xs font-medium text-amber-700 dark:text-amber-400">
          <FlagIcon className="h-3 w-3" aria-hidden /> {raised.length > 1 ? `${raised.length} flags` : "Flagged"}
        </span>
      )}
      {!!issueRequests && (
        <span title="Issue requests the store has not fully issued" className="inline-flex items-center gap-1 rounded border border-sky-500/40 px-1.5 py-0.5 text-2xs font-medium text-sky-700 dark:text-sky-400">
          <PackagePlus className="h-3 w-3" aria-hidden /> {issueRequests} issue req.
        </span>
      )}
    </span>
  );
}

/** The filter both lists offer: rows with an open flag, hold or issue request. */
export const FLAGGED_OPTIONS = [
  { value: "any", label: "Any flag, hold or issue request" },
  { value: "flag", label: "Flagged" },
  { value: "hold", label: "On hold" },
  { value: "issue_request", label: "Open issue request" },
];

/** Does a list row pass the Flags filter? */
export function matchesFlagged(row: { open_flags?: OpenFlag[]; open_issue_requests?: number }, value: string): boolean {
  if (!value) return true;
  const kinds = new Set((row.open_flags ?? []).map((f) => f.kind));
  const issues = (row.open_issue_requests ?? 0) > 0;
  if (value === "issue_request") return issues;
  if (value === "any") return kinds.size > 0 || issues;
  return kinds.has(value as OpenFlag["kind"]);
}

/** Flags, holds and issue requests on one project or ticket (CR 23-Dec-2026 ref 10). */
export function FlagsPanel({ project, ticket, forWhat, canHold, canRequest, onChanged }: {
  project?: string;
  ticket?: string;
  /** "PRJ-2026-0001" or the ticket number: names the issue request. */
  forWhat: string;
  canHold: boolean;
  /** May put material on the store's queue. */
  canRequest: boolean;
  onChanged?: () => void;
}) {
  const [rows, setRows] = useState<FlagRow[]>([]);
  const [showCleared, setShowCleared] = useState(false);
  const [requestOpen, setRequestOpen] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.get("/teams/flags/", { params: project ? { project } : { ticket } })
      .then(({ data }) => setRows(data.results ?? data))
      .catch(() => setRows([]));
  }, [project, ticket]);
  useEffect(load, [load]);

  async function raise(kind: "flag" | "hold") {
    const reason = await askReason({
      title: kind === "hold" ? `Put ${forWhat} on hold?` : `Raise a flag on ${forWhat}?`,
      message: kind === "hold" && project
        ? "The project shows On Hold until the hold is cleared. Your name and the time are recorded with the reason."
        : "Your name and the time are recorded with the reason.",
      confirmLabel: kind === "hold" ? "Put on hold" : "Raise flag",
      danger: false,
      reason: { placeholder: kind === "hold" ? "Why it is on hold" : "What is wrong" },
    });
    if (!reason) return;
    setBusy(true);
    try {
      await api.post("/teams/flags/", { kind, reason, ...(project ? { project } : { ticket }) });
      toast.success(kind === "hold" ? "On hold" : "Flag raised");
      load();
      onChanged?.();
    } catch (err) {
      toast.error(getApiError(err, "Could not save it"));
    } finally {
      setBusy(false);
    }
  }

  async function clear(row: FlagRow) {
    const note = await askReason({
      title: row.kind === "hold" ? "Take it off hold?" : "Clear this flag?",
      message: row.reason,
      confirmLabel: row.kind === "hold" ? "Take off hold" : "Clear flag",
      danger: false,
      reason: { placeholder: "What was done about it" },
    });
    if (!note) return;
    try {
      await api.post(`/teams/flags/${row.id}/clear/`, { note });
      toast.success("Cleared");
      load();
      onChanged?.();
    } catch (err) {
      toast.error(getApiError(err, "Could not clear it"));
    }
  }

  const open = rows.filter((r) => !r.cleared_at);
  const cleared = rows.filter((r) => r.cleared_at);
  const btn = "inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium text-foreground transition-colors hover:bg-secondary disabled:opacity-50";

  return (
    <section aria-label="Flags and holds" className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">Flags, holds &amp; issue requests</h3>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => raise("flag")} className={btn}>
            <FlagIcon className="h-3.5 w-3.5 text-amber-600" aria-hidden /> Raise flag
          </button>
          {canHold && (
            <button type="button" disabled={busy} onClick={() => raise("hold")} className={btn}>
              <Pause className="h-3.5 w-3.5" aria-hidden /> Hold
            </button>
          )}
          {canRequest && (
            <button type="button" onClick={() => setRequestOpen(true)} className={btn}>
              <PackagePlus className="h-3.5 w-3.5 text-sky-600" aria-hidden /> Issue request
            </button>
          )}
        </div>
      </div>
      {open.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">Nothing flagged or on hold.</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {open.map((r) => (
            <li key={r.id} className={`flex flex-wrap items-start justify-between gap-2 rounded-lg border px-3 py-2 ${TONE[r.kind]}`}>
              <div className="min-w-0">
                <p className="text-xs font-semibold">{r.kind === "hold" ? "On hold" : "Flag"}: <span className="font-normal text-foreground">{r.reason}</span></p>
                <p className="mt-0.5 text-2xs text-muted-foreground">{r.raised_by_name || "Someone"} · {formatDateTime(r.created_at)}</p>
              </div>
              <button type="button" onClick={() => clear(r)} className="rounded-md px-2 py-1 text-2xs font-medium text-primary hover:bg-primary/10">
                {r.kind === "hold" ? "Take off hold" : "Clear"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {cleared.length > 0 && (
        <div className="mt-2">
          <button type="button" onClick={() => setShowCleared((v) => !v)} className="text-2xs font-medium text-muted-foreground hover:text-foreground">
            {showCleared ? "Hide" : "Show"} cleared ({cleared.length})
          </button>
          {showCleared && (
            <ul className="mt-1.5 space-y-1">
              {cleared.map((r) => (
                <li key={r.id} className="text-2xs text-muted-foreground">
                  <span className="font-medium text-foreground">{r.kind_display}:</span> {r.reason} — {r.raised_by_name}, {formatDateTime(r.created_at)}; cleared by {r.cleared_by_name} {formatDateTime(r.cleared_at!)}{r.clear_note ? ` (${r.clear_note})` : ""}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      {canRequest && (
        <NewIssueRequest open={requestOpen} onClose={() => setRequestOpen(false)} onRaised={onChanged}
          project={project} ticket={ticket} forWhat={forWhat} />
      )}
    </section>
  );
}
