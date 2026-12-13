import { requirePageAccess } from "@/lib/auth/dal";
import { Workspace } from "@/components/meeting/workspace";

export const dynamic = "force-dynamic";

export default async function MeetingsPage({
  params,
}: {
  params: Promise<{ slug?: string[] }>;
}) {
  await requirePageAccess("meetings");
  const { slug } = await params;
  return <Workspace selection={slug?.[0] ?? ""} />;
}
