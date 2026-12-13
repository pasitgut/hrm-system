import MeetingScopeLayout from "@/components/meeting/MeetingScopeLayout";

export default function JoinLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return <MeetingScopeLayout>{children}</MeetingScopeLayout>;
}
