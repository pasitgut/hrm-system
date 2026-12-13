// Phase 4 P4-04 one-off migration: move legacy feedback images from local
// disk (`uploads/feedback/<feedbackId>/<imageId>.<ext>`) to Cloudinary via
// media-storage-service, then update `customer_feedback_images.storage_path`
// to the Cloudinary URL. Idempotent: rows already holding an https URL are
// skipped, and re-runs overwrite the same public_id.
//
// Usage (requires DATABASE_URL + STORAGE_SERVICE_URL, INTERNAL_SERVICE_SECRET):
//   bun scripts/migrate-feedback-images-cloudinary.ts [--dry-run]
import { readFile, readdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import postgres from "postgres";
import { createMediaStorageClient } from "@hrm/service-clients";

const dryRun = process.argv.includes("--dry-run");

const mimeByExtension: Record<string, string> = {
  jpg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  avif: "image/avif",
};

function uploadRoot(): string {
  return resolve(process.env.MEETING_UPLOAD_DIR?.trim() || join(process.cwd(), "uploads"));
}

async function main() {
  const databaseUrl = process.env.DATABASE_URL?.trim();
  const storageUrl = process.env.STORAGE_SERVICE_URL?.trim();
  if (!databaseUrl) throw new Error("DATABASE_URL is not set");
  if (!storageUrl && !dryRun) throw new Error("STORAGE_SERVICE_URL is not set");

  const sql = postgres(databaseUrl, { prepare: false, max: 1 });
  const storageClient = storageUrl
    ? createMediaStorageClient({
        baseUrl: storageUrl,
        internalSecret: process.env.INTERNAL_SERVICE_SECRET?.trim(),
      })
    : null;

  try {
    const rows = await sql<{ id: string; storage_path: string; mime_type: string }[]>`
      SELECT id, storage_path, mime_type
      FROM customer_feedback_images
      ORDER BY id`;
    console.log(`[migrate-feedback-images] ${rows.length} image rows found (dry-run=${dryRun})`);

    let migrated = 0;
    let skipped = 0;
    let missing = 0;
    for (const row of rows) {
      if (/^https:\/\//i.test(row.storage_path)) {
        skipped += 1;
        continue;
      }
      const match = row.storage_path.match(/^feedback\/([^/]+)\/([^/]+)\.([a-z]+)$/i);
      if (!match) {
        console.warn(`[migrate-feedback-images] unexpected storage_path, skipping: ${row.storage_path}`);
        skipped += 1;
        continue;
      }
      const absolutePath = join(uploadRoot(), row.storage_path);
      let data: Buffer;
      try {
        data = await readFile(absolutePath);
      } catch {
        console.warn(`[migrate-feedback-images] local file missing, skipping: ${row.storage_path}`);
        missing += 1;
        continue;
      }
      if (dryRun) {
        console.log(`[dry-run] would upload ${row.storage_path} -> Cloudinary feedback/${match[1]}/${match[2]}`);
        migrated += 1;
        continue;
      }
      const mimeType = row.mime_type || mimeByExtension[match[3].toLowerCase()] || "image/jpeg";
      const uploaded = await storageClient!.uploadCloudinary({
        source: `data:${mimeType};base64,${data.toString("base64")}`,
        scope: "feedback",
        publicId: `${match[1]}/${match[2]}`,
        overwrite: true,
      });
      await sql`UPDATE customer_feedback_images SET storage_path = ${uploaded.url} WHERE id = ${row.id}`;
      migrated += 1;
      console.log(`[migrate-feedback-images] ${row.storage_path} -> ${uploaded.url}`);
    }
    console.log(`[migrate-feedback-images] done: migrated=${migrated} skipped=${skipped} missingLocalFiles=${missing}`);
  } finally {
    await sql.end();
  }
}

main().catch((error) => {
  console.error("[migrate-feedback-images] failed:", error instanceof Error ? error.message : error);
  process.exit(1);
});
