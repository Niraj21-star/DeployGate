import { Router } from "express";
import type { AppConfig } from "../config.js";
import { createDeploymentController } from "../controllers/deploymentController.js";
import { createRequireAuth, requireRole } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import {
  createDeploymentSchema,
  listDeploymentsQuerySchema,
  objectIdParamsSchema,
  reviewDeploymentSchema,
  submitEvidenceSchema,
} from "../schemas/deployment.js";
import { asyncHandler } from "../utils/asyncHandler.js";

export function createDeploymentsRouter(config: AppConfig): Router {
  const router = Router();
  const controller = createDeploymentController(config);
  const requireAuth = createRequireAuth(config.jwtSecret);

  router.use(requireAuth);

  router.post(
    "/",
    validate(createDeploymentSchema),
    asyncHandler(controller.create)
  );
  router.get(
    "/",
    validate(listDeploymentsQuerySchema, "query"),
    asyncHandler(controller.list)
  );
  router.get(
    "/:id",
    validate(objectIdParamsSchema, "params"),
    asyncHandler(controller.getById)
  );
  router.post(
    "/:id/evidence",
    requireRole("developer"),
    validate(objectIdParamsSchema, "params"),
    validate(submitEvidenceSchema),
    asyncHandler(controller.submitEvidence)
  );
  router.post(
    "/:id/review",
    requireRole("reviewer"),
    validate(objectIdParamsSchema, "params"),
    validate(reviewDeploymentSchema),
    asyncHandler(controller.review)
  );
  router.post(
    "/:id/permit",
    validate(objectIdParamsSchema, "params"),
    asyncHandler(controller.issuePermit)
  );

  return router;
}
