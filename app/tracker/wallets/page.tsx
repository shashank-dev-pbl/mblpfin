import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchAllRows } from "@/lib/tracker/fetch-all";
import { walletTotals, type BalanceTx } from "@/lib/tracker/balance";
import WalletsClient from "./WalletsClient";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Wallets — MBL PFin",
};

type Row = BalanceTx & { wallet_id: string | null };

export default async function WalletsPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/tracker/login");

  const [{ data: wallets }, { data: rows, error }] = await Promise.all([
    supabase.from("wallets").select("*").order("created_at"),
    // Paged: a single response is silently capped at 1000 rows.
    fetchAllRows<Row>(
      (from, to) =>
        supabase
          .from("transactions")
          .select("wallet_id, amount, type, entry_type, is_opening_balance")
          .order("id", { ascending: true })
          .range(from, to) as unknown as PromiseLike<{
          data: Row[] | null;
          error: { message: string } | null;
        }>
    ),
  ]);

  // Fail loudly rather than show balances computed from a partial list.
  if (error) throw new Error(`Failed to load wallet balances: ${error.message}`);

  const byWallet = new Map<string, Row[]>();
  for (const r of rows) {
    if (!r.wallet_id) continue;
    const arr = byWallet.get(r.wallet_id) ?? [];
    arr.push(r);
    byWallet.set(r.wallet_id, arr);
  }
  const balances: Record<string, { balance: number; count: number }> = {};
  for (const w of wallets ?? []) {
    const list = byWallet.get(w.id) ?? [];
    balances[w.id] = { balance: walletTotals(list).balance, count: list.length };
  }

  return <WalletsClient initialWallets={wallets ?? []} balances={balances} />;
}
