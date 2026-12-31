"use client";

import {
  AlertTriangle,
  ArrowLeft,
  Check,
  CheckCircle,
  ChevronRight,
  ClipboardList,
  Eye,
  FileSpreadsheet,
  Pause,
  Play,
  Pencil,
  Plus,
  Search,
  ShoppingCart,
  Trash2,
  Truck,
  X,
  XCircle,
} from "lucide-react";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";

import { ActivityPanel } from "@/components/activity-panel";
import { RecordChat } from "@/components/record-chat";
import { PriceApprovals } from "@/components/procurement/price-approvals";
import { ClientWarranties } from "@/components/projects/client-warranties";
import { ProjectRequirements } from "@/components/projects/project-requirements";
import { ProjectBudgetSummary } from "@/components/projects/project-budget-summary";
import { ProjectPlanning } from "@/components/projects/project-planning";
import { ProjectActuals } from "@/components/projects/project-actuals";
import { todayIso } from "@/lib/utils";
import api from "@/lib/api";
import { aboutProject, useReloadOnNotice } from "@/lib/notification-context";
import { getApiError } from "@/lib/api-error";
import { CURRENCIES } from "@/lib/currency";
import { useUser } from "@/lib/user-context";
import { StatCard } from "@/components/ui/stat-card";
import { InfoPill, StatusBadge, statusTone } from "@/components/ui/badge";
import { CLIENT_STATUSES } from "@/lib/project-status";
import { CopyButton } from "@/components/ui/copy-button";
import { FilterBar } from "@/components/ui/filter-bar";
import { FLAGGED_OPTIONS, FlagBadges, FlagsPanel, matchesFlagged, type OpenFlag } from "@/components/flags/flags-panel";
import { Modal } from "@/components/ui/modal";
import { SearchSelect } from "@/components/ui/search-select";
import { DonutChart } from "@/components/charts/donut-chart";
import { BarChart } from "@/components/charts/bar-chart";
import type { ProjectMapDevice } from "@/components/map/projects-map";
import { SortTh, sortRows, useSortState } from "@/components/ui/sortable";
import { askReason, confirmAction } from "@/components/ui/confirm";

interface ClientOpt { id: string; name: string }
interface Option { id: string; label: string }

/** An asset as the picker needs it: what to call it and where it is. */
interface DeviceRow { id: string; asset_code: string; display_name: string | null; current_site?: string | null; site_name?: string | null }

/** Sites read as "name · city": several can share a name, and the city is what
 *  tells them apart on a list. */
function siteLabels(rows: { id: string; name: string; city?: string }[]): Option[] {
  return rows.map((s) => ({ id: s.id, label: s.city ? `${s.name} · ${s.city}` : s.name }));
}

// The phases the work actually goes through, in order. The commercial run-up
// is one phase to the delivery team. "On Hold" and "Lost" are off-ramps.
const PHASES = [
  { value: "planning", label: "Planning", tracks: "Estimate agreed and the budget signed off" },
  { value: "procurement", label: "Procurement", tracks: "Every part procured and issued, every bought asset received" },
  { value: "production", label: "Production", tracks: "Every operation on every route finished" },
  { value: "installation", label: "Installation", tracks: "The installation checklist worked through on site" },
  { value: "handover", label: "Completed", tracks: "Assets accepted by the client and running" },
];
// What each phase card's colour means.
const PHASE_TONES: Record<string, { card: string; text: string; bar: string; label?: string }> = {
  done: { card: "border-emerald-500/40 bg-emerald-500/5", text: "text-emerald-700 dark:text-emerald-400", bar: "bg-emerald-500" },
  progress: { card: "border-blue-500/50 bg-blue-500/5", text: "text-blue-700 dark:text-blue-300", bar: "bg-blue-500", label: "In progress" },
  risk: { card: "border-amber-500/60 bg-amber-500/10", text: "text-amber-700 dark:text-amber-300", bar: "bg-amber-500", label: "At risk" },
  delayed: { card: "border-red-500/50 bg-red-500/5", text: "text-red-700 dark:text-red-300", bar: "bg-red-500", label: "Delayed" },
  hold: { card: "border-slate-400/60 bg-slate-500/10", text: "text-slate-600 dark:text-slate-300", bar: "bg-slate-400", label: "On hold" },
  todo: { card: "border-border bg-secondary/40", text: "text-muted-foreground", bar: "bg-muted-foreground/30" },
};
const OFF_RAMP_PHASES = [
  { value: "on_hold", label: "On Hold", action: "Put on hold", lift: "Lift hold" },
  { value: "lost", label: "Order Lost", action: "Mark order lost", lift: "Undo order lost" },
];
const CONTRACT_TYPES = [
  { value: "sold", label: "Sold Outright" },
  { value: "rental", label: "Rental" },
  { value: "sample_foc", label: "Sample (FOC)" },
  { value: "sample_paid", label: "Sample (Paid)" },
];
// The statuses a project moves through, as the dashboard summary lists them.
const PROJECT_STATUSES = [
  { value: "planning", label: "Planning" },
  { value: "on_track", label: "On Track" },
  { value: "at_risk", label: "At Risk" },
  { value: "delayed", label: "Delayed" },
  { value: "on_hold", label: "On Hold" },
  { value: "sales_check", label: "Sales Check for Request Completion" },
  { value: "completed", label: "Completed" },
];
// Work no longer running: not in the default "ongoing" list.
const PARKED = ["sales_check", "completed", "on_hold"];
const emptyForm = {
  name: "", description: "", location: "", status: "planning", phase: "planning",
  client: "", site: "", sites: [] as string[], manager: "", start_date: "", target_date: "",
  contract_type: "", rental_end_date: "",
};

/** The contract as a fact on the project page (ref 15). */
function ContractPill({ contractType, rentalEndDate }: { contractType: string; rentalEndDate: string | null }) {
  if (!contractType) return null;
  const isRental = contractType === "rental";
  const label = contractType.startsWith("sample")
    ? CONTRACT_TYPES.find((c) => c.value === contractType)?.label ?? "Sample"
    : isRental ? `Rental${rentalEndDate ? ` until ${rentalEndDate}` : ""}` : "Sold outright";
  return <InfoPill label="Contract" tone={contractType.startsWith("sample") ? "violet" : isRental ? "info" : "success"}>{label}</InfoPill>;
}

function ContractBadge({ contractType, rentalEndDate, compact = false }: { contractType: string; rentalEndDate: string | null; compact?: boolean }) {
  if (!contractType) return null;
  const isRental = contractType === "rental";
  const isSample = contractType.startsWith("sample");
  const label = isSample
    ? CONTRACT_TYPES.find((c) => c.value === contractType)?.label ?? "Sample"
    : compact
      ? (isRental ? "Rental" : "Sold")
      : isRental
        ? `Rental${rentalEndDate ? ` until ${rentalEndDate}` : ""}`
        : "Sold Outright";
  return (
    <span className={`inline-flex items-center rounded-full font-semibold ${compact ? "px-2 py-0.5 text-2xs" : "px-3 py-1 text-xs"} ${
      isSample ? "bg-violet-500/10 text-violet-600 ring-1 ring-violet-500/20"
        : isRental ? "bg-blue-500/10 text-blue-600 ring-1 ring-blue-500/20" : "bg-emerald-500/10 text-emerald-600 ring-1 ring-emerald-500/20"
    }`}>
      {label}
    </span>
  );
}

interface ScopeItem {
  id: string;
  device: string;
  device_code: string;
  device_name: string | null;
  component: string | null;
  component_name: string | null;
  quantity: number;
  site: string | null;
  site_name: string | null;
  /** The asset's own site, set when it is assigned for installation. */
  device_site_name: string | null;
  start_date: string | null;
  notes: string;
}

interface Milestone {
  id: string;
  title: string;
  due_date: string | null;
  completed_at: string | null;
  order: number;
}

interface ProjectDetail {
  id: string;
  /** The project's own number, e.g. PRJ-2026-0001. */
  project_code?: string;
  name: string;
  description: string;
  location: string;
  client: string | null;
  client_name: string | null;
  /** The client's own contact, so the team does not go hunting for it. */
  client_contact_person?: string | null;
  client_contact_phone?: string | null;
  site: string | null;
  site_name: string | null;
  /** Item 4: a project can cover several sites. */
  sites: string[];
  site_names: string[];
  /** How far each phase has got, counted from the work itself. */
  phase_progress?: Record<string, { done: number; total: number; percent: number; note: string }>;
  status: string;
  status_display: string;
  phase: string;
  /** Where the work stands if an off-ramp is lifted. */
  resume_phase?: string;
  phase_display: string;
  progress: number;
  start_date: string | null;
  target_date: string | null;
  completed_date: string | null;
  manager: string | null;
  manager_name: string | null;
  budget: string | null;
  contract_type: string;
  rental_end_date: string | null;
  notes: string;
  scope_items: ScopeItem[];
  milestones: Milestone[];
  /** Why Suite has not taken this project's completion yet (e.g. an open concern). */
  suite_sync_error?: string;
  open_flags?: OpenFlag[];
  open_issue_requests?: number;
}

interface LinkedAsset {
  id: string;
  asset_code: string;
  display_name: string | null;
  status: string;
  site_name: string | null;
}

interface BOMAllocationRow {
  id: string;
  bom_line: string;
  device: string | null;
  device_code: string | null;
  device_serial: string | null;
  inventory_item: string | null;
  item_name: string | null;
  quantity: number;
  status: string; // allocated | issued | cancelled
  allocated_by_name: string | null;
  created_at: string;
}

interface BOMLine {
  id: string;
  project: string;
  asset_type: string | null;
  asset_type_name: string | null;
  device_model: string | null;
  device_model_name: string | null;
  material_type: string | null;
  material_type_name: string | null;
  description: string;
  quantity: number;
  unit_price: string;
  allocated_quantity: number;
  issued_quantity: number;
  shortage: number;
  allocations: BOMAllocationRow[];
}

interface BOMTotals {
  required: number;
  allocated: number;
  issued: number;
  shortage: number;
}

interface InventoryItemOpt {
  id: string;
  material_name: string | null;
  sku: string;
  quantity: number;
  unit: string | null;
}

interface SupplierOpt {
  id: string;
  name: string;
}

/** Wave-2 endpoints return field-keyed 400s ({"quantity": "..."}); flatten the first message. */
function bomApiError(err: unknown, fallback: string): string {
  if (err && typeof err === "object" && "response" in err) {
    const data = (err as { response?: { data?: unknown } }).response?.data;
    if (data && typeof data === "object") {
      for (const value of Object.values(data as Record<string, unknown>)) {
        if (typeof value === "string") return value;
        if (Array.isArray(value) && typeof value[0] === "string") return value[0];
      }
    }
  }
  return getApiError(err, fallback);
}

interface ProjectStats {
  total: number;
  on_track: number;
  at_risk: number;
  delayed: number;
  completed: number;
  by_status?: Record<string, number>;
  flagged_projects: {
    id: string;
    name: string;
    progress: number;
    status: string;
  }[];
}

interface Project {
  id: string;
  project_code?: string;
  name: string;
  client_name?: string | null;
  site_name?: string | null;
  site_names?: string[];
  location: string;
  image: string | null;
  status: string;
  status_display: string;
  phase: string;
  phase_display: string;
  progress: number;
  start_date: string | null;
  target_date: string | null;
  contract_type: string;
  rental_end_date: string | null;
  open_flags?: OpenFlag[];
  open_issue_requests?: number;
}

// Leaflet reaches for window, so the map only loads in the browser.
const ProjectsMap = dynamic(() => import("@/components/map/projects-map"), {
  ssr: false,
  loading: () => (
    <div className="flex h-[420px] items-center justify-center rounded-xl border border-border text-xs text-muted-foreground">
      Loading map…
    </div>
  ),
});

/** The project's full report, saved under the name the server gives it. */
async function downloadProjectReport(id: string) {
  try {
    const res = await api.get(`/reports/project/${id}/`, { responseType: "blob" });
    const named = /filename="?([^";]+)"?/.exec(String(res.headers["content-disposition"] ?? ""));
    const href = URL.createObjectURL(res.data as Blob);
    const a = document.createElement("a");
    a.href = href;
    a.download = named?.[1] ?? "project-report.xlsx";
    a.click();
    URL.revokeObjectURL(href);
  } catch (err) {
    toast.error(getApiError(err, "Could not build the project report"));
  }
}

export default function ProjectsPage() {
  const { can, user } = useUser();
  const canEdit = can("edit_projects");
  const [stats, setStats] = useState<ProjectStats | null>(null);
  const ongoingSort = useSortState();
  // Every plottable asset, each carrying the project it belongs to.
  const [mapDevices, setMapDevices] = useState<ProjectMapDevice[]>([]);
  const [projects, setProjects] = useState<Project[]>([]);
  // Search by name, client or site. The server does the matching, so it finds
  // projects beyond the first page and in any status.
  const [query, setQuery] = useState("");
  const queryRef = useRef("");
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [loading, setLoading] = useState(true);
  const [clients, setClients] = useState<ClientOpt[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [detail, setDetail] = useState<ProjectDetail | null>(null);
  const [detailVersion, setDetailVersion] = useState(0);
  // Which project is open, and which half of it, live in the address bar.
  // They used to live only in React state, so the URL still read /projects
  // while a project was on screen — reloading went back to the list, and so
  // did Back after stepping out to an asset the project linked to. A screen
  // you cannot link to or reload is a screen the browser cannot help with.
  const router = useRouter();
  const search = useSearchParams();
  const openId = search.get("project");
  const openTab = search.get("tab");
  const [linkedAssets, setLinkedAssets] = useState<LinkedAsset[]>([]);
  const [deviceOptions, setDeviceOptions] = useState<Option[]>([]);
  const [siteOptions, setSiteOptions] = useState<Option[]>([]);
  const [managerOptions, setManagerOptions] = useState<Option[]>([]);
  const [scopeDevice, setScopeDevice] = useState("");
  const [scopeComponents, setScopeComponents] = useState<Option[]>([]);
  const [addingScope, setAddingScope] = useState(false);
  const [contractFilter, setContractFilter] = useState("");
  // A status picked here (or linked from the dashboard) shows every project in it, parked ones too.
  const [statusFilter, setStatusFilter] = useState(search.get("status") ?? "");
  const [clientFilter, setClientFilter] = useState("");
  const [siteFilter, setSiteFilter] = useState("");
  // CR 23-Dec-2026 ref 10: projects with an open flag, hold or issue request.
  const [flaggedFilter, setFlaggedFilter] = useState("");
  /** Which tile is showing. Blank is the default: the work still running. */
  // ?group=in_process (from the home dashboard) opens on that tile.
  const [tile, setTile] = useState<string>(search.get("group") ?? "");
  // Planning (estimate + budget approval) comes first; execution (stock,
  // procurement, delivery) follows once the budget is signed off.
  const [projectTab, setProjectTab] = useState<"planning" | "execution">("planning");
  // Opening a project lands on the half that is live: Planning while the
  // estimate is still being agreed, Execution once it has been. Only on the
  // way in — after that the tab is the reader's to choose.
  const landedOn = useRef<string | null>(null);

  // BOM tab (WF-02 / WF-03)
  const [bomLines, setBomLines] = useState<BOMLine[]>([]);
  const [bomTotals, setBomTotals] = useState<BOMTotals | null>(null);
  const [allocLine, setAllocLine] = useState<BOMLine | null>(null);
  const [allocMode, setAllocMode] = useState<"device" | "stock">("device");
  const [allocDevice, setAllocDevice] = useState("");
  const [allocDeviceOptions, setAllocDeviceOptions] = useState<Option[]>([]);
  const [allocItems, setAllocItems] = useState<InventoryItemOpt[]>([]);
  const [allocItem, setAllocItem] = useState("");
  const [allocQty, setAllocQty] = useState("1");
  const [allocSaving, setAllocSaving] = useState(false);
  const [issuingId, setIssuingId] = useState<string | null>(null);
  const [poModalOpen, setPoModalOpen] = useState(false);
  const [suppliers, setSuppliers] = useState<SupplierOpt[]>([]);
  const [poSupplier, setPoSupplier] = useState("");
  const [poCurrency, setPoCurrency] = useState("PKR");
  const [poSaving, setPoSaving] = useState(false);

  // The address bar drives the screen, not the other way round: whatever
  // put ?project= there — a click, Back, Forward, a reload, a pasted link —
  // ends up here.
  useEffect(() => {
    if (!openId) {
      setDetail(null);
      landedOn.current = null;
      return;
    }
    if (detail?.id === openId) return;
    loadDetail(openId);
    // loadDetail is stable for this purpose; re-running on `detail` would loop.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [openId]);

  function openProject(id: string) {
    // push, not replace: Back should come out of the project, and Back from
    // an asset opened out of it should come back in.
    router.push(`/projects?project=${id}`);
  }

  function closeProject() {
    router.push("/projects");
  }

  function chooseTab(key: "planning" | "execution") {
    setProjectTab(key);
    if (openId) router.replace(`/projects?project=${openId}&tab=${key}`, { scroll: false });
  }

  // A budget sent up or decided by someone else shows here without a refresh.
  useReloadOnNotice(
    (n) => !!openId && aboutProject(openId)(n),
    () => { if (openId) loadDetail(openId); },
  );

  async function loadDetail(id: string) {
    try {
      const { data } = await api.get(`/teams/projects/${id}/`);
      setDetail(data);
      if (landedOn.current !== id) {
        landedOn.current = id;
        // A link that names the tab wins; otherwise land on the half that
        // is live.
        setProjectTab(
          openTab === "planning" || openTab === "execution"
            ? openTab
            : data.phase === "planning" ? "planning" : "execution"
        );
      }
      // The summary strip sits above the tabs and would otherwise keep its
      // first answer after the budget is approved in Planning below it.
      setDetailVersion((v) => v + 1);
      api.get("/teams/bom-lines/", { params: { project: id, page_size: 500 } })
        .then((r) => setBomLines(r.data.results ?? r.data ?? []))
        .catch(() => setBomLines([]));
      api.get(`/teams/projects/${id}/bom-summary/`)
        .then((r) => setBomTotals(r.data?.totals ?? null))
        .catch(() => setBomTotals(null));
      // Assets reach a project either by their own project field or through a
      // Scope row; the requirements endpoint already returns that union, so it
      // is the one source both this list and Build Requirements agree on.
      api.get(`/teams/projects/${id}/requirements/`)
        .then((r) => setLinkedAssets(
          (r.data.assets ?? []).map((a: { id: string; asset_code: string; display_name: string; status: string }) => ({
            id: a.id, asset_code: a.asset_code, display_name: a.display_name, status: a.status,
          })),
        ))
        .catch(() => setLinkedAssets([]));
      if (deviceOptions.length === 0) {
        // Only assets no project has claimed. Offering one that is already
        // on another project was offering something the server refuses.
        api.get("/assets/devices/", { params: { page_size: 1000, unassigned: "true" } })
          .then((r) => setDeviceOptions((r.data.results ?? []).map((d: DeviceRow) => ({
            id: d.id,
            label: d.display_name ? `${d.asset_code} — ${d.display_name}` : d.asset_code,
          }))))
          .catch(() => {});
        api.get("/sites/sites/", { params: { page_size: 1000 } })
          .then((r) => setSiteOptions(siteLabels(r.data.results ?? [])))
          .catch(() => {});
      }
    } catch (err) {
      toast.error(getApiError(err, "Failed to load project"));
      router.replace("/projects", { scroll: false });
    }
  }

  /** Park the project on an off-ramp, or take it off the one it is on. */
  /** On Hold goes through a hold flag, so it keeps why, who and when (ref 10). */
  async function toggleHold() {
    if (!detail) return;
    const holds = (detail.open_flags ?? []).filter((f) => f.kind === "hold");
    if (detail.phase !== "on_hold") {
      const reason = await askReason({ title: `Put ${detail.project_code || detail.name} on hold?`, confirmLabel: "Put on hold", danger: false, reason: { placeholder: "Why it is on hold" } });
      if (!reason) return;
      try {
        await api.post("/teams/flags/", { project: detail.id, kind: "hold", reason });
        toast.success("Project on hold");
      } catch (err) {
        toast.error(getApiError(err, "Could not put it on hold"));
      }
    } else if (holds.length) {
      const note = await askReason({ title: "Lift the hold?", message: holds.map((h) => h.reason).join("; "), confirmLabel: "Lift hold", danger: false, reason: { placeholder: "What changed" } });
      if (!note) return;
      try {
        for (const h of holds) await api.post(`/teams/flags/${h.id}/clear/`, { note });
        toast.success("Hold lifted");
      } catch (err) {
        toast.error(getApiError(err, "Could not lift the hold"));
      }
    } else {
      return setPhase("on_hold");
    }
    await loadDetail(detail.id);
    fetchAll();
  }

  async function setPhase(phase: string) {
    if (!detail) return;
    // Clicking the off-ramp it is already on lifts it: the project goes back
    // to wherever the work actually stands.
    const lifting = detail.phase === phase;
    const next = lifting ? detail.resume_phase || "planning" : phase;
    try {
      await api.patch(`/teams/projects/${detail.id}/`, { phase: next });
      await loadDetail(detail.id);
      fetchAll();
      toast.success(
        lifting
          ? `Back on the work — ${PHASES.find((p) => p.value === next)?.label ?? next}`
          : "Project phase updated",
      );
    } catch (err) {
      toast.error(getApiError(err, "Failed to update phase"));
    }
  }

  async function handleScopeDeviceChange(id: string) {
    setScopeDevice(id);
    setScopeComponents([]);
    if (!id) return;
    try {
      const { data } = await api.get(`/assets/devices/${id}/`);
      setScopeComponents((data.components ?? []).map((c: { id: string; name: string }) => ({ id: c.id, label: c.name })));
    } catch { /* leave empty */ }
  }

  async function addScopeItem(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!detail) return;
    const fd = new FormData(e.currentTarget);
    const formEl = e.currentTarget;
    const deviceId = String(fd.get("scope_device") ?? "");

    // Where the asset goes is settled when it is assigned for installation,
    // on the asset itself - that is the step that opens its job on the
    // tracker, and it already refuses to proceed without a site. Asking
    // again here meant two answers that could disagree.
    const payload = {
      project: detail.id,
      device: deviceId,
      component: null,
      quantity: 1,
      site: null,
      start_date: null,
      notes: fd.get("scope_notes") || "",
    };

    setAddingScope(true);
    try {
      await api.post("/teams/scope-items/", payload);
      formEl.reset();
      setScopeDevice("");
      setScopeComponents([]);
      toast.success("Scope item added");
      loadDetail(detail.id);
    } catch (err) {
      toast.error(getApiError(err, "Failed to add scope item"));
    } finally {
      setAddingScope(false);
    }
  }

  const [editingScope, setEditingScope] = useState<string | null>(null);
  const [scopeEdit, setScopeEdit] = useState({ notes: "" });

  async function saveScopeItem(id: string) {
    try {
      await api.patch(`/teams/scope-items/${id}/`, { notes: scopeEdit.notes });
      setEditingScope(null);
      if (detail) await loadDetail(detail.id);
      toast.success("Scope updated");
    } catch (err) {
      toast.error(getApiError(err, "Failed to update the scope item"));
    }
  }

  async function deleteScopeItem(id: string) {
    if (!detail) return;
    try {
      await api.delete(`/teams/scope-items/${id}/`);
      loadDetail(detail.id);
    } catch (err) {
      toast.error(getApiError(err, "Failed to remove scope item"));
    }
  }

  /* ─── BOM (WF-02 / WF-03) ─── */
  function openAllocate(line: BOMLine) {
    setAllocLine(line);
    setAllocMode(line.material_type && !line.device_model ? "stock" : "device");
    setAllocDevice("");
    setAllocItem("");
    setAllocQty(String(Math.max(1, line.shortage || 1)));
    api.get("/assets/devices/", {
      params: {
        status: "in_stock",
        page_size: 1000,
        ...(line.device_model ? { device_model: line.device_model } : {}),
      },
    })
      .then((r) => setAllocDeviceOptions((r.data.results ?? []).map((d: { id: string; asset_code: string; display_name: string | null }) => ({
        id: d.id,
        label: d.display_name ? `${d.asset_code} — ${d.display_name}` : d.asset_code,
      }))))
      .catch(() => setAllocDeviceOptions([]));
    api.get("/inventory/items/", {
      params: {
        page_size: 1000,
        ...(line.material_type ? { material_type: line.material_type } : {}),
      },
    })
      .then((r) => setAllocItems(r.data.results ?? []))
      .catch(() => setAllocItems([]));
  }

  async function submitAllocate(e: React.FormEvent) {
    e.preventDefault();
    if (!allocLine || !detail) return;
    if (allocMode === "device" && !allocDevice) { toast.error("Pick a device to allocate"); return; }
    if (allocMode === "stock" && !allocItem) { toast.error("Pick a generic item to allocate"); return; }
    setAllocSaving(true);
    try {
      if (allocMode === "device") {
        await api.post(`/teams/bom-lines/${allocLine.id}/allocate/`, { device: allocDevice });
      } else {
        await api.post(`/teams/bom-lines/${allocLine.id}/allocate/`, {
          inventory_item: allocItem,
          quantity: Number(allocQty || 0),
        });
      }
      toast.success(allocMode === "device" ? "Device allocated to BOM line" : "Stock allocated to BOM line");
      setAllocLine(null);
      loadDetail(detail.id);
    } catch (err) {
      toast.error(bomApiError(err, "Failed to allocate"));
    } finally {
      setAllocSaving(false);
    }
  }

  async function issueAllocation(line: BOMLine, allocationId: string) {
    if (!detail) return;
    setIssuingId(allocationId);
    try {
      await api.post(`/teams/bom-lines/${line.id}/issue/`, { allocation: allocationId });
      toast.success("Stock issued to project");
      loadDetail(detail.id);
    } catch (err) {
      toast.error(bomApiError(err, "Failed to issue stock"));
    } finally {
      setIssuingId(null);
    }
  }

  function openPoModal() {
    setPoSupplier("");
    setPoCurrency("PKR");
    setPoModalOpen(true);
    if (suppliers.length === 0) {
      api.get("/suppliers/", { params: { page_size: 200 } })
        .then((r) => setSuppliers((r.data.results ?? r.data ?? []).map((s: SupplierOpt) => ({ id: s.id, name: s.name }))))
        .catch(() => {});
    }
  }

  async function raisePoForShortages(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    if (!poSupplier) { toast.error("Pick a supplier"); return; }
    setPoSaving(true);
    try {
      const { data } = await api.post<{ po_number?: string }>("/procurement/purchase-orders/from-shortage/", {
        project: detail.id,
        supplier: poSupplier,
        currency: poCurrency,
      });
      setPoModalOpen(false);
      toast.success(
        <span>
          Draft PO {data?.po_number ?? ""} raised —{" "}
          <Link href="/procurement" className="font-medium underline">open Procurement</Link>
        </span>,
      );
      loadDetail(detail.id);
    } catch (err) {
      toast.error(bomApiError(err, "Failed to raise purchase order"));
    } finally {
      setPoSaving(false);
    }
  }

  async function addMilestone(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!detail) return;
    const fd = new FormData(e.currentTarget);
    const formEl = e.currentTarget;
    try {
      await api.post("/teams/milestones/", {
        project: detail.id,
        title: fd.get("ms_title"),
        due_date: fd.get("ms_due") || null,
        order: detail.milestones.length + 1,
      });
      formEl.reset();
      toast.success("Milestone added");
      loadDetail(detail.id);
    } catch (err) {
      toast.error(getApiError(err, "Failed to add milestone"));
    }
  }

  async function toggleMilestone(m: Milestone) {
    if (!detail) return;
    try {
      await api.patch(`/teams/milestones/${m.id}/`, {
        completed_at: m.completed_at ? null : new Date().toISOString(),
      });
      loadDetail(detail.id);
    } catch (err) {
      toast.error(getApiError(err, "Failed to update milestone"));
    }
  }

  async function deleteMilestone(id: string) {
    if (!detail) return;
    try {
      await api.delete(`/teams/milestones/${id}/`);
      loadDetail(detail.id);
    } catch (err) {
      toast.error(getApiError(err, "Failed to remove milestone"));
    }
  }

  async function deleteProject(p: ProjectDetail) {
    const sure = await confirmAction(
      `Delete project "${p.name}"?\n\nIts scope, milestones, requirements and budget go with it. ` +
      "Assets and stock stay where they are. A project with stock issued, orders or work orders cannot be deleted.",
    );
    if (!sure) return;
    try {
      await api.delete(`/teams/projects/${p.id}/`);
      toast.success(`Project "${p.name}" deleted`);
      setDetail(null);
      fetchAll();
    } catch (err) {
      toast.error(getApiError(err, "Could not delete the project"));
    }
  }

  function openEdit(p: ProjectDetail) {
    setForm({
      name: p.name,
      description: p.description ?? "",
      location: p.location ?? "",
      status: p.status,
      phase: p.phase,
      client: p.client ?? "",
      site: p.site ?? "",
      sites: (p.sites ?? []).map(String),
      manager: p.manager ?? "",
      start_date: p.start_date ?? "",
      target_date: p.target_date ?? "",
      contract_type: p.contract_type ?? "",
      rental_end_date: p.rental_end_date ?? "",
    });
    setEditingId(p.id);
    setModalOpen(true);
  }

  const fetchAll = useCallback(async () => {
    try {
      const [statsRes, projectsRes] = await Promise.allSettled([
        api.get("/teams/projects/dashboard_stats/"),
        api.get("/teams/projects/", {
          params: { page_size: 100, ordering: "-created_at", ...(queryRef.current ? { search: queryRef.current } : {}) },
        }),
      ]);
      if (statsRes.status === "fulfilled") setStats(statsRes.value.data);
      if (projectsRes.status === "fulfilled") setProjects(projectsRes.value.data.results ?? []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
    api.get("/clients/", { params: { page_size: 200 } })
      .then((r) => setClients((r.data.results ?? r.data).map((c: ClientOpt) => ({ id: c.id, name: c.name }))))
      .catch(() => {});
    api.get("/sites/sites/", { params: { page_size: 1000 } })
      .then((r) => setSiteOptions(siteLabels(r.data.results ?? [])))
      .catch(() => {});
    api.get("/assets/devices/map_data/")
      .then((r) => setMapDevices(r.data.results ?? r.data))
      .catch(() => {});
    Promise.all([
      api.get("/accounts/users/", { params: { is_active: true, page_size: 200 } }),
      api.get("/accounts/roles/", { params: { page_size: 100 } }),
    ])
      .then(([r, rs]) => {
        // A project can be run by anyone on the staff except a technician -
        // operations, marketing and their teams alike. Not the Super Admin,
        // who administers the system rather than the work, and not the
        // external logins (client viewers, vendors). Read from the roles,
        // so one written on Roles & Rights counts too.
        const NOT_MANAGERS = new Set(["technician", "super_admin", "client_viewer", "vendor"]);
        const managerRoles = new Set(
          ((rs.data.results ?? rs.data) as { key: string; capabilities: string[] }[])
            .filter((x) => !NOT_MANAGERS.has(x.key))
            .map((x) => x.key),
        );
        setManagerOptions(
        (r.data.results ?? [])
          .filter((u: { role?: string }) => managerRoles.has(u.role ?? ""))
          .map((u: { id: string; first_name: string; last_name: string; username: string; job_title?: string }) => ({
            id: u.id,
            label: u.first_name || u.last_name ? `${u.first_name} ${u.last_name}`.trim() : u.username,
          })),
        );
      })
      .catch(() => {});
  }, [fetchAll]);

  async function createProject(e: React.FormEvent) {
    e.preventDefault();
    if (!form.name.trim()) { toast.error("Project name is required"); return; }
    setSaving(true);
    const payload = {
      name: form.name.trim(),
      location: form.location.trim(),
      sites: form.sites,
      description: form.description,
      phase: form.phase,
      client: form.client || null,
      // The project's own site is the first of the ones the order covers.
      site: form.sites[0] ?? null,
      manager: form.manager || null,
      target_date: form.target_date || null,
      contract_type: form.contract_type,
      rental_end_date: form.contract_type === "rental" && form.rental_end_date ? form.rental_end_date : null,
    };
    try {
      if (editingId) {
        await api.patch(`/teams/projects/${editingId}/`, payload);
        toast.success("Project updated");
        loadDetail(editingId);
      } else {
        await api.post("/teams/projects/", payload);
        toast.success("Project created");
      }
      setModalOpen(false);
      setEditingId(null);
      setForm(emptyForm);
      fetchAll();
    } catch (err) {
      toast.error(getApiError(err, "Failed to save project"));
    } finally {
      setSaving(false);
    }
  }

  const projectFormModal = (
    <Modal open={modalOpen} onClose={() => { setModalOpen(false); setEditingId(null); }} title={editingId ? "Edit Project" : "New Project"} size="md">
      <form onSubmit={createProject} className="space-y-4">
        <div>
          <label className="mb-1 block text-xs font-medium text-muted-foreground">Project name *</label>
          <input
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="e.g. Lucky One Mall rollout"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary/50 focus:outline-none"
            autoFocus
          />
        </div>
        {/* A project from a Suite Go-Ahead arrives with the quotation's
            location. It can be corrected here; the correction stays here and
            is not sent to Suite (CR 23-Dec-2026, ref 14). */}
        <div>
          <label htmlFor="project-location" className="mb-1 block text-xs font-medium text-muted-foreground">Location</label>
          <input
            id="project-location"
            value={form.location}
            onChange={(e) => setForm((f) => ({ ...f, location: e.target.value }))}
            maxLength={300}
            placeholder="e.g. Dolmen Mall Clifton, Karachi"
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary/50 focus:outline-none"
          />
          <p className="mt-1 text-2xs text-muted-foreground">From DIGIX Suite for a Suite project. A change made here stays here; Suite is not changed.</p>
        </div>
        {/* Status is not asked for: it follows the phase the project is
            actually at, and a figure somebody typed in a form is the one
            that goes stale. */}
        <div>
          <label className="mb-1 block text-xs font-medium text-muted-foreground">Client</label>
          <select value={form.client} onChange={(e) => setForm((f) => ({ ...f, client: e.target.value }))} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary/50 focus:outline-none">
            <option value="">—</option>
            {clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-muted-foreground">
            Sites (one order can span several)
          </label>

          {/* Twenty-odd sites in a native select is a scroll, not a choice.
              The picker searches, and what has been picked is a list that
              reads down the page rather than a cloud of chips. */}
          <SearchSelect
            options={siteOptions.filter((st) => !form.sites.includes(st.id))}
            value=""
            onChange={(id) => {
              if (id) setForm((f) => (f.sites.includes(id) ? f : { ...f, sites: [...f.sites, id] }));
            }}
            placeholder={
              siteOptions.length === 0 ? "No sites on record yet"
              : siteOptions.every((st) => form.sites.includes(st.id)) ? "Every site is on this project"
              : "Search sites…"
            }
            disabled={siteOptions.length === 0 || siteOptions.every((st) => form.sites.includes(st.id))}
          />

          {form.sites.length > 0 ? (
            <div className="mt-2 divide-y divide-border overflow-hidden rounded-lg border border-border">
              {form.sites.map((id, i) => {
                const site = siteOptions.find((st) => st.id === id);
                const [name, city] = (site?.label ?? "Site").split(" · ");
                return (
                  <div key={id} className="flex items-center gap-3 bg-card px-3 py-2">
                    <span className="w-5 shrink-0 text-2xs tabular-nums text-muted-foreground">{i + 1}</span>
                    <span className="min-w-0 flex-1 truncate text-sm text-foreground">
                      {name}
                      {city && <span className="ml-1.5 text-2xs text-muted-foreground">{city}</span>}
                    </span>
                    <button
                      type="button"
                      onClick={() => setForm((f) => ({ ...f, sites: f.sites.filter((x) => x !== id) }))}
                      aria-label={`Take ${name} off the project`}
                      className="shrink-0 text-muted-foreground transition-colors hover:text-destructive"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="mt-2 rounded-lg border border-dashed border-border px-3 py-3 text-center text-2xs text-muted-foreground">
              No site on this project yet. Pick each one the order covers.
            </p>
          )}

          <p className="mt-1 text-2xs text-muted-foreground">
            {form.sites.length > 0
              ? `${form.sites.length} site${form.sites.length === 1 ? "" : "s"} on this project. Locations are kept under Sites.`
              : "Locations are kept under Sites."}
          </p>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Contract Type</label>
            <select
              value={form.contract_type}
              onChange={(e) => setForm((f) => ({ ...f, contract_type: e.target.value, rental_end_date: e.target.value === "rental" ? f.rental_end_date : "" }))}
              className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary/50 focus:outline-none"
            >
              <option value="">—</option>
              {CONTRACT_TYPES.map((c) => <option key={c.value} value={c.value}>{c.label}</option>)}
            </select>
          </div>
          {form.contract_type === "rental" && (
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Rental end date</label>
              <input type="date" min={form.start_date || undefined} value={form.rental_end_date} onChange={(e) => setForm((f) => ({ ...f, rental_end_date: e.target.value }))} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary/50 focus:outline-none" />
            </div>
          )}
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-muted-foreground">Project Manager</label>
          <select value={form.manager} onChange={(e) => setForm((f) => ({ ...f, manager: e.target.value }))} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary/50 focus:outline-none">
            <option value="">—</option>
            {managerOptions.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
          </select>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Start date</label>
            {/* The day the project is created here: set by the system, not typed. */}
            <p className="w-full rounded-lg border border-border bg-secondary/40 px-3 py-2 text-sm text-muted-foreground" title="A project starts the day it is created">
              {editingId ? form.start_date || "—" : `${todayIso()} (today)`}
            </p>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-muted-foreground">Closing date</label>
            <input type="date" min={editingId ? form.start_date || undefined : [form.start_date, todayIso()].filter(Boolean).sort().pop()} value={form.target_date} onChange={(e) => setForm((f) => ({ ...f, target_date: e.target.value }))} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary/50 focus:outline-none" />
          </div>
        </div>
        <div>
          <label className="mb-1 block text-xs font-medium text-muted-foreground">Description</label>
          <textarea value={form.description} onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))} rows={3} className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary/50 focus:outline-none" />
        </div>
        <div className="flex justify-end gap-3 pt-2">
          <button type="button" onClick={() => setModalOpen(false)} className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary">Cancel</button>
          <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-all hover:opacity-90 disabled:opacity-60">
            {saving ? "Saving…" : editingId ? "Save Changes" : "Create Project"}
          </button>
        </div>
      </form>
    </Modal>
  );

  // A link to one project opens on it: the loader stays until it is here,
  // instead of the dashboard flashing first.
  if (loading || (openId && detail?.id !== openId)) {
    return (
      <div className="flex h-96 items-center justify-center" role="status" aria-label="Loading">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary/30 border-t-primary" />
      </div>
    );
  }

  /* ─── PROJECT DETAIL VIEW ─── */
  if (detail) {
    const d = detail;
    const offRamp = OFF_RAMP_PHASES.find((ph) => ph.value === d.phase);
    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={closeProject}
            aria-label="Back to all projects"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-border text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div className="min-w-0 flex-1">
            {d.project_code && (
              <p className="flex items-center gap-1 font-mono text-xs font-semibold text-primary">
                {d.project_code}
                <CopyButton text={d.project_code} label="project ID" />
              </p>
            )}
            <h1 className="inline-flex max-w-full items-center gap-2 break-words text-xl font-bold text-foreground sm:text-2xl">
              {d.name}
              <CopyButton text={d.name} label="project name" />
            </h1>
            <p className="break-words text-sm text-muted-foreground">
              {d.client_name ? `${d.client_name} · ` : ""}{(d.site_names ?? []).join(", ") || d.site_name || ""}
            </p>
            {/* Facts about the project, kept apart from the buttons. */}
            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <InfoPill label="Status" tone={statusTone(d.status)}>{d.status_display}</InfoPill>
              <InfoPill label="Phase" tone={offRamp ? (d.phase === "lost" ? "error" : "warning") : "neutral"}>{d.phase_display}</InfoPill>
              <ContractPill contractType={d.contract_type} rentalEndDate={d.rental_end_date} />
              <FlagBadges flags={d.open_flags?.filter((f) => f.kind === "flag")} issueRequests={d.open_issue_requests} />
            </div>
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:ml-auto sm:w-auto sm:self-start">
            <button
              onClick={() => downloadProjectReport(d.id)}
              title="The whole project as an Excel workbook: assets, installations, dates, planned against actual"
              className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
            >
              <FileSpreadsheet className="h-4 w-4" /> Excel report
            </button>
            {canEdit && (
              <button onClick={() => openEdit(d)} className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground">
                <Pencil className="h-4 w-4" /> Edit
              </button>
            )}
            {canEdit && (
              <button
                onClick={() => deleteProject(d)}
                title="Delete this project — only while nothing has been issued, ordered or placed on it"
                className="inline-flex items-center gap-2 rounded-lg border border-border px-4 py-2 text-sm font-medium text-muted-foreground transition-colors hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
              >
                <Trash2 className="h-4 w-4" /> Delete
              </button>
            )}
          </div>
        </div>

        {d.suite_sync_error && (
          <div role="alert" className="flex items-start gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-300">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              <b>DIGIX Suite was not updated.</b> {d.suite_sync_error}
            </span>
          </div>
        )}

        {/* Phase pipeline */}
        <div className="rounded-xl border border-border bg-card p-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-foreground">Project Phase</h2>
            {offRamp && <InfoPill tone={d.phase === "lost" ? "error" : "warning"}>{offRamp.label}</InfoPill>}
          </div>
          {/* Each phase is a body of work, so each says how much of it is
              done — counted from the work, never typed in. */}
          <div className="grid gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {PHASES.map((ph) => {
              const bar = d.phase_progress?.[ph.value];
              const pct = bar?.percent ?? 0;
              // A phase is finished when its own work is, and the project is in
              // the first one that is not. Both read off the bars, so the card
              // and the figure beside it can never disagree.
              const isDone = pct >= 100;
              // On hold, the project waits in the phase it will go back to.
              const onHold = d.phase === "on_hold" || d.status === "on_hold";
              const isCurrent = ph.value === (d.phase === "on_hold" ? d.resume_phase : d.phase) && !isDone;
              // The card's colour says how that part of the project is doing
              // (client change request, Dec 2026): the project's own status
              // colours the phase it is in.
              const tone = isDone ? "done"
                : isCurrent && onHold ? "hold"
                : isCurrent && d.status === "delayed" ? "delayed"
                : isCurrent && d.status === "at_risk" ? "risk"
                : isCurrent || pct > 0 ? "progress"
                : "todo";
              const t = PHASE_TONES[tone];
              return (
                <div key={ph.value} title={ph.tracks} className={`rounded-xl border p-3 text-left ${t.card}`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className={`inline-flex items-center gap-1 text-xs font-semibold ${t.text}`}>
                      {tone === "done" && <Check className="h-3 w-3" />}
                      {tone === "hold" && <Pause className="h-3 w-3" />}
                      {ph.label}
                    </span>
                    <span className={`text-2xs font-medium ${tone === "done" ? t.text : "text-muted-foreground"}`}>
                      {isDone ? "Completed" : `${pct}%`}
                    </span>
                  </div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-secondary">
                    <div className={`h-full rounded-full transition-all ${t.bar}`} style={{ width: `${pct}%` }} />
                  </div>
                  <p className="mt-1.5 text-2xs text-muted-foreground">{bar?.note ?? ph.tracks}</p>
                  {t.label && isCurrent && <p className={`mt-1 text-2xs font-medium ${t.text}`}>{t.label}</p>}
                </div>
              );
            })}
          </div>
          {canEdit && (
            <div className="mt-3 flex flex-wrap gap-2">
              {OFF_RAMP_PHASES.filter((ph) => !offRamp || ph.value === d.phase).map((ph) => {
                const active = d.phase === ph.value;
                return (
                  <button
                    key={ph.value}
                    type="button"
                    onClick={() => (ph.value === "on_hold" ? toggleHold() : setPhase(ph.value))}
                    title={active ? `Go back to ${PHASES.find((p) => p.value === d.resume_phase)?.label ?? "the work"}` : undefined}
                    className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                      ph.value === "lost" && !active
                        ? "border-border text-muted-foreground hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
                        : "border-border text-foreground hover:bg-secondary"
                    }`}
                  >
                    {ph.value === "on_hold" ? (active ? <Play className="h-3.5 w-3.5" aria-hidden /> : <Pause className="h-3.5 w-3.5" aria-hidden />) : <XCircle className="h-3.5 w-3.5" aria-hidden />}
                    {active ? ph.lift : ph.action}
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Info strip */}
        {/* Two rows of four on a tablet or beside the sidebar; one row of
            seven only where each tile still has room for a name. */}
        <div className="grid gap-4 sm:grid-cols-2 md:grid-cols-4 xl:grid-cols-7">
          {/* Where the order is. It spans two so a list of sites has room. */}
          <div className="rounded-xl border border-border bg-card px-4 py-3 sm:col-span-2">
            <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">
              Location{(d.site_names ?? []).length > 1 ? ` · ${(d.site_names ?? []).length} sites` : ""}
            </p>
            {/* A project made from a Suite Go-Ahead carries the quotation's
                location, kept current from Suite unless it is edited here. */}
            {d.location && <p className="text-sm font-medium text-foreground">{d.location}</p>}
            {(d.site_names ?? []).length > 0 ? (
              <ul className="mt-0.5 space-y-0.5">
                {(d.site_names ?? []).map((n) => (
                  <li key={n} className="flex gap-1.5 text-sm font-medium text-foreground">
                    <span aria-hidden className="text-muted-foreground">·</span>
                    <span>{n}</span>
                  </li>
                ))}
              </ul>
            ) : !d.location && (
              <p className="text-sm font-medium text-amber-600">No site on this project yet</p>
            )}
          </div>
          {/* Who the work is for, named once when the project was raised. */}
          <div className="rounded-xl border border-border bg-card px-4 py-3">
            <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">Client</p>
            <p className="text-sm font-medium text-foreground">{d.client_name || "—"}</p>
            {(d.client_contact_person || d.client_contact_phone) && (
              <p className="mt-0.5 text-2xs text-muted-foreground">
                {[d.client_contact_person, d.client_contact_phone].filter(Boolean).join(" · ")}
              </p>
            )}
          </div>
          {[
            { label: "Manager", value: d.manager_name || "—" },
            { label: "Start Date", value: d.start_date || "—" },
            { label: "Closing Date", value: d.target_date || "—" },
            { label: "Budget", value: d.budget ? `PKR ${Number(d.budget).toLocaleString()}` : "—" },
            { label: "Progress", value: `${d.progress}%` },
          ].map((f) => (
            <div key={f.label} className="rounded-xl border border-border bg-card px-4 py-3">
              <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">{f.label}</p>
              <p className="text-sm font-medium text-foreground">{f.value}</p>
            </div>
          ))}
        </div>

        {/* What was signed off against what it has cost so far. */}
        <ProjectBudgetSummary projectId={detail.id} refreshKey={detailVersion} />

        {/* Two halves of running a project: work out and agree what it will
            cost, then deliver it within that. */}
        <div className="grid gap-2 rounded-xl border border-border bg-card p-1.5 sm:grid-cols-2">
          {([
            { key: "planning", step: "1", label: "Planning", hint: "Estimate, overheads, contingency & budget approval" },
            { key: "execution", step: "2", label: "Execution", hint: "Inventory vs procurement, quantities & delivery" },
          ] as const).map((t) => (
            <button
              key={t.key}
              onClick={() => chooseTab(t.key)}
              className={`flex items-center gap-3 rounded-lg px-4 py-3 text-left transition-colors ${
                projectTab === t.key ? "bg-primary/10 ring-1 ring-primary/30" : "hover:bg-secondary"
              }`}
            >
              <span className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                projectTab === t.key ? "bg-primary text-white" : "bg-secondary text-muted-foreground"
              }`}>
                {t.step}
              </span>
              <span>
                <span className={`block text-sm font-semibold ${projectTab === t.key ? "text-primary" : "text-foreground"}`}>{t.label}</span>
                <span className="block text-2xs text-muted-foreground">{t.hint}</span>
              </span>
            </button>
          ))}
        </div>

        <div className="grid gap-6 xl:grid-cols-3">
          <div className="min-w-0 space-y-6 xl:col-span-2">
            {projectTab === "planning" && (
              <>
            {/* Scope */}
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="mb-3 text-sm font-semibold text-foreground">Scope — assets & notes</h3>
              {d.scope_items.length > 0 ? (
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-border bg-secondary/50 text-left text-muted-foreground">
                        <th className="px-3 py-2 font-medium">Asset</th>
                        <th className="px-3 py-2 font-medium">Site</th>
                        <th className="px-3 py-2 font-medium">Notes</th>
                        {canEdit && <th className="px-3 py-2" />}
                      </tr>
                    </thead>
                    <tbody>
                      {d.scope_items.map((it) => (
                        <tr key={it.id} className="border-b border-border/60 last:border-0">
                          <td className="px-3 py-2">
                            <Link href={`/assets?device=${it.device}`} className="font-medium text-primary hover:underline">
                              {it.device_code}
                            </Link>
                            {it.device_name && <span className="block text-muted-foreground">{it.device_name}</span>}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">
                            {/* Read from the asset: it is set when the asset
                                is assigned for installation, not here. */}
                            {it.device_site_name || it.site_name || (
                              <span className="italic">set on assignment</span>
                            )}
                          </td>
                          <td className="px-3 py-2 text-muted-foreground">
                            {editingScope === it.id ? (
                              <input
                                value={scopeEdit.notes}
                                onChange={(e) => setScopeEdit((v) => ({ ...v, notes: e.target.value }))}
                                className="h-8 w-full rounded-lg border border-border bg-card px-2 text-xs text-foreground focus:outline-none"
                              />
                            ) : (it.notes || "—")}
                          </td>
                          {canEdit && (
                            <td className="px-3 py-2 text-right">
                              <div className="inline-flex items-center gap-1.5">
                                {editingScope === it.id ? (
                                  <>
                                    <button onClick={() => saveScopeItem(it.id)} className="text-emerald-600 transition-colors hover:text-emerald-700" title="Save">
                                      <Check className="h-3.5 w-3.5" />
                                    </button>
                                    <button onClick={() => setEditingScope(null)} className="text-muted-foreground transition-colors hover:text-foreground" title="Cancel">
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  </>
                                ) : (
                                  <button onClick={() => { setEditingScope(it.id); setScopeEdit({ notes: it.notes ?? "" }); }} className="text-muted-foreground transition-colors hover:text-foreground" title="Edit">
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                )}
                                <button onClick={() => deleteScopeItem(it.id)} className="text-muted-foreground transition-colors hover:text-destructive" title="Remove">
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No scope items yet.</p>
              )}
              {/* What a project is building is settled in planning. Once the
                  budget is approved the order is being delivered, and adding an
                  asset then would land outside the figure that was signed off. */}
              {canEdit && d.phase !== "planning" ? (
                <p className="mt-3 rounded-lg border border-dashed border-border p-3 text-xs text-muted-foreground">
                  The scope was settled in planning and the budget approved against it, so it can no longer be changed.
                </p>
              ) : canEdit && (
                <form onSubmit={addScopeItem} className="mt-3 space-y-2 rounded-lg border border-border/70 p-3">
                  <p className="text-2xs text-muted-foreground">
                    Every asset has its own ID: add each one once. An asset already on another project cannot be added.
                  </p>
                  <SearchSelect
                    // An asset already on this scope is not offered again.
                    options={deviceOptions.filter((o) => !d.scope_items.some((it) => it.device === o.id))}
                    value={scopeDevice}
                    onChange={handleScopeDeviceChange}
                    name="scope_device"
                    required
                    placeholder="Search asset…"
                  />
                  <input name="scope_notes" placeholder="Notes" className="h-10 w-full rounded-lg border border-border bg-card px-3 text-sm text-foreground placeholder:text-muted-foreground focus:outline-none" />
                  <div className="flex flex-wrap items-center gap-2">
                    <button type="submit" disabled={addingScope} className="inline-flex items-center gap-1 rounded-lg bg-primary px-3 py-2 text-xs font-medium text-white transition-colors hover:bg-primary/90 disabled:opacity-50">
                      <Plus className="h-3.5 w-3.5" /> Add to Scope
                    </button>
                    {/* The asset has to exist before it can be scoped. This
                        opens the registration form on the Asset Registry. */}
                    <Link
                      href="/assets?new=1"
                      className="inline-flex items-center gap-1 rounded-lg border border-border px-3 py-2 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                    >
                      <Plus className="h-3.5 w-3.5" /> Define asset
                    </Link>
                    <span className="text-2xs text-muted-foreground">
                      Not on the list yet? Define it first, then add it here.
                    </span>
                  </div>
                </form>
              )}
            </div>

            {/* The cost plan reads the scope above it, so it follows it. */}
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="mb-3 text-sm font-semibold text-foreground">Budget and Costing — estimate &amp; approval</h3>
              <ProjectPlanning projectId={detail.id} refreshKey={`${detailVersion}:${d.scope_items.map((it) => it.id).join(",")}`} onGoToExecution={() => chooseTab("execution")} onChanged={() => loadDetail(detail.id)} />
            </div>

              </>
            )}

            {projectTab === "execution" && (
              <>
            {/* CR 23-Dec-2026 ref 10: raise a flag, put it on hold, or ask
                the store for material for the project as a whole. */}
            <FlagsPanel
              project={d.id}
              forWhat={d.project_code || d.name}
              canHold={canEdit || (!!user && d.manager === user.id)}
              canRequest={["decide_requirements", "review_maintenance", "issue_stock", "manage_stock"].some((c) => can(c))}
              onChanged={() => loadDetail(d.id)}
            />
            {/* A part coming back from Procurement priced above what the
                budget was approved on. Execution owns that figure, so the
                order waits here until Execution agrees to pay more. */}
            <PriceApprovals showWhenEmpty={false} />

            {/* Build requirements: every asset's components, gathered here so
                the user can decide stock-vs-procure per line. */}
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="mb-3 text-sm font-semibold text-foreground">
                Build Requirements — what each asset needs
              </h3>
              <ProjectRequirements projectId={detail.id} />
            </div>

            {/* The last thing an order owes its client: what each asset is
                covered for. Recorded here, read everywhere warranties are. */}
            <div className="rounded-xl border border-border bg-card p-5">
              <ClientWarranties projectId={detail.id} onChanged={() => loadDetail(detail.id)} />
            </div>

            {/* What it is actually costing, against what was approved. */}
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="mb-3 text-sm font-semibold text-foreground">Actual Cost — what the project is costing</h3>
              <ProjectActuals projectId={detail.id} />
            </div>

            {/* BOM (WF-02 / WF-03) */}
            <div className="rounded-xl border border-border bg-card p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold text-foreground">BOM — bill of materials & fulfilment</h3>
                {canEdit && (
                  <button
                    onClick={openPoModal}
                    disabled={!bomLines.some((l) => l.shortage > 0)}
                    title={bomLines.some((l) => l.shortage > 0) ? "Raise a draft purchase order covering shortage lines" : "No shortages to cover"}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <ShoppingCart className="h-3.5 w-3.5" /> Raise PO for shortages
                  </button>
                )}
              </div>
              {bomTotals && (
                <div className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {[
                    { label: "Required", value: bomTotals.required, alert: false },
                    { label: "Allocated", value: bomTotals.allocated, alert: false },
                    { label: "Issued", value: bomTotals.issued, alert: false },
                    { label: "Shortage", value: bomTotals.shortage, alert: bomTotals.shortage > 0 },
                  ].map((t) => (
                    <div key={t.label} className="rounded-lg border border-border/70 px-3 py-2">
                      <p className="text-2xs font-semibold uppercase tracking-wider text-muted-foreground">{t.label}</p>
                      <p className={`text-sm font-semibold ${t.alert ? "text-red-500" : "text-foreground"}`}>{t.value}</p>
                    </div>
                  ))}
                </div>
              )}
              {bomLines.length > 0 ? (
                <div className="overflow-x-auto rounded-xl border border-border">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-border bg-secondary/50 text-left text-muted-foreground">
                        <th className="px-3 py-2 font-medium">Description</th>
                        <th className="px-3 py-2 font-medium">Model / Material</th>
                        <th className="px-3 py-2 font-medium">Qty</th>
                        <th className="px-3 py-2 font-medium">Unit Price</th>
                        <th className="px-3 py-2 font-medium">Allocated</th>
                        <th className="px-3 py-2 font-medium">Issued</th>
                        <th className="px-3 py-2 font-medium">Shortage</th>
                        {canEdit && <th className="px-3 py-2" />}
                      </tr>
                    </thead>
                    <tbody>
                      {bomLines.map((l) => {
                        const activeAllocations = l.allocations.filter((a) => a.status !== "cancelled");
                        return (
                          <Fragment key={l.id}>
                            <tr className="border-b border-border/60 last:border-0">
                              <td className="px-3 py-2 font-medium text-foreground">{l.description}</td>
                              <td className="px-3 py-2 text-muted-foreground">{l.device_model_name || l.material_type_name || l.asset_type_name || "—"}</td>
                              <td className="px-3 py-2 text-foreground">×{l.quantity}</td>
                              <td className="px-3 py-2 text-muted-foreground">{Number(l.unit_price).toLocaleString()}</td>
                              <td className="px-3 py-2 text-foreground">{l.allocated_quantity}</td>
                              <td className="px-3 py-2 text-foreground">{l.issued_quantity}</td>
                              <td className={`px-3 py-2 font-semibold ${l.shortage > 0 ? "text-red-500" : "text-muted-foreground"}`}>{l.shortage}</td>
                              {canEdit && (
                                <td className="px-3 py-2 text-right">
                                  <button
                                    onClick={() => openAllocate(l)}
                                    className="rounded-md border border-border px-2 py-1 text-2xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
                                  >
                                    Allocate
                                  </button>
                                </td>
                              )}
                            </tr>
                            {activeAllocations.length > 0 && (
                              <tr className="border-b border-border/60 bg-secondary/20 last:border-0">
                                <td colSpan={canEdit ? 8 : 7} className="px-3 py-2">
                                  <div className="flex flex-wrap gap-2">
                                    {activeAllocations.map((a) => (
                                      <span key={a.id} className="inline-flex items-center gap-2 rounded-full border border-border/70 bg-card px-2.5 py-1">
                                        <span className="font-medium text-foreground">{a.device_code || a.item_name || "—"}</span>
                                        <span className="text-muted-foreground">×{a.quantity}</span>
                                        <span className={`rounded-full px-1.5 py-0.5 text-2xs font-semibold capitalize ${
                                          a.status === "issued" ? "bg-emerald-500/10 text-emerald-600" : "bg-blue-500/10 text-blue-600"
                                        }`}>{a.status}</span>
                                        {canEdit && a.inventory_item && a.status === "allocated" && (
                                          <button
                                            onClick={() => issueAllocation(l, a.id)}
                                            disabled={issuingId === a.id}
                                            title="Issue this stock out of the warehouse to the project"
                                            className="rounded-md bg-primary px-2 py-0.5 text-2xs font-medium text-white transition-colors hover:bg-primary/90 disabled:opacity-50"
                                          >
                                            {issuingId === a.id ? "Issuing…" : "Issue"}
                                          </button>
                                        )}
                                      </span>
                                    ))}
                                  </div>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No BOM lines yet — they are created when a quotation is accepted.</p>
              )}
            </div>

            {/* Linked assets */}
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="mb-3 text-sm font-semibold text-foreground">Assets on this Project ({linkedAssets.length})</h3>
              {linkedAssets.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {linkedAssets.map((a) => (
                    <Link key={a.id} href={`/assets?device=${a.id}`} className="inline-flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs transition-colors hover:border-primary/40 hover:bg-primary/5">
                      <span className="font-mono font-medium text-primary">{a.asset_code}</span>
                      {a.display_name && <span className="text-foreground">{a.display_name}</span>}
                      <StatusBadge status={a.status} />
                    </Link>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No assets on this project yet — add one in the Scope section above.</p>
              )}
            </div>
              </>
            )}
          </div>

          {/* Right rail: the project's activity, on both tabs; milestones in execution */}
          <div className="space-y-4">
            <ActivityPanel
              endpoint={`/teams/projects/${detail.id}/activity/`}
              // Anything the page reloads after an act, and the history follows it.
              refreshKey={JSON.stringify([detailVersion, d.phase, d.status, d.budget, d.scope_items.map((it) => it.id), d.milestones.map((m) => m.completed_at)])}
            />
            {/* The project's own conversation, for its sales team and everyone on it (CR 31-Dec-2026). */}
            <RecordChat key={detail.id} endpoint="/teams/messages/" parentKey="project" parentId={detail.id}
              focus={search.get("chat") === "1"} currentUserId={user?.id} />
            {projectTab === "execution" && (
              <>
            <div className="rounded-xl border border-border bg-card p-5">
              <h3 className="mb-3 text-sm font-semibold text-foreground">Milestones</h3>
              {d.milestones.length > 0 ? (
                <div className="space-y-2">
                  {d.milestones.map((m) => (
                    <div key={m.id} className="flex items-start gap-2 rounded-lg border border-border/60 px-3 py-2">
                      <button
                        onClick={() => canEdit && toggleMilestone(m)}
                        disabled={!canEdit}
                        className={`mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors ${
                          m.completed_at ? "border-primary bg-primary text-white" : "border-border"
                        } ${canEdit ? "cursor-pointer" : "cursor-default"}`}
                        title={m.completed_at ? "Mark as not done" : "Mark as done"}
                      >
                        {m.completed_at && <Check className="h-3 w-3" />}
                      </button>
                      <div className="min-w-0 flex-1">
                        <p className={`text-xs font-medium ${m.completed_at ? "text-muted-foreground line-through" : "text-foreground"}`}>{m.title}</p>
                        <p className="text-2xs text-muted-foreground">
                          {m.due_date ? `Due ${m.due_date}` : ""}
                          {m.completed_at ? `${m.due_date ? " · " : ""}done ${new Date(m.completed_at).toLocaleDateString()}` : ""}
                        </p>
                      </div>
                      {canEdit && (
                        <button onClick={() => deleteMilestone(m.id)} className="text-muted-foreground transition-colors hover:text-destructive" title="Remove milestone">
                          <Trash2 className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No milestones yet.</p>
              )}
              {canEdit && (
                <form onSubmit={addMilestone} className="mt-3 flex gap-2">
                  <input name="ms_title" required placeholder="New milestone" className="h-9 min-w-0 flex-1 rounded-lg border border-border bg-card px-3 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none" />
                  <input name="ms_due" type="date" min={detail.start_date && detail.start_date > todayIso() ? detail.start_date : todayIso()} className="h-9 w-32 rounded-lg border border-border bg-card px-2 text-xs text-muted-foreground focus:outline-none" />
                  <button type="submit" className="h-9 rounded-lg bg-primary px-3 text-xs font-medium text-white transition-colors hover:bg-primary/90">Add</button>
                </form>
              )}
            </div>


              </>
            )}

            {d.description && (
              <div className="rounded-xl border border-border bg-card p-5">
                <h3 className="mb-2 text-sm font-semibold text-foreground">Description</h3>
                <p className="text-xs leading-relaxed text-muted-foreground">{d.description}</p>
              </div>
            )}
          </div>
        </div>

        {/* Allocate modal (device or stock) */}
        <Modal open={!!allocLine} onClose={() => setAllocLine(null)} title={allocLine ? `Allocate — ${allocLine.description}` : "Allocate"} size="md">
          {allocLine && (
            <form onSubmit={submitAllocate} className="space-y-4">
              <div className="flex gap-1 rounded-lg border border-border p-1">
                {(["device", "stock"] as const).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setAllocMode(m)}
                    className={`flex-1 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                      allocMode === m ? "bg-primary text-white" : "text-muted-foreground hover:bg-secondary"
                    }`}
                  >
                    {m === "device" ? "Device (unique asset)" : "Stock (warehouse)"}
                  </button>
                ))}
              </div>
              {allocMode === "device" ? (
                <div>
                  <label className="mb-1 block text-xs font-medium text-muted-foreground">
                    In-stock device{allocLine.device_model_name ? ` — ${allocLine.device_model_name}` : ""}
                  </label>
                  <SearchSelect options={allocDeviceOptions} value={allocDevice} onChange={setAllocDevice} placeholder="Search in-stock devices…" />
                  {allocDeviceOptions.length === 0 && (
                    <p className="mt-1 text-2xs text-muted-foreground">
                      No in-stock devices{allocLine.device_model_name ? ` of model ${allocLine.device_model_name}` : ""} available.
                    </p>
                  )}
                </div>
              ) : (
                <>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted-foreground">
                      Inventory item{allocLine.material_type_name ? ` — ${allocLine.material_type_name}` : ""}
                    </label>
                    <select
                      value={allocItem}
                      onChange={(e) => setAllocItem(e.target.value)}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary/50 focus:outline-none"
                    >
                      <option value="">Select generic item…</option>
                      {allocItems.map((it) => (
                        <option key={it.id} value={it.id}>
                          {it.material_name || it.sku || "Item"}{it.sku ? ` (${it.sku})` : ""} — {it.quantity} {it.unit || "pcs"} in stock
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-medium text-muted-foreground">Quantity</label>
                    <input
                      type="number"
                      min={1}
                      value={allocQty}
                      onChange={(e) => setAllocQty(e.target.value)}
                      className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary/50 focus:outline-none"
                    />
                  </div>
                </>
              )}
              <div className="flex justify-end gap-3 pt-2">
                <button type="button" onClick={() => setAllocLine(null)} className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary">Cancel</button>
                <button type="submit" disabled={allocSaving} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-all hover:opacity-90 disabled:opacity-60">
                  {allocSaving ? "Allocating…" : "Allocate"}
                </button>
              </div>
            </form>
          )}
        </Modal>

        {/* Raise PO for shortages modal */}
        <Modal open={poModalOpen} onClose={() => setPoModalOpen(false)} title="Raise PO for Shortages" size="sm">
          <form onSubmit={raisePoForShortages} className="space-y-4">
            <p className="text-xs text-muted-foreground">
              Creates a draft purchase order with one line per BOM shortage
              {" "}({bomLines.filter((l) => l.shortage > 0).length} line{bomLines.filter((l) => l.shortage > 0).length !== 1 ? "s" : ""}, {bomTotals?.shortage ?? 0} unit(s) total).
            </p>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Supplier *</label>
              <select
                value={poSupplier}
                onChange={(e) => setPoSupplier(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary/50 focus:outline-none"
              >
                <option value="">Select supplier…</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-muted-foreground">Currency</label>
              <select
                value={poCurrency}
                onChange={(e) => setPoCurrency(e.target.value)}
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm text-foreground focus:border-primary/50 focus:outline-none"
              >
                {CURRENCIES.map((c) => <option key={c.code} value={c.code}>{c.code} — {c.name}</option>)}
              </select>
            </div>
            <div className="flex justify-end gap-3 pt-2">
              <button type="button" onClick={() => setPoModalOpen(false)} className="rounded-lg border border-border px-4 py-2 text-sm text-muted-foreground transition-colors hover:bg-secondary">Cancel</button>
              <button type="submit" disabled={poSaving} className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-medium text-white transition-all hover:opacity-90 disabled:opacity-60">
                {poSaving ? "Raising…" : "Raise Draft PO"}
              </button>
            </div>
          </form>
        </Modal>

        {projectFormModal}
      </div>
    );
  }

  // The tile counts what the list below shows — the projects still being
  // worked — not everything ever raised, or the two disagree the moment a
  // project completes or goes on hold.
  const parked = projects.filter((p) => PARKED.includes(p.status)).length;
  const total = Math.max((stats?.total ?? projects.length) - parked, 0);
  // Each client status with its count; together they are every project.
  const byStatus = stats?.by_status ?? {};
  const groupCount = (statuses: readonly string[]) =>
    statuses.reduce((n, st) => n + (byStatus[st] ?? projects.filter((p) => p.status === st).length), 0);
  const groups = CLIENT_STATUSES.map((g) => ({ ...g, count: groupCount(g.statuses) }));
  const countOfGroup = (key: string) => groups.find((g) => g.key === key)?.count ?? 0;

  const progressData = groups
    .filter((g) => g.count > 0)
    .map((g) => ({ name: `${g.label} (${g.count})`, value: g.count, color: g.color }));

  const clientStatusData = groups.map((g) => ({ name: g.label, value: g.count, color: g.color }));

  const searching = query.trim().length > 0;
  // The tiles are the filter. A figure somebody reads and cannot click
  // through to is a figure they have to take on trust — and a project that
  // completes itself on handover then vanishes from the only list there is.
  const TILE_TESTS: Record<string, (p: Project) => boolean> = {
    all: () => true,
    ...Object.fromEntries(CLIENT_STATUSES.map((g) => [g.key, (p: Project) => (g.statuses as readonly string[]).includes(p.status)])),
  };
  const ongoing = projects.filter((p) => {
    const matches = searching || statusFilter || flaggedFilter
      ? true
      : tile
        ? (TILE_TESTS[tile] ?? TILE_TESTS.all)(p)
        : !PARKED.includes(p.status);
    return matches && (!contractFilter || p.contract_type === contractFilter) && (!statusFilter || p.status === statusFilter)
      && (!clientFilter || p.client_name === clientFilter) && (!siteFilter || (p.site_names ?? (p.site_name ? [p.site_name] : [])).includes(siteFilter))
      && matchesFlagged(p, flaggedFilter);
  });
  // The clients and sites the listed projects actually have, for the filters.
  const clientOptions = [...new Set(projects.map((p) => p.client_name).filter((n): n is string => !!n))].sort().map((n) => ({ value: n, label: n }));
  const projectSiteOptions = [...new Set(projects.flatMap((p) => p.site_names ?? (p.site_name ? [p.site_name] : [])))].sort().map((n) => ({ value: n, label: n }));
  const TILE_TITLES: Record<string, string> = {
    all: "All Projects",
    ...Object.fromEntries(CLIENT_STATUSES.map((g) => [g.key, g.label])),
  };

  function daysLeft(targetDate: string | null): string {
    if (!targetDate) return "—";
    // Whole local days between today and the target: "2026-10-06" read as
    // UTC midnight and compared to this instant came out a day short.
    const [y, m, d] = targetDate.split("-").map(Number);
    const today = new Date();
    const diff = Math.round(
      (new Date(y, m - 1, d).getTime() - new Date(today.getFullYear(), today.getMonth(), today.getDate()).getTime())
      / 86400000,
    );
    const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;
    if (diff < 0) return `${days(-diff)} overdue`;
    if (diff === 0) return "Due today";
    return `${days(diff)} left`;
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">Projects Dashboard</h1>
          <p className="text-sm text-muted-foreground">Overview of all ongoing projects and their progress</p>
        </div>
        <div className="flex items-center gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <input
              id="project_search"
              type="search"
              value={query}
              onChange={(e) => {
                const v = e.target.value;
                setQuery(v);
                queryRef.current = v.trim();
                if (searchTimer.current) clearTimeout(searchTimer.current);
                searchTimer.current = setTimeout(() => { fetchAll(); }, 300);
              }}
              placeholder="Search projects…"
              title="Search by project ID, name, client or site"
              aria-label="Search projects by ID, name, client or site"
              className="h-10 w-80 rounded-lg border border-border bg-card pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus:border-primary/50 focus:outline-none"
            />
          </div>
          {can("edit_projects") && (
          <button
            onClick={() => { setEditingId(null); setForm(emptyForm); setModalOpen(true); }}
            className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-medium text-white transition-all hover:opacity-90"
          >
            <Plus className="h-4 w-4" /> New Project
          </button>
          )}
        </div>
      </div>

      {/* Top stat cards */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {/* A tile called Total Projects showing fewer than the projects on
            the books is a tile nobody can trust. It counts them all; the
            split between live work and finished sits underneath, and the
            percentages below are measured against the live ones. */}
        {/* Each tile shows its own projects below. Clicking the one already
            showing puts the list back to the work still running. */}
        <StatCard
          label="Total Projects"
          value={total + parked}
          subtitle={parked > 0 ? `${total} ongoing · ${parked} completed, in sales check or on hold` : "ongoing"}
          icon={<ClipboardList className="h-5 w-5" />}
          variant={tile === "all" ? "highlighted" : "default"}
          onClick={() => setTile((t) => (t === "all" ? "" : "all"))}
        />
        {([
          ["planning", <ClipboardList key="i" className="h-5 w-5" />],
          ["in_process", <CheckCircle key="i" className="h-5 w-5" />],
          ["delayed", <XCircle key="i" className="h-5 w-5" />],
          ["completed", <Truck key="i" className="h-5 w-5" />],
        ] as const).map(([key, icon]) => {
          const n = countOfGroup(key);
          const salesCheck = countOfGroup("sales_check");
          return (
            <StatCard
              key={key}
              label={TILE_TITLES[key]}
              value={n}
              subtitle={key === "completed"
                ? (salesCheck ? `+${salesCheck} in Sales Check` : "all work done")
                : total > 0 ? `${((n / total) * 100).toFixed(1)}% of ongoing` : "0%"}
              icon={icon}
              variant={tile === key ? "highlighted" : "default"}
              onClick={() => setTile((t) => (t === key ? "" : key))}
            />
          );
        })}
      </div>

      {/* Ongoing Projects Table */}
      <div className="rounded-xl border border-border bg-card overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5">
          <h2 className="text-base font-semibold text-foreground">
            {searching
              ? `Projects matching "${query.trim()}"`
              : tile ? TILE_TITLES[tile] : "Ongoing Projects"}
            {searching && <span className="ml-2 text-xs font-normal text-muted-foreground">{ongoing.length} found · all statuses</span>}
          </h2>
          <div className="flex items-center gap-3">
            <FilterBar
              filters={[
                { key: "client", label: "Client", options: clientOptions },
                { key: "site", label: "Site", options: projectSiteOptions },
                { key: "status", label: "Status", options: PROJECT_STATUSES },
                { key: "contract", label: "Contract", options: CONTRACT_TYPES },
                { key: "flagged", label: "Flags", options: FLAGGED_OPTIONS },
              ]}
              values={{ client: clientFilter, site: siteFilter, status: statusFilter, contract: contractFilter, flagged: flaggedFilter }}
              onChange={(k, v) => ({ client: setClientFilter, site: setSiteFilter, status: setStatusFilter, contract: setContractFilter, flagged: setFlaggedFilter } as Record<string, (v: string) => void>)[k]?.(v)}
            />
            {/* It used to link to this very page, so it did nothing at all. */}
            <button
              type="button"
              onClick={() => setTile((t) => (t ? "" : "all"))}
              className="text-xs font-medium text-primary hover:underline"
            >
              {tile
                ? "Show ongoing only"
                : `View All Projects${parked ? ` (${parked} completed or on hold)` : ""}`}
            </button>
          </div>
        </div>
        {ongoing.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-secondary/50">
                  <SortTh sort={ongoingSort} k="name" className="px-5 py-3 text-left text-xs font-medium text-muted-foreground">Project / Sites</SortTh>
                  <SortTh sort={ongoingSort} k="phase_display" className="px-5 py-3 text-left text-xs font-medium text-muted-foreground">Phase</SortTh>
                  <SortTh sort={ongoingSort} k="progress" className="px-5 py-3 text-left text-xs font-medium text-muted-foreground">Progress</SortTh>
                  <SortTh sort={ongoingSort} k="status_display" className="px-5 py-3 text-left text-xs font-medium text-muted-foreground">Status</SortTh>
                  <SortTh sort={ongoingSort} k="start_date" className="px-5 py-3 text-left text-xs font-medium text-muted-foreground">Start Date</SortTh>
                  <SortTh sort={ongoingSort} k="target_date" className="px-5 py-3 text-left text-xs font-medium text-muted-foreground">Closing Date</SortTh>
                  <th className="px-5 py-3 text-left text-xs font-medium text-muted-foreground">Action</th>
                </tr>
              </thead>
              <tbody>
                {sortRows(ongoing, ongoingSort).map((project) => (
                  <tr key={project.id} onClick={() => openProject(project.id)} className="border-b border-border cursor-pointer transition-colors hover:bg-secondary/30">
                    <td className="px-5 py-3.5">
                      <div>
                        {project.project_code && <p className="font-mono text-2xs font-semibold text-primary">{project.project_code}</p>}
                        <div className="flex items-center gap-2">
                          <p className="font-medium text-foreground">{project.name}</p>
                          <ContractBadge contractType={project.contract_type} rentalEndDate={project.rental_end_date} compact />
                          <FlagBadges flags={project.open_flags} issueRequests={project.open_issue_requests} />
                        </div>
                        <p className="text-xs text-muted-foreground">{(project.site_names ?? []).join(", ") || project.site_name || ""}</p>
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <span className="inline-flex rounded-full bg-primary/10 px-2.5 py-0.5 text-xs font-medium text-primary ring-1 ring-primary/20">
                        {project.phase_display || "Query"}
                      </span>
                    </td>
                    <td className="px-5 py-3.5">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold text-foreground">{project.progress}%</span>
                        <div className="h-1.5 w-20 overflow-hidden rounded-full bg-secondary">
                          <div
                            className="h-full rounded-full bg-primary transition-all"
                            style={{ width: `${project.progress}%` }}
                          />
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <StatusBadge status={project.status} label={project.status_display} />
                    </td>
                    <td className="px-5 py-3.5 text-muted-foreground">{project.start_date || "—"}</td>
                    <td className="px-5 py-3.5">
                      <div>
                        <p className="text-foreground">{project.target_date || "—"}</p>
                        <p className="text-2xs text-muted-foreground">{daysLeft(project.target_date)}</p>
                      </div>
                    </td>
                    <td className="px-5 py-3.5">
                      <button onClick={() => openProject(project.id)} className="inline-flex items-center gap-1 rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground">
                        <Eye className="h-3 w-3" /> View Details <ChevronRight className="h-3 w-3" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="p-12 text-center">
            <ClipboardList className="mx-auto h-12 w-12 text-muted-foreground/30" />
            {/* The list now answers whichever tile was clicked, so the empty
                state has to say which question came back empty. */}
            <p className="mt-3 text-sm text-muted-foreground">
              {searching
                ? `No project matches "${query.trim()}"`
                : tile
                  ? `No projects are ${TILE_TITLES[tile].toLowerCase()}`
                  : "No ongoing projects"}
            </p>
          </div>
        )}
      </div>

      {/* Where the work is, with the two summaries reading beside it.
          The map keeps its square but no longer grows with the window: a
          square the width of the whole column was a thousand pixels tall on
          a desktop, and the tiles beside it ended long before it did.
          Capping its column keeps it the height of the tiles. */}
      <div className="grid gap-4 xl:grid-cols-[minmax(0,30rem)_minmax(0,1fr)]">
        <div className="min-w-0 rounded-xl border border-border bg-card p-5">
          <h3 className="mb-4 text-sm font-semibold text-foreground">Projects on Map</h3>
          <ProjectsMap devices={mapDevices} square />
        </div>

        <div className="grid min-w-0 gap-4 sm:grid-cols-2 xl:grid-cols-1">
          <div className="rounded-xl border border-border bg-card p-5">
            <h3 className="mb-4 text-sm font-semibold text-foreground">Projects by Progress</h3>
            <DonutChart
              data={progressData.length > 0 ? progressData : [{ name: "No Data", value: 1, color: "#94a3b8" }]}
              centerValue={total + parked}
              centerLabel="Total"
              size={140}
            />
          </div>

          <div className="rounded-xl border border-border bg-card p-5">
            <h3 className="mb-4 text-sm font-semibold text-foreground">Projects by Client Status</h3>
            <BarChart data={clientStatusData} height={180} />
          </div>

        </div>
      </div>

      {/* Flagged Projects */}
      {(stats?.flagged_projects ?? []).length > 0 && (
        <div className="rounded-xl border border-border bg-card p-5">
          <h3 className="text-sm font-semibold text-foreground mb-4">
            Flagged Projects — <span className="text-destructive">{stats!.flagged_projects.length} Projects</span> require immediate attention
          </h3>
          <div className="flex gap-4 overflow-x-auto pb-2">
            {stats!.flagged_projects.map((fp) => (
              <div key={fp.id} className="flex-shrink-0 rounded-lg border border-border bg-secondary/30 p-4 w-56">
                <p className="text-sm font-medium text-foreground truncate">{fp.name}</p>
                <div className="mt-2 flex items-center gap-2">
                  <span className="text-xs text-destructive font-semibold">{fp.progress}%</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {projectFormModal}
    </div>
  );
}
