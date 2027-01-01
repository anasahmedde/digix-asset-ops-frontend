"use client";

import { AlertTriangle, Check, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";

import { MENU_PAGES } from "@/components/layout/sidebar";
import { Modal } from "@/components/ui/modal";
import { confirmAction } from "@/components/ui/confirm";
import api from "@/lib/api";
import { getApiError } from "@/lib/api-error";

/**
 * Every role against every capability, as a grid of ticks.
 *
 * A role is a record, so this is where the rights of a whole job are set at
 * once — tick a box and everybody holding that role gains it. The eleven
 * built-in roles can be adjusted; new ones can be written for the jobs this
 * organisation actually has.
 */
interface CapabilityDef {
  key: string;
  label: string;
  module: string;
  /** What sort of right it is: seeing, doing, deciding, or administering. */
  kind: "view" | "work" | "approve" | "admin";
  description: string;
  sensitive: boolean;
  /** Held by the Super Admin alone; no role or adjustment may grant it. */
  super_admin_only?: boolean;
  /** Rights this one cannot be used without: ticked with it, and locked on. */
  requires?: string[];
}

// The order the kinds read in, within a module: see it, work on it, sign
// it off, administer it.
const KINDS: CapabilityDef["kind"][] = ["view", "work", "approve", "admin"];
const KIND_LABEL: Record<CapabilityDef["kind"], string> = {
  view: "See", work: "Do", approve: "Approve & decide", admin: "Administer",
};

interface Role {
  id: string;
  key: string;
  label: string;
  description: string;
  capabilities: string[];
  is_builtin: boolean;
  is_active: boolean;
  holders: number;
}

const inputClass =
  "h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none focus:ring-1 focus:ring-primary/30";

export function RolesMatrix({ readOnly = false }: { readOnly?: boolean }) {
  const [caps, setCaps] = useState<CapabilityDef[]>([]);
  const [modules, setModules] = useState<string[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [draft, setDraft] = useState<Record<string, Set<string>>>({});
  const [saving, setSaving] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  // "copy_from" starts the new role with another's ticks.
  const [newRole, setNewRole] = useState({ label: "", description: "", copy_from: "" });
  // The custom role whose name or purpose is being rewritten.
  const [editing, setEditing] = useState<Role | null>(null);
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(() => {
    Promise.all([api.get("/accounts/capabilities/"), api.get("/accounts/roles/")])
      .then(([cat, rs]) => {
        setCaps(cat.data.capabilities);
        setModules(cat.data.modules);
        const rows: Role[] = rs.data.results ?? rs.data;
        setRoles(rows);
        setDraft(Object.fromEntries(rows.map((r) => [r.id, new Set(r.capabilities)])));
      })
      .catch((err) => toast.error(getApiError(err, "Could not load roles")))
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  const saved = useMemo(
    () => Object.fromEntries(roles.map((r) => [r.id, new Set(r.capabilities)])),
    [roles],
  );

  const changed = useCallback(
    (roleId: string) => {
      const now = draft[roleId];
      const was = saved[roleId];
      if (!now || !was) return false;
      return now.size !== was.size || [...now].some((k) => !was.has(k));
    },
    [draft, saved],
  );

  /** Everything this right brings, followed through. */
  function needs(capKey: string): Set<string> {
    const out = new Set<string>();
    const todo = [capKey];
    while (todo.length) {
      const at = todo.pop();
      for (const k of caps.find((c) => c.key === at)?.requires ?? []) {
        if (!out.has(k)) { out.add(k); todo.push(k); }
      }
    }
    return out;
  }

  async function toggle(roleId: string, capKey: string) {
    const held = draft[roleId] ?? new Set<string>();
    const isOn = held.has(capKey) || heldOnBy(roleId, capKey).length > 0;
    if (!isOn) {
      // Approving a budget brings seeing project costs and the project with it.
      setDraft((prev) => {
        const next = new Set(prev[roleId] ?? []);
        next.add(capKey);
        needs(capKey).forEach((k) => next.add(k));
        return { ...prev, [roleId]: next };
      });
      return;
    }
    // And the other way: without seeing projects nothing on a project can be
    // done, so the rights that need this one go with it - after asking.
    const goWith = caps.filter((c) => c.key !== capKey && held.has(c.key) && needs(c.key).has(capKey));
    if (goWith.length > 0) {
      const role = roles.find((r) => r.id === roleId);
      const what = caps.find((c) => c.key === capKey)?.label ?? capKey;
      const ok = await confirmAction({
        title: `Untick ${what} for ${role ? role.label : "this role"}?`,
        message: `These need it, so they are unticked too: ${goWith.map((c) => c.label).join(", ")}.`,
        confirmLabel: "Untick them all",
        danger: true,
      });
      if (!ok) return;
    }
    setDraft((prev) => {
      const next = new Set(prev[roleId] ?? []);
      next.delete(capKey);
      goWith.forEach((c) => next.delete(c.key));
      return { ...prev, [roleId]: next };
    });
  }

  /** A page is in a role's menu while it holds any right that shows it. */
  function showsPage(roleId: string, keys: string[]) {
    return keys.some((k) => (draft[roleId]?.has(k) ?? false) || heldOnBy(roleId, k).length > 0);
  }

  /** Put a page in a role's menu, or take it out with every right that
   *  needs it (client, 1-Jan-2027: "hide Teams, Warranties, Maintenance"). */
  async function togglePage(roleId: string, page: { name: string; keys: string[] }) {
    const held = draft[roleId] ?? new Set<string>();
    if (!showsPage(roleId, page.keys)) {
      setDraft((prev) => {
        const next = new Set(prev[roleId] ?? []);
        page.keys.forEach((k) => { next.add(k); needs(k).forEach((n) => next.add(n)); });
        return { ...prev, [roleId]: next };
      });
      return;
    }
    const goWith = caps.filter((c) => held.has(c.key) && !page.keys.includes(c.key)
      && page.keys.some((k) => needs(c.key).has(k)));
    const alsoHides = MENU_PAGES.filter((p) => p.name !== page.name && p.keys.every((k) => page.keys.includes(k)));
    if (goWith.length > 0 || alsoHides.length > 0) {
      const role = roles.find((r) => r.id === roleId);
      const ok = await confirmAction({
        title: `Take ${page.name} out of the menu for ${role ? role.label : "this role"}?`,
        message: [
          goWith.length ? `These rights need it, so they are unticked too: ${goWith.map((c) => c.label).join(", ")}.` : "",
          alsoHides.length ? `${alsoHides.map((p) => p.name).join(", ")} ${alsoHides.length === 1 ? "goes" : "go"} with it.` : "",
        ].filter(Boolean).join(" "),
        confirmLabel: "Take it out",
        danger: true,
      });
      if (!ok) return;
    }
    setDraft((prev) => {
      const next = new Set(prev[roleId] ?? []);
      page.keys.forEach((k) => next.delete(k));
      goWith.forEach((c) => next.delete(c.key));
      return { ...prev, [roleId]: next };
    });
  }

  /** Which ticked rights hold this one on for the role, by name. */
  function heldOnBy(roleId: string, capKey: string): string[] {
    const held = draft[roleId] ?? new Set<string>();
    return caps.filter((c) => held.has(c.key) && c.requires?.includes(capKey)).map((c) => c.label);
  }

  async function saveRole(role: Role) {
    setSaving(role.id);
    try {
      const { data } = await api.patch(`/accounts/roles/${role.id}/`, {
        capabilities: [...(draft[role.id] ?? [])],
      });
      setRoles((prev) => prev.map((r) => (r.id === role.id ? { ...r, ...data } : r)));
      toast.success(
        role.holders > 0
          ? `${role.label} updated — ${role.holders} ${role.holders === 1 ? "person" : "people"} affected`
          : `${role.label} updated`,
      );
    } catch (err) {
      toast.error(getApiError(err, "Could not save the role"));
    } finally {
      setSaving(null);
    }
  }

  /** Every changed role at once, then one word on what happened. */
  async function saveAll(changedRoles: Role[]) {
    setSaving("all");
    const done: string[] = [];
    try {
      for (const role of changedRoles) {
        const { data } = await api.patch(`/accounts/roles/${role.id}/`, {
          capabilities: [...(draft[role.id] ?? [])],
        });
        setRoles((prev) => prev.map((r) => (r.id === role.id ? { ...r, ...data } : r)));
        done.push(role.label);
      }
      const people = changedRoles.reduce((n, r) => n + r.holders, 0);
      toast.success(`Saved ${done.join(", ")}${people ? ` — ${people} ${people === 1 ? "person" : "people"} affected` : ""}`);
    } catch (err) {
      toast.error(getApiError(err, done.length ? `Saved ${done.join(", ")}; the rest did not save` : "Could not save the changes"));
    } finally {
      setSaving(null);
    }
  }

  function discard() {
    setDraft(Object.fromEntries(roles.map((r) => [r.id, new Set(r.capabilities)])));
  }

  async function createRole() {
    if (!newRole.label.trim()) {
      toast.error("Give the role a name");
      return;
    }
    setSaving("new");
    const from = roles.find((r) => r.id === newRole.copy_from);
    try {
      const { data } = await api.post("/accounts/roles/", {
        label: newRole.label.trim(),
        description: newRole.description.trim(),
        capabilities: from?.capabilities ?? [],
      });
      setRoles((prev) => [...prev, data]);
      setDraft((prev) => ({ ...prev, [data.id]: new Set(data.capabilities) }));
      setAdding(false);
      setNewRole({ label: "", description: "", copy_from: "" });
      toast.success(from ? `${data.label} added, starting from ${from.label}` : `${data.label} added — tick what it may do`);
    } catch (err) {
      toast.error(getApiError(err, "Could not add the role"));
    } finally {
      setSaving(null);
    }
  }

  async function renameRole() {
    if (!editing || !editing.label.trim()) {
      toast.error("Give the role a name");
      return;
    }
    setSaving(editing.id);
    try {
      const { data } = await api.patch(`/accounts/roles/${editing.id}/`, {
        label: editing.label.trim(), description: editing.description.trim(),
      });
      setRoles((prev) => prev.map((r) => (r.id === data.id ? { ...r, ...data } : r)));
      setEditing(null);
      toast.success(`${data.label} updated`);
    } catch (err) {
      toast.error(getApiError(err, "Could not update the role"));
    } finally {
      setSaving(null);
    }
  }

  async function removeRole(role: Role) {
    if (!(await confirmAction(`Delete the role "${role.label}"? This cannot be undone.`))) return;
    try {
      await api.delete(`/accounts/roles/${role.id}/`);
      setRoles((prev) => prev.filter((r) => r.id !== role.id));
      toast.success(`${role.label} deleted`);
    } catch (err) {
      toast.error(getApiError(err, "Could not delete the role"));
    }
  }

  if (loading) {
    return <p className="py-10 text-center text-sm text-muted-foreground">Loading roles…</p>;
  }

  const dirty = roles.filter((r) => changed(r.id));
  const ticks = dirty.reduce((n, r) => {
    const now = draft[r.id] ?? new Set<string>();
    const was = saved[r.id] ?? new Set<string>();
    return n + [...now].filter((k) => !was.has(k)).length + [...was].filter((k) => !now.has(k)).length;
  }, 0);
  const q = query.trim().toLowerCase();
  const shown = q
    ? caps.filter((c) => `${c.label} ${c.description} ${c.module} ${c.key}`.toLowerCase().includes(q))
    : caps;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {readOnly
            ? "What each role may do. Changing it needs the right to change what people may do."
            : "Tick what each role may do. Everybody holding that role is affected at once — a single person can still be adjusted from their own row on the Employees tab."}
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <label className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
            <input
              id="roles_search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a right…"
              aria-label="Find a capability"
              className="h-9 w-48 rounded-lg border border-border bg-card pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none"
            />
          </label>
          {!readOnly && (
            <button
              type="button"
              onClick={() => setAdding(true)}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-medium text-white"
            >
              <Plus className="h-3.5 w-3.5" /> New role
            </button>
          )}
        </div>
      </div>

      {/* Nothing is applied until it is saved: the bar says so, and stays in
          view however far down the list the ticks were made. */}
      {!readOnly && dirty.length > 0 && (
        <div className="sticky top-20 z-30 flex flex-wrap items-center gap-3 rounded-xl border border-amber-500/30 bg-amber-50 px-4 py-2.5 shadow-sm dark:bg-amber-950/60">
          <p className="min-w-0 flex-1 text-xs text-foreground">
            <span className="font-semibold">{ticks} unsaved {ticks === 1 ? "change" : "changes"}</span>
            {" "}on {dirty.map((r) => r.label).join(", ")}. Nothing changes for anyone until you save.
          </p>
          <button type="button" onClick={discard} disabled={saving === "all"}
            className="inline-flex h-8 items-center rounded-lg px-3 text-xs font-medium text-muted-foreground ring-1 ring-border hover:bg-secondary disabled:opacity-50">
            Discard
          </button>
          <button type="button" onClick={() => saveAll(dirty)} disabled={saving === "all"}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-primary px-3 text-xs font-semibold text-white disabled:opacity-50">
            <Check className="h-3.5 w-3.5" /> {saving === "all" ? "Saving…" : "Save changes"}
          </button>
        </div>
      )}

      <div className="overflow-x-auto rounded-xl border border-border">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead>
            <tr className="border-b border-border bg-secondary/50">
              <th className="sticky left-0 z-20 w-64 min-w-64 border-b border-border bg-secondary px-4 py-3 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground">
                Capability
              </th>
              {roles.map((role) => (
                <th key={role.id} className="w-20 min-w-20 border-b border-border px-1.5 py-3 text-center align-bottom">
                  <span className="block break-words text-xs font-semibold leading-tight text-foreground">{role.label}</span>
                  <span className="block text-2xs font-normal text-muted-foreground">
                    {role.holders} {role.holders === 1 ? "person" : "people"}
                  </span>
                  {!role.is_builtin && (
                    <span className="mt-1 inline-flex items-center gap-1">
                      <span className="rounded-full bg-primary/10 px-1.5 py-0.5 text-2xs font-medium text-primary">
                        custom
                      </span>
                      {!readOnly && (<>
                      <button
                        type="button"
                        onClick={() => setEditing(role)}
                        aria-label={`Rename ${role.label}`}
                        className="text-muted-foreground hover:text-foreground"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() => removeRole(role)}
                        aria-label={`Delete ${role.label}`}
                        className="text-muted-foreground hover:text-destructive"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                      </>)}
                    </span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.length === 0 && (
              <tr>
                <td colSpan={roles.length + 1} className="px-4 py-8 text-center text-sm text-muted-foreground">
                  No right matches &ldquo;{query}&rdquo;.
                </td>
              </tr>
            )}
            {!q && (
              <Fragment>
                <tr className="border-b border-border/60 bg-secondary/20">
                  <td className="sticky left-0 z-10 border-b border-border/60 bg-secondary px-4 py-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Pages in the menu
                  </td>
                  <td colSpan={roles.length} className="border-b border-border/60 px-4 py-1.5 text-2xs text-muted-foreground">
                    Untick a page and it leaves the menu of everyone in that role. A person&apos;s own adjustments on the Employees tab still count.
                  </td>
                </tr>
                {MENU_PAGES.map((page) => {
                  const shared = MENU_PAGES.filter((p) => p.name !== page.name && p.keys.some((k) => page.keys.includes(k)));
                  return (
                    <tr key={`menu-${page.name}`} className="group">
                      <td className="sticky left-0 z-10 border-b border-border/60 bg-card px-4 py-2 group-hover:bg-secondary">
                        <span className="text-sm font-medium text-foreground">{page.name}</span>
                        <span className="block text-2xs leading-snug text-muted-foreground">
                          Shown with {page.keys.map((k) => caps.find((c) => c.key === k)?.label ?? k).join(" or ")}
                          {shared.length > 0 && ` · together with ${shared.map((p) => p.name).join(", ")}`}
                        </span>
                      </td>
                      {roles.map((role) => (
                        <td key={role.id} className="border-b border-border/60 px-2 py-2 text-center group-hover:bg-secondary/20">
                          <input
                            type="checkbox"
                            checked={showsPage(role.id, page.keys)}
                            disabled={readOnly}
                            onChange={() => togglePage(role.id, page)}
                            aria-label={`${page.name} in the menu for ${role.label}`}
                            className="h-4 w-4 rounded border-border accent-[hsl(var(--primary))]"
                          />
                        </td>
                      ))}
                    </tr>
                  );
                })}
              </Fragment>
            )}
            {modules.map((mod) => {
              const rows = KINDS.flatMap((k) => shown.filter((c) => c.module === mod && c.kind === k));
              if (rows.length === 0) return null;
              return (
                <Fragment key={mod}>
                  <tr className="border-b border-border/60 bg-secondary/20">
                    <td className="sticky left-0 z-10 border-b border-border/60 bg-secondary px-4 py-1.5 text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
                      {mod}
                    </td>
                    <td colSpan={roles.length} className="border-b border-border/60" />
                  </tr>
                  {rows.map((cap, i) => (
                    <tr key={cap.key} className="group">
                      <td className="sticky left-0 z-10 border-b border-border/60 bg-card px-4 py-2 group-hover:bg-secondary">
                        {(i === 0 || rows[i - 1].kind !== cap.kind) && (
                          <span className="mb-1 block text-2xs font-semibold uppercase tracking-wider text-primary/80">
                            {KIND_LABEL[cap.kind]}
                          </span>
                        )}
                        <span className="flex items-center gap-1.5">
                          <span className="text-sm font-medium text-foreground">{cap.label}</span>
                          {cap.sensitive && (
                            <AlertTriangle className="h-3 w-3 shrink-0 text-amber-500" aria-label="Hands over real authority" />
                          )}
                          {cap.super_admin_only && (
                            <span className="rounded bg-secondary px-1.5 py-0.5 text-2xs font-medium text-muted-foreground">Administrator only</span>
                          )}
                        </span>
                        <span className="block text-2xs leading-snug text-muted-foreground">
                          {cap.description}
                        </span>
                        {(cap.requires ?? []).length > 0 && (
                          <span className="mt-0.5 block text-2xs text-primary/80">
                            Includes {cap.requires!.map((k) => caps.find((c) => c.key === k)?.label ?? k).join(" and ")}
                          </span>
                        )}
                      </td>
                      {roles.map((role) => {
                        const by = heldOnBy(role.id, cap.key);
                        const on = (draft[role.id]?.has(cap.key) ?? false) || by.length > 0;
                        return (
                          <td key={role.id} className="border-b border-border/60 px-2 py-2 text-center group-hover:bg-secondary/20">
                            <input
                              type="checkbox"
                              checked={on}
                              // Held on while a right that needs it is ticked; unticking it
                              // asks, then takes those rights with it.
                              disabled={readOnly || (!!cap.super_admin_only && role.key !== "super_admin")}
                              title={by.length ? `Needed by ${by.join(", ")} - unticking this unticks them too` : undefined}
                              onChange={() => toggle(role.id, cap.key)}
                              aria-label={`${cap.label} for ${role.label}`}
                              // Ticked because another right needs it: shown greyed.
                              className={`h-4 w-4 rounded border-border ${by.length ? "accent-[hsl(var(--muted-foreground))] opacity-50" : "accent-[hsl(var(--primary))]"}`}
                            />
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
          <tfoot>
            <tr className="border-t border-border bg-secondary/30">
              <td className="sticky left-0 z-10 border-t border-border bg-secondary px-4 py-2 text-xs font-medium text-muted-foreground">
                {dirty.length > 0
                  ? `${dirty.length} role${dirty.length === 1 ? "" : "s"} changed`
                  : "No changes"}
              </td>
              {roles.map((role) => (
                <td key={role.id} className="border-t border-border px-2 py-2 text-center">
                  <span className="block text-2xs text-muted-foreground">
                    {draft[role.id]?.size ?? 0}/{caps.length}
                  </span>
                  {changed(role.id) && (
                    <button
                      type="button"
                      onClick={() => saveRole(role)}
                      disabled={saving === role.id}
                      className="mt-1 inline-flex items-center gap-1 rounded-lg bg-primary px-2 py-1 text-2xs font-medium text-white disabled:opacity-50"
                    >
                      <Check className="h-3 w-3" /> {saving === role.id ? "Saving…" : "Save"}
                    </button>
                  )}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>

      <Modal open={editing !== null} onClose={() => setEditing(null)} title="Rename role" size="sm">
        {editing && (
          <div className="space-y-4">
            <div className="space-y-1.5">
              <label htmlFor="edit_role_label" className="text-xs font-medium text-muted-foreground">Name *</label>
              <input
                id="edit_role_label"
                autoFocus
                value={editing.label}
                onChange={(e) => setEditing((r) => (r ? { ...r, label: e.target.value } : r))}
                className={inputClass}
              />
            </div>
            <div className="space-y-1.5">
              <label htmlFor="edit_role_desc" className="text-xs font-medium text-muted-foreground">What it is for</label>
              <input
                id="edit_role_desc"
                value={editing.description}
                onChange={(e) => setEditing((r) => (r ? { ...r, description: e.target.value } : r))}
                className={inputClass}
              />
            </div>
            <div className="flex justify-end gap-3">
              <button
                type="button"
                onClick={() => setEditing(null)}
                className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={renameRole}
                disabled={saving === editing.id}
                className="inline-flex h-10 items-center rounded-lg bg-primary px-5 text-sm font-medium text-white disabled:opacity-50"
              >
                {saving === editing.id ? "Saving…" : "Save"}
              </button>
            </div>
          </div>
        )}
      </Modal>

      <Modal open={adding} onClose={() => setAdding(false)} title="New role" size="sm">
        <div className="space-y-4">
          <p className="text-xs text-muted-foreground">
            Name the job as your organisation says it. Start from a role that is close, or tick what it may do next.
          </p>
          <div className="space-y-1.5">
            <label htmlFor="role_label" className="text-xs font-medium text-muted-foreground">Name *</label>
            <input
              id="role_label"
              autoFocus
              value={newRole.label}
              onChange={(e) => setNewRole((s) => ({ ...s, label: e.target.value }))}
              placeholder="e.g. Site Auditor"
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="role_desc" className="text-xs font-medium text-muted-foreground">What it is for</label>
            <input
              id="role_desc"
              value={newRole.description}
              onChange={(e) => setNewRole((s) => ({ ...s, description: e.target.value }))}
              placeholder="Walks sites and reports; changes nothing"
              className={inputClass}
            />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="role_copy_from" className="text-xs font-medium text-muted-foreground">Start from</label>
            <select
              id="role_copy_from"
              value={newRole.copy_from}
              onChange={(e) => setNewRole((s) => ({ ...s, copy_from: e.target.value }))}
              className={inputClass}
            >
              <option value="">Nothing ticked</option>
              {roles.map((r) => (
                <option key={r.id} value={r.id}>{r.label} ({r.capabilities.length} rights)</option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => setAdding(false)}
              className="inline-flex h-10 items-center rounded-lg border border-border px-4 text-sm font-medium text-muted-foreground hover:bg-secondary hover:text-foreground"
            >
              <X className="mr-1.5 h-3.5 w-3.5" /> Cancel
            </button>
            <button
              type="button"
              onClick={createRole}
              disabled={saving === "new"}
              className="inline-flex h-10 items-center rounded-lg bg-primary px-5 text-sm font-medium text-white disabled:opacity-50"
            >
              {saving === "new" ? "Adding…" : "Add role"}
            </button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
