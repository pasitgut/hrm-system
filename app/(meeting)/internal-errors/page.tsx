import { requirePageAccess } from "@/lib/auth/dal";
import { Workspace } from "@/components/meeting/workspace";

export const dynamic = "force-dynamic";

export default async function InternalErrorsPage() {
  await requirePageAccess("internal_errors");
  return <Workspace selection="internal-errors" />;
}
