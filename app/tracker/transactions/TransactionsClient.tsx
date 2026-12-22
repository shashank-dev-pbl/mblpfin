"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import AddEntryModal from "@/components/tracker/AddEntryModal";
import type { Transaction } from "@/components/tracker/TransactionFeed";
import NbPeriodBar, { type Period } from "@/components/tracker/nb/NbPeriodBar";
import NbLedger from "@/components/tracker/nb/NbLedger";
import DarkScope from "@/components/tracker/nb/DarkScope";
import { useNbAddEntry } from "@/components/tracker/nb/NbShell";
import { useToast } from "@/components/tracker/nb/Toast";
import { formatMoney } from "@/lib/tracker/money";
import { fetchAllRows } from "@/lib/tracker/fetch-all";
import type { Wallet } from "@/components/tracker/CreateWalletModal";
import RecurringSection from "./RecurringSection";

type Tab = "entries" | "repeating";
type TypeFilter = "all" | "expense" | "income" | "transfer";

const typeOf = (t: Transaction) => t.entry_type ?? (t.type === "credit" ? "income" : "expense");

export default function TransactionsClient({
  initialTransactions,
  wallets,
}: {
  initialTransactions: Transaction[];
  wallets: Wallet[];
}) {
  const router = useRouter();
  const toast = useToast();
  const supabase = useRef(createClient()).current;
  const [tab, setTab] = useState<Tab>("entries");
  const [showModal, setShowModal] = useState(false);

  const [period, setPeriod] = useState<Period | null>(null);
  const [periodTx, setPeriodTx] = useState<Transaction[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);

  const [query, setQuery] = useState("");
  const [typeFilter, setTypeFilter] = useState<TypeFilter>("all");
  const [walletId, setWalletId] = useState("all");
  const [category, setCategory] = useState("all");

  useNbAddEntry(() => setShowModal(true));

  const handlePeriodChange = useCallback(
    async (p: Period, silent = false) => {
      setPeriod(p);
      if (!silent) setLoading(true);
      setLoadError(false);
      // Paged: a single response is silently capped at 1000 rows.
      const { data, error } = await fetchAllRows<Transaction>(
        (from, to) =>
          supabase
            .from("transactions")
            .select(
              "*, categories(name), wallet:wallets!transactions_wallet_id_fkey(name, emoji, color), transaction_labels(label_id, labels(name)), recurring_id"
            )
            .gte("date", p.start)
            .lte("date", p.end)
            .order("date", { ascending: false })
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to) as unknown as PromiseLike<{
            data: Transaction[] | null;
            error: { message: string } | null;
          }>
      );
      if (error) setLoadError(true);
      setPeriodTx(data);
      setLoading(false);
    },
    [supabase]
  );

  const all = periodTx ?? initialTransactions;

  const categories = useMemo(
    () => [...new Set(all.map((t) => t.categories?.name).filter((n): n is string => Boolean(n)))].sort(),
    [all]
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return all.filter((t) => {
      if (walletId !== "all" && t.wallet_id !== walletId) return false;
      if (category !== "all" && t.categories?.name !== category) return false;
      if (typeFilter !== "all" && typeOf(t) !== typeFilter) return false;
      if (q) {
        const hay = [t.description, t.note, t.categories?.name, t.wallet?.name].filter(Boolean).join(" ").toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [all, query, typeFilter, walletId, category]);

  const sums = useMemo(() => {
    let spent = 0;
    let earned = 0;
    const seenTransfers = new Set<string>();
    let entries = 0;
    for (const t of filtered) {
      const et = typeOf(t);
      if (et === "transfer") {
        const key = t.transfer_id ?? t.id;
        if (!seenTransfers.has(key)) {
          seenTransfers.add(key);
          entries++;
        }
        continue;
      }
      entries++;
      const a = Math.abs(Number(t.amount));
      if (et === "income") earned += a;
      else spent += a;
    }
    return { spent, earned, entries };
  }, [filtered]);

  const filtersOn = query !== "" || typeFilter !== "all" || walletId !== "all" || category !== "all";

  function clearFilters() {
    setQuery("");
    setTypeFilter("all");
    setWalletId("all");
    setCategory("all");
  }

  function handleCreated() {
    setShowModal(false);
    toast.show({ message: "Entry logged" });
    router.refresh();
    if (period) void handlePeriodChange(period, true);
  }

  const TYPES: { id: TypeFilter; label: string }[] = [
    { id: "all", label: "All" },
    { id: "expense", label: "Spent" },
    { id: "income", label: "Earned" },
    { id: "transfer", label: "Transfers" },
  ];

  return (
    <>
      <div className="nb-page">
        <div className="nb-hrow">
          <div>
            <h1 className="nb-h">Transactions</h1>
            <p className="nb-sub">Your notebook, day by day.</p>
          </div>
          <div className="nb-seg" role="group" aria-label="View">
            <button type="button" aria-pressed={tab === "entries"} onClick={() => setTab("entries")}>
              Entries
            </button>
            <button type="button" aria-pressed={tab === "repeating"} onClick={() => setTab("repeating")}>
              Repeating
            </button>
          </div>
        </div>

        {tab === "repeating" ? (
          <div className="nb-dark">
            <RecurringSection wallets={wallets} />
          </div>
        ) : (
          <>
            <NbPeriodBar onChange={handlePeriodChange} />

            <div className="nb-bar">
              <label className="nb-search">
                <span aria-hidden="true">🔍</span>
                <span className="nb-sr">Search entries</span>
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="Search by name, note or category"
                />
              </label>
              {wallets.length > 0 && (
                <label>
                  <span className="nb-sr">Wallet</span>
                  <select className="nb-select" value={walletId} onChange={(e) => setWalletId(e.target.value)}>
                    <option value="all">All wallets</option>
                    {wallets.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.emoji} {w.name}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              {categories.length > 0 && (
                <label>
                  <span className="nb-sr">Category</span>
                  <select className="nb-select" value={category} onChange={(e) => setCategory(e.target.value)}>
                    <option value="all">All categories</option>
                    {categories.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
              )}
            </div>

            <div className="nb-chips" role="group" aria-label="Entry type">
              {TYPES.map((t) => (
                <button key={t.id} type="button" className="nb-chip" aria-pressed={typeFilter === t.id} onClick={() => setTypeFilter(t.id)}>
                  {t.label}
                </button>
              ))}
            </div>

            {!loading && (
              <div className="nb-sum" aria-live="polite">
                <span>
                  <b>{sums.entries}</b> {sums.entries === 1 ? "entry" : "entries"}
                </span>
                <span>
                  Spent <b className="out">{formatMoney(sums.spent)}</b>
                </span>
                <span>
                  Earned <b className="in">{formatMoney(sums.earned)}</b>
                </span>
                <span className="grow" />
                {filtersOn && (
                  <button type="button" className="nb-link" onClick={clearFilters}>
                    Clear filters
                  </button>
                )}
              </div>
            )}

            {loadError ? (
              <div className="nb-card nb-empty">
                <b>Couldn&apos;t load this period</b>
                Check your connection and try the arrows again.
              </div>
            ) : loading ? (
              <div aria-busy="true">
                {[0, 1, 2, 3].map((i) => (
                  <div key={i} className="nb-skel" style={{ height: 56, marginBottom: 8 }} />
                ))}
              </div>
            ) : filtered.length === 0 ? (
              <div className="nb-card nb-empty">
                <b>{filtersOn ? "Nothing matches those filters" : `No entries in ${period?.label ?? "this period"}`}</b>
                {filtersOn ? (
                  <button type="button" className="nb-link" onClick={clearFilters}>
                    Clear filters
                  </button>
                ) : (
                  <button type="button" className="nb-btn" style={{ marginTop: 10 }} onClick={() => setShowModal(true)} data-ga="add_entry_click" data-ga-cta-location="transactions">
                    Add an entry
                  </button>
                )}
              </div>
            ) : (
              <NbLedger transactions={filtered} wallets={wallets} analyticsSource="transactions_page" onChanged={() => period && void handlePeriodChange(period, true)} />
            )}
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
