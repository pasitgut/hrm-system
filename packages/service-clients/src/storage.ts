import type { CloudinaryScope } from "@hrm/contracts";
import { serviceFetchJson, type FetchLike } from "./http";

export type MediaStorageClientConfig = {
  baseUrl: string;
  internalSecret?: string;
  timeoutMs?: number;
  fetchImpl?: FetchLike;
};

export function createMediaStorageClient(config: MediaStorageClientConfig) {
  const { baseUrl, internalSecret, timeoutMs = 30_000, fetchImpl } = config;

  return {
    getHealth(requestId?: string) {
      return serviceFetchJson<{
        status: string;
        service: string;
        cloudinaryConfigured: boolean;
        googleDriveConfigured: boolean;
      }>({
        baseUrl,
        path: "/health",
        requestId,
        timeoutMs: 5_000,
        serviceName: "media-storage-service",
        fetchImpl,
      });
    },

    uploadCloudinary(
      payload: { source: string; scope: CloudinaryScope; fileName?: string; publicId?: string; overwrite?: boolean },
      requestId?: string,
    ) {
      return serviceFetchJson<{ success: true; url: string; publicId: string }>({
        baseUrl,
        path: "/v1/cloudinary/upload",
        method: "POST",
        body: payload,
        internalSecret,
        requestId,
        timeoutMs,
        serviceName: "media-storage-service",
        fetchImpl,
      });
    },

    migrateCloudinaryUrl(
      payload: { url: string; scope: CloudinaryScope; strict?: boolean },
      requestId?: string,
    ) {
      return serviceFetchJson<{ success: true; url: string; migrated: boolean }>({
        baseUrl,
        path: "/v1/cloudinary/migrate-url",
        method: "POST",
        body: payload,
        internalSecret,
        requestId,
        timeoutMs,
        serviceName: "media-storage-service",
        fetchImpl,
      });
    },

    migrateCloudinaryHtml(
      payload: { html: string; scope?: CloudinaryScope; strict?: boolean },
      requestId?: string,
    ) {
      return serviceFetchJson<{ success: true; html: string; migratedCount: number; failedUrls: string[] }>({
        baseUrl,
        path: "/v1/cloudinary/migrate-html",
        method: "POST",
        body: payload,
        internalSecret,
        requestId,
        timeoutMs,
        serviceName: "media-storage-service",
        fetchImpl,
      });
    },
  };
}
