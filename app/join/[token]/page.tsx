import { Join } from "@/components/meeting/join";

export const dynamic = "force-dynamic";

export default async function JoinPage({
  params,
}: {
  params: Promise<{ token: string }>;
}) {
  return <Join token={(await params).token} />;
}
