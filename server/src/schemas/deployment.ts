import { z } from "zod";

export const objectIdParamsSchema = z.object({
  id: z.string().regex(/^[0-9a-fA-F]{24}$/, "Invalid resource ID format"),
});

export const createDeploymentSchema = z
  .object({
    service: z
      .string()
      .trim()
      .min(1, "Service name is required")
      .max(100)
      .regex(
        /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/,
        "Service name may only contain letters, numbers, dots, underscores, and hyphens"
      ),
    version: z.string().trim().min(1, "Version is required").max(64),
    environment: z.enum(["staging", "production"]),
    changeType: z.enum(["minor", "major"]),
    imageTag: z.string().trim().min(1, "Image tag is required").max(256),
    locChanged: z
      .number({ invalid_type_error: "locChanged must be a number" })
      .int("locChanged must be an integer")
      .min(0, "locChanged cannot be negative")
      .max(10_000_000, "locChanged is unreasonably large"),
    hasDbMigration: z.boolean(),
    hasRollbackPlan: z.boolean(),
    stagingSoakMinutes: z
      .number({ invalid_type_error: "stagingSoakMinutes must be a number" })
      .int("stagingSoakMinutes must be an integer")
      .min(0, "stagingSoakMinutes cannot be negative")
      .max(100_000, "stagingSoakMinutes is unreasonably large"),
    testsPassed: z.boolean(),
  })
  .strict();

export const listDeploymentsQuerySchema = z
  .object({
    status: z.enum(["pending", "ready", "blocked", "executed"]).optional(),
  })
  .strict();

export const submitEvidenceSchema = z
  .object({
    testsPassed: z.boolean().optional(),
    stagingSoakMinutes: z
      .number({ invalid_type_error: "stagingSoakMinutes must be a number" })
      .int("stagingSoakMinutes must be an integer")
      .min(0, "stagingSoakMinutes cannot be negative")
      .max(100_000, "stagingSoakMinutes is unreasonably large")
      .optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.testsPassed !== undefined || data.stagingSoakMinutes !== undefined,
    {
      message:
        "Provide at least one evidence field (testsPassed or stagingSoakMinutes)",
    }
  );

export const reviewDeploymentSchema = z
  .object({
    decision: z.enum(["approve", "reject"]),
    note: z
      .string()
      .trim()
      .min(1, "Justification note is required")
      .max(1000, "Note must be 1000 characters or fewer"),
  })
  .strict();

export type CreateDeploymentInput = z.infer<typeof createDeploymentSchema>;
export type SubmitEvidenceInput = z.infer<typeof submitEvidenceSchema>;
export type ReviewDeploymentInput = z.infer<typeof reviewDeploymentSchema>;
