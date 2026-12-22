"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import type { Transaction } from "@/components/tracker/TransactionFeed";
import type { Wallet } from "@/components/tracker/CreateWalletModal";
import AddEntryModal, { type EditableTransaction } from "@/components/tracker/AddEntryModal";
import TransactionDetail from "@/components/tracker/TransactionDetail";
import ConfirmDeleteDialog from "@/components/tracker/ConfirmDeleteDialog";
import { formatMoney } from "@/lib/tracker/money";
import { track } from "@/lib/analytics/track";
import { useToast } from "./Toast";
import DarkScope from "./DarkScope";

/** One line in the ledger. A transfer's two legs collapse into one entry. */
export interface LedgerEntry {
  /** Leg used for open / edit / delete. For transfers this is the debit leg when present. */
  tx: Transaction;
  kind: "expense" | "income" | "transfer" | "opening";
  amount: number;
  /** All transaction ids this entry covers (both legs for a transfer). */
  ids: string[];
  title: string;
  fromTo?: string;
}

const entryTypeOf = (t: Transaction) => t.entry_type ?? (t.type === "credit" ? "income" : "expense");

/** Merge transfer legs by transfer_id; the debit leg carries to_wallet_id. */
export function toLedgerEntries(txs: Transaction[], wallets: Wallet[]): LedgerEntry[] {
  const byTransfer = new Map<string, Transaction[]>();
  for (const t of txs) {
    if (entryTypeOf(t) === "transfer" && t.transfer_id) {
      const arr = byTransfer.get(t.transfer_id) ?? [];
      arr.push(t);
      byTransfer.set(t.transfer_id, arr);
    }
  }
  const seen = new Set<string>();
  const out: LedgerEntry[] = [];
  const walletName = (id: string | null) => wallets.find((w) => w.id === id)?.name;

  for (const t of txs) {
    const et = entryTypeOf(t);
    if (et === "transfer") {
      const legs = t.transfer_id ? byTransfer.get(t.transfer_id) ?? [t] : [t];
      const key = t.transfer_id ?? t.id;
      if (seen.has(key)) continue;
      seen.add(key);
      const debit = legs.find((l) => Number(l.amount) < 0);
      const credit = legs.find((l) => Number(l.amount) > 0);
      const rep = debit ?? credit ?? t;
      let title: string;
      let fromTo: string | undefined;
      if (debit && credit) {
        title = `${debit.wallet?.name ?? "Wallet"} → ${walletName(debit.to_wallet_id) ?? credit.wallet?.name ?? "another wallet"}`;
      } else if (debit) {
        // Only the sending side is in view (e.g. filtered to one wallet): "To Y".
        const to = walletName(debit.to_wallet_id) ?? "another wallet";
        title = `Transfer to ${to}`;
        fromTo = `To ${to}`;
      } else {
        title = "Transfer received";
        fromTo = "From another wallet";
      }
      out.push({ tx: rep, kind: "transfer", amount: Math.abs(Number(rep.amount)), ids: legs.map((l) => l.id), title, fromTo });
      continue;
    }
    out.push({
      tx: t,
      kind: t.is_opening_balance ? "opening" : et === "income" ? "income" : "expense",
      amount: Math.abs(Number(t.amount)),
      ids: [t.id],
      title: t.is_opening_balance ? "Opening balance" : t.description,
    });
  }
  return out;
}

function dayHeader(dateStr: string): string {
  const d = new Date(dateStr + "T00:00:00");
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const diff = Math.round((today.getTime() - d.getTime()) / 86400000);
  const base = d.toLocaleDateString("en-IN", { day: "numeric", month: "short" });
  if (diff === 0) return `Today · ${base}`;
  if (diff === 1) return `Yesterday · ${base}`;
  return `${d.toLocaleDateString("en-IN", { weekday: "short" })} · ${base}`;
}

export default function NbLedger({
  transactions,
  wallets,
  analyticsSource,
  limit,
  onChanged,
}: {
  transactions: Transaction[];
  wallets: Wallet[];
  analyticsSource?: string;
  /** Show only the newest N entries. */
  limit?: number;
  /** Called after an edit or a committed delete, so a client-fetched list can reload. */
  onChanged?: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState<EditableTransaction | null>(null);
  const [viewing, setViewing] = useState<Transaction | null>(null);
  const [pendingDelete, setPendingDelete] = useState<LedgerEntry | null>(null);
  // Entries hidden while their Undo window is open.
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  const entries = useMemo(
    () => toLedgerEntries(transactions, wallets).filter((e) => !e.ids.some((id) => hidden.has(id))),
    [transactions, wallets, hidden]
  );
  const shown = limit ? entries.slice(0, limit) : entries;

  const days = useMemo(() => {
    const map = new Map<string, LedgerEntry[]>();
    for (const e of shown) {
      const arr = map.get(e.tx.date) ?? [];
      arr.push(e);
      map.set(e.tx.date, arr);
    }
    return [...map.entries()].sort(([a], [b]) => b.localeCompare(a));
  }, [shown]);

  function confirmDelete(entry: LedgerEntry) {
    // Hide now, call the existing delete API only after the Undo window closes.
    setHidden((h) => new Set([...h, ...entry.ids]));
    const unhide = () =>
      setHidden((h) => {
        const n = new Set(h);
        entry.ids.forEach((id) => n.delete(id));
        return n;
      });
    toast.show({
      message: `Deleted “${entry.title}”`,
      undoLabel: "Undo",
      onUndo: unhide,
      onCommit: async () => {
        const supabase = createClient();
        const tx = entry.tx;
        const { error } = tx.transfer_id
          ? await supabase.from("transactions").delete().eq("transfer_id", tx.transfer_id)
          : await supabase.from("transactions").delete().eq("id", tx.id);
        if (error) {
          unhide();
          toast.show({ message: "Couldn't delete that entry. It's back in your list." });
          return;
        }
        router.refresh();
        onChanged?.();
      },
    });
  }

  if (shown.length === 0) {
    return (
      <div className="nb-led">
        <div className="nb-empty">
          <b>No entries here yet</b>
          Say it or add it, and it lands in your notebook.
        </div>
      </div>
    );
  }

  return (
    <>
      <div className="nb-led">
        {days.map(([date, list]) => {
          const spent = list.filter((e) => e.kind === "expense").reduce((s, e) => s + e.amount, 0);
          return (
            <section key={date} aria-label={dayHeader(date)}>
              <div className="nb-dh">
                {dayHeader(date)}
                {spent > 0 && <span>Spent {formatMoney(spent)}</span>}
              </div>
              {list.map((e) => (
                <Row
                  key={e.ids.join("|")}
                  entry={e}
                  onEdit={() => setEditing(e.tx)}
                  onDelete={() => setPendingDelete(e)}
                  onOpen={() => {
                    setViewing(e.tx);
                    track("transaction_click", { transaction_id: e.tx.id, source: analyticsSource });
                  }}
                />
              ))}
            </section>
          );
        })}
      </div>

      <DarkScope>
      {viewing && (
        <TransactionDetail
          tx={viewing}
          wallets={wallets}
          onClose={() => setViewing(null)}
        />
      )}
      {editing && (
        <AddEntryModal
          wallets={wallets}
          editTx={editing}
          onCreated={() => {
            setEditing(null);
            router.refresh();
            onChanged?.();
          }}
          onClose={() => setEditing(null)}
        />
      )}
      {pendingDelete && (
        <ConfirmDeleteDialog
          tx={pendingDelete.tx}
          onCancel={() => setPendingDelete(null)}
          onConfirm={() => {
            confirmDelete(pendingDelete);
            setPendingDelete(null);
          }}
        />
      )}
      </DarkScope>
    </>
  );
}

function Row({
  entry,
  onOpen,
  onEdit,
  onDelete,
}: {
  entry: LedgerEntry;
  onOpen: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const { tx, kind, amount } = entry;
  const labels = (tx.transaction_labels ?? []).map((tl) => tl.labels?.name).filter((n): n is string => Boolean(n));
  const sign = kind === "income" || kind === "opening" ? "+" : kind === "transfer" ? "" : "−";
  const cls = kind === "income" || kind === "opening" ? "in" : kind === "transfer" ? "tr" : "";
  const tagCls = (l: string) => (l === "Need" ? "need" : l === "Want" ? "want" : "plain");

  return (
    <div className="nb-row">
    <button type="button" className="nb-rowbtn" onClick={onOpen}>
      <span className="ic" aria-hidden="true">
        {kind === "transfer" ? "↔" : tx.wallet?.emoji ?? "🪙"}
      </span>
      <span className="w">
        <b>{entry.title}</b>
        <small>
          {kind !== "transfer" && tx.categories?.name && <span>{tx.categories.name}</span>}
          {tx.wallet?.name && kind !== "transfer" && <span>· {tx.wallet.name}</span>}
          {kind === "transfer" && <span className="nb-tag plain">Transfer</span>}
          {labels.map((l) => (
            <span key={l} className={`nb-tag ${tagCls(l)}`}>
              {l}
            </span>
          ))}
          {tx.recurring_id && <span className="nb-tag rec">Repeats</span>}
        </small>
        {tx.note && <span className="nt">{tx.note}</span>}
      </span>
      <span className={`am ${cls}`}>
        <span className="nb-sr">{kind === "income" ? "Income " : kind === "transfer" ? "Transfer " : kind === "opening" ? "Opening balance " : "Spent "}</span>
        {sign}
        {formatMoney(amount)}
        {entry.fromTo && <small>{entry.fromTo}</small>}
      </span>
    </button>
    {kind !== "opening" && (
      <div className="nb-acts">
        <button type="button" onClick={onEdit} aria-label={`Edit ${entry.title}`}>✎</button>
        <button type="button" onClick={onDelete} aria-label={`Delete ${entry.title}`}>🗑</button>
      </div>
    )}
    </div>
  );
}
