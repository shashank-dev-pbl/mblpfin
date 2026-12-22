"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import AddEntryModal from "@/components/tracker/AddEntryModal";
import DarkScope from "@/components/tracker/nb/DarkScope";
import { useNbAddEntry } from "@/components/tracker/nb/NbShell";
import type { Wallet } from "@/components/tracker/CreateWalletModal";

/** Registers the shell's Add entry button / mic for this wallet and hosts the sheet. */
export default function WalletDetailFAB({
  defaultWalletId,
  wallets,
}: {
  defaultWalletId: string;
  wallets: Wallet[];
}) {
  const router = useRouter();
  const [showModal, setShowModal] = useState(false);

  useNbAddEntry(() => setShowModal(true));

  if (!showModal) return null;
  return (
    <DarkScope>
      <AddEntryModal
        wallets={wallets}
        defaultWalletId={defaultWalletId}
        onCreated={() => {
          setShowModal(false);
          router.refresh();
        }}
        onClose={() => setShowModal(false)}
      />
    </DarkScope>
  );
}
