import { z } from "zod";

/** What each upload kind accepts. */
export const UPLOAD_RULES = {
  avatar: { maxBytes: 5 * 1024 * 1024, contentTypes: ["image/jpeg", "image/png", "image/webp"] },
  review_photo: { maxBytes: 10 * 1024 * 1024, contentTypes: ["image/jpeg", "image/png", "image/webp"] },
} as const;
export type UploadKind = keyof typeof UPLOAD_RULES;

export const PresignSchema = z
  .object({
    kind: z.enum(["avatar", "review_photo"]),
    contentType: z.string(),
    /** Exact file size in bytes (the upload must send exactly this many). */
    size: z.number().int().positive(),
  })
  .superRefine((v, ctx) => {
    const rule = UPLOAD_RULES[v.kind];
    if (!(rule.contentTypes as readonly string[]).includes(v.contentType)) {
      ctx.addIssue({ code: "custom", path: ["contentType"], message: "Use a JPEG, PNG or WebP image" });
    }
    if (v.size > rule.maxBytes) {
      ctx.addIssue({ code: "custom", path: ["size"], message: `Max ${rule.maxBytes / (1024 * 1024)} MB` });
    }
  });

export const PresignResponseSchema = z.object({
  /** Send this back (e.g. `PATCH /me/profile { avatarKey }`) once the upload finished. */
  key: z.string(),
  /** `PUT` the file body here with exactly these headers. */
  uploadUrl: z.string(),
  method: z.literal("PUT"),
  headers: z.record(z.string(), z.string()),
  expiresInSec: z.number().int(),
});
export type PresignResponse = z.infer<typeof PresignResponseSchema>;
