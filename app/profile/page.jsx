import ProfileModule from "@/components/hrm/profile/ProfileModule";
import { requireUser } from "@/lib/auth/dal";

export default async function ProfilePage() {
  await requireUser();
  return <ProfileModule />;
}
