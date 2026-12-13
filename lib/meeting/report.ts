// Host wrapper: monolith assets live in public/ (see @hrm/meeting-domain
// reportHtml, which takes pre-read asset buffers).
import { readFile } from "node:fs/promises";
import path from "node:path";
import { reportHtml as reportHtmlCore } from "@hrm/meeting-domain";
import type { MeetingData } from "./types";

export async function reportHtml(data: MeetingData, scores: boolean) {
  const [font, logo] = await Promise.all([
    readFile(path.join(process.cwd(), "public/fonts/Prompt-Regular.ttf")),
    readFile(path.join(process.cwd(), "public/images/thome-inspector-logo.jpg")),
  ]);
  return reportHtmlCore(data, scores, { font, logo });
}
