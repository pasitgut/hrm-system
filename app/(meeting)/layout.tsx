import { requireUser } from "@/lib/auth/dal";
import MeetingScopeLayout from "@/components/meeting/MeetingScopeLayout";

export const dynamic = "force-dynamic";

export default async function MeetingGroupLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  await requireUser();
  return <MeetingScopeLayout>{children}</MeetingScopeLayout>;
}
