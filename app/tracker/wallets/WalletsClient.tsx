"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import CreateWalletModal, { type Wallet } from "@/components/tracker/CreateWalletModal";
import SetOpeningBalanceModal from "@/components/tracker/SetOpeningBalanceModal";
import AddEntryModal from "@/components/tracker/AddEntryModal";
import DarkScope from "@/components/tracker/nb/DarkScope";
import { useNbAddEntry } from "@/components/tracker/nb/NbShell";
import { useToast } from "@/components/tracker/nb/Toast";
import { formatMoney } from "@/lib/tracker/money";

export default function WalletsClient({
  initialWallets,
  balances,
}: {
  initialWallets: Wallet[];
  balances: Record<string, { balance: number; count: number }>;
}) {
  const router = useRouter();
  const toast = useToast();
  const [wallets, setWallets] = useState<Wallet[]>(initialWallets);
  const [showCreate, setShowCreate] = useState(false);
  const [showAddEntry, setShowAddEntry] = useState(false);
  const [editingWallet, setEditingWallet] = useState<Wallet | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());

  useNbAddEntry(() => setShowAddEntry(true));

  const visible = wallets.filter((w) => !hidden.has(w.id));
  const total = visible.reduce((s, w) => s + (balances[w.id]?.balance ?? 0), 0);

  function handleDelete(wallet: Wallet) {
    const count = balances[wallet.id]?.count ?? 0;
    const warn =
      count > 0
        ? `Delete “${wallet.name}”? Its ${count} ${count === 1 ? "entry stays" : "entries stay"} in your notebook but no longer belong to a wallet. You can undo for a few seconds.`
        : `Delete “${wallet.name}”?`;
    if (!window.confirm(warn)) return;

    // Hide now; the delete only runs after the Undo window closes.
    setHidden((h) => new Set([...h, wallet.id]));
    const restore = () =>
      setHidden((h) => {
        const n = new Set(h);
        n.delete(wallet.id);
        return n;
      });
    toast.show({
      message: `Deleted “${wallet.name}”`,
      undoLabel: "Undo",
      onUndo: restore,
      onCommit: async () => {
        const { error } = await createClient().from("wallets").delete().eq("id", wallet.id);
        if (error) {
          restore();
          toast.show({ message: "Couldn't delete that wallet. It's back in your list." });
          return;
        }
        setWallets((prev) => prev.filter((w) => w.id !== wallet.id));
        router.refresh();
      },
    });
  }

  return (
    <>
      <div className="nb-page">
        <div className="nb-hrow">
          <div>
            <h1 className="nb-h">Wallets</h1>
            <p className="nb-sub">
              {visible.length === 0
                ? "Where your money lives."
                : `${visible.length} ${visible.length === 1 ? "wallet" : "wallets"} · ${formatMoney(total)} in total`}
            </p>
          </div>
          <button type="button" className="nb-btn" onClick={() => setShowCreate(true)} data-ga="new_wallet_click" data-ga-cta-location="wallets">
            + New wallet
          </button>
        </div>

        {visible.length === 0 ? (
          <div className="nb-card nb-empty">
            <b>No wallets yet</b>
            Create your first wallet to start tracking where your money lives.
            <div style={{ marginTop: 12 }}>
              <button type="button" className="nb-btn" onClick={() => setShowCreate(true)} data-ga="new_wallet_click" data-ga-cta-location="wallets">
                + New wallet
              </button>
            </div>
          </div>
        ) : (
          <div className="nb-wallets">
            {visible.map((w) => {
              const b = balances[w.id] ?? { balance: 0, count: 0 };
              return (
                <div key={w.id} className="nb-wal" style={{ ["--wc" as string]: w.color ?? "#2D52C4" }}>
                  <Link href={`/tracker/wallets/${w.id}`} data-ga="wallet_card_click" data-ga-wallet-id={w.id}>
                    <span className="em" aria-hidden="true">
                      {w.emoji ?? "💼"}
                    </span>
                    <b>{w.name}</b>
                    <div className={`bal ${b.balance < 0 ? "out" : ""}`}>{formatMoney(b.balance)}</div>
                    <small>
                      {b.count} {b.count === 1 ? "entry" : "entries"}
                    </small>
                  </Link>
                  <div className="nb-acts">
                    <button type="button" onClick={() => setEditingWallet(w)} aria-label={`Set opening balance for ${w.name}`} title="Set opening balance">
                      ✎
                    </button>
                    <button type="button" onClick={() => handleDelete(w)} aria-label={`Delete ${w.name}`}>
                      🗑
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <DarkScope>
        {showCreate && (
          <CreateWalletModal
            onCreated={(w) => {
              setWallets((prev) => [...prev, w]);
              setShowCreate(false);
              router.refresh();
            }}
            onClose={() => setShowCreate(false)}
          />
        )}
        {editingWallet && (
          <SetOpeningBalanceModal
            wallet={editingWallet}
            onSaved={() => {
              setEditingWallet(null);
              router.refresh();
            }}
            onClose={() => setEditingWallet(null)}
          />
        )}
        {showAddEntry && (
          <AddEntryModal
            wallets={visible}
            onCreated={() => {
              setShowAddEntry(false);
              router.refresh();
            }}
            onClose={() => setShowAddEntry(false)}
          />
        )}
      </DarkScope>
    </>
  );
}
