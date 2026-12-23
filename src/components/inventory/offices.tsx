"use client";

import { ArrowRightLeft, Building2, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";

import { Modal } from "@/components/ui/modal";
import { SearchSelect } from "@/components/ui/search-select";
import api from "@/lib/api";
import { getApiError } from "@/lib/api-error";
import { useUser } from "@/lib/user-context";
import { formatDateTime } from "@/lib/utils";

interface Office { id: string; name: string; city: string; is_head_office: boolean }
interface Held { item: string; sku: string; name: string; unit: string; quantity: number; total: number }
interface Transfer {
  id: string; transfer_number: string; item_name: string; item_sku: string; quantity: number;
  from_office_name: string; to_office_name: string; notes: string; sent_by_name: string; created_at: string;
}

const inputClass = "flex h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none focus:ring-1 focus:ring-primary/30";
const labelClass = "text-xs font-medium text-muted-foreground";
const th = "px-3 py-3 text-left text-xs font-medium text-muted-foreground";
const td = "px-3 py-3";

/** Stock per office and transfers between them (CR 23-Dec-2026 ref 12). */
export function Offices() {
  const { canAny } = useUser();
  const mayTransfer = canAny("manage_stock", "issue_stock");
  const mayAddOffice = canAny("manage_stock");
  const [offices, setOffices] = useState<Office[]>([]);
  const [office, setOffice] = useState("");
  const [held, setHeld] = useState<Held[]>([]);
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [items, setItems] = useState<{ id: string; label: string }[]>([]);
  const [sendOpen, setSendOpen] = useState(false);
  const [draft, setDraft] = useState({ item: "", quantity: "1", from_office: "", to_office: "", notes: "" });
  const [newOffice, setNewOffice] = useState<{ name: string; city: string } | null>(null);
  const [busy, setBusy] = useState(false);

  const loadOffices = useCallback(() => {
    api.get("/inventory/offices/").then(({ data }) => {
      const rows: Office[] = data.results ?? data;
      setOffices(rows);
      setOffice((o) => o || rows[0]?.id || "");
    }).catch(() => {});
    api.get("/inventory/transfers/", { params: { page_size: 100 } })
      .then(({ data }) => setTransfers(data.results ?? data)).catch(() => {});
  }, []);
  useEffect(loadOffices, [loadOffices]);
  useEffect(() => {
    if (!office) return;
    api.get(`/inventory/offices/${office}/stock/`).then(({ data }) => setHeld(data)).catch(() => setHeld([]));
  }, [office, transfers]);
  useEffect(() => {
    if (!sendOpen || items.length) return;
    api.get("/inventory/items/", { params: { page_size: 500 } }).then(({ data }) => setItems(
      ((data.results ?? data) as { id: string; sku: string; material_name?: string | null }[])
        .map((it) => ({ id: it.id, label: `${it.material_name ?? it.sku} · ${it.sku}` })),
    )).catch(() => {});
  }, [sendOpen, items.length]);

  async function send(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.item || !draft.from_office || !draft.to_office) { toast.error("Pick the item and both offices"); return; }
    setBusy(true);
    try {
      const { data } = await api.post("/inventory/transfers/", { ...draft, quantity: Number(draft.quantity) || 0 });
      toast.success(`${data.transfer_number}: ${data.quantity} sent to ${data.to_office_name}`);
      setSendOpen(false);
      setDraft({ item: "", quantity: "1", from_office: "", to_office: "", notes: "" });
      loadOffices();
    } catch (err) {
      toast.error(getApiError(err, "Could not send it"));
    } finally {
      setBusy(false);
    }
  }

  async function addOffice(e: React.FormEvent) {
    e.preventDefault();
    if (!newOffice?.name.trim()) return;
    try {
      await api.post("/inventory/offices/", newOffice);
      toast.success(`${newOffice.name} added`);
      setNewOffice(null);
      loadOffices();
    } catch (err) {
      toast.error(getApiError(err, "Could not add the office"));
    }
  }

  const current = offices.find((o) => o.id === office);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        {offices.map((o) => (
          <button key={o.id} type="button" onClick={() => setOffice(o.id)} aria-pressed={o.id === office}
            className={`inline-flex items-center gap-2 rounded-lg border px-3 py-2 text-sm font-medium transition-colors ${
              o.id === office ? "border-primary/40 bg-primary/10 text-primary" : "border-border text-muted-foreground hover:bg-secondary hover:text-foreground"}`}>
            <Building2 className="h-4 w-4" aria-hidden /> {o.name}{o.city ? ` (${o.city})` : ""}
          </button>
        ))}
        {mayAddOffice && (
          <button type="button" onClick={() => setNewOffice({ name: "", city: "" })} className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-border px-3 py-2 text-sm text-muted-foreground hover:text-foreground">
            <Plus className="h-4 w-4" aria-hidden /> Add office
          </button>
        )}
        {mayTransfer && (
          <button type="button" onClick={() => { setDraft((d) => ({ ...d, from_office: office })); setSendOpen(true); }}
            className="ml-auto inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white">
            <ArrowRightLeft className="h-4 w-4" aria-hidden /> Transfer stock
          </button>
        )}
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <div className="border-b border-border px-4 py-3">
          <h3 className="text-sm font-semibold text-foreground">Held at {current?.name ?? "…"}</h3>
          <p className="text-xs text-muted-foreground">
            {current?.is_head_office
              ? "Generic stock not sent to a city office. Receiving and issuing work on the head office."
              : "Generic stock transferred to this office and not sent back."}
          </p>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border bg-secondary/50"><th className={th}>Item</th><th className={th}>SKU</th><th className={`${th} text-right`}>Here</th><th className={`${th} text-right`}>Company total</th></tr></thead>
            <tbody>
              {held.length === 0 ? (
                <tr><td colSpan={4} className="px-3 py-8 text-center text-xs text-muted-foreground">Nothing held here yet.</td></tr>
              ) : held.map((h) => (
                <tr key={h.item} className="border-b border-border last:border-0">
                  <td className={`${td} font-medium text-foreground`}>{h.name}</td>
                  <td className={`${td} font-mono text-xs text-muted-foreground`}>{h.sku}</td>
                  <td className={`${td} text-right font-semibold text-foreground`}>{h.quantity} {h.unit}</td>
                  <td className={`${td} text-right text-muted-foreground`}>{h.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        <h3 className="border-b border-border px-4 py-3 text-sm font-semibold text-foreground">Transfers</h3>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="border-b border-border bg-secondary/50"><th className={th}>Transfer</th><th className={th}>Item</th><th className={`${th} text-right`}>Qty</th><th className={th}>From</th><th className={th}>To</th><th className={th}>Sent by</th><th className={th}>When</th></tr></thead>
            <tbody>
              {transfers.length === 0 ? (
                <tr><td colSpan={7} className="px-3 py-8 text-center text-xs text-muted-foreground">No stock has moved between offices yet.</td></tr>
              ) : transfers.map((t) => (
                <tr key={t.id} className="border-b border-border last:border-0">
                  <td className={`${td} font-mono text-xs font-semibold text-primary`}>{t.transfer_number}</td>
                  <td className={td}><span className="text-foreground">{t.item_name}</span>{t.notes && <span className="block text-2xs text-muted-foreground">{t.notes}</span>}</td>
                  <td className={`${td} text-right font-semibold`}>{t.quantity}</td>
                  <td className={td}>{t.from_office_name}</td>
                  <td className={td}>{t.to_office_name}</td>
                  <td className={td}>{t.sent_by_name}</td>
                  <td className={`${td} whitespace-nowrap text-muted-foreground`}>{formatDateTime(t.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <Modal open={sendOpen} onClose={() => setSendOpen(false)} title="Transfer stock" size="md">
        <form onSubmit={send} className="space-y-4">
          <div className="space-y-1.5">
            <label className={labelClass}>Item *</label>
            <SearchSelect options={items} value={draft.item} onChange={(v) => setDraft((d) => ({ ...d, item: v }))} placeholder="Search generic stock…" />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <div className="space-y-1.5">
              <label htmlFor="tr-from" className={labelClass}>From *</label>
              <select id="tr-from" value={draft.from_office} onChange={(e) => setDraft((d) => ({ ...d, from_office: e.target.value }))} className={inputClass}>
                <option value="">Pick…</option>
                {offices.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="tr-to" className={labelClass}>To *</label>
              <select id="tr-to" value={draft.to_office} onChange={(e) => setDraft((d) => ({ ...d, to_office: e.target.value }))} className={inputClass}>
                <option value="">Pick…</option>
                {offices.filter((o) => o.id !== draft.from_office).map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <label htmlFor="tr-qty" className={labelClass}>Quantity *</label>
              <input id="tr-qty" type="number" min={1} value={draft.quantity} onChange={(e) => setDraft((d) => ({ ...d, quantity: e.target.value }))} className={inputClass} />
            </div>
          </div>
          <div className="space-y-1.5">
            <label htmlFor="tr-notes" className={labelClass}>Note</label>
            <input id="tr-notes" maxLength={300} value={draft.notes} onChange={(e) => setDraft((d) => ({ ...d, notes: e.target.value }))} placeholder="e.g. For the Lahore mall job" className={inputClass} />
          </div>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setSendOpen(false)} className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-secondary">Cancel</button>
            <button type="submit" disabled={busy} className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? "Sending…" : "Send"}</button>
          </div>
        </form>
      </Modal>

      <Modal open={newOffice !== null} onClose={() => setNewOffice(null)} title="Add office" size="sm">
        <form onSubmit={addOffice} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="of-name" className={labelClass}>Name *</label>
            <input id="of-name" required maxLength={100} value={newOffice?.name ?? ""} onChange={(e) => setNewOffice((o) => o && { ...o, name: e.target.value })} placeholder="e.g. Lahore Office" className={inputClass} />
          </div>
          <div className="space-y-1.5">
            <label htmlFor="of-city" className={labelClass}>City</label>
            <input id="of-city" maxLength={100} value={newOffice?.city ?? ""} onChange={(e) => setNewOffice((o) => o && { ...o, city: e.target.value })} className={inputClass} />
          </div>
          <div className="flex justify-end gap-3">
            <button type="button" onClick={() => setNewOffice(null)} className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted-foreground hover:bg-secondary">Cancel</button>
            <button type="submit" className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-white">Add office</button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
