import type { Metadata } from "next";
import { createClient } from "@/lib/supabase/server";
import NbShell from "@/components/tracker/nb/NbShell";
import "./newui.css";

// Private app routes — keep out of search indexes (belt + braces with robots.txt).
export const metadata: Metadata = {
  robots: { index: false, follow: false },
};

export default async function TrackerLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  // Login page — no chrome
  if (!user) {
    return <div className="overflow-x-hidden">{children}</div>;
  }

  const { data: profile } = await supabase
    .from("user_profiles")
    .select("name")
    .eq("user_id", user.id)
    .maybeSingle();
  const name = (profile?.name as string | null | undefined)?.trim();
  const email = user.email ?? user.phone ?? "Your account";
  const initial = (name || email.replace(/^\+\d+/, "")).charAt(0).toUpperCase() || "U";

  return (
    <NbShell initial={initial} email={email}>
      {children}
    </NbShell>
  );
}
