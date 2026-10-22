import { z } from "zod";

/**
 * `DELETE /me` (DPDP Act). Type DELETE to confirm; accounts with a password
 * must also enter it (passwordless accounts rely on the live session).
 */
export const DeleteAccountSchema = z.object({
  confirm: z.literal("DELETE", { error: "Type DELETE to confirm" }),
  password: z.string().max(200).optional(),
});
export type DeleteAccountInput = z.infer<typeof DeleteAccountSchema>;

export const DeleteAccountResultSchema = z.object({ deleted: z.literal(true) });

/** Shown on the delete dialog's refusal (ACCOUNT_DELETE_BLOCKED). */
export const DELETE_BLOCKED_REASONS = ["order_in_progress", "return_open"] as const;
