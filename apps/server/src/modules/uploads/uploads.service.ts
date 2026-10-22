import { randomUUID } from "node:crypto";
import { Injectable } from "@nestjs/common";
import { UPLOAD_RULES, type UploadKind } from "@eswear/shared";
import { StorageService } from "../../infra/storage/storage.types";

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

/** Where a user's raw uploads of a kind live; ownership checks rely on this prefix. */
export const uploadPrefix = (kind: UploadKind, userId: string) => `uploads/${kind}/${userId}/`;

/**
 * Presigned direct uploads: the browser PUTs the file to storage, then sends
 * the `key` to the endpoint that uses it (avatar: PATCH /me/profile; review
 * photos: T17), which verifies it with `checkUploaded`.
 */
@Injectable()
export class UploadsService {
  constructor(private readonly storage: StorageService) {}

  async presign(userId: string, kind: UploadKind, contentType: string, size: number) {
    const key = `${uploadPrefix(kind, userId)}${randomUUID()}.${EXT[contentType] ?? "bin"}`;
    const upload = await this.storage.presignPut(key, contentType, size);
    return {
      key,
      uploadUrl: upload.url,
      method: upload.method,
      headers: upload.headers,
      expiresInSec: upload.expiresInSec,
    };
  }

  /** True if `key` is this user's finished upload of `kind`, within the size limit. */
  async checkUploaded(userId: string, kind: UploadKind, key: string): Promise<boolean> {
    if (!key.startsWith(uploadPrefix(kind, userId)) || key.includes("..")) return false;
    const obj = await this.storage.head(key);
    return !!obj && obj.size > 0 && obj.size <= UPLOAD_RULES[kind].maxBytes;
  }
}
