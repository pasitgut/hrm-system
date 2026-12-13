import { existsSync } from "node:fs";
import { chromium } from "playwright-core";

export async function launchChromium() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?.trim(),
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
    "/usr/bin/google-chrome",
  ];
  const executablePath = candidates.find(
    (candidate): candidate is string => Boolean(candidate) && existsSync(candidate),
  );
  const env =
    process.env.TMPDIR && process.env.TMPDIR.length > 50 && existsSync("/tmp")
      ? ({
          ...Object.fromEntries(
            Object.entries(process.env).filter(
              (entry): entry is [string, string] => entry[1] !== undefined,
            ),
          ),
          TMPDIR: "/tmp",
        })
      : undefined;
  return chromium.launch({
    headless: true,
    args: ["--no-sandbox"],
    ...(executablePath ? { executablePath } : {}),
    ...(env ? { env } : {}),
  });
}
