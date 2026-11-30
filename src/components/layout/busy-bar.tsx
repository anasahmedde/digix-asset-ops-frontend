"use client";

import { useEffect, useState } from "react";

/** A thin bar across the top while the app waits on the server (a save, a
 *  filter, a page's data). It shows only for waits long enough to notice. */
export function BusyBar() {
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const onBusy = (e: Event) => {
      const n = (e as CustomEvent<number>).detail;
      if (n > 0 && !timer) timer = setTimeout(() => setBusy(true), 400);
      if (n === 0) {
        if (timer) clearTimeout(timer);
        timer = null;
        setBusy(false);
      }
    };
    window.addEventListener("api-busy", onBusy);
    return () => {
      window.removeEventListener("api-busy", onBusy);
      if (timer) clearTimeout(timer);
    };
  }, []);

  if (!busy) return null;
  return (
    <div role="progressbar" aria-label="Loading" className="fixed inset-x-0 top-0 z-[100] h-0.5 overflow-hidden bg-primary/20">
      <div className="busy-bar h-full w-1/3 bg-primary" />
    </div>
  );
}
