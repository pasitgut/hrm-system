import SettingsModule from "@/components/hrm/settings/SettingsModule";
import { requirePageAccess } from "@/lib/auth/dal";

export default async function SettingsPage({ searchParams }) {
  await requirePageAccess("settings");
  const resolvedParams = await searchParams;
  const rawTab = resolvedParams?.tab;
  const initialTab = Array.isArray(rawTab) ? rawTab[0] : rawTab;
  return <SettingsModule initialTab={typeof initialTab === "string" ? initialTab : undefined} />;
}
