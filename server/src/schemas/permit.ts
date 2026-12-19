import { z } from "zod";

export const verifyPermitSchema = z
  .object({
    token: z.string().trim().min(1, "Permit token is required").max(4096),
  })
  .strict();

export type VerifyPermitInput = z.infer<typeof verifyPermitSchema>;
