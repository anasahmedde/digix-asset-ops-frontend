"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import api from "@/lib/api";
import { formatDate } from "@/lib/utils";

interface Part {
  id: string;
  request_number: string;
  name: string;
  quantity: number;
  returned: number;
  serials: string[];
  for: "Build" | "Maintenance";
  schedule: string | null;
  schedule_title: string;
  issued_at: string | null;
  received_by: string;
}

/** Every component the store issued for this asset — for its build and for
 *  its maintenance visits — as the inventory log records it. */
export function IssuedParts({ deviceId }: { deviceId: string }) {
  const [parts, setParts] = useState<Part[] | null>(null);

  useEffect(() => {
    let live = true;
    api.get(`/assets/devices/${deviceId}/issued-parts/`)
      .then(({ data }) => { if (live) setParts(data); })
      .catch(() => { if (live) setParts([]); });
    return () => { live = false; };
  }, [deviceId]);

  if (parts === null) {
    return <div className="h-16 animate-pulse rounded-xl bg-secondary/40" aria-label="Loading components issued" />;
  }
  return (
    <div>
      <h4 className="mb-2 text-sm font-semibold text-foreground">
        Components Issued{parts.length > 0 && <span className="ml-1.5 text-xs font-normal text-muted-foreground">({parts.length})</span>}
      </h4>
      {parts.length === 0 ? (
        <p className="rounded-lg border border-dashed border-border px-3 py-2 text-2xs text-muted-foreground">
          Nothing has been issued from the store for this asset yet.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-border bg-secondary/40 text-left text-2xs font-medium uppercase tracking-wider text-muted-foreground">
                <th className="px-3 py-2">Date</th>
                <th className="px-3 py-2">Component</th>
                <th className="px-3 py-2 text-right">Qty</th>
                <th className="px-3 py-2">Serials</th>
                <th className="px-3 py-2">For</th>
                <th className="px-3 py-2">Request</th>
              </tr>
            </thead>
            <tbody>
              {parts.map((p) => (
                <tr key={p.id} className="border-b border-border/60 last:border-0">
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{p.issued_at ? formatDate(p.issued_at) : "—"}</td>
                  <td className="px-3 py-2 font-medium text-foreground">{p.name}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums text-foreground">
                    {p.quantity}
                    {p.returned > 0 && <span className="ml-1 text-2xs text-muted-foreground">({p.returned} returned)</span>}
                  </td>
                  <td className="px-3 py-2 font-mono text-2xs text-muted-foreground">{p.serials.join(", ") || "—"}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {p.schedule ? (
                      <Link href={`/maintenance?schedule=${p.schedule}`} className="text-primary hover:underline" title={p.schedule_title}>
                        Maintenance
                      </Link>
                    ) : <span className="text-foreground">Build</span>}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-2xs text-muted-foreground">{p.request_number}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
