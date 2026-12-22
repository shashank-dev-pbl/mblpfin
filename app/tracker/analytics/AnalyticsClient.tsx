"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import NbPeriodBar, { type Period } from "@/components/tracker/nb/NbPeriodBar";
import DarkScope from "@/components/tracker/nb/DarkScope";
import { useNbAddEntry } from "@/components/tracker/nb/NbShell";
import { formatMoney, formatShort } from "@/lib/tracker/money";
import { fetchAllRows } from "@/lib/tracker/fetch-all";
import { track } from "@/lib/analytics/track";
import AddEntryModal from "@/components/tracker/AddEntryModal";
import type { Wallet } from "@/components/tracker/CreateWalletModal";

type RawTx = {
  amount: number;
  date: string;
  type: string;
  entry_type: string | null;
  categories: { name: string } | null;
  transaction_labels: { labels: { name: string } | null }[] | null;
};

export default function AnalyticsClient({ wallets }: { wallets: Wallet[] }) {
  const router = useRouter();
  const supabase = useRef(createClient()).current;
  const [showModal, setShowModal] = useState(false);
  const [loading, setLoading] = useState(true);
  const [periodLabel, setPeriodLabel] = useState("");
  const [period, setPeriod] = useState<Period | null>(null);
  const [txs, setTxs] = useState<RawTx[]>([]);
  const [insight, setInsight] = useState<string | null>(null);
  const [insightLoading, setInsightLoading] = useState(false);
  const insightFetchedForPeriod = useRef<string | null>(null);

  useNbAddEntry(() => setShowModal(true));

  const handlePeriodChange = useCallback(
    async (p: Period) => {
      const { start, end, label } = p;
      setPeriod(p);
      setPeriodLabel(label);
      setLoading(true);
      // Paged: a single response is silently capped at 1000 rows.
      const { data } = await fetchAllRows<RawTx>(
        (from, to) =>
          supabase
            .from("transactions")
            .select(
              "amount, date, type, entry_type, categories(name), transaction_labels(labels(name))"
            )
            .gte("date", start)
            .lte("date", end)
            .order("date", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to) as unknown as PromiseLike<{
            data: RawTx[] | null;
            error: { message: string } | null;
          }>
      );
      setTxs(data);
      setLoading(false);

      if (insightFetchedForPeriod.current !== label) {
        insightFetchedForPeriod.current = label;
        setInsight(null);
        setInsightLoading(true);

        try {
          const session = await supabase.auth.getSession();
          const token = session.data.session?.access_token;
          if (!token) return;

          let totalExp = 0;
          const catTotals: Record<string, number> = {};
          for (const tx of (data ?? []) as unknown as RawTx[]) {
            const entryType =
              tx.entry_type ?? (tx.type === "credit" ? "income" : "expense");
            if (entryType !== "expense") continue;
            const amt = Math.abs(Number(tx.amount));
            totalExp += amt;
            const catName = tx.categories?.name ?? "Uncategorised";
            catTotals[catName] = (catTotals[catName] ?? 0) + amt;
          }

          const summary = {
            period: label,
            totalExpense: totalExp,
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
              walletName: "All Wallets",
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
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  // GA4: the AI insight card rendered
  useEffect(() => {
    if (insight) track("ai_insight_view");
  }, [insight]);

  const analytics = useMemo(() => {
    let totalSpent = 0;
    let totalEarned = 0;
    let expenseCount = 0;
    let needTotal = 0;
    let wantTotal = 0;
    const categoryTotals: Record<string, number> = {};
    const buckets: Record<string, number> = {};
    const yearView = period?.mode === "year";

    for (const tx of txs) {
      const entryType = tx.entry_type ?? (tx.type === "credit" ? "income" : "expense");
      const amount = Math.abs(Number(tx.amount));
      if (entryType === "income") {
        totalEarned += amount;
        continue;
      }
      if (entryType !== "expense") continue;

      totalSpent += amount;
      expenseCount++;
      if (tx.categories?.name) categoryTotals[tx.categories.name] = (categoryTotals[tx.categories.name] ?? 0) + amount;

      const key = yearView ? tx.date.slice(0, 7) : tx.date;
      buckets[key] = (buckets[key] ?? 0) + amount;

      const names = (tx.transaction_labels ?? []).map((tl) => tl.labels?.name);
      if (names.includes("Need")) needTotal += amount;
      if (names.includes("Want")) wantTotal += amount;
    }

    const categories = Object.entries(categoryTotals)
      .map(([name, total]) => ({ name, total }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 8);

    // Year view: one bar per month. Month view: one bar per day.
    const series: { key: string; label: string; total: number }[] = [];
    if (period) {
      const start = new Date(period.start + "T00:00:00");
      if (yearView) {
        for (let m = 0; m < 12; m++) {
          const key = `${start.getFullYear()}-${String(m + 1).padStart(2, "0")}`;
          series.push({ key, label: new Date(start.getFullYear(), m, 1).toLocaleDateString("en-IN", { month: "short" }), total: buckets[key] ?? 0 });
        }
      } else {
        const dim = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
        for (let d = 1; d <= dim; d++) {
          const key = `${period.start.slice(0, 8)}${String(d).padStart(2, "0")}`;
          series.push({ key, label: String(d), total: buckets[key] ?? 0 });
        }
      }
    }

    return { totalSpent, totalEarned, expenseCount, categories, series, needTotal, wantTotal };
  }, [txs, period]);

  function handleCreated() {
    setShowModal(false);
    router.refresh();
  }

  const maxCat = analytics.categories[0]?.total ?? 0;
  const maxBar = Math.max(1, ...analytics.series.map((x) => x.total));
  const nwTotal = analytics.needTotal + analytics.wantTotal;
  const yearView = period?.mode === "year";
  const barLabel = (label: string, i: number) => (yearView || i === 0 || (i + 1) % 5 === 0 ? label : "");

  return (
    <>
      <div className="nb-page">
        <div className="nb-hrow">
          <div>
            <h1 className="nb-h">Analytics</h1>
            <p className="nb-sub">Where your money goes, and how it moves.</p>
          </div>
        </div>

        <NbPeriodBar onChange={handlePeriodChange} />

        {loading ? (
          <div aria-busy="true">
            <div className="nb-g nb-g4" style={{ marginBottom: 14 }}>
              {[0, 1, 2, 3].map((i) => (
                <div key={i} className="nb-skel" style={{ height: 84 }} />
              ))}
            </div>
            <div className="nb-skel" style={{ height: 220 }} />
          </div>
        ) : (
          <>
            <div className="nb-g nb-g4">
              <div className="nb-card nb-stat">
                <small>Spent</small>
                <b className="out">{formatMoney(analytics.totalSpent)}</b>
                <em>{periodLabel}</em>
              </div>
              <div className="nb-card nb-stat">
                <small>Earned</small>
                <b className="in">{formatMoney(analytics.totalEarned)}</b>
                <em>{periodLabel}</em>
              </div>
              <div className="nb-card nb-stat">
                <small>Expenses logged</small>
                <b>{analytics.expenseCount}</b>
                <em>{yearView ? "this year" : "this month"}</em>
              </div>
              <div className="nb-card nb-stat">
                <small>{yearView ? "Average a month" : "Average a day"}</small>
                <b>{formatMoney(Math.round(analytics.totalSpent / Math.max(1, yearView ? (period?.isCurrent ? new Date().getMonth() + 1 : 12) : period?.isCurrent ? new Date().getDate() : analytics.series.length)))}</b>
                <em>Spending</em>
              </div>
            </div>

            {insightLoading && <div className="nb-skel" style={{ height: 64, marginTop: 14 }} aria-busy="true" />}
            {!insightLoading && insight && (
              <div className="nb-note" style={{ marginTop: 14 }}>
                <small>✨ Insight</small>
                {insight}
              </div>
            )}

            <div className="nb-card" style={{ marginTop: 14 }}>
              <h3>
                {yearView ? "Spending by month" : "Spending by day"} <small>{periodLabel}</small>
              </h3>
              {analytics.totalSpent === 0 ? (
                <div className="nb-empty">
                  <b>Nothing spent in this period</b>Try another period with the arrows above.
                </div>
              ) : (
                <>
                  <div
                    className="nb-bars"
                    style={{ gap: yearView ? 10 : 3 }}
                    role="img"
                    aria-label={analytics.series.filter((x) => x.total > 0).map((x) => `${x.label} ${formatMoney(x.total)}`).join(", ")}
                  >
                    {analytics.series.map((x) => (
                      <div key={x.key} className="b">
                        {yearView && <span>{x.total > 0 ? formatShort(x.total) : ""}</span>}
                        <i style={{ height: `${x.total > 0 ? Math.max(2, (x.total / maxBar) * 100) : 0}%`, maxWidth: yearView ? 46 : 14 }} />
                      </div>
                    ))}
                  </div>
                  <div className="nb-months" style={{ gap: yearView ? 10 : 3 }} aria-hidden="true">
                    {analytics.series.map((x, i) => (
                      <span key={x.key}>{barLabel(x.label, i)}</span>
                    ))}
                  </div>
                </>
              )}
            </div>

            <div className="nb-g nb-g2" style={{ marginTop: 14 }}>
              <div className="nb-card">
                <h3>
                  Where it went <small>{periodLabel}</small>
                </h3>
                {analytics.categories.length === 0 ? (
                  <div className="nb-empty">
                    <b>No categories yet</b>They show up as you log expenses.
                  </div>
                ) : (
                  analytics.categories.map((c) => (
                    <div key={c.name} className="nb-cat">
                      <span className="nm">{c.name}</span>
                      <b>
                        {formatMoney(c.total)} · {Math.round((c.total / Math.max(1, analytics.totalSpent)) * 100)}%
                      </b>
                      <span className="tk">
                        <i style={{ width: `${(c.total / maxCat) * 100}%`, background: "var(--blue)" }} />
                      </span>
                    </div>
                  ))
                )}
              </div>

              <div className="nb-card" data-ga-hover="chart_hover" data-ga-chart-type="need_vs_want">
                <h3>
                  Need vs want <small>{periodLabel}</small>
                </h3>
                {nwTotal === 0 ? (
                  <div className="nb-empty">
                    <b>Nothing labelled yet</b>Tag expenses as Need or Want to see the split.
                  </div>
                ) : (
                  <>
                    <div className="nb-split" role="img" aria-label={`Need ${formatMoney(analytics.needTotal)}, want ${formatMoney(analytics.wantTotal)}`}>
                      <i style={{ width: `${(analytics.needTotal / nwTotal) * 100}%`, background: "var(--blue)" }} />
                      <i style={{ width: `${(analytics.wantTotal / nwTotal) * 100}%`, background: "var(--saffron)" }} />
                    </div>
                    <div className="nb-legend">
                      <span>
                        <i style={{ background: "var(--blue)" }} />
                        Need {formatMoney(analytics.needTotal)} · {Math.round((analytics.needTotal / nwTotal) * 100)}%
                      </span>
                      <span>
                        <i style={{ background: "var(--saffron)" }} />
                        Want {formatMoney(analytics.wantTotal)} · {Math.round((analytics.wantTotal / nwTotal) * 100)}%
                      </span>
                    </div>
                  </>
                )}
              </div>
            </div>
          </>
        )}
      </div>

      {showModal && (
        <DarkScope>
          <AddEntryModal wallets={wallets} onCreated={handleCreated} onClose={() => setShowModal(false)} />
        </DarkScope>
      )}
    </>
  );
}
