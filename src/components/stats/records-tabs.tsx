"use client";

import { useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/** No celular: Hall da fama e Hall da vergonha em abas. */
export function RecordsTabs({ fame, shame }: { fame: ReactNode; shame: ReactNode }) {
  const [tab, setTab] = useState<"fame" | "shame">("fame");
  const btn = (value: "fame" | "shame", label: string) => (
    <button
      type="button"
      role="tab"
      aria-selected={tab === value}
      onClick={() => setTab(value)}
      className={cn(
        "h-10 flex-1 rounded-lg text-sm font-semibold transition-colors",
        tab === value ? (value === "fame" ? "bg-brand/15 text-brand" : "bg-loss/15 text-loss") : "text-muted",
      )}
    >
      {label}
    </button>
  );
  return (
    <div className="flex flex-col gap-3 md:hidden">
      <div role="tablist" aria-label="Recordes" className="flex gap-1 rounded-xl border border-border bg-surface p-1">
        {btn("fame", "Hall da fama")}
        {btn("shame", "Hall da vergonha")}
      </div>
      <div role="tabpanel" className="flex flex-col gap-3">
        {tab === "fame" ? fame : shame}
      </div>
    </div>
  );
}
