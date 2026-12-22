"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { ToastProvider } from "./Toast";

/**
 * New app shell: ONE codebase, three layouts.
 * The layout follows the shell's own width (container query, 760px), not the
 * device type: top nav on desktop web; bottom nav + floating mic + bottom
 * sheets on mobile web and the Android app.
 */

const TABS = [
  { href: "/tracker/dashboard", label: "Dashboard" },
  { href: "/tracker/transactions", label: "Transactions" },
  { href: "/tracker/wallets", label: "Wallets" },
  { href: "/tracker/analytics", label: "Analytics" },
  { href: "/tracker/settings", label: "Settings" },
];

const BOTTOM = [
  { href: "/tracker/dashboard", label: "Home", title: "Home", icon: "M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10" },
  { href: "/tracker/transactions", label: "Entries", title: "Entries", icon: "M5 4h14v16H5zM9 9h6M9 13h6M9 17h3" },
  { href: "/tracker/wallets", label: "Wallets", title: "Wallets", icon: "M3 7h15a3 3 0 0 1 3 3v8H6a3 3 0 0 1-3-3zM3 7l2-3h11M16 13h2" },
  { href: "/tracker/analytics", label: "Insights", title: "Insights", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
  { href: "/tracker/settings", label: "More", title: "More", icon: "M5 12h.01M12 12h.01M19 12h.01" },
];

/** Screens that have been moved to the new look. Everything else keeps its dark panel for now. */
const MIGRATED = [
  "/tracker/dashboard",
  "/tracker/transactions",
  "/tracker/wallets",
  "/tracker/analytics",
  "/tracker/settings",
];

/* ── "Add entry" registration ──────────────────────────────────────────────
 * A page that can open the add-entry sheet registers a handler; the shell's
 * Add button and floating mic only show when one is registered.
 */
interface AddCtx {
  register: (fn: (() => void) | null) => void;
}
const AddContext = createContext<AddCtx | null>(null);

export function useNbAddEntry(handler: () => void) {
  const ctx = useContext(AddContext);
  const ref = useRef(handler);
  ref.current = handler;
  useEffect(() => {
    ctx?.register(() => ref.current());
    return () => ctx?.register(null);
  }, [ctx]);
}

const MIC = (
  <svg viewBox="0 0 24 24" fill="none" stroke="#13224B" strokeWidth="2.4" strokeLinecap="round" aria-hidden="true">
    <rect x="9" y="3" width="6" height="11" rx="3" fill="#13224B" stroke="none" />
    <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
  </svg>
);

export default function NbShell({
  children,
  initial,
  email,
}: {
  children: React.ReactNode;
  /** First letter for the avatar. */
  initial: string;
  /** Shown in the avatar menu. */
  email: string;
}) {
  const pathname = usePathname() ?? "";
  const router = useRouter();
  const [addFn, setAddFn] = useState<(() => void) | null>(null);
  const [menu, setMenu] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  const register = useCallback((fn: (() => void) | null) => setAddFn(() => fn), []);

  useEffect(() => {
    function onDown(e: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) setMenu(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") setMenu(false);
    }
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  async function signOut() {
    await createClient().auth.signOut();
    setMenu(false);
    router.push("/");
    router.refresh();
  }

  const current = TABS.find((t) => pathname === t.href || pathname.startsWith(t.href + "/"));
  const migrated = MIGRATED.some((m) => pathname === m || pathname.startsWith(m + "/"));
  const title = BOTTOM.find((b) => current && b.href === current.href)?.title ?? "MBL PFin";

  // Onboarding is a walled-garden step: no app chrome until it's done.
  if (pathname === "/tracker/onboarding") {
    return <div className="min-h-screen bg-navy-dark font-inter overflow-x-hidden">{children}</div>;
  }

  return (
    <AddContext.Provider value={{ register }}>
      <ToastProvider>
        <div className="nb nb-app">
          <header className="nb-top">
            <Link href="/tracker/dashboard" className="nb-logo" aria-label="MBL PFin, dashboard">
              <svg viewBox="0 0 64 64" aria-hidden="true">
                <rect width="64" height="64" rx="16" fill="#2D52C4" />
                <path d="M14 46V18l18 16 18-16v28" stroke="#F5A524" strokeWidth="7" fill="none" strokeLinejoin="round" strokeLinecap="round" />
              </svg>
              <span>MBL PFin</span>
            </Link>
            <div className="nb-ttl">{title}</div>
            <nav className="nb-tabs" aria-label="App">
              {TABS.map((t) => (
                <Link
                  key={t.href}
                  href={t.href}
                  aria-current={current?.href === t.href ? "page" : undefined}
                  data-ga="nav_click"
                  data-ga-link-name={t.label.toLowerCase()}
                >
                  {t.label}
                </Link>
              ))}
              <Link href="/pro" className="pro" data-ga="paywall_viewed" data-ga-trigger-source="nav">
                ★ Pro
              </Link>
            </nav>
            <span className="nb-sp" />
            {addFn && (
              <button type="button" className="nb-addbtn" onClick={addFn} data-ga="add_entry_click" data-ga-cta-location="nav">
                {MIC}Add entry
              </button>
            )}
            <div ref={menuRef}>
              <button type="button" className="nb-av" onClick={() => setMenu((v) => !v)} aria-label="Your account" aria-expanded={menu}>
                {initial}
              </button>
              {menu && (
                <div className="nb-menu" role="menu">
                  <p>{email}</p>
                  <button type="button" role="menuitem" onClick={() => { setMenu(false); router.push("/pro"); }}>
                    ★ MBL PFin Pro
                  </button>
                  <button type="button" role="menuitem" onClick={signOut}>
                    Sign out
                  </button>
                </div>
              )}
            </div>
          </header>

          <main className="nb-main" id="nb-main">
            {migrated ? children : <div className="nb-legacy">{children}</div>}
          </main>

          {addFn && (
            <button type="button" className="nb-fab" onClick={addFn} aria-label="Add entry by voice or form" data-ga="add_entry_click" data-ga-cta-location="fab">
              {MIC}
            </button>
          )}

          <nav className="nb-bnav" aria-label="App">
            {BOTTOM.map((b) => (
              <Link key={b.href} href={b.href} aria-current={current?.href === b.href ? "page" : undefined}>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d={b.icon} />
                </svg>
                {b.label}
              </Link>
            ))}
          </nav>
        </div>
      </ToastProvider>
    </AddContext.Provider>
  );
}
