"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import AddEntryModal from "@/components/tracker/AddEntryModal";
import { type CategorySpend } from "@/components/tracker/SpendByCategory";
import { type MonthlyDataPoint } from "@/components/tracker/MonthlyChart";
import { type NeedWantData } from "@/components/tracker/NeedWantRatio";
import { type Transaction } from "@/components/tracker/TransactionFeed";
import NbPeriodBar, { type Period } from "@/components/tracker/nb/NbPeriodBar";
import NbLedger from "@/components/tracker/nb/NbLedger";
import DarkScope from "@/components/tracker/nb/DarkScope";
import { useNbAddEntry } from "@/components/tracker/nb/NbShell";
import { formatMoney, formatShort } from "@/lib/tracker/money";
import Link from "next/link";
import EntryCountPill from "@/components/tracker/EntryCountPill";
import ExpiredBanner from "@/components/tracker/ExpiredBanner";
import HaltedBanner from "@/components/tracker/HaltedBanner";
import type { Wallet } from "@/components/tracker/CreateWalletModal";
import { toLocalISO } from "@/lib/tracker/dates";
import { track } from "@/lib/analytics/track";

interface Props {
  stats: { totalIncome: number; totalExpense: number; netBalance: number; walletCount: number };
  chartData: CategorySpend[];
  monthlyData: MonthlyDataPoint[];
  needWant: NeedWantData;
  transactions: Transaction[];
  wallets: Wallet[];
  paywall: {
    entryCount: number;
    proActive: boolean;
    isHalted: boolean;
    showExpiredBanner: boolean;
    planExpiresAt: string | null;
  };
}

export default function DashboardClient({
  stats,
  monthlyData,
  needWant,
  transactions,
  wallets,
  paywall,
}: Props) {
  const router = useRouter();
  const [showModal, setShowModal] = useState(false);
  const [showUpgradedBanner, setShowUpgradedBanner] = useState(false);

  // Show success banner when redirected back from Razorpay with ?upgraded=true,
  // then immediately clear the param so it does not persist on refresh.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("upgraded") === "true") {
      setShowUpgradedBanner(true);
      router.replace("/tracker/dashboard", { scroll: false });
      // Delay refresh so the webhook has time to update user_profiles before
      // server components re-fetch — this hides the Upgrade pill in the nav.
      const t = setTimeout(() => router.refresh(), 3000);
      return () => clearTimeout(t);
    }
  }, [router]);
  const [selectedWalletId, setSelectedWalletId] = useState("all");

  useNbAddEntry(() => setShowModal(true));

  const [period, setPeriod] = useState<Period | null>(null);
  const handlePeriodChange = useCallback((p: Period) => setPeriod(p), []);

  const walletFiltered = useMemo(
    () => (selectedWalletId === "all" ? transactions : transactions.filter((t) => t.wallet_id === selectedWalletId)),
    [transactions, selectedWalletId]
  );

  const typeOf = (t: Transaction) => t.entry_type ?? (t.type === "credit" ? "income" : "expense");

  const periodFiltered = useMemo(
    () => (period ? walletFiltered.filter((tx) => tx.date >= period.start && tx.date <= period.end) : []),
    [walletFiltered, period]
  );

  const totals = useMemo(() => {
    let spent = 0;
    let earned = 0;
    for (const tx of periodFiltered) {
      const et = typeOf(tx);
      if (et === "transfer") continue;
      if (et === "income") earned += Math.abs(Number(tx.amount));
      else spent += Math.abs(Number(tx.amount));
    }
    return { spent, earned, net: earned - spent };
  }, [periodFiltered]);

  // Across the selected wallet(s), all time. Transfers net to zero across wallets.
  const allTimeBalance = useMemo(() => {
    let b = 0;
    for (const tx of walletFiltered) {
      const et = typeOf(tx);
      if (et === "transfer" && selectedWalletId === "all") continue;
      b += et === "income" || (et === "transfer" && Number(tx.amount) > 0) ? Math.abs(Number(tx.amount)) : -Math.abs(Number(tx.amount));
    }
    return b;
  }, [walletFiltered, selectedWalletId]);

  const categories = useMemo<CategorySpend[]>(() => {
    const m: Record<string, number> = {};
    for (const tx of periodFiltered) {
      if (typeOf(tx) !== "expense" || !tx.categories?.name) continue;
      m[tx.categories.name] = (m[tx.categories.name] ?? 0) + Math.abs(Number(tx.amount));
    }
    return Object.entries(m)
      .map(([name, total]) => ({ name, total }))
      .sort((a, b) => b.total - a.total)
      .slice(0, 6);
  }, [periodFiltered]);

  const needWantPeriod = useMemo(() => {
    let need = 0;
    let want = 0;
    for (const tx of periodFiltered) {
      if (typeOf(tx) !== "expense") continue;
      const names = (tx.transaction_labels ?? []).map((tl) => tl.labels?.name);
      if (names.includes("Need")) need += Math.abs(Number(tx.amount));
      if (names.includes("Want")) want += Math.abs(Number(tx.amount));
    }
    return { need, want };
  }, [periodFiltered]);

  // Last 6 months, ending at the viewed month, for the selected wallet(s).
  const sixMonths = useMemo(() => {
    if (!period) return [];
    const anchor = new Date(period.start + "T00:00:00");
    const out: { key: string; label: string; total: number; cur: boolean }[] = [];
    for (let i = 5; i >= 0; i--) {
      const d = new Date(anchor.getFullYear(), anchor.getMonth() - i, 1);
      out.push({
        key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`,
        label: d.toLocaleDateString("en-IN", { month: "short" }),
        total: 0,
        cur: i === 0,
      });
    }
    const idx = new Map(out.map((o, i) => [o.key, i]));
    for (const tx of walletFiltered) {
      if (typeOf(tx) !== "expense") continue;
      const i = idx.get(tx.date.slice(0, 7));
      if (i !== undefined) out[i].total += Math.abs(Number(tx.amount));
    }
    return out;
  }, [walletFiltered, period]);

  // Pace: this month so far against the same day last month (current month view only).
  const pace = useMemo(() => {
    if (!period || period.mode !== "month" || !period.isCurrent) return null;
    const now = new Date();
    const day = now.getDate();
    const dim = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
    const prev = new Date(now.getFullYear(), now.getMonth() - 1, 1);
    const prevDim = new Date(prev.getFullYear(), prev.getMonth() + 1, 0).getDate();
    const prevKey = `${prev.getFullYear()}-${String(prev.getMonth() + 1).padStart(2, "0")}`;
    const curKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
    let soFar = 0;
    let prevSame = 0;
    let prevTotal = 0;
    for (const tx of walletFiltered) {
      if (typeOf(tx) !== "expense") continue;
      const amt = Math.abs(Number(tx.amount));
      const k = tx.date.slice(0, 7);
      const d = Number(tx.date.slice(8, 10));
      if (k === curKey && d <= day) soFar += amt;
      if (k === prevKey) {
        prevTotal += amt;
        if (d <= Math.min(day, prevDim)) prevSame += amt;
      }
    }
    return { soFar, prevSame, prevTotal, projected: day > 0 ? (soFar / day) * dim : soFar, prevLabel: prev.toLocaleDateString("en-IN", { month: "long" }) };
  }, [walletFiltered, period]);

  // Plain-English note, generated from the month's numbers.
  const note = useMemo(() => {
    if (!period || totals.spent === 0) return null;
    const top = categories[0];
    const parts = [`You spent ${formatMoney(totals.spent)} in ${period.label}`];
    if (totals.earned > 0) parts[0] += ` and earned ${formatMoney(totals.earned)}`;
    parts[0] += ".";
    if (top) parts.push(`${top.name} was the biggest at ${formatMoney(top.total)}.`);
    if (pace && pace.prevSame > 0) {
      const diff = pace.soFar - pace.prevSame;
      parts.push(
        diff === 0
          ? `That's level with this point in ${pace.prevLabel}.`
          : `That's ${formatMoney(Math.abs(diff))} ${diff > 0 ? "more" : "less"} than the same point in ${pace.prevLabel}.`
      );
    }
    return parts.join(" ");
  }, [period, totals, categories, pace]);

  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const today = new Date().toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long" });
  const maxCat = categories[0]?.total ?? 0;
  const maxMonth = Math.max(1, ...sixMonths.map((m) => m.total));
  const nwTotal = needWantPeriod.need + needWantPeriod.want;

  function handleCreated() {
    setShowModal(false);
    router.refresh();
  }

  return (
    <>
      <div className="nb-page">
        {paywall.isHalted && <HaltedBanner />}
        {paywall.showExpiredBanner && <ExpiredBanner planExpiresAt={paywall.planExpiresAt} />}
        {!paywall.proActive && !paywall.isHalted && (
          <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 8 }}>
            <EntryCountPill entryCount={paywall.entryCount} />
          </div>
        )}
        {showUpgradedBanner && (
          <div className="nb-note" role="status" style={{ marginBottom: 14 }}>
            <small>★ Pro</small>You&apos;re on Pro now. Thank you!
          </div>
        )}

        <div className="nb-hrow">
          <div>
            <h1 className="nb-h">{greeting}</h1>
            <p className="nb-sub">{today}</p>
          </div>
          {wallets.length > 0 && (
            <label>
              <span className="nb-sr">Wallet</span>
              <select
                className="nb-select"
                value={selectedWalletId}
                onChange={(e) => {
                  const id = e.target.value;
                  setSelectedWalletId(id);
                  track("wallet_filter_change", {
                    wallet_id: id,
                    wallet_name: id === "all" ? "All Wallets" : wallets.find((w) => w.id === id)?.name,
                  });
                }}
              >
                <option value="all">All wallets</option>
                {wallets.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.emoji} {w.name}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>

        <NbPeriodBar onChange={handlePeriodChange} />

        <div className="nb-g nb-g4">
          <div className="nb-card nb-stat">
            <small>Spent</small>
            <b className="out">{formatMoney(totals.spent)}</b>
            <em>{period?.label}</em>
          </div>
          <div className="nb-card nb-stat">
            <small>Earned</small>
            <b className="in">{formatMoney(totals.earned)}</b>
            <em>{period?.label}</em>
          </div>
          <div className="nb-card nb-stat">
            <small>Net</small>
            <b className={totals.net >= 0 ? "in" : "out"}>{formatMoney(totals.net)}</b>
            <em>Includes one-offs</em>
          </div>
          <div className="nb-card nb-stat">
            <small>{selectedWalletId === "all" ? "Across all wallets" : "In this wallet"}</small>
            <b className={allTimeBalance >= 0 ? "" : "out"}>{formatMoney(allTimeBalance)}</b>
            <em>Balance today</em>
          </div>
        </div>

        {note && (
          <div className="nb-note" style={{ marginTop: 14 }}>
            <small>✎ In plain English</small>
            {note}
          </div>
        )}

        {pace && pace.prevTotal > 0 && (
          <div className="nb-card" style={{ marginTop: 14 }}>
            <h3>
              Pace this month <small>vs {pace.prevLabel}</small>
            </h3>
            <p style={{ fontSize: 18, fontWeight: 700, lineHeight: 1.3 }}>
              {formatMoney(pace.soFar)} so far
              <span style={{ color: "var(--grey)", fontWeight: 600 }}> · {formatMoney(pace.prevSame)} by this day last month</span>
            </p>
            <p className="nb-sub">
              At this pace you&apos;ll reach about {formatMoney(Math.round(pace.projected))} by month end. {pace.prevLabel} closed at {formatMoney(pace.prevTotal)}.
            </p>
          </div>
        )}

        <div className="nb-g nb-g2" style={{ marginTop: 14 }}>
          <div className="nb-card">
            <h3>
              Where it went <small>{period?.label}</small>
            </h3>
            {categories.length === 0 ? (
              <div className="nb-empty">
                <b>Nothing spent yet</b>Categories show up as you log expenses.
              </div>
            ) : (
              categories.map((c) => (
                <div key={c.name} className="nb-cat">
                  <span className="nm">{c.name}</span>
                  <b>{formatMoney(c.total)}</b>
                  <span className="tk">
                    <i style={{ width: `${(c.total / maxCat) * 100}%`, background: "var(--blue)" }} />
                  </span>
                </div>
              ))
            )}
          </div>

          <div className="nb-card">
            <h3>
              Last 6 months <small>Spending</small>
            </h3>
            <div className="nb-bars" role="img" aria-label={sixMonths.map((m) => `${m.label} ${formatMoney(m.total)}`).join(", ")}>
              {sixMonths.map((m) => (
                <div key={m.key} className={`b${m.cur ? " cur" : ""}`}>
                  <span>{formatShort(m.total)}</span>
                  <i style={{ height: `${Math.max(2, (m.total / maxMonth) * 100)}%` }} />
                </div>
              ))}
            </div>
            <div className="nb-months">
              {sixMonths.map((m) => (
                <span key={m.key}>{m.label}</span>
              ))}
            </div>
          </div>
        </div>

        {nwTotal > 0 && (
          <div className="nb-card" style={{ marginTop: 14 }}>
            <h3>
              Need vs want <small>{period?.label}</small>
            </h3>
            <div className="nb-split" role="img" aria-label={`Need ${formatMoney(needWantPeriod.need)}, want ${formatMoney(needWantPeriod.want)}`}>
              <i style={{ width: `${(needWantPeriod.need / nwTotal) * 100}%`, background: "var(--blue)" }} />
              <i style={{ width: `${(needWantPeriod.want / nwTotal) * 100}%`, background: "var(--saffron)" }} />
            </div>
            <div className="nb-legend">
              <span>
                <i style={{ background: "var(--blue)" }} />
                Need {formatMoney(needWantPeriod.need)} · {Math.round((needWantPeriod.need / nwTotal) * 100)}%
              </span>
              <span>
                <i style={{ background: "var(--saffron)" }} />
                Want {formatMoney(needWantPeriod.want)} · {Math.round((needWantPeriod.want / nwTotal) * 100)}%
              </span>
            </div>
          </div>
        )}

        <div className="nb-hrow" style={{ marginTop: 22, marginBottom: 8 }}>
          <h2 className="nb-wh2" style={{ margin: 0 }}>Recent entries</h2>
          <Link href="/tracker/transactions" className="nb-link">
            See all
          </Link>
        </div>
        <NbLedger transactions={periodFiltered} wallets={wallets} analyticsSource="dashboard_feed" limit={12} />
      </div>

      {showModal && (
        <DarkScope>
          <AddEntryModal wallets={wallets} onCreated={handleCreated} onClose={() => setShowModal(false)} />
        </DarkScope>
      )}
    </>
  );
}
