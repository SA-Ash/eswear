export interface PresignedUpload {
  url: string;
  method: "PUT";
  headers: Record<string, string>;
  expiresInSec: number;
}

export interface StoredObject {
  size: number;
  contentType?: string;
}

/**
 * File storage (S3 in staging/production, local disk in dev/tests).
 * Keys are paths like `uploads/avatar/{userId}/{uuid}.jpg`.
 */
export abstract class StorageService {
  /** URL the browser PUTs the file to; `size` must match the body exactly. */
  abstract presignPut(
    key: string,
    contentType: string,
    size: number,
    expiresInSec?: number,
  ): Promise<PresignedUpload>;
  /** Short-lived URL to read a private object. */
  abstract signedGetUrl(key: string, expiresInSec?: number): Promise<string>;
  /** null if the object doesn't exist. */
  abstract head(key: string): Promise<StoredObject | null>;
  abstract get(key: string): Promise<Buffer>;
  abstract put(key: string, body: Buffer, contentType: string): Promise<void>;
  abstract delete(key: string): Promise<void>;
}

export const UPLOAD_URL_TTL_SEC = 10 * 60;
export const READ_URL_TTL_SEC = 60 * 60;
