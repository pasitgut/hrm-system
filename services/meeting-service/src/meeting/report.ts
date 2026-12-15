// Host wrapper: meeting-service bundles its assets/ fonts+logo; the shared
// reportHtml implementation lives in @hrm/meeting-domain.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { reportHtml as reportHtmlCore, type MeetingData } from "@hrm/meeting-domain";

async function readFirst(candidates: string[]): Promise<Buffer> {
  let lastError: unknown;
  for (const candidate of candidates) {
    try {
      return await readFile(candidate);
    } catch (error) {
      lastError = error;
    }
  }
  throw lastError;
}

export async function reportHtml(data: MeetingData, scores: boolean) {
  const [font, logo] = await Promise.all([
    readFirst([
      path.join(import.meta.dirname, "../../assets/fonts/Prompt-Regular.ttf"),
      path.join(process.cwd(), "public/fonts/Prompt-Regular.ttf"),
      path.join(process.cwd(), "services/meeting-service/assets/fonts/Prompt-Regular.ttf"),
    ]),
    readFirst([
      path.join(import.meta.dirname, "../../assets/images/thome-inspector-logo.jpg"),
      path.join(process.cwd(), "public/images/thome-inspector-logo.jpg"),
      path.join(process.cwd(), "services/meeting-service/assets/images/thome-inspector-logo.jpg"),
    ]),
  ]);
  return reportHtmlCore(data, scores, { font, logo });
}
