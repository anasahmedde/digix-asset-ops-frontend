// The statuses as the client reads them: what the charts, tiles and the home
// dashboard count. Every project falls in exactly one.
export const CLIENT_STATUSES = [
  { key: "planning", label: "Planning", statuses: ["planning"], color: "#3b82f6" },
  { key: "in_process", label: "In Process", statuses: ["on_track", "at_risk"], color: "#eab308" },
  { key: "delayed", label: "Delayed", statuses: ["delayed"], color: "#ef4444" },
  { key: "on_hold", label: "On Hold", statuses: ["on_hold"], color: "#94a3b8" },
  { key: "sales_check", label: "Sales Check", statuses: ["sales_check"], color: "#8b5cf6" },
  { key: "completed", label: "Completed", statuses: ["completed"], color: "#10b981" },
] as const;
