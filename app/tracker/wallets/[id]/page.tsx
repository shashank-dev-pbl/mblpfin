export const dynamic = "force-dynamic";

import { notFound, redirect } from "next/navigation";
import Link from "next/link";
import { walletTotals } from "@/lib/tracker/balance";
import { formatMoney } from "@/lib/tracker/money";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/tracker/fetch-all";
import type { Transaction } from "@/components/tracker/TransactionFeed";
import WalletDetailFAB from "./WalletDetailFAB";
import WalletDetailFilter from "./WalletDetailFilter";
import type { Wallet } from "@/components/tracker/CreateWalletModal";

export default async function WalletDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/tracker/login");

  const [{ data: wallet }, { data: rawTx, error: txError }, { data: allWallets }] =
    await Promise.all([
      supabase
        .from("wallets")
        .select("id, name, emoji, color")
        .eq("id", id)
        .single(),
      // Paged: a single PostgREST response is capped at 1000 rows silently.
      fetchAllRows<Transaction>(
        (from, to) =>
          supabase
            .from("transactions")
            .select(
              `
        *,
        wallet:wallets!transactions_wallet_id_fkey(name, emoji, color),
        categories(name),
        transaction_labels(label_id, labels(name))
      `
            )
            .eq("wallet_id", id)
            .order("date", { ascending: false })
            .order("created_at", { ascending: false })
            .order("id", { ascending: false })
            .range(from, to) as unknown as PromiseLike<{
            data: Transaction[] | null;
            error: { message: string } | null;
          }>
      ),
      supabase.from("wallets").select("id, name, emoji, color, created_at"),
    ]);

  if (!wallet) notFound();
  // Fail loudly rather than show balances computed from a partial list.
  if (txError) throw new Error(`Failed to load wallet transactions: ${txError.message}`);

  const transactions: Transaction[] = rawTx;

  const { totalIn, totalOut, transfersIn, transfersOut, balance: netBalance } = walletTotals(transactions);
  const accent = wallet.color ?? "#2D52C4";

  return (
    <>
      <div className="nb-page">
        <Link href="/tracker/wallets" className="nb-back">
          ← All wallets
        </Link>

        <div className="nb-card" style={{ borderTop: `8px solid ${accent}` }}>
          <div style={{ display: "flex", gap: 14, alignItems: "center", flexWrap: "wrap" }}>
            <span style={{ fontSize: 40, lineHeight: 1 }} aria-hidden="true">
              {wallet.emoji ?? "💼"}
            </span>
            <div style={{ flex: 1, minWidth: 180 }}>
              <h1 className="nb-h">{wallet.name}</h1>
              <p className="nb-sub">
                {transactions.length} {transactions.length === 1 ? "entry" : "entries"}
              </p>
            </div>
            <div style={{ textAlign: "right" }}>
              <small style={{ color: "var(--grey)", fontWeight: 600 }}>Balance today</small>
              <div
                className={netBalance < 0 ? "out" : ""}
                style={{ fontFamily: "var(--hand)", fontWeight: 700, fontSize: 32, lineHeight: 1.1 }}
              >
                {formatMoney(netBalance)}
              </div>
            </div>
          </div>
        </div>

        <div className="nb-g nb-g2" style={{ marginTop: 14 }}>
          <div className="nb-card nb-stat">
            <small>Money in</small>
            <b className="in">{formatMoney(totalIn)}</b>
            <em>All time, opening balance included</em>
          </div>
          <div className="nb-card nb-stat">
            <small>Money out</small>
            <b className="out">{formatMoney(totalOut)}</b>
            <em>All time</em>
          </div>
        </div>

        {(transfersIn > 0 || transfersOut > 0) && (
          <div className="nb-g nb-g2" style={{ marginTop: 14 }}>
            <div className="nb-card nb-stat">
              <small>Transfers in</small>
              <b className="tr">+{formatMoney(transfersIn)}</b>
              <em>From your other wallets</em>
            </div>
            <div className="nb-card nb-stat">
              <small>Transfers out</small>
              <b className="tr">−{formatMoney(transfersOut)}</b>
              <em>To your other wallets</em>
            </div>
          </div>
        )}

        <WalletDetailFilter transactions={transactions} wallets={allWallets ?? []} accent={accent} walletName={wallet.name} />
      </div>
      <WalletDetailFAB defaultWalletId={wallet.id} wallets={(allWallets ?? []) as Wallet[]} />
    </>
  );
}
