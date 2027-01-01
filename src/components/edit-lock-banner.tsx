"use client";

import { Lock, LockOpen } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { askReason } from "@/components/ui/confirm";
import api from "@/lib/api";
import { getApiError } from "@/lib/api-error";
import { useUser } from "@/lib/user-context";
import { formatDate } from "@/lib/utils";

/** The last day a record can be changed: the day before it locks. */
function lastDay(locksOn: string) {
  const d = new Date(`${locksOn}T00:00:00`);
  d.setDate(d.getDate() - 1);
  return formatDate(d);
}

/**
 * CR 31-Dec-2026: an installation locks 21 days after its project closes, a
 * maintenance visit 21 days after it is completed; until then only managers
 * ("Change completed work") change it. Says so, and offers the Super Admin
 * the reopen (another 21 days).
 */
export function EditLockBanner({ locked, locksOn, reopenUrl, noun, onReopened }: {
  locked?: boolean;
  /** The first day editing is refused; null while the record is open. */
  locksOn?: string | null;
  reopenUrl: string;
  /** "installation" or "visit". */
  noun: string;
  onReopened: () => void;
}) {
  const { can } = useUser();
  const [busy, setBusy] = useState(false);
  if (!locksOn) return null;

  async function reopen() {
    const reason = await askReason({
      title: `Reopen this ${noun} for 21 days?`,
      message: "It can be changed again for 21 days from now. The reason goes on its Activity.",
      confirmLabel: "Reopen",
      reason: { placeholder: "Why it needs changing" },
    });
    if (!reason) return;
    setBusy(true);
    try {
      await api.post(reopenUrl, { reason });
      toast.success(`Reopened for 21 days`);
      onReopened();
    } catch (err) {
      toast.error(getApiError(err, "Could not reopen it"));
    } finally {
      setBusy(false);
    }
  }

  if (!locked) {
    return (
      <p className="flex items-center gap-2 rounded-lg border border-border bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
        <LockOpen className="h-3.5 w-3.5 shrink-0" />
        {can("edit_closed_work")
          ? `Completed work: managers can change it until ${lastDay(locksOn)}. After that it locks.`
          : `Completed work: only managers can change it now, until ${lastDay(locksOn)}. After that it locks.`}
      </p>
    );
  }
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3">
      <p className="flex items-center gap-2 text-sm text-foreground">
        <Lock className="h-4 w-4 shrink-0 text-amber-600" />
        <span>
          <b>Locked.</b> This {noun} could be changed until {lastDay(locksOn)}.
          {!can("reopen_locked") && " Only the Super Admin can reopen it."}
        </span>
      </p>
      {can("reopen_locked") && (
        <button type="button" onClick={reopen} disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-lg border border-amber-500/50 px-3 py-1.5 text-xs font-medium text-foreground hover:bg-amber-500/15 disabled:opacity-50">
          <LockOpen className="h-3.5 w-3.5" /> Reopen for 21 days
        </button>
      )}
    </div>
  );
}
