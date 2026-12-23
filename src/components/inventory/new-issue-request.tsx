"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";

import { Modal } from "@/components/ui/modal";
import { SearchSelect } from "@/components/ui/search-select";
import api from "@/lib/api";
import { getApiError } from "@/lib/api-error";

const inputClass =
  "flex h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none focus:ring-1 focus:ring-primary/30 transition-colors";
const labelClass = "text-xs font-medium text-muted-foreground";

/** Ask the store for material: from Inventory, or for a whole project or
 *  ticket (CR 23-Dec-2026 ref 10, the "overall" issue request). */
export function NewIssueRequest({ open, onClose, onRaised, project, ticket, forWhat }: {
  open: boolean;
  onClose: () => void;
  onRaised?: () => void;
  project?: string;
  ticket?: string;
  /** Shown in the title: the project or ticket it is for. */
  forWhat?: string;
}) {
  const [newKind, setNewKind] = useState<"generic" | "unique">("generic");
  // The picker names the component; what the shelf holds is shown under
  // it once one is chosen, so the list stays readable.
  const [stock, setStock] = useState<{ id: string; label: string; kind: "generic" | "unique"; onHand: number; unit: string; where: string }[]>([]);
  const [draft, setDraft] = useState({ component: "", quantity: "1", purpose: "" });
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    // Read the shelf fresh each time the dialog opens: the figures move.
    if (!open) return;
    Promise.all([
      api.get("/inventory/items/", { params: { page_size: 500 } }),
      api.get("/inventory/products/", { params: { page_size: 500 } }),
    ]).then(([items, products]) => {
      type Item = { id: string; sku: string; material_name?: string | null; quantity: number; unit?: string; storage_location?: string; location?: string };
      type Product = { id: string; name: string; type_code: string; in_stock_count: number; storage_locations?: string[] };
      setStock([
        ...((items.data.results ?? items.data) as Item[]).map((it) => ({
          id: it.id, kind: "generic" as const, label: `${it.material_name ?? it.sku} · ${it.sku}`,
          onHand: it.quantity, unit: it.unit ?? "piece",
          // The bin, and the place kind when the stock is not on the warehouse shelf.
          where: [it.storage_location, it.location === "in_transit" ? "in transit to site" : ""].filter(Boolean).join(" · "),
        })),
        ...((products.data.results ?? products.data) as Product[]).map((p) => ({
          id: p.id, kind: "unique" as const, label: `${p.name} · ${p.type_code}`,
          onHand: p.in_stock_count, unit: "piece", where: (p.storage_locations ?? []).join(", "),
        })),
      ]);
    }).catch(() => {});
  }, [open]);

  async function submitNew(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const qty = Number(draft.quantity) || 0;
    if (!draft.component) { toast.error("Pick the component"); return; }
    if (qty < 1) { toast.error("Ask for at least one"); return; }
    if (!draft.purpose.trim()) { toast.error("Say what it is for"); return; }
    setCreating(true);
    try {
      const { data } = await api.post("/inventory/issuance-requests/", {
        [newKind === "unique" ? "unit_type" : "item"]: draft.component,
        quantity_requested: qty, purpose: draft.purpose.trim(),
        ...(project ? { project } : ticket ? { ticket } : { source: "other" }),
      });
      toast.success(`${data.request_number} is on the store's queue`);
      onClose();
      setDraft({ component: "", quantity: "1", purpose: "" });
      onRaised?.();
    } catch (err) {
      toast.error(getApiError(err, "Could not raise the request"));
    } finally {
      setCreating(false);
    }
  }

  return (
  <Modal open={open} onClose={onClose} title={forWhat ? `Issue request for ${forWhat}` : "New issue request"} size="md">
    <form onSubmit={submitNew} className="space-y-4">
      <p className="text-xs text-muted-foreground">
        {forWhat
          ? `Material for ${forWhat} as a whole, not for one requirement line. The store issues what it has, and what it lacks can be bought.`
          : "A request raised here follows the same road as one from a job: the store issues what it has, and what it lacks can be bought."}
      </p>
      <div className="grid gap-4 sm:grid-cols-[9rem_1fr] [&>*]:min-w-0">
        <div className="space-y-1.5">
          <label htmlFor="mr-kind" className={labelClass}>Kind</label>
          <select id="mr-kind" value={newKind} onChange={(e) => { setNewKind(e.target.value as "generic" | "unique"); setDraft((d) => ({ ...d, component: "" })); }} className={inputClass}>
            <option value="generic">Generic item</option>
            <option value="unique">Unique component</option>
          </select>
        </div>
        <div className="space-y-1.5">
          <label className={labelClass}>Component *</label>
          <SearchSelect
            options={stock.filter((o) => o.kind === newKind)}
            value={draft.component}
            onChange={(v) => setDraft((d) => ({ ...d, component: v }))}
            placeholder="Search stock…"
          />
          {(() => {
            const picked = stock.find((o) => o.id === draft.component);
            if (!picked) return null;
            const short = (Number(draft.quantity) || 0) > picked.onHand;
            return (
              <p className="text-xs text-muted-foreground">
                <span className="block font-medium text-foreground">{picked.label}</span>
                <span className={short ? "text-amber-600" : undefined}>
                  In stock: <span className="font-medium">{picked.onHand} {picked.unit}</span>
                  {picked.onHand > 0 && picked.where ? ` · ${picked.where}` : ""}
                  {short ? " — short; the balance can be sent to Procurement after raising" : ""}
                </span>
              </p>
            );
          })()}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-[9rem_1fr] [&>*]:min-w-0">
        <div className="space-y-1.5">
          <label htmlFor="mr-qty" className={labelClass}>Quantity *</label>
          <input id="mr-qty" type="number" min={1} value={draft.quantity} onChange={(e) => setDraft((d) => ({ ...d, quantity: e.target.value }))} className={inputClass} />
        </div>
        <div className="space-y-1.5">
          <label htmlFor="mr-purpose" className={labelClass}>What for *</label>
          <input id="mr-purpose" value={draft.purpose} onChange={(e) => setDraft((d) => ({ ...d, purpose: e.target.value }))} placeholder="e.g. Site office rewire" className={inputClass} />
        </div>
      </div>
      <div className="flex justify-end gap-3">
        <button type="button" onClick={onClose} className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary">Cancel</button>
        <button type="submit" disabled={creating} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{creating ? "Raising…" : "Raise request"}</button>
      </div>
    </form>
  </Modal>
  );
}
