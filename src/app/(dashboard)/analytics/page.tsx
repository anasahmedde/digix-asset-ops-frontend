"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

import {
  BarChart3,
  HardDrive,
  Ticket,
  Shield,
  ShoppingCart,
  Receipt,
  Wrench,
  Loader2,
} from "lucide-react";
import { toast } from "sonner";

import api from "@/lib/api";
import { formatCurrency } from "@/lib/currency";

interface DeviceStatusMap {
  [status: string]: number;
}

interface OrderStatusMap {
  [status: string]: number;
}

interface AnalyticsData {
  devices: { total: number; byStatus: DeviceStatusMap };
  tickets: { total: number; byStatus: Record<string, number> };
  schedules: { total: number; overdue: number };
  inventory: { totalItems: number; totalQuantity: number; lowStockCount: number };
  orders: { total: number; byStatus: OrderStatusMap };
  invoices: { total: number; totalReceivable: number; totalPayable: number; totalPaid: number };
  warranties: { active: number; expired: number };
}

const initialData: AnalyticsData = {
  devices: { total: 0, byStatus: {} },
  tickets: { total: 0, byStatus: {} },
  schedules: { total: 0, overdue: 0 },
  inventory: { totalItems: 0, totalQuantity: 0, lowStockCount: 0 },
  orders: { total: 0, byStatus: {} },
  invoices: { total: 0, totalReceivable: 0, totalPayable: 0, totalPaid: 0 },
  warranties: { active: 0, expired: 0 },
};

const STATUS_COLORS: Record<string, string> = {
  active: "bg-emerald-500",
  inactive: "bg-gray-400",
  maintenance: "bg-amber-500",
  decommissioned: "bg-red-500",
  in_storage: "bg-blue-400",
  deployed: "bg-teal-500",
  open: "bg-blue-500",
  assigned: "bg-indigo-500",
  in_progress: "bg-amber-500",
  pending_review: "bg-purple-500",
  resolved: "bg-emerald-500",
  closed: "bg-gray-400",
  draft: "bg-gray-400",
  submitted: "bg-blue-500",
  approved: "bg-emerald-500",
  rejected: "bg-red-500",
  ordered: "bg-indigo-500",
  received: "bg-teal-500",
  cancelled: "bg-red-400",
  partially_received: "bg-amber-400",
  pending: "bg-amber-500",
};

function getStatusColor(status: string): string {
  return STATUS_COLORS[status.toLowerCase()] ?? "bg-gray-400";
}

// The asset statuses as the Assets screen names them, in lifecycle order.
const ASSET_STATUS_LABEL: Record<string, string> = {
  procured: "In Procurement", in_transit: "In Transit", in_production: "In Production", in_stock: "In Stock",
  assigned: "Assigned", installed: "Installed", active: "Active", under_maintenance: "Under Maintenance",
  client_property: "Client Property", decommissioned: "Decommissioned",
};
const ASSET_ORDER = Object.keys(ASSET_STATUS_LABEL);

// The ticket statuses in the Tickets screen's order. A ticket is open until it
// is one of the finished ones, as the Tickets screen counts it.
const TICKET_ORDER = [
  "open", "assigned", "in_progress", "on_hold", "blocked", "alignment_pending", "pending_ops_approval",
  "pending_client_approval", "pending_review", "approved", "rejected", "closed", "cancelled",
];
const TICKET_DONE = ["closed", "approved", "rejected", "cancelled"];

function formatLabel(status: string): string {
  return status
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function countByField<T extends Record<string, unknown>>(items: T[], field: string): Record<string, number> {
  const map: Record<string, number> = {};
  for (const item of items) {
    const key = String(item[field] ?? "unknown");
    map[key] = (map[key] || 0) + 1;
  }
  return map;
}

export default function AnalyticsPage() {
  const [data, setData] = useState<AnalyticsData>(initialData);
  const [loading, setLoading] = useState(true);

  const fetchAll = useCallback(async () => {
    setLoading(true);
    try {
      const [devices, tickets, schedules, inventory, orders, invoices, warranties] =
        await Promise.allSettled([
          api.get("/assets/devices/", { params: { page_size: 1000 } }),
          api.get("/tickets/", { params: { page_size: 1000 } }),
          api.get("/maintenance/schedules/", { params: { page_size: 1000 } }),
          api.get("/inventory/items/", { params: { page_size: 1000 } }),
          api.get("/procurement/orders/", { params: { page_size: 1000 } }),
          api.get("/finance/invoices/", { params: { page_size: 1000 } }),
          api.get("/warranties/", { params: { page_size: 1000 } }),
        ]);

      const deviceList = devices.status === "fulfilled"
        ? (devices.value.data.results ?? devices.value.data) : [];
      const ticketList = tickets.status === "fulfilled"
        ? (tickets.value.data.results ?? tickets.value.data) : [];
      const scheduleList = schedules.status === "fulfilled"
        ? (schedules.value.data.results ?? schedules.value.data) : [];
      const inventoryList = inventory.status === "fulfilled"
        ? (inventory.value.data.results ?? inventory.value.data) : [];
      const orderList = orders.status === "fulfilled"
        ? (orders.value.data.results ?? orders.value.data) : [];
      const invoiceList = invoices.status === "fulfilled"
        ? (invoices.value.data.results ?? invoices.value.data) : [];
      const warrantyList = warranties.status === "fulfilled"
        ? (warranties.value.data.results ?? warranties.value.data) : [];

      const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

      const dList = arr(deviceList) as Record<string, unknown>[];
      const tList = arr(ticketList) as Record<string, unknown>[];
      const sList = arr(scheduleList) as Record<string, unknown>[];
      const iList = arr(inventoryList) as Record<string, unknown>[];
      const oList = arr(orderList) as Record<string, unknown>[];
      const invList = arr(invoiceList) as Record<string, unknown>[];
      const wList = arr(warrantyList) as Record<string, unknown>[];

      const today = new Date().toISOString().split("T")[0];
      const overdueSchedules = sList.filter(
        (s) => s.next_due && String(s.next_due) < today
      ).length;

      const totalQuantity = iList.reduce(
        (sum, item) => sum + (Number(item.quantity) || 0), 0
      );
      const lowStockCount = iList.filter((item) => item.is_low_stock === true).length;

      const totalReceivable = invList
        .filter((inv) => String(inv.invoice_type) === "receivable")
        .reduce((sum, inv) => sum + (Number(inv.total_amount) || 0), 0);
      const totalPayable = invList
        .filter((inv) => String(inv.invoice_type) === "payable")
        .reduce((sum, inv) => sum + (Number(inv.total_amount) || 0), 0);
      const totalPaid = invList
        .filter((inv) => String(inv.status) === "paid")
        .reduce((sum, inv) => sum + (Number(inv.total_amount) || 0), 0);

      const activeWarranties = wList.filter((w) => String(w.status) === "active").length;
      const expiredWarranties = wList.filter((w) => String(w.status) === "expired").length;

      setData({
        devices: { total: dList.length, byStatus: countByField(dList, "status") },
        tickets: { total: tList.length, byStatus: countByField(tList, "status") },
        schedules: { total: sList.length, overdue: overdueSchedules },
        inventory: { totalItems: iList.length, totalQuantity, lowStockCount },
        orders: { total: oList.length, byStatus: countByField(oList, "status") },
        invoices: { total: invList.length, totalReceivable, totalPayable, totalPaid },
        warranties: { active: activeWarranties, expired: expiredWarranties },
      });
    } catch {
      toast.error("Failed to load analytics data");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const openTickets = Object.entries(data.tickets.byStatus)
    .filter(([status]) => !TICKET_DONE.includes(status))
    .reduce((n, [, count]) => n + count, 0);

  if (loading) {
    return (
      <div className="flex h-96 items-center justify-center">
        <Loader2 className="h-8 w-8 animate-spin text-indigo-500" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center gap-3">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-purple-600">
          <BarChart3 className="h-5 w-5 text-white" />
        </div>
        <div>
          <h1 className="text-2xl font-bold text-foreground">Analytics</h1>
          <p className="text-sm text-muted-foreground">Platform overview and key metrics</p>
        </div>
      </div>

      {/* Top stats row */}
      <div className="grid gap-4 sm:grid-cols-3">
        <div className="bg-card rounded-xl border border-border p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-3xl font-bold text-foreground">{data.devices.total.toLocaleString()}</p>
              <p className="text-sm text-muted-foreground mt-1">Total Devices</p>
            </div>
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10">
              <HardDrive className="h-6 w-6 text-white" />
            </div>
          </div>
        </div>

        <div className="bg-card rounded-xl border border-border p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-3xl font-bold text-foreground">{openTickets.toLocaleString()}</p>
              <p className="text-sm text-muted-foreground mt-1">Open Tickets</p>
            </div>
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-amber-500 to-orange-600">
              <Ticket className="h-6 w-6 text-white" />
            </div>
          </div>
        </div>

        <div className="bg-card rounded-xl border border-border p-6">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-3xl font-bold text-foreground">{data.warranties.active.toLocaleString()}</p>
              <p className="text-sm text-muted-foreground mt-1">Active Warranties</p>
            </div>
            <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500 to-green-600">
              <Shield className="h-6 w-6 text-white" />
            </div>
          </div>
        </div>

      </div>

      {/* Breakdown row */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {/* Device Status Breakdown */}
        <div className="bg-card rounded-xl border border-border p-6">
          <h2 className="text-base font-semibold text-foreground mb-4">Asset Status Breakdown</h2>
          <div className="space-y-3">
            {Object.entries(data.devices.byStatus).length === 0 ? (
              <p className="text-sm text-muted-foreground">No asset data</p>
            ) : (
              Object.entries(data.devices.byStatus)
                .sort(([a], [b]) => (ASSET_ORDER.indexOf(a) + 1 || 99) - (ASSET_ORDER.indexOf(b) + 1 || 99))
                .map(([status, count]) => (
                <Link key={status} href={`/assets?status=${status}`} className="-mx-2 flex items-center justify-between rounded-md px-2 py-0.5 transition-colors hover:bg-secondary">
                  <div className="flex items-center gap-2">
                    <span className={`h-2.5 w-2.5 rounded-full ${getStatusColor(status)}`} />
                    <span className="text-sm text-foreground">{ASSET_STATUS_LABEL[status] ?? formatLabel(status)}</span>
                  </div>
                  <span className="text-sm font-semibold text-foreground">{count}</span>
                </Link>
              ))
            )}
          </div>
        </div>

        {/* Ticket Status Breakdown */}
        <div className="bg-card rounded-xl border border-border p-6">
          <h2 className="text-base font-semibold text-foreground mb-4">Ticket Status Breakdown</h2>
          <div className="space-y-3">
            {Object.entries(data.tickets.byStatus).length === 0 ? (
              <p className="text-sm text-muted-foreground">No ticket data</p>
            ) : (
              Object.entries(data.tickets.byStatus)
                .sort(([a], [b]) => (TICKET_ORDER.indexOf(a) + 1 || 99) - (TICKET_ORDER.indexOf(b) + 1 || 99))
                .map(([status, count]) => (
                <Link key={status} href={`/tickets?status=${status}`} className="-mx-2 flex items-center justify-between rounded-md px-2 py-0.5 transition-colors hover:bg-secondary">
                  <div className="flex items-center gap-2">
                    <span className={`h-2.5 w-2.5 rounded-full ${getStatusColor(status)}`} />
                    <span className="text-sm text-foreground">{status === "pending_review" ? "In Review" : formatLabel(status)}</span>
                  </div>
                  <span className="text-sm font-semibold text-foreground">{count}</span>
                </Link>
              ))
            )}
          </div>
        </div>

        {/* Purchase Orders */}
        <div className="bg-card rounded-xl border border-border p-6">
          <h2 className="text-base font-semibold text-foreground mb-4">Purchase Orders</h2>
          <div className="space-y-3">
            {Object.entries(data.orders.byStatus).length === 0 ? (
              <p className="text-sm text-muted-foreground">No order data</p>
            ) : (
              Object.entries(data.orders.byStatus).map(([status, count]) => (
                <div key={status} className="flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className={`h-2.5 w-2.5 rounded-full ${getStatusColor(status)}`} />
                    <span className="text-sm text-foreground">{formatLabel(status)}</span>
                  </div>
                  <span className="text-sm font-semibold text-foreground">{count}</span>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Financial & Maintenance row */}
      <div className="grid gap-4 sm:grid-cols-1 lg:grid-cols-2">
        {/* Financial Summary */}
        <div className="bg-card rounded-xl border border-border p-6">
          <div className="flex items-center gap-2 mb-4">
            <Receipt className="h-5 w-5 text-indigo-500" />
            <h2 className="text-base font-semibold text-foreground">Financial Summary</h2>
          </div>
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Total Receivable (incl. tax)</span>
              <span className="text-lg font-semibold text-emerald-600">
                {formatCurrency(data.invoices.totalReceivable)}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Total Payable</span>
              <span className="text-lg font-semibold text-red-500">
                {formatCurrency(data.invoices.totalPayable)}
              </span>
            </div>
            <div className="border-t border-border pt-4 flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Total Paid</span>
              <span className="text-lg font-semibold text-foreground">
                {formatCurrency(data.invoices.totalPaid)}
              </span>
            </div>
          </div>
        </div>

        {/* Maintenance Overview */}
        <div className="bg-card rounded-xl border border-border p-6">
          <div className="flex items-center gap-2 mb-4">
            <Wrench className="h-5 w-5 text-amber-500" />
            <h2 className="text-base font-semibold text-foreground">Maintenance Overview</h2>
          </div>
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Total Schedules</span>
              <span className="text-lg font-semibold text-foreground">
                {data.schedules.total.toLocaleString()}
              </span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-sm text-muted-foreground">Overdue</span>
              <span className={`text-lg font-semibold ${data.schedules.overdue > 0 ? "text-red-500" : "text-foreground"}`}>
                {data.schedules.overdue.toLocaleString()}
              </span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
