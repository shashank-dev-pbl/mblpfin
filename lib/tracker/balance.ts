/**
 * Wallet balance math, shared by the wallets list and wallet detail.
 * income + opening balance in, expense out, transfers by the sign of the leg.
 */
export interface BalanceTx {
  amount: number | string;
  type: string;
  entry_type: string | null;
  is_opening_balance: boolean | null;
}

export function walletTotals(txs: BalanceTx[]) {
  let totalIn = 0;
  let totalOut = 0;
  let transfersIn = 0;
  let transfersOut = 0;
  for (const tx of txs) {
    const raw = Number(tx.amount);
    const abs = Math.abs(raw);
    const et = tx.entry_type ?? (tx.type === "credit" ? "income" : "expense");
    if (et === "income" || tx.is_opening_balance) totalIn += abs;
    else if (et === "expense") totalOut += abs;
    else if (et === "transfer") {
      if (raw > 0) transfersIn += abs;
      else transfersOut += abs;
    }
  }
  return {
    totalIn,
    totalOut,
    transfersIn,
    transfersOut,
    balance: totalIn - totalOut + transfersIn - transfersOut,
  };
}
