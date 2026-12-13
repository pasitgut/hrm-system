import type { ReactNode } from "react";
import localFont from "next/font/local";
import "@/styles/meeting.css";
import { FontScaleRuntime } from "./font-scale";

const prompt = localFont({
  src: [
    { path: "../../public/fonts/Prompt-Regular.ttf", weight: "400" },
    { path: "../../public/fonts/Prompt-Medium.ttf", weight: "500" },
    { path: "../../public/fonts/Prompt-SemiBold.ttf", weight: "600" },
  ],
  variable: "--font-prompt",
  display: "swap",
});

export default function MeetingScopeLayout({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <div className={`${prompt.variable} tm-scope`}>
      <FontScaleRuntime />
      {children}
    </div>
  );
}
