// Direct-to-storage uploads (serverless body-limit bypass): the browser
// uploads large files straight to Supabase Storage with a short-lived
// signed upload URL issued by our server, then the server downloads the
// object server-side — the file never travels through a Vercel function
// request body (platform limit 4.5 MB). Used by salary-slip parsing and
// sheet migration; feedback images use Cloudinary direct upload instead.
//
// Required env (server-side only):
//   SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_UPLOAD_BUCKET (default "hrm-uploads")
// The bucket must exist (create in Supabase dashboard) with CORS allowing
// PUT from the app origin. Objects are expected to be short-lived temp
// uploads: hosts should delete them after processing (see deleteObject).

export type StorageDirectConfig = {
  supabaseUrl?: string;
  serviceRoleKey?: string;
  bucket?: string;
  fetchImpl?: typeof fetch;
};

export type SignedUpload = {
  path: string;
  signedUrl: string;
  token: string;
};

const DEFAULT_BUCKET = "hrm-uploads";

function resolveConfig(config: StorageDirectConfig) {
  const supabaseUrl = (config.supabaseUrl ?? process.env.SUPABASE_URL)?.trim();
  const serviceRoleKey = (config.serviceRoleKey ?? process.env.SUPABASE_SERVICE_ROLE_KEY)?.trim();
  const bucket = (config.bucket ?? process.env.SUPABASE_UPLOAD_BUCKET)?.trim() || DEFAULT_BUCKET;
  return { supabaseUrl, serviceRoleKey, bucket, fetchImpl: config.fetchImpl ?? fetch };
}

export function isStorageDirectConfigured(config: StorageDirectConfig = {}): boolean {
  const { supabaseUrl, serviceRoleKey } = resolveConfig(config);
  return Boolean(supabaseUrl && serviceRoleKey);
}

function assertConfigured(config: StorageDirectConfig) {
  const resolved = resolveConfig(config);
  if (!resolved.supabaseUrl || !resolved.serviceRoleKey) {
    throw new Error("SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY is not configured for direct uploads");
  }
  return {
    ...resolved,
    supabaseUrl: resolved.supabaseUrl,
    serviceRoleKey: resolved.serviceRoleKey,
  };
}

export function storageObjectPath(prefix: string, fileName: string): string {
  const safeName = fileName.replace(/[^A-Za-z0-9._-]+/g, "_").slice(-120) || "file.xlsx";
  return `${prefix}/${crypto.randomUUID()}-${safeName}`;
}

// POST /storage/v1/object/upload/sign/{bucket}/{path} (service role) ->
// { signedUrl } relative path the client PUTs to (with x-upsert header off).
export async function createSignedUpload(
  path: string,
  config: StorageDirectConfig = {},
): Promise<SignedUpload> {
  const { supabaseUrl, serviceRoleKey, bucket, fetchImpl } = assertConfigured(config);
  const response = await fetchImpl(
    `${supabaseUrl}/storage/v1/object/upload/sign/${bucket}/${path}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) {
    throw new Error(`Failed to create signed upload URL (HTTP ${response.status})`);
  }
  const payload = (await response.json()) as { signedUrl?: string; url?: string; token?: string };
  const signedPath = payload.signedUrl ?? payload.url;
  if (!signedPath) throw new Error("Storage did not return a signed upload URL");
  const signedUrl = signedPath.startsWith("http") ? signedPath : `${supabaseUrl}/storage/v1${signedPath.startsWith("/") ? "" : "/"}${signedPath}`;
  return { path, signedUrl, token: payload.token ?? "" };
}

// Server-side download of a previously uploaded object.
export async function downloadStorageObject(
  path: string,
  config: StorageDirectConfig = {},
): Promise<Buffer> {
  const { supabaseUrl, serviceRoleKey, bucket, fetchImpl } = assertConfigured(config);
  const response = await fetchImpl(
    `${supabaseUrl}/storage/v1/object/${bucket}/${path}`,
    {
      headers: {
        Authorization: `Bearer ${serviceRoleKey}`,
        apikey: serviceRoleKey,
      },
      signal: AbortSignal.timeout(30_000),
    },
  );
  if (!response.ok) {
    throw new Error(`Failed to download stored object (HTTP ${response.status})`);
  }
  return Buffer.from(await response.arrayBuffer());
}

export async function deleteStorageObject(
  path: string,
  config: StorageDirectConfig = {},
): Promise<void> {
  const { supabaseUrl, serviceRoleKey, bucket, fetchImpl } = assertConfigured(config);
  await fetchImpl(`${supabaseUrl}/storage/v1/object/${bucket}`, {
    method: "DELETE",
    headers: {
      Authorization: `Bearer ${serviceRoleKey}`,
      apikey: serviceRoleKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ prefixes: [path] }),
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined);
}
