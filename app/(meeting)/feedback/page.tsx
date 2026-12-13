import { requirePageAccess } from "@/lib/auth/dal";
import { Workspace } from "@/components/meeting/workspace";

export const dynamic = "force-dynamic";

export default async function FeedbackPage() {
  await requirePageAccess("feedback");
  return <Workspace selection="feedback" />;
}
