"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import type { Transaction } from "@/components/tracker/TransactionFeed";
import NbPeriodBar, { type Period } from "@/components/tracker/nb/NbPeriodBar";
import NbLedger from "@/components/tracker/nb/NbLedger";
import { formatMoney, formatSigned } from "@/lib/tracker/money";
import type { Wallet } from "@/components/tracker/CreateWalletModal";
import { toLocalISO } from "@/lib/tracker/dates";

type CategoryPill = {
  key: string; // category_id uuid | "transfer"
  name: string;
  total: number;
};

export default function WalletDetailFilter({
  transactions,
  wallets,
  walletName,
}: {
  transactions: Transaction[];
  wallets: Wallet[];
  accent?: string;
  walletName: string;
}) {
  const supabase = useRef(createClient()).current;
  const [selected, setSelected] = useState<string | null>(null); // null = All

  // AI insight state — wallet-scoped, refreshed on every period change
  const [insight, setInsight] = useState<string | null>(null);
  const [insightLoading, setInsightLoading] = useState(false);
  const insightFetchedForPeriod = useRef<string | null>(null);

  // Period state
  const [periodStart, setPeriodStart] = useState<string>(() => {
    const n = new Date();
    return toLocalISO(new Date(n.getFullYear(), n.getMonth(), 1));
  });
  const [periodEnd, setPeriodEnd] = useState<string>(() => {
    const n = new Date();
    return toLocalISO(new Date(n.getFullYear(), n.getMonth() + 1, 0));
  });
  const [periodLabel, setPeriodLabel] = useState<string>(() =>
    new Date().toLocaleDateString("en-IN", { month: "long", year: "numeric" })
  );

  const handlePeriodChange = useCallback(
    async (p: Period) => {
      const { start, end, label } = p;
      setPeriodStart(start);
      setPeriodEnd(end);
      setPeriodLabel(label);
      setSelected(null); // reset category filter on period change

      // Fire AI insight fetch (wallet-scoped) — only once per period label
      if (insightFetchedForPeriod.current === label) return;
      insightFetchedForPeriod.current = label;
      setInsight(null);
      setInsightLoading(true);

      try {
        const session = await supabase.auth.getSession();
        const token = session.data.session?.access_token;
        if (!token) return;

        // Compute wallet-scoped period summary from already-loaded transactions
        let totalExp = 0;
        let totalIncome = 0;
        let needTotal = 0;
        let wantTotal = 0;
        const catTotals: Record<string, number> = {};

        for (const tx of transactions) {
          if (tx.is_opening_balance) continue;
          if (tx.date < start || tx.date > end) continue;
          const entryType =
            tx.entry_type ?? (tx.type === "credit" ? "income" : "expense");
          const amt = Math.abs(Number(tx.amount));

          if (entryType === "income") {
            totalIncome += amt;
            continue;
          }
          if (entryType !== "expense") continue;

          totalExp += amt;
          const catName = tx.categories?.name ?? "Uncategorised";
          catTotals[catName] = (catTotals[catName] ?? 0) + amt;

          const labelNames = (tx.transaction_labels ?? [])
            .map((tl) => tl.labels?.name)
            .filter((n): n is string => Boolean(n));
          if (labelNames.includes("Need")) needTotal += amt;
          if (labelNames.includes("Want")) wantTotal += amt;
        }

        const summary = {
          period: label,
          totalIncome,
          totalExpense: totalExp,
          needTotal,
          wantTotal,
          topCategories: Object.entries(catTotals)
            .sort(([, a], [, b]) => b - a)
            .slice(0, 5)
            .map(([name, total]) => ({ name, total })),
        };

        const res = await fetch("/api/tracker/insights", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            type: "wallet",
            walletName,
            data: summary,
          }),
        });

        if (res.ok) {
          const json = await res.json();
          setInsight(json.insight ?? null);
        }
      } catch {
        // silent fail — insight is non-critical
      } finally {
        setInsightLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [walletName]
  );

  // Opening balance rows: always shown regardless of period or category filter
  const openingBalanceTx = useMemo(
    () => transactions.filter((tx) => tx.is_opening_balance),
    [transactions]
  );

  const periodTx = useMemo(
    () => transactions.filter((tx) => !tx.is_opening_balance && tx.date >= periodStart && tx.date <= periodEnd),
    [transactions, periodStart, periodEnd]
  );

  // This period's net (opening balance counts if it falls inside the period)
  const periodNet = useMemo(() => {
    let net = 0;
    const inPeriod = [...periodTx, ...openingBalanceTx.filter((tx) => tx.date >= periodStart && tx.date <= periodEnd)];
    for (const tx of inPeriod) {
      const raw = Number(tx.amount);
      const abs = Math.abs(raw);
      const et = tx.entry_type ?? (tx.type === "credit" ? "income" : "expense");
      if (et === "income" || tx.is_opening_balance) net += abs;
      else if (et === "expense") net -= abs;
      else if (et === "transfer") net += raw;
    }
    return net;
  }, [periodTx, openingBalanceTx, periodStart, periodEnd]);

  const { pills, totalCount } = useMemo(() => {
    const catMap = new Map<string, CategoryPill>();
    let transferTotal = 0;
    let hasTransfer = false;
    let count = 0;

    for (const tx of periodTx) {
      count++;
      const entryType = tx.entry_type ?? (tx.type === "credit" ? "income" : "expense");
      const abs = Math.abs(Number(tx.amount));
      if (entryType === "transfer") {
        transferTotal += abs;
        hasTransfer = true;
      } else if (tx.category_id && tx.categories?.name) {
        const existing = catMap.get(tx.category_id);
        if (existing) existing.total += abs;
        else catMap.set(tx.category_id, { key: tx.category_id, name: tx.categories.name, total: abs });
      }
    }

    const pills: CategoryPill[] = Array.from(catMap.values()).sort((a, b) => b.total - a.total);
    if (hasTransfer) pills.push({ key: "transfer", name: "Transfers", total: transferTotal });
    return { pills, totalCount: count };
  }, [periodTx]);

  const filtered = useMemo(() => {
    const base = selected
      ? periodTx.filter((tx) => {
          const entryType = tx.entry_type ?? (tx.type === "credit" ? "income" : "expense");
          if (selected === "transfer") return entryType === "transfer";
          return tx.category_id === selected;
        })
      : periodTx;
    // Opening balance is always appended, never filtered out
    return [...base, ...openingBalanceTx];
  }, [periodTx, selected, openingBalanceTx]);

  return (
    <section style={{ marginTop: 14 }}>
      <NbPeriodBar onChange={handlePeriodChange} />

      <div className="nb-sum">
        <span>{periodLabel} · net</span>
        <b className={periodNet >= 0 ? "in" : "out"}>{formatSigned(periodNet)}</b>
      </div>

      {insightLoading && <div className="nb-skel" style={{ height: 64, marginBottom: 12 }} aria-busy="true" />}
      {!insightLoading && insight && (
        <div className="nb-note" style={{ marginBottom: 12 }}>
          <small>✨ Insight</small>
          {insight}
        </div>
      )}

      <h2 className="nb-wh2">Entries</h2>

      {pills.length > 0 && (
        <div className="nb-chips" role="group" aria-label="Filter by category">
          <button type="button" className="nb-chip" aria-pressed={selected === null} onClick={() => setSelected(null)}>
            All {totalCount}
          </button>
          {pills.map((pill) => (
            <button
              key={pill.key}
              type="button"
              className="nb-chip"
              aria-pressed={selected === pill.key}
              onClick={() => {
                setSelected(selected === pill.key ? null : pill.key);
              }}
            >
              {pill.name} {formatMoney(pill.total)}
            </button>
          ))}
        </div>
      )}

      <NbLedger transactions={filtered} wallets={wallets} analyticsSource="wallet_detail" />
    </section>
  );
}
