"use client";

import { useEffect, useMemo, useState } from "react";
import { toLocalISO } from "@/lib/tracker/dates";

export interface Period {
  mode: "month" | "year";
  start: string;
  end: string;
  label: string;
  /** True when the period is the current month (or current year in Year view). */
  isCurrent: boolean;
}

function build(mode: "month" | "year", anchor: Date): Period {
  const now = new Date();
  const y = anchor.getFullYear();
  const m = anchor.getMonth();
  if (mode === "month") {
    return {
      mode,
      start: toLocalISO(new Date(y, m, 1)),
      end: toLocalISO(new Date(y, m + 1, 0)),
      label: anchor.toLocaleDateString("en-IN", { month: "long", year: "numeric" }),
      isCurrent: y === now.getFullYear() && m === now.getMonth(),
    };
  }
  return {
    mode,
    start: `${y}-01-01`,
    end: `${y}-12-31`,
    label: String(y),
    isCurrent: y === now.getFullYear(),
  };
}

/**
 * Period bar for every data screen: previous / next arrows plus a Month / Year
 * switch. The next arrow is disabled past the current month (or year).
 */
export default function NbPeriodBar({ onChange }: { onChange: (p: Period) => void }) {
  const [mode, setMode] = useState<"month" | "year">("month");
  const [anchor, setAnchor] = useState(() => {
    const n = new Date();
    return new Date(n.getFullYear(), n.getMonth(), 1);
  });

  const period = useMemo(() => build(mode, anchor), [mode, anchor]);

  useEffect(() => {
    onChange(period);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period.start, period.end]);

  function step(dir: -1 | 1) {
    setAnchor((a) =>
      mode === "month" ? new Date(a.getFullYear(), a.getMonth() + dir, 1) : new Date(a.getFullYear() + dir, a.getMonth(), 1)
    );
  }

  function switchMode(next: "month" | "year") {
    if (next === mode) return;
    setMode(next);
    // Never land in the future when switching.
    const n = new Date();
    setAnchor((a) => (a > n ? new Date(n.getFullYear(), n.getMonth(), 1) : a));
  }

  return (
    <div className="nb-period" role="group" aria-label="Period">
      <div className="nav">
        <button type="button" className="nb-ib" onClick={() => step(-1)} aria-label={`Previous ${mode}`}>
          ‹
        </button>
        <b aria-live="polite">{period.label}</b>
        <button type="button" className="nb-ib" onClick={() => step(1)} disabled={period.isCurrent} aria-label={`Next ${mode}`}>
          ›
        </button>
      </div>
      <div className="nb-seg" role="group" aria-label="Period type">
        <button type="button" aria-pressed={mode === "month"} onClick={() => switchMode("month")}>
          Month
        </button>
        <button type="button" aria-pressed={mode === "year"} onClick={() => switchMode("year")}>
          Year
        </button>
      </div>
    </div>
  );
}
