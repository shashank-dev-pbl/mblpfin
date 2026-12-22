import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getUserPlan } from "@/lib/tracker/plan";
import SettingsClient from "./SettingsClient";
import ProfileSection from "./ProfileSection";

export const metadata = {
  title: "Settings — MBL PFin",
};

export default async function SettingsPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) redirect("/tracker/login");

  const [profile, { data: categories }, { data: labels }] = await Promise.all([
    getUserPlan(supabase, user.id),
    supabase
      .from("categories")
      .select("id, name, icon, type, user_id")
      .order("name", { ascending: true }),
    supabase
      .from("labels")
      .select("id, name, color, user_id")
      .order("name", { ascending: true }),
  ]);

  return (
    <div className="nb-page">
      <div className="nb-hrow">
        <div>
          <h1 className="nb-h">Settings</h1>
          <p className="nb-sub">Your profile, categories and labels.</p>
        </div>
      </div>

      <div className="nb-dark" style={{ marginTop: 0 }}>
        <ProfileSection
          initialName={profile?.name ?? ""}
          initialUsername={profile?.username ?? ""}
        />
      </div>

      <div className="nb-dark">
        <SettingsClient
          initialCategories={categories ?? []}
          initialLabels={labels ?? []}
          userId={user.id}
        />
      </div>
    </div>
  );
}
