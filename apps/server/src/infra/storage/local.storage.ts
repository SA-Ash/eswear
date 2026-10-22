import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import type { AppConfig } from "../../config/app-config";
import { findRepoRoot } from "../../config/load-dotenv";
import {
  type PresignedUpload,
  READ_URL_TTL_SEC,
  StorageService,
  type StoredObject,
  UPLOAD_URL_TTL_SEC,
} from "./storage.types";

export const LOCAL_STORAGE_ROUTE = "uploads/local";

const SAFE_KEY = /^[a-zA-Z0-9][a-zA-Z0-9/_.-]{0,299}$/;

/**
 * Development/test stand-in for S3: files on disk, "presigned" URLs are
 * HMAC-signed links to the API's own `/v1/uploads/local/*` routes.
 */
export class LocalStorage extends StorageService {
  readonly root: string;
  private readonly base: string;
  private readonly secret: string;

  constructor(cfg: AppConfig) {
    super();
    this.root = resolve(findRepoRoot() ?? process.cwd(), cfg.STORAGE_LOCAL_DIR);
    this.base = cfg.STORAGE_LOCAL_PUBLIC_BASE.replace(/\/$/, "");
    this.secret = cfg.JWT_SIGNUP_SECRET;
  }

  async presignPut(
    key: string,
    contentType: string,
    size: number,
    expiresInSec = UPLOAD_URL_TTL_SEC,
  ): Promise<PresignedUpload> {
    const exp = Math.floor(Date.now() / 1000) + expiresInSec;
    const sig = this.sign("PUT", key, exp, `${contentType}|${size}`);
    const qs = new URLSearchParams({ exp: String(exp), ct: contentType, size: String(size), sig });
    return {
      url: `${this.base}/${LOCAL_STORAGE_ROUTE}/${key}?${qs}`,
      method: "PUT",
      headers: { "Content-Type": contentType },
      expiresInSec,
    };
  }

  async signedGetUrl(key: string, expiresInSec = READ_URL_TTL_SEC): Promise<string> {
    const exp = Math.floor(Date.now() / 1000) + expiresInSec;
    const qs = new URLSearchParams({ exp: String(exp), sig: this.sign("GET", key, exp) });
    return `${this.base}/${LOCAL_STORAGE_ROUTE}/${key}?${qs}`;
  }

  /** Checks a signed link from presignPut/signedGetUrl. */
  verify(method: "PUT" | "GET", key: string, q: Record<string, string | undefined>): boolean {
    const exp = Number(q.exp);
    if (
      !SAFE_KEY.test(key) ||
      key.includes("..") ||
      !q.sig ||
      !Number.isFinite(exp) ||
      exp < Date.now() / 1000
    )
      return false;
    const extra = method === "PUT" ? `${q.ct}|${q.size}` : "";
    const expected = Buffer.from(this.sign(method, key, exp, extra));
    const actual = Buffer.from(q.sig);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  }

  async head(key: string): Promise<StoredObject | null> {
    try {
      const s = await stat(this.path(key));
      const meta = await readFile(`${this.path(key)}.type`, "utf8").catch(() => undefined);
      return { size: s.size, contentType: meta };
    } catch {
      return null;
    }
  }

  get(key: string): Promise<Buffer> {
    return readFile(this.path(key));
  }

  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    const file = this.path(key);
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, body);
    await writeFile(`${file}.type`, contentType);
  }

  async delete(key: string): Promise<void> {
    await rm(this.path(key), { force: true });
    await rm(`${this.path(key)}.type`, { force: true });
  }

  private path(key: string): string {
    if (!SAFE_KEY.test(key) || key.includes("..")) throw new Error(`Unsafe storage key: ${key}`);
    return join(this.root, key);
  }

  private sign(method: string, key: string, exp: number, extra = ""): string {
    return createHmac("sha256", this.secret).update(`${method}|${key}|${exp}|${extra}`).digest("base64url");
  }
}
